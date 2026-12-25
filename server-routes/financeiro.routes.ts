// @ts-nocheck
import { Router } from "express";
import { requireAdminAuth, requireAnyAuth, requireClientAuth, sensitiveLimiter } from "./middlewares";
import {
  getAllTransacoes,
  deleteTransacao,
  deleteTransacoesByIds,
  deleteAllTransacoes,
  deleteTransacoesByClientIds,
  upsertTransacao,
  invalidateDbCache,
  getAllAtividades,
  deleteAtividade,
  upsertAtividade,
  getConfigValue,
  getAllConfigValues,
  syncMultipleClientsFinancialStatus,
  syncClientFinancialStatus,
  getAllContasBancarias,
  upsertContaBancaria,
  deleteContaBancaria,
  getAllPlanosDeContas,
  upsertPlanoDeConta,
  deletePlanoDeConta,
  getAllFornecedores,
  getAllCentrosDeCusto,
  upsertCentroDeCusto,
  deleteCentroDeCusto,
  upsertFornecedor,
  deleteFornecedor
} from "../server-db";
import { triggerFinancialNotification } from "../server-notifications-scheduler";

import {
  asaasFetch,
  getOrRegisterAsaasCustomer,
  createAsaasCharge,
  getPixQrCode,
  createAsaasBulkCharge
} from "../server-asaas";
import {
  ensureAsaasRepasseTables,
  getAsaasRepassesDestinos,
  upsertAsaasRepasseDestino,
  classifyTransactionAsaasDestino,
  computeAsaasTxAmounts,
  fetchAsaasLiveSummary,
  syncAsaasRepassesWithApi
} from "../server-asaas-repasse";
import { reconcileAsaasPaidPayment } from "./webhook.routes";
import { getDbPool, setConfigValue, ensureConferenciaColumn } from "../server-db";
import {
  fetchGempPreview,
  importGempItemsToDb,
  clearGempImportedItems,
  syncGempDailyIncremental,
  fetchGempStructurePreview,
  syncGempStructuralCatalogs,
  repairAsaasGempProtection,
  getGempConciliacaoQueue,
  marcarConciliadoGemp,
  fetchGempClientesPreview,
  importGempClientesSelected,
  pushTransacoesToGemp,
  GempEmpresaKey
} from "../server-gemp";
import { getTransacoesResumo, getTransacoesPaginated, getTransacaoById } from "../server-finance-queries";
import {
  getTodayBrasiliaStr,
  normalizeDueDateYMD,
  isTransactionStrictlyOverdue,
  isTransactionBlockingClient,
  isBlockingReservationTransaction
} from "../src/utils/financeOverdue";

function getGlobalEmpresaFromRole(role: string): string | null {
  const r = role.toLowerCase().trim();
  if (['admin', 'financeiro'].includes(r)) return null; // global
  if (['pecas_servicos'].includes(r)) return 'Vale Administradora';
  if (['comercial'].includes(r)) return 'Mexicano';
  return 'Marina Velho Chico'; // fallback for all others (marina_gerente, marinheiro operador, etc)
}

function isAdminOrFinanceiroRole(role: string): boolean {
  const r = String(role || '').toLowerCase().trim();
  return r === 'admin' || r === 'financeiro';
}

function parseJsonSafe(raw: any): any {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return null;
}

const router = Router();

const FINANCEIRO_WHATSAPP_MSG = "Pagamentos online estão temporariamente desativados. Entre em contato com o financeiro pelo WhatsApp +55 87 9122-9333.";
async function isPagamentoOnlineHabilitado(): Promise<boolean> {
  return (await getConfigValue("pagamentos_online_habilitado")) === "1";
}

router.get("/cadastros-basicos", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const [
      [clientesRows],
      [embarcacoesRows],
      contas,
      planos,
      fornecedores,
      centros
    ] = await Promise.all([
      pool.query("SELECT id, nome, telefone, email, cpf, cpf AS cpfCnpj, statusFinanceiro, embarcacaoId, embarcacoes FROM Clientes ORDER BY nome ASC"),
      pool.query("SELECT id, nome, numero, modelo, tipo FROM Embarcacoes ORDER BY nome ASC"),
      getAllContasBancarias(),
      getAllPlanosDeContas(),
      getAllFornecedores(),
      getAllCentrosDeCusto(),
    ]);

    const filterByEmpresa = (arr: any[]) =>
      allowedEmpresa ? arr.filter((item: any) => !item.empresa || item.empresa === allowedEmpresa) : arr;

    const clientes = (clientesRows as any[]).map((c) => {
      let ebs = c.embarcacoes;
      if (typeof ebs === 'string') {
        try { ebs = JSON.parse(ebs); } catch { ebs = []; }
      }
      return { ...c, embarcacoes: Array.isArray(ebs) ? ebs : [] };
    });

    res.json({
      success: true,
      clientes,
      embarcacoes: embarcacoesRows,
      contasBancarias: filterByEmpresa(contas),
      planosContas: filterByEmpresa(planos),
      fornecedores: filterByEmpresa(fornecedores),
      centrosCusto: filterByEmpresa(centros),
    });
  } catch (err: any) {
    console.error("Error fetching cadastros-basicos:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao carregar cadastros básicos." });
  }
});

router.get("/resumo", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const targetEmpresa = allowedEmpresa || (typeof req.query.empresa === 'string' ? req.query.empresa : undefined);
    const resumo = await getTransacoesResumo(targetEmpresa);
    res.json({ success: true, ...resumo });
  } catch (err: any) {
    console.error("Error fetching financeiro resumo:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch resumo" });
  }
});

router.get("/transacoes/:id", requireAdminAuth, async (req, res) => {
  try {
    const tx = await getTransacaoById(req.params.id);
    if (!tx) return res.status(404).json({ error: true, message: "Transação não encontrada" });
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa && tx.empresa !== allowedEmpresa) {
      return res.status(403).json({ error: true, message: "Acesso negado" });
    }
    res.json(tx);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch transacao" });
  }
});

router.get("/transacoes", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const targetEmpresa = allowedEmpresa || (typeof req.query.empresa === 'string' ? req.query.empresa : undefined);
    if (req.query.paginated === '1' || req.query.paginated === 'true') {
      const result = await getTransacoesPaginated({
        empresa: targetEmpresa,
        tipo: typeof req.query.tipo === 'string' ? req.query.tipo : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        clienteId: typeof req.query.clienteId === 'string' ? req.query.clienteId : undefined,
        fornecedorId: typeof req.query.fornecedorId === 'string' ? req.query.fornecedorId : undefined,
        categoria: typeof req.query.categoria === 'string' ? req.query.categoria : undefined,
        origemEmpresa: typeof req.query.origemEmpresa === 'string' ? req.query.origemEmpresa : undefined,
        month: typeof req.query.month === 'string' ? req.query.month : undefined,
        dataInicio: typeof req.query.dataInicio === 'string' ? req.query.dataInicio : undefined,
        dataFim: typeof req.query.dataFim === 'string' ? req.query.dataFim : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        gempConciliacaoStatus: typeof req.query.gempConciliacaoStatus === 'string' ? req.query.gempConciliacaoStatus : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
      });
      return res.json(result);
    }
    let transacoes = await getAllTransacoes(targetEmpresa);
    if (allowedEmpresa) {
      transacoes = transacoes.filter((t: any) => t.empresa === allowedEmpresa);
    } else if (req.query.empresa) {
      transacoes = transacoes.filter((t: any) => t.empresa === req.query.empresa);
    }
    if (req.query.clienteId) {
      transacoes = transacoes.filter((t: any) => t.clienteId === req.query.clienteId);
    }
    if (req.query.status && typeof req.query.status === 'string') {
      transacoes = transacoes.filter((t: any) => t.status === req.query.status);
    }
    if (req.query.categoria && typeof req.query.categoria === 'string') {
      transacoes = transacoes.filter((t: any) => t.categoria === req.query.categoria);
    }
    if (req.query.dataInicio && typeof req.query.dataInicio === 'string') {
      transacoes = transacoes.filter((t: any) => (t.dataVencimento || '') >= req.query.dataInicio!);
    }
    if (req.query.dataFim && typeof req.query.dataFim === 'string') {
      transacoes = transacoes.filter((t: any) => (t.dataVencimento || '') <= req.query.dataFim!);
    }
    if (req.query.limit) {
      const lim = Number(req.query.limit);
      if (Number.isFinite(lim) && lim > 0) {
        transacoes = transacoes.slice(0, lim);
      }
    }
    res.json(transacoes);
  } catch (err: any) {
    console.error("Error fetching transacoes:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch transacoes" });
  }
});

router.post("/transacoes/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data, enviarParaGemp } = req.body;
  try {
    const user = (req as any).user;
    const userRole = String(user?.role || '').toLowerCase().trim();
    const operadorNome = user?.nome || user?.name || user?.username || 'Sistema';
    const allowedEmpresa = getGlobalEmpresaFromRole(userRole);
    let gempSync: any = null;
    let queuedForConferenceCount = 0;

    if (action === 'delete') {
      if (Array.isArray(data)) {
        const ids = data.map(item => (typeof item === 'object' && item?.id ? item.id : item)).filter(Boolean);
        await deleteTransacoesByIds(ids);
      } else if (data?.ids && Array.isArray(data.ids)) {
        await deleteTransacoesByIds(data.ids.filter(Boolean));
      } else {
        const targetId = data?.id || data;
        if (targetId) {
          await deleteTransacao(targetId);
        }
      }
    } else if (action === 'delete_all') {
      await deleteAllTransacoes();
    } else if (action === 'delete_by_clients') {
      await deleteTransacoesByClientIds(data.clientIds || data);
    } else if (action === 'upsert') {
      const itemsToSave = Array.isArray(data) ? data : [data];
      const idsToPushToGemp: string[] = [];
      const isMarinaRole = userRole === 'marina_gerente' || userRole === 'marina_operador';
      const canDirectPushGemp = isAdminOrFinanceiroRole(userRole);

      for (const item of itemsToSave) {
        if (!item) continue;
        if (item.empresa === 'Marina') item.empresa = 'Marina Velho Chico';
        if (allowedEmpresa && !item.empresa) item.empresa = allowedEmpresa;

        const existingMeta = parseJsonSafe(item.metadata) || {};
        const explicitPending =
          item.conferenciaStatus === 'pendente' ||
          item.status === 'aguardando_aprovacao' ||
          existingMeta?.conferencia?.status === 'pendente';
        const wantsGemp = Boolean(
          enviarParaGemp === true ||
          item?.enviarParaGemp === true ||
          existingMeta?.sendToGempRequested === true
        );
        const pmLower = String(item.metodoPagamento || '').toLowerCase().trim();
        const isPartnerFatura = pmLower === 'fatura_passeios_vale' || pmLower === 'fatura_mexicano' || pmLower === 'fatura_pecas_servicos';
        const isFuelCat = ['combustivel', 'combustível', 'abastecimento marina'].includes(
          String(item.categoria || '').toLowerCase().trim()
        );
        if (isFuelCat && !item.dataEmissao) {
          item.dataEmissao = existingMeta?.dataAbastecimento || item.dataVencimento || getTodayBrasiliaStr();
        }
        if (isFuelCat && pmLower === 'faturado' && item.dataEmissao) {
          item.dataVencimento = item.dataEmissao;
        }
        const isMarinaFaturadoToAdmin =
          pmLower === 'faturado' &&
          !isPartnerFatura &&
          (isMarinaRole || isFuelCat);

        if (!isPartnerFatura && (explicitPending || (isMarinaRole && (wantsGemp || isMarinaFaturadoToAdmin)))) {
          const prevConf = existingMeta.conferencia || {};
          item.conferenciaStatus = 'pendente';
          item.status = 'aguardando_aprovacao';
          item.metadata = {
            ...existingMeta,
            sendToGempRequested: wantsGemp || prevConf.enviarAoGempAposAprovacao !== false,
            conferencia: {
              ...prevConf,
              status: 'pendente',
              origem: prevConf.origem || (String(item.categoria || '').toLowerCase() === 'combustivel' ? 'MARINA_COMBUSTIVEL' : 'MARINA_MANUAL'),
              empresaOrigem: prevConf.empresaOrigem || 'Marina Velho Chico',
              empresaDestinoSugerida: prevConf.empresaDestinoSugerida || item.empresa || 'Vale Administradora',
              enviarAoGempAposAprovacao: prevConf.enviarAoGempAposAprovacao !== undefined ? Boolean(prevConf.enviarAoGempAposAprovacao) : true,
              solicitadoPor: prevConf.solicitadoPor || item.operador || item.operadorMarina || operadorNome,
              solicitadoPorRole: prevConf.solicitadoPorRole || userRole || 'marina',
              solicitadoEm: prevConf.solicitadoEm || new Date().toISOString(),
            },
          };
          queuedForConferenceCount++;
        }

        await upsertTransacao(item);
        // Dispara notificação financeira automática em background
        triggerFinancialNotification(item).catch(() => {});

        if (wantsGemp && item?.id && canDirectPushGemp && item.conferenciaStatus !== 'pendente' && item.status !== 'aguardando_aprovacao') {
          idsToPushToGemp.push(String(item.id));
        }
      }

      if (idsToPushToGemp.length > 0) {
        try {
          gempSync = await pushTransacoesToGemp(idsToPushToGemp, operadorNome);
        } catch (gempErr: any) {
          console.error("[Transacao Save -> GEMP Push Error]", gempErr);
          gempSync = {
            success: false,
            sent: 0,
            skipped: 0,
            failed: idsToPushToGemp.length,
            results: idsToPushToGemp.map(id => ({
              transacaoId: id,
              status: 'error',
              message: gempErr?.message || 'Erro ao enviar lançamento ao GEMP.',
            })),
          };
        }
      }

      const io = (req.app as any)?.locals?.io;
      if (io) {
        if (queuedForConferenceCount > 0) {
          io.emit("finance_conferencia_updated", { action: "queued", count: queuedForConferenceCount });
        }
        io.emit("finance_updated", {
          source: queuedForConferenceCount > 0 ? "conferencia_queue" : "transacoes_save",
          action,
          queued: queuedForConferenceCount,
        });
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true, gempSync, queuedForConference: queuedForConferenceCount });
  } catch (err: any) {
    console.error("[Transacao Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save transacao" });
  }
});

