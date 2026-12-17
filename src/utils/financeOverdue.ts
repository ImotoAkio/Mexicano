export const CLOSED_FINANCIAL_STATUSES = [
  'pago',
  'cancelado',
  'realizado',
  'estornado',
  'negociado',
] as const;

export function getTodayBrasiliaStr(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
  } catch {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

export function normalizeDueDateYMD(raw: any): string {
  if (!raw) return '';
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return '';
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return '';

  const isoPrefix = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) {
    return isoPrefix[1];
  }

  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  return '';
}

export function isTransactionClosed(tx: any): boolean {
  const st = String(tx?.status || '').toLowerCase().trim();
  return (CLOSED_FINANCIAL_STATUSES as readonly string[]).includes(st);
}

export function parseFinancialRate(raw: any, fallback: number): number {
  if (raw === null || raw === undefined) return fallback;
  const trimmed = String(raw).trim().replace(',', '.');
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

export function getTransactionBaseAmount(tx: any): number {
  if (!tx) return 0;
  if (
    tx.valorSaldo !== null &&
    tx.valorSaldo !== undefined &&
    Number(tx.valorSaldo) > 0 &&
    Number(tx.valorPago || 0) > 0
  ) {
    return Number(tx.valorSaldo);
  }
  return Number(tx.valor || 0);
}

export function isTransactionPendingConference(tx: any): boolean {
  if (!tx) return false;
  const st = String(tx.status || '').toLowerCase().trim();
  const confStatus = String(tx.conferenciaStatus || tx.metadata?.conferencia?.status || '').toLowerCase().trim();
  return st === 'aguardando_aprovacao' || confStatus === 'pendente' || confStatus === 'rejeitado';
}

export const TAXA_ADM_BLOCK_GRACE_DAYS = 3;

export function subtractDaysYMD(ymd: string, days: number): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
}

function normalizeSearchText(raw: any): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();
}

export function isTaxaAdministracaoTransaction(tx: any): boolean {
  if (!tx) return false;

  const grupo = String(tx.grupoParcelamentoId || '').toUpperCase().trim();
  if (grupo.startsWith('GRP-ADM-')) return true;

  const destino = String(tx.asaasRepasseDestinoId || '').trim();
  if (destino === 'dest_vale_taxa_adm') return true;

  const planoId = String(tx.planoContasId || '').trim();
  if (planoId === 'gemp_pc_1_00_005' || planoId === 'gemp_pc_3_00_011') return true;

  const planoCodigo = String(tx.planoContasCodigo || '').trim();
  if (planoCodigo === '1.00.005' || planoCodigo === '3.00.011' || planoCodigo === '20') return true;

  let metaObj: any = tx.metadata;
  if (typeof metaObj === 'string' && metaObj.trim()) {
    try {
      metaObj = JSON.parse(metaObj);
    } catch {
      metaObj = null;
    }
  }
  if (metaObj && typeof metaObj === 'object') {
    const tipoVenda = normalizeSearchText(metaObj.tipoLancamentoVenda);
    if (tipoVenda === 'taxa administracao') return true;
  }

  const catNorm = normalizeSearchText(tx.categoria);
  const planoNorm = normalizeSearchText(tx.planoContasNome || tx.planoContas);
  const descNorm = normalizeSearchText(tx.descricao);
  const taxaAdmRegex = /\btaxas?\s*(de\s*)?admin|\btaxas?\s*adm\b/;

  return (
    taxaAdmRegex.test(catNorm) ||
    taxaAdmRegex.test(planoNorm) ||
    taxaAdmRegex.test(descNorm)
  );
}

export function isTransactionStrictlyOverdue(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionPendingConference(tx)) return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  if (dueYmd) {
    return dueYmd < todayStr;
  }

  const st = String(tx.status || '').toLowerCase().trim();
  return st === 'vencido' || st === 'atrasado';
}

/**
 * Regra de bloqueio do cliente por inadimplência:
 * - Taxa de Administração: só bloqueia quando vencida há mais de 3 dias (dueYmd < todayStr - 3 dias).
 * - Demais cobranças: bloqueia a partir do vencimento normal (dia seguinte ao vencimento: dueYmd < todayStr).
 */
