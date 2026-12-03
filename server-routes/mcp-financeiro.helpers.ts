export type QueryReadOnlyFn = <T = any>(sql: string, params?: any[]) => Promise<T[]>;

export const CLOSED_FINANCE_STATUSES = [
  "pago",
  "realizado",
  "cancelado",
  "estornado",
  "negociado",
] as const;

export const PAID_FINANCE_STATUSES = ["pago", "realizado"] as const;

export function getTodayBrasilia(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function safeJsonParse<T = any>(val: any, fallback: T): T {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "object") return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

export function enforceLimit(limit?: unknown, max = 50, def = 20): number {
  const num = Number(limit);
  if (!num || isNaN(num) || num <= 0) return def;
  return Math.min(Math.floor(num), max);
}

export function maskCpfOrKeepCnpj(doc?: string | null): string | undefined {
  if (!doc) return undefined;
  const cleaned = String(doc).replace(/\D/g, "");
  if (cleaned.length === 11) {
    return `***.***.${cleaned.substring(6, 9)}-${cleaned.substring(9, 11)}`;
  }
  if (cleaned.length === 14) {
    return String(doc).trim(); // CNPJ de pessoa jurídica não é dado pessoal LGPD
  }
  return cleaned ? "***.***.***-**" : undefined;
}

export function maskPhone(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  const cleaned = String(phone).replace(/\D/g, "");
  if (cleaned.length < 8) return "****-****";
  return `(XX) X****-${cleaned.slice(-4)}`;
}

export function normalizeDueYmd(raw: any): string {
  if (!raw) return "";
  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? "" : raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  const iso = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return "";
}

function diffDaysYmd(olderYmd: string, newerYmd: string): number {
  if (!olderYmd || !newerYmd || olderYmd >= newerYmd) return 0;
  const t1 = Date.parse(`${olderYmd}T00:00:00Z`);
  const t2 = Date.parse(`${newerYmd}T00:00:00Z`);
  if (isNaN(t1) || isNaN(t2)) return 0;
  return Math.max(0, Math.floor((t2 - t1) / 86_400_000));
}

export function roundMoney(val: any): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(2));
}

export function normalizeRelationEmpresa(empresa?: string | null): string | undefined {
  if (!empresa) return undefined;
  const clean = String(empresa).trim();
  if (!clean || clean.toLowerCase() === "todos" || clean.toLowerCase() === "todas" || clean.toLowerCase() === "all") {
    return undefined;
  }
  const low = clean.toLowerCase();
  if (low === "vale" || low === "vale administradora" || low === "vale_administradora") return "VALE";
  if (low === "mexicano") return "MEXICANO";
  if (low === "marina" || low === "marina velho chico") return "MARINA";
  return clean;
}

export function buildFinanceEmpresaFilter(
  empresa?: string | null,
  col = "t.empresa"
): { clause: string | null; params: any[] } {
  if (!empresa) return { clause: null, params: [] };
  const clean = String(empresa).trim();
  const low = clean.toLowerCase();
  if (!clean || low === "todos" || low === "todas" || low === "all") {
    return { clause: null, params: [] };
  }
  if (low === "vale" || low === "vale administradora" || low === "vale_administradora") {
    return { clause: `(${col} IN ('Vale Administradora', 'VALE', 'VALE_ADMINISTRADORA'))`, params: [] };
  }
  if (low === "mexicano") {
    return { clause: `(${col} IN ('Mexicano', 'MEXICANO') OR ${col} IS NULL OR ${col} = '')`, params: [] };
  }
  if (low === "marina" || low === "marina velho chico") {
    return { clause: `(${col} IN ('Marina', 'Marina Velho Chico', 'MARINA'))`, params: [] };
  }
  return { clause: `${col} = ?`, params: [clean] };
}

export function buildFinanceStatusFilter(
  status?: string | null,
  todayStr: string = getTodayBrasilia(),
  colPrefix = "t"
): { clause: string | null; params: any[] } {
  if (!status) return { clause: null, params: [] };
  const low = String(status).trim().toLowerCase();
  if (!low || low === "todos" || low === "todas" || low === "all") {
    return { clause: null, params: [] };
  }
  if (low === "pago" || low === "realizado") {
    return { clause: `${colPrefix}.status IN ('pago', 'realizado')`, params: [] };
  }
  if (low === "vencido" || low === "atrasado" || low === "em_atraso") {
    return {
      clause: `(${colPrefix}.status IN ('vencido', 'atrasado') OR (${colPrefix}.status IN ('lancado', 'pendente') AND ${colPrefix}.dataVencimento < ?))`,
      params: [todayStr],
    };
  }
  if (low === "a_vencer") {
    return {
      clause: `(${colPrefix}.status IN ('lancado', 'pendente') AND ${colPrefix}.dataVencimento >= ?)`,
      params: [todayStr],
    };
  }
  if (low === "em_aberto" || low === "aberto" || low === "pendente") {
    return {
      clause: `${colPrefix}.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')`,
      params: [],
    };
  }
  if (low === "lancado") {
    return { clause: `${colPrefix}.status IN ('lancado', 'pendente')`, params: [] };
  }
  return { clause: `${colPrefix}.status = ?`, params: [low] };
}

export function getEffectiveTransactionOpenAmount(tx: any): number {
  if (!tx) return 0;
  const st = String(tx.status || "").toLowerCase().trim();
  if ((CLOSED_FINANCE_STATUSES as readonly string[]).includes(st)) return 0;
  if (
    tx.valorSaldo !== null &&
    tx.valorSaldo !== undefined &&
    Number(tx.valorSaldo) > 0 &&
    Number(tx.valorPago || 0) > 0
  ) {
    return roundMoney(tx.valorSaldo);
  }
  return roundMoney(tx.valor || 0);
}