// ----------------------------------------------------------------------
// CONTAS BANCARIAS
// ----------------------------------------------------------------------
router.get("/contas-bancarias", requireAdminAuth, async (req, res) => {
  try {
    let contas = await getAllContasBancarias();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      contas = contas.filter((c: any) => c.empresa === allowedEmpresa);
    } else if (req.query.empresa) {
      contas = contas.filter((c: any) => c.empresa === req.query.empresa);
    }
    res.json(contas);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch contas bancarias" });
  }
});

router.post("/contas-bancarias/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deleteContaBancaria(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa) item.empresa = allowedEmpresa;
          await upsertContaBancaria(item);
        }
      } else {
        if (allowedEmpresa) data.empresa = allowedEmpresa;
        await upsertContaBancaria(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save conta bancaria" });
  }
});

// ----------------------------------------------------------------------
// PLANOS DE CONTAS
// ----------------------------------------------------------------------
router.get("/planos-contas", requireAdminAuth, async (req, res) => {
  try {
    let contas = await getAllPlanosDeContas();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      contas = contas.filter((c: any) => c.empresa === allowedEmpresa || c.empresa === 'Todos');
    } else if (req.query.empresa) {
      contas = contas.filter((c: any) => c.empresa === req.query.empresa || c.empresa === 'Todos');
    }
    res.json(contas);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch planos de contas" });
  }
});

router.post("/planos-contas/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deletePlanoDeConta(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa && item.empresa !== 'Todos') item.empresa = allowedEmpresa;
          await upsertPlanoDeConta(item);
        }
      } else {
        if (allowedEmpresa && data.empresa !== 'Todos') data.empresa = allowedEmpresa;
        await upsertPlanoDeConta(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save plano de conta" });
  }
});

// ----------------------------------------------------------------------
// FORNECEDORES
// ----------------------------------------------------------------------
router.get("/fornecedores", requireAdminAuth, async (req, res) => {
  try {
    let fornecedores = await getAllFornecedores();
    const userRole = ((req as any).user?.role || '').toLowerCase().trim();
    // pecas_servicos needs access to all workshop/parts providers regardless of enterprise filter
    if (userRole !== 'pecas_servicos') {
      const allowedEmpresa = getGlobalEmpresaFromRole(userRole);
      if (allowedEmpresa) {
        fornecedores = fornecedores.filter((f: any) =>
          !f.empresaId || f.empresaId === allowedEmpresa || f.empresaId === 'Todos' || f.empresa === allowedEmpresa
        );
      } else if (req.query.empresa && req.query.empresa !== 'Todos') {
        fornecedores = fornecedores.filter((f: any) =>
          !f.empresaId || f.empresaId === req.query.empresa || f.empresaId === 'Todos' || f.empresa === req.query.empresa
        );
      }
    }
    res.json(fornecedores);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch fornecedores" });
  }
});

router.post("/fornecedores/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const userRole = ((req as any).user?.role || '').toLowerCase().trim();
    const allowedEmpresa = userRole !== 'pecas_servicos' ? getGlobalEmpresaFromRole(userRole) : null;
    if (action === 'delete') {
      await deleteFornecedor(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa && !item.empresaId && !item.empresa) item.empresa = allowedEmpresa;
          await upsertFornecedor(item);
        }
      } else {
        if (allowedEmpresa && !data.empresaId && !data.empresa) data.empresa = allowedEmpresa;
        await upsertFornecedor(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true, id: data?.id, data });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save fornecedor" });
  }
});

router.post("/transacoes/:id/gerar-asaas", requireAnyAuth, sensitiveLimiter, async (req, res) => {
  const { id } = req.params;
  const defaultBillingType = (await getConfigValue("fin_asaas_billing_type_padrao")) || "PIX";
  const billingType = req.body?.billingType || defaultBillingType;
  const forceNew = Boolean(req.body?.forceNew);

  if (!["PIX", "BOLETO", "CREDIT_CARD", "UNDEFINED"].includes(billingType)) {
    return res.status(400).json({ error: true, message: "Tipo de cobrança inválido" });
  }

  if ((req as any).user?.role === "client" && !(await isPagamentoOnlineHabilitado())) {
    return res.status(403).json({ error: true, code: "PAYMENTS_DISABLED", message: FINANCEIRO_WHATSAPP_MSG });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const [txRows] = await currentPool.query("SELECT * FROM TransacoesFinanceiras WHERE id = ?", [id]);
    const tx = (txRows as any[])[0];

    if (!tx) {
      return res.status(404).json({ error: true, message: "Transação não encontrada" });
    }

    const user = (req as any).user;
    if (user.role === "client" && tx.clienteId !== user.id) {
      return res.status(403).json({ error: true, message: "Acesso negado: esta transação pertence a outro cliente." });
    }
    if (tx.tipo !== "receita") {
      return res.status(400).json({ error: true, message: "Apenas receitas podem ter cobranças Asaas" });
    }
    if (tx.status === "pago") {
      return res.status(400).json({ error: true, message: "Esta transação já está paga" });
    }
    if (!tx.clienteId) {
      return res.status(400).json({ error: true, message: "Transação não possui cliente vinculado" });
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [tx.clienteId]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente vinculado não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge;
    try {
      charge = await createAsaasCharge(tx, asaasCustomerId, billingType, { forceNew });
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await createAsaasCharge(tx, asaasCustomerId, billingType, { forceNew });
      } else {
        throw chargeErr;
      }
    }

    const itemCalc = (charge as any).itemCalcs?.[tx.id] || null;
    const chargeMetaPatch = JSON.stringify({
      asaasChargeCalc: itemCalc,
      asaasSplitBreakdown: (charge as any).splitBreakdown || null
    });
    await currentPool.query(
      "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = NULL, asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?), metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
      [charge.asaasPaymentId, charge.asaasPaymentUrl, itemCalc?.asaasRepasseDestinoId || null, chargeMetaPatch, tx.id]
    );
    invalidateDbCache();

    // Notifica cliente com o link gerado se configurado
    triggerFinancialNotification({ ...tx, asaasPaymentUrl: charge.asaasPaymentUrl }).catch(() => {});

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED") {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.finalValue,
      reused: charge.reused,
      qrCode,
      cliente: { id: client.id, nome: client.nome, cpf: client.cpf }
    });
  } catch (err: any) {
    console.error("Error generating Asaas charge:", err);
    res.status(err.status || 400).json({ error: true, message: err.message || "Failed to generate Asaas charge" });
  }
});

router.post("/fatura/gerar-asaas", requireClientAuth, sensitiveLimiter, async (req, res) => {
  const { billingType = "PIX", transacoesIds, forceNew, onlyOverdue, reservaId } = req.body || {};

  if (!["PIX", "BOLETO", "UNDEFINED"].includes(billingType)) {
    return res.status(400).json({ error: true, message: "Tipo de cobrança inválido para fatura." });
  }

  if (!(await isPagamentoOnlineHabilitado())) {
    return res.status(403).json({ error: true, code: "PAYMENTS_DISABLED", message: FINANCEIRO_WHATSAPP_MSG });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const user = (req as any).user;
    const todayStr = getTodayBrasiliaStr();

    const [openTxRows] = await currentPool.query(
      `SELECT * FROM TransacoesFinanceiras
       WHERE clienteId = ? AND tipo = 'receita'
         AND LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')
       ORDER BY dataVencimento ASC`,
      [user.id]
    );
    const allOpenTxs = openTxRows as any[];
    let txs: any[] = [];

    if (Boolean(onlyOverdue)) {
      const overdueEligible = allOpenTxs.filter(
        (t) =>
          isTransactionBlockingClient(t, todayStr) ||
          isBlockingReservationTransaction(t, reservaId, todayStr)
      );
      if (Array.isArray(transacoesIds) && transacoesIds.length > 0 && !reservaId) {
        const idSet = new Set(transacoesIds.map(String));
        txs = overdueEligible.filter((t) => idSet.has(String(t.id)));
      } else {
        txs = overdueEligible;
      }
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          code: "NO_OVERDUE_DEBTS",
          message: "Não há títulos vencidos em aberto para liberação."
        });
      }
    } else if (Array.isArray(transacoesIds) && transacoesIds.length > 0) {
      const idSet = new Set(transacoesIds.map(String));
      txs = allOpenTxs.filter((t) => idSet.has(String(t.id)));
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          message: "Nenhum título elegível encontrado para gerar cobrança."
        });
      }
    } else {
      // Fallback seguro (inclusive para clientes com PWA antigo em cache): cobra APENAS títulos bloqueantes
      txs = allOpenTxs.filter((t) => isTransactionBlockingClient(t, todayStr));
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          code: "NO_OVERDUE_DEBTS",
          message: "Não há títulos vencidos em aberto para gerar cobrança."
        });
      }
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [user.id]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge: any;
    const makeInvoiceCharge = async (customerId: string) => {
      if (txs.length === 1) {
        const single = await createAsaasCharge(txs[0], customerId, billingType, { forceNew: Boolean(forceNew) });
        return { ...single, bulkRef: null, totalFinalValue: single.finalValue };
      }
      return await createAsaasBulkCharge(txs, customerId, billingType, { forceNew: Boolean(forceNew) });
    };

    try {
      charge = await makeInvoiceCharge(asaasCustomerId);
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API for bulk charge. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await makeInvoiceCharge(asaasCustomerId);
      } else {
        throw chargeErr;
      }
    }

    for (const tx of txs) {
      const itemCalc = (charge as any).itemCalcs?.[tx.id] || null;
      const chargeMetaPatch = JSON.stringify({
        asaasChargeCalc: itemCalc,
        asaasSplitBreakdown: (charge as any).splitBreakdown || null
      });
      await currentPool.query(
        "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = ?, asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?), metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
        [charge.asaasPaymentId, charge.asaasPaymentUrl, charge.bulkRef || null, itemCalc?.asaasRepasseDestinoId || null, chargeMetaPatch, tx.id]
      );
    }
    invalidateDbCache();

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED") {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.totalFinalValue,
      reused: charge.reused,
      transacoesCount: txs.length,
      items: txs.map((tx) => {
        const calc = (charge as any).itemCalcs?.[tx.id];
        return {
          id: tx.id,
          descricao: tx.descricao || tx.categoria || "Cobrança",
          categoria: tx.categoria || "",
          dataVencimento: normalizeDueDateYMD(tx.dataVencimento) || tx.dataVencimento || "",
          valorOriginal: calc?.originalValue ?? Number(tx.valor || 0),
          finalValue: calc?.finalValue ?? Number(tx.valor || 0),
          isOverdue: isTransactionStrictlyOverdue(tx, todayStr),
        };
      }),
      qrCode
    });
  } catch (err: any) {
    console.error("Error generating Asaas bulk charge:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to generate Asaas charge" });
  }
});



