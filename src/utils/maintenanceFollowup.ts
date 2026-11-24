import { Embarcacao, Manutencao, Reserva } from '../types';
import { doesOSBlockBoat, getBoatCode } from './boatUtils';

function toLocalYmd(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseCalendarDate(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function parseTimestamp(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function diffCalendarDays(fromIso: string, toIso: string): number {
  const fromDt = parseCalendarDate(fromIso);
  const toDt = parseCalendarDate(toIso);
  if (!fromDt || !toDt) return 0;
  return Math.round((toDt.getTime() - fromDt.getTime()) / (1000 * 60 * 60 * 24));
}

export function addDaysToIsoDate(baseIso: string | null | undefined, days: number): string {
  const base = parseCalendarDate(baseIso) || new Date();
  const shifted = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return toLocalYmd(shifted);
}

export function formatDateShortBR(iso?: string | null): string {
  if (!iso || typeof iso !== 'string') return '—';
  const ymd = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[3]}/${ymd[2]}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDateBRPure(iso?: string | null): string {
  if (!iso || typeof iso !== 'string') return '—';
  const ymd = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('pt-BR');
}

export interface BoatBlockDurationInfo {
  isBlockingNow: boolean;
  startIso: string | null;
  endIso: string | null;
  totalHours: number;
  days: number;
  hours: number;
  label: string;
  shortLabel: string;
  forecastIso: string | null;
  hasForecast: boolean;
}

export function resolveOSBlockStartIso(os: Partial<Manutencao>): string | null {
  if (os.dataInicioBloqueio && String(os.dataInicioBloqueio).trim()) {
    return String(os.dataInicioBloqueio).trim();
  }
  const mode = os.modoBloqueio || 'imediato';
  if (mode === 'nao_bloqueia') return null;
  if (mode === 'na_execucao') {
    if (os.dataInicioServico && String(os.dataInicioServico).trim()) {
      return String(os.dataInicioServico).trim();
    }
    if (os.dataEntradaOficina && String(os.dataEntradaOficina).trim() && (os.status === 'em_execucao' || os.status === 'concluido')) {
      return String(os.dataEntradaOficina).trim();
    }
    if (os.status === 'em_execucao') {
      return (os.dataSaida || os.createdAt || null) as string | null;
    }
    return null;
  }
  return (os.dataSaida || os.createdAt || null) as string | null;
}

export function getOSBlockDuration(os: Partial<Manutencao>, nowMs: number = Date.now()): BoatBlockDurationInfo {
  const isBlockingNow = doesOSBlockBoat(os as any);
  const startIso = resolveOSBlockStartIso(os);
  const endIso = isBlockingNow
    ? null
    : ((os.dataFimBloqueio || os.dataConclusao || os.concluidoEm || null) as string | null);

  const forecastRaw = os.prazoEntrega || os.previsaoTermino || null;
  const forecastIso = forecastRaw && String(forecastRaw).trim() ? String(forecastRaw).trim() : null;
  const hasForecast = Boolean(forecastIso);

  const startDt = parseTimestamp(startIso);
  if (!startDt || (!isBlockingNow && !endIso)) {
    return {
      isBlockingNow,
      startIso,
      endIso,
      totalHours: 0,
      days: 0,
      hours: 0,
      label: isBlockingNow ? 'Bloqueada hoje' : '',
      shortLabel: isBlockingNow ? 'Bloq. hoje' : '',
      forecastIso,
      hasForecast,
    };
  }

  const endDt = isBlockingNow ? new Date(nowMs) : (parseTimestamp(endIso) || new Date(nowMs));
  const diffMs = Math.max(0, endDt.getTime() - startDt.getTime());
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  let label = '';
  let shortLabel = '';
  if (isBlockingNow) {
    if (days >= 1) {
      label = `Bloqueada há ${days}d`;
      shortLabel = `Bloq. ${days}d`;
    } else if (totalHours >= 1) {
      label = `Bloqueada há ${totalHours}h`;
      shortLabel = `Bloq. ${totalHours}h`;
    } else {
      label = 'Bloqueada hoje';
      shortLabel = 'Bloq. hoje';
    }
  } else {
    if (days >= 1) {
      label = `Ficou ${days}d bloqueada`;
      shortLabel = `Bloq. ${days}d`;
    } else if (totalHours >= 1) {
      label = `Ficou ${totalHours}h bloqueada`;
      shortLabel = `Bloq. ${totalHours}h`;
    } else {
      label = 'Liberada no mesmo dia';
      shortLabel = 'Mesmo dia';
    }
  }

  return {
    isBlockingNow,
    startIso,
    endIso,
    totalHours,
    days,
    hours,
    label,
    shortLabel,
    forecastIso,
    hasForecast,
  };
}

export interface ClientFollowupInfo {
  status: 'overdue' | 'today' | 'ok' | 'none';
  label: string;
  shortLabel: string;
  lastReturnIso: string | null;
  lastReturnSummary: string | null;
  nextReturnIso: string | null;
  daysSinceLastReturn: number | null;
  needsAttention: boolean;
}

export function getClientFollowupStatus(os: Partial<Manutencao>, now: Date = new Date()): ClientFollowupInfo {
  const st = String(os.status || '').toLowerCase();
  const nextReturnRaw = os.proximoRetornoClienteEm ? String(os.proximoRetornoClienteEm).trim() : '';
  const nextReturnIso = nextReturnRaw ? nextReturnRaw.slice(0, 10) : null;

  let lastReturnIso: string | null = os.ultimoRetornoClienteEm ? String(os.ultimoRetornoClienteEm).trim() : null;
  let lastReturnSummary: string | null = os.ultimoRetornoResumo ? String(os.ultimoRetornoResumo).trim() : null;

  if (Array.isArray(os.timeline)) {
    const candidates = os.timeline.filter(
      t => t && t.visivelCliente && ['retorno', 'whatsapp', 'prazo'].includes(String(t.tipo || ''))
    );
    for (const item of candidates) {
      if (!item.data) continue;
      const itemDt = parseTimestamp(item.data);
      const currDt = parseTimestamp(lastReturnIso);
      if (itemDt && (!currDt || itemDt.getTime() > currDt.getTime())) {
        lastReturnIso = item.data;
        if (item.mensagem) lastReturnSummary = item.mensagem;
      }
    }
  }

  if (!lastReturnIso && st === 'aguardando_aprovacao' && os.dataEnvioOrcamento) {
    lastReturnIso = os.dataEnvioOrcamento;
    if (!lastReturnSummary) lastReturnSummary = 'Orçamento enviado para aprovação.';
  }

  if (st === 'concluido' || st === 'concluida' || st === 'reprovado' || st === 'cancelado' || st === 'cancelada') {
    return {
      status: 'none',
      label: '',
      shortLabel: '',
      lastReturnIso,
      lastReturnSummary,
      nextReturnIso,
      daysSinceLastReturn: null,
      needsAttention: false,
    };
  }

  const todayStr = toLocalYmd(now);
  const daysSinceLastReturn = lastReturnIso
    ? Math.max(0, diffCalendarDays(toLocalYmd(parseCalendarDate(lastReturnIso) || now), todayStr))
    : null;

  if (nextReturnIso) {
    const diff = diffCalendarDays(todayStr, nextReturnIso);
    if (diff < 0) {
      const lateDays = Math.abs(diff);
      return {
        status: 'overdue',
        label: `Retorno atrasado (${lateDays}d)`,
        shortLabel: `Retorno -${lateDays}d`,
        lastReturnIso,
        lastReturnSummary,
        nextReturnIso,
        daysSinceLastReturn,
        needsAttention: true,
      };
    }
    if (diff === 0) {
      return {
        status: 'today',
        label: 'Retorno hoje',
        shortLabel: 'Retorno hoje',
        lastReturnIso,
        lastReturnSummary,
        nextReturnIso,
        daysSinceLastReturn,
        needsAttention: true,
      };
    }
    return {
      status: 'ok',
      label: `Próx. retorno ${formatDateShortBR(nextReturnIso)}`,
      shortLabel: `Ret. ${formatDateShortBR(nextReturnIso)}`,
      lastReturnIso,
      lastReturnSummary,
      nextReturnIso,
      daysSinceLastReturn,
      needsAttention: false,
    };
  }

  const isBlocked = doesOSBlockBoat(os as any);
  const threshold = isBlocked ? 2 : 4;

  if (!lastReturnIso) {
    const refIso = os.dataInicioBloqueio || os.dataSaida || os.dataEntradaOficina || os.createdAt || os.dataChamado;
    const refCal = parseCalendarDate(refIso);
    const ageDays = refCal ? Math.max(0, diffCalendarDays(toLocalYmd(refCal), todayStr)) : 0;

    if (ageDays >= threshold) {
      return {
        status: 'overdue',
        label: `Sem retorno há ${ageDays}d`,
        shortLabel: `Sem retorno ${ageDays}d`,
        lastReturnIso: null,
        lastReturnSummary: null,
        nextReturnIso: null,
        daysSinceLastReturn: null,
        needsAttention: true,
      };
    }

    return {
      status: 'none',
      label: isBlocked ? 'Aguardando 1º retorno' : '',
      shortLabel: '',
      lastReturnIso: null,
      lastReturnSummary: null,
      nextReturnIso: null,
      daysSinceLastReturn: null,
      needsAttention: false,
    };
  }

  if (daysSinceLastReturn !== null && daysSinceLastReturn >= threshold + 1) {
    return {
      status: 'overdue',
      label: `Último retorno há ${daysSinceLastReturn}d`,
      shortLabel: `Retorno há ${daysSinceLastReturn}d`,
      lastReturnIso,
      lastReturnSummary,
      nextReturnIso: null,
      daysSinceLastReturn,
      needsAttention: true,
    };
  }

  return {
    status: 'ok',
    label: daysSinceLastReturn === 0 ? 'Retorno enviado hoje' : `Último retorno há ${daysSinceLastReturn}d`,
    shortLabel: daysSinceLastReturn === 0 ? 'Retorno hoje' : `Ret. há ${daysSinceLastReturn}d`,
    lastReturnIso,
    lastReturnSummary,
    nextReturnIso: null,
    daysSinceLastReturn,
    needsAttention: false,
  };
}

export interface BlockedBoatSummary {
  boat: Embarcacao;
  boatId: string;
  boatCode: string;
  blockingOSs: Manutencao[];
  primaryOS: Manutencao | null;
  blockStartIso: string | null;
  blockedHours: number;
  blockedDays: number;
  blockDurationLabel: string;
  forecastIso: string | null;
  hasForecast: boolean;
  forecastStatus: 'overdue' | 'today' | 'soon' | 'ok' | 'missing';
  forecastLabel: string;
  lastReturnIso: string | null;
  lastReturnSummary: string | null;
  nextReturnIso: string | null;
  followupStatus: 'overdue' | 'today' | 'ok' | 'none';
  followupLabel: string;
  needsFollowup: boolean;
  conflictCount: number;
}

function getForecastSummary(forecastIso: string | null, todayStr: string): { status: BlockedBoatSummary['forecastStatus']; label: string } {
  if (!forecastIso) {
    return { status: 'missing', label: 'Sem previsão' };
  }
  const target = parseCalendarDate(forecastIso);
  if (!target) {
    return { status: 'missing', label: 'Sem previsão' };
  }
  const diffDays = diffCalendarDays(todayStr, toLocalYmd(target));
  if (diffDays < 0) return { status: 'overdue', label: `Atrasado ${Math.abs(diffDays)}d` };
  if (diffDays === 0) return { status: 'today', label: 'Previsto hoje' };
  if (diffDays <= 2) return { status: 'soon', label: `Entrega em ${diffDays}d` };
  return { status: 'ok', label: formatDateShortBR(forecastIso) };
}

export function buildBlockedBoatsSummary(
  boats: Embarcacao[],
  manutencoes: Manutencao[],
  reservations: Reserva[],
  now: Date = new Date()
): BlockedBoatSummary[] {
  const todayStr = toLocalYmd(now);
  const nowMs = now.getTime();
  const summaries: BlockedBoatSummary[] = [];

  for (const boat of boats || []) {
    const rawBlocking = (manutencoes || []).filter(m => m.embarcacaoId === boat.id && doesOSBlockBoat(m));
    const isBoatMarkedBlocked = Boolean(boat.emManutencao || boat.statusOperacional === 'em_manutencao');
    if (!isBoatMarkedBlocked && rawBlocking.length === 0) continue;

    // Prioritize blocking OSs needing follow-up or missing forecast first, then earliest block
    const blockingOSs = [...rawBlocking].sort((a, b) => {
      const fa = getClientFollowupStatus(a, now);
      const fb = getClientFollowupStatus(b, now);
      if (fa.needsAttention !== fb.needsAttention) return fa.needsAttention ? -1 : 1;
      const aMissing = !(a.prazoEntrega || a.previsaoTermino);
      const bMissing = !(b.prazoEntrega || b.previsaoTermino);
      if (aMissing !== bMissing) return aMissing ? -1 : 1;
      const sa = resolveOSBlockStartIso(a) || '';
      const sb = resolveOSBlockStartIso(b) || '';
      return sa.localeCompare(sb);
    });

    const primaryOS = blockingOSs[0] || null;

    // Earliest start across all blocking OSs (fallback boat.dataAlteracaoStatus)
    let earliestStartIso: string | null = null;
    let earliestStartMs = Infinity;
    for (const os of blockingOSs) {
      const sIso = resolveOSBlockStartIso(os);
      const sDt = parseTimestamp(sIso);
      if (sDt && sDt.getTime() < earliestStartMs) {
        earliestStartMs = sDt.getTime();
        earliestStartIso = sIso;
      }
    }
    if (!earliestStartIso && boat.dataAlteracaoStatus) {
      earliestStartIso = boat.dataAlteracaoStatus;
      const dt = parseTimestamp(earliestStartIso);
      if (dt) earliestStartMs = dt.getTime();
    }

    const totalHours = earliestStartMs !== Infinity
      ? Math.max(0, Math.floor((nowMs - earliestStartMs) / (1000 * 60 * 60)))
      : 0;
    const blockedDays = Math.floor(totalHours / 24);
    const blockDurationLabel =
      blockedDays >= 1
        ? `Bloqueada há ${blockedDays}d`
        : totalHours >= 1
        ? `Bloqueada há ${totalHours}h`
        : 'Bloqueada hoje';

    // Latest forecast across blocking OSs, fallback boat.previsaoLiberacao
    let forecastIso: string | null = null;
    for (const os of blockingOSs) {
      const f = (os.prazoEntrega || os.previsaoTermino || '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(f) && (!forecastIso || f > forecastIso)) {
        forecastIso = f;
      }
    }
    if (!forecastIso && boat.previsaoLiberacao) {
      const bf = String(boat.previsaoLiberacao).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(bf)) forecastIso = bf;
    }

    const forecastMeta = getForecastSummary(forecastIso, todayStr);

    // Follow-up aggregation across blocking OSs
    let lastReturnIso: string | null = null;
    let lastReturnSummary: string | null = null;
    let lastReturnMs = -1;
    let worstFollowup: ClientFollowupInfo | null = null;
    const statusPriority: Record<ClientFollowupInfo['status'], number> = {
      overdue: 3,
      today: 2,
      none: 1,
      ok: 0,
    };

    for (const os of blockingOSs) {
      const fu = getClientFollowupStatus(os, now);
      if (fu.lastReturnIso) {
        const dt = parseTimestamp(fu.lastReturnIso);
        if (dt && dt.getTime() > lastReturnMs) {
          lastReturnMs = dt.getTime();
          lastReturnIso = fu.lastReturnIso;
          lastReturnSummary = fu.lastReturnSummary;
        }
      }
      if (!worstFollowup || statusPriority[fu.status] > statusPriority[worstFollowup.status]) {
        worstFollowup = fu;
      }
    }

    const followupStatus = worstFollowup?.status || 'none';
    const followupLabel = worstFollowup?.label || (blockingOSs.length === 0 ? 'Sem OS vinculada' : '');
    const needsFollowup = Boolean(worstFollowup?.needsAttention || forecastMeta.status === 'missing');

    // Reservation conflicts up to forecast or +7 days
    const endWindow = forecastIso && forecastIso >= todayStr
      ? forecastIso
      : addDaysToIsoDate(todayStr, 7);

    const conflictCount = (reservations || []).filter(r => {
      if (r.embarcacaoId !== boat.id) return false;
      const st = String(r.status || '').toLowerCase();
      if (st === 'cancelado' || st === 'cancelada' || st === 'cancelled') return false;
      const d = String(r.data || '').slice(0, 10);
      return d >= todayStr && d <= endWindow;
    }).length;

    summaries.push({
      boat,
      boatId: boat.id,
      boatCode: getBoatCode(boat),
      blockingOSs,
      primaryOS,
      blockStartIso: earliestStartIso,
      blockedHours: totalHours,
      blockedDays,
      blockDurationLabel,
      forecastIso,
      hasForecast: forecastMeta.status !== 'missing',
      forecastStatus: forecastMeta.status,
      forecastLabel: forecastMeta.label,
      lastReturnIso,
      lastReturnSummary,
      nextReturnIso: worstFollowup?.nextReturnIso || null,
      followupStatus,
      followupLabel,
      needsFollowup,
      conflictCount,
    });
  }

  return summaries.sort((a, b) => {
    const aUrgent = (a.needsFollowup ? 2 : 0) + (!a.hasForecast ? 2 : 0) + (a.forecastStatus === 'overdue' ? 2 : 0);
    const bUrgent = (b.needsFollowup ? 2 : 0) + (!b.hasForecast ? 2 : 0) + (b.forecastStatus === 'overdue' ? 2 : 0);
    if (aUrgent !== bUrgent) return bUrgent - aUrgent;
    return b.blockedDays - a.blockedDays || b.blockedHours - a.blockedHours;
  });
}

export interface ClientReturnPreset {
  id: 'diagnostico' | 'peca' | 'execucao' | 'novo_prazo' | 'liberacao';
  label: string;
}

export const CLIENT_RETURN_PRESETS: ClientReturnPreset[] = [
  { id: 'diagnostico', label: 'Diagnóstico' },
  { id: 'peca', label: 'Aguard. Peça' },
  { id: 'execucao', label: 'Em Execução' },
  { id: 'novo_prazo', label: 'Novo Prazo' },
  { id: 'liberacao', label: 'Testes / Liberação' },
];

export function buildClientReturnMessage(
  presetId: ClientReturnPreset['id'],
  ctx: {
    boatCode: string;
    osCode: string;
    titulo: string;
    previsaoIso?: string | null;
    blockedDays?: number;
  }
): string {
  const prazoText = ctx.previsaoIso
    ? ` Previsão estimada de liberação: ${formatDateBRPure(ctx.previsaoIso)}.`
    : ' Assim que a oficina confirmar o prazo exato, informaremos por aqui.';

  switch (presetId) {
    case 'diagnostico':
      return `A embarcação ${ctx.boatCode} está em avaliação técnica (${ctx.osCode} — ${ctx.titulo}).${prazoText}`;
    case 'peca':
      return `O serviço da ${ctx.boatCode} (${ctx.osCode} — ${ctx.titulo}) está aguardando chegada de peça/componente para retomada da montagem.${prazoText}`;
    case 'execucao':
      return `Serviço em andamento na ${ctx.boatCode} (${ctx.osCode} — ${ctx.titulo}) com nossa equipe/oficina acompanhando a execução.${prazoText}`;
    case 'novo_prazo':
      return `Atualizamos o cronograma da ${ctx.boatCode} (${ctx.osCode} — ${ctx.titulo}).${prazoText}`;
    case 'liberacao':
      return `A ${ctx.boatCode} entrou na etapa final de testes e conferência (${ctx.osCode} — ${ctx.titulo}) para liberação segura às reservas.${prazoText}`;
    default:
      return `Atualização da embarcação ${ctx.boatCode} (${ctx.osCode} — ${ctx.titulo}).${prazoText}`;
  }
}
