import { getDbPool, getConfigValue } from "./server-db";
import {
  getTodayBrasiliaStr,
  normalizeDueDateYMD,
  getTransactionBaseAmount,
  parseFinancialRate,
} from "./src/utils/financeOverdue";
import {
  AsaasRepasseDestino,
  getAsaasRepassesDestinos,
  classifyTransactionAsaasDestino,
  buildStructuredAsaasSingleDescription,
  buildStructuredAsaasBulkDescription,
} from "./server-asaas-repasse";

/**
 * Intelligently resolves Asaas environment and endpoint.
 * Detects based on key prefix ($aact_prod_ vs $aact_hmlg_), explicit environment, or fallback.
 */
export function resolveAsaasEnvironment(apiKey: string, explicitEnv?: string, explicitUrl?: string): {
  environment: "production" | "sandbox";
  baseUrl: string;
} {
  const cleanKey = (apiKey || "").trim();

  // 1. High-fidelity key prefix auto-detection:
  if (cleanKey.startsWith("$aact_prod_")) {
    return { environment: "production", baseUrl: "https://api.asaas.com/v3" };
  }
  if (cleanKey.startsWith("$aact_hmlg_")) {
    return { environment: "sandbox", baseUrl: "https://api-sandbox.asaas.com/v3" };
  }

  // 2. Explicit environment flag (e.g. ASAAS_ENVIRONMENT=production | sandbox)
  const envNorm = String(explicitEnv || "").toLowerCase().trim();
  if (envNorm === "production" || envNorm === "prod") {
    return { environment: "production", baseUrl: "https://api.asaas.com/v3" };
  }
  if (envNorm === "sandbox" || envNorm === "hmlg" || envNorm === "test" || envNorm === "homologacao") {
    return { environment: "sandbox", baseUrl: "https://api-sandbox.asaas.com/v3" };
  }

  // 3. Fallback from explicit URL if provided
  const cleanUrl = String(explicitUrl || "").trim().replace(/\/+$/, "");
  if (cleanUrl) {
    const isSandbox = cleanUrl.includes("sandbox");
    return { environment: isSandbox ? "sandbox" : "production", baseUrl: cleanUrl };
  }

  // Default safely to production
  return { environment: "production", baseUrl: "https://api.asaas.com/v3" };
}

// Helper to resolve Asaas credentials and environment
export async function getAsaasConfig(): Promise<{ apiKey: string; baseUrl: string; environment: "production" | "sandbox" }> {
  const dbKey = ((await getConfigValue("asaas_api_key")) || "").trim();
  const envKey = (process.env.ASAAS_API_KEY || "").trim();
  const apiKey = dbKey || envKey;

  const dbEnv = ((await getConfigValue("asaas_environment")) || "").trim();
  const envEnv = (process.env.ASAAS_ENVIRONMENT || "").trim();
  const explicitEnv = dbEnv || envEnv;

  const dbUrl = ((await getConfigValue("asaas_api_url")) || "").trim();
  const envUrl = (process.env.ASAAS_API_URL || "").trim();
  const explicitUrl = dbUrl || envUrl;

  const { environment, baseUrl } = resolveAsaasEnvironment(apiKey, explicitEnv, explicitUrl);

  return {
    apiKey,
    baseUrl,
    environment
  };
}