router.post("/transacoes/gerar-asaas-lote", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const defaultBillingType = (await getConfigValue("fin_asaas_billing_type_padrao")) || "PIX";
  const { clienteId, transacoesIds, billingType = defaultBillingType, forceNew } = req.body || {};

  if (!clienteId || !transacoesIds || !Array.isArray(transacoesIds) || transacoesIds.length === 0) {
    return res.status(400).json({ error: true, message: "Parâmetros inválidos" });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const listPlaceholders = transacoesIds.map(() => '?').join(',');
    const [txRows] = await currentPool.query(
      `SELECT * FROM TransacoesFinanceiras WHERE clienteId = ? AND id IN (${listPlaceholders}) AND tipo = 'receita' AND status NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')`,
      [clienteId, ...transacoesIds]
    );
    const txs = (txRows as any[]);

    if (txs.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhuma transação elegível encontrada." });
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [clienteId]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge: any;
    const makeCharge = async (customerId: string) => {
      if (txs.length === 1) {
        const single = await createAsaasCharge(txs[0], customerId, billingType || "PIX", { forceNew: Boolean(forceNew) });
        return { ...single, bulkRef: null, totalFinalValue: single.finalValue };
      } else {
        return await createAsaasBulkCharge(txs, customerId, billingType || "PIX", { forceNew: Boolean(forceNew) });
      }
    };

    try {
      charge = await makeCharge(asaasCustomerId);
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await makeCharge(asaasCustomerId);
      } else {
        throw chargeErr;
      }
    }

    // Associa o ID, a URL e o BatchId (se lote) a todas as transações incluídas
    for (const tx of txs) {
      const itemCalc = (charge as any).itemCalcs?.[tx.id] || null;
      const chargeMetaPatch = JSON.stringify({
        asaasChargeCalc: itemCalc,
        asaasSplitBreakdown: (charge as any).splitBreakdown || null
      });
      await currentPool.query(
        "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = ?, asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?), metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
        [charge.asaasPaymentId, charge.asaasPaymentUrl, charge.bulkRef || null, itemCalc?.asaasRepasseDestinoId || null, chargeMetaPatch, tx.id]
      );
    }
    invalidateDbCache();

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED" || !billingType) {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.totalFinalValue,
      reused: charge.reused,
      qrCode,
      cliente: { id: client.id, nome: client.nome, cpf: client.cpf },
      transacoes: txs
    });
  } catch (err: any) {
    console.error("Error generating Asaas batch charge:", err);
    res.status(err.status || 400).json({ error: true, message: err.message || "Failed to generate Asaas batch charge" });
  }
});


// ----------------------------------------------------------------------
// CENTROS DE CUSTO
// ----------------------------------------------------------------------
router.get("/centros-custo", requireAdminAuth, async (req, res) => {
  try {
    let centros = await getAllCentrosDeCusto();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      centros = centros.filter((c: any) => c.empresa === allowedEmpresa || c.empresa === 'Todos');
    } else if (req.query.empresa) {
      centros = centros.filter((c: any) => c.empresa === req.query.empresa || c.empresa === 'Todos');
    }
    res.json(centros);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch centros de custo" });
  }
});

router.post("/centros-custo/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deleteCentroDeCusto(data.id || data);
      res.json({ success: true, message: "Centro de Custo deleted" });
    } else {
      if (allowedEmpresa && data.empresa !== allowedEmpresa) {
        data.empresa = allowedEmpresa;
      }
      await upsertCentroDeCusto(data);
      res.json({ success: true, message: "Centro de Custo saved successfully" });
    }
  } catch (err: any) {
    console.error("Error saving Centro de Custo:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save Centro de Custo" });
  }
});

// ----------------------------------------------------------------------
// CONFIGURAÇÕES GLOBAIS (TAXA DE JUROS + INTEGRAÇÃO ASAAS + LANÇAMENTOS PADRÃO)
// ----------------------------------------------------------------------
router.get("/configuracoes", requireAdminAuth, async (req, res) => {
  try {
    const allConfigs = await getAllConfigValues();
    const rawJuros = allConfigs.get('fin_taxa_juros_mensal');
    const rawMulta = allConfigs.get('fin_taxa_multa_atraso');
    const taxaJurosMensal = rawJuros !== null && rawJuros !== undefined && rawJuros.trim() !== '' ? rawJuros : '2.2';
    const taxaMultaAtraso = rawMulta !== null && rawMulta !== undefined && rawMulta.trim() !== '' ? rawMulta : '0';
    const asaasContaBancariaId = allConfigs.get('fin_asaas_conta_bancaria_id') || '';
    const asaasContaMexicanoId = allConfigs.get('fin_asaas_conta_mexicano') || '';
    const asaasContaValeId = allConfigs.get('fin_asaas_conta_vale') || '';
    const asaasContaMarinaId = allConfigs.get('fin_asaas_conta_marina') || '';
    const asaasTaxaPlanoContasId = allConfigs.get('fin_asaas_taxa_plano_contas_id') || '';
    const asaasTaxaCentroCustoId = allConfigs.get('fin_asaas_taxa_centro_custo_id') || '';
    const fin_asaas_split_enabled = allConfigs.get('fin_asaas_split_enabled') === '1';
    const diasFaturaAtual = allConfigs.get('fin_asaas_dias_fatura_atual') || '30';
    const billingTypePadrao = allConfigs.get('fin_asaas_billing_type_padrao') || 'PIX';
    const registrarTaxaGatewayRaw = allConfigs.get('fin_asaas_registrar_taxa_gateway');
    const registrarTaxaGateway = registrarTaxaGatewayRaw === null || registrarTaxaGatewayRaw === undefined
      ? true
      : registrarTaxaGatewayRaw === '1';

    // Padrão de Lançamento de Venda (Mexicano)
    const vendaPadraoEmpresa = allConfigs.get('venda_padrao_empresa') || 'Mexicano';
    const vendaPadraoPlanoContasId = allConfigs.get('venda_padrao_plano_contas_id') || '';
    const vendaPadraoCentroCustoId = allConfigs.get('venda_padrao_centro_custo_id') || '';
    const vendaPadraoContaBancariaId = allConfigs.get('venda_padrao_conta_bancaria_id') || '';
    const vendaPadraoCategoria = allConfigs.get('venda_padrao_categoria') || 'Venda de Cota';

    // Padrão de Lançamento de Taxa de Administração
    const taxaAdmPadraoEmpresa = allConfigs.get('taxa_adm_padrao_empresa') || 'Vale Administradora';
    const taxaAdmPadraoPlanoContasId = allConfigs.get('taxa_adm_padrao_plano_contas_id') || '';
    const taxaAdmPadraoCentroCustoId = allConfigs.get('taxa_adm_padrao_centro_custo_id') || '';
    const taxaAdmPadraoContaBancariaId = allConfigs.get('taxa_adm_padrao_conta_bancaria_id') || '';
    const taxaAdmPadraoCategoria = allConfigs.get('taxa_adm_padrao_categoria') || 'Taxa de Administração';
    const taxaAdmPadraoValor = allConfigs.get('taxa_adm_padrao_valor') || '850.00';

    res.json({
      success: true,
      configuracoes: {
        taxaJurosMensal,
        taxaMultaAtraso,
        asaasContaBancariaId,
        asaasContaMexicanoId,
        asaasContaValeId,
        asaasContaMarinaId,
        asaasTaxaPlanoContasId,
        asaasTaxaCentroCustoId,
        fin_asaas_split_enabled,
        diasFaturaAtual,
        billingTypePadrao,
        registrarTaxaGateway,
        vendaPadraoEmpresa,
        vendaPadraoPlanoContasId,
        vendaPadraoCentroCustoId,
        vendaPadraoContaBancariaId,
        vendaPadraoCategoria,
        taxaAdmPadraoEmpresa,
        taxaAdmPadraoPlanoContasId,
        taxaAdmPadraoCentroCustoId,
        taxaAdmPadraoContaBancariaId,
        taxaAdmPadraoCategoria,
        taxaAdmPadraoValor
      }
    });
  } catch (err: any) {
    console.error("[Configuracoes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch configuracoes" });
  }
});

router.post("/configuracoes", requireAdminAuth, async (req, res) => {
  try {
    const {
      taxaJurosMensal,
      taxaMultaAtraso,
      asaasContaBancariaId,
      asaasContaMexicanoId,
      asaasContaValeId,
      asaasContaMarinaId,
      asaasTaxaPlanoContasId,
      asaasTaxaCentroCustoId,
      fin_asaas_split_enabled,
      diasFaturaAtual,
      billingTypePadrao,
      registrarTaxaGateway,
      vendaPadraoEmpresa,
      vendaPadraoPlanoContasId,
      vendaPadraoCentroCustoId,
      vendaPadraoContaBancariaId,
      vendaPadraoCategoria,
      taxaAdmPadraoEmpresa,
      taxaAdmPadraoPlanoContasId,
      taxaAdmPadraoCentroCustoId,
      taxaAdmPadraoContaBancariaId,
      taxaAdmPadraoCategoria,
      taxaAdmPadraoValor
    } = req.body;

    if (taxaJurosMensal !== undefined) {
      await setConfigValue('fin_taxa_juros_mensal', String(taxaJurosMensal));
    }
    if (taxaMultaAtraso !== undefined) {
      await setConfigValue('fin_taxa_multa_atraso', String(taxaMultaAtraso));
    }
    if (asaasContaBancariaId !== undefined) {
      await setConfigValue('fin_asaas_conta_bancaria_id', String(asaasContaBancariaId));
    }
    if (asaasContaMexicanoId !== undefined) {
      await setConfigValue('fin_asaas_conta_mexicano', String(asaasContaMexicanoId));
    }
    if (asaasContaValeId !== undefined) {
      await setConfigValue('fin_asaas_conta_vale', String(asaasContaValeId));
    }
    if (asaasContaMarinaId !== undefined) {
      await setConfigValue('fin_asaas_conta_marina', String(asaasContaMarinaId));
    }
    if (asaasTaxaPlanoContasId !== undefined) {
      await setConfigValue('fin_asaas_taxa_plano_contas_id', String(asaasTaxaPlanoContasId));
    }
    if (asaasTaxaCentroCustoId !== undefined) {
      await setConfigValue('fin_asaas_taxa_centro_custo_id', String(asaasTaxaCentroCustoId));
    }
    if (fin_asaas_split_enabled !== undefined) {
      await setConfigValue('fin_asaas_split_enabled', fin_asaas_split_enabled === '1' || fin_asaas_split_enabled === true ? '1' : '0');
    }
    if (diasFaturaAtual !== undefined) {
      await setConfigValue('fin_asaas_dias_fatura_atual', String(Math.max(1, Number(diasFaturaAtual) || 30)));
    }
    if (billingTypePadrao !== undefined) {
      await setConfigValue('fin_asaas_billing_type_padrao', String(billingTypePadrao));
    }
    if (registrarTaxaGateway !== undefined) {
      await setConfigValue('fin_asaas_registrar_taxa_gateway', registrarTaxaGateway === '1' || registrarTaxaGateway === true ? '1' : '0');
    }

    // Salvar padrão de lançamento de Venda
    if (vendaPadraoEmpresa !== undefined) await setConfigValue('venda_padrao_empresa', String(vendaPadraoEmpresa));
    if (vendaPadraoPlanoContasId !== undefined) await setConfigValue('venda_padrao_plano_contas_id', String(vendaPadraoPlanoContasId));
    if (vendaPadraoCentroCustoId !== undefined) await setConfigValue('venda_padrao_centro_custo_id', String(vendaPadraoCentroCustoId));
    if (vendaPadraoContaBancariaId !== undefined) await setConfigValue('venda_padrao_conta_bancaria_id', String(vendaPadraoContaBancariaId));
    if (vendaPadraoCategoria !== undefined) await setConfigValue('venda_padrao_categoria', String(vendaPadraoCategoria));

    // Salvar padrão de lançamento de Taxa de Administração
    if (taxaAdmPadraoEmpresa !== undefined) await setConfigValue('taxa_adm_padrao_empresa', String(taxaAdmPadraoEmpresa));
    if (taxaAdmPadraoPlanoContasId !== undefined) await setConfigValue('taxa_adm_padrao_plano_contas_id', String(taxaAdmPadraoPlanoContasId));
    if (taxaAdmPadraoCentroCustoId !== undefined) await setConfigValue('taxa_adm_padrao_centro_custo_id', String(taxaAdmPadraoCentroCustoId));
    if (taxaAdmPadraoContaBancariaId !== undefined) await setConfigValue('taxa_adm_padrao_conta_bancaria_id', String(taxaAdmPadraoContaBancariaId));
    if (taxaAdmPadraoCategoria !== undefined) await setConfigValue('taxa_adm_padrao_categoria', String(taxaAdmPadraoCategoria));
    if (taxaAdmPadraoValor !== undefined) await setConfigValue('taxa_adm_padrao_valor', String(taxaAdmPadraoValor));

    invalidateDbCache();
    const io = (req.app as any).locals.io;
    if (io) io.emit('finance_config_update', req.body);

    res.json({ success: true });
  } catch (err: any) {
    console.error("[Post Configuracoes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save configuracoes" });
  }
});