export function isTransactionBlockingClient(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!isTransactionStrictlyOverdue(tx, todayStr)) return false;

  if (isTaxaAdministracaoTransaction(tx)) {
    const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
    if (dueYmd) {
      const graceCutoff = subtractDaysYMD(todayStr, TAXA_ADM_BLOCK_GRACE_DAYS);
      return dueYmd < graceCutoff;
    }
  }

  return true;
}

export function isTransactionDueToday(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionPendingConference(tx)) return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  return Boolean(dueYmd && dueYmd === todayStr);
}

export function isTransactionUpcoming(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;
  return !isTransactionStrictlyOverdue(tx, todayStr);
}

export function isBlockingReservationTransaction(
  tx: any,
  reservaId?: string | null,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx || !reservaId) return false;
  if (String(tx.reservaId || '') !== String(reservaId)) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  return !dueYmd || dueYmd <= todayStr;
}

export type EmpresaScope = 'MARINA' | 'VALE' | 'OTHER';

export function normalizeEmpresaScope(
  empresa?: string | null,
  origemEmpresa?: string | null
): EmpresaScope {
  const orig = String(origemEmpresa || '').toUpperCase().trim();
  if (orig === 'MARINA') return 'MARINA';
  if (orig === 'VALE_ADMINISTRADORA' || orig === 'MEXICANO' || orig === 'VALE') return 'VALE';

  const emp = String(empresa || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
  if (emp.includes('MARINA')) return 'MARINA';
  if (emp.includes('VALE') || emp.includes('MEXICANO')) return 'VALE';
  return 'OTHER';
}

export function getBoatCompanyScopes(boat: any): {
  isMarina: boolean;
  isVale: boolean;
  isMarinaOnly: boolean;
} {
  const rawEmpresas = Array.isArray(boat?.empresas) && boat.empresas.length > 0 ? boat.empresas : ['VALE'];
  const norm = rawEmpresas.map((e: any) => String(e || '').toUpperCase().trim());
  const isMarina = norm.includes('MARINA');
  const isVale = norm.includes('VALE') || norm.includes('MEXICANO');
  return {
    isMarina,
    isVale,
    isMarinaOnly: isMarina && !isVale,
  };
}

function isInternalEntityRef(idOrName?: string | null): boolean {
  const s = String(idOrName || '').toLowerCase().trim();
  if (!s) return true;
  return (
    s === 'cli_112' ||
    s === 'cliente_passeios_vale' ||
    s === 'mexicano' ||
    s === 'cliente_avulso' ||
    s === 'cliente_marina' ||
    s === 'embarcacao_avulsa' ||
    s.startsWith('mexicano_') ||
    s.includes('mexicano lanchas') ||
    s.includes('vale administradora')
  );
}

export function getBoatLinkedOwnerIds(boat: any, clients: any[] = []): string[] {
  if (!boat?.id) return [];
  const ownerSet = new Set<string>();

  let donosArr: any[] = [];
  if (Array.isArray(boat.donos)) {
    donosArr = boat.donos;
  } else if (typeof boat.donos === 'string' && boat.donos.trim()) {
    try {
      const parsed = JSON.parse(boat.donos);
      if (Array.isArray(parsed)) donosArr = parsed;
    } catch {}
  }

  for (const d of donosArr) {
    const id = typeof d === 'string' ? d : d?.id;
    if (id && !isInternalEntityRef(id)) ownerSet.add(String(id));
  }
  if (boat.clienteId && !isInternalEntityRef(boat.clienteId)) {
    ownerSet.add(String(boat.clienteId));
  }

  for (const c of clients || []) {
    if (!c?.id || isInternalEntityRef(c.id) || isInternalEntityRef(c.nome)) continue;
    let ebs: any[] = [];
    if (Array.isArray(c.embarcacoes)) {
      ebs = c.embarcacoes;
    } else if (typeof c.embarcacoes === 'string' && c.embarcacoes.trim()) {
      try {
        const parsed = JSON.parse(c.embarcacoes);
        if (Array.isArray(parsed)) ebs = parsed;
      } catch {}
    }
    const matchesPrimary = c.embarcacaoId && String(c.embarcacaoId) === String(boat.id);
    const matchesArr = ebs.some((eb: any) => eb && String(eb.embarcacaoId) === String(boat.id));
    if (matchesPrimary || matchesArr) {
      ownerSet.add(String(c.id));
    }
  }

  return Array.from(ownerSet);
}

export interface BoatBlockingTransactionSummary {
  id: string;
  descricao: string;
  valor: number;
  dataVencimento: string;
  empresa: string;
  categoria: string;
  clienteId: string | null;
  embarcacaoId: string | null;
}

export interface BoatFinancialBlockInfo {
  blocked: boolean;
  isBoatWideBlock: boolean;
  blockedOwnerIds: string[];
  totalVencido: number;
  qtdTitulosVencidos: number;
  oldestDueDate: string | null;
  needsBoatAttribution: boolean;
  titulos: BoatBlockingTransactionSummary[];
  motivo: string;
}

export function getBoatFinancialBlockInfo(params: {
  boat: any;
  clienteId?: string | null;
  clients?: any[];
  boats?: any[];
  transacoes: any[];
  todayStr?: string;
}): BoatFinancialBlockInfo {
  const { boat, clienteId, clients = [], boats = [], transacoes = [] } = params;
  const todayStr = params.todayStr || getTodayBrasiliaStr();

  const emptyResult: BoatFinancialBlockInfo = {
    blocked: false,
    isBoatWideBlock: false,
    blockedOwnerIds: [],
    totalVencido: 0,
    qtdTitulosVencidos: 0,
    oldestDueDate: null,
    needsBoatAttribution: false,
    titulos: [],
    motivo: '',
  };

  if (!boat || !boat.id || boat.id === 'embarcacao_avulsa') {
    return emptyResult;
  }

  const { isMarinaOnly, isVale } = getBoatCompanyScopes(boat);
  const ownerIds = getBoatLinkedOwnerIds(boat, clients);
  const targetClientId =
    clienteId && !isInternalEntityRef(clienteId) ? String(clienteId) : null;
  const ownerSet = new Set<string>(ownerIds);
  if (targetClientId) ownerSet.add(targetClientId);

  const boatById = new Map<string, any>();
  for (const b of boats) {
    if (b?.id) boatById.set(String(b.id), b);
  }
  boatById.set(String(boat.id), boat);

  const overdueTxs = (transacoes || []).filter((tx) =>
    isTransactionBlockingClient(tx, todayStr)
  );

  const matchedTxs: any[] = [];
  const blockedOwnersSet = new Set<string>();
  let isBoatWideBlock = false;
  let needsBoatAttribution = false;

  for (const tx of overdueTxs) {
    const txBoatId = tx.embarcacaoId ? String(tx.embarcacaoId) : null;
    const txClientId = tx.clienteId ? String(tx.clienteId) : null;
    const txScope = normalizeEmpresaScope(tx.empresa, tx.origem_empresa);

    if (isMarinaOnly) {
      // Caso A: Embarcação particular da Marina
      // 1. Título vinculado diretamente a esta embarcação -> bloqueia a embarcação e todos os donos
      if (txBoatId && txBoatId === String(boat.id)) {
        matchedTxs.push(tx);
        isBoatWideBlock = true;
        ownerIds.forEach((oid) => blockedOwnersSet.add(oid));
        if (txClientId) blockedOwnersSet.add(txClientId);
        continue;
      }

      // 2. Título sem embarcação vinculada, da MARINA, pertencente a algum dono desta embarcação
      if (!txBoatId && txScope === 'MARINA' && txClientId && ownerSet.has(txClientId)) {
        // Verifica se o cliente possui 2+ embarcações exclusivas da Marina para sinalizar atribuição
        let marinaBoatsCount = 0;
        for (const b of boatById.values()) {
          const bScopes = getBoatCompanyScopes(b);
          if (!bScopes.isMarinaOnly) continue;
          const bOwners = getBoatLinkedOwnerIds(b, clients);
          if (bOwners.includes(txClientId)) marinaBoatsCount++;
        }
        if (marinaBoatsCount > 1) {
          needsBoatAttribution = true;
        }
        matchedTxs.push(tx);
        isBoatWideBlock = true;
        ownerIds.forEach((oid) => blockedOwnersSet.add(oid));
        blockedOwnersSet.add(txClientId);
      }
    } else if (isVale) {
      // Caso B: Embarcação de Cota (Vale Administradora) ou compartilhada com Vale
      if (targetClientId) {
        // Bloqueio individualizado para o cotista que está solicitando saída/reserva
        if (txBoatId === String(boat.id) && txClientId === targetClientId) {
          matchedTxs.push(tx);
          blockedOwnersSet.add(targetClientId);
        } else if (!txBoatId && txScope === 'VALE' && txClientId === targetClientId) {
          matchedTxs.push(tx);
          blockedOwnersSet.add(targetClientId);
        }
      } else {
        // Visão agregada por embarcação (painel da Marina / lista de frota)
        // Em embarcações de cota (Vale), apenas títulos vinculados a cotistas ativos da embarcação
        // devem compor o bloqueio agregado; títulos sem clienteId (ex: ex-cotista inativo do GEMP)
        // não podem gerar bloqueio geral da embarcação nem bloquear os demais cotistas.
        if (txBoatId === String(boat.id)) {
          if (txClientId && (ownerSet.size === 0 || ownerSet.has(txClientId))) {
            matchedTxs.push(tx);
            blockedOwnersSet.add(txClientId);
          }
        } else if (!txBoatId && txScope === 'VALE' && txClientId && ownerSet.has(txClientId)) {
          matchedTxs.push(tx);
          blockedOwnersSet.add(txClientId);
        }
      }
    }
  }

  if (matchedTxs.length === 0) {
    return emptyResult;
  }

  const titulos: BoatBlockingTransactionSummary[] = [];
  let totalVencido = 0;
  let oldestDueDate: string | null = null;

  for (const tx of matchedTxs) {
    const val = getTransactionBaseAmount(tx);
    const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
    totalVencido += val;
    if (dueYmd && (!oldestDueDate || dueYmd < oldestDueDate)) {
      oldestDueDate = dueYmd;
    }
    titulos.push({
      id: String(tx.id),
      descricao: String(tx.descricao || tx.categoria || 'Título em aberto'),
      valor: Number(val.toFixed(2)),
      dataVencimento: dueYmd,
      empresa: String(tx.empresa || ''),
      categoria: String(tx.categoria || ''),
      clienteId: tx.clienteId ? String(tx.clienteId) : null,
      embarcacaoId: tx.embarcacaoId ? String(tx.embarcacaoId) : null,
    });
  }

  totalVencido = Number(totalVencido.toFixed(2));
  const qtd = titulos.length;
  const formattedVal = totalVencido.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const baseMotivo = isMarinaOnly
    ? `Embarcação bloqueada por ${qtd} título(s) vencido(s) totalizando ${formattedVal}.`
    : targetClientId
    ? `Cotista bloqueado nesta embarcação por ${qtd} título(s) vencido(s) totalizando ${formattedVal}.`
    : `Há ${qtd} título(s) vencido(s) (${formattedVal}) vinculado(s) a cotista(s) desta embarcação.`;

  const motivo = needsBoatAttribution
    ? `${baseMotivo} (Obs.: há título da Marina sem embarcação vinculada; atribua à embarcação correta no Financeiro se necessário.)`
    : baseMotivo;

  return {
    blocked: true,
    isBoatWideBlock,
    blockedOwnerIds: Array.from(blockedOwnersSet),
    totalVencido,
    qtdTitulosVencidos: qtd,
    oldestDueDate,
    needsBoatAttribution,
    titulos,
    motivo,
  };
}

export function buildAllBoatsFinancialBlocksMap(params: {
  boats: any[];
  clients: any[];
  transacoes: any[];
  todayStr?: string;
}): {
  byBoatId: Record<string, BoatFinancialBlockInfo>;
  byBoatClient: Record<string, BoatFinancialBlockInfo>;
} {
  const { boats = [], clients = [], transacoes = [] } = params;
  const todayStr = params.todayStr || getTodayBrasiliaStr();
  const byBoatId: Record<string, BoatFinancialBlockInfo> = {};
  const byBoatClient: Record<string, BoatFinancialBlockInfo> = {};

  for (const boat of boats) {
    if (!boat?.id) continue;
    const boatInfo = getBoatFinancialBlockInfo({
      boat,
      clients,
      boats,
      transacoes,
      todayStr,
    });
    if (boatInfo.blocked) {
      byBoatId[String(boat.id)] = boatInfo;
    }

    const ownerIds = getBoatLinkedOwnerIds(boat, clients);
    for (const ownerId of ownerIds) {
      const clientInfo = getBoatFinancialBlockInfo({
        boat,
        clienteId: ownerId,
        clients,
        boats,
        transacoes,
        todayStr,
      });
      if (clientInfo.blocked) {
        byBoatClient[`${boat.id}::${ownerId}`] = clientInfo;
      }
    }
  }

  return { byBoatId, byBoatClient };
}
