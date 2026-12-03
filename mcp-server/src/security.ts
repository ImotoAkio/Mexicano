/**
 * Camada de Sanitização, Mascaramento, Normalização e Segurança de Dados
 * Garante que NENHUM dado crítico (senhas, hashes, chaves de API, documentos pessoais brutos)
 * seja exposto ao contexto do Modelo de Linguagem (LLM).
 */

export const CLOSED_FINANCE_STATUSES = [
  "pago",
  "realizado",
  "cancelado",
  "estornado",
  "negociado",
] as const;

export function getTodayBrasilia(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function maskCpf(cpf?: string | null): string {
  if (!cpf) return "";
  const cleaned = String(cpf).replace(/\D/g, "");
  if (cleaned.length !== 11) return "***.***.***-**";
  return `***.***.${cleaned.substring(6, 9)}-${cleaned.substring(9, 11)}`;
}

export function maskCpfOrKeepCnpj(doc?: string | null): string | undefined {
  if (!doc) return undefined;
  const cleaned = String(doc).replace(/\D/g, "");
  if (cleaned.length === 11) return maskCpf(cleaned);
  if (cleaned.length === 14) return String(doc).trim();
  return cleaned ? "***.***.***-**" : undefined;
}

export function maskPhone(phone?: string | null): string {
  if (!phone) return "";
  const cleaned = String(phone).replace(/\D/g, "");
  if (cleaned.length < 8) return "****-****";
  const lastFour = cleaned.slice(-4);
  return `(XX) X****-${lastFour}`;
}

export function safeJsonParse<T = any>(val: any, fallback: any = null): T {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "object") return val;
  try {
    return JSON.parse(String(val));
  } catch {
    return fallback;
  }
}

export function enforceLimit(limit?: number, max = 50, def = 20): number {
  if (!limit || isNaN(limit) || limit <= 0) return def;
  return Math.min(Math.floor(limit), max);
}

export function roundMoney(val: any): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(2));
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

export function diffDaysYmd(olderYmd: string, newerYmd: string): number {
  if (!olderYmd || !newerYmd || olderYmd >= newerYmd) return 0;
  const t1 = Date.parse(`${olderYmd}T00:00:00Z`);
  const t2 = Date.parse(`${newerYmd}T00:00:00Z`);
  if (isNaN(t1) || isNaN(t2)) return 0;
  return Math.max(0, Math.floor((t2 - t1) / 86_400_000));
}