router.get("/asaas-status/:paymentId", requireAnyAuth, async (req, res) => {
  try {
    const rawId = String(req.params.paymentId || "").trim();
    const user = (req as any).user;
    const clienteId = user?.role === "client" 
      ? String(user.id || "").trim() 
      : String(req.query.clienteId || user?.id || "").trim();
    if (!rawId) {
      return res.status(400).json({ error: true, message: "paymentId ausente" });
    }

    let resolvedPaymentId = rawId.startsWith("pay_") ? rawId : "";
    const currentPool = getDbPool();

    if (currentPool) {
      if (resolvedPaymentId) {
        let query = "SELECT status, clienteId FROM TransacoesFinanceiras WHERE asaasPaymentId = ? AND tipo = 'receita'";
        const params: any[] = [resolvedPaymentId];
        if (user?.role === "client") {
          query += " AND clienteId = ?";
          params.push(user.id);
        }
        const [rows] = await currentPool.query(query, params);
        const txs = rows as any[];
        if (user?.role === "client" && txs.length === 0) {
          return res.status(403).json({ error: true, message: "Acesso negado a este pagamento." });
        }
        if (txs.length > 0 && txs.every((t) => t.status === "pago")) {
          invalidateDbCache();
          return res.json({ success: true, paid: true, status: "RECEIVED" });
        }
      } else if (rawId === "bulk" && clienteId) {
        const [rows] = await currentPool.query(
          "SELECT asaasPaymentId, status FROM TransacoesFinanceiras WHERE clienteId = ? AND tipo = 'receita' AND asaasPaymentId IS NOT NULL ORDER BY dataVencimento ASC",
          [clienteId]
        );
        const txs = rows as any[];
        const openWithPayId = txs.find((t) => t.status !== "pago" && t.asaasPaymentId);
        if (openWithPayId) {
          resolvedPaymentId = openWithPayId.asaasPaymentId;
        } else if (txs.length > 0 && txs.every((t) => t.status === "pago")) {
          invalidateDbCache();
          return res.json({ success: true, paid: true, status: "RECEIVED" });
        }
      } else {
        const [rows] = await currentPool.query(
          "SELECT asaasPaymentId, status, clienteId FROM TransacoesFinanceiras WHERE id = ? LIMIT 1",
          [rawId]
        );
        const tx = (rows as any[])[0];
        if (tx) {
          if (user?.role === "client" && tx.clienteId !== user.id) {
            return res.status(403).json({ error: true, message: "Acesso negado a esta transação." });
          }
          if (tx.status === "pago") {
            invalidateDbCache();
            return res.json({ success: true, paid: true, status: "RECEIVED" });
          }
          if (tx.asaasPaymentId) {
            resolvedPaymentId = tx.asaasPaymentId;
          }
        }
      }
    }

    if (!resolvedPaymentId) {
      return res.json({ success: true, paid: false, status: "PENDING" });
    }

    // Check directly on Asaas API in case webhook has not arrived yet (e.g., localhost or delay)
    const payment = await asaasFetch(`/payments/${resolvedPaymentId}`);
    const paidStatuses = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
    const isPaid = paidStatuses.includes(String(payment?.status || ""));

    if (isPaid) {
      const io = (req.app as any)?.locals?.io;
      await reconcileAsaasPaidPayment(payment, "PAYMENT_RECEIVED", io);
    }

    return res.json({
      success: true,
      paid: isPaid,
      status: payment?.status || "PENDING"
    });
  } catch (err: any) {
    return res.json({ success: false, paid: false, message: err.message });
  }
});

// ----------------------------------------------------------------------
// INTEGRAÇÃO ERP GEMP (FIREBIRD 5.0 - READ ONLY PREVIEW & IMPORT)
// ----------------------------------------------------------------------
router.get("/gemp/auto-sync", requireAdminAuth, async (_req, res) => {
  try {
    const val = await getConfigValue("gemp_auto_sync_ativa");
    res.json({ success: true, autoSyncAtiva: val === "1" });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Falha ao consultar config GEMP." });
  }
});

router.post("/gemp/auto-sync", requireAdminAuth, async (req, res) => {
  try {
    const ativa = Boolean(req.body?.autoSyncAtiva);
    await setConfigValue("gemp_auto_sync_ativa", ativa ? "1" : "0");
    res.json({ success: true, autoSyncAtiva: ativa });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar config GEMP." });
  }
});

router.get("/gemp/preview", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let empresas: GempEmpresaKey[] = ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"];

    if (allowedEmpresa === "Mexicano") {
      empresas = ["MEXICANO"];
    } else if (allowedEmpresa === "Vale Administradora") {
      empresas = ["VALE_ADMINISTRADORA"];
    } else if (allowedEmpresa === "Marina Velho Chico") {
      empresas = ["MARINA"];
    } else if (req.query.empresas) {
      const raw = String(req.query.empresas)
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is GempEmpresaKey => s === "MEXICANO" || s === "VALE_ADMINISTRADORA" || s === "MARINA");
      if (raw.length > 0) empresas = raw;
    }

    let tipos: ("receita" | "despesa")[] = ["receita", "despesa"];
    if (req.query.tipos) {
      const rawTipos = String(req.query.tipos)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is "receita" | "despesa" => s === "receita" || s === "despesa");
      if (rawTipos.length > 0) tipos = rawTipos;
    }

    const escopoRaw = String(req.query.escopo || "abertos_e_quitados_corte");
    const escopo = ["abertos_e_quitados_corte", "apenas_abertos", "todo_historico"].includes(escopoRaw)
      ? (escopoRaw as "abertos_e_quitados_corte" | "apenas_abertos" | "todo_historico")
      : "abertos_e_quitados_corte";

    const dataCorteQuitados = req.query.dataCorteQuitados ? String(req.query.dataCorteQuitados) : undefined;
    const lastSyncAt = await getConfigValue("gemp_last_sync_at");

    const result = await fetchGempPreview({
      empresas,
      tipos,
      escopo,
      dataCorteQuitados,
    });

    return res.json({
      ...result,
      lastSyncAt: lastSyncAt || null,
    });
  } catch (err: any) {
    console.error("[GEMP Preview Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao consultar o banco de dados do ERP GEMP.",
    });
  }
});

router.post("/gemp/import", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const {
      items,
      contaBancariaIdPadrao,
      planoContasReceitaIdPadrao,
      planoContasDespesaIdPadrao,
      centroCustoIdPadrao,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhum lançamento selecionado para importação." });
    }

    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    const filteredItems = allowedEmpresa
      ? items.filter((item: any) => item.empresa === allowedEmpresa)
      : items;

    const result = await importGempItemsToDb({
      items: filteredItems,
      contaBancariaIdPadrao: contaBancariaIdPadrao || null,
      planoContasReceitaIdPadrao: planoContasReceitaIdPadrao || null,
      planoContasDespesaIdPadrao: planoContasDespesaIdPadrao || null,
      centroCustoIdPadrao: centroCustoIdPadrao || null,
    });

    const syncTimestamp = new Date().toISOString();
    await setConfigValue("gemp_last_sync_at", syncTimestamp);

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_import", count: result.insertedOrUpdated });
    }

    return res.json({
      success: true,
      ...result,
      lastSyncAt: syncTimestamp,
    });
  } catch (err: any) {
    console.error("[GEMP Import Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao importar lançamentos do ERP GEMP.",
    });
  }
});

router.post("/gemp/sync-incremental", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    const { apenasClientes, apenasClientesVinculados, empresas, tipos } = req.body || {};

    let targetEmpresas: GempEmpresaKey[] | undefined = undefined;
    if (allowedEmpresa === "Mexicano") {
      targetEmpresas = ["MEXICANO"];
    } else if (allowedEmpresa === "Vale Administradora") {
      targetEmpresas = ["VALE_ADMINISTRADORA"];
    } else if (allowedEmpresa === "Marina Velho Chico") {
      targetEmpresas = ["MARINA"];
    } else if (Array.isArray(empresas) && empresas.length > 0) {
      const valid = empresas
        .map((s: any) => String(s).trim().toUpperCase())
        .filter((s: string): s is GempEmpresaKey => s === "MEXICANO" || s === "VALE_ADMINISTRADORA" || s === "MARINA");
      if (valid.length > 0) targetEmpresas = valid;
    }

    const validTipos = Array.isArray(tipos)
      ? tipos.filter((t: any): t is "receita" | "despesa" => t === "receita" || t === "despesa")
      : undefined;

    const result = await syncGempDailyIncremental({
      apenasClientes: Boolean(apenasClientes),
      apenasClientesVinculados: Boolean(apenasClientesVinculados),
      empresas: targetEmpresas,
      tipos: validTipos && validTipos.length > 0 ? validTipos : undefined,
    });
    const io = (req.app as any)?.locals?.io;
    if (io && result.insertedOrUpdated > 0) {
      io.emit("finance_updated", { source: "gemp_incremental_sync", count: result.insertedOrUpdated });
    }

    return res.json({
      success: true,
      ...result,
      lastSyncAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[GEMP Sync Incremental Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha na sincronização diária com o ERP GEMP.",
    });
  }
});

router.post("/gemp/clear", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let target: GempEmpresaKey | "TODOS" = "TODOS";
    if (allowedEmpresa === "Mexicano") {
      target = "MEXICANO";
    } else if (allowedEmpresa === "Vale Administradora") {
      target = "VALE_ADMINISTRADORA";
    } else if (allowedEmpresa === "Marina Velho Chico") {
      target = "MARINA";
    } else if (
      req.body?.origemEmpresa === "MEXICANO" ||
      req.body?.origemEmpresa === "VALE_ADMINISTRADORA" ||
      req.body?.origemEmpresa === "MARINA"
    ) {
      target = req.body.origemEmpresa;
    }

    const result = await clearGempImportedItems(target);

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_clear", count: result.deletedCount });
    }

    return res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error("[GEMP Clear Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao remover lançamentos migrados do GEMP.",
    });
  }
});

// ----------------------------------------------------------------------
// GEMP ESTRUTURA & CONCILIAÇÃO ASAAS <-> GEMP
// ----------------------------------------------------------------------
router.get("/gemp/estrutura-preview", requireAdminAuth, async (req, res) => {
  try {
    const result = await fetchGempStructurePreview();
    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Estrutura Preview Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao consultar estrutura no ERP GEMP."
    });
  }
});

router.post("/gemp/sync-estrutura", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const structResult = await syncGempStructuralCatalogs();
    const repairResult = await repairAsaasGempProtection();
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", {
        source: "gemp_sync_estrutura",
        planos: structResult.planosSincronizados,
        contas: structResult.contasSincronizadas,
        centros: structResult.centrosSincronizados,
        fornecedores: structResult.fornecedoresSincronizados
      });
    }

    return res.json({
      ...structResult,
      ...repairResult
    });
  } catch (err: any) {
    console.error("[GEMP Sync Estrutura Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao sincronizar cadastros estruturais do GEMP."
    });
  }
});

router.get("/gemp/conciliacao", requireAdminAuth, async (req, res) => {
  try {
    const result = await getGempConciliacaoQueue();
    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Conciliacao Queue Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao carregar fila de conciliação Asaas <-> GEMP."
    });
  }
});

router.post("/gemp/conciliacao/:id/marcar-conciliado", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const observacao = typeof req.body?.observacao === "string" ? req.body.observacao : undefined;
    const user = (req as any).user;
    const operador = user?.name || user?.username || user?.email || user?.role || "Admin";

    const result = await marcarConciliadoGemp(id, observacao, operador);
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_marcar_conciliado", id });
    }

    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Marcar Conciliado Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao marcar título como conciliado no GEMP."
    });
  }
});

