import * as FirebirdNamespace from "node-firebird";
import { getDbPool, getConfigValue, setConfigValue, invalidateDbCache, syncMultipleClientsFinancialStatus } from "./server-db";
import {
  classifyAndFormatGempReceita,
  formatGempDespesa,
  isLegacyConfusingGempDescription,
  type GempEmpresaKey,
} from "./server-gemp-descriptions";

const Firebird: any = (FirebirdNamespace as any).default?.attach
  ? (FirebirdNamespace as any).default
  : FirebirdNamespace;

export type { GempEmpresaKey };

export interface GempDbConfig {
  key: GempEmpresaKey;
  label: string;
  empresaSistema: string;
  cnpj: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export const GEMP_TIPO_DOC_MAP: Record<string, string> = {
  BL: "Boleto",
  PX: "PIX",
  DP: "Duplicata",
  DN: "Dinheiro",
  CT: "Cartão",
  CD: "Cartão Débito",
  CP: "Cartão Prazo",
  CR: "Crédito",
  TR: "Transferência",
  CH: "Cheque",
  CN: "Carnê",
  DS: "Depósito",
  DD: "Débito Direto",
  PP: "Pagar a Prazo",
  VL: "Vale",
  CB: "Cashback",
  NG: "Negociado",
};

export function getGempEmpresaPrefix(empKey: GempEmpresaKey): string {
  if (empKey === "MEXICANO") return "mex";
  if (empKey === "MARINA") return "marina";
  return "vale";
}

export function resolveGempEmpresaKeyFromSistema(empresa?: string | null): GempEmpresaKey | null {
  const norm = normalizeName(empresa);
  if (!norm) return null;
  if (norm.includes("MARINA")) return "MARINA";
  if (norm.includes("VALE")) return "VALE_ADMINISTRADORA";
  if (norm.includes("MEXICANO")) return "MEXICANO";
  return null;
}

export function getGempConfigs(): Record<GempEmpresaKey, GempDbConfig> {
  const host = process.env.GEMP_FB_HOST || "200.150.193.41";
  const port = parseInt(process.env.GEMP_FB_PORT || "3050", 10);
  const user = process.env.GEMP_FB_USER || "SYSDBA";
  const password = process.env.GEMP_FB_PASSWORD || "masterkey";

  return {
    MEXICANO: {
      key: "MEXICANO",
      label: "Mexicano Lanchas Ltda",
      empresaSistema: "Mexicano",
      cnpj: "42.206.594/0001-31",
      host,
      port,
      user,
      password,
      database: process.env.GEMP_FB_PATH_MEXICANO || "/opt/database/MEXICANO/VTDADOS.FDB",
    },
    VALE_ADMINISTRADORA: {
      key: "VALE_ADMINISTRADORA",
      label: "Vale Administradora de Bens",
      empresaSistema: "Vale Administradora",
      cnpj: "62.794.642/0001-67",
      host,
      port,
      user,
      password,
      database: process.env.GEMP_FB_PATH_VALE || "/opt/database/MEXICANO/VTDADOS2.FDB",
    },
    MARINA: {
      key: "MARINA",
      label: "Marina Velho Chico (C L S de Castro Marina Club)",
      empresaSistema: "Marina Velho Chico",
      cnpj: "65.614.161/0001-10",
      host,
      port,
      user,
      password,
      database: process.env.GEMP_FB_PATH_MARINA || "/opt/database/MEXICANO/VTDADOS1.FDB",
    },
  };
}

/**
 * Executa uma query SQL no Firebird 5.0 sempre em transação READ-ONLY
 * para evitar qualquer bloqueio (lock) no ERP GEMP em horário comercial.
 */
export function queryFirebirdReadOnly<T = any>(
  config: GempDbConfig,
  sql: string,
  params: any[] = []
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const options: any = {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      lowercase_keys: false,
      encoding: "WIN1252", // Charset nativo das bases Firebird GEMP (suporta 0x80-0x9F sem erro de transliteração)
      timeout: 20000,
    };

    Firebird.attach(options, (err: any, db: any) => {
      if (err) {
        return reject(new Error(`Falha ao conectar no Firebird (${config.label}): ${err.message || err}`));
      }

      db.transaction(Firebird.ISOLATION_READ_COMMITTED_READ_ONLY, (txErr: any, transaction: any) => {
        if (txErr) {
          try { db.detach(); } catch {}
          return reject(new Error(`Falha ao iniciar transação Read-Only (${config.label}): ${txErr.message || txErr}`));
        }

        transaction.query(sql, params, (qErr: any, result: any[]) => {
          transaction.commit(() => {
            try { db.detach(); } catch {}
            if (qErr) {
              return reject(new Error(`Erro na consulta SQL (${config.label}): ${qErr.message || qErr}`));
            }
            resolve((result || []) as T[]);
          });
        });
      });
    });
  });
}

function formatDateISO(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  return null;
}

function onlyDigits(val?: string | null): string {
  if (!val) return "";
  return String(val).replace(/\D/g, "");
}

function normalizeName(val?: string | null): string {
  if (!val) return "";
  return String(val)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function makeSlug(val?: string | null, maxLen = 30): string {
  return normalizeName(val)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen);
}

function isTruthyMeta(val: any): boolean {
  return val === true || val === "true" || val === 1 || val === "1";
}

function cleanGempOperador(raw?: string | null): string {
  if (!raw) return "GEMP ERP";
  const str = String(raw).trim();
  if (!str) return "GEMP ERP";
  const withoutDate = str.replace(/-\d{2}\/\d{2}\/\d{4}.*$/, "").trim();
  return withoutDate ? `${withoutDate} (GEMP)` : str.slice(0, 90);
}

function mapGempPlanoTipo(raw?: string | null): "receita" | "despesa" | "sem_fluxo" {
  const t = String(raw || "").trim().toUpperCase();
  if (t === "C") return "receita";
  if (t === "S") return "sem_fluxo";
  return "despesa";
}

function inferEmpresaFromBanco(row: any, fallbackEmpresa: string): string {
  const cnpj = onlyDigits(row.BANCO_CNPJ);
  const combined = normalizeName(`${row.TITULAR || ""} ${row.BANCO || ""}`);
  if (cnpj === "65614161000110") {
    return "Marina Velho Chico";
  }
  if (cnpj === "42206594000131" || combined.includes("MEXICANO")) {
    return "Mexicano";
  }
  if (combined.includes("MARINA") || combined.includes("MARI")) {
    return "Marina Velho Chico";
  }
  if (
    cnpj === "62794642000167" ||
    combined.includes("VALE") ||
    combined.includes("ADM") ||
    combined.includes("SERVICO") ||
    combined.includes("COMBUSTIVEL") ||
    combined.includes("CAPPTA")
  ) {
    return "Vale Administradora";
  }
  return fallbackEmpresa;
}

function inferTipoContaFromBanco(row: any): "banco" | "caixa" | "maquininha" {
  const name = normalizeName(row.BANCO);
  if (name.includes("CAIXA")) return "caixa";
  if (name.includes("CAPPTA")) return "maquininha";
  return "banco";
}

function buildBancoDedupKey(row: any): string {
  const codBanco = Number(row.CODBANCO || 0);
  const agDigits = onlyDigits(row.AGENCIA);
  const ccDigits = onlyDigits(row.CONTA);
  const tipo = inferTipoContaFromBanco(row);

  if (agDigits && ccDigits && agDigits !== "123" && ccDigits !== "123") {
    return `${codBanco}_${agDigits}_${ccDigits.slice(0, 7)}`;
  }
  return `${tipo}_${makeSlug(row.BANCO || `banco_${row.CODIGO}`, 28)}`;
}

function parseParcelaInfo(
  refParcela: string,
  descCobranca: string,
  prcFallback: any
): { numeroParcela: number; totalParcelas: number; hasExplicitTotal: boolean } {
  const matchRef = String(refParcela || "").match(/(\d+)\s*\/\s*(\d+)/);
  if (matchRef) {
    const num = parseInt(matchRef[1], 10);
    const tot = parseInt(matchRef[2], 10);
    const safeNum = !isNaN(num) ? num : 1;
    const safeTot = !isNaN(tot) && tot > 0 ? tot : Math.max(1, safeNum);
    return { numeroParcela: safeNum, totalParcelas: Math.max(safeNum, safeTot), hasExplicitTotal: true };
  }

  const matchDesc = String(descCobranca || "").match(/(?:PARC(?:ELA)?|JET|LANCHA|COTA|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?!\s*\/\s*\d)/i);
  if (matchDesc) {
    const num = parseInt(matchDesc[1], 10);
    const tot = parseInt(matchDesc[2], 10);
    if (!isNaN(num) && !isNaN(tot) && tot >= num && tot <= 120) {
      return { numeroParcela: num, totalParcelas: tot, hasExplicitTotal: true };
    }
  }

  const p = prcFallback !== null && prcFallback !== undefined && !isNaN(Number(prcFallback)) ? Number(prcFallback) : 1;
  return { numeroParcela: p, totalParcelas: Math.max(1, p), hasExplicitTotal: false };
}

// =========================================================================
// SINCRONIZAÇÃO ESTRUTURAL GEMP (PLANODECONTA, BANCO, CENTROCUSTO, FORNECEDOR)
// =========================================================================

async function fetchRawGempCatalogs() {
  const configs = getGempConfigs();
  const keys: GempEmpresaKey[] = ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"];
  const result: Record<
    GempEmpresaKey,
    { planos: any[]; bancos: any[]; centros: any[]; fornecedores: any[]; errors: string[] }
  > = {
    MEXICANO: { planos: [], bancos: [], centros: [], fornecedores: [], errors: [] },
    VALE_ADMINISTRADORA: { planos: [], bancos: [], centros: [], fornecedores: [], errors: [] },
    MARINA: { planos: [], bancos: [], centros: [], fornecedores: [], errors: [] },
  };

  await Promise.all(
    keys.map(async (empKey) => {
      const cfg = configs[empKey];
      try {
        const [planos, bancos, centros, fornecedores] = await Promise.all([
          queryFirebirdReadOnly(
            cfg,
            `SELECT PLANO_REDUZIDO, TRIM(PLANO_COD) AS PLANO_COD, TRIM(PLANO_DESCRICAO) AS PLANO_DESCRICAO,
                    TRIM(PLANO_TIPO) AS PLANO_TIPO, PLANO_GRAU, TRIM(PLANO_NIVEL) AS PLANO_NIVEL
             FROM PLANODECONTA
             ORDER BY PLANO_COD, PLANO_REDUZIDO`
          ),
          queryFirebirdReadOnly(
            cfg,
            `SELECT CODIGO, CODBANCO, TRIM(COALESCE(BANCO, '')) AS BANCO,
                    TRIM(COALESCE(AGENCIA, '')) AS AGENCIA, TRIM(COALESCE(AGENCIADIG, '')) AS AGENCIADIG,
                    TRIM(COALESCE(CONTA, '')) AS CONTA, TRIM(COALESCE(CONTADIG, '')) AS CONTADIG,
                    TRIM(COALESCE(TITULAR, '')) AS TITULAR, TRIM(COALESCE(BANCO_CNPJ, '')) AS BANCO_CNPJ
             FROM BANCO
             ORDER BY CODIGO`
          ),
          queryFirebirdReadOnly(
            cfg,
            `SELECT CC_CODIGO, TRIM(COALESCE(CC_DESCRICAO, '')) AS CC_DESCRICAO
             FROM CENTROCUSTO
             ORDER BY CC_CODIGO`
          ),
          queryFirebirdReadOnly(
            cfg,
            `SELECT CODIGO, TRIM(COALESCE(NOME, '')) AS NOME, TRIM(COALESCE(RAZAOSOCIAL, '')) AS RAZAOSOCIAL,
                    TRIM(COALESCE(CNPJ, '')) AS CNPJ, TRIM(COALESCE(FONE1, FONE2, '')) AS TELEFONE,
                    TRIM(COALESCE(EMAIL, '')) AS EMAIL, TRIM(COALESCE(FOR_BANCO_DESC, '')) AS BCO,
                    TRIM(COALESCE(FOR_BANCO_AGENCIA, '')) AS AG, TRIM(COALESCE(FOR_BANCO_CONTA, '')) AS CC,
                    TRIM(COALESCE(FOR_BANCO_TITULAR, '')) AS TIT, TRIM(COALESCE(FOR_PIX, '')) AS PIX
             FROM FORNECEDOR
             ORDER BY CODIGO`
          ),
        ]);
        result[empKey] = { planos, bancos, centros, fornecedores, errors: [] };
      } catch (err: any) {
        result[empKey].errors.push(err?.message || String(err));
      }
    })
  );

  return result;
}

export async function fetchGempStructurePreview() {
  const pool = getDbPool();
  const raw = await fetchRawGempCatalogs();

  let localStats = {
    planosCount: 0,
    planosGempCount: 0,
    contasCount: 0,
    contasGempCount: 0,
    centrosCount: 0,
    centrosGempCount: 0,
    fornecedoresCount: 0,
    fornecedoresGempCount: 0,
    mapCount: 0,
    protectedAsaasCount: 0,
    conciliacaoPendentes: 0,
  };

  if (pool) {
    try {
      const [[pRows], [cbRows], [ccRows], [fRows], [mRows], [txRows]] = await Promise.all([
        pool.query(`SELECT COUNT(*) total, SUM(origemSistema = 'GEMP' OR id LIKE 'gemp_%') gemp FROM PlanosDeContas`),
        pool.query(`SELECT COUNT(*) total, SUM(gempBancoId IS NOT NULL OR id LIKE 'gemp_%') gemp FROM ContasBancarias`),
        pool.query(`SELECT COUNT(*) total, SUM(origemSistema = 'GEMP' OR id LIKE 'gemp_%') gemp FROM CentrosDeCusto`),
        pool.query(`SELECT COUNT(*) total, SUM(gempFornecedorId IS NOT NULL OR id LIKE 'gemp_%') gemp FROM Fornecedores`),
        pool.query(`SELECT COUNT(*) total FROM GempCadastrosMap`),
        pool.query(
          `SELECT
             SUM(origemPagamento = 'ASAAS' OR JSON_EXTRACT(metadata, '$.paidViaAsaas') = true OR (status = 'pago' AND asaasPaymentId IS NOT NULL)) protectedAsaas,
             SUM(gempConciliacaoStatus IN ('pendente_baixa_gemp', 'divergente_gemp')) conciliacaoPendentes
           FROM TransacoesFinanceiras
           WHERE id LIKE 'gemp_%'`
        ),
      ]);
      const p = (pRows as any[])[0] || {};
      const cb = (cbRows as any[])[0] || {};
      const cc = (ccRows as any[])[0] || {};
      const f = (fRows as any[])[0] || {};
      const m = (mRows as any[])[0] || {};
      const tx = (txRows as any[])[0] || {};
      localStats = {
        planosCount: Number(p.total || 0),
        planosGempCount: Number(p.gemp || 0),
        contasCount: Number(cb.total || 0),
        contasGempCount: Number(cb.gemp || 0),
        centrosCount: Number(cc.total || 0),
        centrosGempCount: Number(cc.gemp || 0),
        fornecedoresCount: Number(f.total || 0),
        fornecedoresGempCount: Number(f.gemp || 0),
        mapCount: Number(m.total || 0),
        protectedAsaasCount: Number(tx.protectedAsaas || 0),
        conciliacaoPendentes: Number(tx.conciliacaoPendentes || 0),
      };
    } catch {}
  }

  return {
    success:
      raw.MEXICANO.errors.length === 0 ||
      raw.VALE_ADMINISTRADORA.errors.length === 0 ||
      raw.MARINA.errors.length === 0,
    errors: [...raw.MEXICANO.errors, ...raw.VALE_ADMINISTRADORA.errors, ...raw.MARINA.errors],
    firebird: {
      MEXICANO: {
        planos: raw.MEXICANO.planos.length,
        bancos: raw.MEXICANO.bancos.length,
        centros: raw.MEXICANO.centros.length,
        fornecedores: raw.MEXICANO.fornecedores.length,
      },
      VALE_ADMINISTRADORA: {
        planos: raw.VALE_ADMINISTRADORA.planos.length,
        bancos: raw.VALE_ADMINISTRADORA.bancos.length,
        centros: raw.VALE_ADMINISTRADORA.centros.length,
        fornecedores: raw.VALE_ADMINISTRADORA.fornecedores.length,
      },
      MARINA: {
        planos: raw.MARINA.planos.length,
        bancos: raw.MARINA.bancos.length,
        centros: raw.MARINA.centros.length,
        fornecedores: raw.MARINA.fornecedores.length,
      },
    },
    local: localStats,
    amostraBancos: {
      MEXICANO: raw.MEXICANO.bancos.map((b) => ({
        codigo: b.CODIGO,
        banco: b.BANCO,
        agencia: b.AGENCIA,
        conta: b.CONTA,
        titular: b.TITULAR,
        empresaInferida: inferEmpresaFromBanco(b, "Mexicano"),
      })),
      VALE_ADMINISTRADORA: raw.VALE_ADMINISTRADORA.bancos.map((b) => ({
        codigo: b.CODIGO,
        banco: b.BANCO,
        agencia: b.AGENCIA,
        conta: b.CONTA,
        titular: b.TITULAR,
        empresaInferida: inferEmpresaFromBanco(b, "Vale Administradora"),
      })),
      MARINA: raw.MARINA.bancos.map((b) => ({
        codigo: b.CODIGO,
        banco: b.BANCO,
        agencia: b.AGENCIA,
        conta: b.CONTA,
        titular: b.TITULAR,
        empresaInferida: inferEmpresaFromBanco(b, "Marina Velho Chico"),
      })),
    },
  };
}

