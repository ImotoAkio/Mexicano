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
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
  type ReservationFinancialStatus,
} from '../utils/marinaFinancialStatus';
import {
  FinancialLaunchAlertBox,
  FinancialStatusBadge,
} from './shared/FinancialStatusBadge';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from './ui';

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
      return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/35 dark:text-rose-200 dark:border-rose-800/60';
    case 'amber':
      return 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60';
    case 'orange':
      return 'bg-orange-50 text-orange-900 border-orange-200 dark:bg-orange-950/35 dark:text-orange-200 dark:border-orange-800/60';
    case 'sky':
      return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800/60';
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60';
    default:
      return 'bg-muted text-muted-foreground border-border';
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
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/35 dark:text-teal-200 dark:border-teal-800/60 font-semibold">
            Passeios do Vale
          </Badge>
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800/60 font-medium">
            Na água
          </Badge>
        </span>
      );
    }
    if (origem === 'avulso') {
      return <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">· Avulso</span>;
    }
    if (origem === 'marina') {
      return <span className="text-[11px] text-muted-foreground font-medium">· Marina</span>;
    }
    if (origem === 'comercial') {
      return <span className="text-[11px] text-muted-foreground font-medium">· Comercial</span>;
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
          ? 'border-rose-300 bg-rose-50/30 hover:border-rose-400 dark:border-rose-800/70 dark:bg-rose-950/20'
          : timing?.urgency === 'descer_agora'
          ? 'border-amber-300 bg-amber-50/25 hover:border-amber-400 dark:border-amber-800/70 dark:bg-amber-950/20'
          : timing?.urgency === 'risco_fila'
          ? 'border-orange-300 bg-card hover:border-orange-400 dark:border-orange-800/70'
          : 'border-border bg-card hover:border-foreground/25'
        : colId === 'navegando' && timing?.urgency === 'retorno_atrasado'
        ? 'border-rose-300 bg-rose-50/25 hover:border-rose-400 dark:border-rose-800/70 dark:bg-rose-950/20'
        : colId === 'nopier' && timing && timing.departureOverdueAtPierMin > 0
        ? 'border-rose-300 bg-rose-50/25 hover:border-rose-400 dark:border-rose-800/70 dark:bg-rose-950/20'
        : 'border-border bg-card hover:border-foreground/25';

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
                className="text-xs font-mono tabular-nums text-muted-foreground shrink-0"
                title={`Posição #${posFila} na fila`}
              >
                #{posFila}
              </span>
            )}
            {isJet ? (
              <JetSkiIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            ) : (
              <Ship className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            )}
            <span className="text-sm font-semibold text-foreground truncate">{boatTitle}</span>
            {vaga && (
              <span className="text-[11px] text-muted-foreground shrink-0">· Vaga {vaga}</span>
            )}
            {renderOrigemTag(reserva.origem)}
          </div>

          {/* Pílula clicável de previsão ou horário da etapa */}
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            {colId === 'agendados' ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setQuickEditTarget(reserva)}
                title="Clique para ajustar previsão de saída/retorno"
                className={`h-6 px-2 text-xs font-mono tabular-nums gap-1 ${
                  timing?.previsaoSaida
                    ? timing.urgency === 'atrasado'
                      ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/40 dark:border-rose-800/60 dark:text-rose-200 font-semibold'
                      : timing.urgency === 'descer_agora'
                      ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/40 dark:border-amber-800/60 dark:text-amber-200 font-semibold'
                      : 'bg-muted/60 border-border text-foreground hover:border-foreground/30 font-medium'
                    : 'bg-card border-dashed border-muted-foreground/40 text-muted-foreground hover:text-foreground'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0 opacity-70" />
                <span>
                  {timing?.previsaoSaida ? `Prev. ${timing.previsaoSaida}` : 'Definir prev.'}
                </span>
              </Button>
            ) : colId === 'nopier' ? (
              <span
                title="Horário de descida ao píer"
                className="text-xs font-mono tabular-nums font-medium text-foreground"
              >
                Píer {reserva.horaDescida || '--:--'}
              </span>
            ) : colId === 'navegando' ? (
              <span
                title="Horário de saída efetiva"
                className="text-xs font-mono tabular-nums font-medium text-foreground"
              >
                Saída {reserva.horaSaida || '--:--'}
              </span>
            ) : (
              <span
                title="Horário de retorno ao píer"
                className="text-xs font-mono tabular-nums font-medium text-foreground"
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
                <Badge
                  variant="outline"
                  className={`px-1.5 py-0 text-[11px] font-medium tabular-nums ${getBadgeToneClasses(
                    timing.statusBadge.tone
                  )}`}
                >
                  {timing.statusBadge.label}
                </Badge>
              )}

              {colId === 'agendados' && timing.estimatedLaunchLabel && !timing.isPasseiosVale && (
                <span
                  className="text-muted-foreground font-mono tabular-nums"
                  title="Previsão estimada de descida na rampa conforme ordem da fila"
                >
                  Est. ~{timing.estimatedLaunchLabel}
                </span>
              )}

              {colId === 'agendados' && timing.isOutOfOrder && (
                <Badge
                  variant="outline"
                  className="px-1.5 py-0 bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60 text-[10px] font-medium"
                  title="Posição na fila está fora da ordem cronológica das previsões"
                >
                  Fora de ordem
                </Badge>
              )}

              {colId === 'nopier' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setQuickEditTarget(reserva);
                  }}
                  title="Clique para ajustar previsão"
                  className="font-mono tabular-nums text-muted-foreground hover:text-foreground hover:underline underline-offset-2 cursor-pointer"
                >
                  Prev. {timing.previsaoSaida || '--:--'}
                </button>
              )}

              {colId === 'navegando' && (
                <>
                  {timing.previsaoSaida && (
                    <span className="font-mono tabular-nums text-muted-foreground/80">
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
                    className="font-mono tabular-nums text-muted-foreground hover:text-foreground hover:underline underline-offset-2 cursor-pointer"
                  >
                    · Ret. {timing.previsaoChegada || '--:--'}
                  </button>
                </>
              )}

              {colId === 'retornaram' && timing.previsaoChegada && (
                <span className="font-mono tabular-nums text-muted-foreground">
                  Prev. ret. {timing.previsaoChegada}
                </span>
              )}
            </div>

            {colId === 'nopier' && timing.pierWaitMin !== null && timing.pierWaitMin >= 10 && (
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground shrink-0">
                {formatDurationCompact(timing.pierWaitMin)} no píer
              </span>
            )}
          </div>
        )}

        {/* Linha 2: Cliente + Status Financeiro + Destino/Passageiros */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[13px] font-medium text-foreground/90 truncate">{clientTitle}</p>
            <FinancialStatusBadge finStatus={finStatus} compact />
          </div>

          {(colId === 'agendados' || reserva.destino || reserva.pessoasABordo) && (
            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground">
              {colId === 'agendados' && (
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    confirmed ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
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
                  <MapPin className="w-3 h-3 text-muted-foreground shrink-0" />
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
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 font-medium truncate max-w-[160px]">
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
              <div className="bg-amber-50/80 text-amber-900 border border-amber-200/70 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5">
                <Droplets className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Abastecer{' '}
                  {reserva.combustivelInicial === 'tanque_cheio'
                    ? 'tanque cheio'
                    : `${reserva.litrosAbastecerPrevio}L prévios`}
                </span>
              </div>
            )}

            {acInfo.status === 'com_acessorios' && (
              <div className="bg-amber-50/75 border border-amber-200/70 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] text-amber-950 font-medium">
                <Package className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                <span className="truncate">
                  {acInfo.items.map((item) => item.shortLabel).join(' · ')}
                </span>
              </div>
            )}

            {acInfo.status === 'sem_acessorios_confirmado' && (
              <div className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                <Package className="w-3 h-3 shrink-0" />
                <span>Sem acessórios</span>
              </div>
            )}

            {colId === 'retornaram' && Number(reserva.abastecimentoLitros) > 0 && (
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                <Droplets className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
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
          className="pt-2.5 border-t border-border flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onOpenPlano(reserva)}
              title="Ver Plano de Navegação"
              className="gap-1 -ml-1.5 px-1.5 text-muted-foreground hover:text-foreground"
            >
              <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
              <span>Plano</span>
            </Button>

            {onEditPlano && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onEditPlano(reserva)}
                title="Editar plano de navegação"
                aria-label="Editar plano de navegação"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </Button>
            )}

            {onRemoveReserva && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onRemoveReserva(reserva)}
                title="Cancelar ou excluir da fila"
                aria-label="Cancelar ou excluir da fila"
                className="h-6 w-6 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}

            {colId === 'agendados' && canReorder && totalInCol > 1 && (
              <div className="inline-flex items-center gap-0.5 pl-1 border-l border-border">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleMoveItem(reserva.id, 'up')}
                  disabled={isReordering || indexInCol === 0}
                  title="Subir 1 posição na fila"
                  aria-label="Subir 1 posição na fila"
                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                >
                  <ArrowUp className="w-3 h-3" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleMoveItem(reserva.id, 'down')}
                  disabled={isReordering || indexInCol === totalInCol - 1}
                  title="Descer 1 posição na fila"
                  aria-label="Descer 1 posição na fila"
                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                >
                  <ArrowDown className="w-3 h-3" />
                </Button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {colId === 'agendados' && (
              <>
                {!confirmed && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => openConfirmModal(reserva)}
                    title="Confirmar saída e dados de navegação"
                  >
                    Confirmar
                  </Button>
                )}
                {reserva.origem === 'passeios_vale' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant={finStatus.blocksLaunch ? 'destructive' : 'default'}
                    onClick={() => {
                      if (finStatus.blocksLaunch) {
                        setBlockedLaunchModal({ reserva, finStatus });
                        return;
                      }
                      onMarcarSaida(reserva);
                    }}
                    className={
                      finStatus.blocksLaunch
                        ? ''
                        : 'bg-teal-700 hover:bg-teal-800 text-white'
                    }
                    title={finStatus.blocksLaunch ? finStatus.detail : 'Embarcação sempre na água — registrar saída'}
                  >
                    {finStatus.blocksLaunch ? 'Saída (Alerta)' : 'Saída'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant={finStatus.blocksLaunch ? 'destructive' : 'default'}
                    onClick={() => {
                      if (finStatus.blocksLaunch) {
                        setBlockedLaunchModal({ reserva, finStatus });
                        return;
                      }
                      onBaixarBarco(reserva);
                    }}
                    title={finStatus.blocksLaunch ? finStatus.detail : 'Baixar embarcação para o píer'}
                  >
                    {finStatus.blocksLaunch ? 'Baixar (Alerta)' : 'Baixar'}
                  </Button>
                )}
              </>
            )}

            {colId === 'nopier' && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => onMarcarSaida(reserva)}
                >
                  Saída
                </Button>
                <Button
                  type="button"
                  size="xs"
                  onClick={() => onOpenChegadaFuel(reserva)}
                >
                  Chegada
                </Button>
              </>
            )}

            {colId === 'navegando' && (
              <Button
                type="button"
                size="xs"
                onClick={() => onOpenChegadaFuel(reserva)}
              >
                Chegada
              </Button>
            )}

            {colId === 'retornaram' && (
              <Button
                type="button"
                size="xs"
                onClick={() => onSubirBarco(reserva)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {reserva.origem === 'passeios_vale' ? 'Finalizar' : 'Subir'}
              </Button>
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
      <header className="pb-4 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
              Fila do Píer
            </h1>

            <Badge
              variant="secondary"
              className="gap-1.5 px-2 py-0.5 font-mono tabular-nums font-normal"
              title="Horário atual de Brasília"
            >
              {isSocketConnected && isTodaySelected && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
              <span>{brasiliaNow.timeLabel}</span>
            </Badge>

            {!isSocketConnected && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={onRefresh}
                className="rounded-full bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60 gap-1.5"
                title="Conexão em tempo real offline. Clique para sincronizar."
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reconectar</span>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-xs text-muted-foreground tabular-nums">
            <span className="text-foreground/85 font-medium">{formatSubtitleDate(selectedDate)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {dayCounters.totalAtivas}{' '}
              {dayCounters.totalAtivas === 1 ? 'ativa' : 'ativas'}
            </span>
            {dayCounters.confirmados > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  {dayCounters.confirmados}{' '}
                  {dayCounters.confirmados === 1 ? 'confirmada' : 'confirmadas'}
                </span>
              </>
            )}
            {dayCounters.aguardando > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-300 font-medium">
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
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : forecastPlan.pontualidadePct >= 50
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-rose-700 dark:text-rose-300'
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
          <div className="h-9 inline-flex items-center bg-muted p-0.5 rounded-lg">
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'kanban' ? 'secondary' : 'ghost'}
              onClick={() => setViewMode('kanban')}
              className={`h-8 px-2.5 gap-1.5 rounded-md ${
                viewMode === 'kanban'
                  ? 'bg-card text-foreground shadow-xs hover:bg-card'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Quadro</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'sequencia' ? 'secondary' : 'ghost'}
              onClick={() => setViewMode('sequencia')}
              className={`h-8 px-2.5 gap-1.5 rounded-md ${
                viewMode === 'sequencia'
                  ? 'bg-card text-foreground shadow-xs hover:bg-card'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
              <span>Sequência</span>
              {kanbanAgendados.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {kanbanAgendados.length}
                </span>
              )}
            </Button>
          </div>

          <div ref={datePopoverRef} className="relative">
            <div className="inline-flex items-center h-9 bg-card border border-border rounded-lg shadow-2xs">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setOpenPopover('none');
                  onSelectDate(addDaysToDateStr(selectedDate, -1));
                }}
                aria-label="Dia anterior"
                title="Dia anterior"
                className="w-8 h-full rounded-r-none rounded-l-lg text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>

              <button
                type="button"
                onClick={() => setOpenPopover((prev) => (prev === 'date' ? 'none' : 'date'))}
                aria-expanded={openPopover === 'date'}
                className="px-3 h-full inline-flex items-center gap-2 text-xs font-medium text-foreground hover:bg-muted/50 border-x border-border transition-colors cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="tabular-nums">{formatCompactDateLabel(selectedDate)}</span>
                {selectedDate === todayStr && (
                  <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
                    Hoje
                  </Badge>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </button>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setOpenPopover('none');
                  onSelectDate(addDaysToDateStr(selectedDate, 1));
                }}
                aria-label="Próximo dia"
                title="Próximo dia"
                className="w-8 h-full rounded-l-none rounded-r-lg text-muted-foreground hover:text-foreground"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            {openPopover === 'date' && (
              <div className="absolute right-0 mt-1.5 w-80 bg-popover text-popover-foreground rounded-xl border border-border shadow-lg p-3 z-40 space-y-3">
                <div className="flex items-center justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onSelectDate(addDaysToDateStr(selectedDate, -7))}
                    title="Semana anterior"
                    aria-label="Semana anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <span className="text-xs font-semibold text-foreground">
                    {formatMonthYearLabel(selectedDate)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onSelectDate(addDaysToDateStr(selectedDate, 7))}
                    title="Próxima semana"
                    aria-label="Próxima semana"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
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
                          ? 'bg-primary text-primary-foreground'
                          : day.isToday
                          ? 'bg-muted text-foreground hover:bg-muted/80'
                          : 'text-foreground/80 hover:bg-muted/50'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium ${
                          day.isSelected
                            ? 'text-primary-foreground/75'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {day.weekday}
                      </span>
                      <span className="text-xs font-semibold tabular-nums mt-0.5">{day.dayNum}</span>
                      <div className="mt-1 flex items-center gap-0.5 h-3">
                        <span
                          className={`text-[10px] font-mono tabular-nums ${
                            day.isSelected
                              ? 'text-primary-foreground/80'
                              : day.activeCount > 0
                              ? 'text-muted-foreground'
                              : 'text-muted-foreground/40'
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

                <div className="pt-2.5 border-t border-border flex items-center justify-between gap-2">
                  {selectedDate !== todayStr ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDate(todayStr);
                        setOpenPopover('none');
                      }}
                      className="text-xs font-medium text-foreground hover:underline cursor-pointer"
                    >
                      Ir para hoje
                    </button>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Exibindo hoje</span>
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
                    className="text-xs font-medium text-foreground hover:underline underline-offset-2 cursor-pointer"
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSelectDate(todayStr)}
              className="h-9"
            >
              Hoje
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            onClick={onOpenAddFila}
            className="h-9 gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar à fila</span>
          </Button>
        </div>
      </header>

      {/* 1.5 PAINEL DE CONTROLE DE PREVISÃO INTELIGENTE */}
      {hasForecastPulse && (
        <Card className="bg-card border-border p-3 space-y-2.5 shadow-xs">
          {/* Linha de Pulso e Filtros Rápidos */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-muted-foreground mr-1">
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
                      : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/35 dark:border-rose-800/60 dark:text-rose-200'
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
                  <Badge variant="outline" className="h-7 px-2.5 rounded-lg border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/35 dark:border-emerald-800/60 dark:text-emerald-200 gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Sem atrasos</span>
                  </Badge>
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
                      : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200'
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
                      : 'bg-orange-50 border-orange-200 text-orange-900 hover:bg-orange-100 dark:bg-orange-950/35 dark:border-orange-800/60 dark:text-orange-200'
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
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'bg-muted border-border text-foreground/80 hover:bg-muted/80'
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
                      ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/35 dark:border-rose-800/60 dark:text-rose-200'
                      : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100 dark:bg-sky-950/35 dark:border-sky-800/60 dark:text-sky-200'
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
                  className="h-7 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/35 dark:border-rose-800/60 dark:text-rose-200 text-xs font-medium tabular-nums transition-colors cursor-pointer"
                  title="Embarcações já no píer além da previsão de saída"
                >
                  No píer atrasadas {forecastPlan.noPierAtrasadasSaida}
                </button>
              )}
            </div>

            {/* Direita: Pico de horário + Ritmo do trator */}
            <div className="flex items-center gap-2 shrink-0">
              {congestedPeak && (
                <Badge
                  variant="outline"
                  className="h-7 px-2.5 rounded-lg bg-orange-50 border-orange-200 text-orange-900 dark:bg-orange-950/35 dark:border-orange-800/60 dark:text-orange-200 font-medium tabular-nums"
                  title={`Faixa de ${congestedPeak.label} tem ${congestedPeak.count} descidas previstas (~${congestedPeak.totalMinutes} min de rampa)`}
                >
                  Pico {congestedPeak.label}: {congestedPeak.count} barcos
                </Badge>
              )}

              <div ref={cyclePopoverRef} className="relative">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setOpenPopover((prev) => (prev === 'cycle' ? 'none' : 'cycle'))}
                  aria-expanded={openPopover === 'cycle'}
                  title="Tempo médio de ciclo do trator por descida"
                  className="gap-1.5"
                >
                  <Gauge className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="font-mono tabular-nums">{cycleMinutes} min/barco</span>
                  <ChevronDown className="w-3 h-3 text-muted-foreground" />
                </Button>

                {openPopover === 'cycle' && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-popover text-popover-foreground rounded-xl border border-border shadow-lg p-1.5 z-40 space-y-0.5">
                    <span className="block px-2 py-1 text-[11px] font-medium text-muted-foreground">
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
                              ? 'bg-muted text-foreground font-medium'
                              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                          }`}
                        >
                          <span className="font-mono tabular-nums">{opt} min / barco</span>
                          {active && <Check className="w-3.5 h-3.5 text-foreground" />}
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
            <div className="pt-2.5 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {nextLaunch && nextLaunchMeta && (
                <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap text-xs">
                    <span className="text-[11px] font-semibold text-muted-foreground shrink-0">
                      Próxima descida
                    </span>
                    {Number(nextLaunch.posicaoFila) > 0 && (
                      <Badge variant="secondary" className="font-mono tabular-nums px-1.5 py-0">
                        #{nextLaunch.posicaoFila}
                      </Badge>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDetails(nextLaunch)}
                      className="font-semibold text-foreground hover:underline underline-offset-2 truncate cursor-pointer"
                    >
                      {nextLaunchMeta.boatTitle}
                    </button>
                    {(nextLaunchMeta.barco?.vaga || nextLaunch.embarcacaoVaga) && (
                      <span className="text-[11px] text-muted-foreground">
                        · Vaga {nextLaunchMeta.barco?.vaga || nextLaunch.embarcacaoVaga}
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground truncate max-w-[160px]">
                      · {nextLaunchMeta.clientTitle}
                    </span>
                    {nextLaunchTiming?.previsaoSaida && (
                      <Badge variant="outline" className="font-mono tabular-nums text-[11px] px-1.5 py-0 bg-muted/50">
                        Prev. {nextLaunchTiming.previsaoSaida}
                      </Badge>
                    )}
                    {nextLaunchTiming?.statusBadge && (
                      <Badge
                        variant="outline"
                        className={`px-1.5 py-0 text-[11px] font-medium tabular-nums ${getBadgeToneClasses(
                          nextLaunchTiming.statusBadge.tone
                        )}`}
                      >
                        {nextLaunchTiming.statusBadge.label}
                      </Badge>
                    )}
                    {forecastPlan.nextBoatOutOfPosition && (
                      <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        · Prioridade fora da posição #1
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!nextLaunchConfirmed && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => openConfirmModal(nextLaunch)}
                      >
                        Confirmar
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => onBaixarBarco(nextLaunch)}
                    >
                      Baixar
                    </Button>
                  </div>
                </div>
              )}

              {forecastPlan.inversionCount > 0 && (
                <div className="flex items-center gap-2 flex-wrap shrink-0 lg:ml-auto">
                  <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Sequência desalinhada ({forecastPlan.inversionCount})
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    onClick={handleSyncOrderByForecast}
                    disabled={isReordering}
                    className="gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>{isReordering ? 'Sincronizando...' : 'Sincronizar por previsão'}</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* 2. BARRA ÚNICA DE BUSCA, FILTROS E ORDENAÇÃO */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            {/* Busca */}
            <div className="relative w-full sm:w-64 lg:w-72">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
              <Input
                type="text"
                placeholder="Buscar barco, cliente ou vaga"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 bg-card pl-8 pr-7 text-xs"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-md hover:bg-muted transition-colors cursor-pointer"
                  title="Limpar busca"
                  aria-label="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Segmented Control de Confirmação */}
            <div className="h-9 inline-flex items-center bg-muted p-0.5 rounded-lg shrink-0">
              {[
                { id: 'todos', label: 'Todos', count: dayCounters.totalAtivas },
                { id: 'confirmados', label: 'Confirmados', count: dayCounters.confirmados },
                { id: 'aguardando', label: 'Aguardando', count: dayCounters.aguardando }
              ].map((item) => {
                const active = confirmacaoFilter === item.id;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={active ? 'secondary' : 'ghost'}
                    onClick={() => setConfirmacaoFilter(item.id as ConfirmacaoFilter)}
                    className={`h-8 px-2.5 rounded-md gap-1 whitespace-nowrap ${
                      active
                        ? 'bg-card text-foreground shadow-xs hover:bg-card'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {item.count}
                    </span>
                  </Button>
                );
              })}
            </div>

            {/* Popover de Filtros Avançados */}
            <div ref={filtersPopoverRef} className="relative">
              <Button
                type="button"
                variant={activeSecondaryFiltersCount > 0 ? 'default' : 'outline'}
                size="sm"
                onClick={() => setOpenPopover((prev) => (prev === 'filters' ? 'none' : 'filters'))}
                aria-expanded={openPopover === 'filters'}
                className="h-9 gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filtros</span>
                {activeSecondaryFiltersCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums opacity-80">
                    {activeSecondaryFiltersCount}
                  </span>
                )}
              </Button>

              {openPopover === 'filters' && (
                <div className="absolute left-0 mt-1.5 w-72 bg-popover text-popover-foreground rounded-xl border border-border shadow-lg p-3.5 z-40 space-y-4">
                  {/* Situação da Previsão */}
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground block">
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
                                ? 'bg-muted text-foreground font-medium'
                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-foreground" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tipo de Embarcação */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Tipo de embarcação
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-muted p-1 rounded-lg">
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
                              ? 'bg-card text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Origem */}
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground block">Origem</span>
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
                                ? 'bg-muted text-foreground font-medium'
                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-foreground" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Situação Financeira */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Situação financeira
                    </span>
                    <div className="grid grid-cols-3 gap-1 bg-muted p-1 rounded-lg">
                      {[
                        { id: 'todos', label: 'Todos' },
                        { id: 'inadimplentes', label: `Bloqueados (${dayCounters.inadimplentes})` },
                        { id: 'em_dia', label: 'Em dia' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFinanceiroFilter(f.id as FinanceiroFilter)}
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer truncate ${
                            financeiroFilter === f.id
                              ? 'bg-card text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Requisitos do Passeio */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Requisitos do passeio
                    </span>
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setOnlyFuelPrep((v) => !v)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                          onlyFuelPrep
                            ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200 font-medium'
                            : 'bg-card border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Droplets className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Abastecimento prévio</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                          {dayCounters.fuelPrep}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOnlyWithAccessories((v) => !v)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                          onlyWithAccessories
                            ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200 font-medium'
                            : 'bg-card border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Com acessórios</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                          {dayCounters.acessorios}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Rodapé do Popover */}
                  <div className="pt-2.5 border-t border-border flex items-center justify-between">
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
                        className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => setOpenPopover('none')}
                      className="text-xs font-medium text-foreground hover:text-foreground/75 cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Atalhos contextuais */}
            {(dayCounters.acessorios > 0 || onlyWithAccessories) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOnlyWithAccessories((v) => !v)}
                className={`h-9 gap-1.5 ${
                  onlyWithAccessories
                    ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200'
                    : ''
                }`}
              >
                <Package className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Acessórios</span>
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {dayCounters.acessorios}
                </span>
              </Button>
            )}

            {(dayCounters.fuelPrep > 0 || onlyFuelPrep) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOnlyFuelPrep((v) => !v)}
                className={`h-9 gap-1.5 ${
                  onlyFuelPrep
                    ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-200'
                    : ''
                }`}
              >
                <Droplets className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Abastecer</span>
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {dayCounters.fuelPrep}
                </span>
              </Button>
            )}

            {(dayCounters.inadimplentes > 0 || financeiroFilter === 'inadimplentes') && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setFinanceiroFilter((v) => (v === 'inadimplentes' ? 'todos' : 'inadimplentes'))
                }
                className={`h-9 gap-1.5 ${
                  financeiroFilter === 'inadimplentes'
                    ? 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/35 dark:border-rose-800/60 dark:text-rose-200'
                    : 'border-rose-200/90 text-rose-700 hover:bg-rose-50 dark:border-rose-800/60 dark:text-rose-300 dark:hover:bg-rose-950/30'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>Bloqueados</span>
                <span className="text-[11px] font-mono tabular-nums text-rose-500">
                  {dayCounters.inadimplentes}
                </span>
              </Button>
            )}

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearAllFilters}
                className="h-9 text-muted-foreground hover:text-foreground"
              >
                Limpar filtros
              </Button>
            )}
          </div>

          {/* Ordenação customizada */}
          <div ref={sortPopoverRef} className="relative shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpenPopover((prev) => (prev === 'sort' ? 'none' : 'sort'))}
              aria-expanded={openPopover === 'sort'}
              className="h-9 gap-1.5"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground" />
              <span>{sortLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>

            {openPopover === 'sort' && (
              <div className="absolute right-0 mt-1.5 w-52 bg-popover text-popover-foreground rounded-xl border border-border shadow-lg p-1 z-40">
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
                          ? 'bg-muted text-foreground font-medium'
                          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-foreground" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Faixa de Alerta Financeiro do Dia */}
        {dayCounters.inadimplentes > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-rose-50/85 border border-rose-200/90 dark:bg-rose-950/30 dark:border-rose-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap text-rose-950 dark:text-rose-200">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="font-semibold">
                {dayCounters.inadimplentes} {dayCounters.inadimplentes === 1 ? 'cliente bloqueado' : 'clientes bloqueados'} hoje
              </span>
              {dayCounters.inadimplentesAgendados > 0 && (
                <span className="text-rose-800 dark:text-rose-300 tabular-nums">
                  · {dayCounters.inadimplentesAgendados} aguardando descida
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshFinance()}
                disabled={effectiveRefreshingFinance}
                className="text-xs font-medium text-rose-800 hover:text-rose-950 dark:text-rose-300 dark:hover:text-rose-100 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${effectiveRefreshingFinance ? 'animate-spin' : ''}`} />
                <span>Reverificar</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setFinanceiroFilter((v) => (v === 'inadimplentes' ? 'todos' : 'inadimplentes'))
                }
                className="text-xs font-medium text-rose-900 hover:text-rose-950 dark:text-rose-200 hover:underline underline-offset-2 cursor-pointer"
              >
                {financeiroFilter === 'inadimplentes' ? 'Mostrar todos' : 'Filtrar'}
              </button>
            </div>
          </div>
        )}

        {/* Faixa Consolidada de Acessórios do Dia */}
        {dayAcessorios.totalReservasComAcessorios > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-amber-50/80 border border-amber-200/80 dark:bg-amber-950/30 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap text-amber-950 dark:text-amber-200">
              <Package className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
              <span className="font-medium">
                Acessórios do dia: {dayAcessoriosSummaryParts.join(' · ')}
              </span>
              {dayAcessorios.pendentesDescidaComAcessorios > 0 && (
                <span className="text-amber-800 dark:text-amber-300 tabular-nums">
                  · {dayAcessorios.pendentesDescidaComAcessorios}{' '}
                  {dayAcessorios.pendentesDescidaComAcessorios === 1 ? 'pendente' : 'pendentes'} de descida
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOnlyWithAccessories((v) => !v)}
              className="text-xs font-medium text-amber-900 hover:text-amber-950 dark:text-amber-200 hover:underline underline-offset-2 cursor-pointer"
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
                    ? 'bg-muted border-primary/50'
                    : 'bg-muted/50 border-border'
                }`}
              >
                <div className="flex items-center justify-between px-1.5 pt-0.5 pb-2.5 gap-2">
                  <span className="text-[13px] font-semibold text-foreground flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full ${col.dotClass}`} />
                    <span>{col.title}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {col.lateCount > 0 && (
                      <Badge variant="outline" className="text-[10px] font-medium px-1.5 py-0 bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60 tabular-nums">
                        {col.lateCount} atras.
                      </Badge>
                    )}
                    <span className="text-xs font-mono tabular-nums text-muted-foreground">
                      {col.items.length}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 flex-1">
                  {col.items.length === 0 ? (
                    <p className="py-14 px-3 text-center text-xs text-muted-foreground">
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
                <Button
                  type="button"
                  size="sm"
                  variant={secondaryDrawer === 'guardadas' ? 'default' : 'outline'}
                  onClick={() =>
                    setSecondaryDrawer((prev) => (prev === 'guardadas' ? 'none' : 'guardadas'))
                  }
                  className="gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Guardadas ({guardadasList.length})</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      secondaryDrawer === 'guardadas' ? 'rotate-180' : ''
                    }`}
                  />
                </Button>
              )}

              {canceladasList.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant={secondaryDrawer === 'canceladas' ? 'default' : 'outline'}
                  onClick={() =>
                    setSecondaryDrawer((prev) => (prev === 'canceladas' ? 'none' : 'canceladas'))
                  }
                  className="gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-500" />
                  <span>Canceladas ({canceladasList.length})</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      secondaryDrawer === 'canceladas' ? 'rotate-180' : ''
                    }`}
                  />
                </Button>
              )}
            </div>
          </div>

          {secondaryDrawer !== 'none' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(secondaryDrawer === 'guardadas' ? guardadasList : canceladasList).map((res) => {
                const { boatTitle, clientTitle } = getBoatAndClientTitles(res);
                const posFila = Number(res.posicaoFila) || 0;

                return (
                  <Card
                    key={res.id}
                    onClick={() => onOpenDetails(res)}
                    className="p-3.5 border-border bg-card hover:border-foreground/25 transition-colors cursor-pointer space-y-2 shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {posFila > 0 && (
                          <span className="text-xs font-mono tabular-nums text-muted-foreground">
                            #{posFila}
                          </span>
                        )}
                        <span className="font-semibold text-sm text-foreground truncate">
                          {boatTitle}
                        </span>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-medium px-2 py-0 ${
                          secondaryDrawer === 'guardadas'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60'
                            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/35 dark:text-rose-200 dark:border-rose-800/60'
                        }`}
                      >
                        {secondaryDrawer === 'guardadas' ? 'Guardada' : 'Cancelada'}
                      </Badge>
                    </div>

                    <p className="text-xs text-muted-foreground truncate">{clientTitle}</p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground pt-2 border-t border-border">
                      <div className="font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                        {res.previsaoSaida && <span>Prev. {res.previsaoSaida}</span>}
                        {res.horaDescida && <span>· Píer {res.horaDescida}</span>}
                        {res.horaSubida && <span>· Subiu {res.horaSubida}</span>}
                        {Number(res.abastecimentoLitros) > 0 && (
                          <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                            · {res.abastecimentoLitros}L
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPlano(res);
                          }}
                          className="gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                          <span>Plano</span>
                        </Button>
                        {onEditPlano && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditPlano(res);
                            }}
                            title="Editar plano de navegação"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {onRemoveReserva && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveReserva(res);
                            }}
                            title="Cancelar ou excluir da fila"
                            className="h-6 w-6 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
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
      <Dialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open && !isConfirmSaving) setConfirmTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden bg-card border-border">
          <DialogHeader className="px-5 py-4 border-b border-border space-y-1">
            <DialogTitle className="text-base font-semibold text-foreground">
              Confirmar saída
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {confirmTarget
                ? (() => {
                    const { boatTitle, clientTitle } = getBoatAndClientTitles(confirmTarget);
                    return `${boatTitle} · ${clientTitle}`;
                  })()
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmSubmit} className="p-5 space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="confirm-saida" className="text-xs font-medium text-foreground">
                  Previsão saída
                </Label>
                <Input
                  id="confirm-saida"
                  type="time"
                  value={confirmSaida}
                  onChange={(e) => setConfirmSaida(e.target.value)}
                  required
                  className="h-9 font-mono font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-chegada" className="text-xs font-medium text-foreground">
                  Previsão retorno
                </Label>
                <Input
                  id="confirm-chegada"
                  type="time"
                  value={confirmChegada}
                  onChange={(e) => setConfirmChegada(e.target.value)}
                  required
                  className="h-9 font-mono font-medium"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-destino" className="text-xs font-medium text-foreground">
                Destino previsto
              </Label>
              <Input
                id="confirm-destino"
                type="text"
                value={confirmDestino}
                onChange={(e) => setConfirmDestino(e.target.value)}
                placeholder="Ex: Ilha do Rodeadouro"
                required
                className="h-9"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {DESTINO_SUGESTOES.map((sug) => (
                  <Button
                    key={sug}
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => setConfirmDestino(sug)}
                    className="text-[11px] font-medium"
                  >
                    {sug}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-pessoas" className="text-xs font-medium text-foreground">
                Pessoas a bordo
              </Label>
              <div className="relative">
                <Users className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <Input
                  id="confirm-pessoas"
                  type="number"
                  min={1}
                  max={30}
                  value={confirmPessoas}
                  onChange={(e) => setConfirmPessoas(e.target.value)}
                  required
                  className="h-9 pl-9 font-mono font-medium"
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-border flex flex-row items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmTarget(null)}
                disabled={isConfirmSaving}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isConfirmSaving}
                className="gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isConfirmSaving ? 'Confirmando...' : 'Confirmar saída'}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 7. MODAL DE AVISO FINANCEIRO NA DESCIDA */}
      <Dialog
        open={Boolean(blockedLaunchModal)}
        onOpenChange={(open) => {
          if (!open) setBlockedLaunchModal(null);
        }}
      >
        <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden bg-card border-rose-200 dark:border-rose-800/70">
          {blockedLaunchModal && (() => {
            const { reserva } = blockedLaunchModal;
            const { boatTitle, clientTitle } = getBoatAndClientTitles(reserva);
            return (
              <>
                <DialogHeader className="px-5 py-4 border-b border-rose-100 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/35">
                  <div className="flex items-center gap-2.5 min-w-0 pr-6">
                    <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 text-left">
                      <DialogTitle className="text-sm font-bold text-rose-950 dark:text-rose-100 leading-tight">
                        Aviso — Cliente bloqueado
                      </DialogTitle>
                      <DialogDescription className="text-xs text-rose-800 dark:text-rose-300 truncate mt-0.5">
                        {boatTitle} · {clientTitle}
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <div className="p-5 space-y-4 text-xs">
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50/60 dark:bg-rose-950/25 p-3.5 text-rose-950 dark:text-rose-200 font-medium leading-relaxed">
                    Este cliente está com bloqueio financeiro. Este aviso é apenas informativo e não impede a movimentação da embarcação.
                  </div>

                  <DialogFooter className="pt-2 border-t border-border flex flex-row flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setBlockedLaunchModal(null)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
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
                      className="border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200 gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${effectiveRefreshingFinance ? 'animate-spin' : ''}`} />
                      <span>Reverificar</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setBlockedLaunchModal(null);
                        if (reserva.origem === 'passeios_vale') {
                          onMarcarSaida(reserva);
                        } else {
                          onBaixarBarco(reserva);
                        }
                      }}
                    >
                      {reserva.origem === 'passeios_vale'
                        ? 'Confirmar Saída'
                        : 'Confirmar Descida'}
                    </Button>
                  </DialogFooter>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