// ----------------------------------------------------------------------
// GEMP CLIENTES (IMPORTAÇÃO SELETIVA) & ENVIO DE LANÇAMENTOS AO GEMP
// ----------------------------------------------------------------------
router.get("/gemp/clientes-preview", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let empresaKey: GempEmpresaKey = "MARINA";
    if (allowedEmpresa === "Mexicano") empresaKey = "MEXICANO";
    else if (allowedEmpresa === "Vale Administradora") empresaKey = "VALE_ADMINISTRADORA";
    else if (allowedEmpresa === "Marina Velho Chico") empresaKey = "MARINA";
    else {
      const q = String(req.query.empresa || "MARINA").trim().toUpperCase();
      if (q === "MEXICANO" || q === "VALE_ADMINISTRADORA" || q === "MARINA") {
        empresaKey = q;
      }
    }

    const result = await fetchGempClientesPreview(empresaKey);
    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Clientes Preview Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao consultar clientes no ERP GEMP."
    });
  }
});

router.post("/gemp/clientes-import", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let empresaKey: GempEmpresaKey = "MARINA";
    const reqEmp = String(req.body?.empresaKey || "MARINA").trim().toUpperCase();
    if (allowedEmpresa === "Mexicano") empresaKey = "MEXICANO";
    else if (allowedEmpresa === "Vale Administradora") empresaKey = "VALE_ADMINISTRADORA";
    else if (allowedEmpresa === "Marina Velho Chico") empresaKey = "MARINA";
    else if (reqEmp === "MEXICANO" || reqEmp === "VALE_ADMINISTRADORA" || reqEmp === "MARINA") {
      empresaKey = reqEmp;
    }

    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: true, message: "Selecione ao menos um cliente para importar ou vincular." });
    }

    const result = await importGempClientesSelected({ empresaKey, items });

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("db_updated", { source: "gemp_clientes_import" });
      io.emit("marina_update", { action: "gemp_clientes_import" });
    }

    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Clientes Import Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao importar clientes do ERP GEMP."
    });
  }
});

router.post("/gemp/enviar-lancamento", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const userRole = String((req as any).user?.role || "");
    if (!isAdminOrFinanceiroRole(userRole)) {
      return res.status(403).json({
        error: true,
        message: "Apenas Administrador ou Financeiro pode enviar lançamentos diretamente ao GEMP. Utilize a fila de conferência."
      });
    }
    const allowedEmpresa = getGlobalEmpresaFromRole(userRole);
    const rawIds: string[] = [];
    if (typeof req.body?.transacaoId === "string" && req.body.transacaoId) {
      rawIds.push(req.body.transacaoId);
    }
    if (Array.isArray(req.body?.transacaoIds)) {
      for (const id of req.body.transacaoIds) {
        if (typeof id === "string" && id) rawIds.push(id);
      }
    }
    if (rawIds.length === 0) {
      return res.status(400).json({ error: true, message: "Informe ao menos uma transação para envio ao GEMP." });
    }

    const pool = getDbPool();
    if (allowedEmpresa && pool) {
      const [rows]: any = await pool.query("SELECT id, empresa FROM TransacoesFinanceiras WHERE id IN (?)", [rawIds]);
      const unauthorized = (rows || []).find((r: any) => r.empresa && r.empresa !== allowedEmpresa);
      if (unauthorized) {
        return res.status(403).json({ error: true, message: "Acesso negado para enviar lançamentos de outra empresa." });
      }
    }

    const user = (req as any).user;
    const operadorNome = user?.nome || user?.name || user?.username || "Sistema";
    const result = await pushTransacoesToGemp(rawIds, operadorNome);

    const io = (req.app as any)?.locals?.io;
    if (io && result.sent > 0) {
      io.emit("finance_updated", { source: "gemp_push", sent: result.sent });
    }

    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Enviar Lancamento Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao enviar lançamento para o ERP GEMP."
    });
  }
});

// ----------------------------------------------------------------------
// CONFERÊNCIA & APROVAÇÕES ANTES DO ENVIO AO ERP GEMP
// ----------------------------------------------------------------------

function detectConferenciaOrigem(row: any, meta: any): 'MARINA_COMBUSTIVEL' | 'MARINA_CAIXA' | 'MARINA_MANUAL' | 'OUTROS' {
  const explicit = String(meta?.conferencia?.origem || '').toUpperCase().trim();
  if (explicit === 'MARINA_COMBUSTIVEL' || explicit === 'MARINA_CAIXA' || explicit === 'MARINA_MANUAL' || explicit === 'OUTROS') {
    return explicit;
  }
  if (String(row?.categoria || '').toLowerCase() === 'combustivel') return 'MARINA_COMBUSTIVEL';
  if (String(row?.id || '').startsWith('tf_cx_')) return 'MARINA_CAIXA';
  if (meta?.conferencia?.empresaOrigem === 'Marina Velho Chico') return 'MARINA_MANUAL';
  return 'OUTROS';
}

router.get("/conferencia/resumo", requireAdminAuth, async (req, res) => {
  try {
    const userRole = String((req as any).user?.role || '');
    if (!isAdminOrFinanceiroRole(userRole)) {
      return res.status(403).json({ error: true, message: "Acesso restrito ao Administrador e Financeiro." });
    }
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });
    await ensureConferenciaColumn();

    const [rows]: any = await pool.query(
      `SELECT id, tipo, categoria, valor, dataVencimento, status, descricao, clienteId, embarcacaoId, empresa, operador, metodoPagamento, conferenciaStatus, metadata, createdAt
       FROM TransacoesFinanceiras
       WHERE (conferenciaStatus = 'pendente' OR status = 'aguardando_aprovacao')
         AND status != 'cancelado'
       ORDER BY createdAt DESC`
    );

    const pendingRows = (rows || []) as any[];
    let totalValorPendente = 0;
    const porOrigem = { combustivelMarina: 0, caixaMarina: 0, outros: 0 };

    const topIdsClientes = new Set<string>();
    const topIdsBoats = new Set<string>();
    const top5 = pendingRows.slice(0, 5);

    for (const r of pendingRows) {
      totalValorPendente += Number(r.valor || 0);
      const meta = parseJsonSafe(r.metadata) || {};
      const origem = detectConferenciaOrigem(r, meta);
      if (origem === 'MARINA_COMBUSTIVEL') porOrigem.combustivelMarina++;
      else if (origem === 'MARINA_CAIXA') porOrigem.caixaMarina++;
      else porOrigem.outros++;
    }
    for (const r of top5) {
      if (r.clienteId) topIdsClientes.add(String(r.clienteId));
      if (r.embarcacaoId) topIdsBoats.add(String(r.embarcacaoId));
    }

    const clienteNomeMap = new Map<string, string>();
    const boatNomeMap = new Map<string, string>();

    if (topIdsClientes.size > 0) {
      const [cRows]: any = await pool.query("SELECT id, nome FROM Clientes WHERE id IN (?)", [Array.from(topIdsClientes)]);
      for (const c of cRows || []) clienteNomeMap.set(String(c.id), c.nome);
    }
    if (topIdsBoats.size > 0) {
      const [bRows]: any = await pool.query("SELECT id, nome, numero FROM Embarcacoes WHERE id IN (?)", [Array.from(topIdsBoats)]);
      for (const b of bRows || []) boatNomeMap.set(String(b.id), b.numero ? `${b.nome} (${b.numero})` : b.nome);
      const [pvRows]: any = await pool.query("SELECT id, nome FROM PasseiosValeEmbarcacoes WHERE id IN (?)", [Array.from(topIdsBoats)]).catch(() => [[]]);
      for (const b of pvRows || []) if (!boatNomeMap.has(String(b.id))) boatNomeMap.set(String(b.id), b.nome);
    }

    const recentes = top5.map(r => {
      const meta = parseJsonSafe(r.metadata) || {};
      const conf = meta.conferencia || {};
      const origem = detectConferenciaOrigem(r, meta);
      return {
        id: r.id,
        tipo: r.tipo,
        categoria: r.categoria,
        origem,
        valor: Number(r.valor || 0),
        dataVencimento: r.dataVencimento,
        descricao: r.descricao,
        observacao: meta?.observacao || conf?.observacao || null,
        empresa: r.empresa,
        empresaDestinoSugerida: conf.empresaDestinoSugerida || r.empresa || 'Vale Administradora',
        litros: conf.litros || meta.litros || null,
        clienteId: r.clienteId,
        clienteNome: clienteNomeMap.get(String(r.clienteId || '')) || null,
        embarcacaoId: r.embarcacaoId,
        embarcacaoNome: boatNomeMap.get(String(r.embarcacaoId || '')) || null,
        solicitadoPor: conf.solicitadoPor || r.operador || 'Marina',
        solicitadoEm: conf.solicitadoEm || r.createdAt,
      };
    });

    return res.json({
      success: true,
      pendentesCount: pendingRows.length,
      totalValorPendente: Number(totalValorPendente.toFixed(2)),
      porOrigem,
      recentes,
    });
  } catch (err: any) {
    console.error("[Conferencia Resumo Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao carregar resumo da conferência." });
  }
});

router.get("/conferencia/pendentes", requireAdminAuth, async (req, res) => {
  try {
    const userRole = String((req as any).user?.role || '');
    if (!isAdminOrFinanceiroRole(userRole)) {
      return res.status(403).json({ error: true, message: "Acesso restrito ao Administrador e Financeiro." });
    }
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });
    await ensureConferenciaColumn();

    const filterStatus = String(req.query.status || 'pendente').toLowerCase().trim();
    const filterOrigem = String(req.query.origem || '').toUpperCase().trim();
    const filterEmpresa = String(req.query.empresa || '').trim();

    const [
      [rows],
      [clientesRows],
      [boatsRows],
      [pvBoatsRows],
      planos,
      contas,
      centros,
    ]: any = await Promise.all([
      pool.query(
        `SELECT * FROM TransacoesFinanceiras
         WHERE conferenciaStatus IS NOT NULL OR status = 'aguardando_aprovacao'
         ORDER BY createdAt DESC
         LIMIT 500`
      ),
      pool.query("SELECT id, nome, cpf FROM Clientes"),
      pool.query("SELECT id, nome, numero, modelo, tipo FROM Embarcacoes"),
      pool.query("SELECT id, nome, tipo FROM PasseiosValeEmbarcacoes").catch(() => [[]]),
      getAllPlanosDeContas(),
      getAllContasBancarias(),
      getAllCentrosDeCusto(),
    ]);

    const clienteMap = new Map<string, any>();
    for (const c of clientesRows || []) clienteMap.set(String(c.id), c);

    const boatMap = new Map<string, any>();
    for (const b of boatsRows || []) boatMap.set(String(b.id), b);
    for (const b of pvBoatsRows || []) if (!boatMap.has(String(b.id))) boatMap.set(String(b.id), { ...b, numero: null, modelo: b.nome });

    const planoMap = new Map<string, any>();
    for (const p of planos || []) planoMap.set(String(p.id), p);

    const contaMap = new Map<string, any>();
    for (const cb of contas || []) contaMap.set(String(cb.id), cb);

    const centroMap = new Map<string, any>();
    for (const cc of centros || []) centroMap.set(String(cc.id), cc);

    const counts = { pendente: 0, aprovado: 0, rejeitado: 0 };
    let totalPendenteValor = 0;

    const enrichedAll = (rows || []).map((r: any) => {
      const meta = parseJsonSafe(r.metadata) || {};
      const conf = meta.conferencia || {};
      const effectiveConfStatus: 'pendente' | 'aprovado' | 'rejeitado' =
        r.conferenciaStatus === 'aprovado' || conf.status === 'aprovado'
          ? 'aprovado'
          : (r.conferenciaStatus === 'rejeitado' || conf.status === 'rejeitado')
            ? 'rejeitado'
            : (r.status === 'cancelado' ? 'rejeitado' : 'pendente');

      if (effectiveConfStatus === 'pendente') {
        counts.pendente++;
        totalPendenteValor += Number(r.valor || 0);
      } else if (effectiveConfStatus === 'aprovado') {
        counts.aprovado++;
      } else {
        counts.rejeitado++;
      }

      const cli = clienteMap.get(String(r.clienteId || ''));
      const boat = boatMap.get(String(r.embarcacaoId || ''));
      const plano = planoMap.get(String(r.planoContasId || ''));
      const conta = contaMap.get(String(r.contaBancariaId || ''));
      const centro = centroMap.get(String(r.centroCustoId || ''));
      const origem = detectConferenciaOrigem(r, meta);

      return {
        ...r,
        metadata: meta,
        observacao: meta?.observacao || conf?.observacao || null,
        conferenciaStatus: effectiveConfStatus,
        conferenciaOrigem: origem,
        clienteNome: cli?.nome || meta?.gempClienteNome || null,
        clienteCpf: cli?.cpf || null,
        embarcacaoNome: boat ? (boat.numero ? `${boat.nome} (${boat.numero})` : boat.nome) : null,
        embarcacaoTipo: boat?.tipo || null,
        embarcacaoEmpresa: null,
        planoContasDescricao: plano ? (plano.codigo ? `${plano.codigo} - ${plano.descricao}` : plano.descricao) : null,
        contaBancariaNome: conta?.nome || null,
        centroCustoNome: centro?.nome || null,
      };
    });

    const items = enrichedAll.filter((item: any) => {
      if (filterStatus !== 'todos' && item.conferenciaStatus !== filterStatus) return false;
      if (filterOrigem && filterOrigem !== 'TODAS' && item.conferenciaOrigem !== filterOrigem) return false;
      if (filterEmpresa && filterEmpresa !== 'Todos' && item.empresa !== filterEmpresa) return false;
      return true;
    });

    return res.json({
      success: true,
      counts,
      totalPendenteValor: Number(totalPendenteValor.toFixed(2)),
      items,
    });
  } catch (err: any) {
    console.error("[Conferencia List Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao listar itens de conferência." });
  }
});