export async function syncGempStructuralCatalogs() {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const raw = await fetchRawGempCatalogs();
  const configs = getGempConfigs();
  const nowIso = new Date().toISOString();

  // Garantir existência de GempCadastrosMap
  await pool.query(`
    CREATE TABLE IF NOT EXISTS GempCadastrosMap (
      entidade VARCHAR(30) NOT NULL,
      origemEmpresa VARCHAR(30) NOT NULL,
      gempCodigo INT NOT NULL,
      localId VARCHAR(50) NOT NULL,
      gempCodigoStr VARCHAR(50) NULL,
      gempNomeOriginal VARCHAR(255) NULL,
      updatedAt VARCHAR(50) NOT NULL,
      PRIMARY KEY (entidade, origemEmpresa, gempCodigo),
      INDEX idx_gcm_local (entidade, localId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  const mapRows: Array<{
    entidade: string;
    origemEmpresa: GempEmpresaKey;
    gempCodigo: number;
    localId: string;
    gempCodigoStr: string | null;
    gempNomeOriginal: string | null;
  }> = [];

  // -----------------------------------------------------------------------
  // 1. PLANODECONTA -> Árvore corporativa unificada de 3 níveis + Mapa
  // -----------------------------------------------------------------------
  interface PlanoNode {
    id: string;
    codigoContabil: string;
    descricao: string;
    tipo: "receita" | "despesa" | "sem_fluxo";
    grau: number;
    nivel: "S" | "A";
    parentCode: string | null;
    parentId: string | null;
    gempCodReduzido: number | null;
  }

  const synthNodes = new Map<string, PlanoNode>();
  const ensureSynth = (
    code: string,
    descricao: string,
    tipo: "receita" | "despesa" | "sem_fluxo",
    grau: number,
    parentCode: string | null
  ) => {
    if (!synthNodes.has(code)) {
      synthNodes.set(code, {
        id: `gemp_pcs_${code.replace(/[^a-zA-Z0-9]/g, "_")}`.slice(0, 50),
        codigoContabil: code,
        descricao,
        tipo,
        grau,
        nivel: "S",
        parentCode,
        parentId: null,
        gempCodReduzido: null,
      });
    }
  };

  // Nós sintéticos base garantindo hierarquia completa (inclusive grupos implícitos no GEMP)
  ensureSynth("1", "FATURAMENTO", "receita", 1, null);
  ensureSynth("1.00", "FATURAMENTO OPERACIONAL", "receita", 2, "1");
  ensureSynth("2", "SALDO INICIAL", "receita", 1, null);
  ensureSynth("2.00", "SALDOS INICIAIS", "receita", 2, "2");
  ensureSynth("3", "RECEITA TOTAL", "receita", 1, null);
  ensureSynth("4", "DESPESAS OPERACIONAIS", "despesa", 1, null);
  ensureSynth("4.05", "DESPESAS COM VEICULOS / EMBARCACOES", "despesa", 2, "4");
  ensureSynth("5", "CLASSIFICAÇÃO SEM FLUXO", "sem_fluxo", 1, null);
  ensureSynth("5.00", "CLASSIFICAÇÃO SEM FLUXO", "sem_fluxo", 2, "5");
  ensureSynth("6", "OUTRAS OPERAÇÕES", "despesa", 1, null);
  ensureSynth("6.00", "APONTAMENTOS E OUTRAS SAÍDAS", "despesa", 2, "6");

  const analyticNodes = new Map<string, PlanoNode>();

  const registerAnalytic = (
    id: string,
    codigoContabil: string,
    descricao: string,
    tipo: "receita" | "despesa" | "sem_fluxo",
    grau: number,
    gempCodReduzido: number,
    empKey: GempEmpresaKey,
    origCodStr: string,
    origDesc: string
  ) => {
    const parts = codigoContabil.split(".").filter(Boolean);
    let parentCode: string | null = null;
    if (parts.length >= 3) parentCode = `${parts[0]}.${parts[1]}`;
    else if (parts.length === 2) parentCode = parts[0];

    if (!analyticNodes.has(id)) {
      analyticNodes.set(id, {
        id: id.slice(0, 50),
        codigoContabil,
        descricao,
        tipo,
        grau,
        nivel: "A",
        parentCode,
        parentId: null,
        gempCodReduzido,
      });
    }

    mapRows.push({
      entidade: "PLANO",
      origemEmpresa: empKey,
      gempCodigo: gempCodReduzido,
      localId: id.slice(0, 50),
      gempCodigoStr: origCodStr,
      gempNomeOriginal: origDesc,
    });
  };

  for (const empKey of ["VALE_ADMINISTRADORA", "MEXICANO", "MARINA"] as GempEmpresaKey[]) {
    for (const row of raw[empKey].planos) {
      const codStr = String(row.PLANO_COD || "").trim();
      const desc = String(row.PLANO_DESCRICAO || "").trim() || `Plano ${codStr || row.PLANO_REDUZIDO}`;
      const tipo = mapGempPlanoTipo(row.PLANO_TIPO);
      const grau = Number(row.PLANO_GRAU || 3);
      const nivel = String(row.PLANO_NIVEL || "A").trim().toUpperCase() === "S" ? "S" : "A";
      const red = row.PLANO_REDUZIDO !== null && row.PLANO_REDUZIDO !== undefined ? Number(row.PLANO_REDUZIDO) : null;

      if (nivel === "S" || red === null) {
        if (!codStr) continue;
        // Normalizar 4.05.000 -> grupo 4.05 e 2.00.000 -> grupo 2.00
        const normCode = codStr === "4.05.000" ? "4.05" : codStr === "2.00.000" ? "2.00" : codStr;
        const normGrau = normCode === "4.05" || normCode === "2.00" ? 2 : grau;
        const parts = normCode.split(".").filter(Boolean);
        const parentCode = parts.length >= 2 ? parts[0] : null;
        if (synthNodes.has(normCode)) {
          const cur = synthNodes.get(normCode)!;
          cur.descricao = desc;
          cur.tipo = tipo;
        } else {
          ensureSynth(normCode, desc, tipo, normGrau, parentCode);
        }
        continue;
      }

      // Tratamento explícito das colisões conhecidas entre Mexicano (VTDADOS) e Vale Adm (VTDADOS2)
      if (empKey === "MEXICANO" && red === 168 && codStr === "3.00.010") {
        registerAnalytic("gemp_pc_mex_168", "3.00.016", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (empKey === "VALE_ADMINISTRADORA" && red === 171 && codStr === "3.00.010") {
        registerAnalytic("gemp_pc_3_00_010", "3.00.010", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (red === 67 && codStr === "4.05.007") {
        registerAnalytic(
          "gemp_pc_4_05_007",
          "4.05.007",
          "SERVICOS - PECAS / REVISAO PERIODICA",
          "despesa",
          3,
          red,
          empKey,
          codStr,
          desc
        );
        continue;
      }
      if (red === 147) {
        registerAnalytic(
          "gemp_pc_6_00_000",
          "6.00.000",
          "APONTAMENTO DE TITULO(S)",
          "despesa",
          3,
          red,
          empKey,
          codStr,
          desc
        );
        continue;
      }
      if (empKey === "MEXICANO" && red === 170) {
        registerAnalytic("gemp_pc_2_00_001", "2.00.001", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (empKey === "VALE_ADMINISTRADORA" && red === 170) {
        registerAnalytic("gemp_pc_2_00_000", "2.00.000", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (empKey === "MARINA" && red === 170) {
        registerAnalytic("gemp_pc_3_00_010", "3.00.010", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (empKey === "MARINA" && red === 172) {
        registerAnalytic("gemp_pc_marina_172", "3.00.011", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }
      if (empKey === "MARINA" && red === 176) {
        registerAnalytic("gemp_pc_2_00_000", "2.00.000", desc, tipo, 3, red, empKey, codStr, desc);
        continue;
      }

      // Regra geral: chave por código contábil se padronizado, senão reduzido
      const slugCod = codStr ? codStr.replace(/[^a-zA-Z0-9]/g, "_") : `red_${red}`;
      let targetId = `gemp_pc_${slugCod}`.slice(0, 50);

      // Se já houver outro registro com mesmo targetId porém descrição totalmente diferente, separar por empresa/reduzido
      const existingNode = analyticNodes.get(targetId);
      if (existingNode && normalizeName(existingNode.descricao) !== normalizeName(desc)) {
        const empPrefix = getGempEmpresaPrefix(empKey);
        targetId = `gemp_pc_${empPrefix}_${red}`.slice(0, 50);
      }

      // Garantir pai sintético caso surja um código grau 2 não previsto (ex: 4.99.001)
      const parts = codStr.split(".").filter(Boolean);
      if (parts.length >= 2) {
        const grp1 = parts[0];
        if (!synthNodes.has(grp1)) ensureSynth(grp1, `GRUPO ${grp1}`, tipo, 1, null);
        if (parts.length >= 3) {
          const grp2 = `${parts[0]}.${parts[1]}`;
          if (!synthNodes.has(grp2)) ensureSynth(grp2, `SUBGRUPO ${grp2}`, tipo, 2, grp1);
        }
      }

      registerAnalytic(targetId, codStr || String(red), desc, tipo, grau, red, empKey, codStr, desc);
    }
  }

  // Resolver parentId de todos os nós (sintéticos grau 2 -> grau 1; analíticos -> grau 2 ou grau 1)
  for (const s of synthNodes.values()) {
    if (s.parentCode && synthNodes.has(s.parentCode)) {
      s.parentId = synthNodes.get(s.parentCode)!.id;
    }
  }
  for (const a of analyticNodes.values()) {
    if (a.parentCode && synthNodes.has(a.parentCode)) {
      a.parentId = synthNodes.get(a.parentCode)!.id;
    } else if (a.codigoContabil.includes(".")) {
      const root = a.codigoContabil.split(".")[0];
      if (synthNodes.has(root)) a.parentId = synthNodes.get(root)!.id;
    }
  }

  const allPlanoNodes = [
    ...Array.from(synthNodes.values()).sort((a, b) => a.grau - b.grau),
    ...Array.from(analyticNodes.values()),
  ];

  for (const p of allPlanoNodes) {
    await pool.query(
      `INSERT INTO PlanosDeContas (id, codigoContabil, descricao, tipo, empresa, status, parentId, grau, nivel, gempCodReduzido, origemSistema, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 'Todos', 'ativo', ?, ?, ?, ?, 'GEMP', ?, ?)
       ON DUPLICATE KEY UPDATE
         codigoContabil=VALUES(codigoContabil),
         descricao=VALUES(descricao),
         tipo=VALUES(tipo),
         empresa=VALUES(empresa),
         parentId=VALUES(parentId),
         grau=VALUES(grau),
         nivel=VALUES(nivel),
         gempCodReduzido=VALUES(gempCodReduzido),
         origemSistema='GEMP',
         updatedAt=VALUES(updatedAt)`,
      [p.id, p.codigoContabil, p.descricao, p.tipo, p.parentId, p.grau, p.nivel, p.gempCodReduzido, nowIso, nowIso]
    );
  }

  // -----------------------------------------------------------------------
  // 2. BANCO -> ContasBancarias (sem sobrescrever Asaas/Split/Saldo) + Mapa
  // -----------------------------------------------------------------------
  const syncedContas = new Set<string>();
  for (const empKey of ["VALE_ADMINISTRADORA", "MEXICANO", "MARINA"] as GempEmpresaKey[]) {
    const cfg = configs[empKey];
    for (const row of raw[empKey].bancos) {
      const gempCodigo = Number(row.CODIGO);
      const nomeBanco = String(row.BANCO || "").trim() || `Banco GEMP #${gempCodigo}`;
      const dedupKey = buildBancoDedupKey(row);
      const localId = `gemp_bco_${dedupKey}`.slice(0, 50);
      const empresaConta = inferEmpresaFromBanco(row, cfg.empresaSistema);
      const tipoConta = inferTipoContaFromBanco(row);
      const codBancoFebraban = row.CODBANCO ? String(row.CODBANCO).padStart(3, "0") : null;
      const agFull = row.AGENCIA ? `${row.AGENCIA}${row.AGENCIADIG ? `-${row.AGENCIADIG}` : ""}` : null;
      const ccFull = row.CONTA ? `${row.CONTA}${row.CONTADIG ? `-${row.CONTADIG}` : ""}` : null;
      const titular = String(row.TITULAR || "").trim() || null;
      const cnpjTitular = String(row.BANCO_CNPJ || "").trim() || null;

      if (!syncedContas.has(localId)) {
        syncedContas.add(localId);
        await pool.query(
          `INSERT INTO ContasBancarias (
             id, nome, empresa, banco, agencia, conta, saldoInicial, status,
             tipoConta, codBancoFebraban, titular, cnpjTitular, gempBancoId,
             createdAt, updatedAt
           )
           VALUES (?, ?, ?, ?, ?, ?, 0, 'ativo', ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             nome=VALUES(nome),
             empresa=VALUES(empresa),
             banco=VALUES(banco),
             agencia=COALESCE(VALUES(agencia), ContasBancarias.agencia),
             conta=COALESCE(VALUES(conta), ContasBancarias.conta),
             tipoConta=VALUES(tipoConta),
             codBancoFebraban=VALUES(codBancoFebraban),
             titular=COALESCE(VALUES(titular), ContasBancarias.titular),
             cnpjTitular=COALESCE(VALUES(cnpjTitular), ContasBancarias.cnpjTitular),
             gempBancoId=VALUES(gempBancoId),
             updatedAt=VALUES(updatedAt)`,
          [
            localId,
            nomeBanco,
            empresaConta,
            nomeBanco,
            agFull,
            ccFull,
            tipoConta,
            codBancoFebraban,
            titular,
            cnpjTitular,
            gempCodigo,
            nowIso,
            nowIso,
          ]
        );
      }

      mapRows.push({
        entidade: "BANCO",
        origemEmpresa: empKey,
        gempCodigo,
        localId,
        gempCodigoStr: codBancoFebraban,
        gempNomeOriginal: nomeBanco,
      });
    }
  }

  // -----------------------------------------------------------------------
  // 3. CENTROCUSTO -> CentrosDeCusto + Mapa
  // -----------------------------------------------------------------------
  const ccByNorm = new Map<
    string,
    { id: string; nome: string; empresas: Set<string>; gempCodigo: number; mappings: Array<{ empKey: GempEmpresaKey; code: number; orig: string }> }
  >();

  for (const empKey of ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"] as GempEmpresaKey[]) {
    const cfg = configs[empKey];
    for (const row of raw[empKey].centros) {
      const ccCod = Number(row.CC_CODIGO);
      const ccDesc = String(row.CC_DESCRICAO || "").trim();
      if (!ccDesc) continue;
      // Normaliza plural 'CUSTOS DE INVESTIMENTOS' vs 'CUSTOS DE INVESTIMENTO'
      let norm = normalizeName(ccDesc);
      if (norm === "CUSTOS DE INVESTIMENTOS") norm = "CUSTOS DE INVESTIMENTO";

      if (!ccByNorm.has(norm)) {
        ccByNorm.set(norm, {
          id: `gemp_cc_${makeSlug(norm, 40)}`.slice(0, 50),
          nome: ccDesc,
          empresas: new Set([cfg.empresaSistema]),
          gempCodigo: ccCod,
          mappings: [],
        });
      } else {
        ccByNorm.get(norm)!.empresas.add(cfg.empresaSistema);
      }
      ccByNorm.get(norm)!.mappings.push({ empKey, code: ccCod, orig: ccDesc });
    }
  }

  for (const cc of ccByNorm.values()) {
    const empLabel = cc.empresas.size > 1 ? "Todos" : Array.from(cc.empresas)[0];
    await pool.query(
      `INSERT INTO CentrosDeCusto (id, nome, empresa, status, gempCcCodigo, origemSistema, createdAt, updatedAt)
       VALUES (?, ?, ?, 'ativo', ?, 'GEMP', ?, ?)
       ON DUPLICATE KEY UPDATE
         nome=VALUES(nome),
         empresa=VALUES(empresa),
         gempCcCodigo=VALUES(gempCcCodigo),
         origemSistema='GEMP',
         updatedAt=VALUES(updatedAt)`,
      [cc.id, cc.nome, empLabel, cc.gempCodigo, nowIso, nowIso]
    );
    for (const m of cc.mappings) {
      mapRows.push({
        entidade: "CENTRO_CUSTO",
        origemEmpresa: m.empKey,
        gempCodigo: m.code,
        localId: cc.id,
        gempCodigoStr: String(m.code),
        gempNomeOriginal: m.orig,
      });
    }
  }

  // -----------------------------------------------------------------------
  // 4. FORNECEDOR -> Fornecedores + Mapa + Fornecedor Gateway Asaas
  // -----------------------------------------------------------------------
  const [existingFornRows] = await pool.query("SELECT id, nomeFantasia, razaoSocial, cnpjCpf FROM Fornecedores");
  const existingFornByDoc = new Map<string, any>();
  const existingFornByName = new Map<string, any>();
  for (const ef of existingFornRows as any[]) {
    const d = onlyDigits(ef.cnpjCpf);
    if (d.length === 11 || d.length === 14) existingFornByDoc.set(d, ef);
    const n1 = normalizeName(ef.nomeFantasia);
    const n2 = normalizeName(ef.razaoSocial);
    if (n1) existingFornByName.set(n1, ef);
    if (n2) existingFornByName.set(n2, ef);
  }

  const syncedForns = new Set<string>();
  for (const empKey of ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"] as GempEmpresaKey[]) {
    const cfg = configs[empKey];
    for (const row of raw[empKey].fornecedores) {
      const fCod = Number(row.CODIGO);
      const nome = String(row.NOME || "").trim() || String(row.RAZAOSOCIAL || "").trim() || `Fornecedor GEMP #${fCod}`;
      const razao = String(row.RAZAOSOCIAL || "").trim() || nome;
      const cnpjRaw = String(row.CNPJ || "").trim();
      const cnpjDigits = onlyDigits(cnpjRaw);
      const normF = normalizeName(nome);
      const tel = String(row.TELEFONE || "").trim() || null;
      const email = String(row.EMAIL || "").trim() || null;

      const bankParts: string[] = [];
      if (row.BCO) bankParts.push(`Banco: ${row.BCO}`);
      if (row.AG) bankParts.push(`Ag: ${row.AG}`);
      if (row.CC) bankParts.push(`CC: ${row.CC}`);
      if (row.TIT) bankParts.push(`Titular: ${row.TIT}`);
      if (row.PIX) bankParts.push(`PIX: ${row.PIX}`);
      const dadosBancarios = bankParts.length > 0 ? bankParts.join(" | ") : null;

      let matchedExisting =
        (cnpjDigits.length === 11 || cnpjDigits.length === 14 ? existingFornByDoc.get(cnpjDigits) : null) ||
        (normF ? existingFornByName.get(normF) : null) ||
        null;

      let localId: string;
      if (matchedExisting) {
        localId = matchedExisting.id;
      } else if (cnpjDigits.length === 11 || cnpjDigits.length === 14) {
        localId = `gemp_forn_${cnpjDigits}`.slice(0, 50);
      } else {
        const empPrefix = getGempEmpresaPrefix(empKey);
        localId = `gemp_forn_${empPrefix}_${fCod}`.slice(0, 50);
      }

      if (!syncedForns.has(localId)) {
        syncedForns.add(localId);
        await pool.query(
          `INSERT INTO Fornecedores (id, nomeFantasia, razaoSocial, cnpjCpf, empresaId, dadosBancarios, telefone, email, gempFornecedorId, status, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativo', ?, ?)
           ON DUPLICATE KEY UPDATE
             nomeFantasia=COALESCE(NULLIF(Fornecedores.nomeFantasia, ''), VALUES(nomeFantasia)),
             razaoSocial=COALESCE(NULLIF(Fornecedores.razaoSocial, ''), VALUES(razaoSocial)),
             cnpjCpf=COALESCE(NULLIF(Fornecedores.cnpjCpf, ''), VALUES(cnpjCpf)),
             dadosBancarios=COALESCE(NULLIF(Fornecedores.dadosBancarios, ''), VALUES(dadosBancarios)),
             telefone=COALESCE(NULLIF(Fornecedores.telefone, ''), VALUES(telefone)),
             email=COALESCE(NULLIF(Fornecedores.email, ''), VALUES(email)),
             gempFornecedorId=COALESCE(Fornecedores.gempFornecedorId, VALUES(gempFornecedorId)),
             updatedAt=VALUES(updatedAt)`,
          [localId, nome, razao, cnpjRaw || null, cfg.empresaSistema, dadosBancarios, tel, email, fCod, nowIso, nowIso]
        );
        const infoObj = { id: localId, nomeFantasia: nome, razaoSocial: razao, cnpjCpf: cnpjRaw };
        if (cnpjDigits.length === 11 || cnpjDigits.length === 14) existingFornByDoc.set(cnpjDigits, infoObj);
        if (normF) existingFornByName.set(normF, infoObj);
      }

      mapRows.push({
        entidade: "FORNECEDOR",
        origemEmpresa: empKey,
        gempCodigo: fCod,
        localId,
        gempCodigoStr: cnpjRaw || String(fCod),
        gempNomeOriginal: nome,
      });
    }
  }

  // Garantir fornecedor fixo do Gateway Asaas
  await pool.query(
    `INSERT INTO Fornecedores (id, nomeFantasia, razaoSocial, cnpjCpf, empresaId, dadosBancarios, status, createdAt, updatedAt)
     VALUES ('forn_asaas_gateway', 'Asaas Gestão Financeira', 'ASAAS GESTAO FINANCEIRA INSTITUICAO DE PAGAMENTO S.A.', '19.540.550/0001-21', 'Todos', 'Gateway de Pagamentos Asaas (Tarifas Bancárias)', 'ativo', ?, ?)
     ON DUPLICATE KEY UPDATE
       nomeFantasia=VALUES(nomeFantasia),
       razaoSocial=VALUES(razaoSocial),
       cnpjCpf=VALUES(cnpjCpf),
       empresaId='Todos',
       updatedAt=VALUES(updatedAt)`,
    [nowIso, nowIso]
  );

  // Gravar mapa De-Para em lotes
  const MAP_BATCH = 250;
  for (let i = 0; i < mapRows.length; i += MAP_BATCH) {
    const slice = mapRows.slice(i, i + MAP_BATCH);
    const placeholders = slice.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", ");
    const params: any[] = [];
    for (const m of slice) {
      params.push(
        m.entidade,
        m.origemEmpresa,
        m.gempCodigo,
        m.localId,
        m.gempCodigoStr,
        m.gempNomeOriginal ? m.gempNomeOriginal.slice(0, 255) : null,
        nowIso
      );
    }
    await pool.query(
      `INSERT INTO GempCadastrosMap (entidade, origemEmpresa, gempCodigo, localId, gempCodigoStr, gempNomeOriginal, updatedAt)
       VALUES ${placeholders}
       ON DUPLICATE KEY UPDATE
         localId=VALUES(localId),
         gempCodigoStr=VALUES(gempCodigoStr),
         gempNomeOriginal=VALUES(gempNomeOriginal),
         updatedAt=VALUES(updatedAt)`,
      params
    );
  }

  // -----------------------------------------------------------------------
  // 5. Configurações padrão automáticas (se ainda vazias)
  // -----------------------------------------------------------------------
  const curTaxaPlano = await getConfigValue("fin_asaas_taxa_plano_contas_id");
  if (!curTaxaPlano) {
    if (analyticNodes.has("gemp_pc_4_10_006")) {
      await setConfigValue("fin_asaas_taxa_plano_contas_id", "gemp_pc_4_10_006");
    } else if (analyticNodes.has("gemp_pc_4_10_001")) {
      await setConfigValue("fin_asaas_taxa_plano_contas_id", "gemp_pc_4_10_001");
    }
  }
  const curVendaPlano = await getConfigValue("venda_padrao_plano_contas_id");
  if (!curVendaPlano && analyticNodes.has("gemp_pc_1_00_011")) {
    await setConfigValue("venda_padrao_plano_contas_id", "gemp_pc_1_00_011");
  }
  const curTaxaAdmPlano = await getConfigValue("taxa_adm_padrao_plano_contas_id");
  if (!curTaxaAdmPlano && analyticNodes.has("gemp_pc_1_00_005")) {
    await setConfigValue("taxa_adm_padrao_plano_contas_id", "gemp_pc_1_00_005");
  }

  invalidateDbCache();

  return {
    success: true,
    errors: [...raw.MEXICANO.errors, ...raw.VALE_ADMINISTRADORA.errors, ...raw.MARINA.errors],
    planosSincronizados: allPlanoNodes.length,
    contasSincronizadas: syncedContas.size,
    centrosSincronizados: ccByNorm.size,
    fornecedoresSincronizados: syncedForns.size + 1,
    mapeamentosGravados: mapRows.length,
  };
}

// =========================================================================
// PRÉ-VISUALIZAÇÃO & IMPORTAÇÃO DE TÍTULOS (RECEBER & PAGAR)
// =========================================================================

export interface GempPreviewOptions {
  empresas?: GempEmpresaKey[];
  tipos?: ("receita" | "despesa")[];
  escopo?: "abertos_e_quitados_corte" | "apenas_abertos" | "todo_historico";
  dataCorteQuitados?: string; // YYYY-MM-DD
}

export interface GempPreviewItem {
  id: string;
  gempId: number;
  origemEmpresa: GempEmpresaKey;
  empresa: string;
  tipo: "receita" | "despesa";
  categoria: string;
  valor: number;
  valorOriginal: number;
  valorDesconto: number;
  valorJuros: number;
  valorMulta: number;
  valorPago: number;
  valorSaldo: number;
  dataEmissao: string | null;
  dataVencimento: string;
  dataPagamento: string | null;
  status: "lancado" | "vencido" | "pago" | "cancelado" | "negociado";
  situacaoGemp: string;
  descricao: string;
  documento: number;
  numeroParcela: number;
  totalParcelas: number;
  grupoParcelamentoId: string | null;
  operador: string;
  tipoDocumento: string | null;
  metodoPagamento: string | null;
  // Classificação contábil auto-mapeada
  planoContasId: string | null;
  planoContasCodigoLocal: string | null;
  planoContasNomeLocal: string | null;
  contaBancariaId: string | null;
  contaBancariaNomeLocal: string | null;
  centroCustoId: string | null;
  centroCustoNomeLocal: string | null;
  // Vínculos com o sistema local
  clienteId: string | null;
  clienteNomeLocal: string | null;
  embarcacaoId: string | null;
  embarcacaoNomeLocal: string | null;
  fornecedorId: string | null;
  fornecedorNomeLocal: string | null;
  // Dados originais do GEMP
  gempFavorecidoId: number;
  gempFavorecidoNome: string;
  gempFavorecidoDoc: string;
  gempFavorecidoTelefone: string;
  gempServicosItens: string;
  gempEmbarcacaoVaga: string;
  gempReferenciaParcela: string;
  gempDescricaoOriginal: string;
  gempCodPlano: number | null;
  gempCodBanco: number | null;
  gempCodCc: number | null;
  gempNomeBanco: string;
  // Estado de sincronização e conciliação híbrida
  acaoSincronizacao: "novo" | "atualizar" | "inalterado" | "protegido_asaas" | "conciliar_gemp";
  gempConciliacaoStatus: "pendente_baixa_gemp" | "conciliado_gemp" | "divergente_gemp" | null;
  origemPagamento: "ASAAS" | "GEMP" | "MANUAL" | null;
  statusAnteriorLocal?: string | null;
  needsDescriptionRepair?: boolean;
  gempRegraClassificacao?: string;
  metadata: Record<string, any>;
}

