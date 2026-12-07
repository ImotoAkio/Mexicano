import { getDbPool, invalidateDbCache } from "./server-db";
import { asaasFetch } from "./server-asaas";

export interface AsaasRepasseDestino {
  id: string;
  nome: string;
  instituicao: string;
  tipoCobranca: string;
  tagCurta: string;
  chavePix: string;
  tipoChavePix: string;
  contaBancariaId: string | null;
  empresaPadrao: string | null;
  corBadge: string;
  ordem: number;
  ativo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_ASAAS_DESTINOS: AsaasRepasseDestino[] = [
  {
    id: "dest_inter_servicos",
    nome: "Peças e Serviços",
    instituicao: "Inter",
    tipoCobranca: "Peças e Serviços",
    tagCurta: "INTER-SERVICOS",
    chavePix: "d269e0a7-0db7-438f-8989-38a9e9734f9b",
    tipoChavePix: "EVP",
    contaBancariaId: "gemp_bco_banco_inter_servicos",
    empresaPadrao: "Vale Administradora",
    corBadge: "orange",
    ordem: 1,
    ativo: true,
  },
  {
    id: "dest_vale_taxa_adm",
    nome: "Taxas de Administração",
    instituicao: "Vale Administradora",
    tipoCobranca: "Taxas de Administração",
    tagCurta: "VALE-TAXA-ADM",
    chavePix: "61037a1e-6dc3-4c83-bfb3-4890858c8f1e",
    tipoChavePix: "EVP",
    contaBancariaId: "conta_1789760160875_0s37i",
    empresaPadrao: "Vale Administradora",
    corBadge: "blue",
    ordem: 2,
    ativo: true,
  },
  {
    id: "dest_marina_taxas",
    nome: "Taxas de Marina",
    instituicao: "Marina",
    tipoCobranca: "Taxas de Marina",
    tagCurta: "MARINA-TAXAS",
    chavePix: "9aba43b0-e8bd-47af-a18d-cc3cb350fb04",
    tipoChavePix: "EVP",
    contaBancariaId: "gemp_bco_1_8573_1686",
    empresaPadrao: "Marina Velho Chico",
    corBadge: "cyan",
    ordem: 3,
    ativo: true,
  },
  {
    id: "dest_mexicano_cotas",
    nome: "Vendas de Cotas",
    instituicao: "Mexicano",
    tipoCobranca: "Vendas de Cotas",
    tagCurta: "MEX-COTAS",
    chavePix: "3f986560-40e8-45f0-a258-8785801f05c0",
    tipoChavePix: "EVP",
    contaBancariaId: "gemp_bco_336_0001_1950434",
    empresaPadrao: "Mexicano",
    corBadge: "violet",
    ordem: 4,
    ativo: true,
  },
  {
    id: "dest_cappta_combustivel",
    nome: "Combustível",
    instituicao: "Cappta",
    tipoCobranca: "Combustível",
    tagCurta: "CAPPTA-COMB",
    chavePix: "057d5c09-ed68-4c12-9871-3a558df7e202",
    tipoChavePix: "EVP",
    contaBancariaId: "gemp_bco_maquininha_cappta",
    empresaPadrao: "Mexicano",
    corBadge: "amber",
    ordem: 5,
    ativo: true,
  },
];

let ensuredOnce = false;

export async function ensureAsaasRepasseTables(): Promise<void> {
  if (ensuredOnce) return;
  const pool = getDbPool();
  if (!pool) return;

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS AsaasRepassesDestinos (
        id VARCHAR(60) PRIMARY KEY,
        nome VARCHAR(120) NOT NULL,
        instituicao VARCHAR(120) NOT NULL,
        tipoCobranca VARCHAR(120) NOT NULL,
        tagCurta VARCHAR(40) NOT NULL,
        chavePix VARCHAR(255) NOT NULL,
        tipoChavePix VARCHAR(30) DEFAULT 'EVP',
        contaBancariaId VARCHAR(60) NULL,
        empresaPadrao VARCHAR(60) NULL,
        corBadge VARCHAR(30) DEFAULT 'indigo',
        ordem INT DEFAULT 0,
        ativo TINYINT(1) DEFAULT 1,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS AsaasRepassesLotes (
        id VARCHAR(60) PRIMARY KEY,
        destinoId VARCHAR(60) NOT NULL,
        destinoNome VARCHAR(120) NOT NULL,
        instituicao VARCHAR(120) NOT NULL,
        chavePix VARCHAR(255) NOT NULL,
        contaBancariaId VARCHAR(60) NULL,
        dataRepasse VARCHAR(20) NOT NULL,
        valorBruto DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorTaxas DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorLiquido DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorTransferido DECIMAL(12, 2) NOT NULL DEFAULT 0,
        tipoValorTransferido VARCHAR(20) DEFAULT 'liquido',
        quantidadeItens INT NOT NULL DEFAULT 0,
        comprovanteUrl VARCHAR(500) NULL,
        comprovanteNome VARCHAR(255) NULL,
        observacao TEXT NULL,
        operador VARCHAR(120) NULL,
        status VARCHAR(30) DEFAULT 'concluido',
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL,
        INDEX idx_repasse_destino (destinoId),
        INDEX idx_repasse_data (dataRepasse)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const seedNow = new Date().toISOString();
    for (const d of DEFAULT_ASAAS_DESTINOS) {
      await pool.query(
        `INSERT IGNORE INTO AsaasRepassesDestinos
         (id, nome, instituicao, tipoCobranca, tagCurta, chavePix, tipoChavePix, contaBancariaId, empresaPadrao, corBadge, ordem, ativo, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d.id,
          d.nome,
          d.instituicao,
          d.tipoCobranca,
          d.tagCurta,
          d.chavePix,
          d.tipoChavePix,
          d.contaBancariaId,
          d.empresaPadrao,
          d.corBadge,
          d.ordem,
          d.ativo ? 1 : 0,
          seedNow,
          seedNow,
        ]
      );
    }

    ensuredOnce = true;
  } catch (err) {
    console.warn("[AsaasRepasse] Aviso ao garantir tabelas:", err);
  }
}

function mapDestinoRow(r: any): AsaasRepasseDestino {
  return {
    id: String(r.id),
    nome: String(r.nome || ""),
    instituicao: String(r.instituicao || ""),
    tipoCobranca: String(r.tipoCobranca || ""),
    tagCurta: String(r.tagCurta || ""),
    chavePix: String(r.chavePix || ""),
    tipoChavePix: String(r.tipoChavePix || "EVP"),
    contaBancariaId: r.contaBancariaId ? String(r.contaBancariaId) : null,
    empresaPadrao: r.empresaPadrao ? String(r.empresaPadrao) : null,
    corBadge: String(r.corBadge || "indigo"),
    ordem: Number(r.ordem || 0),
    ativo: Boolean(Number(r.ativo ?? 1)),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export async function getAsaasRepassesDestinos(onlyActive = false): Promise<AsaasRepasseDestino[]> {
  const pool = getDbPool();
  if (!pool) {
    return onlyActive ? DEFAULT_ASAAS_DESTINOS.filter((d) => d.ativo) : [...DEFAULT_ASAAS_DESTINOS];
  }

  await ensureAsaasRepasseTables();
  const where = onlyActive ? "WHERE ativo = 1" : "";
  const [rows] = await pool.query(`SELECT * FROM AsaasRepassesDestinos ${where} ORDER BY ordem ASC, nome ASC`);
  const list = (rows as any[]).map(mapDestinoRow);
  if (list.length === 0) {
    return onlyActive ? DEFAULT_ASAAS_DESTINOS.filter((d) => d.ativo) : [...DEFAULT_ASAAS_DESTINOS];
  }
  return list;
}

export async function upsertAsaasRepasseDestino(data: Partial<AsaasRepasseDestino>): Promise<AsaasRepasseDestino> {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados offline.");
  await ensureAsaasRepasseTables();

  const now = new Date().toISOString();
  const cleanTag = String(data.tagCurta || data.nome || "DESTINO")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "DESTINO";

  const id =
    (data.id && String(data.id).trim()) ||
    `dest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const payload: AsaasRepasseDestino = {
    id,
    nome: String(data.nome || "").trim(),
    instituicao: String(data.instituicao || "").trim(),
    tipoCobranca: String(data.tipoCobranca || data.nome || "").trim(),
    tagCurta: cleanTag,
    chavePix: String(data.chavePix || "").trim(),
    tipoChavePix: String(data.tipoChavePix || "EVP").trim() || "EVP",
    contaBancariaId: data.contaBancariaId ? String(data.contaBancariaId).trim() : null,
    empresaPadrao: data.empresaPadrao ? String(data.empresaPadrao).trim() : null,
    corBadge: String(data.corBadge || "indigo").trim() || "indigo",
    ordem: Number.isFinite(Number(data.ordem)) ? Number(data.ordem) : 10,
    ativo: data.ativo !== undefined ? Boolean(data.ativo) : true,
    createdAt: data.createdAt || now,
    updatedAt: now,
  };

  await pool.query(
    `INSERT INTO AsaasRepassesDestinos
     (id, nome, instituicao, tipoCobranca, tagCurta, chavePix, tipoChavePix, contaBancariaId, empresaPadrao, corBadge, ordem, ativo, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome),
       instituicao = VALUES(instituicao),
       tipoCobranca = VALUES(tipoCobranca),
       tagCurta = VALUES(tagCurta),
       chavePix = VALUES(chavePix),
       tipoChavePix = VALUES(tipoChavePix),
       contaBancariaId = VALUES(contaBancariaId),
       empresaPadrao = VALUES(empresaPadrao),
       corBadge = VALUES(corBadge),
       ordem = VALUES(ordem),
       ativo = VALUES(ativo),
       updatedAt = VALUES(updatedAt)`,
    [
      payload.id,
      payload.nome,
      payload.instituicao,
      payload.tipoCobranca,
      payload.tagCurta,
      payload.chavePix,
      payload.tipoChavePix,
      payload.contaBancariaId,
      payload.empresaPadrao,
      payload.corBadge,
      payload.ordem,
      payload.ativo ? 1 : 0,
      payload.createdAt,
      payload.updatedAt,
    ]
  );

  return payload;
}

export function normalizeText(str: unknown): string {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function findDestinoById(destinos: AsaasRepasseDestino[], id: string): AsaasRepasseDestino | undefined {
  return destinos.find((d) => d.id === id);
}

/**
 * Classifies a financial transaction into one of the configured Asaas PIX destinations.
 * Priority:
 * 1. Explicit manual override (`tx.asaasRepasseDestinoId`)
 * 2. Combustível (Cappta)
 * 3. Peças e Serviços (Inter)
 * 4. Taxas de Administração (Vale Administradora)
 * 5. Taxas de Marina (Marina)
 * 6. Vendas de Cotas (Mexicano)
 * 7. Fallback by contaBancariaId -> empresa -> default
 */
export function classifyTransactionAsaasDestino(
  tx: any,
  destinos: AsaasRepasseDestino[]
): AsaasRepasseDestino | null {
  if (!destinos || destinos.length === 0) return null;

  // 1. Explicit manual classification
  if (tx?.asaasRepasseDestinoId) {
    const manual = findDestinoById(destinos, String(tx.asaasRepasseDestinoId));
    if (manual) return manual;
  }

  const planoCodigo = String(tx?.planoContasCodigo || "").trim();
  const catNorm = normalizeText(tx?.categoria);
  const planoDescNorm = normalizeText(tx?.planoContasDescricao);
  const descNorm = normalizeText(tx?.descricao);
  const empNorm = normalizeText(tx?.empresa);

  const catAndPlano = `${catNorm} ${planoDescNorm}`.trim();
  const fullText = `${catAndPlano} ${descNorm}`.trim();

  const isServiceKeyword = /\b(servic|peca|manutenc|revisao|oficina|subst)\b|servic|peca|manutenc|revisao|oficina/.test(catAndPlano);
  const isFuelText = /combustiv|abasteciment|gasolina|diesel|litros/.test(fullText);

  // 2. Combustível -> Cappta
  const destComb = findDestinoById(destinos, "dest_cappta_combustivel");
  if (destComb) {
    if (
      planoCodigo === "3.00.010" ||
      (/combustiv|abasteciment/.test(catAndPlano)) ||
      (isFuelText && !isServiceKeyword && !/peca|servic|manutenc|revisao/.test(descNorm))
    ) {
      return destComb;
    }
  }

  // 3. Peças e Serviços -> Inter
  const destServ = findDestinoById(destinos, "dest_inter_servicos");
  if (destServ) {
    if (
      planoCodigo === "3.00.012" ||
      planoCodigo === "3.00.014" ||
      isServiceKeyword ||
      /itens:\s*servicos|pecas\s*e\s*servicos|negociacao\s*servicos|revisao\s*geral/.test(descNorm)
    ) {
      return destServ;
    }
  }

  // 4. Taxas de Administração -> Vale Administradora
  const destTaxaAdm = findDestinoById(destinos, "dest_vale_taxa_adm");
  if (destTaxaAdm) {
    if (
      planoCodigo === "1.00.005" ||
      planoCodigo === "3.00.011" ||
      planoCodigo === "20" ||
      /taxa\s*(de\s*)?admin|taxa\s*adm|mensalidade/.test(catAndPlano) ||
      /taxa\s*(de\s*)?admin|taxa\s*adm/.test(descNorm)
    ) {
      return destTaxaAdm;
    }
  }

  // 5. Taxas de Marina -> Marina
  const destMarina = findDestinoById(destinos, "dest_marina_taxas");
  if (destMarina) {
    if (
      planoCodigo === "3.00.015" ||
      planoCodigo === "3.00.016" ||
      /marina|descida|colete|guarderia|vaga|estacionamento|passeio/.test(catAndPlano) ||
      /descida\s*avul?sa|taxa\s*(de\s*)?marina|colete/.test(descNorm) ||
      empNorm.includes("marina")
    ) {
      return destMarina;
    }
  }

  // 6. Vendas de Cotas -> Mexicano
  const destCotas = findDestinoById(destinos, "dest_mexicano_cotas");
  if (destCotas) {
    if (
      planoCodigo === "1.00.011" ||
      /venda\s*(de\s*)?cota|\bcota\b/.test(catAndPlano) ||
      empNorm === "mexicano"
    ) {
      return destCotas;
    }
  }

  // 7. Fallback by linked bank account
  if (tx?.contaBancariaId) {
    const contaIdStr = String(tx.contaBancariaId);
    const byConta = destinos.find((d) => d.contaBancariaId && d.contaBancariaId === contaIdStr);
    if (byConta) return byConta;
    // Also map "Serviços" (conta_1789995062232_pm08z) to Peças e Serviços
    if (contaIdStr === "conta_1789995062232_pm08z" && destServ) {
      return destServ;
    }
  }

  // 8. Fallback by company
  if (empNorm.includes("mexicano") && destCotas) return destCotas;
  if (empNorm.includes("marina") && destMarina) return destMarina;
  if (empNorm.includes("vale") && destTaxaAdm) return destTaxaAdm;

  return destTaxaAdm || destinos[0];
}

/**
 * Computes gross, gateway fee, and net amounts safely (including legacy rows with valorPago = 0).
 */
export function computeAsaasTxAmounts(tx: any): {
  valorBruto: number;
  taxaGateway: number;
  valorLiquido: number;
} {
  const valorBrutoRaw = Number(tx?.valorPago) > 0 ? Number(tx.valorPago) : Number(tx?.valor || 0);
  const valorBruto = Number(Math.max(0, valorBrutoRaw).toFixed(2));
  const taxaGateway = Number(Math.max(0, Number(tx?.taxaGateway || 0)).toFixed(2));
  const valorLiquidoRaw =
    Number(tx?.valorLiquido) > 0
      ? Number(tx.valorLiquido)
      : Math.max(0, valorBruto - taxaGateway);
  const valorLiquido = Number(Math.max(0, valorLiquidoRaw).toFixed(2));

  return {
    valorBruto,
    taxaGateway,
    valorLiquido,
  };
}

function formatBRLCompact(val: number): string {
  return `R$ ${Number(val || 0).toFixed(2).replace(".", ",")}`;
}

export function buildStructuredAsaasSingleDescription(
  tx: any,
  destino: AsaasRepasseDestino | null,
  descriptionNote = ""
): string {
  const baseDesc = String(tx?.descricao || tx?.categoria || `Fatura Ref #${tx?.id || ""}`).trim();
  const tag = destino?.tagCurta ? `[${destino.tagCurta}] ` : "";
  return `${tag}${baseDesc}${descriptionNote}`.slice(0, 500);
}

export function buildStructuredAsaasBulkDescription(
  items: Array<{ tx: any; finalValue: number; destino: AsaasRepasseDestino | null }>
): string {
  if (!items || items.length === 0) {
    return "Fatura Consolidada - Vila Náutica";
  }

  const grouped = new Map<string, { tag: string; total: number; count: number }>();
  for (const item of items) {
    const tag = item.destino?.tagCurta || "OUTROS";
    const prev = grouped.get(tag);
    if (!prev) {
      grouped.set(tag, { tag, total: Number(item.finalValue || 0), count: 1 });
    } else {
      prev.total = Number((prev.total + Number(item.finalValue || 0)).toFixed(2));
      prev.count += 1;
    }
  }

  const entries = Array.from(grouped.values());
  if (entries.length === 1) {
    const onlyTag = entries[0].tag;
    const summaryParts = items
      .slice(0, 4)
      .map((i) => String(i.tx?.categoria || i.tx?.descricao || "Item").trim().slice(0, 35));
    const suffix = summaryParts.length > 0 ? ` - ${summaryParts.join(", ")}${items.length > 4 ? "..." : ""}` : "";
    return `[${onlyTag}] Fatura Consolidada (${items.length} ${items.length === 1 ? "item" : "itens"})${suffix}`.slice(0, 500);
  }

  const breakdownStr = entries.map((e) => `${e.tag}: ${formatBRLCompact(e.total)}`).join(" | ");
  return `[MISTO] ${breakdownStr} (${items.length} itens)`.slice(0, 500);
}

export interface AsaasLiveSummary {
  saldoAsaas: number;
  transferenciasRecentes: Array<{
    id: string;
    date: string;
    value: number;
    balance: number;
    description: string;
    transferId: string | null;
  }>;
  fetchedAt: string;
}

export async function fetchAsaasLiveSummary(): Promise<AsaasLiveSummary> {
  const [bal, ft] = await Promise.all([
    asaasFetch("/finance/balance"),
    asaasFetch("/financialTransactions?limit=50"),
  ]);

  const saldoAsaas = Number(Number(bal?.balance || 0).toFixed(2));
  const rawTx = Array.isArray(ft?.data) ? ft.data : [];
  const transferenciasRecentes = rawTx
    .filter((t: any) => String(t?.type || "").toUpperCase() === "TRANSFER")
    .map((t: any) => ({
      id: String(t.id || ""),
      date: String(t.date || "").slice(0, 10),
      value: Math.abs(Number(t.value || 0)),
      balance: Number(t.balance || 0),
      description: String(t.description || ""),
      transferId: t.transferId ? String(t.transferId) : null,
    }));

  return {
    saldoAsaas,
    transferenciasRecentes,
    fetchedAt: new Date().toISOString(),
  };
}

export async function syncAsaasRepassesWithApi() {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados offline.");

  await ensureAsaasRepasseTables();

  const paidStatuses = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
  const paidMap = new Map<string, any>();

  for (const status of paidStatuses) {
    let offset = 0;
    const limit = 100;
    while (true) {
      const page = await asaasFetch(`/payments?status=${status}&limit=${limit}&offset=${offset}`);
      const items = Array.isArray(page?.data) ? page.data : [];
      for (const p of items) {
        if (p?.id) paidMap.set(String(p.id), p);
      }
      if (!page?.hasMore || items.length < limit) break;
      offset += limit;
    }
  }

  const [localRows]: any = await pool.query(`
    SELECT id, status, origemPagamento, valor, valorPago, taxaGateway, valorLiquido,
           dataPagamento, asaasPaymentId, asaasRepasseLoteId
    FROM TransacoesFinanceiras
    WHERE tipo = 'receita'
      AND (origemPagamento = 'ASAAS' OR (asaasPaymentId IS NOT NULL AND asaasPaymentId != ''))
  `);

  const byPaymentId = new Map<string, any[]>();
  for (const r of localRows as any[]) {
    if (!r.asaasPaymentId) continue;
    const pid = String(r.asaasPaymentId).trim();
    if (!pid) continue;
    if (!byPaymentId.has(pid)) byPaymentId.set(pid, []);
    byPaymentId.get(pid)!.push(r);
  }

  let falsosPositivosRemovidos = 0;
  let pagamentosAtualizados = 0;

  for (const [paymentId, rows] of byPaymentId.entries()) {
    let payment = paidMap.get(paymentId);

    if (!payment) {
      let directPayment: any = null;
      try {
        directPayment = await asaasFetch(`/payments/${paymentId}`);
      } catch {
        directPayment = null;
      }

      if (directPayment && !directPayment.deleted && paidStatuses.includes(String(directPayment.status || "").toUpperCase())) {
        payment = directPayment;
        paidMap.set(paymentId, directPayment);
      } else {
        for (const r of rows) {
          const st = String(r.status || "").toLowerCase();
          const unlocked = !r.asaasRepasseLoteId || String(r.asaasRepasseLoteId).trim() === "";
          if (["pago", "realizado"].includes(st) && unlocked) {
            await pool.query(
              `UPDATE TransacoesFinanceiras
               SET origemPagamento = CASE WHEN id LIKE 'gemp_%' THEN 'GEMP' ELSE 'MANUAL' END,
                   asaasPaymentId = NULL,
                   asaasPaymentUrl = NULL,
                   asaasBatchId = NULL,
                   gempConciliacaoStatus = CASE WHEN gempConciliacaoStatus = 'divergente_gemp' THEN 'conciliado_gemp' ELSE gempConciliacaoStatus END,
                   metadata = JSON_SET(COALESCE(NULLIF(metadata, ''), '{}'), '$.paidViaAsaas', false)
               WHERE id = ?`,
              [r.id]
            );
            falsosPositivosRemovidos += 1;
          }
        }
        continue;
      }
    }

    const payVal = Number(Number(payment.value || 0).toFixed(2));
    const payNet = Number(Number(payment.netValue ?? payVal).toFixed(2));
    const payFee = Math.max(0, Number((payVal - payNet).toFixed(2)));
    const payDate = String(payment.paymentDate || payment.confirmedDate || payment.creditDate || "").slice(0, 10);

    if (rows.length === 1) {
      const r = rows[0];
      const unlocked = !r.asaasRepasseLoteId || String(r.asaasRepasseLoteId).trim() === "";
      if (unlocked) {
        const curPago = Number(r.valorPago || 0);
        const curFee = Number(r.taxaGateway || 0);
        const curLiq = Number(r.valorLiquido || 0);
        const needsUpdate =
          String(r.status || "").toLowerCase() !== "pago" ||
          r.origemPagamento !== "ASAAS" ||
          Math.abs(curPago - payVal) > 0.01 ||
          Math.abs(curFee - payFee) > 0.01 ||
          Math.abs(curLiq - payNet) > 0.01 ||
          (payDate && r.dataPagamento !== payDate);

        if (needsUpdate) {
          await pool.query(
            `UPDATE TransacoesFinanceiras
             SET status = 'pago',
                 origemPagamento = 'ASAAS',
                 dataPagamento = COALESCE(NULLIF(?, ''), dataPagamento),
                 valor = ?,
                 valorPago = ?,
                 taxaGateway = ?,
                 valorLiquido = ?,
                 valorSaldo = 0,
                 metadata = JSON_MERGE_PATCH(
                   COALESCE(NULLIF(metadata, ''), '{}'),
                   JSON_OBJECT('paidViaAsaas', true, 'manualOverride', true, 'asaasPaidValue', ?, 'asaasNetValue', ?, 'asaasFee', ?)
                 )
             WHERE id = ?`,
            [payDate, payVal, payVal, payFee, payNet, payVal, payNet, payFee, r.id]
          );
          pagamentosAtualizados += 1;
        }
      } else if (r.origemPagamento !== "ASAAS") {
        await pool.query(`UPDATE TransacoesFinanceiras SET origemPagamento = 'ASAAS' WHERE id = ?`, [r.id]);
      }
    } else {
      const allUnlocked = rows.every((r) => !r.asaasRepasseLoteId || String(r.asaasRepasseLoteId).trim() === "");
      const sumLiq = rows.reduce((acc, r) => acc + computeAsaasTxAmounts(r).valorLiquido, 0);
      const sumFee = rows.reduce((acc, r) => acc + Number(r.taxaGateway || 0), 0);

      if (allUnlocked && (Math.abs(sumLiq - payNet) > 0.02 || Math.abs(sumFee - payFee) > 0.02)) {
        const baseSum = rows.reduce((acc, r) => acc + Number(r.valor || 0), 0);
        let allocVal = 0;
        let allocFee = 0;

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const ratio = baseSum > 0 ? Number(r.valor || 0) / baseSum : 1 / rows.length;
          let itemVal: number;
          let itemFee: number;
          if (i === rows.length - 1) {
            itemVal = Number(Math.max(0, payVal - allocVal).toFixed(2));
            itemFee = Number(Math.max(0, payFee - allocFee).toFixed(2));
          } else {
            itemVal = Number((payVal * ratio).toFixed(2));
            itemFee = Number((payFee * ratio).toFixed(2));
            allocVal = Number((allocVal + itemVal).toFixed(2));
            allocFee = Number((allocFee + itemFee).toFixed(2));
          }
          const itemNet = Number(Math.max(0, itemVal - itemFee).toFixed(2));

          await pool.query(
            `UPDATE TransacoesFinanceiras
             SET status = 'pago',
                 origemPagamento = 'ASAAS',
                 dataPagamento = COALESCE(NULLIF(?, ''), dataPagamento),
                 valor = ?,
                 valorPago = ?,
                 taxaGateway = ?,
                 valorLiquido = ?,
                 valorSaldo = 0,
                 metadata = JSON_MERGE_PATCH(
                   COALESCE(NULLIF(metadata, ''), '{}'),
                   JSON_OBJECT('paidViaAsaas', true, 'manualOverride', true, 'asaasPaidValue', ?, 'asaasNetValue', ?, 'asaasFee', ?)
                 )
             WHERE id = ?`,
            [payDate, itemVal, itemVal, itemFee, itemNet, itemVal, itemNet, itemFee, r.id]
          );
          pagamentosAtualizados += 1;
        }
      } else {
        for (const r of rows) {
          if (r.origemPagamento !== "ASAAS") {
            await pool.query(`UPDATE TransacoesFinanceiras SET origemPagamento = 'ASAAS' WHERE id = ?`, [r.id]);
          }
        }
      }
    }
  }

  invalidateDbCache();
  const liveSummary = await fetchAsaasLiveSummary();
  return {
    ...liveSummary,
    falsosPositivosRemovidos,
    pagamentosAtualizados,
    totalPagamentosAsaas: paidMap.size,
  };
}