export function sanitizeTransactionMetadata(rawMeta: any): Record<string, any> | undefined {
  const meta = safeJsonParse<Record<string, any> | null>(rawMeta, null);
  if (!meta || typeof meta !== "object") return undefined;

  const cleaned: Record<string, any> = { ...meta };
  if (cleaned.gempClienteCpfCnpj) {
    cleaned.gempClienteCpfCnpj = maskCpfOrKeepCnpj(cleaned.gempClienteCpfCnpj);
  }
  if (cleaned.gempClienteTelefone) {
    cleaned.gempClienteTelefone = maskPhone(cleaned.gempClienteTelefone);
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function sanitizeTransactionDetailed(tx: any, todayStr: string = getTodayBrasilia()) {
  if (!tx) return null;

  const meta = sanitizeTransactionMetadata(tx.metadata);
  const rawStatus = String(tx.status || "").toLowerCase().trim() || "lancado";
  const isClosed = (CLOSED_FINANCE_STATUSES as readonly string[]).includes(rawStatus);
  const dueYmd = normalizeDueYmd(tx.dataVencimento);
  const isOverdue = !isClosed && (rawStatus === "vencido" || rawStatus === "atrasado" || Boolean(dueYmd && dueYmd < todayStr));
  const statusEfetivo = isOverdue ? "vencido" : rawStatus;
  const diasAtraso = isOverdue && dueYmd ? diffDaysYmd(dueYmd, todayStr) : 0;

  return {
    id: tx.id,
    tipo: tx.tipo,
    status: rawStatus,
    statusEfetivo,
    diasAtraso,
    empresa: tx.empresa || "Marina",
    origemEmpresa: tx.origem_empresa || undefined,
    categoria: tx.categoria,
    descricao: tx.descricao || "",
    valor: roundMoney(tx.valor),
    valorOriginal: tx.valorOriginal !== null && tx.valorOriginal !== undefined ? roundMoney(tx.valorOriginal) : undefined,
    valorDesconto: roundMoney(tx.valorDesconto || 0),
    valorJuros: roundMoney(tx.valorJuros || 0),
    valorMulta: roundMoney(tx.valorMulta || 0),
    valorPago: roundMoney(tx.valorPago || 0),
    valorSaldo: tx.valorSaldo !== null && tx.valorSaldo !== undefined ? roundMoney(tx.valorSaldo) : undefined,
    valorEmAbertoEfetivo: getEffectiveTransactionOpenAmount(tx),
    taxaGateway: roundMoney(tx.taxaGateway || 0),
    valorLiquido: tx.valorLiquido !== null && tx.valorLiquido !== undefined ? roundMoney(tx.valorLiquido) : undefined,
    dataEmissao: tx.dataEmissao || undefined,
    dataVencimento: tx.dataVencimento,
    dataPagamento: tx.dataPagamento || null,
    createdAt: tx.createdAt || undefined,
    metodoPagamento: tx.metodoPagamento || undefined,
    tipoDocumento: tx.tipoDocumento || undefined,
    origemPagamento: tx.origemPagamento || undefined,
    operador: tx.operador || undefined,
    comprovante: tx.comprovante || undefined,
    notificacaoEnviada: Boolean(tx.notificacaoEnviada),
    asaasPaymentId: tx.asaasPaymentId || undefined,
    asaasPaymentUrl: tx.asaasPaymentUrl || undefined,
    asaasBatchId: tx.asaasBatchId || undefined,
    gempConciliacaoStatus: tx.gempConciliacaoStatus || undefined,
    grupoParcelamentoId: tx.grupoParcelamentoId || undefined,
    numeroParcela: Number(tx.numeroParcela) || 1,
    totalParcelas: Number(tx.totalParcelas) || 1,
    clienteId: tx.clienteId || null,
    clienteNome: tx.clienteNome || meta?.gempClienteNome || undefined,
    embarcacaoId: tx.embarcacaoId || null,
    embarcacaoNome: tx.embarcacaoNome || undefined,
    reservaId: tx.reservaId || undefined,
    fornecedorId: tx.fornecedorId || null,
    fornecedorNome: tx.fornecedorNome || meta?.gempFornecedorNome || undefined,
    contaBancariaId: tx.contaBancariaId || undefined,
    contaBancariaNome: tx.contaBancariaNome || undefined,
    contaBancariaBanco: tx.contaBancariaBanco || undefined,
    planoContasId: tx.planoContasId || undefined,
    planoContasCodigo: tx.planoContasCodigo || undefined,
    planoContasDescricao: tx.planoContasDescricao || undefined,
    centroCustoId: tx.centroCustoId || undefined,
    centroCustoNome: tx.centroCustoNome || undefined,
    metadata: meta,
  };
}

export const FULL_TX_SELECT_FROM = `
  SELECT t.*,
    c.nome AS clienteNome,
    e.nome AS embarcacaoNome,
    f.nomeFantasia AS fornecedorNome,
    cb.nome AS contaBancariaNome,
    cb.banco AS contaBancariaBanco,
    pc.codigoContabil AS planoContasCodigo,
    pc.descricao AS planoContasDescricao,
    cc.nome AS centroCustoNome
  FROM TransacoesFinanceiras t
  LEFT JOIN Clientes c ON t.clienteId = c.id
  LEFT JOIN Embarcacoes e ON t.embarcacaoId = e.id
  LEFT JOIN Fornecedores f ON t.fornecedorId = f.id
  LEFT JOIN ContasBancarias cb ON t.contaBancariaId = cb.id
  LEFT JOIN PlanosDeContas pc ON t.planoContasId = pc.id
  LEFT JOIN CentrosDeCusto cc ON t.centroCustoId = cc.id
`;

// ─── 1. consultar_resumo_financeiro ─────────────────────────────────────────

export async function handlerConsultarResumoFinanceiro(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const [yr, mo] = hoje.split("-");
  const firstDay = `${yr}-${mo}-01`;
  const lastDay = new Date(Date.UTC(Number(yr), Number(mo), 0)).toISOString().slice(0, 10);

  const periodoCompleto = Boolean(args?.periodoCompleto);
  const inicio = periodoCompleto ? undefined : (args?.data_inicio || firstDay);
  const fim = periodoCompleto ? undefined : (args?.data_fim || lastDay);
  const empresa = args?.empresa;

  const whereClauses: string[] = ["1=1"];
  const params: any[] = [];

  if (!periodoCompleto) {
    if (inicio) {
      whereClauses.push("t.dataVencimento >= ?");
      params.push(inicio);
    }
    if (fim) {
      whereClauses.push("t.dataVencimento <= ?");
      params.push(fim);
    }
  }

  const empFilter = buildFinanceEmpresaFilter(empresa, "t.empresa");
  if (empFilter.clause) {
    whereClauses.push(empFilter.clause);
    params.push(...empFilter.params);
  }

  const whereSql = whereClauses.join(" AND ");

  const [aggRows, empresaRows, catRows] = await Promise.all([
    queryReadOnly<any>(
      `SELECT
        t.tipo,
        CASE
          WHEN t.status IN ('pago', 'realizado') THEN 'pago'
          WHEN t.status IN ('cancelado', 'estornado') THEN 'cancelado'
          WHEN t.status = 'negociado' THEN 'negociado'
          WHEN t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?) THEN 'vencido'
          ELSE 'a_vencer'
        END AS bucketStatus,
        COUNT(*) AS qtd,
        SUM(t.valor) AS totalValor,
        SUM(COALESCE(t.valorOriginal, t.valor)) AS totalOriginal,
        SUM(COALESCE(t.valorPago, 0)) AS totalValorPago,
        SUM(CASE WHEN t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')
          THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor)
          ELSE 0 END) AS totalSaldoAberto,
        SUM(COALESCE(t.valorJuros, 0)) AS totalJuros,
        SUM(COALESCE(t.valorMulta, 0)) AS totalMulta,
        SUM(COALESCE(t.valorDesconto, 0)) AS totalDesconto,
        SUM(COALESCE(t.taxaGateway, 0)) AS totalTaxaGateway,
        SUM(COALESCE(t.valorLiquido, t.valor)) AS totalLiquido
      FROM TransacoesFinanceiras t
      WHERE ${whereSql}
      GROUP BY t.tipo, bucketStatus`,
      [hoje, ...params]
    ),
    queryReadOnly<any>(
      `SELECT
        t.empresa,
        t.tipo,
        SUM(CASE WHEN t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS realizado,
        SUM(CASE WHEN t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') AND (t.status IN ('vencido', 'atrasado') OR t.dataVencimento < ?) THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS vencido,
        SUM(CASE WHEN t.status IN ('lancado', 'pendente') AND t.dataVencimento >= ? THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS aVencer
      FROM TransacoesFinanceiras t
      WHERE ${whereSql}
      GROUP BY t.empresa, t.tipo`,
      [hoje, hoje, ...params]
    ),
    queryReadOnly<any>(
      `SELECT t.tipo, t.categoria, COUNT(*) AS qtd, SUM(t.valor) AS totalValor
      FROM TransacoesFinanceiras t
      WHERE ${whereSql} AND t.status NOT IN ('cancelado', 'estornado')
      GROUP BY t.tipo, t.categoria
      ORDER BY totalValor DESC
      LIMIT 30`,
      params
    ),
  ]);

  let recRecebidas = 0, recQtdRecebidas = 0;
  let recAVencer = 0, recQtdAVencer = 0;
  let recVencidas = 0, recQtdVencidas = 0;
  let recNegociadas = 0, recQtdNegociadas = 0;
  let recCanceladas = 0, recQtdCanceladas = 0;

  let despPagas = 0, despQtdPagas = 0;
  let despAVencer = 0, despQtdAVencer = 0;
  let despVencidas = 0, despQtdVencidas = 0;
  let despNegociadas = 0, despQtdNegociadas = 0;
  let despCanceladas = 0, despQtdCanceladas = 0;

  let totalOriginal = 0, totalValorPago = 0, totalSaldoAberto = 0;
  let totalJuros = 0, totalMulta = 0, totalDesconto = 0, totalTaxaGateway = 0, totalLiquido = 0;

  for (const r of aggRows) {
    const val = roundMoney(r.totalValor);
    const qtd = Number(r.qtd) || 0;
    if (r.bucketStatus !== "cancelado") {
      totalOriginal += roundMoney(r.totalOriginal);
      totalValorPago += roundMoney(r.totalValorPago);
      totalSaldoAberto += roundMoney(r.totalSaldoAberto);
      totalJuros += roundMoney(r.totalJuros);
      totalMulta += roundMoney(r.totalMulta);
      totalDesconto += roundMoney(r.totalDesconto);
      totalTaxaGateway += roundMoney(r.totalTaxaGateway);
      totalLiquido += roundMoney(r.totalLiquido);
    }

    if (r.tipo === "receita") {
      if (r.bucketStatus === "pago") { recRecebidas += val; recQtdRecebidas += qtd; }
      else if (r.bucketStatus === "a_vencer") { recAVencer += roundMoney(r.totalSaldoAberto || val); recQtdAVencer += qtd; }
      else if (r.bucketStatus === "vencido") { recVencidas += roundMoney(r.totalSaldoAberto || val); recQtdVencidas += qtd; }
      else if (r.bucketStatus === "negociado") { recNegociadas += val; recQtdNegociadas += qtd; }
      else if (r.bucketStatus === "cancelado") { recCanceladas += val; recQtdCanceladas += qtd; }
    } else if (r.tipo === "despesa") {
      if (r.bucketStatus === "pago") { despPagas += val; despQtdPagas += qtd; }
      else if (r.bucketStatus === "a_vencer") { despAVencer += roundMoney(r.totalSaldoAberto || val); despQtdAVencer += qtd; }
      else if (r.bucketStatus === "vencido") { despVencidas += roundMoney(r.totalSaldoAberto || val); despQtdVencidas += qtd; }
      else if (r.bucketStatus === "negociado") { despNegociadas += val; despQtdNegociadas += qtd; }
      else if (r.bucketStatus === "cancelado") { despCanceladas += val; despQtdCanceladas += qtd; }
    }
  }

  const totalRecPrevisto = roundMoney(recRecebidas + recAVencer + recVencidas);
  const totalDespPrevisto = roundMoney(despPagas + despAVencer + despVencidas);

  const porEmpresaMap = new Map<string, any>();
  for (const row of empresaRows) {
    const empName = row.empresa || "Sem empresa";
    if (!porEmpresaMap.has(empName)) {
      porEmpresaMap.set(empName, {
        empresa: empName,
        receitasRecebidas: 0,
        receitasAVencer: 0,
        receitasVencidas: 0,
        despesasPagas: 0,
        despesasAVencer: 0,
        despesasVencidas: 0,
      });
    }
    const target = porEmpresaMap.get(empName);
    if (row.tipo === "receita") {
      target.receitasRecebidas = roundMoney(target.receitasRecebidas + Number(row.realizado || 0));
      target.receitasAVencer = roundMoney(target.receitasAVencer + Number(row.aVencer || 0));
      target.receitasVencidas = roundMoney(target.receitasVencidas + Number(row.vencido || 0));
    } else if (row.tipo === "despesa") {
      target.despesasPagas = roundMoney(target.despesasPagas + Number(row.realizado || 0));
      target.despesasAVencer = roundMoney(target.despesasAVencer + Number(row.aVencer || 0));
      target.despesasVencidas = roundMoney(target.despesasVencidas + Number(row.vencido || 0));
    }
  }

  return {
    dataReferenciaHoje: hoje,
    periodo: periodoCompleto
      ? { periodoCompleto: true, empresa: empresa || "Todos" }
      : { periodoCompleto: false, data_inicio: inicio, data_fim: fim, empresa: empresa || "Todos" },
    receitas: {
      recebidas: roundMoney(recRecebidas),
      aVencerNoPrazo: roundMoney(recAVencer),
      emAtrasoInadimplencia: roundMoney(recVencidas),
      negociadas: roundMoney(recNegociadas),
      canceladasOuEstornadas: roundMoney(recCanceladas),
      totalPrevistoAtivo: totalRecPrevisto,
      quantidades: {
        recebidas: recQtdRecebidas,
        aVencer: recQtdAVencer,
        vencidas: recQtdVencidas,
        negociadas: recQtdNegociadas,
        canceladas: recQtdCanceladas,
      },
    },
    despesas: {
      pagas: roundMoney(despPagas),
      aPagarNoPrazo: roundMoney(despAVencer),
      vencidas: roundMoney(despVencidas),
      negociadas: roundMoney(despNegociadas),
      canceladasOuEstornadas: roundMoney(despCanceladas),
      totalPrevistoAtivo: totalDespPrevisto,
      quantidades: {
        pagas: despQtdPagas,
        aVencer: despQtdAVencer,
        vencidas: despQtdVencidas,
        negociadas: despQtdNegociadas,
        canceladas: despQtdCanceladas,
      },
    },
    resultadoCaixaRealizado: roundMoney(recRecebidas - despPagas),
    resultadoCompetenciaPrevisto: roundMoney(totalRecPrevisto - totalDespPrevisto),
    valoresDetalhados: {
      valorOriginalTotal: roundMoney(totalOriginal),
      valorPagoAcumulado: roundMoney(totalValorPago),
      saldoEmAbertoTotal: roundMoney(totalSaldoAberto),
      jurosTotal: roundMoney(totalJuros),
      multasTotal: roundMoney(totalMulta),
      descontosTotal: roundMoney(totalDesconto),
      taxasGatewayTotal: roundMoney(totalTaxaGateway),
      valorLiquidoTotal: roundMoney(totalLiquido),
    },
    porEmpresa: Array.from(porEmpresaMap.values()),
    topCategoriasReceita: catRows
      .filter((c) => c.tipo === "receita")
      .slice(0, 10)
      .map((c) => ({ categoria: c.categoria, quantidade: Number(c.qtd) || 0, totalValor: roundMoney(c.totalValor) })),
    topCategoriasDespesa: catRows
      .filter((c) => c.tipo === "despesa")
      .slice(0, 10)
      .map((c) => ({ categoria: c.categoria, quantidade: Number(c.qtd) || 0, totalValor: roundMoney(c.totalValor) })),
  };
}

// ─── 2. listar_transacoes_financeiras ───────────────────────────────────────

export async function handlerListarTransacoesFinanceiras(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const {
    tipo,
    status,
    empresa,
    origem_empresa,
    gempConciliacaoStatus,
    clienteId,
    fornecedorId,
    embarcacaoId,
    contaBancariaId,
    planoContasId,
    centroCustoId,
    grupoParcelamentoId,
    categoria,
    metodoPagamento,
    busca,
    mes,
    data_inicio,
    data_fim,
    data_pagamento_inicio,
    data_pagamento_fim,
    ordenarPor,
  } = args || {};

  const limit = enforceLimit(args?.limit);
  const offset = Math.max(0, Number(args?.offset) || 0);

  const whereClauses: string[] = ["1=1"];
  const params: any[] = [];

  if (tipo && tipo !== "todos" && tipo !== "all") {
    whereClauses.push("t.tipo = ?");
    params.push(tipo);
  }

  const statusFilter = buildFinanceStatusFilter(status, hoje, "t");
  if (statusFilter.clause) {
    whereClauses.push(statusFilter.clause);
    params.push(...statusFilter.params);
  }

  const empFilter = buildFinanceEmpresaFilter(empresa, "t.empresa");
  if (empFilter.clause) {
    whereClauses.push(empFilter.clause);
    params.push(...empFilter.params);
  }

  if (origem_empresa && origem_empresa !== "todos" && origem_empresa !== "all") {
    if (String(origem_empresa).toUpperCase() === "GEMP") {
      whereClauses.push("(t.id LIKE 'gemp_%' OR t.origem_empresa IN ('MEXICANO', 'VALE_ADMINISTRADORA'))");
    } else if (String(origem_empresa).toUpperCase() === "MANUAL") {
      whereClauses.push("(t.id NOT LIKE 'gemp_%' AND (t.origem_empresa IS NULL OR t.origem_empresa NOT IN ('MEXICANO', 'VALE_ADMINISTRADORA')))");
    } else {
      whereClauses.push("t.origem_empresa = ?");
      params.push(origem_empresa);
    }
  }

  if (gempConciliacaoStatus && gempConciliacaoStatus !== "todos") {
    whereClauses.push("t.gempConciliacaoStatus = ?");
    params.push(gempConciliacaoStatus);
  }

  if (clienteId) { whereClauses.push("t.clienteId = ?"); params.push(clienteId); }
  if (fornecedorId) { whereClauses.push("t.fornecedorId = ?"); params.push(fornecedorId); }
  if (embarcacaoId) { whereClauses.push("t.embarcacaoId = ?"); params.push(embarcacaoId); }
  if (contaBancariaId) { whereClauses.push("t.contaBancariaId = ?"); params.push(contaBancariaId); }
  if (planoContasId) { whereClauses.push("t.planoContasId = ?"); params.push(planoContasId); }
  if (centroCustoId) { whereClauses.push("t.centroCustoId = ?"); params.push(centroCustoId); }
  if (grupoParcelamentoId) { whereClauses.push("t.grupoParcelamentoId = ?"); params.push(grupoParcelamentoId); }
  if (categoria) { whereClauses.push("t.categoria LIKE ?"); params.push(`%${categoria}%`); }
  if (metodoPagamento) { whereClauses.push("t.metodoPagamento LIKE ?"); params.push(`%${metodoPagamento}%`); }
  if (mes) { whereClauses.push("t.dataVencimento LIKE ?"); params.push(`${mes}%`); }
  if (data_inicio) { whereClauses.push("t.dataVencimento >= ?"); params.push(data_inicio); }
  if (data_fim) { whereClauses.push("t.dataVencimento <= ?"); params.push(data_fim); }
  if (data_pagamento_inicio) { whereClauses.push("t.dataPagamento >= ?"); params.push(data_pagamento_inicio); }
  if (data_pagamento_fim) { whereClauses.push("t.dataPagamento <= ?"); params.push(data_pagamento_fim); }

  if (busca && String(busca).trim()) {
    const like = `%${String(busca).trim()}%`;
    whereClauses.push(`(
      t.id LIKE ?
      OR t.descricao LIKE ?
      OR t.categoria LIKE ?
      OR t.operador LIKE ?
      OR t.asaasPaymentId LIKE ?
      OR c.nome LIKE ?
      OR e.nome LIKE ?
      OR f.nomeFantasia LIKE ?
      OR JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempClienteNome')) LIKE ?
      OR JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempFornecedorNome')) LIKE ?
      OR JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempDocumento')) LIKE ?
    )`);
    params.push(like, like, like, like, like, like, like, like, like, like, like);
  }

  let orderSql = "t.dataVencimento DESC, t.createdAt DESC";
  if (ordenarPor === "vencimento_asc") orderSql = "t.dataVencimento ASC, t.createdAt ASC";
  else if (ordenarPor === "valor_desc") orderSql = "t.valor DESC, t.dataVencimento DESC";
  else if (ordenarPor === "valor_asc") orderSql = "t.valor ASC, t.dataVencimento DESC";
  else if (ordenarPor === "pagamento_desc") orderSql = "t.dataPagamento DESC, t.dataVencimento DESC";

  const whereSql = whereClauses.join(" AND ");
  const joinForCount = `
    LEFT JOIN Clientes c ON t.clienteId = c.id
    LEFT JOIN Embarcacoes e ON t.embarcacaoId = e.id
    LEFT JOIN Fornecedores f ON t.fornecedorId = f.id
  `;

  const [summaryRows, rows] = await Promise.all([
    queryReadOnly<any>(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN t.tipo = 'receita' THEN t.valor ELSE 0 END) AS somaReceitas,
        SUM(CASE WHEN t.tipo = 'despesa' THEN t.valor ELSE 0 END) AS somaDespesas,
        SUM(CASE WHEN t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS somaRealizada,
        SUM(CASE WHEN t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')
          THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor)
          ELSE 0 END) AS somaEmAberto
      FROM TransacoesFinanceiras t
      ${joinForCount}
      WHERE ${whereSql}`,
      params
    ),
    queryReadOnly<any>(
      `${FULL_TX_SELECT_FROM}
      WHERE ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
  ]);

  const s = summaryRows[0] || {};
  const total = Number(s.total) || 0;

  return {
    paginacao: { total, limit, offset, retornados: rows.length, temMais: offset + rows.length < total },
    resumoFiltro: {
      totalRegistros: total,
      somaReceitas: roundMoney(s.somaReceitas),
      somaDespesas: roundMoney(s.somaDespesas),
      somaRealizada: roundMoney(s.somaRealizada),
      somaEmAberto: roundMoney(s.somaEmAberto),
    },
    transacoes: rows.map((r) => sanitizeTransactionDetailed(r, hoje)),
  };
}

// ─── 3. consultar_detalhes_transacao ────────────────────────────────────────

export async function handlerConsultarDetalhesTransacao(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const { transacaoId, asaasPaymentId, gempDocumento } = args || {};
  if (!transacaoId && !asaasPaymentId && !gempDocumento) {
    throw new Error("Informe 'transacaoId', 'asaasPaymentId' ou 'gempDocumento'.");
  }

  let whereClause = "t.id = ?";
  let param = String(transacaoId || "").trim();
  if (!transacaoId && asaasPaymentId) {
    whereClause = "t.asaasPaymentId = ?";
    param = String(asaasPaymentId).trim();
  } else if (!transacaoId && !asaasPaymentId && gempDocumento) {
    whereClause = "JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempDocumento')) = ?";
    param = String(gempDocumento).trim();
  }

  const rows = await queryReadOnly<any>(
    `${FULL_TX_SELECT_FROM} WHERE ${whereClause} LIMIT 5`,
    [param]
  );

  if (rows.length === 0) {
    return { encontrado: false, mensagem: `Nenhuma transação encontrada para '${param}'.` };
  }

  const tx = rows[0];
  const detalhe = sanitizeTransactionDetailed(tx, hoje);

  const [parcelasIrmas, webhookEvents] = await Promise.all([
    tx.grupoParcelamentoId
      ? queryReadOnly<any>(
          `SELECT id, numeroParcela, totalParcelas, valor, valorPago, valorSaldo, dataVencimento, dataPagamento, status, asaasPaymentId
           FROM TransacoesFinanceiras
           WHERE grupoParcelamentoId = ?
           ORDER BY numeroParcela ASC, dataVencimento ASC
           LIMIT 60`,
          [tx.grupoParcelamentoId]
        )
      : Promise.resolve([]),
    queryReadOnly<any>(
      `SELECT eventId, eventType, paymentId, externalReference, status, processedAt, payload
       FROM AsaasWebhookEvents
       WHERE externalReference = ? ${tx.asaasPaymentId ? "OR paymentId = ?" : ""}
       ORDER BY processedAt DESC
       LIMIT 15`,
      tx.asaasPaymentId ? [tx.id, tx.asaasPaymentId] : [tx.id]
    ).catch(() => []),
  ]);

  return {
    encontrado: true,
    transacao: detalhe,
    outrasOcorrenciasMesmoDocumento: rows.length > 1
      ? rows.slice(1).map((r) => ({ id: r.id, empresa: r.empresa, valor: roundMoney(r.valor), status: r.status, dataVencimento: r.dataVencimento }))
      : undefined,
    parcelamento: tx.grupoParcelamentoId
      ? {
          grupoParcelamentoId: tx.grupoParcelamentoId,
          totalParcelasEncontradas: parcelasIrmas.length,
          parcelas: parcelasIrmas.map((p) => ({
            id: p.id,
            parcela: `${p.numeroParcela || 1}/${p.totalParcelas || 1}`,
            valor: roundMoney(p.valor),
            valorPago: roundMoney(p.valorPago),
            valorSaldo: p.valorSaldo !== null && p.valorSaldo !== undefined ? roundMoney(p.valorSaldo) : undefined,
            dataVencimento: p.dataVencimento,
            dataPagamento: p.dataPagamento || null,
            status: p.status,
            asaasPaymentId: p.asaasPaymentId || undefined,
          })),
        }
      : undefined,
    eventosWebhookAsaas: webhookEvents.map((ev) => ({
      eventId: ev.eventId,
      eventType: ev.eventType,
      paymentId: ev.paymentId,
      externalReference: ev.externalReference,
      status: ev.status,
      processedAt: ev.processedAt,
      payload: safeJsonParse(ev.payload, undefined),
    })),
  };
}

// ─── 4. consultar_inadimplentes ─────────────────────────────────────────────

export async function handlerConsultarInadimplentes(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const empresa = args?.empresa;
  const incluirTitulos = args?.incluirTitulos !== undefined ? Boolean(args.incluirTitulos) : true;
  const limit = enforceLimit(args?.limit);

  const whereClauses: string[] = [
    "t.tipo = 'receita'",
    "(t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?))",
  ];
  const params: any[] = [hoje];

  const empFilter = buildFinanceEmpresaFilter(empresa, "t.empresa");
  if (empFilter.clause) {
    whereClauses.push(empFilter.clause);
    params.push(...empFilter.params);
  }

  const whereSql = whereClauses.join(" AND ");

  const rows = await queryReadOnly<any>(
    `SELECT
       COALESCE(t.clienteId, CONCAT('sem_vinculo:', COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempClienteNome')), 'avulso'))) AS chaveAgrupamento,
       t.clienteId,
       COALESCE(c.nome, JSON_UNQUOTE(JSON_EXTRACT(t.metadata, '$.gempClienteNome')), 'Cliente Sem Vínculo') AS clienteNome,
       c.telefone AS clienteTelefone,
       c.status AS statusCadastro,
       c.statusFinanceiro,
       c.observacoesFinanceiras,
       COUNT(t.id) AS qtdTitulosVencidos,
       SUM(COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor)) AS valorTotalDevido,
       SUM(COALESCE(t.valorJuros, 0) + COALESCE(t.valorMulta, 0)) AS encargosRegistrados,
       MIN(t.dataVencimento) AS vencimentoMaisAntigo,
       MAX(t.dataVencimento) AS vencimentoMaisRecente,
       GROUP_CONCAT(DISTINCT t.empresa SEPARATOR ', ') AS empresas
     FROM TransacoesFinanceiras t
     LEFT JOIN Clientes c ON t.clienteId = c.id
     WHERE ${whereSql}
     GROUP BY chaveAgrupamento, t.clienteId, clienteNome, c.telefone, c.status, c.statusFinanceiro, c.observacoesFinanceiras
     ORDER BY valorTotalDevido DESC
     LIMIT ?`,
    [...params, limit]
  );

  let titulosPorCliente = new Map<string, any[]>();
  if (incluirTitulos && rows.length > 0) {
    const clientIds = rows.map((r) => r.clienteId).filter(Boolean);
    if (clientIds.length > 0) {
      const placeholders = clientIds.map(() => "?").join(",");
      const extraWhere = empFilter.clause ? ` AND ${empFilter.clause}` : "";
      const titulosRows = await queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE t.clienteId IN (${placeholders})
           AND t.tipo = 'receita'
           AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?))
           ${extraWhere}
         ORDER BY t.dataVencimento ASC`,
        [...clientIds, hoje, ...empFilter.params]
      );
      for (const tx of titulosRows) {
        const arr = titulosPorCliente.get(tx.clienteId) || [];
        if (arr.length < 10) {
          arr.push(sanitizeTransactionDetailed(tx, hoje));
          titulosPorCliente.set(tx.clienteId, arr);
        }
      }
    }
  }

  const totalGeralInadimplencia = rows.reduce((acc, r) => acc + (Number(r.valorTotalDevido) || 0), 0);

  return {
    dataReferencia: hoje,
    empresa: empresa || "Todos",
    totalInadimplentesRetornados: rows.length,
    somaTotalDevidaNosRegistros: roundMoney(totalGeralInadimplencia),
    inadimplentes: rows.map((r) => ({
      clienteId: r.clienteId || null,
      nome: r.clienteNome,
      telefoneMascarado: r.clienteTelefone ? maskPhone(r.clienteTelefone) : undefined,
      statusCadastro: r.statusCadastro || undefined,
      statusCadastroFinanceiro: r.statusFinanceiro || "inadimplente",
      observacoesFinanceiras: r.observacoesFinanceiras || undefined,
      empresas: r.empresas || undefined,
      quantidadeTitulosVencidos: Number(r.qtdTitulosVencidos) || 0,
      valorTotalDevido: roundMoney(r.valorTotalDevido),
      encargosRegistrados: roundMoney(r.encargosRegistrados),
      vencimentoMaisAntigo: r.vencimentoMaisAntigo,
      vencimentoMaisRecente: r.vencimentoMaisRecente,
      diasAtrasoMaximo: diffDaysYmd(normalizeDueYmd(r.vencimentoMaisAntigo), hoje),
      ...(incluirTitulos && r.clienteId ? { titulosVencidos: titulosPorCliente.get(r.clienteId) || [] } : {}),
    })),
  };
}

// ─── 5. verificar_registros_financeiros (Auditoria & Consistência) ─────────

export async function handlerVerificarRegistrosFinanceiros(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const empresa = args?.empresa;
  const dataInicio = args?.data_inicio;
  const dataFim = args?.data_fim;
  const tipoVerificacao = String(args?.tipoVerificacao || "completa").toLowerCase();
  const limit = enforceLimit(args?.limit, 50, 15);

  const baseClauses: string[] = ["1=1"];
  const baseParams: any[] = [];
  const empFilter = buildFinanceEmpresaFilter(empresa, "t.empresa");
  if (empFilter.clause) {
    baseClauses.push(empFilter.clause);
    baseParams.push(...empFilter.params);
  }
  if (dataInicio) {
    baseClauses.push("t.dataVencimento >= ?");
    baseParams.push(dataInicio);
  }
  if (dataFim) {
    baseClauses.push("t.dataVencimento <= ?");
    baseParams.push(dataFim);
  }
  const baseWhere = baseClauses.join(" AND ");

  const want = (section: string) => tipoVerificacao === "completa" || tipoVerificacao === section;

  const result: Record<string, any> = {
    dataReferencia: hoje,
    empresa: empresa || "Todos",
    tipoVerificacao,
    ...(dataInicio || dataFim ? { periodo: { data_inicio: dataInicio || null, data_fim: dataFim || null } } : {}),
  };

  if (want("divergencias_status")) {
    const [counts, lancadosAtrasados, pagosSemData, valoresInvalidos] = await Promise.all([
      queryReadOnly<any>(
        `SELECT
          SUM(CASE WHEN t.status IN ('lancado', 'pendente') AND t.dataVencimento < ? THEN 1 ELSE 0 END) AS lancadosComVencimentoPassado,
          SUM(CASE WHEN t.status IN ('pago', 'realizado') AND (t.dataPagamento IS NULL OR t.dataPagamento = '') THEN 1 ELSE 0 END) AS pagosSemDataPagamento,
          SUM(CASE WHEN t.valor <= 0 THEN 1 ELSE 0 END) AS valorMenorOuIgualZero,
          SUM(CASE WHEN t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') AND (t.contaBancariaId IS NULL OR t.contaBancariaId = '') THEN 1 ELSE 0 END) AS abertosSemContaBancaria,
          SUM(CASE WHEN t.status NOT IN ('cancelado', 'estornado') AND (t.planoContasId IS NULL OR t.planoContasId = '') THEN 1 ELSE 0 END) AS semPlanoContas
         FROM TransacoesFinanceiras t WHERE ${baseWhere}`,
        [hoje, ...baseParams]
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?
         ORDER BY t.dataVencimento ASC LIMIT ?`,
        [...baseParams, hoje, limit]
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.status IN ('pago', 'realizado') AND (t.dataPagamento IS NULL OR t.dataPagamento = '')
         ORDER BY t.dataVencimento DESC LIMIT ?`,
        [...baseParams, limit]
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.valor <= 0
         ORDER BY t.dataVencimento DESC LIMIT ?`,
        [...baseParams, limit]
      ),
    ]);

    const c = counts[0] || {};
    result.divergenciasStatus = {
      resumo: {
        lancadosComVencimentoPassado: Number(c.lancadosComVencimentoPassado || 0),
        pagosSemDataPagamento: Number(c.pagosSemDataPagamento || 0),
        valorMenorOuIgualZero: Number(c.valorMenorOuIgualZero || 0),
        abertosSemContaBancaria: Number(c.abertosSemContaBancaria || 0),
        semPlanoContas: Number(c.semPlanoContas || 0),
      },
      amostrasLancadosComVencimentoPassado: lancadosAtrasados.map((r) => sanitizeTransactionDetailed(r, hoje)),
      amostrasPagosSemDataPagamento: pagosSemData.map((r) => sanitizeTransactionDetailed(r, hoje)),
      amostrasValorZeroOuNegativo: valoresInvalidos.map((r) => sanitizeTransactionDetailed(r, hoje)),
    };
  }

  if (want("conciliacao_gemp")) {
    const [gempCounts, filaConciliacao, semCliente, semFornecedor] = await Promise.all([
      queryReadOnly<any>(
        `SELECT COALESCE(t.gempConciliacaoStatus, 'sem_marcacao') AS statusConciliacao, COUNT(*) AS qtd, SUM(t.valor) AS valorTotal
         FROM TransacoesFinanceiras t
         WHERE ${baseWhere}
         GROUP BY statusConciliacao`,
        baseParams
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.gempConciliacaoStatus IS NOT NULL AND t.gempConciliacaoStatus != 'conciliado'
         ORDER BY t.dataVencimento DESC LIMIT ?`,
        [...baseParams, limit]
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.tipo = 'receita' AND (t.clienteId IS NULL OR t.clienteId = '') AND t.status NOT IN ('cancelado', 'estornado')
         ORDER BY t.dataVencimento DESC LIMIT ?`,
        [...baseParams, limit]
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.tipo = 'despesa' AND (t.fornecedorId IS NULL OR t.fornecedorId = '') AND t.status NOT IN ('cancelado', 'estornado')
         ORDER BY t.dataVencimento DESC LIMIT ?`,
        [...baseParams, limit]
      ),
    ]);

    result.conciliacaoGemp = {
      distribuicaoStatusConciliacao: gempCounts.map((r) => ({
        status: r.statusConciliacao,
        quantidade: Number(r.qtd) || 0,
        valorTotal: roundMoney(r.valorTotal),
      })),
      pendentesOuDivergentes: filaConciliacao.map((r) => sanitizeTransactionDetailed(r, hoje)),
      receitasSemClienteVinculado: semCliente.map((r) => sanitizeTransactionDetailed(r, hoje)),
      despesasSemFornecedorVinculado: semFornecedor.map((r) => sanitizeTransactionDetailed(r, hoje)),
    };
  }

  if (want("clientes_desincronizados")) {
    const [emDiaComDivida, inadimplenteSemDivida] = await Promise.all([
      queryReadOnly<any>(
        `SELECT c.id, c.nome, c.status, c.statusFinanceiro,
           COUNT(t.id) AS titulosVencidos,
           SUM(COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor)) AS valorVencido,
           MIN(t.dataVencimento) AS vencimentoMaisAntigo
         FROM Clientes c
         JOIN TransacoesFinanceiras t ON t.clienteId = c.id
         WHERE t.tipo = 'receita'
           AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?))
           AND COALESCE(c.statusFinanceiro, 'em_dia') = 'em_dia'
           ${empFilter.clause ? `AND ${empFilter.clause}` : ""}
         GROUP BY c.id, c.nome, c.status, c.statusFinanceiro
         ORDER BY valorVencido DESC LIMIT ?`,
        [hoje, ...empFilter.params, limit]
      ),
      queryReadOnly<any>(
        `SELECT c.id, c.nome, c.status, c.statusFinanceiro
         FROM Clientes c
         WHERE c.statusFinanceiro IN ('inadimplente', 'bloqueado')
           AND NOT EXISTS (
             SELECT 1 FROM TransacoesFinanceiras t
             WHERE t.clienteId = c.id
               AND t.tipo = 'receita'
               AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?))
           )
         ORDER BY c.nome ASC LIMIT ?`,
        [hoje, limit]
      ),
    ]);

    result.clientesDesincronizados = {
      marcadosEmDiaMasComTitulosVencidos: emDiaComDivida.map((r) => ({
        clienteId: r.id,
        nome: r.nome,
        statusCadastro: r.status,
        statusFinanceiroAtual: r.statusFinanceiro,
        titulosVencidos: Number(r.titulosVencidos) || 0,
        valorVencido: roundMoney(r.valorVencido),
        vencimentoMaisAntigo: r.vencimentoMaisAntigo,
      })),
      marcadosInadimplenteOuBloqueadoSemDividaAtiva: inadimplenteSemDivida,
    };
  }

  if (want("parciais")) {
    const [parciais, negociadosSummary] = await Promise.all([
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere}
           AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')
           AND COALESCE(t.valorPago, 0) > 0
         ORDER BY t.dataVencimento ASC LIMIT ?`,
        [...baseParams, limit]
      ),
      queryReadOnly<any>(
        `SELECT t.tipo, COUNT(*) AS qtd, SUM(t.valor) AS totalValor
         FROM TransacoesFinanceiras t
         WHERE ${baseWhere} AND t.status = 'negociado'
         GROUP BY t.tipo`,
        baseParams
      ),
    ]);

    result.parciaisENegociados = {
      pagamentosParciaisEmAberto: parciais.map((r) => sanitizeTransactionDetailed(r, hoje)),
      resumoNegociados: negociadosSummary.map((r) => ({
        tipo: r.tipo,
        quantidade: Number(r.qtd) || 0,
        totalValor: roundMoney(r.totalValor),
      })),
    };
  }

  if (want("asaas")) {
    const [asaasStats, asaasAbertos, webhooksRecentes] = await Promise.all([
      queryReadOnly<any>(
        `SELECT
          SUM(CASE WHEN t.asaasPaymentId IS NOT NULL AND t.asaasPaymentId != '' THEN 1 ELSE 0 END) AS totalComCobrancaAsaas,
          SUM(CASE WHEN t.asaasPaymentId IS NOT NULL AND t.asaasPaymentId != '' AND t.status IN ('pago', 'realizado') THEN 1 ELSE 0 END) AS pagasComAsaas,
          SUM(CASE WHEN t.asaasPaymentId IS NOT NULL AND t.asaasPaymentId != '' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN 1 ELSE 0 END) AS abertasComAsaas,
          SUM(CASE WHEN t.origemPagamento = 'asaas' OR JSON_EXTRACT(t.metadata, '$.paidViaAsaas') = true THEN 1 ELSE 0 END) AS baixadasViaAsaas
         FROM TransacoesFinanceiras t WHERE ${baseWhere}`,
        baseParams
      ),
      queryReadOnly<any>(
        `${FULL_TX_SELECT_FROM}
         WHERE ${baseWhere} AND t.asaasPaymentId IS NOT NULL AND t.asaasPaymentId != ''
           AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')
         ORDER BY t.dataVencimento ASC LIMIT ?`,
        [...baseParams, limit]
      ),
      queryReadOnly<any>(
        `SELECT eventId, eventType, paymentId, externalReference, status, processedAt
         FROM AsaasWebhookEvents
         ORDER BY processedAt DESC LIMIT ?`,
        [limit]
      ).catch(() => []),
    ]);

    const st = asaasStats[0] || {};
    result.auditoriaAsaas = {
      resumo: {
        totalComCobrancaAsaas: Number(st.totalComCobrancaAsaas || 0),
        pagasComAsaas: Number(st.pagasComAsaas || 0),
        abertasComAsaas: Number(st.abertasComAsaas || 0),
        baixadasViaAsaas: Number(st.baixadasViaAsaas || 0),
      },
      cobrancasAsaasEmAberto: asaasAbertos.map((r) => sanitizeTransactionDetailed(r, hoje)),
      ultimosWebhooksRecebidos: webhooksRecentes,
    };
  }

  if (want("caixa_abastecimentos")) {
    const pendentes = await queryReadOnly<any>(
      `SELECT r.id AS reservaId, r.data, r.embarcacaoId, e.nome AS embarcacaoNome,
              r.clienteId, c.nome AS clienteNome,
              r.abastecimentoLitros, r.abastecimentoValorTotal,
              r.abastecimentoFormaPagamento, r.abastecimentoStatusCobranca, r.abastecimentoOperador
       FROM Reservas r
       LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
       LEFT JOIN Clientes c ON r.clienteId = c.id
       WHERE CAST(COALESCE(NULLIF(r.abastecimentoLitros, ''), '0') AS DECIMAL(10,2)) > 0
         AND COALESCE(r.abastecimentoStatusCobranca, 'pendente') != 'pago'
         AND r.status != 'cancelado'
       ORDER BY r.data DESC LIMIT ?`,
      [limit]
    ).catch(() => []);

    result.abastecimentosPendentesCaixa = {
      quantidade: pendentes.length,
      registros: pendentes.map((p) => ({
        reservaId: p.reservaId,
        data: p.data,
        embarcacaoId: p.embarcacaoId,
        embarcacaoNome: p.embarcacaoNome || undefined,
        clienteId: p.clienteId,
        clienteNome: p.clienteNome || undefined,
        litros: Number(p.abastecimentoLitros) || 0,
        valorTotal: roundMoney(p.abastecimentoValorTotal),
        formaPagamento: p.abastecimentoFormaPagamento || undefined,
        statusCobranca: p.abastecimentoStatusCobranca || "pendente",
        operador: p.abastecimentoOperador || undefined,
      })),
    };
  }

  return result;
}