// Helper for Asaas API fetch
export async function asaasFetch(endpoint: string, options: any = {}) {
  const { apiKey, baseUrl } = await getAsaasConfig();
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = `${baseUrl}${cleanEndpoint}`;

  if (!apiKey) {
    throw new Error("A API Key do Asaas não está configurada no sistema. Acesse Integrações para configurar.");
  }

  const headers = {
    "Content-Type": "application/json",
    "access_token": apiKey,
    "User-Agent": "GestaoNauticaMexicano",
    ...options.headers
  };

  const res = await fetch(url, {
    ...options,
    headers
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const errList = Array.isArray(errBody.errors)
      ? errBody.errors.map((e: any) => e.description || e.message).filter(Boolean).join("; ")
      : "";
    const errMsg = errList || errBody.message || errBody.error || `Erro HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  return res.json();
}

const silencedCustomersCache = new Set<string>();

/**
 * Disables every notification rule (SMS, Email, WhatsApp, Voice Call, Provider & Customer)
 * for a given Asaas customer via GET /customers/{id}/notifications and PUT /notifications/batch.
 */
export async function silenceAsaasCustomerNotifications(customerId: string): Promise<void> {
  if (!customerId || silencedCustomersCache.has(customerId)) return;
  try {
    const notifList = await asaasFetch(`/customers/${customerId}/notifications`);
    const items: any[] = Array.isArray(notifList?.data) ? notifList.data : [];
    const activeItems = items.filter(
      (n) =>
        n.enabled ||
        n.emailEnabledForCustomer ||
        n.smsEnabledForCustomer ||
        n.whatsappEnabledForCustomer ||
        n.phoneCallEnabledForCustomer ||
        n.emailEnabledForProvider ||
        n.smsEnabledForProvider
    );

    if (activeItems.length > 0) {
      await asaasFetch(`/notifications/batch`, {
        method: "PUT",
        body: JSON.stringify({
          customer: customerId,
          notifications: activeItems.map((n) => ({
            id: n.id,
            enabled: false,
            emailEnabledForProvider: false,
            smsEnabledForProvider: false,
            emailEnabledForCustomer: false,
            smsEnabledForCustomer: false,
            phoneCallEnabledForCustomer: false,
            whatsappEnabledForCustomer: false
          }))
        })
      });
    }
    silencedCustomersCache.add(customerId);
  } catch (err) {
    console.warn(`[Asaas] Falha ao desativar lote de notificações do cliente ${customerId}:`, err);
  }
}

/**
 * Ensures a local client is registered on Asaas, has a valid CPF/CNPJ,
 * and has ALL Asaas notifications (SMS, Email, WhatsApp, Voice) completely disabled.
 */
export async function getOrRegisterAsaasCustomer(client: any): Promise<string> {
  const rawCpf = client.cpf || client.cpfCnpj || client.documento;
  const cpfCnpj = rawCpf ? String(rawCpf).replace(/\D/g, "") : "";
  if (!cpfCnpj || (cpfCnpj.length !== 11 && cpfCnpj.length !== 14)) {
    throw new Error(
      `O cliente "${client.nome || client.id}" não possui um CPF ou CNPJ válido cadastrado (obrigatório pelo Asaas para emitir cobranças). Atualize o cadastro do cliente primeiro.`
    );
  }

  const clientName = (client.nome || "Cliente").trim();
  const currentPool = getDbPool();

  if (client.asaasCustomerId) {
    try {
      const existing = await asaasFetch(`/customers/${client.asaasCustomerId}`);
      if (existing && !existing.deleted) {
        const existingDoc = existing.cpfCnpj ? String(existing.cpfCnpj).replace(/\D/g, "") : "";
        if (existingDoc !== cpfCnpj || existing.notificationDisabled !== true) {
          await asaasFetch(`/customers/${client.asaasCustomerId}`, {
            method: "PUT",
            body: JSON.stringify({
              name: clientName,
              cpfCnpj,
              notificationDisabled: true
            })
          });
        }
        await silenceAsaasCustomerNotifications(client.asaasCustomerId);
        return client.asaasCustomerId;
      }
    } catch (err) {
      console.warn("Cliente Asaas anterior não encontrado ou inválido, buscando/recriando:", err);
    }
  }

  try {
    const searchResult = await asaasFetch(`/customers?cpfCnpj=${cpfCnpj}`);
    if (searchResult.data && searchResult.data.length > 0) {
      const found = searchResult.data[0];
      const asaasId = found.id;
      if (found.notificationDisabled !== true) {
        await asaasFetch(`/customers/${asaasId}`, {
          method: "PUT",
          body: JSON.stringify({
            name: clientName,
            cpfCnpj,
            notificationDisabled: true
          })
        });
      }
      await silenceAsaasCustomerNotifications(asaasId);
      if (currentPool) {
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = ? WHERE id = ?", [asaasId, client.id]);
      }
      return asaasId;
    }
  } catch (err) {
    console.warn("Falha ao buscar cliente por CPF/CNPJ no Asaas:", err);
  }

  // Register new customer with notificationDisabled: true and without sharing phone/email with Asaas
  const payload: any = {
    name: clientName,
    cpfCnpj,
    externalReference: client.id,
    notificationDisabled: true
  };

  const newCustomer = await asaasFetch("/customers", {
    method: "POST",
    body: JSON.stringify(payload)
  });

  const asaasId = newCustomer.id;
  await silenceAsaasCustomerNotifications(asaasId);

  if (currentPool) {
    await currentPool.query("UPDATE Clientes SET asaasCustomerId = ? WHERE id = ?", [asaasId, client.id]);
  }

  return asaasId;
}

/**
 * Calculates the updated value of a transaction considering configured fine and monthly interest.
 */
export async function calculateTransactionAsaasValue(
  t: any,
  preloadedRates?: { taxaJuros: number; taxaMulta: number; todayStr?: string }
) {
  const todayStr = preloadedRates?.todayStr || getTodayBrasiliaStr();

  const taxaJuros =
    preloadedRates?.taxaJuros !== undefined
      ? preloadedRates.taxaJuros
      : parseFinancialRate(await getConfigValue("fin_taxa_juros_mensal"), 2.2);
  const taxaMulta =
    preloadedRates?.taxaMulta !== undefined
      ? preloadedRates.taxaMulta
      : parseFinancialRate(await getConfigValue("fin_taxa_multa_atraso"), 0);

  const originalValue = getTransactionBaseAmount(t);
  let finalValue = originalValue;

  const rawDue = normalizeDueDateYMD(t.dataVencimento) || todayStr;

  let finalDueDate = rawDue;
  let descriptionNote = "";
  let isOverdue = false;
  let fineAmount = 0;
  let interestAmount = 0;

  if (rawDue < todayStr && t.status !== "pago") {
    isOverdue = true;
    finalDueDate = todayStr;

    const due = new Date(rawDue + "T12:00:00");
    const todayRef = new Date(todayStr + "T12:00:00");
    const diffTime = todayRef.getTime() - due.getTime();
    const diffDays = Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));

    if (diffDays > 0) {
      const fineRate = Math.max(0, taxaMulta) / 100;
      const interestRate = Math.max(0, taxaJuros) / 100;

      fineAmount = originalValue * fineRate;
      interestAmount = originalValue * interestRate * (diffDays / 30);
      const totalFees = fineAmount + interestAmount;
      finalValue = Number((originalValue + totalFees).toFixed(2));
      if (totalFees > 0) {
        const feesLabel = fineAmount > 0 ? "multa/juros" : "juros";
        descriptionNote = ` (Original: R$ ${originalValue.toFixed(2)} + R$ ${totalFees.toFixed(2)} ${feesLabel})`;
      }
    }
  }

  if (finalValue <= 0) {
    throw new Error(`O valor da cobrança para "${t.descricao || t.id}" deve ser maior que zero (R$ ${finalValue.toFixed(2)}).`);
  }

  return {
    originalValue,
    finalValue,
    finalDueDate,
    isOverdue,
    fineAmount: Number(fineAmount.toFixed(2)),
    interestAmount: Number(interestAmount.toFixed(2)),
    taxaJuros,
    taxaMulta,
    descriptionNote,
    todayStr
  };
}

/**
 * Resolves the appropriate bank account for an Asaas charge/settlement strictly respecting the company (empresa).
 */
export async function resolveCompanyAsaasAccountId(
  empresa?: string | null,
  txContaId?: string | null,
  preloaded?: { contasMap?: Map<string, any>; configMap?: Map<string, string> }
): Promise<string | null> {
  const currentPool = getDbPool();
  if (!currentPool) return txContaId || null;

  let contasMap = preloaded?.contasMap;
  if (!contasMap) {
    const [contasRows] = await currentPool.query("SELECT * FROM ContasBancarias WHERE status != 'inativo'");
    contasMap = new Map<string, any>();
    for (const c of contasRows as any[]) {
      contasMap.set(c.id, c);
    }
  }

  // 1. Se txContaId existe e está ativa, respeita a conta da transação
  if (txContaId && contasMap.has(txContaId)) {
    return txContaId;
  }

  const getCfg = async (key: string) => {
    if (preloaded?.configMap && preloaded.configMap.has(key)) {
      return preloaded.configMap.get(key) || "";
    }
    return (await getConfigValue(key)) || "";
  };

  const empNorm = String(empresa || "").trim();
  const empLower = empNorm.toLowerCase();

  // 2. Config explícita por empresa
  let companyConfigKey = "";
  if (empLower === "mexicano") companyConfigKey = "fin_asaas_conta_mexicano";
  else if (empLower === "vale administradora") companyConfigKey = "fin_asaas_conta_vale";
  else if (empLower.includes("marina")) companyConfigKey = "fin_asaas_conta_marina";

  if (companyConfigKey) {
    const cfgContaId = await getCfg(companyConfigKey);
    if (cfgContaId && contasMap.has(cfgContaId)) {
      return cfgContaId;
    }
  }

  // 3. Conta ativa da própria empresa marcada como Principal Asaas ou com Split Ativo
  if (empNorm) {
    const companyAccounts = Array.from(contasMap.values()).filter(
      (c) => String(c.empresa || "").toLowerCase() === empLower
    );
    const principalOrSplit =
      companyAccounts.find((c) => Boolean(Number(c.isContaPrincipalAsaas || 0))) ||
      companyAccounts.find((c) => Boolean(Number(c.asaasSplitAtivo || 0)) && Boolean(c.asaasWalletId));
    if (principalOrSplit) {
      return principalOrSplit.id;
    }
  }

  // 4. Fallback global SOMENTE se a conta pertencer à mesma empresa (ou empresa for vazia)
  const fallbackContaId =
    (await getCfg("fin_asaas_conta_bancaria_id")) ||
    (await getCfg("fin_conta_bancaria_asaas"));
  if (fallbackContaId && contasMap.has(fallbackContaId)) {
    const fbConta = contasMap.get(fallbackContaId);
    if (
      !empNorm ||
      !fbConta.empresa ||
      fbConta.empresa === "Todos" ||
      String(fbConta.empresa).toLowerCase() === empLower
    ) {
      return fallbackContaId;
    }
  }

  return null;
}

/**
 * Dynamically builds the Asaas `split` array based on system and bank account settings.
 */
async function buildAsaasSplitPayload(
  items: Array<{ tx: any; finalValue: number; contaBancariaId?: string | null }>,
  totalChargeValue: number
): Promise<{ splitPayload?: any[]; splitBreakdown: any[] }> {
  const splitEnabled = (await getConfigValue("fin_asaas_split_enabled")) === "1";
  if (!splitEnabled || totalChargeValue <= 0) return { splitPayload: undefined, splitBreakdown: [] };

  const currentPool = getDbPool();
  if (!currentPool) return { splitPayload: undefined, splitBreakdown: [] };

  const [contasRows] = await currentPool.query("SELECT * FROM ContasBancarias WHERE status != 'inativo'");
  const contasMap = new Map<string, any>();
  for (const c of contasRows as any[]) {
    contasMap.set(c.id, c);
  }

  const configKeys = [
    "fin_asaas_conta_mexicano",
    "fin_asaas_conta_vale",
    "fin_asaas_conta_marina",
    "fin_asaas_conta_bancaria_id",
    "fin_conta_bancaria_asaas",
  ];
  const configMap = new Map<string, string>();
  for (const k of configKeys) {
    configMap.set(k, (await getConfigValue(k)) || "");
  }

  // Single transaction charge
  if (items.length === 1) {
    const { tx, finalValue, contaBancariaId } = items[0];
    const contaId = contaBancariaId || (await resolveCompanyAsaasAccountId(tx.empresa, tx.contaBancariaId, { contasMap, configMap }));
    if (!contaId) return { splitPayload: undefined, splitBreakdown: [] };

    const conta = contasMap.get(contaId);
    if (!conta) return { splitPayload: undefined, splitBreakdown: [] };

    const walletId = conta.asaasWalletId ? String(conta.asaasWalletId).trim() : "";
    const isPrincipal = Boolean(Number(conta.isContaPrincipalAsaas || 0));
    const isSplitAtivo =
      conta.asaasSplitAtivo !== undefined && conta.asaasSplitAtivo !== null
        ? Boolean(Number(conta.asaasSplitAtivo))
        : Boolean(walletId);

    // Master/issuer Asaas account receives net funds automatically and cannot be in split[]
    if (!walletId || isPrincipal || !isSplitAtivo) {
      return { splitPayload: undefined, splitBreakdown: [] };
    }

    const splitTipo = conta.asaasSplitTipo === "FIXED" ? "FIXED" : "PERCENTAGE";
    const splitValor =
      conta.asaasSplitValor !== undefined && conta.asaasSplitValor !== null && !isNaN(Number(conta.asaasSplitValor))
        ? Number(conta.asaasSplitValor)
        : 100;

    if (splitValor <= 0) return { splitPayload: undefined, splitBreakdown: [] };

    if (splitTipo === "FIXED") {
      const fixedValue = Number(Math.min(finalValue, splitValor).toFixed(2));
      return {
        splitPayload: [{ walletId, fixedValue }],
        splitBreakdown: [{ walletId, contaId, contaNome: conta.nome, empresa: conta.empresa, type: "FIXED", value: fixedValue }],
      };
    }

    const percentualValue = Number(Math.min(100, splitValor).toFixed(2));
    return {
      splitPayload: [{ walletId, percentualValue }],
      splitBreakdown: [{ walletId, contaId, contaNome: conta.nome, empresa: conta.empresa, type: "PERCENTAGE", value: percentualValue }],
    };
  }

  // Bulk charge across multiple transactions
  const walletFixedMap = new Map<string, { val: number; conta: any }>();
  const walletPercentReaisMap = new Map<string, { valReais: number; conta: any }>();

  for (const { tx, finalValue, contaBancariaId } of items) {
    const contaId = contaBancariaId || (await resolveCompanyAsaasAccountId(tx.empresa, tx.contaBancariaId, { contasMap, configMap }));
    if (!contaId) continue;

    const conta = contasMap.get(contaId);
    if (!conta) continue;

    const walletId = conta.asaasWalletId ? String(conta.asaasWalletId).trim() : "";
    const isPrincipal = Boolean(Number(conta.isContaPrincipalAsaas || 0));
    const isSplitAtivo =
      conta.asaasSplitAtivo !== undefined && conta.asaasSplitAtivo !== null
        ? Boolean(Number(conta.asaasSplitAtivo))
        : Boolean(walletId);

    if (!walletId || isPrincipal || !isSplitAtivo) continue;

    const splitTipo = conta.asaasSplitTipo === "FIXED" ? "FIXED" : "PERCENTAGE";
    const splitValor =
      conta.asaasSplitValor !== undefined && conta.asaasSplitValor !== null && !isNaN(Number(conta.asaasSplitValor))
        ? Number(conta.asaasSplitValor)
        : 100;

    if (splitValor <= 0) continue;

    if (splitTipo === "FIXED") {
      const val = Math.min(finalValue, splitValor);
      const prev = walletFixedMap.get(walletId);
      walletFixedMap.set(walletId, { val: (prev?.val || 0) + val, conta });
    } else {
      const pct = Math.min(100, splitValor);
      const valReais = finalValue * (pct / 100);
      const prev = walletPercentReaisMap.get(walletId);
      walletPercentReaisMap.set(walletId, { valReais: (prev?.valReais || 0) + valReais, conta });
    }
  }

  const splitArray: any[] = [];
  const splitBreakdown: any[] = [];
  let sumPct = 0;

  for (const [walletId, { valReais, conta }] of walletPercentReaisMap.entries()) {
    let effectivePct = Number(Math.min(100, (valReais / totalChargeValue) * 100).toFixed(2));
    if (sumPct + effectivePct > 100) {
      effectivePct = Number(Math.max(0, 100 - sumPct).toFixed(2));
    }
    if (effectivePct > 0) {
      sumPct = Number((sumPct + effectivePct).toFixed(2));
      splitArray.push({ walletId, percentualValue: effectivePct });
      splitBreakdown.push({ walletId, contaId: conta.id, contaNome: conta.nome, empresa: conta.empresa, type: "PERCENTAGE", value: effectivePct });
    }
  }

  for (const [walletId, { val, conta }] of walletFixedMap.entries()) {
    const rounded = Number(Math.min(totalChargeValue, val).toFixed(2));
    if (rounded > 0) {
      splitArray.push({ walletId, fixedValue: rounded });
      splitBreakdown.push({ walletId, contaId: conta.id, contaNome: conta.nome, empresa: conta.empresa, type: "FIXED", value: rounded });
    }
  }

  return {
    splitPayload: splitArray.length > 0 ? splitArray : undefined,
    splitBreakdown,
  };
}

/**
 * Checks if an existing Asaas payment is still valid and open, so we can reuse it
 * instead of creating duplicate charges on every click.
 */
export async function getOrReuseAsaasCharge(
  paymentId: string,
  expectedValue: number,
  requestedBillingType?: string
): Promise<{ asaasPaymentId: string; asaasPaymentUrl: string; billingType: string; value: number } | null> {
  if (!paymentId) return null;
  try {
    const existing = await asaasFetch(`/payments/${paymentId}`);
    if (!existing || existing.deleted) return null;

    const openStatuses = ["PENDING", "OVERDUE"];
    if (!openStatuses.includes(existing.status)) return null;

    if (
      requestedBillingType &&
      requestedBillingType !== "UNDEFINED" &&
      existing.billingType !== requestedBillingType
    ) {
      return null;
    }

    const diff = Math.abs(Number(existing.value || 0) - Number(expectedValue || 0));
    if (diff > 0.05) {
      return null;
    }

    return {
      asaasPaymentId: existing.id,
      asaasPaymentUrl: existing.invoiceUrl,
      billingType: existing.billingType,
      value: Number(existing.value)
    };
  } catch (err) {
    return null;
  }
}

/**
 * Checks whether an asaasPaymentId is currently shared by other open transactions
 * outside the provided `includedTxIds` set, preventing accidental reuse or deletion
 * of a broader consolidated charge when billing a narrower subset (e.g., overdue-only).
 */
async function isAsaasPaymentSharedWithOtherOpenTxs(
  paymentId: string,
  includedTxIds: string[]
): Promise<boolean> {
  if (!paymentId) return false;
  const currentPool = getDbPool();
  if (!currentPool) return false;
  try {
    const cleanIds = includedTxIds.map(String).filter(Boolean);
    if (cleanIds.length === 0) {
      const [rows] = await currentPool.query(
        `SELECT COUNT(*) AS cnt FROM TransacoesFinanceiras
         WHERE asaasPaymentId = ?
           AND LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')`,
        [paymentId]
      );
      return Number((rows as any[])[0]?.cnt || 0) > 0;
    }
    const placeholders = cleanIds.map(() => "?").join(",");
    const [rows] = await currentPool.query(
      `SELECT COUNT(*) AS cnt FROM TransacoesFinanceiras
       WHERE asaasPaymentId = ? AND id NOT IN (${placeholders})
         AND LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')`,
      [paymentId, ...cleanIds]
    );
    return Number((rows as any[])[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Safely cancels/deletes a pending/overdue charge on Asaas when it is replaced by a new charge.
 */
export async function cancelAsaasChargeIfOpen(paymentId: string): Promise<void> {
  if (!paymentId) return;
  try {
    const existing = await asaasFetch(`/payments/${paymentId}`);
    if (existing && !existing.deleted && (existing.status === "PENDING" || existing.status === "OVERDUE")) {
      await asaasFetch(`/payments/${paymentId}`, { method: "DELETE" });
    }
  } catch (err) {
    // Non-blocking cleanup
  }
}

async function enrichTransactionsWithPlanoAndContas(transactions: any[]): Promise<{
  enrichedTxs: any[];
  activeContasSet: Set<string>;
}> {
  const currentPool = getDbPool();
  const activeContasSet = new Set<string>();
  if (!currentPool) {
    return { enrichedTxs: transactions, activeContasSet };
  }

  try {
    const [contasRows] = await currentPool.query("SELECT id FROM ContasBancarias WHERE status != 'inativo'");
    for (const c of contasRows as any[]) {
      activeContasSet.add(String(c.id));
    }
  } catch {}

  const missingPlanoIds = Array.from(
    new Set(
      transactions
        .filter((t) => t?.planoContasId && (!t?.planoContasCodigo || !t?.planoContasDescricao))
        .map((t) => String(t.planoContasId))
    )
  );

  const planosMap = new Map<string, { codigoContabil: string; descricao: string }>();
  if (missingPlanoIds.length > 0) {
    try {
      const ph = missingPlanoIds.map(() => "?").join(",");
      const [planoRows] = await currentPool.query(
        `SELECT id, codigoContabil, descricao FROM PlanosDeContas WHERE id IN (${ph})`,
        missingPlanoIds
      );
      for (const p of planoRows as any[]) {
        planosMap.set(String(p.id), {
          codigoContabil: String(p.codigoContabil || ""),
          descricao: String(p.descricao || ""),
        });
      }
    } catch {}
  }

  const enrichedTxs = transactions.map((t) => {
    if (t?.planoContasId && planosMap.has(String(t.planoContasId))) {
      const p = planosMap.get(String(t.planoContasId))!;
      return {
        ...t,
        planoContasCodigo: t.planoContasCodigo || p.codigoContabil,
        planoContasDescricao: t.planoContasDescricao || p.descricao,
      };
    }
    return t;
  });

  return { enrichedTxs, activeContasSet };
}

/**
 * Creates (or reuses) a billing charge on Asaas for a single transaction.
 */
export async function createAsaasCharge(
  t: any,
  customerId: string,
  billingType: "PIX" | "BOLETO" | "CREDIT_CARD" | "UNDEFINED",
  options?: { forceNew?: boolean }
) {
  const calc = await calculateTransactionAsaasValue(t);
  const destinos = await getAsaasRepassesDestinos(true);
  const { enrichedTxs, activeContasSet } = await enrichTransactionsWithPlanoAndContas([t]);
  const enrichedTx = enrichedTxs[0] || t;
  const destino = classifyTransactionAsaasDestino(enrichedTx, destinos);

  let contaBancariaId: string | null = null;
  if (t.contaBancariaId && activeContasSet.has(String(t.contaBancariaId))) {
    contaBancariaId = String(t.contaBancariaId);
  } else if (destino?.contaBancariaId && activeContasSet.has(String(destino.contaBancariaId))) {
    contaBancariaId = String(destino.contaBancariaId);
  } else {
    contaBancariaId = await resolveCompanyAsaasAccountId(t.empresa, t.contaBancariaId);
  }

  const itemCalcs: Record<string, {
    originalValue: number;
    fineAmount: number;
    interestAmount: number;
    finalValue: number;
    contaBancariaId: string | null;
    asaasRepasseDestinoId: string | null;
  }> = {
    [t.id]: {
      originalValue: calc.originalValue,
      fineAmount: calc.fineAmount,
      interestAmount: calc.interestAmount,
      finalValue: calc.finalValue,
      contaBancariaId,
      asaasRepasseDestinoId: destino?.id || null,
    }
  };

  const isSharedWithOtherOpenTxs =
    t.asaasPaymentId
      ? await isAsaasPaymentSharedWithOtherOpenTxs(t.asaasPaymentId, [String(t.id)])
      : false;

  if (t.asaasPaymentId && !t.asaasBatchId && !options?.forceNew && !isSharedWithOtherOpenTxs) {
    const reused = await getOrReuseAsaasCharge(t.asaasPaymentId, calc.finalValue, billingType);
    if (reused) {
      return {
        asaasPaymentId: reused.asaasPaymentId,
        asaasPaymentUrl: reused.asaasPaymentUrl,
        finalValue: reused.value,
        reused: true,
        itemCalcs,
        splitBreakdown: [],
      };
    }
  }

  // If replacing an old open charge on a single transaction (and it's not shared by a bulk batch), clean it up
  if (t.asaasPaymentId && !t.asaasBatchId && !isSharedWithOtherOpenTxs) {
    await cancelAsaasChargeIfOpen(t.asaasPaymentId);
  }

  const externalRef = destino
    ? `${destino.tagCurta}|${t.id}`.slice(0, 100)
    : String(t.id).slice(0, 100);

  const payload: any = {
    customer: customerId,
    billingType: billingType || "PIX",
    value: calc.finalValue,
    dueDate: calc.finalDueDate,
    description: buildStructuredAsaasSingleDescription(enrichedTx, destino, calc.descriptionNote),
    externalReference: externalRef,
    postalService: false,
    notificationDisabled: true
  };

  // For charges that are NOT yet overdue, configure native Asaas fine & interest so if the client pays late, Asaas charges it automatically
  if (!calc.isOverdue) {
    if (calc.taxaMulta > 0) {
      payload.fine = {
        value: Number(calc.taxaMulta.toFixed(2)),
        type: "PERCENTAGE"
      };
    }
    if (calc.taxaJuros > 0) {
      payload.interest = {
        value: Number(calc.taxaJuros.toFixed(2)),
        type: "PERCENTAGE"
      };
    }
  }

  const { splitPayload, splitBreakdown } = await buildAsaasSplitPayload(
    [{ tx: t, finalValue: calc.finalValue, contaBancariaId }],
    calc.finalValue
  );
  if (splitPayload) {
    payload.split = splitPayload;
  }

  const result = await asaasFetch("/payments", {
    method: "POST",
    body: JSON.stringify(payload)
  });

  return {
    asaasPaymentId: result.id,
    asaasPaymentUrl: result.invoiceUrl || result.bankSlipUrl || result.paymentLink || "",
    finalValue: calc.finalValue,
    reused: false,
    itemCalcs,
    splitBreakdown,
  };
}

/**
 * Retrieves Pix QR Code details for a payment.
 */
export async function getPixQrCode(paymentId: string) {
  const result = await asaasFetch(`/payments/${paymentId}/pixQrCode`);
  return {
    encodedImage: result.encodedImage, // Base64
    payload: result.payload, // copia e cola
    expirationDate: result.expirationDate
  };
}

/**
 * Creates (or reuses) a single billing charge on Asaas for multiple transactions (Bulk/Consolidated Invoice).
 */
export async function createAsaasBulkCharge(
  transactions: any[],
  customerId: string,
  billingType: "PIX" | "BOLETO" | "CREDIT_CARD" | "UNDEFINED",
  options?: { forceNew?: boolean }
) {
  const todayStr = getTodayBrasiliaStr();

  const taxaJuros = parseFinancialRate(await getConfigValue("fin_taxa_juros_mensal"), 2.2);
  const taxaMulta = parseFinancialRate(await getConfigValue("fin_taxa_multa_atraso"), 0);

  const destinos = await getAsaasRepassesDestinos(true);
  const { enrichedTxs, activeContasSet } = await enrichTransactionsWithPlanoAndContas(transactions);

  let totalFinalValue = 0;
  const itemsWithValues: Array<{ tx: any; finalValue: number; contaBancariaId: string | null }> = [];
  const itemsWithDestino: Array<{ tx: any; finalValue: number; destino: AsaasRepasseDestino | null }> = [];
  const itemCalcs: Record<string, {
    originalValue: number;
    fineAmount: number;
    interestAmount: number;
    finalValue: number;
    contaBancariaId: string | null;
    asaasRepasseDestinoId: string | null;
  }> = {};

  for (const t of enrichedTxs) {
    const calc = await calculateTransactionAsaasValue(t, { taxaJuros, taxaMulta, todayStr });
    const destino = classifyTransactionAsaasDestino(t, destinos);

    let contaBancariaId: string | null = null;
    if (t.contaBancariaId && activeContasSet.has(String(t.contaBancariaId))) {
      contaBancariaId = String(t.contaBancariaId);
    } else if (destino?.contaBancariaId && activeContasSet.has(String(destino.contaBancariaId))) {
      contaBancariaId = String(destino.contaBancariaId);
    } else {
      contaBancariaId = await resolveCompanyAsaasAccountId(t.empresa, t.contaBancariaId);
    }

    totalFinalValue += calc.finalValue;
    itemsWithValues.push({ tx: t, finalValue: calc.finalValue, contaBancariaId });
    itemsWithDestino.push({ tx: t, finalValue: calc.finalValue, destino });
    itemCalcs[t.id] = {
      originalValue: calc.originalValue,
      fineAmount: calc.fineAmount,
      interestAmount: calc.interestAmount,
      finalValue: calc.finalValue,
      contaBancariaId,
      asaasRepasseDestinoId: destino?.id || null,
    };
  }

  totalFinalValue = Number(totalFinalValue.toFixed(2));

  // Check if all transactions already share the exact same open asaasPaymentId (and no excluded open txs share it) and can be reused
  const sharedPaymentIds = Array.from(new Set(enrichedTxs.map((t) => t.asaasPaymentId).filter(Boolean)));
  if (
    !options?.forceNew &&
    sharedPaymentIds.length === 1 &&
    enrichedTxs.every((t) => t.asaasPaymentId === sharedPaymentIds[0]) &&
    !(await isAsaasPaymentSharedWithOtherOpenTxs(sharedPaymentIds[0], enrichedTxs.map((t) => String(t.id))))
  ) {
    const reused = await getOrReuseAsaasCharge(sharedPaymentIds[0], totalFinalValue, billingType);
    if (reused) {
      return {
        asaasPaymentId: reused.asaasPaymentId,
        asaasPaymentUrl: reused.asaasPaymentUrl,
        bulkRef: enrichedTxs[0]?.asaasBatchId || `BULK_${sharedPaymentIds[0]}`,
        totalFinalValue: reused.value,
        reused: true,
        itemCalcs,
        splitBreakdown: [],
      };
    }
  }

  // Generate a compact bulk reference (< 65 chars, strictly under Asaas 100-char limit)
  const clientSuffix = String(enrichedTxs[0]?.clienteId || customerId || "cli")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-8);
  const uniqueTags = Array.from(new Set(itemsWithDestino.map((i) => i.destino?.tagCurta || "OUTROS")));
  const bulkTag = uniqueTags.length === 1 ? uniqueTags[0].slice(0, 20) : "MISTO";
  const bulkRef = `BULK_${bulkTag}_${Date.now()}_${clientSuffix}`.slice(0, 95);

  const payload: any = {
    customer: customerId,
    billingType: billingType || "PIX",
    value: totalFinalValue,
    dueDate: todayStr,
    description: buildStructuredAsaasBulkDescription(itemsWithDestino),
    externalReference: bulkRef,
    postalService: false,
    notificationDisabled: true
  };

  const { splitPayload, splitBreakdown } = await buildAsaasSplitPayload(itemsWithValues, totalFinalValue);
  if (splitPayload) {
    payload.split = splitPayload;
  }

  const result = await asaasFetch("/payments", {
    method: "POST",
    body: JSON.stringify(payload)
  });

  return {
    asaasPaymentId: result.id,
    asaasPaymentUrl: result.invoiceUrl || result.bankSlipUrl || result.paymentLink || "",
    bulkRef,
    totalFinalValue,
    reused: false,
    itemCalcs,
    splitBreakdown,
  };
}