const VALE_FUEL_PLANO_CONTAS_ID = 'gemp_pc_3_00_010'; // 3.00.010 RECEBIMENTO COMBUSTIVEL (GEMP CODPLANO 171)
const VALE_FUEL_CONTA_BANCARIA_ID = 'gemp_bco_1_8573_2204'; // BANCO DO BRASIL ADM (GEMP CODBANCO 2)

async function buildShortValeFuelDescription(
  existing: any,
  meta: any,
  embarcacaoId: string | null
): Promise<string> {
  const rawLitros = meta?.litros ?? meta?.conferencia?.litros;
  let litrosStr = '';
  if (rawLitros !== undefined && rawLitros !== null && String(rawLitros).trim() !== '') {
    const n = Number(String(rawLitros).replace(',', '.'));
    if (Number.isFinite(n) && n > 0) litrosStr = Number.isInteger(n) ? `${n}L` : `${n}L`;
  }
  if (!litrosStr) {
    const match = String(existing?.descricao || '').match(/(\d+(?:[.,]\d+)?)\s*L\b/i);
    if (match) litrosStr = `${match[1].replace(',', '.')}L`;
  }

  let boatLabel = '';
  if (embarcacaoId) {
    const pool = getDbPool();
    if (pool) {
      const [rows]: any = await pool.query(
        'SELECT numero, nome FROM Embarcacoes WHERE id = ? LIMIT 1',
        [embarcacaoId]
      ).catch(() => [[]]);
      const boat = rows?.[0];
      if (boat?.numero !== null && boat?.numero !== undefined && String(boat.numero).trim() !== '') {
        const num = String(boat.numero).trim();
        boatLabel = /^M/i.test(num) ? num.toUpperCase() : `M${num}`;
      } else if (boat?.nome) {
        boatLabel = String(boat.nome).trim();
      }
    }
  }

  const rawDate = String(meta?.dataAbastecimento || existing?.dataEmissao || existing?.dataVencimento || '').trim();
  const dateMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const ddmm = dateMatch ? `${dateMatch[3]}/${dateMatch[2]}` : '';

  const parts = ['ABASTECIMENTO', litrosStr, boatLabel, ddmm].filter(Boolean);
  return parts.join(' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 60);
}

async function approveSingleTransactionForConference(
  existing: any,
  overrides: any,
  operadorNome: string,
  todayStr: string
) {
  const meta = parseJsonSafe(existing.metadata) || {};
  const prevConf = meta.conferencia || {};
  const nextEmpresa = overrides.empresa === 'Marina'
    ? 'Marina Velho Chico'
    : (overrides.empresa || existing.empresa || prevConf.empresaDestinoSugerida || 'Vale Administradora');
  const nextValor = overrides.valor !== undefined && overrides.valor !== null && Number(overrides.valor) >= 0
    ? Number(overrides.valor)
    : Number(existing.valor || 0);
  const nextVenc = overrides.dataVencimento
    ? normalizeDueDateYMD(overrides.dataVencimento) || existing.dataVencimento
    : existing.dataVencimento;
  const marcarComoPago = Boolean(overrides.marcarComoPago);
  const nextStatus = marcarComoPago
    ? 'pago'
    : (nextVenc && nextVenc < todayStr ? 'vencido' : 'lancado');
  const nextDataPagamento = marcarComoPago ? todayStr : (existing.dataPagamento || null);

  const nextEmbarcacaoId = overrides.embarcacaoId !== undefined ? (overrides.embarcacaoId || null) : existing.embarcacaoId;
  let nextPlanoContasId = overrides.planoContasId !== undefined ? (overrides.planoContasId || null) : existing.planoContasId;
  let nextContaBancariaId = overrides.contaBancariaId !== undefined ? (overrides.contaBancariaId || null) : existing.contaBancariaId;
  const overrideDesc = overrides.descricao !== undefined && String(overrides.descricao).trim() !== ''
    ? String(overrides.descricao).trim()
    : null;
  let nextDescricao = overrideDesc ?? existing.descricao;

  const isFuel = /combust|abastec/i.test(`${existing.categoria || ''} ${existing.descricao || ''}`);
  const isValeFuel = isFuel && nextEmpresa === 'Vale Administradora';
  if (isValeFuel) {
    nextPlanoContasId = nextPlanoContasId || VALE_FUEL_PLANO_CONTAS_ID;
    nextContaBancariaId = nextContaBancariaId || VALE_FUEL_CONTA_BANCARIA_ID;
    if (!overrideDesc) {
      nextDescricao = await buildShortValeFuelDescription(existing, meta, nextEmbarcacaoId);
    }
  }

  const nowIso = new Date().toISOString();
  const nextMeta = {
    ...meta,
    conferencia: {
      ...prevConf,
      status: 'aprovado',
      aprovadoPor: operadorNome,
      aprovadoEm: nowIso,
      observacaoConferencia: overrides.observacao !== undefined ? overrides.observacao : (prevConf.observacaoConferencia || null),
      empresaAprovada: nextEmpresa,
    },
  };

  const updatedTx = {
    ...existing,
    empresa: nextEmpresa,
    valor: nextValor,
    valorOriginal: existing.valorOriginal ?? nextValor,
    dataVencimento: nextVenc,
    dataPagamento: nextDataPagamento,
    status: nextStatus,
    descricao: nextDescricao,
    clienteId: overrides.clienteId !== undefined ? (overrides.clienteId || null) : existing.clienteId,
    embarcacaoId: nextEmbarcacaoId,
    planoContasId: nextPlanoContasId,
    contaBancariaId: nextContaBancariaId,
    centroCustoId: overrides.centroCustoId !== undefined ? (overrides.centroCustoId || null) : existing.centroCustoId,
    conferenciaStatus: 'aprovado',
    metadata: nextMeta,
  };

  await upsertTransacao(updatedTx);
  return updatedTx;
}

router.post("/conferencia/:id/aprovar", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    if (!isAdminOrFinanceiroRole(user?.role || '')) {
      return res.status(403).json({ error: true, message: "Apenas Administrador ou Financeiro pode aprovar conferências." });
    }
    const { id } = req.params;
    const existing = await getTransacaoById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Lançamento não encontrado." });
    }

    const operadorNome = user?.nome || user?.name || user?.username || 'Administrador';
    const todayStr = getTodayBrasiliaStr();
    const body = req.body || {};

    const updatedTx = await approveSingleTransactionForConference(existing, body, operadorNome, todayStr);
    const metaConf = updatedTx.metadata?.conferencia || {};
    const shouldPushGemp = body.enviarParaGemp !== undefined
      ? Boolean(body.enviarParaGemp)
      : (metaConf.enviarAoGempAposAprovacao !== false);

    let gempSync: any = null;
    if (shouldPushGemp) {
      try {
        gempSync = await pushTransacoesToGemp([id], operadorNome);
        const firstResult = gempSync?.results?.[0] || null;
        const fresh = await getTransacaoById(id);
        if (fresh) {
          const freshMeta = parseJsonSafe(fresh.metadata) || {};
          await upsertTransacao({
            ...fresh,
            conferenciaStatus: 'aprovado',
            metadata: {
              ...freshMeta,
              conferencia: {
                ...(freshMeta.conferencia || {}),
                gempEnviadoNaAprovacao: firstResult?.status === 'sent' || firstResult?.status === 'skipped',
                gempResultado: firstResult,
              },
            },
          });
        }
      } catch (gempErr: any) {
        console.error("[Conferencia Aprovar -> GEMP Error]", gempErr);
        gempSync = {
          success: false,
          sent: 0,
          skipped: 0,
          failed: 1,
          results: [{ transacaoId: id, status: 'error', message: gempErr?.message || 'Erro ao enviar ao GEMP.' }],
        };
      }
    }

    invalidateDbCache();
    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_conferencia_updated", { action: "approved", id });
      io.emit("finance_updated", { source: "conferencia_aprovada", id });
    }

    const finalTx = await getTransacaoById(id);
    return res.json({ success: true, transacao: finalTx || updatedTx, gempSync });
  } catch (err: any) {
    console.error("[Conferencia Aprovar Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao aprovar lançamento." });
  }
});

router.post("/conferencia/aprovar-lote", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    if (!isAdminOrFinanceiroRole(user?.role || '')) {
      return res.status(403).json({ error: true, message: "Apenas Administrador ou Financeiro pode aprovar conferências em lote." });
    }
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: any) => typeof x === 'string' && x) : [];
    if (ids.length === 0) {
      return res.status(400).json({ error: true, message: "Selecione ao menos um lançamento para aprovar." });
    }

    const operadorNome = user?.nome || user?.name || user?.username || 'Administrador';
    const todayStr = getTodayBrasiliaStr();
    const empresaOverride = req.body?.empresaOverride || undefined;
    const enviarParaGemp = req.body?.enviarParaGemp !== false;

    const approvedIds: string[] = [];
    for (const id of ids) {
      const existing = await getTransacaoById(id);
      if (!existing) continue;
      await approveSingleTransactionForConference(
        existing,
        empresaOverride ? { empresa: empresaOverride } : {},
        operadorNome,
        todayStr
      );
      approvedIds.push(id);
    }

    let gempSync: any = null;
    if (enviarParaGemp && approvedIds.length > 0) {
      try {
        gempSync = await pushTransacoesToGemp(approvedIds, operadorNome);
      } catch (gempErr: any) {
        console.error("[Conferencia Aprovar Lote -> GEMP Error]", gempErr);
        gempSync = {
          success: false,
          sent: 0,
          skipped: 0,
          failed: approvedIds.length,
          results: approvedIds.map(id => ({ transacaoId: id, status: 'error', message: gempErr?.message || 'Erro ao enviar ao GEMP.' })),
        };
      }
    }

    invalidateDbCache();
    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_conferencia_updated", { action: "batch_approved", count: approvedIds.length });
      io.emit("finance_updated", { source: "conferencia_lote", approvedCount: approvedIds.length });
    }

    return res.json({ success: true, approvedCount: approvedIds.length, approvedIds, gempSync });
  } catch (err: any) {
    console.error("[Conferencia Aprovar Lote Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao aprovar lançamentos em lote." });
  }
});

router.post("/conferencia/:id/rejeitar", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    if (!isAdminOrFinanceiroRole(user?.role || '')) {
      return res.status(403).json({ error: true, message: "Apenas Administrador ou Financeiro pode rejeitar conferências." });
    }
    const { id } = req.params;
    const existing = await getTransacaoById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Lançamento não encontrado." });
    }

    const operadorNome = user?.nome || user?.name || user?.username || 'Administrador';
    const motivo = String(req.body?.motivo || '').trim() || 'Rejeitado na conferência administrativa';
    const meta = parseJsonSafe(existing.metadata) || {};
    const prevConf = meta.conferencia || {};

    const updatedTx = {
      ...existing,
      status: 'cancelado',
      conferenciaStatus: 'rejeitado',
      metadata: {
        ...meta,
        conferencia: {
          ...prevConf,
          status: 'rejeitado',
          rejeitadoPor: operadorNome,
          rejeitadoEm: new Date().toISOString(),
          motivoRejeicao: motivo,
        },
      },
    };

    await upsertTransacao(updatedTx);
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_conferencia_updated", { action: "rejected", id });
      io.emit("finance_updated", { source: "conferencia_rejeitada", id });
    }

    return res.json({ success: true, transacao: updatedTx });
  } catch (err: any) {
    console.error("[Conferencia Rejeitar Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao rejeitar lançamento." });
  }
});