// ─── 6. consultar_contas_bancarias ──────────────────────────────────────────

export async function handlerConsultarContasBancarias(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const { empresa, status } = args || {};
  const whereClauses: string[] = ["1=1"];
  const params: any[] = [];

  const empFilter = buildFinanceEmpresaFilter(empresa, "cb.empresa");
  if (empFilter.clause) {
    whereClauses.push(empFilter.clause);
    params.push(...empFilter.params);
  }
  if (status && status !== "todos") {
    whereClauses.push("cb.status = ?");
    params.push(status);
  }

  const [contas, movPorConta, semContaRows] = await Promise.all([
    queryReadOnly<any>(
      `SELECT * FROM ContasBancarias cb WHERE ${whereClauses.join(" AND ")} ORDER BY cb.empresa ASC, cb.nome ASC`,
      params
    ),
    queryReadOnly<any>(
      `SELECT
         t.contaBancariaId,
         COUNT(*) AS totalTransacoes,
         SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS receitasRealizadas,
         SUM(CASE WHEN t.tipo = 'despesa' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS despesasRealizadas,
         SUM(CASE WHEN t.tipo = 'receita' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS aReceberPendente,
         SUM(CASE WHEN t.tipo = 'despesa' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS aPagarPendente
       FROM TransacoesFinanceiras t
       WHERE t.contaBancariaId IS NOT NULL AND t.contaBancariaId != ''
       GROUP BY t.contaBancariaId`
    ),
    queryReadOnly<any>(
      `SELECT
         COUNT(*) AS totalSemConta,
         SUM(CASE WHEN tipo = 'receita' AND status IN ('pago', 'realizado') THEN valor ELSE 0 END) AS receitasRealizadasSemConta,
         SUM(CASE WHEN tipo = 'despesa' AND status IN ('pago', 'realizado') THEN valor ELSE 0 END) AS despesasRealizadasSemConta
       FROM TransacoesFinanceiras
       WHERE contaBancariaId IS NULL OR contaBancariaId = ''`
    ),
  ]);

  const statsMap = new Map<string, any>();
  for (const m of movPorConta) {
    statsMap.set(m.contaBancariaId, m);
  }

  const contasDetalhadas = contas.map((c) => {
    const st = statsMap.get(c.id) || {};
    const saldoInicial = roundMoney(c.saldoInicial);
    const recReal = roundMoney(st.receitasRealizadas);
    const despReal = roundMoney(st.despesasRealizadas);
    return {
      id: c.id,
      nome: c.nome,
      empresa: c.empresa,
      banco: c.banco || undefined,
      agencia: c.agencia || undefined,
      conta: c.conta || undefined,
      tipoConta: c.tipoConta || "banco",
      codBancoFebraban: c.codBancoFebraban || undefined,
      titular: c.titular || undefined,
      cnpjTitular: maskCpfOrKeepCnpj(c.cnpjTitular),
      status: c.status || "ativo",
      gempBancoId: c.gempBancoId || undefined,
      isContaPrincipalAsaas: Boolean(c.isContaPrincipalAsaas),
      asaasSplitAtivo: Boolean(c.asaasSplitAtivo),
      saldoInicial,
      receitasRealizadas: recReal,
      despesasRealizadas: despReal,
      saldoAtualCalculado: roundMoney(saldoInicial + recReal - despReal),
      aReceberPendente: roundMoney(st.aReceberPendente),
      aPagarPendente: roundMoney(st.aPagarPendente),
      totalTransacoesVinculadas: Number(st.totalTransacoes || 0),
    };
  });

  const sc = semContaRows[0] || {};
  return {
    totalContas: contasDetalhadas.length,
    saldoTotalConsolidado: roundMoney(contasDetalhadas.reduce((sum, c) => sum + c.saldoAtualCalculado, 0)),
    contas: contasDetalhadas,
    transacoesSemContaVinculada: {
      quantidade: Number(sc.totalSemConta || 0),
      receitasRealizadas: roundMoney(sc.receitasRealizadasSemConta),
      despesasRealizadas: roundMoney(sc.despesasRealizadasSemConta),
    },
  };
}

