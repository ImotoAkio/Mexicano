export interface AcessoriosSolicitados {
  levarAcessorios?: boolean;
  tenda?: boolean;
  mesa?: boolean;
  churrasqueira?: boolean;
  bancos?: number;
  gelo?: boolean;
}

export interface AcessoriosDisponiveis {
  tenda: boolean;
  mesa: boolean;
  churrasqueira: boolean;
  bancosCadeiras: boolean;
}

export type AcessoriosStatus =
  | 'com_acessorios'
  | 'sem_acessorios_confirmado'
  | 'aguardando_confirmacao'
  | 'nao_aplicavel';

export interface AcessorioItemBadge {
  key: 'tenda' | 'mesa' | 'churrasqueira' | 'bancos' | 'gelo';
  label: string;
  shortLabel: string;
  count?: number;
}

export interface AcessoriosResumoReserva {
  status: AcessoriosStatus;
  items: AcessorioItemBadge[];
  textSummary: string;
  raw: AcessoriosSolicitados | null;
  hasAvailableQuotaAcessorios: boolean;
}

export interface AcessoriosDiaTotais {
  totalReservasComAcessorios: number;
  pendentesDescidaComAcessorios: number;
  totalReservasSemAcessoriosConfirmado: number;
  totalTendas: number;
  totalMesas: number;
  totalChurrasqueiras: number;
  totalCadeiras: number;
  totalGelo: number;
  pendentesTendas: number;
  pendentesMesas: number;
  pendentesChurrasqueiras: number;
  pendentesCadeiras: number;
  pendentesGelo: number;
}

export function parseAcessoriosSolicitados(raw: any): AcessoriosSolicitados | null {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return null;
  }
  return {
    levarAcessorios: typeof obj.levarAcessorios === 'boolean' ? obj.levarAcessorios : undefined,
    tenda: Boolean(obj.tenda),
    mesa: Boolean(obj.mesa),
    churrasqueira: Boolean(obj.churrasqueira),
    bancos: Number(obj.bancos) > 0 ? Number(obj.bancos) : 0,
    gelo: Boolean(obj.gelo),
  };
}

export function getClientBoatAvailableAcessorios(
  client: any,
  embarcacaoId?: string,
  boat?: any
): AcessoriosDisponiveis | null {
  const rawTipo = String(boat?.tipo || '').toLowerCase();
  const rawNome = String(boat?.nome || '').toLowerCase();
  if (rawTipo === 'jet' || rawNome.includes('jet')) {
    return null;
  }

  const eb =
    Array.isArray(client?.embarcacoes) && embarcacaoId
      ? client.embarcacoes.find((e: any) => e.embarcacaoId === embarcacaoId)
      : undefined;

  const ac =
    eb?.acessorios ||
    (client?.embarcacaoId === embarcacaoId ? client?.acessorios : undefined);

  if (!ac || typeof ac !== 'object') {
    return null;
  }

  const hasAny = Boolean(ac.tenda || ac.mesa || ac.churrasqueira || ac.bancosCadeiras);
  if (!hasAny) {
    return null;
  }

  return {
    tenda: Boolean(ac.tenda),
    mesa: Boolean(ac.mesa),
    churrasqueira: Boolean(ac.churrasqueira),
    bancosCadeiras: Boolean(ac.bancosCadeiras),
  };
}

export function getAcessoriosItems(parsed: AcessoriosSolicitados | null): AcessorioItemBadge[] {
  if (!parsed) return [];
  const items: AcessorioItemBadge[] = [];

  if (parsed.tenda) {
    items.push({ key: 'tenda', label: 'Tenda', shortLabel: 'Tenda' });
  }
  if (parsed.mesa) {
    items.push({ key: 'mesa', label: 'Mesa', shortLabel: 'Mesa' });
  }
  if (parsed.churrasqueira) {
    items.push({ key: 'churrasqueira', label: 'Churrasqueira', shortLabel: 'Churrasq.' });
  }
  const bancosCount = Number(parsed.bancos) || 0;
  if (bancosCount > 0) {
    items.push({
      key: 'bancos',
      label: `${bancosCount} ${bancosCount === 1 ? 'Cadeira' : 'Cadeiras'}`,
      shortLabel: `${bancosCount} Cad.`,
      count: bancosCount,
    });
  }
  if (parsed.gelo) {
    items.push({ key: 'gelo', label: 'Gelo', shortLabel: 'Gelo' });
  }

  return items;
}