export async function fetchGempPreview(options: GempPreviewOptions) {
  const configs = getGempConfigs();
  const empresasToQuery: GempEmpresaKey[] =
    options.empresas && options.empresas.length > 0
      ? options.empresas
      : ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"];

  const tiposToQuery: ("receita" | "despesa")[] =
    options.tipos && options.tipos.length > 0
      ? options.tipos
      : ["receita", "despesa"];

  const escopo = options.escopo || "abertos_e_quitados_corte";
  const defaultCutoff = new Date();
  defaultCutoff.setFullYear(defaultCutoff.getFullYear() - 1);
  const dataCorte =
    options.dataCorteQuitados && /^\d{4}-\d{2}-\d{2}$/.test(options.dataCorteQuitados)
      ? options.dataCorteQuitados
      : defaultCutoff.toISOString().split("T")[0];

  const pool = getDbPool();
  const clientByCpf = new Map<string, any>();
  const clientByName = new Map<string, any>();
  const boatById = new Map<string, any>();
  const boatByCode = new Map<string, any>();
  const boatByName = new Map<string, any>();
  const fornByDoc = new Map<string, any>();
  const fornByName = new Map<string, any>();
  const fornsAll = new Map<string, any>();
  const planoByCodigo = new Map<string, any>();
  const planoByDesc = new Map<string, any>();
  const planosAll = new Map<string, any>();
  const contaByName = new Map<string, any>();
  const contasAll = new Map<string, any>();
  const centroByEmpresa = new Map<string, any>();
  const centrosAll = new Map<string, any>();
  const existingTxMap = new Map<string, any>();
  const existingByGempRef = new Map<string, any>();

  // Mapas De-Para GempCadastrosMap
  const gempPlanoMap = new Map<string, string>();
  const gempBancoMap = new Map<string, string>();
  const gempCcMap = new Map<string, string>();
  const gempFornMap = new Map<string, string>();
  const gempClienteMap = new Map<string, string>();
  const clientEmpresasMap = new Map<string, Set<string>>();
  const boatEmpresasMap = new Map<string, Set<string>>();
  const marinaBoatsList: any[] = [];
  const clientById = new Map<string, any>();

  const vendaPadraoPlanoId = (await getConfigValue("venda_padrao_plano_contas_id")) || "";
  const vendaPadraoCentroId = (await getConfigValue("venda_padrao_centro_custo_id")) || "";
  const vendaPadraoContaId = (await getConfigValue("venda_padrao_conta_bancaria_id")) || "";
  const taxaAdmPadraoPlanoId = (await getConfigValue("taxa_adm_padrao_plano_contas_id")) || "";
  const taxaAdmPadraoCentroId = (await getConfigValue("taxa_adm_padrao_centro_custo_id")) || "";
  const taxaAdmPadraoContaId = (await getConfigValue("taxa_adm_padrao_conta_bancaria_id")) || "";

  let alreadyImportedStats = {
    totalImported: 0,
    mexicanoRec: 0,
    mexicanoPag: 0,
    valeRec: 0,
    valePag: 0,
    marinaRec: 0,
    marinaPag: 0,
  };

  if (pool) {
    try {
      const [ceRows] = await pool.query("SELECT clienteId, empresa FROM ClienteEmpresas");
      for (const r of ceRows as any[]) {
        if (!clientEmpresasMap.has(r.clienteId)) clientEmpresasMap.set(r.clienteId, new Set());
        clientEmpresasMap.get(r.clienteId)!.add(String(r.empresa || "").toUpperCase());
      }
    } catch {}
    try {
      const [beRows] = await pool.query("SELECT embarcacaoId, empresa FROM EmbarcacaoEmpresas");
      for (const r of beRows as any[]) {
        if (!boatEmpresasMap.has(r.embarcacaoId)) boatEmpresasMap.set(r.embarcacaoId, new Set());
        boatEmpresasMap.get(r.embarcacaoId)!.add(String(r.empresa || "").toUpperCase());
      }
    } catch {}

    const [clientRows] = await pool.query("SELECT id, nome, cpf, embarcacaoId, embarcacoes FROM Clientes");
    for (const c of clientRows as any[]) {
      if (typeof c.embarcacoes === "string") {
        try { c.embarcacoes = JSON.parse(c.embarcacoes); } catch { c.embarcacoes = []; }
      }
      clientById.set(c.id, c);
      const cleanDoc = onlyDigits(c.cpf);
      if (cleanDoc.length >= 11) clientByCpf.set(cleanDoc, c);
      const normName = normalizeName(c.nome);
      if (normName) clientByName.set(normName, c);
    }

    const [boatRows] = await pool.query("SELECT id, nome, numero, modelo, vaga, donos FROM Embarcacoes");
    for (const b of boatRows as any[]) {
      if (typeof b.donos === "string") {
        try { b.donos = JSON.parse(b.donos); } catch { b.donos = []; }
      }
      boatById.set(b.id, b);
      const bEmps = boatEmpresasMap.get(b.id);
      if (bEmps?.has("MARINA")) {
        marinaBoatsList.push(b);
      }
      if (b.numero) {
        const numClean = String(b.numero).replace(/\D/g, "");
        if (numClean) {
          boatByCode.set(`M${numClean}`, b);
          boatByCode.set(`M${numClean.padStart(2, "0")}`, b);
        }
      }
      const mMatch = String(b.nome || "").toUpperCase().match(/\b(M\d{1,3})\b/);
      if (mMatch) {
        const rawCode = mMatch[1];
        const numClean = rawCode.slice(1);
        boatByCode.set(rawCode, b);
        boatByCode.set(`M${numClean.padStart(2, "0")}`, b);
      }
      const normBoat = normalizeName(b.nome);
      if (normBoat) boatByName.set(normBoat, b);
    }

    const [fornRows] = await pool.query("SELECT id, nomeFantasia, razaoSocial, cnpjCpf FROM Fornecedores");
    for (const f of fornRows as any[]) {
      fornsAll.set(f.id, f);
      const cleanDoc = onlyDigits(f.cnpjCpf);
      if (cleanDoc.length >= 11) fornByDoc.set(cleanDoc, f);
      const normFant = normalizeName(f.nomeFantasia);
      if (normFant) fornByName.set(normFant, f);
      const normRazao = normalizeName(f.razaoSocial);
      if (normRazao) fornByName.set(normRazao, f);
    }

    const [planoRows] = await pool.query(
      "SELECT id, codigoContabil, descricao, tipo, empresa, nivel FROM PlanosDeContas WHERE status = 'ativo' OR status IS NULL"
    );
    for (const p of planoRows as any[]) {
      planosAll.set(p.id, p);
      if (p.codigoContabil) {
        planoByCodigo.set(`${p.tipo}_${String(p.codigoContabil).trim()}`, p);
        planoByCodigo.set(String(p.codigoContabil).trim(), p);
      }
      const normDesc = normalizeName(p.descricao);
      if (normDesc) {
        planoByDesc.set(`${p.tipo}_${normDesc}`, p);
        planoByDesc.set(normDesc, p);
      }
    }

    const [contaRows] = await pool.query(
      "SELECT id, nome, empresa, banco FROM ContasBancarias WHERE status = 'ativo' OR status IS NULL"
    );
    for (const cb of contaRows as any[]) {
      contasAll.set(cb.id, cb);
      const normNome = normalizeName(cb.nome);
      if (normNome) contaByName.set(`${cb.empresa}_${normNome}`, cb);
      const normBanco = normalizeName(cb.banco);
      if (normBanco) contaByName.set(`${cb.empresa}_${normBanco}`, cb);
    }

    const [centroRows] = await pool.query(
      "SELECT id, nome, empresa FROM CentrosDeCusto WHERE status = 'ativo' OR status IS NULL"
    );
    for (const cc of centroRows as any[]) {
      centrosAll.set(cc.id, cc);
      if (cc.empresa && cc.empresa !== "Todos" && !centroByEmpresa.has(cc.empresa)) {
        centroByEmpresa.set(cc.empresa, cc);
      }
    }

    try {
      const [mapDbRows] = await pool.query("SELECT entidade, origemEmpresa, gempCodigo, localId FROM GempCadastrosMap");
      for (const m of mapDbRows as any[]) {
        const key = `${m.origemEmpresa}_${m.gempCodigo}`;
        if (m.entidade === "PLANO") gempPlanoMap.set(key, m.localId);
        else if (m.entidade === "BANCO") gempBancoMap.set(key, m.localId);
        else if (m.entidade === "CENTRO_CUSTO") gempCcMap.set(key, m.localId);
        else if (m.entidade === "FORNECEDOR") gempFornMap.set(key, m.localId);
        else if (m.entidade === "CLIENTE") gempClienteMap.set(key, m.localId);
      }
    } catch {}

    const [txRows] = await pool.query(
      `SELECT id, tipo, empresa, origem_empresa, categoria, descricao, status, valor, valorOriginal, valorPago, valorSaldo, valorJuros, valorDesconto,
              dataVencimento, dataPagamento, tipoDocumento, metodoPagamento, asaasPaymentId,
              gempConciliacaoStatus, origemPagamento,
              clienteId, embarcacaoId, fornecedorId, planoContasId, contaBancariaId, centroCustoId,
              metadata,
              JSON_EXTRACT(metadata, '$.manualOverride') AS manualOverride,
              JSON_EXTRACT(metadata, '$.paidViaAsaas') AS paidViaAsaas
       FROM TransacoesFinanceiras
       WHERE id LIKE 'gemp_%'
          OR JSON_EXTRACT(metadata, '$.gempId') IS NOT NULL`
    );
    for (const tx of txRows as any[]) {
      if (typeof tx.metadata === "string") {
        try { tx.metadata = JSON.parse(tx.metadata); } catch { tx.metadata = {}; }
      }
      existingTxMap.set(tx.id, tx);
      const metaGempId = tx.metadata?.gempId ? Number(tx.metadata.gempId) : 0;
      const metaEmpKey = tx.metadata?.gempEmpresaKey || tx.metadata?.origem_empresa || tx.origem_empresa || "";
      if (metaGempId > 0 && metaEmpKey) {
        existingByGempRef.set(`${metaEmpKey}_${tx.tipo}_${metaGempId}`, tx);
      }
      if (String(tx.id).startsWith("gemp_")) {
        alreadyImportedStats.totalImported++;
        if (tx.id.startsWith("gemp_rec_mex_")) alreadyImportedStats.mexicanoRec++;
        else if (tx.id.startsWith("gemp_pag_mex_")) alreadyImportedStats.mexicanoPag++;
        else if (tx.id.startsWith("gemp_rec_vale_")) alreadyImportedStats.valeRec++;
        else if (tx.id.startsWith("gemp_pag_vale_")) alreadyImportedStats.valePag++;
        else if (tx.id.startsWith("gemp_rec_marina_")) alreadyImportedStats.marinaRec++;
        else if (tx.id.startsWith("gemp_pag_marina_")) alreadyImportedStats.marinaPag++;
      }
    }
  }

  function resolveAccountingLinks(
    tipo: "receita" | "despesa",
    categoria: string,
    empresaSistema: string,
    empKey: GempEmpresaKey,
    codPlanoGemp: number | null,
    codBancoGemp: number | null,
    codCcGemp: number | null,
    nomeBancoGemp: string,
    isProtectedLocal: boolean,
    existingLocal?: any
  ) {
    // 1. Plano de Contas (prioridade: proteção local -> GempCadastrosMap -> código -> categoria canônica -> existente)
    let planoObj: any = null;
    if (isProtectedLocal && existingLocal?.planoContasId) {
      planoObj = planosAll.get(existingLocal.planoContasId) || null;
    }
    if (!planoObj && codPlanoGemp && codPlanoGemp > 0) {
      const mappedPlanoId = gempPlanoMap.get(`${empKey}_${codPlanoGemp}`);
      if (mappedPlanoId) planoObj = planosAll.get(mappedPlanoId) || null;
      if (!planoObj) {
        planoObj = planoByCodigo.get(`${tipo}_${codPlanoGemp}`) || planoByCodigo.get(String(codPlanoGemp)) || null;
      }
    }
    if (!planoObj) {
      const normCat = normalizeName(categoria);
      planoObj = planoByDesc.get(`${tipo}_${normCat}`) || null;
      if (!planoObj && normCat.includes("ABASTECIMENTO")) {
        planoObj = planosAll.get("gemp_pc_3_00_010") || planoByDesc.get("receita_ABASTECIMENTO") || null;
      } else if (!planoObj && (normCat.includes("SERVICO") || normCat.includes("MANUTENCAO"))) {
        planoObj = planosAll.get("gemp_pc_3_00_012") || planoByDesc.get("receita_SERVICO") || null;
      } else if (!planoObj && normCat.includes("TAXA DE ADMINISTRACAO")) {
        planoObj =
          planosAll.get("gemp_pc_1_00_005") ||
          planoByDesc.get("receita_TAXA DE ADMINISTRACAO") ||
          (taxaAdmPadraoPlanoId ? planosAll.get(taxaAdmPadraoPlanoId) : null) ||
          null;
      } else if (!planoObj && normCat.includes("VENDA DE COTA")) {
        planoObj = planosAll.get("gemp_pc_1_00_011") || (vendaPadraoPlanoId ? planosAll.get(vendaPadraoPlanoId) : null) || null;
      } else if (!planoObj && normCat.includes("AGENCIAMENTO")) {
        planoObj = planosAll.get("gemp_pc_1_00_003") || null;
      } else if (!planoObj && normCat.includes("DESCIDA AVULSA")) {
        planoObj = planosAll.get("gemp_pc_3_00_015") || null;
      } else if (!planoObj && normCat.includes("MULTA")) {
        planoObj = planosAll.get("gemp_pc_3_00_013") || null;
      }
    }
    if (!planoObj && existingLocal?.planoContasId) {
      planoObj = planosAll.get(existingLocal.planoContasId) || null;
    }

    // 2. Conta Bancária (prioridade: proteção local -> GempCadastrosMap -> nomeBanco -> existente -> padrão)
    let contaObj: any = null;
    if (isProtectedLocal && existingLocal?.contaBancariaId) {
      contaObj = contasAll.get(existingLocal.contaBancariaId) || null;
    }
    if (!contaObj && codBancoGemp && codBancoGemp > 0) {
      const mappedBancoId = gempBancoMap.get(`${empKey}_${codBancoGemp}`);
      if (mappedBancoId) contaObj = contasAll.get(mappedBancoId) || null;
    }
    if (!contaObj && nomeBancoGemp) {
      const normBanco = normalizeName(nomeBancoGemp);
      contaObj = contaByName.get(`${empresaSistema}_${normBanco}`) || null;
    }
    if (!contaObj && existingLocal?.contaBancariaId) {
      contaObj = contasAll.get(existingLocal.contaBancariaId) || null;
    }
    if (!contaObj && tipo === "receita") {
      if (categoria === "Taxa de Administração") {
        contaObj =
          (taxaAdmPadraoContaId ? contasAll.get(taxaAdmPadraoContaId) : null) ||
          contaByName.get(`${empresaSistema}_TAXA ADM`) ||
          null;
      } else if (categoria === "Serviço" || categoria === "Abastecimento") {
        contaObj = contaByName.get(`${empresaSistema}_SERVICOS`) || null;
      } else if (categoria === "Venda de Cota" && vendaPadraoContaId) {
        contaObj = contasAll.get(vendaPadraoContaId) || null;
      }
    }

    // 3. Centro de Custo (prioridade: proteção local -> GempCadastrosMap -> existente -> padrão)
    let centroObj: any = null;
    if (isProtectedLocal && existingLocal?.centroCustoId) {
      centroObj = centrosAll.get(existingLocal.centroCustoId) || null;
    }
    if (!centroObj && codCcGemp && codCcGemp > 0) {
      const mappedCcId = gempCcMap.get(`${empKey}_${codCcGemp}`);
      if (mappedCcId) centroObj = centrosAll.get(mappedCcId) || null;
    }
    if (!centroObj && existingLocal?.centroCustoId) {
      centroObj = centrosAll.get(existingLocal.centroCustoId) || null;
    }
    if (!centroObj) {
      if (empKey === "VALE_ADMINISTRADORA" && taxaAdmPadraoCentroId && centrosAll.has(taxaAdmPadraoCentroId)) {
        centroObj = centrosAll.get(taxaAdmPadraoCentroId);
      } else if (empKey === "MEXICANO" && vendaPadraoCentroId && centrosAll.has(vendaPadraoCentroId)) {
        centroObj = centrosAll.get(vendaPadraoCentroId);
      } else {
        centroObj = centroByEmpresa.get(empresaSistema) || null;
      }
    }

    return {
      planoContasId: planoObj ? planoObj.id : null,
      planoContasCodigoLocal: planoObj ? planoObj.codigoContabil : null,
      planoContasNomeLocal: planoObj ? planoObj.descricao : null,
      contaBancariaId: contaObj ? contaObj.id : null,
      contaBancariaNomeLocal: contaObj ? contaObj.nome : null,
      centroCustoId: centroObj ? centroObj.id : null,
      centroCustoNomeLocal: centroObj ? centroObj.nome : null,
    };
  }

  const todayStr = new Date().toISOString().split("T")[0];
  const items: GempPreviewItem[] = [];
  const errors: { empresa: string; tipo: string; message: string }[] = [];

  for (const empKey of empresasToQuery) {
    const cfg = configs[empKey];
    if (!cfg) continue;
    const prefixEmp = getGempEmpresaPrefix(empKey);

    // A) CONTAS A RECEBER
    if (tiposToQuery.includes("receita")) {
      let whereClause = "WHERE R.SIT IN ('A', 'Q', 'N')";
      const queryParams: any[] = [];

      if (escopo === "apenas_abertos") {
        whereClause = "WHERE R.SIT = 'A'";
      } else if (escopo === "abertos_e_quitados_corte") {
        whereClause = "WHERE (R.SIT = 'A' OR (R.SIT IN ('Q', 'N') AND (R.DATAEMIS >= ? OR R.DATAVENC >= ? OR R.DTPAG >= ?)))";
        queryParams.push(dataCorte, dataCorte, dataCorte);
      }

      const sqlReceber = `
        SELECT
          R.CODREC AS ID_RECEBER,
          TRIM(COALESCE(R.TIPO, '')) AS TIPO_DOC,
          COALESCE(R.DOC, 0) AS DOCUMENTO,
          COALESCE(R.DOC1, 0) AS DOC1,
          COALESCE(R.PRC, 1) AS PARCELA,
          R.DATAEMIS AS DATA_EMISSAO,
          R.DATAVENC AS DATA_VENCIMENTO,
          CAST(COALESCE(R.VALOR, 0) AS DOUBLE PRECISION) AS VALOR_ORIGINAL,
          CAST(COALESCE(R.VALORDESC, 0) AS DOUBLE PRECISION) AS VALOR_DESC,
          CAST(COALESCE(R.JUROS, 0) AS DOUBLE PRECISION) AS VALOR_JUROS,
          CAST(COALESCE(R.DIFERENCA, 0) AS DOUBLE PRECISION) AS VALOR_SALDO,
          CAST(COALESCE(R.VALORPAG, 0) AS DOUBLE PRECISION) AS VALOR_PAGO,
          R.DTPAG AS DATA_PAGAMENTO,
          TRIM(CASE
            WHEN R.SIT = 'Q' THEN 'QUITADO'
            WHEN R.SIT = 'A' THEN 'ABERTO'
            WHEN R.SIT = 'N' THEN 'NEGOCIADO'
            ELSE COALESCE(R.SIT, '')
          END) AS SITUACAO,
          COALESCE(R.NEGOCIADO, 0) AS NEGOCIADO_ID,
          COALESCE(C.CODIGO, 0) AS CLIENTE_ID,
          TRIM(COALESCE(C.NOME, '')) AS CLIENTE_NOME,
          TRIM(COALESCE(C.CPFCNPJ, '')) AS CLIENTE_CPF_CNPJ,
          TRIM(COALESCE(C.CELULAR, C.FONE1, '')) AS CLIENTE_TELEFONE,
          TRIM(COALESCE(R.DESCRICAO, '')) AS DESCRICAO_COBRANCA,
          TRIM(COALESCE(R.BL_OBS, '')) AS REFERENCIA_PARCELA,
          COALESCE(R.CODPLANO, 0) AS COD_PLANO,
          (SELECT FIRST 1 TRIM(COALESCE(PG.PLANO_DESCRICAO, '')) FROM PLANODECONTA PG WHERE PG.PLANO_REDUZIDO = R.CODPLANO) AS PLANO_DESC_GEMP,
          COALESCE(R.CODBANCO, 0) AS COD_BANCO,
          COALESCE(R.ID_CC, 0) AS COD_CC,
          TRIM(COALESCE(R.NOMEBANCO, '')) AS NOME_BANCO,
          TRIM(COALESCE(R.OPERADOR, '')) AS OPERADOR_GEMP,
          TRIM(COALESCE(R.TIPOPAG, '')) AS TIPO_PAG,
          CAST(LEFT(COALESCE((
            SELECT FIRST 1 LIST(TRIM(S.DESCRICAO), ' + ')
            FROM MOVVENDA V
            JOIN MOVSAIDA S ON S.CODPED = V.COD_PEDIDO
            WHERE (V.NDOC = R.DOC OR V.COD_PEDIDO = R.DOC) AND V.CODCLI = R.CODCLIENTE
          ), ''), 1000) AS VARCHAR(1000)) AS SERVICOS_ITENS,
          CAST(LEFT(COALESCE((
            SELECT FIRST 1 LIST(TRIM(E.NOME_EMBARCACAO) || CASE WHEN E.MODELO_EMBARCACAO IS NOT NULL THEN ' (' || TRIM(E.MODELO_EMBARCACAO) || ')' ELSE '' END, ', ')
            FROM EMBARCACAO E
            WHERE E.CODCLIENTE_EMBARCACAO = R.CODCLIENTE
          ), ''), 500) AS VARCHAR(500)) AS EMBARCACAO_VAGA
        FROM RECEBER R
        LEFT JOIN CLIENTE C ON C.CODIGO = R.CODCLIENTE
        ${whereClause}
        ORDER BY R.CODREC DESC
      `;

      try {
        const [rows, rpgRows, parcRows] = await Promise.all([
          queryFirebirdReadOnly(cfg, sqlReceber, queryParams),
          queryFirebirdReadOnly(
            cfg,
            `SELECT RPG_CODMOV, TRIM(COALESCE(RPG_TIPO, '')) AS RPG_TIPO,
                    CAST(COALESCE(RPG_VLRACRESC, 0) AS DOUBLE PRECISION) AS RPG_VLRACRESC,
                    CAST(COALESCE(RPG_VLRDESC, 0) AS DOUBLE PRECISION) AS RPG_VLRDESC,
                    CAST(COALESCE(RPG_VALORPGTO, 0) AS DOUBLE PRECISION) AS RPG_VALORPGTO,
                    COALESCE(RPG_PLANOCONTA, 0) AS RPG_PLANOCONTA,
                    COALESCE(RPG_CODBANCO, 0) AS RPG_CODBANCO,
                    COALESCE(RPG_ID_CC, 0) AS RPG_ID_CC
             FROM RECEBERPAGO
             ORDER BY RPG_DATAPGTO ASC, RPG_CODIGO ASC`
          ),
          queryFirebirdReadOnly(
            cfg,
            `SELECT RECEBERID, COUNT(*) AS CNT, CAST(SUM(COALESCE(VALOR, 0)) AS DOUBLE PRECISION) AS SUM_VALOR
             FROM RECEBERPARCIAL
             GROUP BY RECEBERID`
          ),
        ]);

        const rpgByCodMov = new Map<number, any>();
        for (const rpg of rpgRows) {
          const k = Number(rpg.RPG_CODMOV);
          if (!k) continue;
          const prev = rpgByCodMov.get(k) || {
            count: 0,
            acresc: 0,
            desc: 0,
            pgto: 0,
            plano: 0,
            banco: 0,
            cc: 0,
            tipo: "",
          };
          prev.count += 1;
          prev.acresc += Number(rpg.RPG_VLRACRESC || 0);
          prev.desc += Number(rpg.RPG_VLRDESC || 0);
          prev.pgto += Number(rpg.RPG_VALORPGTO || 0);
          if (Number(rpg.RPG_PLANOCONTA || 0) > 0) prev.plano = Number(rpg.RPG_PLANOCONTA);
          if (Number(rpg.RPG_CODBANCO || 0) > 0) prev.banco = Number(rpg.RPG_CODBANCO);
          if (Number(rpg.RPG_ID_CC || 0) > 0) prev.cc = Number(rpg.RPG_ID_CC);
          if (rpg.RPG_TIPO) prev.tipo = String(rpg.RPG_TIPO).trim();
          rpgByCodMov.set(k, prev);
        }

        const parcByRecId = new Map<number, { count: number; sumValor: number }>();
        for (const pr of parcRows) {
          parcByRecId.set(Number(pr.RECEBERID), {
            count: Number(pr.CNT || 0),
            sumValor: Number(pr.SUM_VALOR || 0),
          });
        }

        const maxParcelaByCliDoc1 = new Map<string, number>();
        for (const r of rows) {
          const d1 = Number(r.DOC1 || 0);
          const cId = Number(r.CLIENTE_ID || 0);
          const prc = Number(r.PARCELA || 1);
          if (d1 > 0 && prc >= 1) {
            const k = `${cId}_${d1}`;
            const cur = maxParcelaByCliDoc1.get(k) || 1;
            if (prc > cur) maxParcelaByCliDoc1.set(k, prc);
          }
        }

        for (const r of rows) {
          const idReceber = Number(r.ID_RECEBER);
          const txId = `gemp_rec_${prefixEmp}_${idReceber}`;
          const dataEmissao = formatDateISO(r.DATA_EMISSAO);
          const dataVencimento = formatDateISO(r.DATA_VENCIMENTO) || dataEmissao || todayStr;
          const dataPagamento = formatDateISO(r.DATA_PAGAMENTO);
          const situacao = String(r.SITUACAO || "").trim().toUpperCase();

          let statusGemp: "lancado" | "vencido" | "pago" | "cancelado" | "negociado" = "lancado";
          if (situacao === "QUITADO" || situacao === "Q") {
            statusGemp = "pago";
          } else if (situacao === "ABERTO" || situacao === "A") {
            statusGemp = dataVencimento < todayStr ? "vencido" : "lancado";
          } else if (situacao === "NEGOCIADO" || situacao === "N") {
            statusGemp = "negociado";
          } else {
            statusGemp = "cancelado";
          }

          const rpgAgg = rpgByCodMov.get(idReceber);
          const parcAgg = parcByRecId.get(idReceber);

          const valorOriginal = Number(r.VALOR_ORIGINAL || 0);
          const valorJuros = Number(Math.max(Number(r.VALOR_JUROS || 0), rpgAgg?.acresc || 0).toFixed(2));
          const valorDesconto = Number(Math.max(Number(r.VALOR_DESC || 0), rpgAgg?.desc || 0).toFixed(2));
          const valorPagoGemp = Number((Number(r.VALOR_PAGO || 0) || rpgAgg?.pgto || 0).toFixed(2));
          const rawDiff = Number(r.VALOR_SALDO || 0);
          const valorSaldoGemp =
            statusGemp === "pago" || statusGemp === "negociado" || statusGemp === "cancelado"
              ? 0
              : Number((rawDiff > 0.005 ? rawDiff : Math.max(0, valorOriginal - valorPagoGemp)).toFixed(2));

          const valorFinalGemp =
            statusGemp === "pago" && valorPagoGemp > 0
              ? valorPagoGemp
              : statusGemp !== "pago" && valorPagoGemp > 0 && valorSaldoGemp > 0.01
              ? valorSaldoGemp
              : valorOriginal;

          const cliGempIdForLookup = Number(r.CLIENTE_ID || 0);
          const mappedClientId = cliGempIdForLookup > 0 ? gempClienteMap.get(`${empKey}_${cliGempIdForLookup}`) : undefined;
          const cleanCpfCnpj = onlyDigits(r.CLIENTE_CPF_CNPJ);
          const normCliName = normalizeName(r.CLIENTE_NOME);
          const matchedClient =
            (mappedClientId ? clientById.get(mappedClientId) : null) ||
            (cleanCpfCnpj.length >= 11 ? clientByCpf.get(cleanCpfCnpj) : null) ||
            (normCliName ? clientByName.get(normCliName) : null) ||
            null;

          // REGRA DE EXCEÇÃO / ACORDO INTERNO: Aurélio
          const isAurelioReceber =
            cleanCpfCnpj === "06530608400" ||
            normCliName === "AURELIO" ||
            normCliName === "AURELIO ASSIS SILVA" ||
            normCliName.includes("AURELIO") ||
            matchedClient?.id === "cli_1784736364967";

          if (isAurelioReceber) {
            continue;
          }

          const embVagaStr = String(r.EMBARCACAO_VAGA || "").trim();
          const servicosStr = String(r.SERVICOS_ITENS || "").trim();
          const descCobStr = String(r.DESCRICAO_COBRANCA || "").trim();
          const refParcStr = String(r.REFERENCIA_PARCELA || "").trim();

          let matchedBoat: any = null;
          const searchBoatText = `${embVagaStr} ${servicosStr} ${descCobStr}`.toUpperCase();
          const codeMatch = searchBoatText.match(/\b(M\d{1,3})\b/);
          if (codeMatch) {
            const rawCode = codeMatch[1];
            const numPart = rawCode.slice(1);
            matchedBoat =
              boatByCode.get(rawCode) ||
              boatByCode.get(`M${numPart.padStart(2, "0")}`) ||
              null;
          }
          if (!matchedBoat && empKey === "MARINA" && embVagaStr) {
            const normEmbVaga = normalizeName(embVagaStr);
            const matchingMarina = marinaBoatsList.filter((b) => {
              const nb = normalizeName(b.nome);
              return nb && nb.length >= 3 && normEmbVaga.includes(nb);
            });
            if (matchingMarina.length === 1) {
              matchedBoat = matchingMarina[0];
            }
          }
          if (!matchedBoat && matchedClient) {
            const targetEmpresaTag = empKey === "MARINA" ? "MARINA" : "VALE";
            const candidateIds = new Set<string>();
            if (matchedClient.embarcacaoId) candidateIds.add(matchedClient.embarcacaoId);
            if (Array.isArray(matchedClient.embarcacoes)) {
              for (const eb of matchedClient.embarcacoes) {
                if (eb?.embarcacaoId) candidateIds.add(eb.embarcacaoId);
              }
            }
            for (const b of boatById.values()) {
              if (Array.isArray(b.donos) && b.donos.includes(matchedClient.id)) {
                candidateIds.add(b.id);
              }
            }
            const scopedBoats = Array.from(candidateIds)
              .map((bid) => boatById.get(bid))
              .filter((b): b is any => {
                if (!b) return false;
                const bEmps = boatEmpresasMap.get(b.id);
                const effEmps = bEmps && bEmps.size > 0 ? bEmps : new Set(["VALE"]);
                return effEmps.has(targetEmpresaTag);
              });

            if (scopedBoats.length === 1) {
              matchedBoat = scopedBoats[0];
            } else if (scopedBoats.length > 1 && searchBoatText.trim()) {
              const normSearch = normalizeName(searchBoatText);
              const byText = scopedBoats.filter((b) => {
                const nb = normalizeName(b.nome);
                const nm = normalizeName(b.modelo);
                return (nb && nb.length >= 3 && normSearch.includes(nb)) || (nm && nm.length >= 4 && normSearch.includes(nm));
              });
              if (byText.length === 1) matchedBoat = byText[0];
            }
          }

          const parsedParc = parseParcelaInfo(refParcStr, descCobStr, r.PARCELA);
          const docNum = Number(r.DOCUMENTO || 0);
          const doc1Num = Number(r.DOC1 || 0);
          const cliGempId = Number(r.CLIENTE_ID || 0);
          const numeroParcela = parsedParc.numeroParcela;
          let totalParcelas = parsedParc.totalParcelas;
          if (!parsedParc.hasExplicitTotal && doc1Num > 0) {
            const maxDoc1Prc = maxParcelaByCliDoc1.get(`${cliGempId}_${doc1Num}`) || 1;
            totalParcelas = Math.max(numeroParcela, maxDoc1Prc, 1);
          }

          const grupoParcelamentoId =
            totalParcelas > 1
              ? docNum > 0
                ? `gemp_doc_${prefixEmp}_${cliGempId}_${docNum}`
                : doc1Num > 0
                ? `gemp_doc1_${prefixEmp}_${cliGempId}_${doc1Num}`
                : `gemp_parc_${prefixEmp}_${cliGempId}_${normalizeName(descCobStr).replace(/\s*\d+\/\d+.*$/, "").slice(0, 20)}`
              : null;

          const codPlano = Number(r.COD_PLANO || 0) || rpgAgg?.plano || null;
          const planoDescGemp = String(r.PLANO_DESC_GEMP || "").trim() || null;

          const {
            categoriaCanon,
            descricao: descricaoFinal,
            regraClassificacao,
          } = classifyAndFormatGempReceita({
            idReceber,
            empresaKey: empKey,
            descOriginal: descCobStr,
            servicosItens: servicosStr,
            refParcela: refParcStr,
            codPlano,
            planoNomeGemp: planoDescGemp,
            documento: docNum,
            doc1: doc1Num,
            numeroParcela,
            totalParcelas,
            dataVencimento,
            embarcacaoNome: matchedBoat?.nome || null,
          });

          // Regra Marina Velho Chico: não importar abastecimentos/combustível do GEMP da Marina
          // (existem registros incorretos na base; o foco da importação da Marina é controle de taxas de administração)
          if (empKey === "MARINA" && categoriaCanon === "Abastecimento") {
            continue;
          }

          const codBanco = rpgAgg?.banco || Number(r.COD_BANCO || 0) || null;
          const codCc = Number(r.COD_CC || 0) || rpgAgg?.cc || null;
          const nomeBanco = String(r.NOME_BANCO || "").trim();
          const operadorClean = cleanGempOperador(r.OPERADOR_GEMP);
          const rawTipoDoc = String(rpgAgg?.tipo || r.TIPO_DOC || r.TIPO_PAG || "").trim().toUpperCase() || null;
          const metodoPagamento = (rawTipoDoc && GEMP_TIPO_DOC_MAP[rawTipoDoc]) || rawTipoDoc || nomeBanco || null;

          const existing =
            existingTxMap.get(txId) ||
            existingByGempRef.get(`${empKey}_receita_${idReceber}`);
          const resolvedTxId = existing ? existing.id : txId;
          const isPaidViaAsaas = Boolean(
            existing &&
              (existing.origemPagamento === "ASAAS" ||
                isTruthyMeta(existing.paidViaAsaas))
          );
          const isManualOverride = Boolean(existing && isTruthyMeta(existing.manualOverride));
          const isProtectedLocal = isPaidViaAsaas || isManualOverride;

          const accLinks = resolveAccountingLinks(
            "receita",
            categoriaCanon,
            cfg.empresaSistema,
            empKey,
            codPlano,
            codBanco,
            codCc,
            nomeBanco,
            isProtectedLocal,
            existing
          );

          const baseExistingMeta = existing?.metadata && typeof existing.metadata === "object" ? existing.metadata : {};
          const metadata: Record<string, any> = {
            ...(isProtectedLocal ? baseExistingMeta : {}),
            origemSistema: "GEMP_FIREBIRD",
            origem_empresa: empKey,
            gempTipo: "RECEBER",
            gempId: idReceber,
            gempDocumento: docNum,
            gempDoc1: doc1Num || null,
            gempParcela: Number(r.PARCELA ?? 1),
            gempReferenciaParcela: refParcStr,
            gempSituacao: situacao,
            gempNegociadoId: Number(r.NEGOCIADO_ID || 0) || null,
            gempTipoDoc: rawTipoDoc,
            gempValorOriginal: valorOriginal,
            gempValorPago: valorPagoGemp,
            gempValorSaldo: valorSaldoGemp,
            gempValorJuros: valorJuros,
            gempValorDesconto: valorDesconto,
            gempBaixasCount: rpgAgg?.count || 0,
            gempParciaisCount: parcAgg?.count || 0,
            gempParciaisValor: parcAgg?.sumValor || 0,
            gempDataEmissao: dataEmissao,
            gempClienteId: cliGempId,
            gempClienteNome: r.CLIENTE_NOME || "",
            gempClienteCpfCnpj: r.CLIENTE_CPF_CNPJ || "",
            gempClienteTelefone: r.CLIENTE_TELEFONE || "",
            gempServicosItens: servicosStr,
            gempEmbarcacaoVaga: embVagaStr,
            gempDescricaoOriginal: descCobStr,
            gempCodPlano: codPlano,
            gempCodBanco: codBanco,
            gempCodCc: codCc,
            gempNomeBanco: nomeBanco,
            gempOperadorOriginal: r.OPERADOR_GEMP || "",
            gempRegraClassificacao: regraClassificacao,
            ...(baseExistingMeta.gempPushedFromSystem ? {
              gempPushedFromSystem: true,
              gempPushedAt: baseExistingMeta.gempPushedAt || null,
              gempEmpresaKey: baseExistingMeta.gempEmpresaKey || empKey,
            } : {}),
          };

          const hasLegacyBadDesc = Boolean(existing && isLegacyConfusingGempDescription(existing.descricao));
          const needsDescriptionRepair = Boolean(
            isProtectedLocal &&
              hasLegacyBadDesc &&
              String(existing?.descricao || "").trim() !== descricaoFinal.trim()
          );

          let acaoSincronizacao: GempPreviewItem["acaoSincronizacao"] = "novo";
          let gempConciliacaoStatus: GempPreviewItem["gempConciliacaoStatus"] = null;
          let origemPagamento: GempPreviewItem["origemPagamento"] = "GEMP";

          let outStatus = statusGemp;
          let outValor = Number(valorFinalGemp.toFixed(2));
          let outValorPago = valorPagoGemp;
          let outValorSaldo = valorSaldoGemp;
          let outDataPagamento = statusGemp === "pago" ? dataPagamento || dataVencimento : null;

          if (isPaidViaAsaas) {
            origemPagamento = "ASAAS";
            outStatus = existing.status;
            outValor = Number(existing.valor || valorFinalGemp);
            outValorPago = Number(existing.valorPago || existing.valor || 0);
            outValorSaldo = 0;
            outDataPagamento = existing.dataPagamento || outDataPagamento;
            metadata.paidViaAsaas = true;
            metadata.manualOverride = true;

            if (statusGemp !== "pago") {
              gempConciliacaoStatus = "pendente_baixa_gemp";
              acaoSincronizacao = "protegido_asaas";
            } else {
              const diffPaid = Math.abs(valorPagoGemp - outValorPago);
              if (diffPaid <= 0.05) {
                gempConciliacaoStatus = "conciliado_gemp";
                delete metadata.gempDivergencia;
              } else {
                gempConciliacaoStatus = "divergente_gemp";
                metadata.gempDivergencia = {
                  gempValorPago: valorPagoGemp,
                  asaasValorPago: outValorPago,
                  gempDataPagamento: dataPagamento,
                  asaasDataPagamento: existing.dataPagamento,
                };
              }
              acaoSincronizacao = existing.gempConciliacaoStatus !== gempConciliacaoStatus ? "conciliar_gemp" : "protegido_asaas";
            }
          } else if (existing) {
            gempConciliacaoStatus = existing.gempConciliacaoStatus || null;
            origemPagamento = existing.origemPagamento || (statusGemp === "pago" ? "GEMP" : null);

            if (isManualOverride) {
              acaoSincronizacao = "inalterado";
              outStatus = existing.status;
              outValor = Number(existing.valor || valorFinalGemp);
              outDataPagamento = existing.dataPagamento || outDataPagamento;
            } else {
              const sameStatus = existing.status === outStatus;
              const sameVal = Math.abs(Number(existing.valor || 0) - outValor) < 0.01;
              const sameVenc = existing.dataVencimento === dataVencimento;
              const samePagto = (existing.dataPagamento || null) === outDataPagamento;
              const samePlano = (existing.planoContasId || null) === (accLinks.planoContasId || null);
              const sameConta = (existing.contaBancariaId || null) === (accLinks.contaBancariaId || null);
              const sameCc = (existing.centroCustoId || null) === (accLinks.centroCustoId || null);
              const sameCli = (existing.clienteId || null) === ((matchedClient?.id || existing.clienteId) || null);
              const sameEmb = (existing.embarcacaoId || null) === ((matchedBoat?.id || existing.embarcacaoId) || null);
              const sameTipoDoc = (existing.tipoDocumento || null) === (rawTipoDoc || null);
              const sameDesc = String(existing.descricao || "").trim() === descricaoFinal.trim();
              const sameCat = String(existing.categoria || "").trim() === categoriaCanon.trim();
              const hasValorOrig = existing.valorOriginal !== null && existing.valorOriginal !== undefined;

              acaoSincronizacao =
                sameStatus &&
                sameVal &&
                sameVenc &&
                samePagto &&
                samePlano &&
                sameConta &&
                sameCc &&
                sameCli &&
                sameEmb &&
                sameTipoDoc &&
                sameDesc &&
                sameCat &&
                hasValorOrig
                  ? "inalterado"
                  : "atualizar";
            }
          } else {
            origemPagamento = statusGemp === "pago" ? "GEMP" : null;
          }

          items.push({
            id: resolvedTxId,
            gempId: idReceber,
            origemEmpresa: empKey,
            empresa: cfg.empresaSistema,
            tipo: "receita",
            categoria: categoriaCanon,
            valor: outValor,
            valorOriginal: Number(valorOriginal.toFixed(2)),
            valorDesconto,
            valorJuros,
            valorMulta: 0,
            valorPago: outValorPago,
            valorSaldo: outValorSaldo,
            dataEmissao,
            dataVencimento,
            dataPagamento: outDataPagamento,
            status: outStatus,
            situacaoGemp: situacao,
            descricao: isProtectedLocal && existing?.descricao && !hasLegacyBadDesc ? existing.descricao : descricaoFinal,
            documento: docNum,
            numeroParcela,
            totalParcelas,
            grupoParcelamentoId: grupoParcelamentoId ? grupoParcelamentoId.slice(0, 50) : null,
            operador: operadorClean,
            tipoDocumento: rawTipoDoc,
            metodoPagamento: metodoPagamento ? metodoPagamento.slice(0, 50) : null,
            ...accLinks,
            clienteId: matchedClient ? matchedClient.id : existing?.clienteId || null,
            clienteNomeLocal: matchedClient ? matchedClient.nome : null,
            embarcacaoId: matchedBoat ? matchedBoat.id : existing?.embarcacaoId || null,
            embarcacaoNomeLocal: matchedBoat ? matchedBoat.nome : null,
            fornecedorId: null,
            fornecedorNomeLocal: null,
            gempFavorecidoId: cliGempId,
            gempFavorecidoNome: r.CLIENTE_NOME || "Cliente Não Informado",
            gempFavorecidoDoc: r.CLIENTE_CPF_CNPJ || "",
            gempFavorecidoTelefone: r.CLIENTE_TELEFONE || "",
            gempServicosItens: servicosStr,
            gempEmbarcacaoVaga: embVagaStr,
            gempReferenciaParcela: refParcStr,
            gempDescricaoOriginal: descCobStr,
            gempCodPlano: codPlano,
            gempCodBanco: codBanco,
            gempCodCc: codCc,
            gempNomeBanco: nomeBanco,
            acaoSincronizacao,
            gempConciliacaoStatus,
            origemPagamento,
            statusAnteriorLocal: existing ? existing.status : null,
            needsDescriptionRepair,
            gempRegraClassificacao: regraClassificacao,
            metadata,
          });
        }
      } catch (err: any) {
        errors.push({ empresa: cfg.label, tipo: "RECEBER", message: err.message || String(err) });
      }
    }

    // B) CONTAS A PAGAR
    if (tiposToQuery.includes("despesa")) {
      let whereClause = "WHERE P.SIT IN ('A', 'Q', 'N')";
      const queryParams: any[] = [];

      if (escopo === "apenas_abertos") {
        whereClause = "WHERE P.SIT = 'A'";
      } else if (escopo === "abertos_e_quitados_corte") {
        whereClause = "WHERE (P.SIT = 'A' OR (P.SIT IN ('Q', 'N') AND (P.DATAEMIS >= ? OR P.DATAVENC >= ? OR P.DTPAG >= ?)))";
        queryParams.push(dataCorte, dataCorte, dataCorte);
      }

      const sqlPagar = `
        SELECT
          P.CODPAG AS ID_PAGAR,
          TRIM(COALESCE(P.TIPO, '')) AS TIPO_DOC,
          COALESCE(P.DOC, 0) AS DOCUMENTO,
          COALESCE(P.PRC, 1) AS PARCELA,
          P.DATAEMIS AS DATA_EMISSAO,
          P.DATAVENC AS DATA_VENCIMENTO,
          CAST(COALESCE(P.VALOR, 0) AS DOUBLE PRECISION) AS VALOR_ORIGINAL,
          CAST(COALESCE(P.VALORDESC, 0) AS DOUBLE PRECISION) AS VALOR_DESC,
          CAST(COALESCE(P.JUROS, 0) AS DOUBLE PRECISION) AS VALOR_JUROS,
          CAST(COALESCE(P.DIFERENCA, 0) AS DOUBLE PRECISION) AS VALOR_SALDO,
          CAST(COALESCE(P.VALORPAG, 0) AS DOUBLE PRECISION) AS VALOR_PAGO,
          P.DTPAG AS DATA_PAGAMENTO,
          TRIM(CASE
            WHEN P.SIT = 'Q' THEN 'QUITADO'
            WHEN P.SIT = 'A' THEN 'ABERTO'
            WHEN P.SIT = 'N' THEN 'NEGOCIADO'
            ELSE COALESCE(P.SIT, '')
          END) AS SITUACAO,
          COALESCE(F.CODIGO, 0) AS FORNECEDOR_ID,
          TRIM(COALESCE(F.NOME, '')) AS FORNECEDOR_NOME,
          TRIM(COALESCE(F.CNPJ, '')) AS FORNECEDOR_CNPJ,
          TRIM(COALESCE(P.DESCRICAO, '')) AS DESCRICAO_DESPESA,
          COALESCE(P.CODPLANO, 0) AS COD_PLANO,
          (SELECT FIRST 1 TRIM(COALESCE(PG.PLANO_DESCRICAO, '')) FROM PLANODECONTA PG WHERE PG.PLANO_REDUZIDO = P.CODPLANO) AS PLANO_DESC_GEMP,
          COALESCE(P.CODBANCO, P.BANCO, 0) AS COD_BANCO,
          COALESCE(P.ID_CC, 0) AS COD_CC,
          TRIM(COALESCE(P.NOMEBANCO, '')) AS NOME_BANCO,
          TRIM(COALESCE(P.OPERADOR, '')) AS OPERADOR_GEMP,
          TRIM(COALESCE(P.TIPOPAG, '')) AS TIPO_PAG
        FROM PAGAR P
        LEFT JOIN FORNECEDOR F ON F.CODIGO = P.CODFORN
        ${whereClause}
        ORDER BY P.CODPAG DESC
      `;

      try {
        const [rows, ppgRows] = await Promise.all([
          queryFirebirdReadOnly(cfg, sqlPagar, queryParams),
          queryFirebirdReadOnly(
            cfg,
            `SELECT PPG_CODMOV, TRIM(COALESCE(PPG_TIPO, '')) AS PPG_TIPO,
                    CAST(COALESCE(PPG_VLRACRESC, 0) AS DOUBLE PRECISION) AS PPG_VLRACRESC,
                    CAST(COALESCE(PPG_VLRDESC, 0) AS DOUBLE PRECISION) AS PPG_VLRDESC,
                    CAST(COALESCE(PPG_VALORPGTO, 0) AS DOUBLE PRECISION) AS PPG_VALORPGTO,
                    COALESCE(PPG_PLANOCONTA, 0) AS PPG_PLANOCONTA,
                    COALESCE(PPG_CODBANCO, 0) AS PPG_CODBANCO,
                    COALESCE(PPG_ID_CC, 0) AS PPG_ID_CC
             FROM PAGARPAGO
             ORDER BY PPG_DATAPGTO ASC, PPG_CODIGO ASC`
          ),
        ]);

        const ppgByCodMov = new Map<number, any>();
        for (const ppg of ppgRows) {
          const k = Number(ppg.PPG_CODMOV);
          if (!k) continue;
          const prev = ppgByCodMov.get(k) || {
            count: 0,
            acresc: 0,
            desc: 0,
            pgto: 0,
            plano: 0,
            banco: 0,
            cc: 0,
            tipo: "",
          };
          prev.count += 1;
          prev.acresc += Number(ppg.PPG_VLRACRESC || 0);
          prev.desc += Number(ppg.PPG_VLRDESC || 0);
          prev.pgto += Number(ppg.PPG_VALORPGTO || 0);
          if (Number(ppg.PPG_PLANOCONTA || 0) > 0) prev.plano = Number(ppg.PPG_PLANOCONTA);
          if (Number(ppg.PPG_CODBANCO || 0) > 0) prev.banco = Number(ppg.PPG_CODBANCO);
          if (Number(ppg.PPG_ID_CC || 0) > 0) prev.cc = Number(ppg.PPG_ID_CC);
          if (ppg.PPG_TIPO) prev.tipo = String(ppg.PPG_TIPO).trim();
          ppgByCodMov.set(k, prev);
        }

        const maxParcelaByFornDoc = new Map<string, number>();
        for (const p of rows) {
          const dNum = Number(p.DOCUMENTO || 0);
          const fId = Number(p.FORNECEDOR_ID || 0);
          const prc = Number(p.PARCELA || 1);
          if (dNum > 0) {
            const key = `${fId}_${dNum}`;
            const cur = maxParcelaByFornDoc.get(key) || 1;
            if (prc > cur) maxParcelaByFornDoc.set(key, prc);
          }
        }

        for (const p of rows) {
          const idPagar = Number(p.ID_PAGAR);
          const txId = `gemp_pag_${prefixEmp}_${idPagar}`;
          const dataEmissao = formatDateISO(p.DATA_EMISSAO);
          const dataVencimento = formatDateISO(p.DATA_VENCIMENTO) || dataEmissao || todayStr;
          const dataPagamento = formatDateISO(p.DATA_PAGAMENTO);
          const situacao = String(p.SITUACAO || "").trim().toUpperCase();

          let statusGemp: "lancado" | "vencido" | "pago" | "cancelado" | "negociado" = "lancado";
          if (situacao === "QUITADO" || situacao === "Q") {
            statusGemp = "pago";
          } else if (situacao === "ABERTO" || situacao === "A") {
            statusGemp = dataVencimento < todayStr ? "vencido" : "lancado";
          } else if (situacao === "NEGOCIADO" || situacao === "N") {
            statusGemp = "negociado";
          } else {
            statusGemp = "cancelado";
          }

          const ppgAgg = ppgByCodMov.get(idPagar);

          const valorOriginal = Number(p.VALOR_ORIGINAL || 0);
          const valorJuros = Number(Math.max(Number(p.VALOR_JUROS || 0), ppgAgg?.acresc || 0).toFixed(2));
          const valorDesconto = Number(Math.max(Number(p.VALOR_DESC || 0), ppgAgg?.desc || 0).toFixed(2));
          const valorPagoGemp = Number((Number(p.VALOR_PAGO || 0) || ppgAgg?.pgto || 0).toFixed(2));
          const rawDiff = Number(p.VALOR_SALDO || 0);
          const valorSaldoGemp =
            statusGemp === "pago" || statusGemp === "negociado" || statusGemp === "cancelado"
              ? 0
              : Number((rawDiff > 0.005 ? rawDiff : Math.max(0, valorOriginal - valorPagoGemp)).toFixed(2));

          const valorFinalGemp =
            statusGemp === "pago" && valorPagoGemp > 0
              ? valorPagoGemp
              : statusGemp !== "pago" && valorPagoGemp > 0 && valorSaldoGemp > 0.01
              ? valorSaldoGemp
              : valorOriginal;

          const fornGempId = Number(p.FORNECEDOR_ID || 0);
          const cleanFornDoc = onlyDigits(p.FORNECEDOR_CNPJ);
          const normFornName = normalizeName(p.FORNECEDOR_NOME);
          const mappedFornId = fornGempId > 0 ? gempFornMap.get(`${empKey}_${fornGempId}`) : undefined;
          const matchedForn =
            (mappedFornId ? fornsAll.get(mappedFornId) : null) ||
            (cleanFornDoc.length >= 11 ? fornByDoc.get(cleanFornDoc) : null) ||
            (normFornName ? fornByName.get(normFornName) : null) ||
            null;

          const descDespStr = String(p.DESCRICAO_DESPESA || "").trim();

          // REGRA DE EXCEÇÃO / ACORDO INTERNO: Aurélio
          const isAurelioPagar =
            cleanFornDoc === "06530608400" ||
            normFornName.includes("AURELIO") ||
            descDespStr.toUpperCase().includes("AURELIO");

          if (isAurelioPagar) {
            continue;
          }

          const docNum = Number(p.DOCUMENTO || 0);
          const prcNum = Number(p.PARCELA || 1);
          const totParc = docNum > 0 ? Math.max(prcNum, maxParcelaByFornDoc.get(`${fornGempId}_${docNum}`) || 1) : prcNum;
          const grupoParcelamentoId =
            docNum > 0 && totParc > 1 ? `gemp_pagdoc_${prefixEmp}_${fornGempId}_${docNum}` : null;

          const planoDescGemp = String(p.PLANO_DESC_GEMP || "").trim() || null;
          const { categoriaCanon: categoria, descricao: descricaoFinal } = formatGempDespesa({
            idPagar,
            descOriginal: descDespStr,
            fornecedorNome: p.FORNECEDOR_NOME || "",
            planoNomeGemp: planoDescGemp,
            numeroParcela: prcNum,
            totalParcelas: totParc,
            dataVencimento,
          });
          const codPlano = Number(p.COD_PLANO || 0) || ppgAgg?.plano || null;
          const codBanco = ppgAgg?.banco || Number(p.COD_BANCO || 0) || null;
          const codCc = Number(p.COD_CC || 0) || ppgAgg?.cc || null;
          const nomeBanco = String(p.NOME_BANCO || "").trim();
          const operadorClean = cleanGempOperador(p.OPERADOR_GEMP);
          const rawTipoDoc = String(ppgAgg?.tipo || p.TIPO_DOC || p.TIPO_PAG || "").trim().toUpperCase() || null;
          const metodoPagamento = (rawTipoDoc && GEMP_TIPO_DOC_MAP[rawTipoDoc]) || rawTipoDoc || nomeBanco || null;

          const existing =
            existingTxMap.get(txId) ||
            existingByGempRef.get(`${empKey}_despesa_${idPagar}`);
          const resolvedTxId = existing ? existing.id : txId;
          const isManualOverride = Boolean(existing && isTruthyMeta(existing.manualOverride));

          const accLinks = resolveAccountingLinks(
            "despesa",
            categoria,
            cfg.empresaSistema,
            empKey,
            codPlano,
            codBanco,
            codCc,
            nomeBanco,
            isManualOverride,
            existing
          );

          const metadata: Record<string, any> = {
            ...(isManualOverride && existing?.metadata ? existing.metadata : {}),
            origemSistema: "GEMP_FIREBIRD",
            origem_empresa: empKey,
            gempTipo: "PAGAR",
            gempId: idPagar,
            gempDocumento: docNum,
            gempParcela: prcNum,
            gempTotalParcelas: totParc,
            gempSituacao: situacao,
            gempTipoDoc: rawTipoDoc,
            gempValorOriginal: valorOriginal,
            gempValorPago: valorPagoGemp,
            gempValorSaldo: valorSaldoGemp,
            gempValorJuros: valorJuros,
            gempValorDesconto: valorDesconto,
            gempBaixasCount: ppgAgg?.count || 0,
            gempDataEmissao: dataEmissao,
            gempFornecedorId: fornGempId,
            gempFornecedorNome: p.FORNECEDOR_NOME || "",
            gempFornecedorCnpj: p.FORNECEDOR_CNPJ || "",
            gempDescricaoOriginal: descDespStr,
            gempCodPlano: codPlano,
            gempCodBanco: codBanco,
            gempCodCc: codCc,
            gempNomeBanco: nomeBanco,
            gempOperadorOriginal: p.OPERADOR_GEMP || "",
            ...(existing?.metadata?.gempPushedFromSystem ? {
              gempPushedFromSystem: true,
              gempPushedAt: existing.metadata.gempPushedAt || null,
              gempEmpresaKey: existing.metadata.gempEmpresaKey || empKey,
            } : {}),
          };

          const outDataPagamento = statusGemp === "pago" ? dataPagamento || dataVencimento : null;
          let acaoSincronizacao: GempPreviewItem["acaoSincronizacao"] = "novo";

          if (existing) {
            if (isManualOverride) {
              acaoSincronizacao = "inalterado";
            } else {
              const sameStatus = existing.status === statusGemp;
              const sameVal = Math.abs(Number(existing.valor || 0) - Number(valorFinalGemp.toFixed(2))) < 0.01;
              const sameVenc = existing.dataVencimento === dataVencimento;
              const samePagto = (existing.dataPagamento || null) === outDataPagamento;
              const samePlano = (existing.planoContasId || null) === (accLinks.planoContasId || null);
              const sameConta = (existing.contaBancariaId || null) === (accLinks.contaBancariaId || null);
              const sameCc = (existing.centroCustoId || null) === (accLinks.centroCustoId || null);
              const sameForn = (existing.fornecedorId || null) === (matchedForn?.id || null);
              const sameTipoDoc = (existing.tipoDocumento || null) === (rawTipoDoc || null);
              const sameDesc = String(existing.descricao || "").trim() === descricaoFinal.trim();
              const sameCat = String(existing.categoria || "").trim() === (accLinks.planoContasNomeLocal || categoria).trim();
              const hasValorOrig = existing.valorOriginal !== null && existing.valorOriginal !== undefined;

              acaoSincronizacao =
                sameStatus &&
                sameVal &&
                sameVenc &&
                samePagto &&
                samePlano &&
                sameConta &&
                sameCc &&
                sameForn &&
                sameTipoDoc &&
                sameDesc &&
                sameCat &&
                hasValorOrig
                  ? "inalterado"
                  : "atualizar";
            }
          }

          items.push({
            id: resolvedTxId,
            gempId: idPagar,
            origemEmpresa: empKey,
            empresa: cfg.empresaSistema,
            tipo: "despesa",
            categoria: accLinks.planoContasNomeLocal || categoria,
            valor: isManualOverride && existing ? Number(existing.valor || valorFinalGemp) : Number(valorFinalGemp.toFixed(2)),
            valorOriginal: Number(valorOriginal.toFixed(2)),
            valorDesconto,
            valorJuros,
            valorMulta: 0,
            valorPago: valorPagoGemp,
            valorSaldo: valorSaldoGemp,
            dataEmissao,
            dataVencimento,
            dataPagamento: isManualOverride && existing ? existing.dataPagamento || outDataPagamento : outDataPagamento,
            status: isManualOverride && existing ? existing.status : statusGemp,
            situacaoGemp: situacao,
            descricao: isManualOverride && existing?.descricao ? existing.descricao : descricaoFinal,
            documento: docNum,
            numeroParcela: prcNum,
            totalParcelas: totParc,
            grupoParcelamentoId: grupoParcelamentoId ? grupoParcelamentoId.slice(0, 50) : null,
            operador: operadorClean,
            tipoDocumento: rawTipoDoc,
            metodoPagamento: metodoPagamento ? metodoPagamento.slice(0, 50) : null,
            ...accLinks,
            clienteId: null,
            clienteNomeLocal: null,
            embarcacaoId: null,
            embarcacaoNomeLocal: null,
            fornecedorId: matchedForn ? matchedForn.id : existing?.fornecedorId || null,
            fornecedorNomeLocal: matchedForn ? matchedForn.nomeFantasia || matchedForn.razaoSocial : null,
            gempFavorecidoId: fornGempId,
            gempFavorecidoNome: p.FORNECEDOR_NOME || "Fornecedor Não Informado",
            gempFavorecidoDoc: p.FORNECEDOR_CNPJ || "",
            gempFavorecidoTelefone: "",
            gempServicosItens: "",
            gempEmbarcacaoVaga: "",
            gempReferenciaParcela: totParc > 1 ? `Parcela ${prcNum}/${totParc}` : prcNum > 1 ? `Parcela ${prcNum}` : "",
            gempDescricaoOriginal: descDespStr,
            gempCodPlano: codPlano,
            gempCodBanco: codBanco,
            gempCodCc: codCc,
            gempNomeBanco: nomeBanco,
            acaoSincronizacao,
            gempConciliacaoStatus: existing?.gempConciliacaoStatus || null,
            origemPagamento: existing?.origemPagamento || (statusGemp === "pago" ? "GEMP" : null),
            statusAnteriorLocal: existing ? existing.status : null,
            metadata,
          });
        }
      } catch (err: any) {
        errors.push({ empresa: cfg.label, tipo: "PAGAR", message: err.message || String(err) });
      }
    }
  }

  const summary = {
    total: items.length,
    novos: items.filter((i) => i.acaoSincronizacao === "novo").length,
    atualizacoes: items.filter((i) => i.acaoSincronizacao === "atualizar").length,
    inalterados: items.filter((i) => i.acaoSincronizacao === "inalterado").length,
    protegidosAsaas: items.filter((i) => i.acaoSincronizacao === "protegido_asaas").length,
    conciliarGemp: items.filter((i) => i.acaoSincronizacao === "conciliar_gemp").length,
    receitasCount: items.filter((i) => i.tipo === "receita").length,
    despesasCount: items.filter((i) => i.tipo === "despesa").length,
    valorTotalReceitas: Number(
      items
        .filter((i) => i.tipo === "receita")
        .reduce((acc, i) => acc + i.valor, 0)
        .toFixed(2)
    ),
    valorTotalDespesas: Number(
      items
        .filter((i) => i.tipo === "despesa")
        .reduce((acc, i) => acc + i.valor, 0)
        .toFixed(2)
    ),
    clientesVinculados: items.filter((i) => i.tipo === "receita" && !!i.clienteId).length,
    fornecedoresVinculados: items.filter((i) => i.tipo === "despesa" && !!i.fornecedorId).length,
    embarcacoesVinculadas: items.filter((i) => !!i.embarcacaoId).length,
    planosVinculados: items.filter((i) => !!i.planoContasId).length,
    contasVinculadas: items.filter((i) => !!i.contaBancariaId).length,
    centrosVinculados: items.filter((i) => !!i.centroCustoId).length,
    alreadyImportedStats,
  };

  return {
    success: errors.length === 0 || items.length > 0,
    dataCorteAplicada: dataCorte,
    escopoAplicado: escopo,
    summary,
    errors,
    items,
  };
}