// ─── 7. consultar_fluxo_caixa_dre ───────────────────────────────────────────

export async function handlerConsultarFluxoCaixaDre(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const hoje = getTodayBrasilia();
  const empresa = args?.empresa;
  const dataInicio = args?.data_inicio;
  const dataFim = args?.data_fim;
  const agrupamento = String(args?.agrupamento || "mensal").toLowerCase();
  const tipo = args?.tipo;
  const baseData = String(args?.baseData || "vencimento").toLowerCase();

  const dateCol = baseData === "pagamento" ? "COALESCE(NULLIF(t.dataPagamento, ''), t.dataVencimento)" : "t.dataVencimento";
  const whereClauses: string[] = ["t.status NOT IN ('cancelado', 'estornado')"];
  const params: any[] = [];

  if (dataInicio) { whereClauses.push(`${dateCol} >= ?`); params.push(dataInicio); }
  if (dataFim) { whereClauses.push(`${dateCol} <= ?`); params.push(dataFim); }
  if (tipo && tipo !== "todos") { whereClauses.push("t.tipo = ?"); params.push(tipo); }

  const empFilter = buildFinanceEmpresaFilter(empresa, "t.empresa");
  if (empFilter.clause) {
    whereClauses.push(empFilter.clause);
    params.push(...empFilter.params);
  }

  let groupExpr = `SUBSTRING(${dateCol}, 1, 7)`;
  let joinSql = "";
  let orderSql = "chave ASC";

  if (agrupamento === "categoria") {
    groupExpr = "COALESCE(NULLIF(t.categoria, ''), 'Sem Categoria')";
    orderSql = "SUM(t.valor) DESC";
  } else if (agrupamento === "plano_contas") {
    groupExpr = "COALESCE(CONCAT(COALESCE(pc.codigoContabil, ''), ' - ', pc.descricao), 'Sem Plano de Contas')";
    joinSql = "LEFT JOIN PlanosDeContas pc ON t.planoContasId = pc.id";
    orderSql = "SUM(t.valor) DESC";
  } else if (agrupamento === "centro_custo") {
    groupExpr = "COALESCE(cc.nome, 'Sem Centro de Custo')";
    joinSql = "LEFT JOIN CentrosDeCusto cc ON t.centroCustoId = cc.id";
    orderSql = "SUM(t.valor) DESC";
  } else if (agrupamento === "metodo_pagamento") {
    groupExpr = "COALESCE(NULLIF(t.metodoPagamento, ''), 'Não Informado')";
    orderSql = "SUM(t.valor) DESC";
  } else if (agrupamento === "empresa") {
    groupExpr = "COALESCE(NULLIF(t.empresa, ''), 'Sem Empresa')";
    orderSql = "SUM(t.valor) DESC";
  }

  const rows = await queryReadOnly<any>(
    `SELECT
       ${groupExpr} AS chave,
       COUNT(*) AS qtdTotal,
       SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS receitasRealizadas,
       SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('lancado', 'pendente') AND t.dataVencimento >= ? THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS receitasAVencer,
       SUM(CASE WHEN t.tipo = 'receita' AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?)) THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS receitasVencidas,
       SUM(CASE WHEN t.tipo = 'receita' THEN t.valor ELSE 0 END) AS receitasPrevistas,
       SUM(CASE WHEN t.tipo = 'despesa' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS despesasPagas,
       SUM(CASE WHEN t.tipo = 'despesa' AND t.status IN ('lancado', 'pendente') AND t.dataVencimento >= ? THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS despesasAVencer,
       SUM(CASE WHEN t.tipo = 'despesa' AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?)) THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS despesasVencidas,
       SUM(CASE WHEN t.tipo = 'despesa' THEN t.valor ELSE 0 END) AS despesasPrevistas
     FROM TransacoesFinanceiras t
     ${joinSql}
     WHERE ${whereClauses.join(" AND ")}
     GROUP BY chave
     ORDER BY ${orderSql}
     LIMIT 60`,
    [hoje, hoje, hoje, hoje, ...params]
  );

  const itens = rows.map((r) => {
    const recReal = roundMoney(r.receitasRealizadas);
    const despPag = roundMoney(r.despesasPagas);
    const recPrev = roundMoney(r.receitasPrevistas);
    const despPrev = roundMoney(r.despesasPrevistas);
    return {
      grupo: r.chave,
      quantidadeTitulos: Number(r.qtdTotal) || 0,
      receitasRealizadas: recReal,
      receitasAVencer: roundMoney(r.receitasAVencer),
      receitasVencidas: roundMoney(r.receitasVencidas),
      receitasPrevistas: recPrev,
      despesasPagas: despPag,
      despesasAVencer: roundMoney(r.despesasAVencer),
      despesasVencidas: roundMoney(r.despesasVencidas),
      despesasPrevistas: despPrev,
      saldoRealizado: roundMoney(recReal - despPag),
      saldoPrevisto: roundMoney(recPrev - despPrev),
    };
  });

  return {
    dataReferencia: hoje,
    filtros: {
      empresa: empresa || "Todos",
      agrupamento,
      baseData,
      tipo: tipo || "todos",
      data_inicio: dataInicio || null,
      data_fim: dataFim || null,
    },
    totaisConsolidados: {
      receitasRealizadas: roundMoney(itens.reduce((s, i) => s + i.receitasRealizadas, 0)),
      despesasPagas: roundMoney(itens.reduce((s, i) => s + i.despesasPagas, 0)),
      saldoRealizado: roundMoney(itens.reduce((s, i) => s + i.saldoRealizado, 0)),
      receitasPrevistas: roundMoney(itens.reduce((s, i) => s + i.receitasPrevistas, 0)),
      despesasPrevistas: roundMoney(itens.reduce((s, i) => s + i.despesasPrevistas, 0)),
      saldoPrevisto: roundMoney(itens.reduce((s, i) => s + i.saldoPrevisto, 0)),
    },
    grupos: itens,
  };
}

