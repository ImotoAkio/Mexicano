export type ReservationStage =
  | 'cancelado'
  | 'guardada'
  | 'retornaram'
  | 'navegando'
  | 'nopier'
  | 'agendados';

export type ForecastUrgency =
  | 'atrasado'
  | 'descer_agora'
  | 'risco_fila'
  | 'em_breve'
  | 'no_prazo'
  | 'sem_previsao'
  | 'retorno_atrasado'
  | 'retorno_proximo'
  | 'neutro';

export type ForecastBadgeTone = 'rose' | 'amber' | 'orange' | 'sky' | 'emerald' | 'slate';

export interface ReservationStatusBadge {
  label: string;
  tone: ForecastBadgeTone;
  detail?: string;
}

export interface TractorEtaInfo {
  etaMin: number;
  etaLabel: string;
  projectedDelayMin: number;
  slotDurationMin: number;
}

export interface ReservationTimingInfo {
  stage: ReservationStage;
  previsaoSaida: string | null;
  previsaoSaidaMin: number | null;
  previsaoChegada: string | null;
  previsaoChegadaMin: number | null;
  isPasseiosVale: boolean;
  isToday: boolean;
  isPastDate: boolean;
  isFutureDate: boolean;
  prepBufferMin: number;
  urgency: ForecastUrgency;
  delayMinutes: number;
  minutesUntilForecast: number | null;
  estimatedLaunchLabel: string | null;
  projectedDelayMin: number;
  isOutOfOrder: boolean;
  descidaDeltaMin: number | null;
  saidaDeltaMin: number | null;
  chegadaDeltaMin: number | null;
  pierWaitMin: number | null;
  departureOverdueAtPierMin: number;
  returnDelayMin: number;
  minutesUntilReturn: number | null;
  statusBadge: ReservationStatusBadge | null;
  priorityScore: number;
}

export interface PeakWindowInfo {
  hour: number;
  label: string;
  count: number;
  totalMinutes: number;
  isCongested: boolean;
}

export interface DayForecastSummary {
  atrasadasDescida: number;
  maxDelayMin: number;
  descerAgora: number;
  riscoFila: number;
  semPrevisao: number;
  noPierAtrasadasSaida: number;
  retornosAtrasados: number;
  retornosProximos: number;
  pontualidadePct: number | null;
  descidasNoPrazo: number;
  totalDescidasComPrevisao: number;
  nextBoatToLaunch: any | null;
  nextBoatOutOfPosition: boolean;
  queueClearTimeLabel: string | null;
  inversionCount: number;
  outOfOrderIds: Set<string>;
  recommendedAgendadosIds: string[];
  peakWindows: PeakWindowInfo[];
  timingById: Map<string, ReservationTimingInfo>;
}

const INVALID_TIME_VALUES = new Set([
  'não informada',
  'nao informada',
  'sem previsão',
  'sem previsao',
  '--:--',
  '---'
]);

export function getBrasiliaNow(): { dateStr: string; minutes: number; timeLabel: string } {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);

    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const year = getPart('year');
    const month = getPart('month');
    const day = getPart('day');
    const rawHour = getPart('hour');
    const hourNum = rawHour === '24' ? 0 : parseInt(rawHour, 10);
    const minNum = parseInt(getPart('minute'), 10);
    const hh = String(isNaN(hourNum) ? 0 : hourNum).padStart(2, '0');
    const mm = String(isNaN(minNum) ? 0 : minNum).padStart(2, '0');

    return {
      dateStr: `${year}-${month}-${day}`,
      minutes: (isNaN(hourNum) ? 0 : hourNum) * 60 + (isNaN(minNum) ? 0 : minNum),
      timeLabel: `${hh}:${mm}`
    };
  } catch {
    const yyyy = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = now.getHours();
    const mi = now.getMinutes();
    return {
      dateStr: `${yyyy}-${mo}-${dd}`,
      minutes: hh * 60 + mi,
      timeLabel: `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`
    };
  }
}