export interface GempImportCommitPayload {
  items: GempPreviewItem[];
  contaBancariaIdPadrao?: string | null;
  planoContasReceitaIdPadrao?: string | null;
  planoContasDespesaIdPadrao?: string | null;
  centroCustoIdPadrao?: string | null;
}

/**
 * Grava em lote (batch upsert) os lançamentos selecionados na pré-visualização,
 * preservando rigorosamente títulos protegidos pelo Asaas / manualOverride.
 */
export async function importGempItemsToDb(payload: GempImportCommitPayload) {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const items = payload.items || [];
  if (items.length === 0) {
    return { insertedOrUpdated: 0, affectedClients: 0 };
  }

  try {
    await pool.query("ALTER TABLE TransacoesFinanceiras ADD COLUMN origem_empresa VARCHAR(50) NULL;");
  } catch {}

  const connection = await pool.getConnection();
  const affectedClientIds = new Set<string>();
  let processed = 0;

  try {
    await connection.beginTransaction();

    const nowIso = new Date().toISOString();
    const BATCH_SIZE = 150;

    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const slice = items.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      let sliceInserted = 0;

      for (const item of slice) {
        const descUpper = String(item.descricao || "").toUpperCase();
        const favUpper = String(item.gempFavorecidoNome || item.metadata?.gempClienteNome || item.metadata?.gempFornecedorNome || "").toUpperCase();
        const favDigits = onlyDigits(item.gempFavorecidoDoc || item.metadata?.gempClienteCpfCnpj || item.metadata?.gempFornecedorCnpj || "");
        if (
          item.clienteId === "cli_1784736364967" ||
          favDigits === "06530608400" ||
          favUpper.includes("AURELIO") ||
          favUpper.includes("AURÉLIO") ||
          descUpper.includes("AURELIO") ||
          descUpper.includes("AURÉLIO") ||
          descUpper.includes("065.306.084-00")
        ) {
          continue;
        }

        const itemIdStr = String(item.id || "");
        const isMarinaReceitaAbastecimento =
          item.tipo !== "despesa" &&
          (item.origemEmpresa === "MARINA" || itemIdStr.startsWith("gemp_rec_marina_")) &&
          normalizeName(item.categoria) === "ABASTECIMENTO";
        if (isMarinaReceitaAbastecimento) {
          continue;
        }

        if (item.clienteId) affectedClientIds.add(item.clienteId);

        const resolvedPlanoId =
          item.planoContasId ||
          (item.tipo === "receita"
            ? payload.planoContasReceitaIdPadrao || null
            : payload.planoContasDespesaIdPadrao || null);

        const resolvedContaId = item.contaBancariaId || payload.contaBancariaIdPadrao || null;
        const resolvedCentroId = item.centroCustoId || payload.centroCustoIdPadrao || null;

        const createdAtToUse = item.dataEmissao ? `${item.dataEmissao}T12:00:00.000Z` : nowIso;
        const enrichedMeta = {
          ...(item.metadata || {}),
          importedAt: nowIso,
        };

        const valorOrig = item.valorOriginal !== undefined && item.valorOriginal !== null ? Number(item.valorOriginal) : Number(item.valor || 0);
        const valorDesc = Number(item.valorDesconto || 0);
        const valorJuros = Number(item.valorJuros || 0);
        const valorMulta = Number(item.valorMulta || 0);
        const valorPago = Number(item.valorPago || 0);
        const valorSaldo =
          item.valorSaldo !== undefined && item.valorSaldo !== null
            ? Number(item.valorSaldo)
            : ["pago", "negociado", "cancelado"].includes(item.status)
            ? 0
            : Math.max(0, Number(item.valor || 0) - valorPago);
        const valorLiquido = item.status === "pago" ? Number(item.valor || valorPago || 0) : null;

        values.push(
          String(item.id).slice(0, 50),
          item.tipo === "despesa" ? "despesa" : "receita",
          String(item.categoria || "Geral").slice(0, 100),
          Number(item.valor || 0),
          valorOrig,
          valorDesc,
          valorJuros,
          valorMulta,
          valorPago,
          valorSaldo,
          0, // taxaGateway (preenchida pelo Asaas)
          valorLiquido,
          item.dataEmissao ? String(item.dataEmissao).slice(0, 20) : null,
          String(item.dataVencimento).slice(0, 20),
          item.dataPagamento ? String(item.dataPagamento).slice(0, 20) : null,
          String(item.status || "lancado").slice(0, 20),
          String(item.descricao || ""),
          item.clienteId ? String(item.clienteId).slice(0, 50) : null,
          item.embarcacaoId ? String(item.embarcacaoId).slice(0, 50) : null,
          createdAtToUse,
          item.tipoDocumento ? String(item.tipoDocumento).slice(0, 10) : null,
          item.metodoPagamento ? String(item.metodoPagamento).slice(0, 50) : null,
          String(item.operador || "GEMP ERP").slice(0, 100),
          JSON.stringify(enrichedMeta),
          String(item.empresa || "Mexicano").slice(0, 50),
          String(item.origemEmpresa || "MEXICANO").slice(0, 50),
          resolvedContaId ? String(resolvedContaId).slice(0, 50) : null,
          resolvedPlanoId ? String(resolvedPlanoId).slice(0, 50) : null,
          resolvedCentroId ? String(resolvedCentroId).slice(0, 50) : null,
          item.fornecedorId ? String(item.fornecedorId).slice(0, 50) : null,
          item.grupoParcelamentoId ? String(item.grupoParcelamentoId).slice(0, 50) : null,
          Number(item.numeroParcela ?? 1),
          Number(item.totalParcelas ?? 1),
          item.gempConciliacaoStatus ? String(item.gempConciliacaoStatus).slice(0, 30) : null,
          item.origemPagamento ? String(item.origemPagamento).slice(0, 30) : null
        );
        sliceInserted++;
      }

      if (values.length === 0) continue;
      const rowCount = values.length / 35;
      const rowPlaceholders = Array(rowCount)
        .fill(`(${Array(35).fill("?").join(", ")})`)
        .join(", ");

      // ATENÇÃO À ORDEM DE AVALIAÇÃO DO ON DUPLICATE KEY UPDATE NO MYSQL:
      // Todas as colunas protegidas verificam (origemPagamento, metadata, status, asaasPaymentId)
      // ANTES de atualizar status, origemPagamento e metadata!
      const isProtExpr = `(
        TransacoesFinanceiras.origemPagamento = 'ASAAS'
        OR JSON_EXTRACT(TransacoesFinanceiras.metadata, '$.paidViaAsaas') = true
        OR JSON_EXTRACT(TransacoesFinanceiras.metadata, '$.manualOverride') = true
        OR (TransacoesFinanceiras.status = 'pago' AND TransacoesFinanceiras.asaasPaymentId IS NOT NULL)
      )`;

      const isLegacyBadDescExpr = `(
        TransacoesFinanceiras.descricao IS NULL
        OR TRIM(TransacoesFinanceiras.descricao) = ''
        OR TransacoesFinanceiras.descricao LIKE 'Título a Receber GEMP%'
        OR TransacoesFinanceiras.descricao LIKE 'Titulo a Receber GEMP%'
        OR UPPER(TransacoesFinanceiras.descricao) LIKE 'O.S VENDA A VISTA%'
        OR UPPER(TransacoesFinanceiras.descricao) LIKE 'O.S. VENDA A VISTA%'
        OR UPPER(TransacoesFinanceiras.descricao) LIKE '07 - VENDA A PRAZO%'
        OR TransacoesFinanceiras.descricao LIKE '• Cliente GEMP:%'
        OR TransacoesFinanceiras.descricao LIKE '(Ref a Parcela%'
        OR TransacoesFinanceiras.descricao LIKE '[Doc #%'
        OR UPPER(TRIM(TransacoesFinanceiras.descricao)) IN ('VENDA A VISTA', 'VENDA A PRAZO')
      )`;

      await connection.query(
        `INSERT INTO TransacoesFinanceiras (
          id, tipo, categoria, valor, valorOriginal, valorDesconto, valorJuros, valorMulta,
          valorPago, valorSaldo, taxaGateway, valorLiquido, dataEmissao,
          dataVencimento, dataPagamento, status, descricao,
          clienteId, embarcacaoId, createdAt, tipoDocumento, metodoPagamento, operador, metadata,
          empresa, origem_empresa, contaBancariaId, planoContasId, centroCustoId, fornecedorId,
          grupoParcelamentoId, numeroParcela, totalParcelas, gempConciliacaoStatus, origemPagamento
        ) VALUES ${rowPlaceholders}
        ON DUPLICATE KEY UPDATE
          tipo = IF(${isProtExpr}, TransacoesFinanceiras.tipo, VALUES(tipo)),
          categoria = IF(${isProtExpr}, IF(${isLegacyBadDescExpr}, COALESCE(VALUES(categoria), TransacoesFinanceiras.categoria), COALESCE(NULLIF(TransacoesFinanceiras.categoria, ''), VALUES(categoria))), COALESCE(VALUES(categoria), TransacoesFinanceiras.categoria)),
          valor = IF(${isProtExpr}, TransacoesFinanceiras.valor, VALUES(valor)),
          valorOriginal = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.valorOriginal, VALUES(valorOriginal)), VALUES(valorOriginal)),
          valorDesconto = IF(${isProtExpr}, TransacoesFinanceiras.valorDesconto, VALUES(valorDesconto)),
          valorJuros = IF(${isProtExpr}, TransacoesFinanceiras.valorJuros, VALUES(valorJuros)),
          valorMulta = IF(${isProtExpr}, TransacoesFinanceiras.valorMulta, VALUES(valorMulta)),
          valorPago = IF(${isProtExpr}, TransacoesFinanceiras.valorPago, VALUES(valorPago)),
          valorSaldo = IF(${isProtExpr}, TransacoesFinanceiras.valorSaldo, VALUES(valorSaldo)),
          valorLiquido = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.valorLiquido, VALUES(valorLiquido)), VALUES(valorLiquido)),
          dataEmissao = COALESCE(VALUES(dataEmissao), TransacoesFinanceiras.dataEmissao),
          dataVencimento = IF(${isProtExpr}, TransacoesFinanceiras.dataVencimento, VALUES(dataVencimento)),
          dataPagamento = IF(${isProtExpr}, TransacoesFinanceiras.dataPagamento, VALUES(dataPagamento)),
          descricao = IF(${isProtExpr}, IF(${isLegacyBadDescExpr}, VALUES(descricao), TransacoesFinanceiras.descricao), VALUES(descricao)),
          tipoDocumento = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.tipoDocumento, VALUES(tipoDocumento)), COALESCE(VALUES(tipoDocumento), TransacoesFinanceiras.tipoDocumento)),
          metodoPagamento = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.metodoPagamento, VALUES(metodoPagamento)), COALESCE(VALUES(metodoPagamento), TransacoesFinanceiras.metodoPagamento)),
          operador = COALESCE(VALUES(operador), TransacoesFinanceiras.operador),
          clienteId = COALESCE(VALUES(clienteId), TransacoesFinanceiras.clienteId),
          embarcacaoId = COALESCE(VALUES(embarcacaoId), TransacoesFinanceiras.embarcacaoId),
          fornecedorId = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.fornecedorId, VALUES(fornecedorId)), COALESCE(VALUES(fornecedorId), TransacoesFinanceiras.fornecedorId)),
          contaBancariaId = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.contaBancariaId, VALUES(contaBancariaId)), COALESCE(VALUES(contaBancariaId), TransacoesFinanceiras.contaBancariaId)),
          planoContasId = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.planoContasId, VALUES(planoContasId)), COALESCE(VALUES(planoContasId), TransacoesFinanceiras.planoContasId)),
          centroCustoId = IF(${isProtExpr}, COALESCE(TransacoesFinanceiras.centroCustoId, VALUES(centroCustoId)), COALESCE(VALUES(centroCustoId), TransacoesFinanceiras.centroCustoId)),
          empresa = IF(${isProtExpr}, TransacoesFinanceiras.empresa, VALUES(empresa)),
          origem_empresa = VALUES(origem_empresa),
          grupoParcelamentoId = COALESCE(VALUES(grupoParcelamentoId), TransacoesFinanceiras.grupoParcelamentoId),
          numeroParcela = VALUES(numeroParcela),
          totalParcelas = VALUES(totalParcelas),
          gempConciliacaoStatus = IF(
            TransacoesFinanceiras.gempConciliacaoStatus = 'conciliado_gemp' AND VALUES(gempConciliacaoStatus) = 'conciliado_gemp',
            'conciliado_gemp',
            COALESCE(VALUES(gempConciliacaoStatus), TransacoesFinanceiras.gempConciliacaoStatus)
          ),
          status = IF(${isProtExpr}, TransacoesFinanceiras.status, VALUES(status)),
          origemPagamento = IF(
            TransacoesFinanceiras.origemPagamento = 'ASAAS' OR JSON_EXTRACT(TransacoesFinanceiras.metadata, '$.paidViaAsaas') = true OR (TransacoesFinanceiras.status = 'pago' AND TransacoesFinanceiras.asaasPaymentId IS NOT NULL),
            'ASAAS',
            IF(${isProtExpr}, TransacoesFinanceiras.origemPagamento, VALUES(origemPagamento))
          ),
          metadata = IF(
            ${isProtExpr},
            IF(JSON_EXTRACT(VALUES(metadata), '$.paidViaAsaas') = true, VALUES(metadata), TransacoesFinanceiras.metadata),
            VALUES(metadata)
          )`,
        values
      );

      processed += sliceInserted;
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  if (affectedClientIds.size > 0) {
    await syncMultipleClientsFinancialStatus(Array.from(affectedClientIds));
  }
  invalidateDbCache();

  return {
    insertedOrUpdated: processed,
    affectedClients: affectedClientIds.size,
  };
}

/**
 * Repara proteção de lançamentos Asaas existentes e classifica taxas Asaas órfãs.
 */
export async function repairAsaasGempProtection() {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  // 1. Proteger títulos GEMP já pagos via Asaas que estavam sem manualOverride/paidViaAsaas/origemPagamento
  const [protectedRes]: any = await pool.query(`
    UPDATE TransacoesFinanceiras
    SET origemPagamento = 'ASAAS',
        gempConciliacaoStatus = COALESCE(gempConciliacaoStatus, 'pendente_baixa_gemp'),
        valorOriginal = COALESCE(valorOriginal, CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.gempValorOriginal')), '') AS DECIMAL(12,2)), valor),
        valorPago = COALESCE(NULLIF(valorPago, 0), valor),
        valorSaldo = 0,
        metadata = JSON_MERGE_PATCH(
          COALESCE(metadata, '{}'),
          JSON_OBJECT('manualOverride', true, 'paidViaAsaas', true)
        )
    WHERE id LIKE 'gemp_%'
      AND status = 'pago'
      AND (origemPagamento = 'ASAAS' OR JSON_EXTRACT(metadata, '$.paidViaAsaas') = true)
      AND (
        origemPagamento IS NULL
        OR origemPagamento != 'ASAAS'
        OR JSON_EXTRACT(metadata, '$.paidViaAsaas') IS NOT TRUE
        OR JSON_EXTRACT(metadata, '$.manualOverride') IS NOT TRUE
        OR gempConciliacaoStatus IS NULL
      )
  `);

  // 2. Resolver plano, fornecedor e contas por empresa para taxas Asaas
  const configuredTaxaPlano = await getConfigValue("fin_asaas_taxa_plano_contas_id");
  const [planoRows]: any = await pool.query(
    `SELECT id FROM PlanosDeContas
     WHERE id IN (?, 'gemp_pc_4_10_006', 'gemp_pc_4_10_001') OR codigoContabil IN ('4.10.006', '4.10.001')
     ORDER BY CASE WHEN id = ? THEN 0 WHEN codigoContabil = '4.10.006' THEN 1 ELSE 2 END
     LIMIT 1`,
    [configuredTaxaPlano || "", configuredTaxaPlano || ""]
  );
  const taxaPlanoId = planoRows?.[0]?.id || null;

  const [fornRows]: any = await pool.query("SELECT id FROM Fornecedores WHERE id = 'forn_asaas_gateway' LIMIT 1");
  const asaasFornId = fornRows?.[0]?.id || null;
  const taxaCentroId = (await getConfigValue("fin_asaas_taxa_centro_custo_id")) || null;

  const [contasRows]: any = await pool.query("SELECT id, empresa, isContaPrincipalAsaas FROM ContasBancarias WHERE status != 'inativo'");
  const contasById = new Map<string, any>();
  const defaultContaByEmpresa = new Map<string, string>();
  for (const c of contasRows || []) {
    contasById.set(c.id, c);
    if (c.empresa && (!defaultContaByEmpresa.has(c.empresa) || c.isContaPrincipalAsaas)) {
      defaultContaByEmpresa.set(c.empresa, c.id);
    }
  }

  const [feeRows]: any = await pool.query(
    "SELECT id, empresa, contaBancariaId, planoContasId, fornecedorId, valor FROM TransacoesFinanceiras WHERE id LIKE 'tx_fee_%'"
  );
  let feesUpdated = 0;

  for (const fee of feeRows || []) {
    let targetContaId = fee.contaBancariaId;
    const currentConta = targetContaId ? contasById.get(targetContaId) : null;
    if (fee.empresa && (!currentConta || (currentConta.empresa && currentConta.empresa !== fee.empresa && currentConta.empresa !== "Todos"))) {
      const empConta = defaultContaByEmpresa.get(fee.empresa);
      if (empConta) targetContaId = empConta;
    }

    await pool.query(
      `UPDATE TransacoesFinanceiras
       SET planoContasId = COALESCE(planoContasId, ?),
           fornecedorId = COALESCE(fornecedorId, ?),
           centroCustoId = COALESCE(centroCustoId, ?),
           contaBancariaId = COALESCE(?, contaBancariaId),
           origemPagamento = COALESCE(origemPagamento, 'ASAAS'),
           tipoDocumento = COALESCE(tipoDocumento, 'DD'),
           valorOriginal = COALESCE(valorOriginal, valor),
           valorPago = COALESCE(NULLIF(valorPago, 0), valor),
           valorSaldo = 0,
           valorLiquido = COALESCE(valorLiquido, valor)
       WHERE id = ?`,
      [taxaPlanoId, asaasFornId, taxaCentroId, targetContaId, fee.id]
    );
    feesUpdated++;
  }

  invalidateDbCache();
  return {
    protectedTransactionsFixed: protectedRes?.affectedRows || 0,
    gatewayFeesFixed: feesUpdated,
  };
}

/**
 * Lista a fila de conciliação Asaas/Portal <-> GEMP (títulos pagos online pendentes de baixa no Firebird ou com divergência).
 */
export async function getGempConciliacaoQueue() {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const [rows]: any = await pool.query(
    `SELECT tf.id, tf.empresa, tf.origem_empresa, tf.tipo, tf.status, tf.categoria, tf.descricao,
            tf.valor, tf.valorOriginal, tf.valorJuros, tf.valorMulta, tf.valorDesconto,
            tf.valorPago, tf.taxaGateway, tf.valorLiquido,
            tf.dataVencimento, tf.dataPagamento, tf.asaasPaymentId, tf.asaasBatchId,
            tf.gempConciliacaoStatus, tf.origemPagamento, tf.metodoPagamento,
            tf.contaBancariaId, tf.planoContasId, tf.clienteId, tf.metadata,
            c.nome AS clienteNome, c.cpf AS clienteCpf,
            cb.nome AS contaBancariaNome
     FROM TransacoesFinanceiras tf
     LEFT JOIN Clientes c ON c.id = tf.clienteId
     LEFT JOIN ContasBancarias cb ON cb.id = tf.contaBancariaId
     WHERE tf.gempConciliacaoStatus IN ('pendente_baixa_gemp', 'divergente_gemp')
     ORDER BY tf.dataPagamento DESC, tf.dataVencimento DESC`
  );

  const [countRows]: any = await pool.query(
    `SELECT
       SUM(gempConciliacaoStatus = 'pendente_baixa_gemp') AS pendentes,
       SUM(gempConciliacaoStatus = 'divergente_gemp') AS divergentes,
       SUM(gempConciliacaoStatus = 'conciliado_gemp') AS conciliados
     FROM TransacoesFinanceiras`
  );
  const counts = countRows?.[0] || {};

  const items = (rows || []).map((r: any) => {
    let meta = r.metadata;
    if (typeof meta === "string") {
      try { meta = JSON.parse(meta); } catch { meta = {}; }
    }
    return {
      ...r,
      valor: Number(r.valor || 0),
      valorOriginal: r.valorOriginal !== null ? Number(r.valorOriginal) : Number(r.valor || 0),
      valorJuros: Number(r.valorJuros || 0),
      valorMulta: Number(r.valorMulta || 0),
      valorDesconto: Number(r.valorDesconto || 0),
      valorPago: Number(r.valorPago || r.valor || 0),
      taxaGateway: Number(r.taxaGateway || 0),
      valorLiquido: r.valorLiquido !== null ? Number(r.valorLiquido) : null,
      metadata: meta || {},
      gempCodRec: meta?.gempId || null,
      gempDivergencia: meta?.gempDivergencia || null,
    };
  });

  return {
    success: true,
    summary: {
      pendentes: Number(counts.pendentes || 0),
      divergentes: Number(counts.divergentes || 0),
      conciliados: Number(counts.conciliados || 0),
    },
    items,
  };
}

export async function marcarConciliadoGemp(id: string, observacao?: string, operador?: string) {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const nowIso = new Date().toISOString();
  await pool.query(
    `UPDATE TransacoesFinanceiras
     SET gempConciliacaoStatus = 'conciliado_gemp',
         metadata = JSON_MERGE_PATCH(
           COALESCE(metadata, '{}'),
           JSON_OBJECT(
             'conciliadoManualPor', ?,
             'conciliadoManualEm', ?,
             'conciliadoObservacao', ?
           )
         )
     WHERE id = ?`,
    [operador || "Financeiro", nowIso, observacao || "", id]
  );

  invalidateDbCache();
  return { success: true, id };
}

/**
 * Permite ao Administrador remover os lançamentos migrados do GEMP (por empresa ou todos)
 * caso deseje refazer a migração do zero.
 */
export async function clearGempImportedItems(origemEmpresa?: GempEmpresaKey | "TODOS") {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  let whereSql = "WHERE id LIKE 'gemp_%'";
  const params: any[] = [];
  if (origemEmpresa === "MEXICANO") {
    whereSql = "WHERE (id LIKE 'gemp_rec_mex_%' OR id LIKE 'gemp_pag_mex_%' OR origem_empresa = 'MEXICANO')";
  } else if (origemEmpresa === "VALE_ADMINISTRADORA") {
    whereSql = "WHERE (id LIKE 'gemp_rec_vale_%' OR id LIKE 'gemp_pag_vale_%' OR origem_empresa = 'VALE_ADMINISTRADORA')";
  } else if (origemEmpresa === "MARINA") {
    whereSql = "WHERE (id LIKE 'gemp_rec_marina_%' OR id LIKE 'gemp_pag_marina_%' OR origem_empresa = 'MARINA')";
  }

  const [clientRows] = await pool.query(
    `SELECT DISTINCT clienteId FROM TransacoesFinanceiras ${whereSql} AND clienteId IS NOT NULL`,
    params
  );
  const clientIds = (clientRows as any[]).map((r) => r.clienteId).filter(Boolean);

  const [delRes]: any = await pool.query(`DELETE FROM TransacoesFinanceiras ${whereSql}`, params);

  if (clientIds.length > 0) {
    await syncMultipleClientsFinancialStatus(clientIds);
  }
  invalidateDbCache();

  return {
    deletedCount: delRes?.affectedRows || 0,
    affectedClients: clientIds.length,
  };
}

export interface SyncGempIncrementalOptions {
  apenasClientes?: boolean;
  apenasClientesVinculados?: boolean;
  empresas?: GempEmpresaKey[];
  tipos?: ("receita" | "despesa")[];
}

/**
 * Executa uma rodada completa de sincronização automática diária/periódica:
 * 1. Consulta títulos em aberto + quitados nos últimos 90 dias no Firebird.
 * 2. Compara com os registros locais no MySQL (respeitando proteção Asaas/manualOverride).
 * 3. Atualiza TransacoesFinanceiras, fila de conciliação e status financeiro dos clientes.
 */
export async function syncGempDailyIncremental(options?: SyncGempIncrementalOptions): Promise<{
  executed: boolean;
  insertedOrUpdated: number;
  novos: number;
  atualizados: number;
  conciliados: number;
  affectedClients: number;
  errors: any[];
}> {
  try {
    const d = new Date();
    d.setDate(d.getDate() - 90);
    const dataCorte = d.toISOString().split("T")[0];

    const empresas: GempEmpresaKey[] =
      options?.empresas && options.empresas.length > 0
        ? options.empresas
        : ["MEXICANO", "VALE_ADMINISTRADORA", "MARINA"];

    const tipos: ("receita" | "despesa")[] = options?.apenasClientes
      ? ["receita"]
      : options?.tipos && options.tipos.length > 0
      ? options.tipos
      : ["receita", "despesa"];

    const preview = await fetchGempPreview({
      empresas,
      tipos,
      escopo: "abertos_e_quitados_corte",
      dataCorteQuitados: dataCorte,
    });

    const pool = getDbPool();
    const missingConcIds = new Set<string>();
    if (pool) {
      try {
        const [rows]: any = await pool.query(
          "SELECT id FROM TransacoesFinanceiras WHERE id LIKE 'gemp_%' AND origemPagamento = 'ASAAS' AND gempConciliacaoStatus IS NULL"
        );
        for (const r of rows || []) missingConcIds.add(r.id);
      } catch {}
    }

    let itemsToUpsert = (preview.items || []).filter(
      (item) =>
        item.acaoSincronizacao === "novo" ||
        item.acaoSincronizacao === "atualizar" ||
        item.acaoSincronizacao === "conciliar_gemp" ||
        (item.acaoSincronizacao === "protegido_asaas" && missingConcIds.has(item.id))
    );

    if (options?.apenasClientes) {
      itemsToUpsert = itemsToUpsert.filter((item) => item.tipo === "receita");
    }
    if (options?.apenasClientesVinculados) {
      itemsToUpsert = itemsToUpsert.filter((item) => item.tipo === "receita" && Boolean(item.clienteId));
    }

    if (itemsToUpsert.length === 0) {
      return {
        executed: true,
        insertedOrUpdated: 0,
        novos: 0,
        atualizados: 0,
        conciliados: 0,
        affectedClients: 0,
        errors: preview.errors || [],
      };
    }

    const novos = itemsToUpsert.filter((i) => i.acaoSincronizacao === "novo").length;
    const atualizados = itemsToUpsert.filter((i) => i.acaoSincronizacao === "atualizar").length;
    const conciliados = itemsToUpsert.filter(
      (i) => i.acaoSincronizacao === "conciliar_gemp" || i.acaoSincronizacao === "protegido_asaas"
    ).length;

    const result = await importGempItemsToDb({ items: itemsToUpsert });
    const nowIso = new Date().toISOString();
    await setConfigValue("gemp_last_sync_at", nowIso);

    return {
      executed: true,
      insertedOrUpdated: result.insertedOrUpdated,
      novos,
      atualizados,
      conciliados,
      affectedClients: result.affectedClients,
      errors: preview.errors || [],
    };
  } catch (err: any) {
    console.error("[GEMP Incremental Sync Error]", err);
    return {
      executed: false,
      insertedOrUpdated: 0,
      novos: 0,
      atualizados: 0,
      conciliados: 0,
      affectedClients: 0,
      errors: [err.message || String(err)],
    };
  }
}

// =========================================================================
// IMPORTAÇÃO SELETIVA DE CLIENTES (E EMBARCAÇÕES) DO GEMP PARA O SISTEMA
// =========================================================================

export interface GempClienteBoatPreview {
  gempCodigo: number;
  nome: string;
  tipo: "lancha" | "jet";
  tamanho: string;
  fabricante: string;
  modelo: string;
  ano: string;
  inscricao: string;
  valorContrato: number;
  alreadyExistsLocalId: string | null;
  alreadyExistsLocalName: string | null;
}

export interface GempClientePreviewItem {
  gempCodigo: number;
  empresaKey: GempEmpresaKey;
  nome: string;
  cpfCnpj: string;
  cpfDigits: string;
  telefone: string;
  email: string;
  endereco: string;
  cidade: string;
  uf: string;
  ativo: boolean;
  totalTitulos: number;
  titulosAbertos: number;
  titulosVencidos: number;
  valorEmAberto: number;
  valorVencido: number;
  temTaxaAdm: boolean;
  statusLocal: "novo" | "existe_outra_empresa" | "ja_vinculado";
  localClientId: string | null;
  localClientNome: string | null;
  localClientEmpresas: string[];
  embarcacoesGemp: GempClienteBoatPreview[];
}

function getLocalEmpresaTagFromGempKey(empKey: GempEmpresaKey): "MARINA" | "VALE" | "MEXICANO" {
  if (empKey === "MARINA") return "MARINA";
  if (empKey === "MEXICANO") return "MEXICANO";
  return "VALE";
}

export async function fetchGempClientesPreview(empresaKey: GempEmpresaKey = "MARINA") {
  const configs = getGempConfigs();
  const cfg = configs[empresaKey];
  if (!cfg) throw new Error(`Empresa GEMP inválida: ${empresaKey}`);

  const todayStr = new Date().toISOString().split("T")[0];
  const targetTag = getLocalEmpresaTagFromGempKey(empresaKey);

  const marinaExcludeFuelSql =
    empresaKey === "MARINA"
      ? `AND COALESCE(R.CODPLANO, 0) <> 170
         AND UPPER(COALESCE(R.DESCRICAO, '')) NOT CONTAINING 'COMBUST'
         AND UPPER(COALESCE(R.DESCRICAO, '')) NOT CONTAINING 'ABAST'
         AND UPPER(COALESCE(R.DESCRICAO, '')) NOT CONTAINING 'GASOLINA'
         AND UPPER(COALESCE(R.DESCRICAO, '')) NOT CONTAINING 'DIESEL'
         AND NOT (
           COALESCE(R.CODPLANO, 0) = 0
           AND EXISTS (
             SELECT 1
             FROM MOVVENDA V
             JOIN MOVSAIDA S ON S.CODPED = V.COD_PEDIDO
             WHERE (V.NDOC = R.DOC OR V.COD_PEDIDO = R.DOC)
               AND V.CODCLI = R.CODCLIENTE
               AND (
                 UPPER(COALESCE(S.DESCRICAO, '')) CONTAINING 'COMBUST'
                 OR UPPER(COALESCE(S.DESCRICAO, '')) CONTAINING 'ABAST'
                 OR UPPER(COALESCE(S.DESCRICAO, '')) CONTAINING 'GASOLINA'
                 OR UPPER(COALESCE(S.DESCRICAO, '')) CONTAINING 'DIESEL'
               )
           )
         )`
      : "";

  const [cliRows, recAggRows, embRows] = await Promise.all([
    queryFirebirdReadOnly(
      cfg,
      `SELECT CODIGO, TRIM(COALESCE(NOME, '')) AS NOME, TRIM(COALESCE(CPFCNPJ, '')) AS CPFCNPJ,
              TRIM(COALESCE(CELULAR, '')) AS CELULAR, TRIM(COALESCE(FONE1, '')) AS FONE1,
              TRIM(COALESCE(EMAIL, '')) AS EMAIL, TRIM(COALESCE(ENDERECO, '')) AS ENDERECO,
              TRIM(COALESCE(NUMERO, '')) AS NUMERO, TRIM(COALESCE(COMPLEMENTO, '')) AS COMPLEMENTO,
              TRIM(COALESCE(BAIRRO, '')) AS BAIRRO, TRIM(COALESCE(CIDADE, '')) AS CIDADE,
              TRIM(COALESCE(UF, '')) AS UF, TRIM(COALESCE(CEP, '')) AS CEP,
              DTNASC, DTCAD, TRIM(COALESCE(ATIVO, 'S')) AS ATIVO
       FROM CLIENTE
       ORDER BY NOME ASC`
    ),
    queryFirebirdReadOnly(
      cfg,
      `SELECT R.CODCLIENTE,
              COUNT(*) AS TOTAL_TITULOS,
              SUM(CASE WHEN R.SIT = 'A' THEN 1 ELSE 0 END) AS TITULOS_ABERTOS,
              SUM(CASE WHEN R.SIT = 'A' AND R.DATAVENC < ? THEN 1 ELSE 0 END) AS TITULOS_VENCIDOS,
              CAST(SUM(CASE WHEN R.SIT = 'A' THEN COALESCE(NULLIF(R.DIFERENCA, 0), R.VALOR) ELSE 0 END) AS DOUBLE PRECISION) AS VALOR_ABERTO,
              CAST(SUM(CASE WHEN R.SIT = 'A' AND R.DATAVENC < ? THEN COALESCE(NULLIF(R.DIFERENCA, 0), R.VALOR) ELSE 0 END) AS DOUBLE PRECISION) AS VALOR_VENCIDO,
              SUM(CASE WHEN R.CODPLANO = 5 OR UPPER(COALESCE(R.DESCRICAO, '')) LIKE '%TAXA%' THEN 1 ELSE 0 END) AS TAXA_CNT
       FROM RECEBER R
       WHERE R.SIT IN ('A', 'Q', 'N')
       ${marinaExcludeFuelSql}
       GROUP BY R.CODCLIENTE`,
      [todayStr, todayStr]
    ),
    queryFirebirdReadOnly(
      cfg,
      `SELECT CODIGO, CODCLIENTE_EMBARCACAO,
              TRIM(COALESCE(NOME_EMBARCACAO, '')) AS NOME_EMBARCACAO,
              TRIM(COALESCE(TAM_EMBARCACAO, '')) AS TAM_EMBARCACAO,
              TRIM(COALESCE(FABRICANTE_EMBARCACAO, '')) AS FABRICANTE_EMBARCACAO,
              TRIM(COALESCE(MODELO_EMBARCACAO, '')) AS MODELO_EMBARCACAO,
              TRIM(COALESCE(ANO_EMBARCACAO, '')) AS ANO_EMBARCACAO,
              TRIM(COALESCE(INSCRICAO_EMBARCACAO, '')) AS INSCRICAO_EMBARCACAO,
              CAST(COALESCE(VALOR_CONTRATO, 0) AS DOUBLE PRECISION) AS VALOR_CONTRATO
       FROM EMBARCACAO
       ORDER BY CODIGO ASC`
    ).catch(() => []),
  ]);

  const recAggByCli = new Map<number, any>();
  for (const r of recAggRows) {
    recAggByCli.set(Number(r.CODCLIENTE), r);
  }

  const pool = getDbPool();
  const localById = new Map<string, any>();
  const localByCpf = new Map<string, any>();
  const localByName = new Map<string, any>();
  const clientEmpMap = new Map<string, string[]>();
  const gempClientMap = new Map<number, string>();
  const localBoatsByNormName = new Map<string, any>();
  const localBoatsByInsc = new Map<string, any>();

  if (pool) {
    const [[cRows], [ceRows], [bRows], [beRows], [mapRows]] = await Promise.all([
      pool.query("SELECT id, nome, cpf, telefone, email FROM Clientes"),
      pool.query("SELECT clienteId, empresa FROM ClienteEmpresas"),
      pool.query("SELECT id, nome, inscricao FROM Embarcacoes"),
      pool.query("SELECT embarcacaoId, empresa FROM EmbarcacaoEmpresas"),
      pool.query("SELECT gempCodigo, localId FROM GempCadastrosMap WHERE entidade = 'CLIENTE' AND origemEmpresa = ?", [empresaKey]).catch(() => [[]]),
    ]);

    for (const ce of ceRows as any[]) {
      if (!clientEmpMap.has(ce.clienteId)) clientEmpMap.set(ce.clienteId, []);
      clientEmpMap.get(ce.clienteId)!.push(String(ce.empresa || "").toUpperCase());
    }
    for (const c of cRows as any[]) {
      localById.set(c.id, c);
      const d = onlyDigits(c.cpf);
      if (d.length >= 11) localByCpf.set(d, c);
      const nn = normalizeName(c.nome);
      if (nn) localByName.set(nn, c);
    }
    for (const m of mapRows as any[]) {
      gempClientMap.set(Number(m.gempCodigo), m.localId);
    }
    const boatEmpSet = new Map<string, Set<string>>();
    for (const be of beRows as any[]) {
      if (!boatEmpSet.has(be.embarcacaoId)) boatEmpSet.set(be.embarcacaoId, new Set());
      boatEmpSet.get(be.embarcacaoId)!.add(String(be.empresa || "").toUpperCase());
    }
    for (const b of bRows as any[]) {
      const emps = boatEmpSet.get(b.id);
      if (targetTag === "MARINA" && emps && !emps.has("MARINA")) continue;
      const nb = normalizeName(b.nome);
      if (nb && !localBoatsByNormName.has(nb)) localBoatsByNormName.set(nb, b);
      const ni = normalizeName(b.inscricao);
      if (ni && !localBoatsByInsc.has(ni)) localBoatsByInsc.set(ni, b);
    }
  }

  const embByCli = new Map<number, GempClienteBoatPreview[]>();
  for (const e of embRows as any[]) {
    const cliCod = Number(e.CODCLIENTE_EMBARCACAO || 0);
    if (!cliCod) continue;
    const nomeEmb = String(e.NOME_EMBARCACAO || "").trim() || `Embarcação #${e.CODIGO}`;
    const tam = String(e.TAM_EMBARCACAO || "").trim();
    const fab = String(e.FABRICANTE_EMBARCACAO || "").trim();
    const mod = String(e.MODELO_EMBARCACAO || "").trim();
    const insc = String(e.INSCRICAO_EMBARCACAO || "").trim();
    const textForType = normalizeName(`${tam} ${mod} ${nomeEmb}`);
    const tipo: "lancha" | "jet" = textForType.includes("JET") || textForType.includes("SEADOO") || textForType.includes("SEA DOO") ? "jet" : "lancha";

    const matchedLocalBoat =
      (insc ? localBoatsByInsc.get(normalizeName(insc)) : null) ||
      localBoatsByNormName.get(normalizeName(nomeEmb)) ||
      null;

    if (!embByCli.has(cliCod)) embByCli.set(cliCod, []);
    embByCli.get(cliCod)!.push({
      gempCodigo: Number(e.CODIGO),
      nome: nomeEmb,
      tipo,
      tamanho: tam,
      fabricante: fab,
      modelo: mod,
      ano: String(e.ANO_EMBARCACAO || "").trim(),
      inscricao: insc,
      valorContrato: Number(e.VALOR_CONTRATO || 0),
      alreadyExistsLocalId: matchedLocalBoat ? matchedLocalBoat.id : null,
      alreadyExistsLocalName: matchedLocalBoat ? matchedLocalBoat.nome : null,
    });
  }

  const clientes: GempClientePreviewItem[] = [];
  for (const c of cliRows as any[]) {
    const cod = Number(c.CODIGO);
    const nome = String(c.NOME || "").trim();
    if (!nome) continue;
    const cpfDigits = onlyDigits(c.CPFCNPJ);
    const normCli = normalizeName(nome);
    if (cpfDigits === "06530608400" || normCli.includes("AURELIO")) continue;

    const mappedId = gempClientMap.get(cod);
    const matchedLocal =
      (mappedId ? localById.get(mappedId) : null) ||
      (cpfDigits.length >= 11 ? localByCpf.get(cpfDigits) : null) ||
      (normCli ? localByName.get(normCli) : null) ||
      null;

    const emps = matchedLocal ? (clientEmpMap.get(matchedLocal.id) || ["VALE"]) : [];
    let statusLocal: GempClientePreviewItem["statusLocal"] = "novo";
    if (matchedLocal) {
      statusLocal = emps.includes(targetTag) ? "ja_vinculado" : "existe_outra_empresa";
    }

    const agg = recAggByCli.get(cod);
    const addrParts = [c.ENDERECO, c.NUMERO, c.BAIRRO].map((s) => String(s || "").trim()).filter(Boolean);

    clientes.push({
      gempCodigo: cod,
      empresaKey,
      nome,
      cpfCnpj: String(c.CPFCNPJ || "").trim(),
      cpfDigits,
      telefone: String(c.CELULAR || c.FONE1 || "").trim(),
      email: String(c.EMAIL || "").trim(),
      endereco: addrParts.join(", "),
      cidade: String(c.CIDADE || "").trim(),
      uf: String(c.UF || "").trim(),
      ativo: String(c.ATIVO || "S").toUpperCase() !== "N",
      totalTitulos: Number(agg?.TOTAL_TITULOS || 0),
      titulosAbertos: Number(agg?.TITULOS_ABERTOS || 0),
      titulosVencidos: Number(agg?.TITULOS_VENCIDOS || 0),
      valorEmAberto: Number(Number(agg?.VALOR_ABERTO || 0).toFixed(2)),
      valorVencido: Number(Number(agg?.VALOR_VENCIDO || 0).toFixed(2)),
      temTaxaAdm: Number(agg?.TAXA_CNT || 0) > 0,
      statusLocal,
      localClientId: matchedLocal ? matchedLocal.id : null,
      localClientNome: matchedLocal ? matchedLocal.nome : null,
      localClientEmpresas: emps,
      embarcacoesGemp: embByCli.get(cod) || [],
    });
  }

  return {
    success: true,
    empresaKey,
    empresaLabel: cfg.label,
    summary: {
      total: clientes.length,
      novos: clientes.filter((c) => c.statusLocal === "novo").length,
      existeOutraEmpresa: clientes.filter((c) => c.statusLocal === "existe_outra_empresa").length,
      jaVinculados: clientes.filter((c) => c.statusLocal === "ja_vinculado").length,
      comTaxaAdm: clientes.filter((c) => c.temTaxaAdm).length,
      comAbertos: clientes.filter((c) => c.titulosAbertos > 0).length,
      comVencidos: clientes.filter((c) => c.titulosVencidos > 0).length,
      comEmbarcacao: clientes.filter((c) => c.embarcacoesGemp.length > 0).length,
    },
    clientes,
  };
}

export interface ImportGempClientesPayload {
  empresaKey?: GempEmpresaKey;
  items: Array<{
    gempCodigo: number;
    action: "import_new" | "link_existing";
    existingClientId?: string | null;
    importBoats?: boolean;
    selectedBoatCodes?: number[];
  }>;
}

export async function importGempClientesSelected(payload: ImportGempClientesPayload) {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const empKey: GempEmpresaKey = payload.empresaKey || "MARINA";
  const configs = getGempConfigs();
  const cfg = configs[empKey];
  if (!cfg) throw new Error(`Empresa GEMP inválida: ${empKey}`);

  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    return { success: true, importedCount: 0, linkedCount: 0, boatsCreated: 0, txLinked: 0 };
  }

  const targetTag = getLocalEmpresaTagFromGempKey(empKey);
  const prefix = getGempEmpresaPrefix(empKey);

  const [fbClientes, fbEmbs] = await Promise.all([
    queryFirebirdReadOnly(
      cfg,
      `SELECT CODIGO, TRIM(COALESCE(NOME, '')) AS NOME, TRIM(COALESCE(CPFCNPJ, '')) AS CPFCNPJ,
              TRIM(COALESCE(CELULAR, '')) AS CELULAR, TRIM(COALESCE(FONE1, '')) AS FONE1,
              TRIM(COALESCE(EMAIL, '')) AS EMAIL, TRIM(COALESCE(ENDERECO, '')) AS ENDERECO,
              TRIM(COALESCE(NUMERO, '')) AS NUMERO, TRIM(COALESCE(COMPLEMENTO, '')) AS COMPLEMENTO,
              TRIM(COALESCE(BAIRRO, '')) AS BAIRRO, TRIM(COALESCE(CIDADE, '')) AS CIDADE,
              TRIM(COALESCE(UF, '')) AS UF, TRIM(COALESCE(CEP, '')) AS CEP,
              DTNASC, DTCAD, TRIM(COALESCE(ATIVO, 'S')) AS ATIVO
       FROM CLIENTE`
    ),
    queryFirebirdReadOnly(
      cfg,
      `SELECT CODIGO, CODCLIENTE_EMBARCACAO,
              TRIM(COALESCE(NOME_EMBARCACAO, '')) AS NOME_EMBARCACAO,
              TRIM(COALESCE(TAM_EMBARCACAO, '')) AS TAM_EMBARCACAO,
              TRIM(COALESCE(FABRICANTE_EMBARCACAO, '')) AS FABRICANTE_EMBARCACAO,
              TRIM(COALESCE(MODELO_EMBARCACAO, '')) AS MODELO_EMBARCACAO,
              TRIM(COALESCE(ANO_EMBARCACAO, '')) AS ANO_EMBARCACAO,
              TRIM(COALESCE(INSCRICAO_EMBARCACAO, '')) AS INSCRICAO_EMBARCACAO
       FROM EMBARCACAO`
    ).catch(() => []),
  ]);

  const fbCliMap = new Map<number, any>();
  for (const c of fbClientes as any[]) fbCliMap.set(Number(c.CODIGO), c);

  const fbEmbsByCli = new Map<number, any[]>();
  for (const e of fbEmbs as any[]) {
    const cliCod = Number(e.CODCLIENTE_EMBARCACAO || 0);
    if (!cliCod) continue;
    if (!fbEmbsByCli.has(cliCod)) fbEmbsByCli.set(cliCod, []);
    fbEmbsByCli.get(cliCod)!.push(e);
  }

  const connection = await pool.getConnection();
  let importedCount = 0;
  let linkedCount = 0;
  let boatsCreated = 0;
  let txLinked = 0;
  const affectedClientIds = new Set<string>();
  const nowIso = new Date().toISOString();

  try {
    await connection.beginTransaction();

    const [existingClientsRows] = await connection.query("SELECT id, nome, cpf, embarcacaoId, embarcacoes FROM Clientes");
    const existingByCpf = new Map<string, any>();
    const existingById = new Map<string, any>();
    for (const ec of existingClientsRows as any[]) {
      if (typeof ec.embarcacoes === "string") {
        try { ec.embarcacoes = JSON.parse(ec.embarcacoes); } catch { ec.embarcacoes = []; }
      }
      if (!Array.isArray(ec.embarcacoes)) ec.embarcacoes = [];
      existingById.set(ec.id, ec);
      const d = onlyDigits(ec.cpf);
      if (d.length >= 11) existingByCpf.set(d, ec);
    }

    const [existingBoatsRows] = await connection.query("SELECT id, nome, inscricao, donos FROM Embarcacoes");
    const existingBoatsByName = new Map<string, any>();
    const existingBoatsByInsc = new Map<string, any>();
    for (const eb of existingBoatsRows as any[]) {
      if (typeof eb.donos === "string") {
        try { eb.donos = JSON.parse(eb.donos); } catch { eb.donos = []; }
      }
      if (!Array.isArray(eb.donos)) eb.donos = [];
      const nn = normalizeName(eb.nome);
      if (nn) existingBoatsByName.set(nn, eb);
      const ni = normalizeName(eb.inscricao);
      if (ni) existingBoatsByInsc.set(ni, eb);
    }

    for (const reqItem of items) {
      const fbCli = fbCliMap.get(Number(reqItem.gempCodigo));
      if (!fbCli) continue;

      const cpfDigits = onlyDigits(fbCli.CPFCNPJ);
      let localClientId: string;
      let localClientObj: any = null;

      if (reqItem.action === "link_existing" && reqItem.existingClientId && existingById.has(reqItem.existingClientId)) {
        localClientObj = existingById.get(reqItem.existingClientId);
        localClientId = localClientObj.id;
        linkedCount++;
      } else if (cpfDigits.length >= 11 && existingByCpf.has(cpfDigits)) {
        localClientObj = existingByCpf.get(cpfDigits);
        localClientId = localClientObj.id;
        linkedCount++;
      } else {
        localClientId = `cli_gemp_${prefix}_${reqItem.gempCodigo}`.slice(0, 50);
        const existingWithSameId = existingById.get(localClientId);
        if (existingWithSameId) {
          localClientObj = existingWithSameId;
          linkedCount++;
        } else {
          const telefone = String(fbCli.CELULAR || fbCli.FONE1 || "").trim();
          const dataCadastro = formatDateISO(fbCli.DTCAD) || nowIso.slice(0, 10);
          const dataNascimento = formatDateISO(fbCli.DTNASC) || null;
          const status = String(fbCli.ATIVO || "S").toUpperCase() === "N" ? "inativo" : "ativo";

          await connection.query(
            `INSERT INTO Clientes (
               id, nome, telefone, email, cpf, dataCadastro, cep, logradouro, numeroEnd, complemento,
               bairro, cidade, estado, dataNascimento, statusFinanceiro, status, embarcacoes
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'em_dia', ?, '[]')`,
            [
              localClientId,
              String(fbCli.NOME || "").trim(),
              telefone || null,
              String(fbCli.EMAIL || "").trim() || null,
              String(fbCli.CPFCNPJ || "").trim() || null,
              dataCadastro,
              String(fbCli.CEP || "").trim() || null,
              String(fbCli.ENDERECO || "").trim() || null,
              String(fbCli.NUMERO || "").trim() || null,
              String(fbCli.COMPLEMENTO || "").trim() || null,
              String(fbCli.BAIRRO || "").trim() || null,
              String(fbCli.CIDADE || "").trim() || null,
              String(fbCli.UF || "").trim() || null,
              dataNascimento,
              status,
            ]
          );

          localClientObj = {
            id: localClientId,
            nome: String(fbCli.NOME || "").trim(),
            cpf: String(fbCli.CPFCNPJ || "").trim(),
            embarcacaoId: null,
            embarcacoes: [],
          };
          existingById.set(localClientId, localClientObj);
          if (cpfDigits.length >= 11) existingByCpf.set(cpfDigits, localClientObj);
          importedCount++;
        }
      }

      affectedClientIds.add(localClientId);

      // Vincular empresa sem apagar vínculos pré-existentes (preserva Ambas!)
      await connection.query(
        "INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES (?, ?)",
        [localClientId, targetTag]
      );

      // Registrar mapeamento GempCadastrosMap
      await connection.query(
        `INSERT INTO GempCadastrosMap (entidade, origemEmpresa, gempCodigo, localId, gempCodigoStr, gempNomeOriginal, updatedAt)
         VALUES ('CLIENTE', ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE localId=VALUES(localId), gempCodigoStr=VALUES(gempCodigoStr), gempNomeOriginal=VALUES(gempNomeOriginal), updatedAt=VALUES(updatedAt)`,
        [empKey, Number(reqItem.gempCodigo), localClientId, String(fbCli.CPFCNPJ || reqItem.gempCodigo).slice(0, 50), String(fbCli.NOME || "").slice(0, 255), nowIso]
      );

      // Importar embarcações vinculadas se solicitado
      const createdBoatIds: string[] = [];
      if (reqItem.importBoats !== false) {
        const cliEmbs = fbEmbsByCli.get(Number(reqItem.gempCodigo)) || [];
        const selectedCodes = Array.isArray(reqItem.selectedBoatCodes) && reqItem.selectedBoatCodes.length > 0
          ? new Set(reqItem.selectedBoatCodes.map(Number))
          : null;

        for (const emb of cliEmbs) {
          if (selectedCodes && !selectedCodes.has(Number(emb.CODIGO))) continue;
          const nomeEmb = String(emb.NOME_EMBARCACAO || "").trim() || `Embarcação #${emb.CODIGO}`;
          const insc = String(emb.INSCRICAO_EMBARCACAO || "").trim();
          const existingBoat =
            (insc ? existingBoatsByInsc.get(normalizeName(insc)) : null) ||
            existingBoatsByName.get(normalizeName(nomeEmb)) ||
            null;

          let boatId: string;
          if (existingBoat) {
            boatId = existingBoat.id;
            if (!existingBoat.donos.includes(localClientId)) {
              existingBoat.donos.push(localClientId);
              await connection.query("UPDATE Embarcacoes SET donos = ? WHERE id = ?", [
                JSON.stringify(existingBoat.donos),
                boatId,
              ]);
            }
            await connection.query(
              "INSERT IGNORE INTO EmbarcacaoEmpresas (embarcacaoId, empresa) VALUES (?, ?)",
              [boatId, targetTag]
            );
          } else {
            boatId = `boat_gemp_${prefix}_${emb.CODIGO}`.slice(0, 50);
            const textType = normalizeName(`${emb.TAM_EMBARCACAO} ${emb.MODELO_EMBARCACAO} ${nomeEmb}`);
            const tipo = textType.includes("JET") || textType.includes("SEADOO") || textType.includes("SEA DOO") ? "jet" : "lancha";
            const anoNum = parseInt(String(emb.ANO_EMBARCACAO || "").replace(/\D/g, ""), 10);

            await connection.query(
              `INSERT INTO Embarcacoes (id, tipo, nome, modelo, fabricante, ano, inscricao, donos)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE donos = VALUES(donos)`,
              [
                boatId,
                tipo,
                nomeEmb,
                String(emb.MODELO_EMBARCACAO || "").trim() || null,
                String(emb.FABRICANTE_EMBARCACAO || "").trim() || null,
                !isNaN(anoNum) && anoNum > 1900 ? anoNum : null,
                insc || null,
                JSON.stringify([localClientId]),
              ]
            );
            await connection.query(
              "INSERT IGNORE INTO EmbarcacaoEmpresas (embarcacaoId, empresa) VALUES (?, ?)",
              [boatId, targetTag]
            );
            const newBoatObj = { id: boatId, nome: nomeEmb, inscricao: insc, donos: [localClientId] };
            existingBoatsByName.set(normalizeName(nomeEmb), newBoatObj);
            if (insc) existingBoatsByInsc.set(normalizeName(insc), newBoatObj);
            boatsCreated++;
          }

          createdBoatIds.push(boatId);
          // Preservar todas as embarcações existentes do cliente e adicionar esta se ainda não constar
          const alreadyHas = localClientObj.embarcacoes.some((x: any) => x?.embarcacaoId === boatId);
          if (!alreadyHas) {
            localClientObj.embarcacoes.push({
              embarcacaoId: boatId,
              cota: targetTag === "MARINA" ? "Particular" : "Cota",
              plano: "normal",
            });
          }
        }

        if (createdBoatIds.length > 0) {
          const primaryBoat = localClientObj.embarcacaoId || createdBoatIds[0];
          localClientObj.embarcacaoId = primaryBoat;
          await connection.query(
            "UPDATE Clientes SET embarcacaoId = ?, embarcacoes = ? WHERE id = ?",
            [primaryBoat, JSON.stringify(localClientObj.embarcacoes), localClientId]
          );
        }
      }

      // Auto-vincular transações GEMP já importadas deste cliente
      const [updTxRes]: any = await connection.query(
        `UPDATE TransacoesFinanceiras
         SET clienteId = ?
         WHERE origem_empresa = ?
           AND (clienteId IS NULL OR clienteId = '')
           AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.gempClienteId')) = ?`,
        [localClientId, empKey, String(reqItem.gempCodigo)]
      );
      txLinked += Number(updTxRes?.affectedRows || 0);

      if (createdBoatIds.length === 1) {
        await connection.query(
          `UPDATE TransacoesFinanceiras
           SET embarcacaoId = ?
           WHERE origem_empresa = ?
             AND clienteId = ?
             AND (embarcacaoId IS NULL OR embarcacaoId = '')`,
          [createdBoatIds[0], empKey, localClientId]
        );
      }
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  if (affectedClientIds.size > 0) {
    await syncMultipleClientsFinancialStatus(Array.from(affectedClientIds));
  }
  invalidateDbCache();

  return {
    success: true,
    importedCount,
    linkedCount,
    boatsCreated,
    txLinked,
  };
}

// =========================================================================
// ESCRITA BIDIRECIONAL NO GEMP (ENVIO DE LANÇAMENTOS DO SISTEMA AO FIREBIRD)
// =========================================================================

function executeFirebirdReadWrite<T>(
  config: GempDbConfig,
  fn: (query: (sql: string, params?: any[]) => Promise<any[]>) => Promise<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const options: any = {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      lowercase_keys: false,
      encoding: "WIN1252",
      timeout: 25000,
    };

    Firebird.attach(options, (err: any, db: any) => {
      if (err) {
        return reject(new Error(`Falha ao conectar no Firebird (${config.label}): ${err.message || err}`));
      }

      db.transaction(Firebird.ISOLATION_READ_COMMITTED, async (txErr: any, transaction: any) => {
        if (txErr) {
          try { db.detach(); } catch {}
          return reject(new Error(`Falha ao iniciar transação R/W (${config.label}): ${txErr.message || txErr}`));
        }

        const runQuery = (sql: string, params: any[] = []): Promise<any[]> =>
          new Promise((qRes, qRej) => {
            transaction.query(sql, params, (qErr: any, result: any[]) => {
              if (qErr) return qRej(qErr);
              qRes(result || []);
            });
          });

        try {
          const out = await fn(runQuery);
          transaction.commit((cErr: any) => {
            try { db.detach(); } catch {}
            if (cErr) return reject(new Error(`Erro ao commitar no Firebird (${config.label}): ${cErr.message || cErr}`));
            resolve(out);
          });
        } catch (execErr: any) {
          transaction.rollback(() => {
            try { db.detach(); } catch {}
            reject(execErr);
          });
        }
      });
    });
  });
}