// ─── 8. consultar_caixa_marina ──────────────────────────────────────────────

export async function handlerConsultarCaixaMarina(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const { data_inicio, data_fim, tipo, categoria, formaPagamento, status, busca } = args || {};
  const limit = enforceLimit(args?.limit);

  const whereClauses: string[] = ["1=1"];
  const params: any[] = [];

  if (data_inicio) { whereClauses.push("cm.data >= ?"); params.push(data_inicio); }
  if (data_fim) { whereClauses.push("cm.data <= ?"); params.push(data_fim); }
  if (tipo && tipo !== "todos") { whereClauses.push("cm.tipo = ?"); params.push(tipo); }
  if (categoria) { whereClauses.push("cm.categoria LIKE ?"); params.push(`%${categoria}%`); }
  if (formaPagamento && formaPagamento !== "todos") { whereClauses.push("cm.formaPagamento = ?"); params.push(formaPagamento); }
  if (status && status !== "todos") { whereClauses.push("cm.status = ?"); params.push(status); }
  if (busca && String(busca).trim()) {
    const like = `%${String(busca).trim()}%`;
    whereClauses.push("(cm.descricao LIKE ? OR cm.clienteNome LIKE ? OR cm.embarcacaoNome LIKE ? OR cm.registradoPor LIKE ?)");
    params.push(like, like, like, like);
  }

  const fechClauses: string[] = ["1=1"];
  const fechParams: any[] = [];
  if (data_inicio) { fechClauses.push("data >= ?"); fechParams.push(data_inicio); }
  if (data_fim) { fechClauses.push("data <= ?"); fechParams.push(data_fim); }

  const [movRows, aggRows, fechRows] = await Promise.all([
    queryReadOnly<any>(
      `SELECT cm.*, c.nome AS clienteCadastroNome, e.nome AS embarcacaoCadastroNome
       FROM CaixaMarinaTransacoes cm
       LEFT JOIN Clientes c ON cm.clienteId = c.id
       LEFT JOIN Embarcacoes e ON cm.embarcacaoId = e.id
       WHERE ${whereClauses.join(" AND ")}
       ORDER BY cm.data DESC, cm.hora DESC, cm.createdAt DESC
       LIMIT ?`,
      [...params, limit]
    ),
    queryReadOnly<any>(
      `SELECT cm.tipo, cm.formaPagamento, COUNT(*) AS qtd, SUM(cm.valor) AS total
       FROM CaixaMarinaTransacoes cm
       WHERE ${whereClauses.join(" AND ")}
       GROUP BY cm.tipo, cm.formaPagamento`,
      params
    ),
    queryReadOnly<any>(
      `SELECT * FROM CaixaMarinaFechamentos WHERE ${fechClauses.join(" AND ")} ORDER BY data DESC LIMIT 15`,
      fechParams
    ),
  ]);

  let totalEntradas = 0;
  let totalSaidas = 0;
  const porFormaPagamento: Record<string, { entradas: number; saidas: number }> = {};

  for (const a of aggRows) {
    const val = roundMoney(a.total);
    const fp = a.formaPagamento || "outros";
    if (!porFormaPagamento[fp]) porFormaPagamento[fp] = { entradas: 0, saidas: 0 };
    if (a.tipo === "entrada") {
      totalEntradas += val;
      porFormaPagamento[fp].entradas = roundMoney(porFormaPagamento[fp].entradas + val);
    } else {
      totalSaidas += val;
      porFormaPagamento[fp].saidas = roundMoney(porFormaPagamento[fp].saidas + val);
    }
  }

  return {
    totais: {
      totalEntradas: roundMoney(totalEntradas),
      totalSaidas: roundMoney(totalSaidas),
      saldoPeriodo: roundMoney(totalEntradas - totalSaidas),
      porFormaPagamento,
    },
    retornadas: movRows.length,
    movimentacoes: movRows.map((m) => ({
      id: m.id,
      tipo: m.tipo,
      categoria: m.categoria,
      descricao: m.descricao,
      valor: roundMoney(m.valor),
      formaPagamento: m.formaPagamento,
      data: m.data,
      hora: m.hora || undefined,
      status: m.status,
      clienteTipo: m.clienteTipo,
      clienteId: m.clienteId || undefined,
      clienteNome: m.clienteCadastroNome || m.clienteNome || undefined,
      embarcacaoId: m.embarcacaoId || undefined,
      embarcacaoNome: m.embarcacaoCadastroNome || m.embarcacaoNome || undefined,
      reservaId: m.reservaId || undefined,
      combustivelLitros: m.combustivelLitros !== null && m.combustivelLitros !== undefined ? Number(m.combustivelLitros) : undefined,
      quantidadeColetes: m.quantidadeColetes !== null && m.quantidadeColetes !== undefined ? Number(m.quantidadeColetes) : undefined,
      coletesDevolvidos: Boolean(m.coletesDevolvidos),
      dataDevolucaoColetes: m.dataDevolucaoColetes || undefined,
      comprovanteUrl: m.comprovanteUrl || undefined,
      observacoes: m.observacoes || undefined,
      registradoPor: m.registradoPor,
      createdAt: m.createdAt,
    })),
    fechamentosDiarios: fechRows.map((f) => ({
      id: f.id,
      data: f.data,
      status: f.status,
      saldoAberturaDinheiro: roundMoney(f.saldoAberturaDinheiro),
      totalEntradasDinheiro: roundMoney(f.totalEntradasDinheiro),
      totalSaidasDinheiro: roundMoney(f.totalSaidasDinheiro),
      totalSangriasDinheiro: roundMoney(f.totalSangriasDinheiro),
      saldoEsperadoDinheiro: roundMoney(f.saldoEsperadoDinheiro),
      saldoContadoDinheiro: roundMoney(f.saldoContadoDinheiro),
      diferencaDinheiro: roundMoney(f.diferencaDinheiro),
      totalPix: roundMoney(f.totalPix),
      totalCartaoDebito: roundMoney(f.totalCartaoDebito),
      totalCartaoCredito: roundMoney(f.totalCartaoCredito),
      totalGeralEntradas: roundMoney(f.totalGeralEntradas),
      totalGeralSaidas: roundMoney(f.totalGeralSaidas),
      saldoFinalTotal: roundMoney(f.saldoFinalTotal),
      abertoPor: f.abertoPor || undefined,
      fechadoPor: f.fechadoPor || undefined,
      observacoesFechamento: f.observacoesFechamento || undefined,
    })),
  };
}