export function normalizeRelationEmpresa(empresa?: string | null): string | undefined {
  if (!empresa) return undefined;
  const clean = String(empresa).trim();
  const low = clean.toLowerCase();
  if (!clean || low === "todos" || low === "todas" || low === "all") return undefined;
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

export function sanitizeClient(client: any) {
  if (!client) return null;

  return {
    id: client.id,
    nome: client.nome,
    telefone: client.telefone ? maskPhone(client.telefone) : undefined,
    email: client.email ? String(client.email).replace(/(?<=.{2}).(?=[^@]*?@)/g, "*") : undefined,
    cpfMascarado: maskCpf(client.cpf),
    status: client.status || "ativo",
    statusFinanceiro: client.statusFinanceiro || "em_dia",
    observacoesFinanceiras: client.observacoesFinanceiras || undefined,
    plano: client.plano || "normal",
    cota: client.cota || undefined,
    embarcacaoId: client.embarcacaoId || undefined,
    embarcacoes: safeJsonParse(client.embarcacoes, []),
    cidade: client.cidade || undefined,
    estado: client.estado || undefined,
    statusContrato: client.statusContrato || undefined,
    dataCadastro: client.dataCadastro || undefined,
    empresas: client.empresas || undefined,
  };
}

export function sanitizeBoat(boat: any) {
  if (!boat) return null;

  return {
    id: boat.id,
    nome: boat.nome,
    tipo: boat.tipo,
    numero: boat.numero || undefined,
    modelo: boat.modelo || undefined,
    fabricante: boat.fabricante || undefined,
    ano: boat.ano || undefined,
    vaga: boat.vaga || undefined,
    tamanho: boat.tamanho || undefined,
    tipoPropulsao: boat.tipo_propulsao || undefined,
    potencia: boat.potencia || undefined,
    emManutencao: Boolean(boat.emManutencao),
    temSom: Boolean(boat.temSom),
    totalCotas: Number(boat.totalCotas) || 8,
    capacidadePassageiros: boat.capacidadePassageiros ? Number(boat.capacidadePassageiros) : undefined,
    horasMotor: boat.horasMotor ? Number(boat.horasMotor) : 0,
    ultimaAtualizacaoHoras: boat.ultimaAtualizacaoHoras || undefined,
    horasUltimaManutencao: boat.horasUltimaManutencao ? Number(boat.horasUltimaManutencao) : 0,
    donos: safeJsonParse(boat.donos, []),
    acessorios: safeJsonParse(boat.acessorios, []),
    validadeSeguro: boat.validadeSeguro || undefined,
    validadeExtintor: boat.validadeExtintor || undefined,
    validadeTie: boat.validadeTie || boat.validadeDocumento || undefined,
    validadeDocumento: boat.validadeDocumento || boat.validadeTie || undefined,
    empresas: boat.empresas || undefined,
  };
}

export function sanitizeReservation(res: any) {
  if (!res) return null;

  return {
    id: res.id,
    embarcacaoId: res.embarcacaoId,
    embarcacaoNome: res.embarcacaoNome || res.modeloAvulso || undefined,
    embarcacaoVaga: res.embarcacaoVaga || undefined,
    clienteId: res.clienteId,
    clienteNome: res.clienteNome || res.nomeAvulso || undefined,
    data: res.data,
    periodo: res.periodo,
    status: res.status,
    statusMarina: res.statusMarina || undefined,
    tipoReserva: res.tipoReserva || "garantida",
    origem: res.origem || "cota",
    posicaoFila: res.posicaoFila || undefined,
    horaSaida: res.horaSaida || res.previsaoSaida || undefined,
    horaChegada: res.horaChegada || res.previsaoChegada || undefined,
    previsaoSaida: res.previsaoSaida || undefined,
    previsaoChegada: res.previsaoChegada || undefined,
    horaDescida: res.horaDescida || undefined,
    horaSubida: res.horaSubida || undefined,
    destino: res.destino || undefined,
    pessoasABordo: res.pessoasABordo || undefined,
    marinheiroPiloto: res.marinheiroPiloto || undefined,
    combustivelInicial: res.combustivelInicial || undefined,
    litrosAbastecerPrevio: res.litrosAbastecerPrevio || undefined,
    litrosAbastecidos: res.litrosAbastecidos || undefined,
    abastecimentoLitros: res.abastecimentoLitros || undefined,
    abastecimentoStatusCobranca: res.abastecimentoStatusCobranca || undefined,
    abastecimentoFormaPagamento: res.abastecimentoFormaPagamento || undefined,
    abastecimentoValorTotal:
      res.abastecimentoValorTotal !== null && res.abastecimentoValorTotal !== undefined
        ? Number(res.abastecimentoValorTotal)
        : undefined,
    acessoriosSolicitados: safeJsonParse(res.acessoriosSolicitados, undefined),
    observacoesDescida: res.observacoesDescida || undefined,
    observacoesSubida: res.observacoesSubida || undefined,
    observacoes: res.observacoes || undefined,
    operadorDescida: res.operadorDescida || undefined,
    operadorSaida: res.operadorSaida || undefined,
    operadorChegada: res.operadorChegada || undefined,
    operadorSubida: res.operadorSubida || undefined,
    confirmacaoEnviada: Boolean(res.confirmacaoEnviada),
    nomeAvulso: res.nomeAvulso || undefined,
    telefoneAvulso: res.telefoneAvulso ? maskPhone(res.telefoneAvulso) : undefined,
    modeloAvulso: res.modeloAvulso || undefined,
    tipoAvulso: res.tipoAvulso || undefined,
    createdAt: res.createdAt || undefined,
  };
}

export function sanitizeTransactionMetadata(rawMeta: any): Record<string, any> | undefined {
  const meta = safeJsonParse<Record<string, any> | null>(rawMeta, null);
  if (!meta || typeof meta !== "object") return undefined;
  const cleaned: Record<string, any> = { ...meta };
  if (cleaned.gempClienteCpfCnpj) {
    cleaned.gempClienteCpfCnpj = maskCpfOrKeepCnpj(cleaned.gempClienteCpfCnpj);
  }
  if (cleaned.gempClienteTelefone) {
    cleaned.gempClienteTelefone = maskPhone(cleaned.gempClienteTelefone) || undefined;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function sanitizeTransaction(tx: any, todayStr: string = getTodayBrasilia()) {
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

export function sanitizeMaintenance(os: any) {
  if (!os) return null;

  return {
    id: os.id,
    codigoOS: os.codigoOS || os.id,
    embarcacaoId: os.embarcacaoId,
    embarcacaoNome: os.embarcacaoNome || undefined,
    clienteId: os.clienteId || undefined,
    titulo: os.titulo || os.tipoManutencaoNome || "Manutenção",
    tipoManutencaoNome: os.tipoManutencaoNome || undefined,
    categoria: os.categoria || undefined,
    status: os.status,
    urgencia: os.urgencia || "normal",
    mecanicoNome: os.mecanicoNome || os.mecanico || undefined,
    oficinaNome: os.oficinaNome || undefined,
    dataEntradaOficina: os.dataEntradaOficina || os.dataSaida || undefined,
    previsaoTermino: os.previsaoTermino || undefined,
    dataTermino: os.dataTermino || os.concluidoEm || undefined,
    orcamento: os.orcamento ? Number(os.orcamento) : undefined,
    custoTotal: os.custoTotal ? Number(os.custoTotal) : (os.custo ? Number(os.custo) : undefined),
    descricaoServico: os.descricaoServico || undefined,
    horasMotorAtual: os.horasMotorAtual ? Number(os.horasMotorAtual) : undefined,
    proximaRevisaoHoras: os.proximaRevisaoHoras ? Number(os.proximaRevisaoHoras) : undefined,
  };
}
