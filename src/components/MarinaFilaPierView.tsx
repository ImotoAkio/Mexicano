import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Droplets,
  Edit3,
  Gauge,
  LayoutGrid,
  ListOrdered,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Search,
  Ship,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle
} from 'lucide-react';
import { JetSkiIcon } from './icons/JetSkiIcon';
import { getBoatCode, matchesBoatSearch } from '../utils/boatUtils';
import { analyzeReservaAcessorios, aggregateDayAcessorios } from '../utils/acessoriosUtils';
import {
  buildReorderedQueuePayload,
  computeLaunchSequencePlan,
  ForecastBadgeTone,
  formatDurationCompact,
  getBrasiliaNow,
  getReservationStage,
  parseHHMM,
  shiftHHMM
} from '../utils/pierForecastUtils';
import QuickPrevisaoModal from './QuickPrevisaoModal';
import MarinaFilaSequenciaView from './MarinaFilaSequenciaView';
import {
  EMPTY_MARINA_FINANCIAL_BLOCKS,
  fetchMarinaFinancialBlocks,
  formatDueDateBR,
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
  type ReservationFinancialStatus,
} from '../utils/marinaFinancialStatus';
import {
  FinancialLaunchAlertBox,
  FinancialStatusBadge,
} from './shared/FinancialStatusBadge';

export type FilaSortBy = 'fila' | 'inteligente' | 'hora_saida' | 'alfabetica';
export type ConfirmacaoFilter = 'todos' | 'confirmados' | 'aguardando';
export type TipoBarcoFilter = 'todos' | 'lancha' | 'jet';
export type OrigemFilter = 'todas' | 'cota' | 'marina' | 'avulso' | 'comercial' | 'passeios_vale';
export type PrevisaoFilter = 'todas' | 'atrasadas' | 'urgentes' | 'sem_previsao' | 'retornos';
export type FinanceiroFilter = 'todos' | 'inadimplentes' | 'em_dia';
export type FilaViewMode = 'kanban' | 'sequencia';

interface MarinaFilaPierViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  allReservations: any[];
  getEmbarcacao: (id: string) => any;
  getCliente: (id: string) => any;
  isSocketConnected: boolean;
  onRefresh: () => void;
  onOpenAddFila: () => void;
  onOpenDetails: (reserva: any) => void;
  onOpenPlano: (reserva: any) => void;
  onEditPlano?: (reserva: any) => void;
  onRemoveReserva?: (reserva: any) => void;
  onBaixarBarco: (reserva: any) => void;
  onMarcarSaida: (reserva: any) => void;
  onOpenChegadaFuel: (reserva: any) => void;
  onSubirBarco: (reserva: any) => void;
  onConfirmarReserva: (
    reserva: any,
    confirmData: {
      previsaoSaida: string;
      previsaoChegada: string;
      destino: string;
      pessoasABordo: number;
    }
  ) => Promise<void>;
  onUpdatePrevisao: (
    reserva: any,
    patch: { previsaoSaida?: string | null; previsaoChegada?: string | null }
  ) => Promise<void>;
  onReorderFila: (
    ordenacao: Array<{ id: string; posicaoFila: number }>,
    toastMessage?: string
  ) => Promise<void>;
  onDropCard: (e: React.DragEvent<HTMLDivElement>, targetCol: string) => void;
  onDragStartCard: (e: React.DragEvent<HTMLDivElement>, reserva: any, originCol: string) => void;
  onDragOverCol: (e: React.DragEvent<HTMLDivElement>) => void;
  boatBlocks?: MarinaFinancialBlocksMap;
  onRefreshFinance?: () => void;
  isRefreshingFinance?: boolean;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTH_LONG = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

const LOWERCASE_PARTICLES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

const DESTINO_SUGESTOES = [
  'Ilha do Rodeadouro',
  'Ilha do Maroto',
  'Orla (Petrolina / Juazeiro)',
  'Ponte Presidente Dutra'
];

const CYCLE_MINUTE_OPTIONS = [5, 8, 10, 12, 15];

function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const base = new Date(`${dateStr}T12:00:00`);
  if (isNaN(base.getTime())) return dateStr;
  base.setDate(base.getDate() + deltaDays);
  const yyyy = base.getFullYear();
  const mm = String(base.getMonth() + 1).padStart(2, '0');
  const dd = String(base.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatCompactDateLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  const weekday = WEEKDAY_SHORT[d.getDay()];
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTH_SHORT[d.getMonth()];
  return `${weekday}, ${day} ${month}`;
}

function formatSubtitleDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  const weekday = WEEKDAY_LONG[d.getDay()];
  const day = d.getDate();
  const month = MONTH_SHORT[d.getMonth()];
  return `${weekday}, ${day} ${month}`;
}

function formatMonthYearLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return '';
  return `${MONTH_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDisplayName(name: string): string {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '';
  const isAllCaps = trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
  if (!isAllCaps) return trimmed;

  return trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((word, index) => {
      if (index > 0 && LOWERCASE_PARTICLES.has(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function getSortTime(reserva: any): string {
  const raw = reserva.previsaoSaida || reserva.horaSaida || reserva.horaDescida;
  if (raw && typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed && trimmed !== 'Não informada' && trimmed !== 'Sem previsão' && trimmed !== '--:--') {
      const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
      if (match) {
        return `${match[1].padStart(2, '0')}:${match[2]}`;
      }
      return trimmed;
    }
  }
  return '99:99';
}

function isReservationConfirmed(r: any): boolean {
  return r.status === 'confirmado' || r.statusMarina === 'confirmada';
}

function hasFuelPrepRequest(r: any): boolean {
  return (
    !r.abastecimentoLitros &&
    (r.combustivelInicial === 'tanque_cheio' ||
      (r.litrosAbastecerPrevio !== null &&
        r.litrosAbastecerPrevio !== undefined &&
        Number(r.litrosAbastecerPrevio) > 0))
  );
}

function getBadgeToneClasses(tone: ForecastBadgeTone): string {
  switch (tone) {
    case 'rose':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'amber':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'orange':
      return 'bg-orange-50 text-orange-900 border-orange-200';
    case 'sky':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export default function MarinaFilaPierView({
  selectedDate,
  onSelectDate,
  allReservations,
  getEmbarcacao,
  getCliente,
  isSocketConnected,
  onRefresh,
  onOpenAddFila,
  onOpenDetails,
  onOpenPlano,
  onEditPlano,
  onRemoveReserva,
  onBaixarBarco,
  onMarcarSaida,
  onOpenChegadaFuel,
  onSubirBarco,
  onConfirmarReserva,
  onUpdatePrevisao,
  onReorderFila,
  onDropCard,
  onDragStartCard,
  onDragOverCol,
  boatBlocks: propBoatBlocks,
  onRefreshFinance: propOnRefreshFinance,
  isRefreshingFinance: propIsRefreshingFinance = false
}: MarinaFilaPierViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmacaoFilter, setConfirmacaoFilter] = useState<ConfirmacaoFilter>('todos');
  const [tipoBarcoFilter, setTipoBarcoFilter] = useState<TipoBarcoFilter>('todos');
  const [origemFilter, setOrigemFilter] = useState<OrigemFilter>('todas');
  const [previsaoFilter, setPrevisaoFilter] = useState<PrevisaoFilter>('todas');
  const [financeiroFilter, setFinanceiroFilter] = useState<FinanceiroFilter>('todos');
  const [onlyFuelPrep, setOnlyFuelPrep] = useState(false);
  const [onlyWithAccessories, setOnlyWithAccessories] = useState(false);
  const [sortBy, setSortBy] = useState<FilaSortBy>('fila');

  const [viewMode, setViewMode] = useState<FilaViewMode>(() => {
    try {
      const saved = localStorage.getItem('marina_fila_view_mode');
      return saved === 'sequencia' ? 'sequencia' : 'kanban';
    } catch {
      return 'kanban';
    }
  });

  const [cycleMinutes, setCycleMinutes] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('marina_fila_cycle_min'));
      return CYCLE_MINUTE_OPTIONS.includes(saved) ? saved : 10;
    } catch {
      return 10;
    }
  });

  const [brasiliaNow, setBrasiliaNow] = useState(() => getBrasiliaNow());
  const [openPopover, setOpenPopover] = useState<'none' | 'date' | 'filters' | 'sort' | 'cycle'>('none');
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [dragOverCardId, setDragOverCardId] = useState<string | null>(null);
  const [secondaryDrawer, setSecondaryDrawer] = useState<'none' | 'guardadas' | 'canceladas'>('none');
  const [isReordering, setIsReordering] = useState(false);
  const [quickEditTarget, setQuickEditTarget] = useState<any | null>(null);
  const [localBoatBlocks, setLocalBoatBlocks] = useState<MarinaFinancialBlocksMap>(EMPTY_MARINA_FINANCIAL_BLOCKS);
  const [localRefreshingFinance, setLocalRefreshingFinance] = useState(false);
  const [blockedLaunchModal, setBlockedLaunchModal] = useState<{
    reserva: any;
    finStatus: ReservationFinancialStatus;
  } | null>(null);
  const effectiveBoatBlocks = propBoatBlocks ?? localBoatBlocks;
  const effectiveRefreshingFinance = propBoatBlocks ? propIsRefreshingFinance : localRefreshingFinance;

  // Quick Confirmation Modal State
  const [confirmTarget, setConfirmTarget] = useState<any | null>(null);
  const [confirmSaida, setConfirmSaida] = useState('09:00');
  const [confirmChegada, setConfirmChegada] = useState('17:00');
  const [confirmDestino, setConfirmDestino] = useState('Ilha do Rodeadouro');
  const [confirmPessoas, setConfirmPessoas] = useState('2');
  const [isConfirmSaving, setIsConfirmSaving] = useState(false);

  const dateInputRef = useRef<HTMLInputElement>(null);
  const datePopoverRef = useRef<HTMLDivElement>(null);
  const filtersPopoverRef = useRef<HTMLDivElement>(null);
  const sortPopoverRef = useRef<HTMLDivElement>(null);
  const cyclePopoverRef = useRef<HTMLDivElement>(null);
  const draggingMetaRef = useRef<{ id: string; originCol: string } | null>(null);

  const todayStr = brasiliaNow.dateStr;
  const isTodaySelected = selectedDate === todayStr;

  useEffect(() => {
    const timer = setInterval(() => {
      setBrasiliaNow(getBrasiliaNow());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('marina_fila_view_mode', viewMode);
    } catch {}
  }, [viewMode]);

  const fetchLocalBlocks = async (forceRefresh = false): Promise<MarinaFinancialBlocksMap | null> => {
    setLocalRefreshingFinance(true);
    try {
      const result = await fetchMarinaFinancialBlocks(forceRefresh);
      if (result) setLocalBoatBlocks(result);
      return result;
    } finally {
      setLocalRefreshingFinance(false);
    }
  };

  useEffect(() => {
    if (propBoatBlocks) return;
    void fetchLocalBlocks(false);
    const onFinUpdated = () => void fetchLocalBlocks(true);
    window.addEventListener('finance_updated', onFinUpdated);
    return () => window.removeEventListener('finance_updated', onFinUpdated);
  }, [allReservations.length, Boolean(propBoatBlocks)]);

  const handleRefreshFinance = async () => {
    if (propOnRefreshFinance) {
      propOnRefreshFinance();
      return;
    }
    await fetchLocalBlocks(true);
  };

  const getReservaFinancialStatus = (reserva: any): ReservationFinancialStatus => {
    const client = getCliente(reserva?.clienteId);
    return getReservationFinancialStatus({
      reserva,
      client,
      boatBlocks: effectiveBoatBlocks,
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem('marina_fila_cycle_min', String(cycleMinutes));
    } catch {}
  }, [cycleMinutes]);

  useEffect(() => {
    if (openPopover === 'none') return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        openPopover === 'date' &&
        datePopoverRef.current &&
        !datePopoverRef.current.contains(target)
      ) {
        setOpenPopover('none');
      } else if (
        openPopover === 'filters' &&
        filtersPopoverRef.current &&
        !filtersPopoverRef.current.contains(target)
      ) {
        setOpenPopover('none');
      } else if (
        openPopover === 'sort' &&
        sortPopoverRef.current &&
        !sortPopoverRef.current.contains(target)
      ) {
        setOpenPopover('none');
      } else if (
        openPopover === 'cycle' &&
        cyclePopoverRef.current &&
        !cyclePopoverRef.current.contains(target)
      ) {
        setOpenPopover('none');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover('none');
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  // Estatísticas por data para o popover semanal
  const dayStatsMap = useMemo(() => {
    const map = new Map<string, { active: number; pending: number }>();
    for (const r of allReservations || []) {
      if (!r?.data || r.status === 'cancelado') continue;
      const entry = map.get(r.data) || { active: 0, pending: 0 };
      entry.active += 1;
      const notStarted = !r.horaDescida && !r.horaSaida && !r.horaChegada && !r.horaSubida;
      if (notStarted && !isReservationConfirmed(r)) {
        entry.pending += 1;
      }
      map.set(r.data, entry);
    }
    return map;
  }, [allReservations]);

  // Semana Seg..Dom contendo selectedDate
  const weekDays = useMemo(() => {
    const base = new Date(`${selectedDate}T12:00:00`);
    if (isNaN(base.getTime())) return [];
    const dayOfWeek = base.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(base);
    monday.setDate(base.getDate() + mondayOffset);

    return Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + idx);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;
      const stats = dayStatsMap.get(dateStr) || { active: 0, pending: 0 };
      return {
        dateStr,
        dayNum: dd,
        weekday: WEEKDAY_SHORT[d.getDay()],
        isWeekend: d.getDay() === 0 || d.getDay() === 6,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        activeCount: stats.active,
        pendingCount: stats.pending
      };
    });
  }, [selectedDate, todayStr, dayStatsMap]);

  const totalDayReservations = useMemo(
    () => (allReservations || []).filter((r: any) => r.data === selectedDate),
    [allReservations, selectedDate]
  );

  const activeDayReservations = useMemo(
    () => totalDayReservations.filter((r: any) => r.status !== 'cancelado'),
    [totalDayReservations]
  );

  const dayAcessorios = useMemo(
    () => aggregateDayAcessorios(activeDayReservations, getCliente, getEmbarcacao),
    [activeDayReservations, getCliente, getEmbarcacao]
  );

  // Inteligência de previsão, atrasos, gargalos e sequência recomendada do dia
  const forecastPlan = useMemo(
    () =>
      computeLaunchSequencePlan({
        activeDayReservations,
        selectedDate,
        todayStr,
        nowMinutes: brasiliaNow.minutes,
        cycleMinutes,
        hasFuelPrep: hasFuelPrepRequest,
        hasAccessories: (r: any) => {
          const boat = getEmbarcacao(r.embarcacaoId);
          const client = getCliente(r.clienteId);
          return analyzeReservaAcessorios(r, client, boat).status === 'com_acessorios';
        }
      }),
    [
      activeDayReservations,
      selectedDate,
      todayStr,
      brasiliaNow.minutes,
      cycleMinutes,
      getEmbarcacao,
      getCliente
    ]
  );

  const dayCounters = useMemo(() => {
    let confirmados = 0;
    let aguardando = 0;
    let lanchas = 0;
    let jets = 0;
    let fuelPrep = 0;
    let acessorios = 0;
    let inadimplentes = 0;
    let inadimplentesAgendados = 0;
    let hasComercial = false;

    for (const r of activeDayReservations) {
      if (isReservationConfirmed(r)) confirmados += 1;
      else aguardando += 1;

      const boat = getEmbarcacao(r.embarcacaoId);
      const client = getCliente(r.clienteId);
      const rawTipo = (boat?.tipo || r.tipoAvulso || r.embarcacaoTipo || '').toLowerCase();
      const rawNome = (boat?.nome || r.modeloAvulso || r.barcoNome || r.embarcacaoNome || '').toLowerCase();
      if (rawTipo === 'jet' || rawNome.includes('jet')) jets += 1;
      else lanchas += 1;

      if (hasFuelPrepRequest(r)) fuelPrep += 1;
      if (analyzeReservaAcessorios(r, client, boat).status === 'com_acessorios') acessorios += 1;
      if (r.origem === 'comercial') hasComercial = true;

      const finSt = getReservationFinancialStatus({
        reserva: r,
        client,
        boatBlocks: effectiveBoatBlocks,
      });
      if (finSt.status === 'inadimplente' || finSt.status === 'alerta_cliente') {
        inadimplentes += 1;
        if (getReservationStage(r) === 'agendados') {
          inadimplentesAgendados += 1;
        }
      }
    }

    return {
      totalAtivas: activeDayReservations.length,
      confirmados,
      aguardando,
      lanchas,
      jets,
      fuelPrep,
      acessorios,
      inadimplentes,
      inadimplentesAgendados,
      hasComercial
    };
  }, [activeDayReservations, getEmbarcacao, getCliente, effectiveBoatBlocks]);

  const activeSecondaryFiltersCount =
    (tipoBarcoFilter !== 'todos' ? 1 : 0) +
    (origemFilter !== 'todas' ? 1 : 0) +
    (previsaoFilter !== 'todas' ? 1 : 0) +
    (financeiroFilter !== 'todos' ? 1 : 0) +
    (onlyFuelPrep ? 1 : 0) +
    (onlyWithAccessories ? 1 : 0);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    confirmacaoFilter !== 'todos' ||
    activeSecondaryFiltersCount > 0;

  const canReorder = sortBy === 'fila' && !hasActiveFilters;
  const reorderBlockedReason = hasActiveFilters
    ? 'Limpe os filtros para reordenar'
    : sortBy !== 'fila'
    ? 'Mude ordenação para "Ordem da fila"'
    : undefined;

  const filteredAndSortedReservations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const filtered = totalDayReservations.filter((r: any) => {
      const boat = getEmbarcacao(r.embarcacaoId);
      const client = getCliente(r.clienteId);

      if (q) {
        const matchesBoat = matchesBoatSearch(searchTerm, boat, client, r);
        const destinoMatch = (r.destino || '').toLowerCase().includes(q);
        const avulsoNameMatch = (r.nomeAvulso || '').toLowerCase().includes(q);
        const avulsoBoatMatch = (r.modeloAvulso || '').toLowerCase().includes(q);
        const marinheiroMatch = (r.marinheiroPiloto || '').toLowerCase().includes(q);
        const partnerMatch = r.origem === 'passeios_vale' && 'passeios do vale'.includes(q);
        if (
          !matchesBoat &&
          !destinoMatch &&
          !avulsoNameMatch &&
          !avulsoBoatMatch &&
          !marinheiroMatch &&
          !partnerMatch
        ) {
          return false;
        }
      }

      if (confirmacaoFilter !== 'todos') {
        const confirmed = isReservationConfirmed(r);
        if (confirmacaoFilter === 'confirmados' && !confirmed) return false;
        if (confirmacaoFilter === 'aguardando' && confirmed) return false;
      }

      if (tipoBarcoFilter !== 'todos') {
        const rawTipo = (boat?.tipo || r.tipoAvulso || r.embarcacaoTipo || '').toLowerCase();
        const rawNome = (boat?.nome || r.modeloAvulso || r.barcoNome || r.embarcacaoNome || '').toLowerCase();
        const isJet = rawTipo === 'jet' || rawNome.includes('jet');
        if (tipoBarcoFilter === 'jet' && !isJet) return false;
        if (tipoBarcoFilter === 'lancha' && isJet) return false;
      }

      if (origemFilter !== 'todas') {
        const effectiveOrigem = r.origem || 'cota';
        if (effectiveOrigem !== origemFilter) return false;
      }

      if (previsaoFilter !== 'todas') {
        if (r.status === 'cancelado') return false;
        const timing = forecastPlan.timingById.get(r.id);
        if (!timing) return false;
        if (previsaoFilter === 'atrasadas') {
          const isDelayed =
            (timing.stage === 'agendados' && timing.urgency === 'atrasado') ||
            (timing.stage === 'nopier' && timing.departureOverdueAtPierMin > 0) ||
            (timing.stage === 'navegando' && timing.urgency === 'retorno_atrasado');
          if (!isDelayed) return false;
        } else if (previsaoFilter === 'urgentes') {
          const isUrgent =
            timing.stage === 'agendados' &&
            (timing.urgency === 'atrasado' ||
              timing.urgency === 'descer_agora' ||
              timing.urgency === 'risco_fila');
          if (!isUrgent) return false;
        } else if (previsaoFilter === 'sem_previsao') {
          if (timing.stage !== 'agendados' || timing.urgency !== 'sem_previsao') return false;
        } else if (previsaoFilter === 'retornos') {
          const isReturnWatch =
            timing.stage === 'navegando' &&
            (timing.urgency === 'retorno_atrasado' || timing.urgency === 'retorno_proximo');
          if (!isReturnWatch) return false;
        }
      }

      if (onlyFuelPrep && !hasFuelPrepRequest(r)) return false;
      if (onlyWithAccessories && analyzeReservaAcessorios(r, client, boat).status !== 'com_acessorios') {
        return false;
      }
      if (financeiroFilter !== 'todos') {
        if (r.status === 'cancelado') return false;
        const finSt = getReservationFinancialStatus({
          reserva: r,
          client,
          boatBlocks: effectiveBoatBlocks,
        });
        if (financeiroFilter === 'inadimplentes') {
          if (finSt.status !== 'inadimplente' && finSt.status !== 'alerta_cliente') return false;
        } else if (financeiroFilter === 'em_dia') {
          if (finSt.status !== 'em_dia') return false;
        }
      }

      return true;
    });

    return [...filtered].sort((a: any, b: any) => {
      if (sortBy === 'alfabetica') {
        const boatA = getEmbarcacao(a.embarcacaoId);
        const boatB = getEmbarcacao(b.embarcacaoId);
        const nameA = (boatA ? getBoatCode(boatA) : a.modeloAvulso || a.barcoNome || a.embarcacaoNome || '').toString();
        const nameB = (boatB ? getBoatCode(boatB) : b.modeloAvulso || b.barcoNome || b.embarcacaoNome || '').toString();
        return nameA.localeCompare(nameB, 'pt-BR', { numeric: true });
      }

      if (sortBy === 'inteligente') {
        const scoreA = forecastPlan.timingById.get(a.id)?.priorityScore ?? 5000;
        const scoreB = forecastPlan.timingById.get(b.id)?.priorityScore ?? 5000;
        if (scoreA !== scoreB) return scoreA - scoreB;
        const timeCmp = getSortTime(a).localeCompare(getSortTime(b));
        if (timeCmp !== 0) return timeCmp;
      }

      if (sortBy === 'hora_saida') {
        const timeCmp = getSortTime(a).localeCompare(getSortTime(b));
        if (timeCmp !== 0) return timeCmp;
        const posA = Number(a.posicaoFila) > 0 ? Number(a.posicaoFila) : Number.MAX_SAFE_INTEGER;
        const posB = Number(b.posicaoFila) > 0 ? Number(b.posicaoFila) : Number.MAX_SAFE_INTEGER;
        if (posA !== posB) return posA - posB;
      } else {
        const posA = Number(a.posicaoFila) > 0 ? Number(a.posicaoFila) : Number.MAX_SAFE_INTEGER;
        const posB = Number(b.posicaoFila) > 0 ? Number(b.posicaoFila) : Number.MAX_SAFE_INTEGER;
        if (posA !== posB) return posA - posB;
        const timeCmp = getSortTime(a).localeCompare(getSortTime(b));
        if (timeCmp !== 0) return timeCmp;
      }

      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }, [
    totalDayReservations,
    searchTerm,
    confirmacaoFilter,
    tipoBarcoFilter,
    origemFilter,
    previsaoFilter,
    financeiroFilter,
    onlyFuelPrep,
    onlyWithAccessories,
    sortBy,
    forecastPlan.timingById,
    getEmbarcacao,
    getCliente,
    effectiveBoatBlocks
  ]);

  const {
    kanbanAgendados,
    kanbanNoPier,
    kanbanNavegando,
    kanbanRetornaram,
    guardadasList,
    canceladasList
  } = useMemo(() => {
    const agendados: any[] = [];
    const noPier: any[] = [];
    const navegando: any[] = [];
    const retornaram: any[] = [];
    const guardadas: any[] = [];
    const canceladas: any[] = [];

    for (const r of filteredAndSortedReservations) {
      const stage = getReservationStage(r);
      if (stage === 'cancelado') canceladas.push(r);
      else if (stage === 'guardada') guardadas.push(r);
      else if (stage === 'retornaram') retornaram.push(r);
      else if (stage === 'navegando') navegando.push(r);
      else if (stage === 'nopier') noPier.push(r);
      else agendados.push(r);
    }

    return {
      kanbanAgendados: agendados,
      kanbanNoPier: noPier,
      kanbanNavegando: navegando,
      kanbanRetornaram: retornaram,
      guardadasList: guardadas,
      canceladasList: canceladas
    };
  }, [filteredAndSortedReservations]);

  const clearAllFilters = () => {
    setSearchTerm('');
    setConfirmacaoFilter('todos');
    setTipoBarcoFilter('todos');
    setOrigemFilter('todas');
    setPrevisaoFilter('todas');
    setFinanceiroFilter('todos');
    setOnlyFuelPrep(false);
    setOnlyWithAccessories(false);
  };

  const openConfirmModal = (reserva: any) => {
    setConfirmTarget(reserva);
    setConfirmSaida(reserva.previsaoSaida || '09:00');
    setConfirmChegada(reserva.previsaoChegada || '17:00');
    setConfirmDestino(reserva.destino || 'Ilha do Rodeadouro');
    setConfirmPessoas(String(reserva.pessoasABordo || 2));
  };

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    setIsConfirmSaving(true);
    try {
      await onConfirmarReserva(confirmTarget, {
        previsaoSaida: confirmSaida || '09:00',
        previsaoChegada: confirmChegada || '17:00',
        destino: confirmDestino.trim() || 'Ilha do Rodeadouro',
        pessoasABordo: Math.max(1, Number(confirmPessoas) || 2)
      });
      setConfirmTarget(null);
    } finally {
      setIsConfirmSaving(false);
    }
  };

  // --- Handlers de Reordenação ---
  const commitAgendadosOrder = async (orderedIds: string[], toastMessage?: string) => {
    if (isReordering || orderedIds.length < 2) return;
    const payload = buildReorderedQueuePayload(activeDayReservations, orderedIds);
    if (payload.length === 0) return;

    setIsReordering(true);
    try {
      await onReorderFila(payload, toastMessage);
    } finally {
      setIsReordering(false);
    }
  };

  const handleSyncOrderByForecast = async () => {
    if (forecastPlan.recommendedAgendadosIds.length < 2) return;
    await commitAgendadosOrder(
      forecastPlan.recommendedAgendadosIds,
      'Fila sincronizada pela previsão de saída!'
    );
  };

  const handleMoveItem = async (reservaId: string, direction: 'up' | 'down' | 'top') => {
    if (!canReorder || isReordering) return;
    const ids = kanbanAgendados.map((r) => r.id);
    const idx = ids.indexOf(reservaId);
    if (idx < 0) return;

    const nextIds = [...ids];
    if (direction === 'up' && idx > 0) {
      [nextIds[idx - 1], nextIds[idx]] = [nextIds[idx], nextIds[idx - 1]];
    } else if (direction === 'down' && idx < nextIds.length - 1) {
      [nextIds[idx + 1], nextIds[idx]] = [nextIds[idx], nextIds[idx + 1]];
    } else if (direction === 'top' && idx > 0) {
      nextIds.splice(idx, 1);
      nextIds.unshift(reservaId);
    } else {
      return;
    }

    await commitAgendadosOrder(nextIds, 'Ordem da fila atualizada.');
  };

  const handleDropReorder = async (draggedId: string, targetId: string) => {
    if (!canReorder || isReordering || draggedId === targetId) return;
    const ids = kanbanAgendados.map((r) => r.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

    const nextIds = [...ids];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);

    await commitAgendadosOrder(nextIds, 'Ordem da fila atualizada.');
  };

  const handleShiftPrevisao = async (reserva: any, deltaMinutes: number) => {
    const baseMin =
      parseHHMM(reserva.previsaoSaida) ?? (isTodaySelected ? brasiliaNow.minutes : 9 * 60);
    const nextSaida = shiftHHMM(reserva.previsaoSaida, deltaMinutes, baseMin);
    await onUpdatePrevisao(reserva, { previsaoSaida: nextSaida });
  };

  const sortLabel =
    sortBy === 'fila'
      ? 'Ordem da fila'
      : sortBy === 'inteligente'
      ? 'Prioridade inteligente'
      : sortBy === 'hora_saida'
      ? 'Horário'
      : 'A–Z';

  const dayAcessoriosSummaryParts: string[] = [];
  if (dayAcessorios.totalTendas > 0) {
    dayAcessoriosSummaryParts.push(
      `${dayAcessorios.totalTendas}x Tenda${dayAcessorios.totalTendas > 1 ? 's' : ''}`
    );
  }
  if (dayAcessorios.totalMesas > 0) {
    dayAcessoriosSummaryParts.push(
      `${dayAcessorios.totalMesas}x Mesa${dayAcessorios.totalMesas > 1 ? 's' : ''}`
    );
  }
  if (dayAcessorios.totalChurrasqueiras > 0) {
    dayAcessoriosSummaryParts.push(`${dayAcessorios.totalChurrasqueiras}x Churrasqueira`);
  }
  if (dayAcessorios.totalCadeiras > 0) {
    dayAcessoriosSummaryParts.push(`${dayAcessorios.totalCadeiras}x Cadeiras`);
  }
  if (dayAcessorios.totalGelo > 0) {
    dayAcessoriosSummaryParts.push(`${dayAcessorios.totalGelo}x Gelo`);
  }

  const congestedPeak = forecastPlan.peakWindows.find((w) => w.isCongested);

  const getBoatAndClientTitles = (reserva: any) => {
    const barco = getEmbarcacao(reserva.embarcacaoId);
    const cliente = getCliente(reserva.clienteId);
    const boatTitle = barco
      ? getBoatCode(barco)
      : reserva.modeloAvulso || reserva.barcoNome || reserva.embarcacaoNome || 'Embarcação';
    const clientTitle = formatDisplayName(
      cliente?.nome || reserva.nomeAvulso || reserva.clienteNome || 'Cliente'
    );
    return { barco, cliente, boatTitle, clientTitle };
  };

  const renderOrigemTag = (origem?: string) => {
    if (origem === 'passeios_vale') {
      return (
        <span className="inline-flex items-center gap-1 shrink-0">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
            Passeios do Vale
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 font-medium">
            Na água
          </span>
        </span>
      );
    }
    if (origem === 'avulso') {
      return <span className="text-[11px] text-amber-700 font-medium">· Avulso</span>;
    }
    if (origem === 'marina') {
      return <span className="text-[11px] text-slate-500 font-medium">· Marina</span>;
    }
    if (origem === 'comercial') {
      return <span className="text-[11px] text-slate-500 font-medium">· Comercial</span>;
    }
    return null;
  };

  const renderCard = (
    reserva: any,
    colId: 'agendados' | 'nopier' | 'navegando' | 'retornaram',
    indexInCol: number,
    totalInCol: number
  ) => {
    const { barco, cliente, boatTitle, clientTitle } = getBoatAndClientTitles(reserva);
    const vaga = barco?.vaga || reserva.embarcacaoVaga;
    const rawTipo = (barco?.tipo || reserva.tipoAvulso || reserva.embarcacaoTipo || '').toLowerCase();
    const isJet = rawTipo === 'jet' || boatTitle.toLowerCase().includes('jet');
    const confirmed = isReservationConfirmed(reserva);
    const acInfo = analyzeReservaAcessorios(reserva, cliente, barco);
    const needsFuelPrep = hasFuelPrepRequest(reserva);
    const posFila = Number(reserva.posicaoFila) || 0;
    const timing = forecastPlan.timingById.get(reserva.id);
    const finStatus = getReservaFinancialStatus(reserva);

    const cardUrgencySurface =
      colId === 'agendados'
        ? timing?.urgency === 'atrasado'
          ? 'border-rose-300 bg-rose-50/25 hover:border-rose-400'
          : timing?.urgency === 'descer_agora'
          ? 'border-amber-300 bg-amber-50/20 hover:border-amber-400'
          : timing?.urgency === 'risco_fila'
          ? 'border-orange-300 bg-white hover:border-orange-400'
          : 'border-slate-200/85 bg-white hover:border-slate-300'
        : colId === 'navegando' && timing?.urgency === 'retorno_atrasado'
        ? 'border-rose-300 bg-rose-50/20 hover:border-rose-400'
        : colId === 'nopier' && timing && timing.departureOverdueAtPierMin > 0
        ? 'border-rose-300 bg-rose-50/20 hover:border-rose-400'
        : 'border-slate-200/85 bg-white hover:border-slate-300';

    const isIntraDropTarget =
      colId === 'agendados' &&
      canReorder &&
      dragOverCardId === reserva.id &&
      draggingMetaRef.current?.id !== reserva.id;

    return (
      <div
        key={reserva.id}
        draggable
        onDragStart={(e) => {
          draggingMetaRef.current = { id: reserva.id, originCol: colId };
          onDragStartCard(e, reserva, colId);
        }}
        onDragOver={(e) => {
          if (
            colId === 'agendados' &&
            canReorder &&
            draggingMetaRef.current?.originCol === 'agendados' &&
            draggingMetaRef.current.id !== reserva.id
          ) {
            e.preventDefault();
            e.stopPropagation();
            if (dragOverCardId !== reserva.id) setDragOverCardId(reserva.id);
          }
        }}
        onDragLeave={() => {
          if (dragOverCardId === reserva.id) setDragOverCardId(null);
        }}
        onDrop={(e) => {
          if (
            colId === 'agendados' &&
            canReorder &&
            draggingMetaRef.current?.originCol === 'agendados' &&
            draggingMetaRef.current.id !== reserva.id
          ) {
            e.preventDefault();
            e.stopPropagation();
            const draggedId = draggingMetaRef.current.id;
            draggingMetaRef.current = null;
            setDragOverCardId(null);
            setDragOverCol(null);
            void handleDropReorder(draggedId, reserva.id);
          }
        }}
        onDragEnd={() => {
          draggingMetaRef.current = null;
          setDragOverCardId(null);
        }}
        onClick={() => onOpenDetails(reserva)}
        className={`p-3.5 rounded-xl border transition-colors space-y-2.5 cursor-grab active:cursor-grabbing ${cardUrgencySurface} ${
          isIntraDropTarget ? 'ring-2 ring-sky-500 border-sky-400' : ''
        }`}
      >
        {/* Linha 1: Identidade + Pílula Principal de Previsão/Horário */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5">
            {posFila > 0 && (
              <span
                className="text-xs font-mono tabular-nums text-slate-400 shrink-0"
                title={`Posição #${posFila} na fila`}
              >
                #{posFila}
              </span>
            )}
            {isJet ? (
              <JetSkiIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <Ship className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="text-sm font-semibold text-slate-900 truncate">{boatTitle}</span>
            {vaga && (
              <span className="text-[11px] text-slate-400 shrink-0">· Vaga {vaga}</span>
            )}
            {renderOrigemTag(reserva.origem)}
          </div>

          {/* Pílula clicável de previsão ou horário da etapa */}
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            {colId === 'agendados' ? (
              <button
                type="button"
                onClick={() => setQuickEditTarget(reserva)}
                title="Clique para ajustar previsão de saída/retorno"
                className={`h-6 px-2 rounded-md border text-xs font-mono tabular-nums inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  timing?.previsaoSaida
                    ? timing.urgency === 'atrasado'
                      ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100 font-semibold'
                      : timing.urgency === 'descer_agora'
                      ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-slate-400 font-medium'
                    : 'bg-white border-dashed border-slate-300 text-slate-500 hover:text-slate-800 hover:border-slate-400'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0 opacity-70" />
                <span>
                  {timing?.previsaoSaida ? `Prev. ${timing.previsaoSaida}` : 'Definir prev.'}
                </span>
              </button>
            ) : colId === 'nopier' ? (
              <span
                title="Horário de descida ao píer"
                className="text-xs font-mono tabular-nums font-medium text-slate-700"
              >
                Píer {reserva.horaDescida || '--:--'}
              </span>
            ) : colId === 'navegando' ? (
              <span
                title="Horário de saída efetiva"
                className="text-xs font-mono tabular-nums font-medium text-slate-700"
              >
                Saída {reserva.horaSaida || '--:--'}
              </span>
            ) : (
              <span
                title="Horário de retorno ao píer"
                className="text-xs font-mono tabular-nums font-medium text-slate-700"
              >
                Chegou {reserva.horaChegada || '--:--'}
              </span>
            )}
          </div>
        </div>

        {/* Faixa de Previsão, Estimativa e Alertas */}
        {timing && (
          <div className="flex items-center justify-between gap-1.5 flex-wrap text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              {timing.statusBadge && (
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded border font-medium tabular-nums ${getBadgeToneClasses(
                    timing.statusBadge.tone
                  )}`}
                >
                  {timing.statusBadge.label}
                </span>
              )}

              {colId === 'agendados' && timing.estimatedLaunchLabel && !timing.isPasseiosVale && (
                <span
                  className="text-slate-500 font-mono tabular-nums"
                  title="Previsão estimada de descida na rampa conforme ordem da fila"
                >
                  Est. ~{timing.estimatedLaunchLabel}
                </span>
              )}

              {colId === 'agendados' && timing.isOutOfOrder && (
                <span
                  className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium"
                  title="Posição na fila está fora da ordem cronológica das previsões"
                >
                  Fora de ordem
                </span>
              )}

              {colId === 'nopier' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setQuickEditTarget(reserva);
                  }}
                  title="Clique para ajustar previsão"
                  className="font-mono tabular-nums text-slate-500 hover:text-slate-900 hover:underline underline-offset-2 cursor-pointer"
                >
                  Prev. {timing.previsaoSaida || '--:--'}
                </button>
              )}

              {colId === 'navegando' && (
                <>
                  {timing.previsaoSaida && (
                    <span className="font-mono tabular-nums text-slate-400">
                      Prev. {timing.previsaoSaida}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuickEditTarget(reserva);
                    }}
                    title="Clique para ajustar previsão de retorno"
                    className="font-mono tabular-nums text-slate-600 hover:text-slate-900 hover:underline underline-offset-2 cursor-pointer"
                  >
                    · Ret. {timing.previsaoChegada || '--:--'}
                  </button>
                </>
              )}

              {colId === 'retornaram' && timing.previsaoChegada && (
                <span className="font-mono tabular-nums text-slate-500">
                  Prev. ret. {timing.previsaoChegada}
                </span>
              )}
            </div>

            {colId === 'nopier' && timing.pierWaitMin !== null && timing.pierWaitMin >= 10 && (
              <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                {formatDurationCompact(timing.pierWaitMin)} no píer
              </span>
            )}
          </div>
        )}

        {/* Linha 2: Cliente + Status Financeiro + Destino/Passageiros */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[13px] font-medium text-slate-700 truncate">{clientTitle}</p>
            <FinancialStatusBadge finStatus={finStatus} compact />
          </div>

          {(colId === 'agendados' || reserva.destino || reserva.pessoasABordo) && (
            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500">
              {colId === 'agendados' && (
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    confirmed ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      confirmed ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span>{confirmed ? 'Confirmado' : 'Aguardando'}</span>
                </span>
              )}

              {reserva.destino && (
                <span className="inline-flex items-center gap-1 truncate max-w-[185px]">
                  {colId === 'agendados' && <span aria-hidden="true">·</span>}
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">{reserva.destino}</span>
                </span>
              )}

              {reserva.pessoasABordo && (
                <span className="tabular-nums shrink-0">
                  {(colId === 'agendados' || reserva.destino) && <span aria-hidden="true">· </span>}
                  {reserva.pessoasABordo} pess.
                </span>
              )}

              {reserva.origem === 'passeios_vale' && reserva.marinheiroPiloto && (
                <span className="inline-flex items-center gap-1 text-teal-700 font-medium truncate max-w-[160px]">
                  <span aria-hidden="true">·</span>
                  <Users className="w-3 h-3 shrink-0" />
                  <span className="truncate">{reserva.marinheiroPiloto}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Requisitos Operacionais (Combustível Prévio / Acessórios) */}
        {(needsFuelPrep ||
          acInfo.status === 'com_acessorios' ||
          acInfo.status === 'sem_acessorios_confirmado' ||
          (colId === 'retornaram' && Number(reserva.abastecimentoLitros) > 0)) && (
          <div className="space-y-1.5">
            {needsFuelPrep && (
              <div className="bg-amber-50/80 text-amber-900 border border-amber-200/60 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5">
                <Droplets className="w-3 h-3 text-amber-600 shrink-0" />
                <span>
                  Abastecer{' '}
                  {reserva.combustivelInicial === 'tanque_cheio'
                    ? 'tanque cheio'
                    : `${reserva.litrosAbastecerPrevio}L prévios`}
                </span>
              </div>
            )}

            {acInfo.status === 'com_acessorios' && (
              <div className="bg-amber-50/75 border border-amber-200/70 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] text-amber-950 font-medium">
                <Package className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span className="truncate">
                  {acInfo.items.map((item) => item.shortLabel).join(' · ')}
                </span>
              </div>
            )}

            {acInfo.status === 'sem_acessorios_confirmado' && (
              <div className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                <Package className="w-3 h-3 shrink-0" />
                <span>Sem acessórios</span>
              </div>
            )}

            {colId === 'retornaram' && Number(reserva.abastecimentoLitros) > 0 && (
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 font-mono tabular-nums">
                <Droplets className="w-3 h-3 text-emerald-600 shrink-0" />
                <span>{reserva.abastecimentoLitros}L abastecido</span>
              </div>
            )}
          </div>
        )}

        {colId === 'agendados' &&
          (finStatus.status === 'inadimplente' || finStatus.status === 'alerta_cliente') && (
            <FinancialLaunchAlertBox finStatus={finStatus} compact />
          )}

        {/* Rodapé do Cartão */}
        <div
          className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenPlano(reserva)}
              title="Ver Plano de Navegação"
              className="inline-flex items-center gap-1 px-1.5 py-1 -ml-1.5 rounded-md text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
              <span>Plano</span>
            </button>

            {onEditPlano && (
              <button
                type="button"
                onClick={() => onEditPlano(reserva)}
                title="Editar plano de navegação"
                aria-label="Editar plano de navegação"
                className="p-1 rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}

            {onRemoveReserva && (
              <button
                type="button"
                onClick={() => onRemoveReserva(reserva)}
                title="Cancelar ou excluir da fila"
                aria-label="Cancelar ou excluir da fila"
                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            {colId === 'agendados' && canReorder && totalInCol > 1 && (
              <div className="inline-flex items-center gap-0.5 pl-1 border-l border-slate-200/80">
                <button
                  type="button"
                  onClick={() => handleMoveItem(reserva.id, 'up')}
                  disabled={isReordering || indexInCol === 0}
                  title="Subir 1 posição na fila"
                  aria-label="Subir 1 posição na fila"
                  className="p-1 rounded text-slate-400 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveItem(reserva.id, 'down')}
                  disabled={isReordering || indexInCol === totalInCol - 1}
                  title="Descer 1 posição na fila"
                  aria-label="Descer 1 posição na fila"
                  className="p-1 rounded text-slate-400 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {colId === 'agendados' && (
              <>
                {!confirmed && (
                  <button
                    type="button"
                    onClick={() => openConfirmModal(reserva)}
                    className="h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 transition-colors cursor-pointer"
                    title="Confirmar saída e dados de navegação"
                  >
                    Confirmar
                  </button>
                )}
                {reserva.origem === 'passeios_vale' ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (finStatus.blocksLaunch) {
                        setBlockedLaunchModal({ reserva, finStatus });
                        return;
                      }
                      onMarcarSaida(reserva);
                    }}
                    className={`h-7 px-3 rounded-lg text-xs font-medium text-white transition-colors cursor-pointer ${
                      finStatus.blocksLaunch ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                    title={finStatus.blocksLaunch ? finStatus.detail : 'Embarcação sempre na água — registrar saída'}
                  >
                    {finStatus.blocksLaunch ? 'Saída (Alerta)' : 'Saída'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (finStatus.blocksLaunch) {
                        setBlockedLaunchModal({ reserva, finStatus });
                        return;
                      }
                      onBaixarBarco(reserva);
                    }}
                    className={`h-7 px-3 rounded-lg text-xs font-medium text-white transition-colors cursor-pointer ${
                      finStatus.blocksLaunch ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                    title={finStatus.blocksLaunch ? finStatus.detail : 'Baixar embarcação para o píer'}
                  >
                    {finStatus.blocksLaunch ? 'Baixar (Alerta)' : 'Baixar'}
                  </button>
                )}
              </>
            )}

            {colId === 'nopier' && (
              <>
                <button
                  type="button"
                  onClick={() => onMarcarSaida(reserva)}
                  className="h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 transition-colors cursor-pointer"
                >
                  Saída
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChegadaFuel(reserva)}
                  className="h-7 px-3 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
                >
                  Chegada
                </button>
              </>
            )}

            {colId === 'navegando' && (
              <button
                type="button"
                onClick={() => onOpenChegadaFuel(reserva)}
                className="h-7 px-3 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
              >
                Chegada
              </button>
            )}

            {colId === 'retornaram' && (
              <button
                type="button"
                onClick={() => onSubirBarco(reserva)}
                className="h-7 px-3 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
              >
                {reserva.origem === 'passeios_vale' ? 'Finalizar' : 'Subir'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const columns: Array<{
    id: 'agendados' | 'nopier' | 'navegando' | 'retornaram';
    title: string;
    items: any[];
    dotClass: string;
    emptyText: string;
    lateCount: number;
  }> = [
    {
      id: 'agendados',
      title: 'Agendados',
      items: kanbanAgendados,
      dotClass: 'bg-amber-500',
      emptyText: 'Nenhum agendamento para baixar',
      lateCount: isTodaySelected
        ? kanbanAgendados.filter((r) => forecastPlan.timingById.get(r.id)?.urgency === 'atrasado').length
        : 0
    },
    {
      id: 'nopier',
      title: 'No píer',
      items: kanbanNoPier,
      dotClass: 'bg-sky-500',
      emptyText: 'Nenhuma embarcação no píer',
      lateCount: isTodaySelected
        ? kanbanNoPier.filter(
            (r) => (forecastPlan.timingById.get(r.id)?.departureOverdueAtPierMin || 0) > 0
          ).length
        : 0
    },
    {
      id: 'navegando',
      title: 'Navegando',
      items: kanbanNavegando,
      dotClass: 'bg-blue-600',
      emptyText: 'Nenhuma embarcação navegando',
      lateCount: isTodaySelected
        ? kanbanNavegando.filter(
            (r) => forecastPlan.timingById.get(r.id)?.urgency === 'retorno_atrasado'
          ).length
        : 0
    },
    {
      id: 'retornaram',
      title: 'Retornaram',
      items: kanbanRetornaram,
      dotClass: 'bg-emerald-500',
      emptyText: 'Nenhuma embarcação aguardando subida',
      lateCount: 0
    }
  ];

  const origemOptions: Array<{ value: OrigemFilter; label: string }> = [
    { value: 'todas', label: 'Todas as origens' },
    { value: 'cota', label: 'Cotistas' },
    { value: 'marina', label: 'Marina' },
    { value: 'avulso', label: 'Visitantes avulsos' },
    { value: 'passeios_vale', label: 'Passeios do Vale' },
    ...(dayCounters.hasComercial ? [{ value: 'comercial' as OrigemFilter, label: 'Comercial' }] : [])
  ];

  const nextLaunch = forecastPlan.nextBoatToLaunch;
  const nextLaunchTiming = nextLaunch ? forecastPlan.timingById.get(nextLaunch.id) : undefined;
  const nextLaunchMeta = nextLaunch ? getBoatAndClientTitles(nextLaunch) : null;
  const nextLaunchConfirmed = nextLaunch ? isReservationConfirmed(nextLaunch) : false;

  const hasForecastPulse =
    activeDayReservations.length > 0 ||
    forecastPlan.atrasadasDescida > 0 ||
    forecastPlan.inversionCount > 0;

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-4 pb-20">
      {/* 1. CABEÇALHO LIMPO + RELÓGIO AO VIVO + MODO DE VISÃO + DATA */}
      <header className="pb-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-slate-900">
              Fila do Píer
            </h1>

            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-mono tabular-nums text-slate-700"
              title="Horário atual de Brasília"
            >
              {isSocketConnected && isTodaySelected && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
              <span>{brasiliaNow.timeLabel}</span>
            </span>

            {!isSocketConnected && (
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100 transition-colors cursor-pointer"
                title="Conexão em tempo real offline. Clique para sincronizar."
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reconectar</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-xs text-slate-500 tabular-nums">
            <span className="text-slate-600 font-medium">{formatSubtitleDate(selectedDate)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {dayCounters.totalAtivas}{' '}
              {dayCounters.totalAtivas === 1 ? 'ativa' : 'ativas'}
            </span>
            {dayCounters.confirmados > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-medium">
                  {dayCounters.confirmados}{' '}
                  {dayCounters.confirmados === 1 ? 'confirmada' : 'confirmadas'}
                </span>
              </>
            )}
            {dayCounters.aguardando > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  {dayCounters.aguardando} aguardando
                </span>
              </>
            )}
            {forecastPlan.pontualidadePct !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-medium ${
                    forecastPlan.pontualidadePct >= 80
                      ? 'text-emerald-700'
                      : forecastPlan.pontualidadePct >= 50
                      ? 'text-amber-700'
                      : 'text-rose-700'
                  }`}
                  title={`${forecastPlan.descidasNoPrazo} de ${forecastPlan.totalDescidasComPrevisao} descidas no prazo`}
                >
                  {forecastPlan.pontualidadePct}% no prazo
                </span>
              </>
            )}
          </div>
        </div>

        {/* Controles à direita: Modo Quadro/Sequência + Data compacta + Hoje + Adicionar */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {/* Seletor de visualização */}
          <div className="h-9 inline-flex items-center bg-slate-200/65 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Quadro</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sequencia')}
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'sequencia'
                  ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
              <span>Sequência</span>
              {kanbanAgendados.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {kanbanAgendados.length}
                </span>
              )}
            </button>
          </div>

          <div ref={datePopoverRef} className="relative">
            <div className="inline-flex items-center h-9 bg-white border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <button
                type="button"
                onClick={() => {
                  setOpenPopover('none');
                  onSelectDate(addDaysToDateStr(selectedDate, -1));
                }}
                aria-label="Dia anterior"
                title="Dia anterior"
                className="w-8 h-full inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 rounded-l-lg transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setOpenPopover((prev) => (prev === 'date' ? 'none' : 'date'))}
                aria-expanded={openPopover === 'date'}
                className="px-3 h-full inline-flex items-center gap-2 text-xs font-medium text-slate-800 hover:bg-slate-50 border-x border-slate-200/70 transition-colors cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                <span className="tabular-nums">{formatCompactDateLabel(selectedDate)}</span>
                {selectedDate === todayStr && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                    Hoje
                  </span>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenPopover('none');
                  onSelectDate(addDaysToDateStr(selectedDate, 1));
                }}
                aria-label="Próximo dia"
                title="Próximo dia"
                className="w-8 h-full inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 rounded-r-lg transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {openPopover === 'date' && (
              <div className="absolute right-0 mt-1.5 w-80 bg-white rounded-xl border border-slate-200 shadow-lg p-3 z-40 space-y-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onSelectDate(addDaysToDateStr(selectedDate, -7))}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Semana anterior"
                    aria-label="Semana anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold text-slate-800">
                    {formatMonthYearLabel(selectedDate)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectDate(addDaysToDateStr(selectedDate, 7))}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Próxima semana"
                    aria-label="Próxima semana"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {weekDays.map((day) => (
                    <button
                      key={day.dateStr}
                      type="button"
                      onClick={() => {
                        onSelectDate(day.dateStr);
                        setOpenPopover('none');
                      }}
                      className={`flex flex-col items-center py-2 px-1 rounded-lg transition-colors cursor-pointer ${
                        day.isSelected
                          ? 'bg-slate-900 text-white'
                          : day.isToday
                          ? 'bg-slate-100 text-slate-900 hover:bg-slate-200/70'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium ${
                          day.isSelected
                            ? 'text-slate-300'
                            : day.isWeekend
                            ? 'text-slate-500'
                            : 'text-slate-400'
                        }`}
                      >
                        {day.weekday}
                      </span>
                      <span className="text-xs font-semibold tabular-nums mt-0.5">{day.dayNum}</span>
                      <div className="mt-1 flex items-center gap-0.5 h-3">
                        <span
                          className={`text-[10px] font-mono tabular-nums ${
                            day.isSelected
                              ? 'text-slate-300'
                              : day.activeCount > 0
                              ? 'text-slate-500'
                              : 'text-slate-300'
                          }`}
                        >
                          {day.activeCount > 0 ? day.activeCount : '—'}
                        </span>
                        {day.pendingCount > 0 && (
                          <span className="w-1 h-1 rounded-full bg-amber-500" />
                        )}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  {selectedDate !== todayStr ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDate(todayStr);
                        setOpenPopover('none');
                      }}
                      className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      Ir para hoje
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Exibindo hoje</span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const input = dateInputRef.current;
                      if (!input) return;
                      if (typeof (input as any).showPicker === 'function') {
                        (input as any).showPicker();
                      } else {
                        input.click();
                      }
                    }}
                    className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline underline-offset-2 cursor-pointer"
                  >
                    Escolher outra data
                  </button>
                </div>
              </div>
            )}

            <input
              ref={dateInputRef}
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) {
                  onSelectDate(e.target.value);
                  setOpenPopover('none');
                }
              }}
              aria-label="Selecionar data no calendário"
              className="sr-only"
            />
          </div>

          {selectedDate !== todayStr && (
            <button
              type="button"
              onClick={() => onSelectDate(todayStr)}
              className="h-9 px-3 rounded-lg bg-white border border-slate-200/90 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
            >
              Hoje
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAddFila}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.08)] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar à fila</span>
          </button>
        </div>
      </header>

      {/* 1.5 PAINEL DE CONTROLE DE PREVISÃO INTELIGENTE */}
      {hasForecastPulse && (
        <section className="bg-white rounded-xl border border-slate-200/90 p-3 space-y-2.5">
          {/* Linha de Pulso e Filtros Rápidos */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">
                Controle de previsão
              </span>

              {forecastPlan.atrasadasDescida > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) => (prev === 'atrasadas' ? 'todas' : 'atrasadas'))
                  }
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previsaoFilter === 'atrasadas'
                      ? 'bg-rose-700 border-rose-700 text-white'
                      : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">
                    Atrasadas {forecastPlan.atrasadasDescida}
                    {forecastPlan.maxDelayMin > 0 &&
                      ` · +${formatDurationCompact(forecastPlan.maxDelayMin)}`}
                  </span>
                </button>
              ) : (
                isTodaySelected && (
                  <span className="h-7 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Sem atrasos</span>
                  </span>
                )
              )}

              {forecastPlan.descerAgora > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) => (prev === 'urgentes' ? 'todas' : 'urgentes'))
                  }
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previsaoFilter === 'urgentes'
                      ? 'bg-amber-700 border-amber-700 text-white'
                      : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">Descer agora {forecastPlan.descerAgora}</span>
                </button>
              )}

              {forecastPlan.riscoFila > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) => (prev === 'urgentes' ? 'todas' : 'urgentes'))
                  }
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previsaoFilter === 'urgentes'
                      ? 'bg-orange-700 border-orange-700 text-white'
                      : 'bg-orange-50 border-orange-200 text-orange-900 hover:bg-orange-100'
                  }`}
                >
                  <span className="tabular-nums">Risco de fila {forecastPlan.riscoFila}</span>
                </button>
              )}

              {forecastPlan.semPrevisao > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) =>
                      prev === 'sem_previsao' ? 'todas' : 'sem_previsao'
                    )
                  }
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previsaoFilter === 'sem_previsao'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span className="tabular-nums">Sem previsão {forecastPlan.semPrevisao}</span>
                </button>
              )}

              {(forecastPlan.retornosAtrasados > 0 || forecastPlan.retornosProximos > 0) && (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) => (prev === 'retornos' ? 'todas' : 'retornos'))
                  }
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previsaoFilter === 'retornos'
                      ? 'bg-rose-700 border-rose-700 text-white'
                      : forecastPlan.retornosAtrasados > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                      : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                  }`}
                >
                  <span className="tabular-nums">
                    Retornos{' '}
                    {forecastPlan.retornosAtrasados > 0
                      ? `${forecastPlan.retornosAtrasados} atras.`
                      : `${forecastPlan.retornosProximos} próx.`}
                  </span>
                </button>
              )}

              {forecastPlan.noPierAtrasadasSaida > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPrevisaoFilter((prev) => (prev === 'atrasadas' ? 'todas' : 'atrasadas'))
                  }
                  className="h-7 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 text-xs font-medium tabular-nums transition-colors cursor-pointer"
                  title="Embarcações já no píer além da previsão de saída"
                >
                  No píer atrasadas {forecastPlan.noPierAtrasadasSaida}
                </button>
              )}
            </div>

            {/* Direita: Pico de horário + Ritmo do trator */}
            <div className="flex items-center gap-2 shrink-0">
              {congestedPeak && (
                <span
                  className="h-7 px-2.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-900 text-xs font-medium inline-flex items-center gap-1 tabular-nums"
                  title={`Faixa de ${congestedPeak.label} tem ${congestedPeak.count} descidas previstas (~${congestedPeak.totalMinutes} min de rampa)`}
                >
                  <span>
                    Pico {congestedPeak.label}: {congestedPeak.count} barcos
                  </span>
                </span>
              )}

              <div ref={cyclePopoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenPopover((prev) => (prev === 'cycle' ? 'none' : 'cycle'))}
                  aria-expanded={openPopover === 'cycle'}
                  title="Tempo médio de ciclo do trator por descida"
                  className="h-7 px-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Gauge className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-mono tabular-nums">{cycleMinutes} min/barco</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {openPopover === 'cycle' && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl border border-slate-200 shadow-lg p-1.5 z-40 space-y-0.5">
                    <span className="block px-2 py-1 text-[11px] font-medium text-slate-500">
                      Ritmo do trator por descida
                    </span>
                    {CYCLE_MINUTE_OPTIONS.map((opt) => {
                      const active = cycleMinutes === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setCycleMinutes(opt);
                            setOpenPopover('none');
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-100 text-slate-900 font-medium'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <span className="font-mono tabular-nums">{opt} min / barco</span>
                          {active && <Check className="w-3.5 h-3.5 text-slate-900" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Faixa Contextual de Ação: Próxima descida + Sincronização de fila */}
          {(nextLaunch || forecastPlan.inversionCount > 0) && (
            <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {nextLaunch && nextLaunchMeta && (
                <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap text-xs">
                    <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                      Próxima descida
                    </span>
                    {Number(nextLaunch.posicaoFila) > 0 && (
                      <span className="font-mono tabular-nums text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                        #{nextLaunch.posicaoFila}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDetails(nextLaunch)}
                      className="font-semibold text-slate-900 hover:underline underline-offset-2 truncate cursor-pointer"
                    >
                      {nextLaunchMeta.boatTitle}
                    </button>
                    {(nextLaunchMeta.barco?.vaga || nextLaunch.embarcacaoVaga) && (
                      <span className="text-[11px] text-slate-500">
                        · Vaga {nextLaunchMeta.barco?.vaga || nextLaunch.embarcacaoVaga}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-500 truncate max-w-[160px]">
                      · {nextLaunchMeta.clientTitle}
                    </span>
                    {nextLaunchTiming?.previsaoSaida && (
                      <span className="font-mono tabular-nums text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded">
                        Prev. {nextLaunchTiming.previsaoSaida}
                      </span>
                    )}
                    {nextLaunchTiming?.statusBadge && (
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[11px] font-medium tabular-nums ${getBadgeToneClasses(
                          nextLaunchTiming.statusBadge.tone
                        )}`}
                      >
                        {nextLaunchTiming.statusBadge.label}
                      </span>
                    )}
                    {forecastPlan.nextBoatOutOfPosition && (
                      <span className="text-[11px] font-medium text-amber-800">
                        · Prioridade fora da posição #1
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!nextLaunchConfirmed && (
                      <button
                        type="button"
                        onClick={() => openConfirmModal(nextLaunch)}
                        className="h-7 px-2.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                      >
                        Confirmar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onBaixarBarco(nextLaunch)}
                      className="h-7 px-3 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
                    >
                      Baixar
                    </button>
                  </div>
                </div>
              )}

              {forecastPlan.inversionCount > 0 && (
                <div className="flex items-center gap-2 flex-wrap shrink-0 lg:ml-auto">
                  <span className="text-xs font-medium text-amber-800">
                    Sequência desalinhada ({forecastPlan.inversionCount})
                  </span>
                  <button
                    type="button"
                    onClick={handleSyncOrderByForecast}
                    disabled={isReordering}
                    className="h-7 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>{isReordering ? 'Sincronizando...' : 'Sincronizar por previsão'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. BARRA ÚNICA DE BUSCA, FILTROS E ORDENAÇÃO */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            {/* Busca */}
            <div className="relative w-full sm:w-64 lg:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar barco, cliente ou vaga"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-9 bg-white border border-slate-200/90 rounded-lg pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5 transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Limpar busca"
                  aria-label="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Segmented Control de Confirmação */}
            <div className="h-9 inline-flex items-center bg-slate-200/65 p-0.5 rounded-lg shrink-0">
              {[
                { id: 'todos', label: 'Todos', count: dayCounters.totalAtivas },
                { id: 'confirmados', label: 'Confirmados', count: dayCounters.confirmados },
                { id: 'aguardando', label: 'Aguardando', count: dayCounters.aguardando }
              ].map((item) => {
                const active = confirmacaoFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setConfirmacaoFilter(item.id as ConfirmacaoFilter)}
                    className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Popover de Filtros Avançados */}
            <div ref={filtersPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover((prev) => (prev === 'filters' ? 'none' : 'filters'))}
                aria-expanded={openPopover === 'filters'}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeSecondaryFiltersCount > 0
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filtros</span>
                {activeSecondaryFiltersCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-300">
                    {activeSecondaryFiltersCount}
                  </span>
                )}
              </button>

              {openPopover === 'filters' && (
                <div className="absolute left-0 mt-1.5 w-72 bg-white rounded-xl border border-slate-200 shadow-lg p-3.5 z-40 space-y-4">
                  {/* Situação da Previsão */}
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-slate-500 block">
                      Situação da previsão
                    </span>
                    <div className="space-y-0.5">
                      {[
                        { id: 'todas' as PrevisaoFilter, label: 'Todas as situações' },
                        { id: 'atrasadas' as PrevisaoFilter, label: 'Somente atrasadas' },
                        { id: 'urgentes' as PrevisaoFilter, label: 'Atrasadas + janela/risco' },
                        { id: 'sem_previsao' as PrevisaoFilter, label: 'Sem previsão definida' },
                        { id: 'retornos' as PrevisaoFilter, label: 'Retornos próximos / atrasados' }
                      ].map((opt) => {
                        const selected = previsaoFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPrevisaoFilter(opt.id)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                              selected
                                ? 'bg-slate-100 text-slate-900 font-medium'
                                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-slate-900" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tipo de Embarcação */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-500 block">
                      Tipo de embarcação
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                      {[
                        { id: 'todos', label: 'Todos' },
                        { id: 'lancha', label: `Lanchas (${dayCounters.lanchas})` },
                        { id: 'jet', label: `Jets (${dayCounters.jets})` }
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTipoBarcoFilter(t.id as TipoBarcoFilter)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer truncate ${
                            tipoBarcoFilter === t.id
                              ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Origem */}
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-slate-500 block">Origem</span>
                    <div className="space-y-0.5">
                      {origemOptions.map((opt) => {
                        const selected = origemFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setOrigemFilter(opt.value)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                              selected
                                ? 'bg-slate-100 text-slate-900 font-medium'
                                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-slate-900" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Situação Financeira */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-500 block">
                      Situação financeira
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                      {[
                        { id: 'todos', label: 'Todos' },
                        { id: 'inadimplentes', label: `Inadimp. (${dayCounters.inadimplentes})` },
                        { id: 'em_dia', label: 'Em dia' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFinanceiroFilter(f.id as FinanceiroFilter)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer truncate ${
                            financeiroFilter === f.id
                              ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Requisitos do Passeio */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-500 block">
                      Requisitos do passeio
                    </span>
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setOnlyFuelPrep((v) => !v)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                          onlyFuelPrep
                            ? 'bg-amber-50 border-amber-200 text-amber-900 font-medium'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Droplets className="w-3.5 h-3.5 text-amber-600" />
                          <span>Abastecimento prévio</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {dayCounters.fuelPrep}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOnlyWithAccessories((v) => !v)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                          onlyWithAccessories
                            ? 'bg-amber-50 border-amber-200 text-amber-900 font-medium'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-amber-600" />
                          <span>Com acessórios</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {dayCounters.acessorios}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Rodapé do Popover */}
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                    {activeSecondaryFiltersCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTipoBarcoFilter('todos');
                          setOrigemFilter('todas');
                          setPrevisaoFilter('todas');
                          setFinanceiroFilter('todos');
                          setOnlyFuelPrep(false);
                          setOnlyWithAccessories(false);
                        }}
                        className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => setOpenPopover('none')}
                      className="text-xs font-medium text-slate-900 hover:text-slate-700 cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Atalhos contextuais */}
            {(dayCounters.acessorios > 0 || onlyWithAccessories) && (
              <button
                type="button"
                onClick={() => setOnlyWithAccessories((v) => !v)}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  onlyWithAccessories
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Package className="w-3.5 h-3.5 text-amber-600" />
                <span>Acessórios</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {dayCounters.acessorios}
                </span>
              </button>
            )}

            {(dayCounters.fuelPrep > 0 || onlyFuelPrep) && (
              <button
                type="button"
                onClick={() => setOnlyFuelPrep((v) => !v)}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  onlyFuelPrep
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Droplets className="w-3.5 h-3.5 text-amber-600" />
                <span>Abastecer</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {dayCounters.fuelPrep}
                </span>
              </button>
            )}

            {(dayCounters.inadimplentes > 0 || financeiroFilter === 'inadimplentes') && (
              <button
                type="button"
                onClick={() =>
                  setFinanceiroFilter((v) => (v === 'inadimplentes' ? 'todos' : 'inadimplentes'))
                }
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  financeiroFilter === 'inadimplentes'
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-white border-rose-200/90 text-rose-700 hover:bg-rose-50'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Inadimplentes</span>
                <span className="text-[11px] font-mono tabular-nums text-rose-500">
                  {dayCounters.inadimplentes}
                </span>
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-9 px-2 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>

          {/* Ordenação customizada */}
          <div ref={sortPopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOpenPopover((prev) => (prev === 'sort' ? 'none' : 'sort'))}
              aria-expanded={openPopover === 'sort'}
              className="h-9 px-3 rounded-lg bg-white border border-slate-200/90 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <span>{sortLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {openPopover === 'sort' && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl border border-slate-200 shadow-lg p-1 z-40">
                {[
                  { id: 'fila', label: 'Ordem da fila' },
                  { id: 'inteligente', label: 'Prioridade inteligente' },
                  { id: 'hora_saida', label: 'Horário de saída' },
                  { id: 'alfabetica', label: 'Nome (A–Z)' }
                ].map((opt) => {
                  const selected = sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSortBy(opt.id as FilaSortBy);
                        setOpenPopover('none');
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-100 text-slate-900 font-medium'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-slate-900" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Faixa de Alerta Financeiro do Dia */}
        {dayCounters.inadimplentes > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-rose-50/85 border border-rose-200/90 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap text-rose-950">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span className="font-semibold">
                {dayCounters.inadimplentes} {dayCounters.inadimplentes === 1 ? 'cliente' : 'clientes'} com pendência/inadimplência hoje
              </span>
              {dayCounters.inadimplentesAgendados > 0 && (
                <span className="text-rose-800 tabular-nums">
                  · {dayCounters.inadimplentesAgendados} aguardando descida
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshFinance()}
                disabled={effectiveRefreshingFinance}
                className="text-xs font-medium text-rose-800 hover:text-rose-950 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${effectiveRefreshingFinance ? 'animate-spin' : ''}`} />
                <span>Reverificar</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setFinanceiroFilter((v) => (v === 'inadimplentes' ? 'todos' : 'inadimplentes'))
                }
                className="text-xs font-medium text-rose-900 hover:text-rose-950 hover:underline underline-offset-2 cursor-pointer"
              >
                {financeiroFilter === 'inadimplentes' ? 'Mostrar todos' : 'Filtrar'}
              </button>
            </div>
          </div>
        )}

        {/* Faixa Consolidada de Acessórios do Dia */}
        {dayAcessorios.totalReservasComAcessorios > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-amber-50/80 border border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap text-amber-950">
              <Package className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="font-medium">
                Acessórios do dia: {dayAcessoriosSummaryParts.join(' · ')}
              </span>
              {dayAcessorios.pendentesDescidaComAcessorios > 0 && (
                <span className="text-amber-800 tabular-nums">
                  · {dayAcessorios.pendentesDescidaComAcessorios}{' '}
                  {dayAcessorios.pendentesDescidaComAcessorios === 1 ? 'pendente' : 'pendentes'} de descida
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOnlyWithAccessories((v) => !v)}
              className="text-xs font-medium text-amber-900 hover:text-amber-950 hover:underline underline-offset-2 cursor-pointer"
            >
              {onlyWithAccessories ? 'Mostrar todos' : 'Filtrar'}
            </button>
          </div>
        )}
      </section>

      {/* 3. CONTEÚDO PRINCIPAL: QUADRO KANBAN OU SEQUÊNCIA DE DESCIDAS */}
      {viewMode === 'sequencia' ? (
        <MarinaFilaSequenciaView
          agendados={kanbanAgendados}
          noPier={kanbanNoPier}
          navegando={kanbanNavegando}
          retornaram={kanbanRetornaram}
          forecastPlan={forecastPlan}
          canReorder={canReorder}
          reorderBlockedReason={reorderBlockedReason}
          isReordering={isReordering}
          getEmbarcacao={getEmbarcacao}
          getCliente={getCliente}
          formatDisplayName={formatDisplayName}
          hasFuelPrepRequest={hasFuelPrepRequest}
          isReservationConfirmed={isReservationConfirmed}
          onSyncOrderByForecast={handleSyncOrderByForecast}
          onMoveItem={handleMoveItem}
          onDropReorder={handleDropReorder}
          onOpenQuickPrevisao={(res) => setQuickEditTarget(res)}
          onShiftPrevisao={handleShiftPrevisao}
          onOpenDetails={onOpenDetails}
          onOpenPlano={onOpenPlano}
          onEditPlano={onEditPlano}
          onRemoveReserva={onRemoveReserva}
          onOpenConfirmModal={openConfirmModal}
          onBaixarBarco={onBaixarBarco}
          onMarcarSaida={onMarcarSaida}
          onOpenChegadaFuel={onOpenChegadaFuel}
          onSubirBarco={onSubirBarco}
          getFinancialStatus={getReservaFinancialStatus}
          onBlockedLaunchClick={(reserva, finStatus) => setBlockedLaunchModal({ reserva, finStatus })}
        />
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {columns.map((col) => {
            const isOver = dragOverCol === col.id;
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  onDragOverCol(e);
                  if (dragOverCol !== col.id) setDragOverCol(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col.id) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  setDragOverCol(null);
                  setDragOverCardId(null);
                  draggingMetaRef.current = null;
                  onDropCard(e, col.id);
                }}
                className={`rounded-xl p-2.5 border flex flex-col min-h-[460px] transition-colors ${
                  isOver
                    ? 'bg-slate-200/80 border-slate-400'
                    : 'bg-slate-200/45 border-slate-200/70'
                }`}
              >
                <div className="flex items-center justify-between px-1.5 pt-0.5 pb-2.5 gap-2">
                  <span className="text-[13px] font-semibold text-slate-800 flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full ${col.dotClass}`} />
                    <span>{col.title}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {col.lateCount > 0 && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 tabular-nums">
                        {col.lateCount} atras.
                      </span>
                    )}
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {col.items.length}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 flex-1">
                  {col.items.length === 0 ? (
                    <p className="py-14 px-3 text-center text-xs text-slate-400">
                      {hasActiveFilters ? 'Nenhum resultado para os filtros ativos' : col.emptyText}
                    </p>
                  ) : (
                    col.items.map((reserva, idx) =>
                      renderCard(reserva, col.id, idx, col.items.length)
                    )
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 4. RODAPÉ RECOLHÍVEL DE GUARDADAS & CANCELADAS */}
      {(guardadasList.length > 0 || canceladasList.length > 0) && (
        <section className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {guardadasList.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSecondaryDrawer((prev) => (prev === 'guardadas' ? 'none' : 'guardadas'))
                  }
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    secondaryDrawer === 'guardadas'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Guardadas ({guardadasList.length})</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      secondaryDrawer === 'guardadas' ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}

              {canceladasList.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSecondaryDrawer((prev) => (prev === 'canceladas' ? 'none' : 'canceladas'))
                  }
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    secondaryDrawer === 'canceladas'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-50'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                  <span>Canceladas ({canceladasList.length})</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      secondaryDrawer === 'canceladas' ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>
          </div>

          {secondaryDrawer !== 'none' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(secondaryDrawer === 'guardadas' ? guardadasList : canceladasList).map((res) => {
                const { boatTitle, clientTitle } = getBoatAndClientTitles(res);
                const posFila = Number(res.posicaoFila) || 0;

                return (
                  <div
                    key={res.id}
                    onClick={() => onOpenDetails(res)}
                    className="p-3.5 rounded-xl border border-slate-200/85 bg-white hover:border-slate-300 transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {posFila > 0 && (
                          <span className="text-xs font-mono tabular-nums text-slate-400">
                            #{posFila}
                          </span>
                        )}
                        <span className="font-semibold text-sm text-slate-900 truncate">
                          {boatTitle}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                          secondaryDrawer === 'guardadas'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {secondaryDrawer === 'guardadas' ? 'Guardada' : 'Cancelada'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 truncate">{clientTitle}</p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                      <div className="font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                        {res.previsaoSaida && <span>Prev. {res.previsaoSaida}</span>}
                        {res.horaDescida && <span>· Píer {res.horaDescida}</span>}
                        {res.horaSubida && <span>· Subiu {res.horaSubida}</span>}
                        {Number(res.abastecimentoLitros) > 0 && (
                          <span className="text-emerald-700 font-medium">
                            · {res.abastecimentoLitros}L
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPlano(res);
                          }}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                          <span>Plano</span>
                        </button>
                        {onEditPlano && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditPlano(res);
                            }}
                            title="Editar plano de navegação"
                            className="p-1 rounded text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onRemoveReserva && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveReserva(res);
                            }}
                            title="Cancelar ou excluir da fila"
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 5. MODAL DE EDIÇÃO RÁPIDA DE PREVISÃO */}
      {quickEditTarget && (() => {
        const { boatTitle, clientTitle } = getBoatAndClientTitles(quickEditTarget);
        return (
          <QuickPrevisaoModal
            reserva={quickEditTarget}
            boatTitle={boatTitle}
            clientTitle={clientTitle}
            selectedDate={selectedDate}
            todayStr={todayStr}
            nowMinutes={brasiliaNow.minutes}
            onClose={() => setQuickEditTarget(null)}
            onSave={onUpdatePrevisao}
          />
        );
      })()}

      {/* 6. MODAL DE CONFIRMAÇÃO RÁPIDA DE SAÍDA */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => !isConfirmSaving && setConfirmTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Confirmar saída</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {(() => {
                    const { boatTitle, clientTitle } = getBoatAndClientTitles(confirmTarget);
                    return `${boatTitle} · ${clientTitle}`;
                  })()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isConfirmSaving && setConfirmTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSubmit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Previsão saída</label>
                  <input
                    type="time"
                    value={confirmSaida}
                    onChange={(e) => setConfirmSaida(e.target.value)}
                    required
                    className="w-full h-9 bg-white border border-slate-200 rounded-lg px-3 font-mono font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Previsão retorno</label>
                  <input
                    type="time"
                    value={confirmChegada}
                    onChange={(e) => setConfirmChegada(e.target.value)}
                    required
                    className="w-full h-9 bg-white border border-slate-200 rounded-lg px-3 font-mono font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Destino previsto</label>
                <input
                  type="text"
                  value={confirmDestino}
                  onChange={(e) => setConfirmDestino(e.target.value)}
                  placeholder="Ex: Ilha do Rodeadouro"
                  required
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {DESTINO_SUGESTOES.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setConfirmDestino(sug)}
                      className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200/80 text-slate-600 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Pessoas a bordo</label>
                <div className="relative">
                  <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={confirmPessoas}
                    onChange={(e) => setConfirmPessoas(e.target.value)}
                    required
                    className="w-full h-9 bg-white border border-slate-200 rounded-lg pl-9 pr-3 font-mono font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmTarget(null)}
                  disabled={isConfirmSaving}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isConfirmSaving}
                  className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isConfirmSaving ? 'Confirmando...' : 'Confirmar saída'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. MODAL DE BLOQUEIO FINANCEIRO NA DESCIDA */}
      {blockedLaunchModal && (() => {
        const { reserva, finStatus } = blockedLaunchModal;
        const { boatTitle, clientTitle } = getBoatAndClientTitles(reserva);
        const blockInfo = finStatus.blockInfo;
        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/60"
            onClick={() => setBlockedLaunchModal(null)}
          >
            <div
              className="bg-white rounded-2xl border border-rose-200 shadow-2xl w-full max-w-md overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-rose-100 bg-rose-50/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-rose-950 leading-tight">
                      Alerta Financeiro — Inadimplência na Descida
                    </h3>
                    <p className="text-xs text-rose-800 truncate mt-0.5">
                      {boatTitle} · {clientTitle}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBlockedLaunchModal(null)}
                  className="p-1.5 text-rose-500 hover:text-rose-800 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <p className="text-slate-700 font-medium leading-relaxed">
                  {finStatus.detail}
                </p>

                {blockInfo && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 font-bold text-rose-950">
                      <span>
                        {blockInfo.qtdTitulosVencidos} título(s) vencido(s)
                      </span>
                      <span className="font-mono text-rose-800">
                        {Number(blockInfo.totalVencido || 0).toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })}
                      </span>
                    </div>
                    {blockInfo.oldestDueDate && (
                      <p className="text-[11px] text-rose-800">
                        Vencimento mais antigo: <b>{formatDueDateBR(blockInfo.oldestDueDate)}</b>
                      </p>
                    )}
                    {Array.isArray(blockInfo.titulos) && blockInfo.titulos.length > 0 && (
                      <div className="space-y-1 max-h-40 overflow-y-auto pt-1.5 border-t border-rose-200/70">
                        {blockInfo.titulos.map((t) => (
                          <div key={t.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-rose-100">
                            <span className="truncate font-medium text-slate-800">{t.descricao}</span>
                            <span className="font-mono font-semibold text-rose-700 shrink-0 text-[11px]">
                              {formatDueDateBR(t.dataVencimento)} ·{' '}
                              {Number(t.valor || 0).toLocaleString('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBlockedLaunchModal(null)}
                    className="h-9 px-3.5 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="button"
                    disabled={effectiveRefreshingFinance}
                    onClick={async () => {
                      const fresh = await fetchMarinaFinancialBlocks(true);
                      if (fresh && !propBoatBlocks) {
                        setLocalBoatBlocks(fresh);
                      }
                      if (propOnRefreshFinance) {
                        propOnRefreshFinance();
                      }
                      const nextFin = getReservationFinancialStatus({
                        reserva,
                        client: getCliente(reserva.clienteId),
                        boatBlocks: fresh || effectiveBoatBlocks,
                      });
                      if (!nextFin.blocksLaunch) {
                        setBlockedLaunchModal(null);
                      } else {
                        setBlockedLaunchModal({ reserva, finStatus: nextFin });
                      }
                    }}
                    className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${effectiveRefreshingFinance ? 'animate-spin' : ''}`} />
                    <span>Reverificar Financeiro</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBlockedLaunchModal(null);
                      if (reserva.origem === 'passeios_vale') {
                        onMarcarSaida(reserva);
                      } else {
                        onBaixarBarco(reserva);
                      }
                    }}
                    className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>
                      {reserva.origem === 'passeios_vale'
                        ? 'Registrar Saída Mesmo Assim'
                        : 'Baixar Mesmo Assim'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