// ----------------------------------------------------------------------
// REPASSES ASAAS (SEPARAÇÃO POR INSTITUIÇÃO / CHAVE PIX + COMPROVANTES)
// ----------------------------------------------------------------------

router.get("/asaas-repasses/destinos", requireAdminAuth, async (req, res) => {
  try {
    const destinos = await getAsaasRepassesDestinos(false);
    return res.json({ success: true, destinos });
  } catch (err: any) {
    console.error("[Asaas Repasses Destinos Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao carregar destinos de repasse." });
  }
});

router.post("/asaas-repasses/destinos/save", requireAdminAuth, async (req, res) => {
  try {
    const { nome, instituicao, chavePix, tagCurta } = req.body || {};
    if (!String(nome || "").trim() || !String(instituicao || "").trim() || !String(chavePix || "").trim()) {
      return res.status(400).json({ error: true, message: "Nome, instituição e chave PIX são obrigatórios." });
    }
    const destino = await upsertAsaasRepasseDestino({
      ...req.body,
      tagCurta: tagCurta || nome,
    });
    invalidateDbCache();
    return res.json({ success: true, destino });
  } catch (err: any) {
    console.error("[Asaas Repasses Save Destino Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao salvar destino de repasse." });
  }
});

router.get("/asaas-repasses/pendentes", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  try {
    await ensureAsaasRepasseTables();
    const { dataInicio, dataFim, destinoId, busca } = req.query as Record<string, string>;
    const destinos = await getAsaasRepassesDestinos(true);

    const conditions = [
      `tf.tipo = 'receita'`,
      `LOWER(COALESCE(tf.status, '')) IN ('pago', 'realizado')`,
      `(tf.origemPagamento = 'ASAAS' OR (tf.origemPagamento IS NULL AND tf.asaasPaymentId IS NOT NULL AND tf.asaasPaymentId != ''))`,
      `(tf.asaasRepasseLoteId IS NULL OR tf.asaasRepasseLoteId = '')`,
    ];
    const params: any[] = [];

    if (dataInicio) {
      conditions.push(`COALESCE(NULLIF(tf.dataPagamento, ''), tf.dataVencimento) >= ?`);
      params.push(String(dataInicio).slice(0, 10));
    }
    if (dataFim) {
      conditions.push(`COALESCE(NULLIF(tf.dataPagamento, ''), tf.dataVencimento) <= ?`);
      params.push(String(dataFim).slice(0, 10));
    }
    if (busca && busca.trim()) {
      const like = `%${busca.trim()}%`;
      conditions.push(`(
        COALESCE(c.nome, '') LIKE ?
        OR COALESCE(e.nome, '') LIKE ?
        OR COALESCE(tf.descricao, '') LIKE ?
        OR COALESCE(tf.categoria, '') LIKE ?
        OR COALESCE(tf.asaasPaymentId, '') LIKE ?
      )`);
      params.push(like, like, like, like, like);
    }

    const [rows] = await currentPool.query(
      `SELECT tf.id, tf.empresa, tf.tipo, tf.status, tf.categoria, tf.descricao,
              tf.valor, tf.valorOriginal, tf.valorPago, tf.taxaGateway, tf.valorLiquido,
              tf.dataVencimento, tf.dataPagamento, tf.metodoPagamento, tf.origemPagamento,
              tf.asaasPaymentId, tf.asaasPaymentUrl, tf.asaasBatchId,
              tf.asaasRepasseDestinoId, tf.asaasRepasseLoteId, tf.comprovante,
              tf.clienteId, tf.embarcacaoId, tf.contaBancariaId, tf.planoContasId,
              c.nome AS clienteNome,
              e.nome AS embarcacaoNome,
              pc.codigoContabil AS planoContasCodigo,
              pc.descricao AS planoContasDescricao,
              cb.nome AS contaBancariaNome
       FROM TransacoesFinanceiras tf
       LEFT JOIN Clientes c ON c.id = tf.clienteId
       LEFT JOIN Embarcacoes e ON e.id = tf.embarcacaoId
       LEFT JOIN PlanosDeContas pc ON pc.id = tf.planoContasId
       LEFT JOIN ContasBancarias cb ON cb.id = tf.contaBancariaId
       WHERE ${conditions.join(" AND ")}
       ORDER BY COALESCE(NULLIF(tf.dataPagamento, ''), tf.dataVencimento) DESC, tf.createdAt DESC`,
      params
    );

    const groupedMap = new Map<string, {
      destino: any;
      quantidadeItens: number;
      valorBruto: number;
      valorTaxas: number;
      valorLiquido: number;
      itens: any[];
    }>();

    for (const d of destinos) {
      groupedMap.set(d.id, {
        destino: d,
        quantidadeItens: 0,
        valorBruto: 0,
        valorTaxas: 0,
        valorLiquido: 0,
        itens: [],
      });
    }

    const itensList: any[] = [];
    let totalBruto = 0;
    let totalTaxas = 0;
    let totalLiquido = 0;

    for (const row of rows as any[]) {
      const classified = classifyTransactionAsaasDestino(row, destinos);
      if (!classified) continue;
      if (destinoId && destinoId !== "todos" && classified.id !== destinoId) continue;

      const amounts = computeAsaasTxAmounts(row);
      const enrichedItem = {
        id: row.id,
        empresa: row.empresa,
        categoria: row.categoria,
        descricao: row.descricao || row.categoria || "Cobrança",
        planoContasCodigo: row.planoContasCodigo || null,
        planoContasDescricao: row.planoContasDescricao || null,
        clienteId: row.clienteId || null,
        clienteNome: row.clienteNome || "Cliente não informado",
        embarcacaoId: row.embarcacaoId || null,
        embarcacaoNome: row.embarcacaoNome || null,
        contaBancariaId: row.contaBancariaId || null,
        contaBancariaNome: row.contaBancariaNome || null,
        dataPagamento: String(row.dataPagamento || row.dataVencimento || "").slice(0, 10),
        dataVencimento: String(row.dataVencimento || "").slice(0, 10),
        metodoPagamento: row.metodoPagamento || "PIX",
        asaasPaymentId: row.asaasPaymentId || null,
        asaasPaymentUrl: row.asaasPaymentUrl || null,
        asaasBatchId: row.asaasBatchId || null,
        comprovante: row.comprovante || null,
        destinoId: classified.id,
        destinoNome: classified.nome,
        instituicao: classified.instituicao,
        classificacaoManual: Boolean(row.asaasRepasseDestinoId),
        valorBruto: amounts.valorBruto,
        taxaGateway: amounts.taxaGateway,
        valorLiquido: amounts.valorLiquido,
      };

      itensList.push(enrichedItem);
      totalBruto = Number((totalBruto + amounts.valorBruto).toFixed(2));
      totalTaxas = Number((totalTaxas + amounts.taxaGateway).toFixed(2));
      totalLiquido = Number((totalLiquido + amounts.valorLiquido).toFixed(2));

      const bucket = groupedMap.get(classified.id);
      if (bucket) {
        bucket.quantidadeItens += 1;
        bucket.valorBruto = Number((bucket.valorBruto + amounts.valorBruto).toFixed(2));
        bucket.valorTaxas = Number((bucket.valorTaxas + amounts.taxaGateway).toFixed(2));
        bucket.valorLiquido = Number((bucket.valorLiquido + amounts.valorLiquido).toFixed(2));
        bucket.itens.push(enrichedItem);
      }
    }

    const destinosResult = Array.from(groupedMap.values()).filter((g) => {
      if (destinoId && destinoId !== "todos") return g.destino.id === destinoId;
      return true;
    });

    return res.json({
      success: true,
      destinos: destinosResult,
      resumoGeral: {
        totalItens: itensList.length,
        totalBruto,
        totalTaxas,
        totalLiquido,
      },
      itens: itensList,
    });
  } catch (err: any) {
    console.error("[Asaas Repasses Pendentes Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao listar pendentes de repasse." });
  }
});

router.patch("/asaas-repasses/transacao/:id/destino", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  try {
    const { id } = req.params;
    const { destinoId } = req.body || {};
    if (!destinoId) {
      return res.status(400).json({ error: true, message: "destinoId é obrigatório." });
    }

    const destinos = await getAsaasRepassesDestinos(false);
    const destino = destinos.find((d) => d.id === String(destinoId));
    if (!destino) {
      return res.status(404).json({ error: true, message: "Destino de repasse não encontrado." });
    }

    const [result]: any = await currentPool.query(
      `UPDATE TransacoesFinanceiras
       SET asaasRepasseDestinoId = ?,
           contaBancariaId = COALESCE(?, contaBancariaId)
       WHERE id = ?
         AND (asaasRepasseLoteId IS NULL OR asaasRepasseLoteId = '')`,
      [destino.id, destino.contaBancariaId || null, id]
    );

    if (!result || result.affectedRows === 0) {
      return res.status(400).json({
        error: true,
        message: "Transação não encontrada ou já vinculada a um lote de repasse."
      });
    }

    invalidateDbCache();
    return res.json({ success: true, destino });
  } catch (err: any) {
    console.error("[Asaas Repasses Reclassificar Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao reclassificar transação." });
  }
});

router.post("/asaas-repasses/registrar-lote", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  let conn: any = null;
  try {
    await ensureAsaasRepasseTables();
    const {
      destinoId,
      transacoesIds,
      dataRepasse,
      tipoValorTransferido = "liquido",
      valorTransferido,
      comprovanteUrl,
      comprovanteNome,
      observacao,
    } = req.body || {};

    if (!destinoId || !Array.isArray(transacoesIds) || transacoesIds.length === 0) {
      return res.status(400).json({ error: true, message: "Selecione o destino e ao menos uma transação." });
    }

    const destinos = await getAsaasRepassesDestinos(false);
    const destino = destinos.find((d) => d.id === String(destinoId));
    if (!destino) {
      return res.status(404).json({ error: true, message: "Destino de repasse não encontrado." });
    }

    const cleanIds = Array.from(new Set(transacoesIds.map((x: any) => String(x).trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhuma transação válida informada." });
    }

    conn = await currentPool.getConnection();
    await conn.beginTransaction();

    const placeholders = cleanIds.map(() => "?").join(",");
    const [txRows]: any = await conn.query(
      `SELECT id, valor, valorPago, taxaGateway, valorLiquido, asaasRepasseLoteId, status, tipo, origemPagamento, asaasPaymentId
       FROM TransacoesFinanceiras
       WHERE id IN (${placeholders})
       FOR UPDATE`,
      cleanIds
    );

    const eligible = (txRows as any[]).filter(
      (r) =>
        r.tipo === "receita" &&
        ["pago", "realizado"].includes(String(r.status || "").toLowerCase()) &&
        (r.origemPagamento === "ASAAS" || (r.asaasPaymentId && String(r.asaasPaymentId).trim() !== "")) &&
        (!r.asaasRepasseLoteId || String(r.asaasRepasseLoteId).trim() === "")
    );

    if (eligible.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: true, message: "Nenhuma das transações selecionadas está elegível para repasse." });
    }

    if (eligible.length !== cleanIds.length) {
      await conn.rollback();
      return res.status(400).json({ error: true, message: "Uma ou mais transações selecionadas já foram repassadas ou não são elegíveis." });
    }

    let valorBruto = 0;
    let valorTaxas = 0;
    let valorLiquido = 0;
    for (const r of eligible) {
      const amt = computeAsaasTxAmounts(r);
      valorBruto = Number((valorBruto + amt.valorBruto).toFixed(2));
      valorTaxas = Number((valorTaxas + amt.taxaGateway).toFixed(2));
      valorLiquido = Number((valorLiquido + amt.valorLiquido).toFixed(2));
    }

    const tipoNorm = ["liquido", "bruto", "custom"].includes(String(tipoValorTransferido))
      ? String(tipoValorTransferido)
      : "liquido";

    let finalValorTransferido = valorLiquido;
    if (tipoNorm === "bruto") {
      finalValorTransferido = valorBruto;
    } else if (tipoNorm === "custom" && Number(valorTransferido) > 0) {
      finalValorTransferido = Number(Number(valorTransferido).toFixed(2));
    }

    const todayStr = getTodayBrasiliaStr();
    const cleanDataRepasse = dataRepasse ? String(dataRepasse).slice(0, 10) : todayStr;
    const nowIso = new Date().toISOString();
    const user = (req as any).user;
    const operador = user?.name || user?.username || user?.email || user?.role || "Financeiro";
    const loteId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    await conn.query(
      `INSERT INTO AsaasRepassesLotes
       (id, destinoId, destinoNome, instituicao, chavePix, contaBancariaId, dataRepasse,
        valorBruto, valorTaxas, valorLiquido, valorTransferido, tipoValorTransferido,
        quantidadeItens, comprovanteUrl, comprovanteNome, observacao, operador, status, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'concluido', ?, ?)`,
      [
        loteId,
        destino.id,
        destino.nome,
        destino.instituicao,
        destino.chavePix,
        destino.contaBancariaId || null,
        cleanDataRepasse,
        valorBruto,
        valorTaxas,
        valorLiquido,
        finalValorTransferido,
        tipoNorm,
        eligible.length,
        comprovanteUrl ? String(comprovanteUrl).trim() : null,
        comprovanteNome ? String(comprovanteNome).trim() : null,
        observacao ? String(observacao).trim() : null,
        operador,
        nowIso,
        nowIso,
      ]
    );

    await conn.query(
      `UPDATE TransacoesFinanceiras
       SET asaasRepasseDestinoId = ?,
           asaasRepasseLoteId = ?,
           asaasRepassadoEm = ?
       WHERE id IN (${placeholders})`,
      [destino.id, loteId, nowIso, ...cleanIds]
    );

    await conn.commit();
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "asaas_repasse_lote", loteId });
    }

    const [createdRows]: any = await currentPool.query("SELECT * FROM AsaasRepassesLotes WHERE id = ? LIMIT 1", [loteId]);
    return res.json({ success: true, lote: createdRows?.[0] || { id: loteId } });
  } catch (err: any) {
    if (conn) {
      try { await conn.rollback(); } catch {}
    }
    console.error("[Asaas Repasses Registrar Lote Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar lote de repasse." });
  } finally {
    if (conn) conn.release();
  }
});