// ─── 9. consultar_cadastros_financeiros ─────────────────────────────────────

export async function handlerConsultarCadastrosFinanceiros(
  args: any,
  queryReadOnly: QueryReadOnlyFn
) {
  const entidade = String(args?.entidade || "resumo_geral").toLowerCase();
  const empresa = args?.empresa;
  const busca = String(args?.busca || "").trim();
  const status = args?.status;
  const limit = enforceLimit(args?.limit, 50, 30);

  if (entidade === "planos_contas") {
    const where: string[] = ["1=1"];
    const params: any[] = [];
    const empFilter = buildFinanceEmpresaFilter(empresa, "empresa");
    if (empFilter.clause) { where.push(`(${empFilter.clause} OR empresa = 'Todos')`); params.push(...empFilter.params); }
    if (status && status !== "todos") { where.push("status = ?"); params.push(status); }
    if (busca) { where.push("(descricao LIKE ? OR codigoContabil LIKE ?)"); params.push(`%${busca}%`, `%${busca}%`); }
    const rows = await queryReadOnly<any>(
      `SELECT * FROM PlanosDeContas WHERE ${where.join(" AND ")} ORDER BY codigoContabil ASC, descricao ASC LIMIT ?`,
      [...params, limit]
    );
    return { entidade: "planos_contas", retornados: rows.length, registros: rows };
  }

  if (entidade === "centros_custo") {
    const where: string[] = ["1=1"];
    const params: any[] = [];
    const empFilter = buildFinanceEmpresaFilter(empresa, "empresa");
    if (empFilter.clause) { where.push(`(${empFilter.clause} OR empresa = 'Todos')`); params.push(...empFilter.params); }
    if (status && status !== "todos") { where.push("status = ?"); params.push(status); }
    if (busca) { where.push("nome LIKE ?"); params.push(`%${busca}%`); }
    const rows = await queryReadOnly<any>(
      `SELECT * FROM CentrosDeCusto WHERE ${where.join(" AND ")} ORDER BY nome ASC LIMIT ?`,
      [...params, limit]
    );
    return { entidade: "centros_custo", retornados: rows.length, registros: rows };
  }

  if (entidade === "fornecedores") {
    const where: string[] = ["1=1"];
    const params: any[] = [];
    const empFilter = buildFinanceEmpresaFilter(empresa, "empresaId");
    if (empFilter.clause) { where.push(`(${empFilter.clause} OR empresaId IS NULL OR empresaId = 'Todos')`); params.push(...empFilter.params); }
    if (status && status !== "todos") { where.push("status = ?"); params.push(status); }
    if (busca) { where.push("(nomeFantasia LIKE ? OR razaoSocial LIKE ? OR cnpjCpf LIKE ?)"); params.push(`%${busca}%`, `%${busca}%`, `%${busca}%`); }
    const rows = await queryReadOnly<any>(
      `SELECT * FROM Fornecedores WHERE ${where.join(" AND ")} ORDER BY nomeFantasia ASC LIMIT ?`,
      [...params, limit]
    );
    return {
      entidade: "fornecedores",
      retornados: rows.length,
      registros: rows.map((f) => ({
        id: f.id,
        nomeFantasia: f.nomeFantasia,
        razaoSocial: f.razaoSocial || undefined,
        cnpjCpf: maskCpfOrKeepCnpj(f.cnpjCpf),
        empresaId: f.empresaId || undefined,
        categoria: f.categoria || undefined,
        telefoneMascarado: maskPhone(f.telefone),
        email: f.email ? String(f.email).replace(/(?<=.{2}).(?=[^@]*?@)/g, "*") : undefined,
        gempFornecedorId: f.gempFornecedorId || undefined,
        status: f.status,
      })),
    };
  }

  if (entidade === "vendas") {
    const where: string[] = ["1=1"];
    const params: any[] = [];
    const empFilter = buildFinanceEmpresaFilter(empresa, "v.empresa");
    if (empFilter.clause) { where.push(empFilter.clause); params.push(...empFilter.params); }
    if (status && status !== "todos") { where.push("v.status = ?"); params.push(status); }
    if (busca) {
      where.push("(v.codigoVenda LIKE ? OR v.vendedorNome LIKE ? OR c.nome LIKE ? OR e.nome LIKE ?)");
      params.push(`%${busca}%`, `%${busca}%`, `%${busca}%`, `%${busca}%`);
    }
    const rows = await queryReadOnly<any>(
      `SELECT v.*, c.nome AS clienteNome, e.nome AS embarcacaoNome
       FROM Vendas v
       LEFT JOIN Clientes c ON v.clienteId = c.id
       LEFT JOIN Embarcacoes e ON v.embarcacaoId = e.id
       WHERE ${where.join(" AND ")}
       ORDER BY v.dataVenda DESC LIMIT ?`,
      [...params, limit]
    );
    return {
      entidade: "vendas",
      retornados: rows.length,
      registros: rows.map((v) => ({
        id: v.id,
        codigoVenda: v.codigoVenda,
        dataVenda: v.dataVenda,
        vendedorNome: v.vendedorNome || undefined,
        clienteId: v.clienteId,
        clienteNome: v.clienteNome || undefined,
        embarcacaoId: v.embarcacaoId,
        embarcacaoNome: v.embarcacaoNome || undefined,
        cota: v.cota,
        empresa: v.empresa,
        valorTotal: roundMoney(v.valorTotal),
        valorEntrada: roundMoney(v.valorEntrada),
        entradaPaga: Boolean(v.entradaPaga),
        valorRemanescente: roundMoney(v.valorRemanescente),
        numParcelas: Number(v.numParcelas) || 1,
        valorParcela: roundMoney(v.valorParcela),
        gerouTaxaAdm: Boolean(v.gerouTaxaAdm),
        valorTaxaAdm: roundMoney(v.valorTaxaAdm),
        grupoParcelamentoId: v.grupoParcelamentoId || undefined,
        status: v.status,
        observacoes: v.observacoes || undefined,
      })),
    };
  }

  if (entidade === "atividades") {
    const where: string[] = ["1=1"];
    const params: any[] = [];
    if (status && status !== "todos") { where.push("status = ?"); params.push(status); }
    if (busca) { where.push("(titulo LIKE ? OR descricao LIKE ?)"); params.push(`%${busca}%`, `%${busca}%`); }
    const rows = await queryReadOnly<any>(
      `SELECT * FROM AtividadesFinanceiras WHERE ${where.join(" AND ")} ORDER BY updatedAt DESC LIMIT ?`,
      [...params, limit]
    );
    return { entidade: "atividades", retornados: rows.length, registros: rows };
  }

  // resumo_geral
  const [counts] = await queryReadOnly<any>(
    `SELECT
      (SELECT COUNT(*) FROM PlanosDeContas) AS planosDeContas,
      (SELECT COUNT(*) FROM CentrosDeCusto) AS centrosDeCusto,
      (SELECT COUNT(*) FROM Fornecedores) AS fornecedores,
      (SELECT COUNT(*) FROM ContasBancarias) AS contasBancarias,
      (SELECT COUNT(*) FROM Vendas) AS vendas,
      (SELECT COUNT(*) FROM ComissoesFechamentos) AS comissoesFechamentos,
      (SELECT COUNT(*) FROM AtividadesFinanceiras) AS atividadesFinanceiras,
      (SELECT COUNT(*) FROM TransacoesFinanceiras) AS transacoesFinanceiras,
      (SELECT COUNT(*) FROM CaixaMarinaTransacoes) AS caixaMarinaTransacoes`
  );

  return {
    entidade: "resumo_geral",
    contadores: {
      transacoesFinanceiras: Number(counts?.transacoesFinanceiras || 0),
      contasBancarias: Number(counts?.contasBancarias || 0),
      planosDeContas: Number(counts?.planosDeContas || 0),
      centrosDeCusto: Number(counts?.centrosDeCusto || 0),
      fornecedores: Number(counts?.fornecedores || 0),
      vendas: Number(counts?.vendas || 0),
      comissoesFechamentos: Number(counts?.comissoesFechamentos || 0),
      atividadesFinanceiras: Number(counts?.atividadesFinanceiras || 0),
      caixaMarinaTransacoes: Number(counts?.caixaMarinaTransacoes || 0),
    },
    dica: "Passe entidade='planos_contas', 'centros_custo', 'fornecedores', 'vendas' ou 'atividades' para listar os registros detalhados.",
  };
}