function sanitizeGempString(val: string | null | undefined, maxLen: number): string {
  if (!val) return "";
  const cleaned = String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/[^\x20-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLen);
}

async function allocateSafeFirebirdId(
  runQuery: (sql: string, params?: any[]) => Promise<any[]>,
  generatorName: string,
  tableName: string,
  pkCol: string
): Promise<number> {
  const [genRows, maxRows] = await Promise.all([
    runQuery(`SELECT GEN_ID(${generatorName}, 1) AS G FROM RDB$DATABASE`),
    runQuery(`SELECT COALESCE(MAX(${pkCol}), 0) AS M FROM ${tableName}`),
  ]);
  let nextVal = Number(genRows[0]?.G || 1);
  const currentMax = Number(maxRows[0]?.M || 0);
  if (nextVal <= currentMax) {
    const delta = currentMax - nextVal + 1;
    const adjRows = await runQuery(`SELECT GEN_ID(${generatorName}, ${delta}) AS G FROM RDB$DATABASE`);
    nextVal = Number(adjRows[0]?.G || currentMax + 1);
  }
  return nextVal;
}

function mapMetodoPagamentoToGempTipo(metodo?: string | null, tipoDoc?: string | null): string {
  if (tipoDoc && tipoDoc.trim().length >= 2) {
    return tipoDoc.trim().toUpperCase().slice(0, 2);
  }
  const m = normalizeName(metodo);
  if (m.includes("PIX")) return "PX";
  if (m.includes("DINHEIRO")) return "DN";
  if (m.includes("DEBITO")) return "CD";
  if (m.includes("CARTAO")) return "CT";
  if (m.includes("TRANSFER")) return "TR";
  if (m.includes("CHEQUE")) return "CH";
  if (m.includes("DUPLICATA")) return "DP";
  return "BL";
}