export function parseHHMM(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (INVALID_TIME_VALUES.has(trimmed.toLowerCase())) return null;

  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;

  const hh = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

export function normalizeHHMM(raw?: string | null): string | null {
  const mins = parseHHMM(raw);
  if (mins === null) return null;
  return formatMinutesToHHMM(mins);
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function shiftHHMM(
  raw: string | null | undefined,
  deltaMinutes: number,
  fallbackMinutes = 9 * 60
): string {
  const base = parseHHMM(raw);
  const start = base !== null ? base : fallbackMinutes;
  const shifted = Math.max(5 * 60, Math.min(22 * 60 + 30, start + deltaMinutes));
  return formatMinutesToHHMM(shifted);
}

export function formatDurationCompact(
  minutes: number,
  options?: { verbose?: boolean }
): string {
  const abs = Math.abs(Math.round(minutes));
  const verbose = Boolean(options?.verbose);
  if (abs === 0) return 'agora';
  if (abs < 60) {
    return verbose ? `${abs} min` : `${abs}m`;
  }
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (m === 0) return `${h}h`;
  return verbose ? `${h}h ${m}min` : `${h}h ${m}m`;
}

export function getReservationStage(r: any): ReservationStage {
  if (!r) return 'agendados';
  if (r.status === 'cancelado') return 'cancelado';
  if (r.horaSubida || r.statusMarina === 'guardada') return 'guardada';
  if (r.horaChegada || r.statusMarina === 'chegada' || r.statusOperacional === 'retornou') {
    return 'retornaram';
  }
  if (r.horaSaida || r.statusMarina === 'saida' || r.statusOperacional === 'navegando') {
    return 'navegando';
  }
  if (r.horaDescida) return 'nopier';
  return 'agendados';
}

function isConfirmedReserva(r: any): boolean {
  return r?.status === 'confirmado' || r?.statusMarina === 'confirmada';
}

function compareByCurrentQueue(a: any, b: any): number {
  const posA = Number(a?.posicaoFila) > 0 ? Number(a.posicaoFila) : Number.MAX_SAFE_INTEGER;
  const posB = Number(b?.posicaoFila) > 0 ? Number(b.posicaoFila) : Number.MAX_SAFE_INTEGER;
  if (posA !== posB) return posA - posB;

  const minA = parseHHMM(a?.previsaoSaida);
  const minB = parseHHMM(b?.previsaoSaida);
  if (minA !== null && minB !== null && minA !== minB) return minA - minB;
  if (minA !== null && minB === null) return -1;
  if (minA === null && minB !== null) return 1;

  return String(a?.createdAt || '').localeCompare(String(b?.createdAt || ''));
}

export interface ComputeLaunchSequenceInput {
  activeDayReservations: any[];
  selectedDate: string;
  todayStr: string;
  nowMinutes: number;
  cycleMinutes?: number;
  hasFuelPrep: (r: any) => boolean;
  hasAccessories: (r: any) => boolean;
}

export function computeLaunchSequencePlan({
  activeDayReservations,
  selectedDate,
  todayStr,
  nowMinutes,
  cycleMinutes = 10,
  hasFuelPrep,
  hasAccessories
}: ComputeLaunchSequenceInput): DayForecastSummary {
  const safeCycle = Math.max(3, Math.min(30, Number(cycleMinutes) || 10));
  const isToday = selectedDate === todayStr;
  const isPastDate = selectedDate < todayStr;
  const isFutureDate = selectedDate > todayStr;

  const agendados = activeDayReservations
    .filter((r) => getReservationStage(r) === 'agendados')
    .sort(compareByCurrentQueue);

  const tractorQueue = agendados.filter((r) => r.origem !== 'passeios_vale');

  // 1. Detecção de fila desalinhada com as previsões (inversões na ordem do trator)
  const outOfOrderIds = new Set<string>();
  let inversionCount = 0;

  for (let i = 0; i < tractorQueue.length; i += 1) {
    const a = tractorQueue[i];
    const minA = parseHHMM(a.previsaoSaida);
    for (let j = i + 1; j < tractorQueue.length; j += 1) {
      const b = tractorQueue[j];
      const minB = parseHHMM(b.previsaoSaida);
      if (minA === null && minB !== null) {
        inversionCount += 1;
        outOfOrderIds.add(a.id);
        outOfOrderIds.add(b.id);
      } else if (minA !== null && minB !== null && minB < minA) {
        inversionCount += 1;
        outOfOrderIds.add(a.id);
        outOfOrderIds.add(b.id);
      }
    }
  }

  // 2. Ordem recomendada inteligente para todos os agendados
  const recommendedAgendadosIds = [...agendados]
    .sort((a, b) => {
      const minA = parseHHMM(a.previsaoSaida);
      const minB = parseHHMM(b.previsaoSaida);

      if (minA !== null && minB !== null) {
        if (minA !== minB) return minA - minB;
      } else if (minA !== null && minB === null) {
        return -1;
      } else if (minA === null && minB !== null) {
        return 1;
      }

      const confA = isConfirmedReserva(a) ? 0 : 1;
      const confB = isConfirmedReserva(b) ? 0 : 1;
      if (confA !== confB) return confA - confB;

      return compareByCurrentQueue(a, b);
    })
    .map((r) => r.id);

  // 3. Simulação de ETA do trator na ordem atual da fila
  const tractorEtaById = new Map<string, TractorEtaInfo>();
  let queueClearTimeLabel: string | null = null;

  if (!isPastDate && tractorQueue.length > 0) {
    const firstValidMin = tractorQueue
      .map((r) => parseHHMM(r.previsaoSaida))
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b)[0];

    let cursorMin = isToday
      ? nowMinutes
      : Math.max(420, (firstValidMin !== undefined ? firstValidMin : 480) - 15);

    for (const r of tractorQueue) {
      const prevMin = parseHHMM(r.previsaoSaida);
      const extraPrep = hasFuelPrep(r) || hasAccessories(r) ? 3 : 0;
      const slotDurationMin = safeCycle + extraPrep;
      const effectiveStart = prevMin !== null ? Math.max(cursorMin, prevMin - 15) : cursorMin;
      const etaMin = effectiveStart + slotDurationMin;
      cursorMin = etaMin;

      const projectedDelayMin = prevMin !== null ? Math.max(0, etaMin - prevMin) : 0;
      tractorEtaById.set(r.id, {
        etaMin,
        etaLabel: formatMinutesToHHMM(etaMin),
        projectedDelayMin,
        slotDurationMin
      });
    }

    queueClearTimeLabel = formatMinutesToHHMM(cursorMin);
  }

  // 4. Janelas de pico por hora cheia
  const peakMap = new Map<number, { count: number; totalMinutes: number }>();
  for (const r of tractorQueue) {
    const prevMin = parseHHMM(r.previsaoSaida);
    if (prevMin === null) continue;
    const hour = Math.floor(prevMin / 60);
    const extraPrep = hasFuelPrep(r) || hasAccessories(r) ? 3 : 0;
    const entry = peakMap.get(hour) || { count: 0, totalMinutes: 0 };
    entry.count += 1;
    entry.totalMinutes += safeCycle + extraPrep;
    peakMap.set(hour, entry);
  }

  const congestedCountThreshold = Math.max(4, Math.floor(55 / safeCycle));
  const peakWindows: PeakWindowInfo[] = Array.from(peakMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hour, info]) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}h`,
      count: info.count,
      totalMinutes: info.totalMinutes,
      isCongested: info.totalMinutes > 50 || info.count >= congestedCountThreshold
    }));

  // 5. Análise individual de timing para cada reserva ativa do dia
  const timingById = new Map<string, ReservationTimingInfo>();
  let atrasadasDescida = 0;
  let maxDelayMin = 0;
  let descerAgora = 0;
  let riscoFila = 0;
  let semPrevisao = 0;
  let noPierAtrasadasSaida = 0;
  let retornosAtrasados = 0;
  let retornosProximos = 0;

  let totalDescidasComPrevisao = 0;
  let descidasNoPrazo = 0;

  for (const r of activeDayReservations) {
    const timing = analyzeReservationTiming(r, {
      isToday,
      isPastDate,
      isFutureDate,
      nowMinutes,
      hasFuelPrep: hasFuelPrep(r),
      hasAccessories: hasAccessories(r),
      etaInfo: tractorEtaById.get(r.id),
      isOutOfOrder: outOfOrderIds.has(r.id)
    });

    timingById.set(r.id, timing);

    if (timing.stage === 'agendados') {
      if (timing.urgency === 'atrasado') {
        atrasadasDescida += 1;
        if (timing.delayMinutes > maxDelayMin) maxDelayMin = timing.delayMinutes;
      } else if (timing.urgency === 'descer_agora') {
        descerAgora += 1;
      } else if (timing.urgency === 'risco_fila') {
        riscoFila += 1;
      } else if (timing.urgency === 'sem_previsao') {
        semPrevisao += 1;
      }
    } else if (timing.stage === 'nopier') {
      if (timing.departureOverdueAtPierMin > 0) {
        noPierAtrasadasSaida += 1;
      }
    } else if (timing.stage === 'navegando') {
      if (timing.urgency === 'retorno_atrasado') {
        retornosAtrasados += 1;
      } else if (timing.urgency === 'retorno_proximo') {
        retornosProximos += 1;
      }
    }

    if (!timing.isPasseiosVale && r.horaDescida && timing.descidaDeltaMin !== null) {
      totalDescidasComPrevisao += 1;
      if (timing.descidaDeltaMin <= 0) {
        descidasNoPrazo += 1;
      }
    }
  }

  const pontualidadePct =
    totalDescidasComPrevisao > 0
      ? Math.round((descidasNoPrazo / totalDescidasComPrevisao) * 100)
      : null;

  // 6. Sugestão da próxima embarcação para o trator descer
  let nextBoatToLaunch: any | null = null;
  let nextBoatOutOfPosition = false;

  if (tractorQueue.length > 0) {
    if (isToday) {
      const delayed = tractorQueue
        .filter((r) => timingById.get(r.id)?.urgency === 'atrasado')
        .sort(
          (a, b) =>
            (timingById.get(b.id)?.delayMinutes || 0) - (timingById.get(a.id)?.delayMinutes || 0)
        );
      if (delayed.length > 0) {
        nextBoatToLaunch = delayed[0];
        nextBoatOutOfPosition = delayed[0].id !== tractorQueue[0].id;
      } else {
        const urgent = tractorQueue.filter((r) => {
          const u = timingById.get(r.id)?.urgency;
          return u === 'descer_agora' || u === 'risco_fila';
        });
        if (urgent.length > 0) {
          urgent.sort(
            (a, b) =>
              (timingById.get(a.id)?.previsaoSaidaMin ?? 9999) -
              (timingById.get(b.id)?.previsaoSaidaMin ?? 9999)
          );
          nextBoatToLaunch = urgent[0];
          nextBoatOutOfPosition = urgent[0].id !== tractorQueue[0].id;
        } else {
          nextBoatToLaunch = tractorQueue[0];
        }
      }
    } else {
      nextBoatToLaunch = tractorQueue[0];
    }
  }

  return {
    atrasadasDescida,
    maxDelayMin,
    descerAgora,
    riscoFila,
    semPrevisao,
    noPierAtrasadasSaida,
    retornosAtrasados,
    retornosProximos,
    pontualidadePct,
    descidasNoPrazo,
    totalDescidasComPrevisao,
    nextBoatToLaunch,
    nextBoatOutOfPosition,
    queueClearTimeLabel,
    inversionCount,
    outOfOrderIds,
    recommendedAgendadosIds,
    peakWindows,
    timingById
  };
}

interface AnalyzeContext {
  isToday: boolean;
  isPastDate: boolean;
  isFutureDate: boolean;
  nowMinutes: number;
  hasFuelPrep: boolean;
  hasAccessories: boolean;
  etaInfo?: TractorEtaInfo;
  isOutOfOrder: boolean;
}

export function analyzeReservationTiming(
  r: any,
  ctx: AnalyzeContext
): ReservationTimingInfo {
  const stage = getReservationStage(r);
  const previsaoSaida = normalizeHHMM(r?.previsaoSaida);
  const previsaoSaidaMin = parseHHMM(r?.previsaoSaida);
  const previsaoChegada = normalizeHHMM(r?.previsaoChegada);
  const previsaoChegadaMin = parseHHMM(r?.previsaoChegada);
  const horaDescidaMin = parseHHMM(r?.horaDescida);
  const horaSaidaMin = parseHHMM(r?.horaSaida);
  const horaChegadaMin = parseHHMM(r?.horaChegada);

  const isPasseiosVale = r?.origem === 'passeios_vale';
  const prepBufferMin = 20 + (ctx.hasFuelPrep || ctx.hasAccessories ? 10 : 0);

  const descidaDeltaMin =
    horaDescidaMin !== null && previsaoSaidaMin !== null
      ? horaDescidaMin - previsaoSaidaMin
      : null;
  const saidaDeltaMin =
    horaSaidaMin !== null && previsaoSaidaMin !== null
      ? horaSaidaMin - previsaoSaidaMin
      : null;
  const chegadaDeltaMin =
    horaChegadaMin !== null && previsaoChegadaMin !== null
      ? horaChegadaMin - previsaoChegadaMin
      : null;

  const estimatedLaunchLabel = ctx.etaInfo?.etaLabel || null;
  const projectedDelayMin = ctx.etaInfo?.projectedDelayMin || 0;

  let urgency: ForecastUrgency = 'neutro';
  let delayMinutes = 0;
  let minutesUntilForecast: number | null =
    ctx.isToday && previsaoSaidaMin !== null ? previsaoSaidaMin - ctx.nowMinutes : null;
  let pierWaitMin: number | null = null;
  let departureOverdueAtPierMin = 0;
  let returnDelayMin = 0;
  let minutesUntilReturn: number | null = null;
  let statusBadge: ReservationStatusBadge | null = null;
  let priorityScore = 5000;

  if (stage === 'agendados') {
    if (previsaoSaidaMin === null) {
      urgency = 'sem_previsao';
      statusBadge = {
        label: 'Sem previsão',
        tone: 'slate'
      };
      priorityScore = 4000;
    } else if (ctx.isToday) {
      const diff = previsaoSaidaMin - ctx.nowMinutes;
      if (diff < 0) {
        delayMinutes = Math.abs(diff);
        urgency = 'atrasado';
        statusBadge = {
          label: `Atrasada ${formatDurationCompact(delayMinutes)}`,
          tone: 'rose',
          detail: estimatedLaunchLabel ? `Est. ~${estimatedLaunchLabel}` : undefined
        };
        priorityScore = Math.max(0, 1000 - delayMinutes);
      } else if (!isPasseiosVale && projectedDelayMin >= 5) {
        if (diff <= prepBufferMin) {
          urgency = 'descer_agora';
          statusBadge = {
            label: `Descer agora · ${formatDurationCompact(diff)}`,
            tone: 'amber',
            detail: estimatedLaunchLabel ? `Fila est. ~${estimatedLaunchLabel}` : undefined
          };
          priorityScore = 1500 + diff;
        } else {
          urgency = 'risco_fila';
          statusBadge = {
            label: `Risco fila +${formatDurationCompact(projectedDelayMin)}`,
            tone: 'orange',
            detail: estimatedLaunchLabel ? `Est. ~${estimatedLaunchLabel}` : undefined
          };
          priorityScore = 2000 + diff;
        }
      } else if (diff <= prepBufferMin) {
        urgency = 'descer_agora';
        statusBadge = {
          label:
            diff === 0
              ? isPasseiosVale
                ? 'Saída agora'
                : 'Descer agora'
              : `${isPasseiosVale ? 'Saída em' : 'Descer em'} ${formatDurationCompact(diff)}`,
          tone: 'amber'
        };
        priorityScore = 1500 + diff;
      } else if (diff <= 60) {
        urgency = 'em_breve';
        statusBadge = {
          label: `Em ${formatDurationCompact(diff)}`,
          tone: 'sky'
        };
        priorityScore = 2500 + diff;
      } else {
        urgency = 'no_prazo';
        statusBadge = {
          label: `Em ${formatDurationCompact(diff)}`,
          tone: 'slate'
        };
        priorityScore = 3000 + previsaoSaidaMin;
      }
    } else if (ctx.isFutureDate) {
      if (!isPasseiosVale && projectedDelayMin >= 5) {
        urgency = 'risco_fila';
        statusBadge = {
          label: `Gargalo +${formatDurationCompact(projectedDelayMin)}`,
          tone: 'orange',
          detail: estimatedLaunchLabel ? `Est. ~${estimatedLaunchLabel}` : undefined
        };
      } else {
        urgency = 'no_prazo';
        statusBadge = {
          label: `Prev. ${previsaoSaida}`,
          tone: 'slate'
        };
      }
      priorityScore = 3000 + previsaoSaidaMin;
    } else {
      // Data passada ainda parada em Agendados
      urgency = 'atrasado';
      statusBadge = {
        label: 'Não baixada',
        tone: 'amber'
      };
      priorityScore = 2000 + previsaoSaidaMin;
    }
  } else if (stage === 'nopier') {
    if (ctx.isToday && horaDescidaMin !== null) {
      pierWaitMin = Math.max(0, ctx.nowMinutes - horaDescidaMin);
    }
    if (ctx.isToday && previsaoSaidaMin !== null) {
      const diff = previsaoSaidaMin - ctx.nowMinutes;
      if (diff < 0) {
        departureOverdueAtPierMin = Math.abs(diff);
        urgency = 'atrasado';
        statusBadge = {
          label: `Saída +${formatDurationCompact(departureOverdueAtPierMin)}`,
          tone: 'rose'
        };
      } else if (diff <= 15) {
        urgency = 'em_breve';
        statusBadge = {
          label: diff === 0 ? 'Saída agora' : `Sai em ${formatDurationCompact(diff)}`,
          tone: 'amber'
        };
      } else {
        urgency = 'no_prazo';
        statusBadge = {
          label: `Sai em ${formatDurationCompact(diff)}`,
          tone: 'sky'
        };
      }
    } else if (descidaDeltaMin !== null) {
      statusBadge =
        descidaDeltaMin <= 0
          ? {
              label:
                descidaDeltaMin === 0
                  ? 'No horário'
                  : `Antecipada ${formatDurationCompact(Math.abs(descidaDeltaMin))}`,
              tone: 'emerald'
            }
          : {
              label: `Desceu +${formatDurationCompact(descidaDeltaMin)}`,
              tone: 'amber'
            };
    }
  } else if (stage === 'navegando') {
    if (ctx.isToday && previsaoChegadaMin !== null) {
      const diffRet = previsaoChegadaMin - ctx.nowMinutes;
      minutesUntilReturn = diffRet;
      if (diffRet < 0) {
        returnDelayMin = Math.abs(diffRet);
        urgency = 'retorno_atrasado';
        statusBadge = {
          label: `Retorno +${formatDurationCompact(returnDelayMin)}`,
          tone: 'rose'
        };
      } else if (diffRet <= 30) {
        urgency = 'retorno_proximo';
        statusBadge = {
          label: diffRet === 0 ? 'Retorna agora' : `Retorna em ${formatDurationCompact(diffRet)}`,
          tone: 'amber'
        };
      } else {
        urgency = 'no_prazo';
        statusBadge = {
          label: `Ret. prev. ${previsaoChegada}`,
          tone: 'sky'
        };
      }
    } else if (saidaDeltaMin !== null) {
      statusBadge =
        saidaDeltaMin <= 0
          ? { label: 'Saiu no prazo', tone: 'emerald' }
          : { label: `Saiu +${formatDurationCompact(saidaDeltaMin)}`, tone: 'amber' };
    }
  } else if (stage === 'retornaram') {
    if (ctx.isToday && horaChegadaMin !== null) {
      pierWaitMin = Math.max(0, ctx.nowMinutes - horaChegadaMin);
      if (pierWaitMin >= 20) {
        statusBadge = {
          label: `Há ${formatDurationCompact(pierWaitMin)} no píer`,
          tone: 'amber'
        };
      } else {
        statusBadge = {
          label: `Há ${formatDurationCompact(pierWaitMin)} no píer`,
          tone: 'slate'
        };
      }
    } else if (chegadaDeltaMin !== null) {
      statusBadge =
        chegadaDeltaMin <= 0
          ? { label: 'Retornou no prazo', tone: 'emerald' }
          : { label: `Retornou +${formatDurationCompact(chegadaDeltaMin)}`, tone: 'amber' };
    }
  }

  return {
    stage,
    previsaoSaida,
    previsaoSaidaMin,
    previsaoChegada,
    previsaoChegadaMin,
    isPasseiosVale,
    isToday: ctx.isToday,
    isPastDate: ctx.isPastDate,
    isFutureDate: ctx.isFutureDate,
    prepBufferMin,
    urgency,
    delayMinutes,
    minutesUntilForecast,
    estimatedLaunchLabel,
    projectedDelayMin,
    isOutOfOrder: ctx.isOutOfOrder,
    descidaDeltaMin,
    saidaDeltaMin,
    chegadaDeltaMin,
    pierWaitMin,
    departureOverdueAtPierMin,
    returnDelayMin,
    minutesUntilReturn,
    statusBadge,
    priorityScore
  };
}

/**
 * Gera payload seguro para POST /api/marina/fila/reordenar.
 * Reutiliza o pool de posições ocupadas pelos agendados para nunca colidir com
 * reservas já baixadas, navegando ou guardadas.
 */
export function buildReorderedQueuePayload(
  allDayReservations: any[],
  orderedAgendadosIds: string[]
): Array<{ id: string; posicaoFila: number }> {
  if (!orderedAgendadosIds.length) return [];

  const targetSet = new Set(orderedAgendadosIds);
  const byId = new Map<string, any>();
  let maxDayPos = 0;

  for (const r of allDayReservations) {
    if (!r?.id || r.status === 'cancelado') continue;
    byId.set(r.id, r);
    const pos = Number(r.posicaoFila) || 0;
    if (pos > maxDayPos) maxDayPos = pos;
  }

  const reservedByOtherStages = new Set<number>();
  for (const r of allDayReservations) {
    if (!r?.id || r.status === 'cancelado' || targetSet.has(r.id)) continue;
    const pos = Number(r.posicaoFila) || 0;
    if (pos > 0) reservedByOtherStages.add(pos);
  }

  const slotPool: number[] = [];
  const usedSlots = new Set<number>();

  for (const id of orderedAgendadosIds) {
    const r = byId.get(id);
    const pos = Number(r?.posicaoFila) || 0;
    if (pos > 0 && !reservedByOtherStages.has(pos) && !usedSlots.has(pos)) {
      slotPool.push(pos);
      usedSlots.add(pos);
    }
  }

  let nextAvailable = maxDayPos + 1;
  while (slotPool.length < orderedAgendadosIds.length) {
    while (reservedByOtherStages.has(nextAvailable) || usedSlots.has(nextAvailable)) {
      nextAvailable += 1;
    }
    slotPool.push(nextAvailable);
    usedSlots.add(nextAvailable);
    nextAvailable += 1;
  }

  slotPool.sort((a, b) => a - b);

  return orderedAgendadosIds.map((id, idx) => ({
    id,
    posicaoFila: slotPool[idx]
  }));
}