router.get("/asaas-repasses/lotes", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  try {
    await ensureAsaasRepasseTables();
    const { dataInicio, dataFim, destinoId } = req.query as Record<string, string>;

    const conditions: string[] = ["1=1"];
    const params: any[] = [];
    if (dataInicio) {
      conditions.push("l.dataRepasse >= ?");
      params.push(String(dataInicio).slice(0, 10));
    }
    if (dataFim) {
      conditions.push("l.dataRepasse <= ?");
      params.push(String(dataFim).slice(0, 10));
    }
    if (destinoId && destinoId !== "todos") {
      conditions.push("l.destinoId = ?");
      params.push(String(destinoId));
    }

    const [loteRows] = await currentPool.query(
      `SELECT l.*, d.tipoCobranca AS destinoTipoCobranca, d.tagCurta AS destinoTagCurta, d.corBadge AS destinoCorBadge
       FROM AsaasRepassesLotes l
       LEFT JOIN AsaasRepassesDestinos d ON d.id = l.destinoId
       WHERE ${conditions.join(" AND ")}
       ORDER BY l.dataRepasse DESC, l.createdAt DESC`,
      params
    );

    const lotesRaw = (loteRows as any[]).map((r) => ({
      ...r,
      valorBruto: Number(r.valorBruto || 0),
      valorTaxas: Number(r.valorTaxas || 0),
      valorLiquido: Number(r.valorLiquido || 0),
      valorTransferido: Number(r.valorTransferido || 0),
      quantidadeItens: Number(r.quantidadeItens || 0),
      itens: [] as any[],
    }));

    if (lotesRaw.length > 0) {
      const loteIds = lotesRaw.map((l) => l.id);
      const ph = loteIds.map(() => "?").join(",");
      const [itemRows] = await currentPool.query(
        `SELECT tf.id, tf.asaasRepasseLoteId, tf.empresa, tf.categoria, tf.descricao,
                tf.valor, tf.valorPago, tf.taxaGateway, tf.valorLiquido,
                tf.dataPagamento, tf.dataVencimento, tf.metodoPagamento,
                tf.asaasPaymentId, tf.asaasPaymentUrl, tf.asaasBatchId, tf.comprovante,
                c.nome AS clienteNome,
                e.nome AS embarcacaoNome,
                pc.descricao AS planoContasDescricao,
                cb.nome AS contaBancariaNome
         FROM TransacoesFinanceiras tf
         LEFT JOIN Clientes c ON c.id = tf.clienteId
         LEFT JOIN Embarcacoes e ON e.id = tf.embarcacaoId
         LEFT JOIN PlanosDeContas pc ON pc.id = tf.planoContasId
         LEFT JOIN ContasBancarias cb ON cb.id = tf.contaBancariaId
         WHERE tf.asaasRepasseLoteId IN (${ph})
         ORDER BY COALESCE(NULLIF(tf.dataPagamento, ''), tf.dataVencimento) DESC`,
        loteIds
      );

      const itemsByLote = new Map<string, any[]>();
      for (const item of itemRows as any[]) {
        const lid = String(item.asaasRepasseLoteId || "");
        if (!itemsByLote.has(lid)) itemsByLote.set(lid, []);
        const amt = computeAsaasTxAmounts(item);
        itemsByLote.get(lid)!.push({
          id: item.id,
          empresa: item.empresa,
          categoria: item.categoria,
          descricao: item.descricao || item.categoria || "Cobrança",
          planoContasDescricao: item.planoContasDescricao || null,
          clienteNome: item.clienteNome || "Cliente não informado",
          embarcacaoNome: item.embarcacaoNome || null,
          contaBancariaNome: item.contaBancariaNome || null,
          dataPagamento: String(item.dataPagamento || item.dataVencimento || "").slice(0, 10),
          metodoPagamento: item.metodoPagamento || "PIX",
          asaasPaymentId: item.asaasPaymentId || null,
          asaasPaymentUrl: item.asaasPaymentUrl || null,
          asaasBatchId: item.asaasBatchId || null,
          comprovante: item.comprovante || null,
          valorBruto: amt.valorBruto,
          taxaGateway: amt.taxaGateway,
          valorLiquido: amt.valorLiquido,
        });
      }

      for (const lote of lotesRaw) {
        lote.itens = itemsByLote.get(lote.id) || [];
      }
    }

    const instMap = new Map<string, {
      destinoId: string;
      destinoNome: string;
      instituicao: string;
      chavePix: string;
      qtdLotes: number;
      qtdItens: number;
      valorBruto: number;
      valorTaxas: number;
      valorLiquido: number;
      valorTransferido: number;
    }>();

    let totalBruto = 0;
    let totalTaxas = 0;
    let totalLiquido = 0;
    let totalTransferido = 0;
    let totalItens = 0;

    for (const l of lotesRaw) {
      totalBruto = Number((totalBruto + l.valorBruto).toFixed(2));
      totalTaxas = Number((totalTaxas + l.valorTaxas).toFixed(2));
      totalLiquido = Number((totalLiquido + l.valorLiquido).toFixed(2));
      totalTransferido = Number((totalTransferido + l.valorTransferido).toFixed(2));
      totalItens += l.quantidadeItens;

      const prev = instMap.get(l.destinoId);
      if (!prev) {
        instMap.set(l.destinoId, {
          destinoId: l.destinoId,
          destinoNome: l.destinoNome,
          instituicao: l.instituicao,
          chavePix: l.chavePix,
          qtdLotes: 1,
          qtdItens: l.quantidadeItens,
          valorBruto: l.valorBruto,
          valorTaxas: l.valorTaxas,
          valorLiquido: l.valorLiquido,
          valorTransferido: l.valorTransferido,
        });
      } else {
        prev.qtdLotes += 1;
        prev.qtdItens += l.quantidadeItens;
        prev.valorBruto = Number((prev.valorBruto + l.valorBruto).toFixed(2));
        prev.valorTaxas = Number((prev.valorTaxas + l.valorTaxas).toFixed(2));
        prev.valorLiquido = Number((prev.valorLiquido + l.valorLiquido).toFixed(2));
        prev.valorTransferido = Number((prev.valorTransferido + l.valorTransferido).toFixed(2));
      }
    }

    return res.json({
      success: true,
      lotes: lotesRaw,
      resumoPorInstituicao: Array.from(instMap.values()),
      resumoGeral: {
        qtdLotes: lotesRaw.length,
        qtdItens: totalItens,
        valorBruto: totalBruto,
        valorTaxas: totalTaxas,
        valorLiquido: totalLiquido,
        valorTransferido: totalTransferido,
      },
    });
  } catch (err: any) {
    console.error("[Asaas Repasses Lotes Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao listar histórico de repasses." });
  }
});

router.patch("/asaas-repasses/lotes/:id", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  try {
    const { id } = req.params;
    const { comprovanteUrl, comprovanteNome, observacao, dataRepasse, valorTransferido, tipoValorTransferido } = req.body || {};

    const [rows]: any = await currentPool.query("SELECT * FROM AsaasRepassesLotes WHERE id = ? LIMIT 1", [id]);
    const existing = rows?.[0];
    if (!existing) {
      return res.status(404).json({ error: true, message: "Lote de repasse não encontrado." });
    }

    const nextCompUrl = comprovanteUrl !== undefined ? (comprovanteUrl || null) : existing.comprovanteUrl;
    const nextCompNome = comprovanteNome !== undefined ? (comprovanteNome || null) : existing.comprovanteNome;
    const nextObs = observacao !== undefined ? (observacao || null) : existing.observacao;
    const nextData = dataRepasse ? String(dataRepasse).slice(0, 10) : existing.dataRepasse;
    const nextTipo = tipoValorTransferido || existing.tipoValorTransferido;
    const nextValor = valorTransferido !== undefined && Number(valorTransferido) > 0
      ? Number(Number(valorTransferido).toFixed(2))
      : Number(existing.valorTransferido);

    await currentPool.query(
      `UPDATE AsaasRepassesLotes
       SET comprovanteUrl = ?,
           comprovanteNome = ?,
           observacao = ?,
           dataRepasse = ?,
           valorTransferido = ?,
           tipoValorTransferido = ?,
           updatedAt = ?
       WHERE id = ?`,
      [nextCompUrl, nextCompNome, nextObs, nextData, nextValor, nextTipo, new Date().toISOString(), id]
    );

    invalidateDbCache();
    const [updatedRows]: any = await currentPool.query("SELECT * FROM AsaasRepassesLotes WHERE id = ? LIMIT 1", [id]);
    return res.json({ success: true, lote: updatedRows?.[0] });
  } catch (err: any) {
    console.error("[Asaas Repasses Update Lote Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao atualizar lote de repasse." });
  }
});

router.delete("/asaas-repasses/lotes/:id", requireAdminAuth, async (req, res) => {
  const currentPool = getDbPool();
  if (!currentPool) return res.status(500).json({ error: true, message: "Banco de dados offline" });

  let conn: any = null;
  try {
    const { id } = req.params;
    conn = await currentPool.getConnection();
    await conn.beginTransaction();

    await conn.query(
      `UPDATE TransacoesFinanceiras
       SET asaasRepasseLoteId = NULL,
           asaasRepassadoEm = NULL
       WHERE asaasRepasseLoteId = ?`,
      [id]
    );

    const [delRes]: any = await conn.query("DELETE FROM AsaasRepassesLotes WHERE id = ?", [id]);
    if (!delRes || delRes.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ error: true, message: "Lote de repasse não encontrado." });
    }

    await conn.commit();
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "asaas_repasse_estorno", loteId: id });
    }

    return res.json({ success: true });
  } catch (err: any) {
    if (conn) {
      try { await conn.rollback(); } catch {}
    }
    console.error("[Asaas Repasses Delete Lote Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao estornar lote de repasse." });
  } finally {
    if (conn) conn.release();
  }
});

router.get("/asaas-repasses/saldo-asaas", requireAdminAuth, async (req, res) => {
  try {
    const summary = await fetchAsaasLiveSummary();
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error("[Asaas Repasses Saldo Live Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao consultar saldo real no Asaas." });
  }
});

router.post("/asaas-repasses/sincronizar-asaas", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const result = await syncAsaasRepassesWithApi();
    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "asaas_repasse_sync" });
    }
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error("[Asaas Repasses Sincronizar Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao sincronizar pagamentos com o Asaas." });
  }
});

export default router;
