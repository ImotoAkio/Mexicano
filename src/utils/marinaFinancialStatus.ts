import type { BoatFinancialBlockInfo } from './financeOverdue';

export interface MarinaFinancialBlocksMap {
  byBoatId: Record<string, BoatFinancialBlockInfo>;
  byBoatClient: Record<string, BoatFinancialBlockInfo>;
  loaded: boolean;
}

export const EMPTY_MARINA_FINANCIAL_BLOCKS: MarinaFinancialBlocksMap = {
  byBoatId: {},
  byBoatClient: {},
  loaded: false,
};

export type ReservationFinancialStatusKind =
  | 'em_dia'
  | 'inadimplente'
  | 'alerta_cliente'
  | 'verificando'
  | 'nao_aplicavel';

export interface ReservationFinancialStatus {
  status: ReservationFinancialStatusKind;
  blocksLaunch: boolean;
  label: string;
  shortLabel: string;
  detail: string;
  blockInfo: BoatFinancialBlockInfo | null;
}

export function formatDueDateBR(ymd?: string | null): string {
  if (!ymd) return '';
  const m = String(ymd).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export async function fetchMarinaFinancialBlocks(
  forceRefresh = false
): Promise<MarinaFinancialBlocksMap | null> {
  try {
    const token = localStorage.getItem('admin_token');
    if (!token || token === 'null' || token === 'undefined') return null;

    const url = `/api/marina/bloqueios-financeiros${forceRefresh ? '?forceRefresh=true' : ''}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      byBoatId: d?.byBoatId || {},
      byBoatClient: d?.byBoatClient || {},
      loaded: true,
    };
  } catch {
    return null;
  }
}

export function getReservationFinancialStatus({
  reserva,
  client,
  boatBlocks,
}: {
  reserva: any;
  client?: any;
  boatBlocks?: MarinaFinancialBlocksMap | null;
}): ReservationFinancialStatus {
  if (!reserva) {
    return {
      status: 'nao_aplicavel',
      blocksLaunch: false,
      label: 'N/A',
      shortLabel: 'N/A',
      detail: '',
      blockInfo: null,
    };
  }

  const origem = String(reserva.origem || '').toLowerCase().trim();
  const boatId = reserva.embarcacaoId ? String(reserva.embarcacaoId).trim() : '';
  const rawClientId = reserva.clienteId ? String(reserva.clienteId).trim() : '';
  const normClientId = rawClientId.toLowerCase();

  if (
    origem === 'avulso' ||
    origem === 'passeios_vale' ||
    origem === 'comercial' ||
    !boatId ||
    boatId === 'embarcacao_avulsa' ||
    normClientId === 'cli_112' ||
    normClientId === 'cliente_passeios_vale' ||
    normClientId === 'mexicano' ||
    normClientId.startsWith('mexicano_')
  ) {
    return {
      status: 'nao_aplicavel',
      blocksLaunch: false,
      label: 'Não aplicável',
      shortLabel: 'N/A',
      detail: '',
      blockInfo: null,
    };
  }

  const isRealClient =
    Boolean(rawClientId) &&
    normClientId !== 'cliente_avulso' &&
    normClientId !== 'cliente_marina';

  if (isRealClient) {
    const bc = boatBlocks?.byBoatClient?.[`${boatId}::${rawClientId}`];
    if (bc?.blocked) {
      return {
        status: 'inadimplente',
        blocksLaunch: true,
        label: 'Inadimplente',
        shortLabel: 'Inadimplente',
        detail: bc.motivo || 'Cliente com pendência financeira vencida.',
        blockInfo: bc,
      };
    }
  }

  const bb = boatBlocks?.byBoatId?.[boatId];
  if (bb?.isBoatWideBlock) {
    return {
      status: 'inadimplente',
      blocksLaunch: true,
      label: 'Inadimplente',
      shortLabel: 'Inadimplente',
      detail: bb.motivo || 'Embarcação bloqueada por pendência financeira vencida.',
      blockInfo: bb,
    };
  }

  const clientStatus = String(
    client?.statusFinanceiro || reserva?.clienteStatusFinanceiro || ''
  )
    .toLowerCase()
    .trim();

  if (clientStatus === 'inadimplente') {
    return {
      status: 'alerta_cliente',
      blocksLaunch: false,
      label: 'Pendência Fin.',
      shortLabel: 'Pendência Fin.',
      detail:
        'Cliente possui inadimplência em outro cadastro/embarcação. Confira com o financeiro/gerente antes de descer.',
      blockInfo: null,
    };
  }

  if (!boatBlocks?.loaded) {
    return {
      status: 'verificando',
      blocksLaunch: false,
      label: 'Verificando...',
      shortLabel: '...',
      detail: 'Consultando situação financeira do cliente...',
      blockInfo: null,
    };
  }

  return {
    status: 'em_dia',
    blocksLaunch: false,
    label: 'Em dia',
    shortLabel: 'Em dia',
    detail: 'Cliente sem inadimplência — liberado para descida.',
    blockInfo: null,
  };
}