export function analyzeReservaAcessorios(
  reserva: any,
  client?: any,
  boat?: any
): AcessoriosResumoReserva {
  const parsed = parseAcessoriosSolicitados(reserva?.acessoriosSolicitados);
  const available = getClientBoatAvailableAcessorios(client, reserva?.embarcacaoId, boat);
  const items = getAcessoriosItems(parsed);
  const hasAvailableQuotaAcessorios = available !== null;

  if (items.length > 0) {
    return {
      status: 'com_acessorios',
      items,
      textSummary: items.map((i) => i.label).join(', '),
      raw: parsed,
      hasAvailableQuotaAcessorios,
    };
  }

  if (parsed !== null) {
    return {
      status: 'sem_acessorios_confirmado',
      items: [],
      textSummary: 'Sem acessórios',
      raw: parsed,
      hasAvailableQuotaAcessorios,
    };
  }

  if (available !== null) {
    const isConfirmed =
      reserva?.status === 'confirmado' || reserva?.statusMarina === 'confirmada';
    if (isConfirmed) {
      return {
        status: 'sem_acessorios_confirmado',
        items: [],
        textSummary: 'Sem acessórios',
        raw: null,
        hasAvailableQuotaAcessorios,
      };
    }
    return {
      status: 'aguardando_confirmacao',
      items: [],
      textSummary: 'A definir no check-in',
      raw: null,
      hasAvailableQuotaAcessorios,
    };
  }

  return {
    status: 'nao_aplicavel',
    items: [],
    textSummary: '',
    raw: null,
    hasAvailableQuotaAcessorios: false,
  };
}

function isPendenteDescida(r: any): boolean {
  return (
    !r?.horaDescida &&
    !r?.horaSaida &&
    !r?.horaChegada &&
    !r?.horaSubida &&
    r?.statusMarina !== 'pronta' &&
    r?.statusMarina !== 'guardada' &&
    r?.statusOperacional !== 'pronto_na_agua' &&
    r?.statusOperacional !== 'guardado'
  );
}

export function aggregateDayAcessorios(
  reservas: any[],
  getCliente?: (id: string) => any,
  getEmbarcacao?: (id: string) => any
): AcessoriosDiaTotais {
  const totals: AcessoriosDiaTotais = {
    totalReservasComAcessorios: 0,
    pendentesDescidaComAcessorios: 0,
    totalReservasSemAcessoriosConfirmado: 0,
    totalTendas: 0,
    totalMesas: 0,
    totalChurrasqueiras: 0,
    totalCadeiras: 0,
    totalGelo: 0,
    pendentesTendas: 0,
    pendentesMesas: 0,
    pendentesChurrasqueiras: 0,
    pendentesCadeiras: 0,
    pendentesGelo: 0,
  };

  for (const r of reservas || []) {
    if (!r || r.status === 'cancelado' || r.statusMarina === 'cancelada') {
      continue;
    }
    const client = getCliente ? getCliente(r.clienteId) : r.cliente;
    const boat = getEmbarcacao ? getEmbarcacao(r.embarcacaoId) : r.embarcacao;
    const resumo = analyzeReservaAcessorios(r, client, boat);

    if (resumo.status === 'sem_acessorios_confirmado') {
      totals.totalReservasSemAcessoriosConfirmado += 1;
      continue;
    }

    if (resumo.status !== 'com_acessorios' || !resumo.raw) {
      continue;
    }

    const pendente = isPendenteDescida(r);
    const raw = resumo.raw;
    const tendaCount = raw.tenda ? 1 : 0;
    const mesaCount = raw.mesa ? 1 : 0;
    const churrasqCount = raw.churrasqueira ? 1 : 0;
    const cadeirasCount = Number(raw.bancos) > 0 ? Number(raw.bancos) : 0;
    const geloCount = raw.gelo ? 1 : 0;

    totals.totalReservasComAcessorios += 1;
    totals.totalTendas += tendaCount;
    totals.totalMesas += mesaCount;
    totals.totalChurrasqueiras += churrasqCount;
    totals.totalCadeiras += cadeirasCount;
    totals.totalGelo += geloCount;

    if (pendente) {
      totals.pendentesDescidaComAcessorios += 1;
      totals.pendentesTendas += tendaCount;
      totals.pendentesMesas += mesaCount;
      totals.pendentesChurrasqueiras += churrasqCount;
      totals.pendentesCadeiras += cadeirasCount;
      totals.pendentesGelo += geloCount;
    }
  }

  return totals;
}