export interface PushGempResultItem {
  transacaoId: string;
  status: "sent" | "skipped" | "error";
  gempId?: number;
  empresaKey?: GempEmpresaKey;
  message?: string;
}

export async function pushTransacoesToGemp(transacaoIds: string[], operadorNome?: string) {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");

  const uniqueIds = Array.from(new Set((transacaoIds || []).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { success: true, sent: 0, skipped: 0, failed: 0, results: [] as PushGempResultItem[] };
  }

  const [txRows]: any = await pool.query(
    "SELECT * FROM TransacoesFinanceiras WHERE id IN (?)",
    [uniqueIds]
  );
  const txList = (txRows || []) as any[];
  const configs = getGempConfigs();

  const [
    [clienteRows],
    [fornRows],
    [boatRows],
    [contaRows],
    [mapRows],
  ]: any = await Promise.all([
    pool.query("SELECT * FROM Clientes"),
    pool.query("SELECT * FROM Fornecedores"),
    pool.query("SELECT id, nome, numero, modelo FROM Embarcacoes"),
    pool.query("SELECT id, nome, banco, agencia, conta, codBancoFebraban, gempBancoId FROM ContasBancarias"),
    pool.query("SELECT entidade, origemEmpresa, gempCodigo, localId FROM GempCadastrosMap").catch(() => [[]]),
  ]);

  const clienteById = new Map<string, any>();
  for (const c of clienteRows || []) clienteById.set(c.id, c);

  const fornById = new Map<string, any>();
  for (const f of fornRows || []) fornById.set(f.id, f);

  const boatById = new Map<string, any>();
  for (const b of boatRows || []) boatById.set(b.id, b);

  const contaById = new Map<string, any>();
  for (const cb of contaRows || []) contaById.set(cb.id, cb);

  // Lookup reverso: entidade_origemEmpresa_localId -> gempCodigo
  const reverseMap = new Map<string, number>();
  for (const m of mapRows || []) {
    const k = `${m.entidade}_${m.origemEmpresa}_${m.localId}`;
    if (!reverseMap.has(k)) reverseMap.set(k, Number(m.gempCodigo));
  }

  const results: PushGempResultItem[] = [];
  const byEmp = new Map<GempEmpresaKey, any[]>();

  for (const tx of txList) {
    let meta: any = tx.metadata;
    if (typeof meta === "string") {
      try { meta = JSON.parse(meta); } catch { meta = {}; }
    }
    if (!meta || typeof meta !== "object") meta = {};
    tx.metadata = meta;

    if (
      String(tx.conferenciaStatus || "").toLowerCase() === "pendente" ||
      String(tx.conferenciaStatus || "").toLowerCase() === "rejeitado" ||
      String(tx.status || "").toLowerCase() === "aguardando_aprovacao" ||
      String(meta?.conferencia?.status || "").toLowerCase() === "pendente"
    ) {
      results.push({
        transacaoId: tx.id,
        status: "skipped",
        message: "Lançamento aguardando conferência/aprovação do administrador antes do envio ao GEMP.",
      });
      continue;
    }

    if (String(tx.id).startsWith("gemp_") || meta.gempId) {
      results.push({
        transacaoId: tx.id,
        status: "skipped",
        gempId: meta.gempId ? Number(meta.gempId) : undefined,
        message: "Lançamento já possui vínculo com o ERP GEMP.",
      });
      continue;
    }

    const empKey = resolveGempEmpresaKeyFromSistema(tx.empresa);
    if (!empKey) {
      results.push({
        transacaoId: tx.id,
        status: "error",
        message: `Empresa "${tx.empresa}" não mapeada para uma base GEMP.`,
      });
      continue;
    }

    if (!byEmp.has(empKey)) byEmp.set(empKey, []);
    byEmp.get(empKey)!.push(tx);
  }

  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  for (const [empKey, empTxs] of byEmp.entries()) {
    const cfg = configs[empKey];
    const doc1ByGroup = new Map<string, number>();

    try {
      await executeFirebirdReadWrite(cfg, async (runQuery) => {
        for (const tx of empTxs) {
          const tipoTx = tx.tipo === "despesa" ? "despesa" : "receita";
          const valor = Number(tx.valor || 0);
          const valorOrig = Number(tx.valorOriginal ?? valor);
          const valorDesc = Number(tx.valorDesconto || 0);
          const valorJuros = Number(tx.valorJuros || 0);
          const isPaid = String(tx.status || "").toLowerCase() === "pago";
          const valorPag = isPaid ? Number(tx.valorPago || valor) : 0;
          const diferenca = isPaid ? 0 : Math.max(0, Number((valor - valorPag).toFixed(2)));
          const sit = isPaid ? "Q" : "A";
          const dataEmis = formatDateISO(tx.dataEmissao || tx.createdAt) || todayStr;
          const dataVenc = formatDateISO(tx.dataVencimento) || todayStr;
          const dataPag = isPaid ? (formatDateISO(tx.dataPagamento) || dataVenc) : null;
          const prc = Math.max(1, Number(tx.numeroParcela || 1));
          const totParc = Math.max(prc, Number(tx.totalParcelas || 1));
          const tipoDoc2 = mapMetodoPagamentoToGempTipo(tx.metodoPagamento, tx.tipoDocumento);

          let codPlano = tx.planoContasId ? (reverseMap.get(`PLANO_${empKey}_${tx.planoContasId}`) || 0) : 0;
          if (!codPlano && tipoTx === "receita") {
            const normCat = normalizeName(tx.categoria);
            if (normCat.includes("TAXA")) codPlano = 5;
            else if (empKey === "MARINA" && normCat.includes("ABAST")) codPlano = 170;
            else if (empKey === "MARINA" && normCat.includes("DESCIDA")) codPlano = 172;
          }

          const contaLocal = tx.contaBancariaId ? contaById.get(tx.contaBancariaId) : null;
          const codBanco = tx.contaBancariaId
            ? (reverseMap.get(`BANCO_${empKey}_${tx.contaBancariaId}`) || Number(contaLocal?.gempBancoId || 0) || 0)
            : 0;
          const codCc = tx.centroCustoId ? (reverseMap.get(`CENTRO_CUSTO_${empKey}_${tx.centroCustoId}`) || 0) : 0;
          const febrabanStr = contaLocal?.codBancoFebraban ? String(contaLocal.codBancoFebraban).replace(/\D/g, "") : "";
          const agStr = contaLocal?.agencia ? String(contaLocal.agencia).split("-")[0].trim() : "";
          const ccStr = contaLocal?.conta ? String(contaLocal.conta).replace(/-/g, "").trim() : "";
          const nomeBancoStr = contaLocal?.banco || contaLocal?.nome || "";

          if (tipoTx === "receita") {
            if (!tx.clienteId) {
              results.push({
                transacaoId: tx.id,
                status: "error",
                empresaKey: empKey,
                message: "Receita sem cliente vinculado. Selecione um cliente antes de enviar ao GEMP.",
              });
              continue;
            }
            const cli = clienteById.get(tx.clienteId);
            if (!cli) {
              results.push({
                transacaoId: tx.id,
                status: "error",
                empresaKey: empKey,
                message: "Cliente vinculado não encontrado no cadastro local.",
              });
              continue;
            }

            // Resolver CODCLIENTE no Firebird
            let codClienteFb = reverseMap.get(`CLIENTE_${empKey}_${cli.id}`) || 0;
            if (!codClienteFb) {
              const cliCpfDigits = onlyDigits(cli.cpf);
              if (cliCpfDigits.length >= 11) {
                const fbByCpf = await runQuery(
                  `SELECT FIRST 1 CODIGO, TRIM(COALESCE(CPFCNPJ, '')) AS CPFCNPJ FROM CLIENTE WHERE REPLACE(REPLACE(REPLACE(CPFCNPJ, '.', ''), '-', ''), '/', '') = ?`,
                  [cliCpfDigits]
                );
                if (fbByCpf.length > 0) codClienteFb = Number(fbByCpf[0].CODIGO);
              }
              if (!codClienteFb && cli.nome) {
                const fbByName = await runQuery(
                  `SELECT FIRST 1 CODIGO FROM CLIENTE WHERE UPPER(TRIM(NOME)) = ?`,
                  [sanitizeGempString(normalizeName(cli.nome), 60)]
                );
                if (fbByName.length > 0) codClienteFb = Number(fbByName[0].CODIGO);
              }
              if (!codClienteFb) {
                codClienteFb = await allocateSafeFirebirdId(runQuery, "CODIGO_CLIENTE", "CLIENTE", "CODIGO");
                await runQuery(
                  `INSERT INTO CLIENTE (
                     CODIGO, NOME, CPFCNPJ, CELULAR, FONE1, EMAIL, ENDERECO, NUMERO, COMPLEMENTO,
                     BAIRRO, CIDADE, UF, CEP, ATIVO, ID_EMPRESA, OPERADOR
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'S', 1, ?)`,
                  [
                    codClienteFb,
                    sanitizeGempString(cli.nome, 60),
                    sanitizeGempString(cli.cpf, 19) || null,
                    sanitizeGempString(cli.telefone, 14) || null,
                    sanitizeGempString(cli.telefone, 15) || null,
                    sanitizeGempString(cli.email, 55) || null,
                    sanitizeGempString(cli.logradouro, 50) || null,
                    sanitizeGempString(cli.numeroEnd, 10) || null,
                    sanitizeGempString(cli.complemento, 30) || null,
                    sanitizeGempString(cli.bairro, 40) || null,
                    sanitizeGempString(cli.cidade, 30) || null,
                    sanitizeGempString(cli.estado, 2).toUpperCase() || null,
                    sanitizeGempString(cli.cep, 10) || null,
                    sanitizeGempString(operadorNome || "SISTEMA", 50),
                  ]
                );
              }
              reverseMap.set(`CLIENTE_${empKey}_${cli.id}`, codClienteFb);
              await pool.query(
                `INSERT INTO GempCadastrosMap (entidade, origemEmpresa, gempCodigo, localId, gempCodigoStr, gempNomeOriginal, updatedAt)
                 VALUES ('CLIENTE', ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE localId=VALUES(localId), updatedAt=VALUES(updatedAt)`,
                [empKey, codClienteFb, cli.id, sanitizeGempString(cli.cpf || String(codClienteFb), 50), sanitizeGempString(cli.nome, 255), nowIso]
              );
            }

            const codRec = await allocateSafeFirebirdId(runQuery, "CODIGO_RECEBER", "RECEBER", "CODREC");
            let doc1 = 0;
            const grpKey = tx.grupoParcelamentoId ? String(tx.grupoParcelamentoId) : "";
            if (grpKey && doc1ByGroup.has(grpKey)) {
              doc1 = doc1ByGroup.get(grpKey)!;
            } else {
              const docRows = await runQuery(`SELECT GEN_ID(GEN_SEQ_RECEBER_DOC_AVULSO, 1) AS D FROM RDB$DATABASE`);
              doc1 = Number(docRows[0]?.D || codRec);
              if (grpKey) doc1ByGroup.set(grpKey, doc1);
            }

            const boat = tx.embarcacaoId ? boatById.get(tx.embarcacaoId) : null;
            const rawDesc = String(tx.descricao || tx.categoria || "Lançamento Sistema").trim();
            const descWithBoat =
              boat && !normalizeName(rawDesc).includes(normalizeName(boat.nome))
                ? `${rawDesc} - ${boat.nome}`
                : rawDesc;
            const blObs = totParc > 1 ? `Ref a Parcela ${prc}/${totParc}` : "";

            await runQuery(
              `INSERT INTO RECEBER (
                 CODREC, TIPO, DOC, DOC1, PRC, VALOR, VALORDESC, VALORREAL, VALORPAG, DIFERENCA,
                 SIT, CODCLIENTE, CODVENDEDOR, VEND, DESCRICAO, BL_OBS, JUROS,
                 DATAEMIS, DATAVENC, DTPAG, CODPLANO, CODBANCO, ID_CC,
                 BANCO, AGENCIA, CONTA, NOMEBANCO, CAIXA, IDCAIXA, ID_EMPRESA, OPERADOR, BL_VALOR_ORIGINAL
               ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?)`,
              [
                codRec,
                tipoDoc2,
                doc1,
                prc,
                valor,
                valorDesc,
                valorOrig,
                valorPag,
                diferenca,
                sit,
                codClienteFb,
                sanitizeGempString(descWithBoat, 60),
                sanitizeGempString(blObs, 100) || null,
                valorJuros,
                dataEmis,
                dataVenc,
                dataPag,
                codPlano || null,
                codBanco || null,
                codCc || null,
                febrabanStr ? sanitizeGempString(febrabanStr.padStart(3, "0"), 4) : null,
                agStr ? sanitizeGempString(agStr, 6) : null,
                ccStr ? sanitizeGempString(ccStr, 12) : null,
                nomeBancoStr ? sanitizeGempString(nomeBancoStr, 25) : null,
                sanitizeGempString(operadorNome || tx.operador || "SISTEMA", 40),
                valorOrig,
              ]
            );

            const newMeta = {
              ...tx.metadata,
              gempId: codRec,
              gempTipo: "RECEBER",
              gempEmpresaKey: empKey,
              gempClienteId: codClienteFb,
              gempPushedFromSystem: true,
              gempPushedAt: nowIso,
            };
            delete newMeta.sendToGempRequested;

            await pool.query(
              "UPDATE TransacoesFinanceiras SET origem_empresa = ?, metadata = ? WHERE id = ?",
              [empKey, JSON.stringify(newMeta), tx.id]
            );

            results.push({
              transacaoId: tx.id,
              status: "sent",
              gempId: codRec,
              empresaKey: empKey,
              message: `Enviado ao GEMP (${cfg.empresaSistema}) - RECEBER #${codRec}`,
            });
          } else {
            // DESPESA -> PAGAR
            if (!tx.fornecedorId) {
              results.push({
                transacaoId: tx.id,
                status: "error",
                empresaKey: empKey,
                message: "Despesa sem fornecedor vinculado. Selecione um fornecedor antes de enviar ao GEMP.",
              });
              continue;
            }
            const forn = fornById.get(tx.fornecedorId);
            if (!forn) {
              results.push({
                transacaoId: tx.id,
                status: "error",
                empresaKey: empKey,
                message: "Fornecedor vinculado não encontrado no cadastro local.",
              });
              continue;
            }

            let codFornFb = reverseMap.get(`FORNECEDOR_${empKey}_${forn.id}`) || 0;
            if (!codFornFb) {
              const fornDigits = onlyDigits(forn.cnpjCpf);
              if (fornDigits.length >= 11) {
                const fbFornByDoc = await runQuery(
                  `SELECT FIRST 1 CODIGO FROM FORNECEDOR WHERE REPLACE(REPLACE(REPLACE(CNPJ, '.', ''), '-', ''), '/', '') = ?`,
                  [fornDigits]
                );
                if (fbFornByDoc.length > 0) codFornFb = Number(fbFornByDoc[0].CODIGO);
              }
              if (!codFornFb) {
                const fName = sanitizeGempString(normalizeName(forn.nomeFantasia || forn.razaoSocial), 60);
                if (fName) {
                  const fbFornByName = await runQuery(
                    `SELECT FIRST 1 CODIGO FROM FORNECEDOR WHERE UPPER(TRIM(NOME)) = ?`,
                    [fName]
                  );
                  if (fbFornByName.length > 0) codFornFb = Number(fbFornByName[0].CODIGO);
                }
              }
            }
            if (!codFornFb) {
              results.push({
                transacaoId: tx.id,
                status: "error",
                empresaKey: empKey,
                message: `Fornecedor "${forn.nomeFantasia || forn.razaoSocial}" não encontrado no GEMP (${cfg.empresaSistema}). Sincronize a estrutura GEMP ou selecione um fornecedor sincronizado.`,
              });
              continue;
            }

            const codPag = await allocateSafeFirebirdId(runQuery, "CODIGO_PAGAR", "PAGAR", "CODPAG");
            const docRows = await runQuery(`SELECT GEN_ID(GEN_SEQ_PAGAR_DOC_AVULSO, 1) AS D FROM RDB$DATABASE`);
            const docNum = Number(docRows[0]?.D || codPag);
            const bancoInt = febrabanStr && /^\d+$/.test(febrabanStr) ? parseInt(febrabanStr, 10) : null;

            await runQuery(
              `INSERT INTO PAGAR (
                 CODPAG, TIPO, DOC, PRC, VALOR, VALORDESC, VALORPAG, DIFERENCA,
                 SIT, JUROS, DATAEMIS, DATAVENC, DTPAG, CODFORN, DESCRICAO,
                 CODPLANO, CODBANCO, ID_CC, BANCO, AGENCIA, CONTA, NOMEBANCO,
                 CAIXA, IDCAIXA, ID_EMPRESA, NEGOCIADO, OPERADOR
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 0, ?)`,
              [
                codPag,
                tipoDoc2,
                docNum,
                prc,
                valor,
                valorDesc,
                valorPag,
                diferenca,
                sit,
                valorJuros,
                dataEmis,
                dataVenc,
                dataPag,
                codFornFb,
                sanitizeGempString(tx.descricao || tx.categoria || "Despesa Sistema", 60),
                codPlano || null,
                codBanco || null,
                codCc || null,
                bancoInt,
                agStr ? sanitizeGempString(agStr, 4) : null,
                ccStr ? sanitizeGempString(ccStr, 12) : null,
                nomeBancoStr ? sanitizeGempString(nomeBancoStr, 25) : null,
                sanitizeGempString(operadorNome || tx.operador || "SISTEMA", 30),
              ]
            );

            const newMeta = {
              ...tx.metadata,
              gempId: codPag,
              gempTipo: "PAGAR",
              gempEmpresaKey: empKey,
              gempFornecedorId: codFornFb,
              gempPushedFromSystem: true,
              gempPushedAt: nowIso,
            };
            delete newMeta.sendToGempRequested;

            await pool.query(
              "UPDATE TransacoesFinanceiras SET origem_empresa = ?, metadata = ? WHERE id = ?",
              [empKey, JSON.stringify(newMeta), tx.id]
            );

            results.push({
              transacaoId: tx.id,
              status: "sent",
              gempId: codPag,
              empresaKey: empKey,
              message: `Enviado ao GEMP (${cfg.empresaSistema}) - PAGAR #${codPag}`,
            });
          }
        }
      });
    } catch (empErr: any) {
      for (const tx of empTxs) {
        if (!results.some((r) => r.transacaoId === tx.id)) {
          results.push({
            transacaoId: tx.id,
            status: "error",
            empresaKey: empKey,
            message: empErr?.message || String(empErr),
          });
        }
      }
    }
  }

  invalidateDbCache();
  return {
    success: results.every((r) => r.status !== "error"),
    sent: results.filter((r) => r.status === "sent").length,
    skipped: results.filter((r) => r.status === "skipped").length,
    failed: results.filter((r) => r.status === "error").length,
    results,
  };
}
