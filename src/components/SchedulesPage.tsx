import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { reservationDB, boatDB, clientDB, syncWithRemote } from '../db';
import { io } from 'socket.io-client';
import { Reserva, Embarcacao, Cliente } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano, MEXICANO_INTERNAL_CLIENT_ID, MEXICANO_INTERNAL_DISPLAY_NAME } from '../utils/constants';
import { getBoatEstoqueResumo } from '../utils/cotaUtils';
import { getBoatOperationRules, formatBoatRulesSummaryBadges } from '../utils/boatRules';
import { getTodayBrasiliaStr } from '../utils/financeOverdue';
import {
  fetchMarinaFinancialBlocks,
  EMPTY_MARINA_FINANCIAL_BLOCKS,
  MarinaFinancialBlocksMap,
} from '../utils/marinaFinancialStatus';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import {
  createGoogleCalendarEvent,
  updateGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  isCalendarConnected
} from '../googleCalendar';
import { JetSkiIcon } from './icons/JetSkiIcon';
import {
  Calendar as CalendarIcon,
  CalendarDays,
  Clock,
  ChevronLeft,
  ChevronRight,
  Anchor,
  RefreshCw,
  Trash2,
  Plus,
  Search,
  CheckCircle,
  FileDown,
  ShieldAlert,
  Wrench,
  AlertTriangle,
  LayoutGrid,
  List,
  Phone,
  X,
  Filter,
  Check,
  Send,
  MessageCircle,
  CheckCircle2,
  Copy,
  CalendarOff,
  MapPin
} from 'lucide-react';
import MonthlyCalendarGenerator from './MonthlyCalendarGenerator';
import SearchableSelect, { SelectOption } from './shared/SearchableSelect';
import {
  useMarinaClosedDates,
  setCachedMarinaClosedDates,
  MarinaClosedDate,
  formatClosedDateBR,
} from '../hooks/useMarinaClosedDates';
import ReservationDatePicker, { OccupiedDateInfo } from './reservation/ReservationDatePicker';
import ReservationOwnerSelector from './reservation/ReservationOwnerSelector';
import ReservationClientContextPanel from './reservation/ReservationClientContextPanel';
import ClientFinancialReportView from './reservation/ClientFinancialReportView';
import { useClientFinancialData } from './reservation/useClientFinancialData';
import {
  PageHeader,
  KpiCard,
  Card,
  CardContent,
  Button,
  Badge,
  Input,
  Textarea,
  Label,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Tabs,
  TabsList,
  TabsTrigger,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Combobox,
  type ComboboxOption,
  Skeleton,
  EmptyState,
  useConfirm,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/utils';

export type PierStatusKey = 'todos' | 'agendado' | 'confirmado' | 'no_pier' | 'navegando' | 'retornou' | 'guardada' | 'cancelado';

export function getPierStatus(res: Reserva): {
  id: 'agendado' | 'confirmado' | 'no_pier' | 'navegando' | 'retornou' | 'guardada' | 'cancelado';
  label: string;
  bg: string;
  text: string;
  dot: string;
  timeLabel?: string;
} {
  const isCanceled = res.status === 'cancelado';
  const isGuardado = res.statusMarina === 'guardada' || res.statusOperacional === 'guardado' || !!res.horaSubida;
  const isChegada = res.statusMarina === 'chegada' || res.statusOperacional === 'retornou' || (!!res.horaChegada && !isGuardado);
  const isNavegando = res.statusMarina === 'saida' || res.statusOperacional === 'navegando' || (!!res.horaSaida && !isChegada && !isGuardado);
  const isNoPier = (res.statusMarina as string) === 'pronta' || res.statusMarina === 'descida' || res.statusMarina === 'pier' || res.statusOperacional === 'pronto_na_agua' || (!!res.horaDescida && !isNavegando && !isChegada && !isGuardado);

  if (isCanceled) {
    return {
      id: 'cancelado',
      label: 'Cancelado',
      bg: 'bg-rose-500/10',
      text: 'text-rose-700 dark:text-rose-400',
      dot: 'bg-rose-500'
    };
  }
  if (isGuardado) {
    return {
      id: 'guardada',
      label: 'Guardada (Hangar)',
      bg: 'bg-muted',
      text: 'text-foreground/80',
      dot: 'bg-muted-foreground',
      timeLabel: res.horaSubida ? `Subida: ${res.horaSubida}` : undefined
    };
  }
  if (isChegada) {
    return {
      id: 'retornou',
      label: 'No Píer (Retorno)',
      bg: 'bg-amber-500/15',
      text: 'text-amber-700 dark:text-amber-400',
      dot: 'bg-amber-500',
      timeLabel: res.horaChegada ? `Chegada: ${res.horaChegada}` : undefined
    };
  }
  if (isNavegando) {
    return {
      id: 'navegando',
      label: 'Em Navegação',
      bg: 'bg-sky-500/15',
      text: 'text-sky-700 dark:text-sky-400',
      dot: 'bg-sky-500 animate-pulse',
      timeLabel: res.horaSaida ? `Saída: ${res.horaSaida}` : undefined
    };
  }
  if (isNoPier) {
    return {
      id: 'no_pier',
      label: 'Pronto no Píer',
      bg: 'bg-emerald-500/15',
      text: 'text-emerald-700 dark:text-emerald-400',
      dot: 'bg-emerald-500',
      timeLabel: res.horaDescida ? `Descida: ${res.horaDescida}` : undefined
    };
  }
  if (res.status === 'confirmado' || (res.statusMarina as string) === 'confirmada' || (res.statusMarina as string) === 'confirmado') {
    return {
      id: 'confirmado',
      label: 'Confirmado',
      bg: 'bg-accent',
      text: 'text-primary dark:text-accent-foreground',
      dot: 'bg-primary'
    };
  }
  return {
    id: 'agendado',
    label: 'Agendado',
    bg: 'bg-muted/70',
    text: 'text-muted-foreground',
    dot: 'bg-muted-foreground'
  };
}

export default function SchedulesPage() {
  const { confirm, ConfirmDialogElement } = useConfirm();

  const getLocalDateStr = (d: Date = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // State Management
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateStr());
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [calendarBoatFilter, setCalendarBoatFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'table' | 'calendar' | 'cards' | 'month'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'month' : 'table'
  );

  const stepCalendarMonth = (offset: number) => {
    setCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + offset, 1));
  };

  const handleSelectDateSynced = (dateStr: string) => {
    setSelectedDate(dateStr);
    const parsed = new Date(dateStr + 'T12:00:00');
    if (!isNaN(parsed.getTime())) {
      setCalendarMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
    }
  };

  const [reservations, setReservations] = useState<Reserva[]>([]);
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { closedDates: marinaDatasFechadas } = useMarinaClosedDates();

  const stepDate = (offset: number) => {
    const cur = new Date(selectedDate + 'T12:00:00');
    cur.setDate(cur.getDate() + offset);
    setSelectedDate(getLocalDateStr(cur));
  };

  const getSubsequentDays = () => {
    const cur = new Date(selectedDate + 'T12:00:00');
    const dates = [];
    const todayStr = getLocalDateStr(new Date());
    for (let i = -2; i <= 4; i++) {
      const d = new Date(cur);
      d.setDate(d.getDate() + i);
      const dStr = getLocalDateStr(d);
      dates.push({
        dateStr: dStr,
        label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        weekday: dStr === todayStr ? 'Hoje' : d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
      });
    }
    return dates;
  };

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [pierStatusFilter, setPierStatusFilter] = useState<PierStatusKey>('todos');
  const [typeFilter, setTypeFilter] = useState<'Todos' | 'Lancha' | 'Jetski'>('Todos');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  // Modals
  const [isNewBookingModalOpen, setIsNewBookingModalOpen] = useState(false);
  const [statusModalEvent, setStatusModalEvent] = useState<Reserva | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    if (type === 'error') {
      toast.error(message);
    } else {
      toast.success(message);
    }
  };

  // Load Data
  const loadData = async (isInitial = false, forceRefresh = false) => {
    const cachedRes = reservationDB.getAll();
    if (cachedRes.length > 0) {
      setReservations([...cachedRes]);
      setBoats([...boatDB.getAll()]);
      setClients([...clientDB.getAll()]);
    }

    if (isInitial || cachedRes.length === 0) {
      setIsLoading(true);
    }

    try {
      await syncWithRemote(forceRefresh);
      setReservations([...reservationDB.getAll()]);
      setBoats([...boatDB.getAll()]);
      setClients([...clientDB.getAll()]);
    } catch (err) {
      console.error('Erro ao sincronizar com servidor:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData(true);

    const token = localStorage.getItem('admin_token');
    let socket: any = null;
    if (token && token !== 'null' && token !== 'undefined') {
      try {
        socket = io(window.location.origin, {
          auth: { token },
          transports: ['polling', 'websocket'],
          reconnectionAttempts: 5
        });

        socket.on('marina_update', async () => {
          await syncWithRemote(true);
          setReservations([...reservationDB.getAll()]);
          setBoats([...boatDB.getAll()]);
          setClients([...clientDB.getAll()]);
        });

        socket.on('config_updated', (data: any) => {
          if (data && data.marina_datas_fechadas !== undefined) {
            setCachedMarinaClosedDates(data.marina_datas_fechadas);
          }
        });
      } catch (e) {
        console.warn('Socket connection warning:', e);
      }
    }

    const interval = setInterval(async () => {
      try {
        await syncWithRemote();
        setReservations([...reservationDB.getAll()]);
        setBoats([...boatDB.getAll()]);
        setClients([...clientDB.getAll()]);
      } catch (e) {
        // silent sync
      }
    }, 12000);

    return () => {
      clearInterval(interval);
      if (socket) socket.disconnect();
    };
  }, []);

  const dailyReservations = useMemo(() => {
    return reservations.filter(r => r.data === selectedDate && r.origem !== 'passeios_vale');
  }, [reservations, selectedDate]);

  const filteredDailyReservations = useMemo(() => {
    return dailyReservations.filter((res) => {
      if (pierStatusFilter !== 'todos') {
        const pStatus = getPierStatus(res);
        if (pStatus.id !== pierStatusFilter) return false;
      }

      const boat = boatDB.getById(res.embarcacaoId);
      const boatType = boat?.tipo === 'jet' ? 'Jetski' : 'Lancha';
      if (typeFilter !== 'Todos' && boatType !== typeFilter) return false;

      if (onlyOverdue) {
        const client = clientDB.getById(res.clienteId);
        if (client?.statusFinanceiro !== 'inadimplente') return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const client = clientDB.getById(res.clienteId);
        const boatMatch = boat ? boat.nome.toLowerCase().includes(q) || getBoatCode(boat).toLowerCase().includes(q) : false;
        const clientMatch = client ? client.nome.toLowerCase().includes(q) || (client.telefone && client.telefone.includes(q)) : false;
        const obsMatch = res.observações ? res.observações.toLowerCase().includes(q) : false;
        if (!boatMatch && !clientMatch && !obsMatch) return false;
      }

      return true;
    });
  }, [dailyReservations, pierStatusFilter, typeFilter, onlyOverdue, searchQuery]);

  const jumpToToday = () => {
    const today = new Date();
    setSelectedDate(getLocalDateStr(today));
    setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
  };

  // Actions
  const handleDeleteReservation = async (res: Reserva) => {
    const boat = boatDB.getById(res.embarcacaoId);
    const client = clientDB.getById(res.clienteId);
    const boatCode = boat ? getBoatCode(boat) : undefined;
    const confirmText = `Deseja realmente excluir o agendamento de ${boatCode || 'embarcação'} para ${client ? client.nome : 'cliente'} em ${res.data}?`;
    const ok = await confirm({
      title: 'Excluir Agendamento',
      description: confirmText,
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });
    if (!ok) return;

    setReservations(prev => prev.filter(r => r.id !== res.id));

    try {
      const deletedOk = await reservationDB.delete(res.id);
      if (!deletedOk) {
        await loadData(false, true);
        showToast('Erro ao excluir agendamento no servidor.', 'error');
        return;
      }

      if (res.googleEventId && isCalendarConnected()) {
        deleteGoogleCalendarEvent(res.googleEventId, boatCode).catch((e) => {
          console.warn('Google event delete warning:', e);
        });
      }

      await loadData(false, true);
      showToast('Agendamento excluído com sucesso.');
    } catch (err: any) {
      console.error(err);
      await loadData(false, true);
      showToast('Erro ao excluir agendamento.', 'error');
    }
  };

  const handleGeneratePDF = async (res: Reserva) => {
    try {
      const boat = boatDB.getById(res.embarcacaoId);
      const client = clientDB.getById(res.clienteId);
      const boatCode = boat ? (boat.numero ? `M${boat.numero}` : boat.nome.split(' ')[0]) : 'M00';
      const boatType = boat ? (boat.tipo === 'jet' ? 'Jetski' : 'Lancha') : 'Lancha';
      const ownerName = client ? client.nome : 'Desconhecido';

      let formattedDate = res.data;
      if (formattedDate.includes('-')) {
        const [y, m, d] = formattedDate.split('-');
        formattedDate = `${d} / ${m} / ${y}`;
      }

      await generateAvisoSaidaPDF({
        data: formattedDate,
        nome: ownerName,
        tipo: boatType,
        nomeEmbarcacao: boatCode,
        pessoasABordo: String(res.pessoasABordo || '02'),
        destino: res.destino || 'Iate Club - Rodeadouro',
        previsaoSaida: res.previsaoSaida || (res.periodo === 'tarde' ? '13:00' : '08:00'),
        previsaoChegada: res.previsaoChegada || (res.periodo === 'manha' ? '13:00' : '18:00'),
        observacao: res.observações || 'Nenhuma'
      });

      showToast('Aviso de Saída (PDF) gerado com sucesso!');
    } catch (err) {
      console.error(err);
      showToast('Erro ao gerar PDF.', 'error');
    }
  };

  // Metrics for Top KPI Cards
  const metrics = useMemo(() => {
    const curYear = calendarMonth.getFullYear();
    const curMonth = calendarMonth.getMonth();
    const monthPrefix = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;

    const monthReservations = reservations.filter(r => r.data.startsWith(monthPrefix) && r.status !== 'cancelado' && r.origem !== 'passeios_vale');
    const dayConfirmed = dailyReservations.filter(r => r.status === 'confirmado' || (r.statusMarina as string) === 'confirmada').length;
    const dayLanchas = dailyReservations.filter(r => {
      const b = boatDB.getById(r.embarcacaoId);
      return b?.tipo !== 'jet';
    }).length;
    const dayJets = dailyReservations.filter(r => {
      const b = boatDB.getById(r.embarcacaoId);
      return b?.tipo === 'jet';
    }).length;

    const overdueCount = dailyReservations.filter(r => {
      const c = clientDB.getById(r.clienteId);
      return c?.statusFinanceiro === 'inadimplente';
    }).length;

    return {
      monthTotal: monthReservations.length,
      dayTotal: dailyReservations.length,
      dayConfirmed,
      dayLanchas,
      dayJets,
      overdueCount
    };
  }, [reservations, dailyReservations, calendarMonth]);

  const parsedSelectedDate = useMemo(() => {
    const d = new Date(selectedDate + 'T12:00:00');
    return isNaN(d.getTime()) ? new Date() : d;
  }, [selectedDate]);

  return (
    <div className="space-y-6">
      {/* 1. Application Header */}
      <Card>
        <CardContent className="p-4 sm:p-6">
          <PageHeader
            breadcrumbs={[
              { label: 'Módulo Náutico' },
              { label: 'Administração' },
              { label: 'Agendamentos de Cotas' },
            ]}
            title="Calendário e Agendamentos de Cotas"
            subtitle="Controle de reservas em tempo real, visualização mensal da grade de embarcações e emissão de saídas."
            actions={
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => loadData(false, true)}
                  disabled={isLoading}
                  title="Recarregar dados"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                  Atualizar
                </Button>

                <Button type="button" variant="secondary" onClick={jumpToToday}>
                  Ir para Hoje
                </Button>

                <Button
                  type="button"
                  onClick={() => setIsNewBookingModalOpen(true)}
                  className="col-span-2 sm:col-span-1"
                >
                  <Plus className="w-4 h-4" />
                  Nova Reserva
                </Button>
              </div>
            }
          />
        </CardContent>
      </Card>

      {/* 2. KPI Metric Widgets */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <KpiCard
          label="Reservas no Mês"
          value={metrics.monthTotal}
          sublabel={
            <span className="capitalize">
              {calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
            </span>
          }
          icon={<CalendarIcon />}
          iconTone="mx"
        />

        <KpiCard
          label={`Saídas em ${parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`}
          value={
            <>
              {metrics.dayTotal} <span className="text-xs sm:text-base font-semibold text-muted-foreground">agend.</span>
            </>
          }
          sublabel={`${metrics.dayLanchas} lancha • ${metrics.dayJets} jet`}
          icon={<Anchor />}
          iconTone="info"
        />

        <KpiCard
          label="Confirmadas"
          value={metrics.dayConfirmed}
          sublabel={`${metrics.dayTotal - metrics.dayConfirmed} pendente(s)`}
          icon={<CheckCircle />}
          iconTone="success"
        />

        <KpiCard
          label="Inadimplência"
          value={metrics.overdueCount > 0 ? `${metrics.overdueCount} cotista(s)` : 'Em dia'}
          sublabel={metrics.overdueCount > 0 ? 'Valores em atraso' : 'Sem débitos na data'}
          icon={metrics.overdueCount > 0 ? <AlertTriangle className="animate-pulse" /> : <ShieldAlert />}
          iconTone={metrics.overdueCount > 0 ? 'destructive' : 'success'}
        />
      </div>

      {/* 3. Navigation Tabs */}
      <Card>
        <CardContent className="p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full md:w-auto">
            <TabsList className="w-full md:w-auto overflow-x-auto hide-scrollbar justify-start">
              <TabsTrigger value="month" className="gap-1.5 whitespace-nowrap shrink-0">
                <CalendarDays className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">Calendário</span>
                <span className="hidden sm:inline">Calendário Mensal</span>
              </TabsTrigger>
              <TabsTrigger value="table" className="gap-1.5 whitespace-nowrap shrink-0">
                <List className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">Agenda ({dailyReservations.length})</span>
                <span className="hidden sm:inline">Tabela do Dia ({dailyReservations.length})</span>
              </TabsTrigger>
              <TabsTrigger value="calendar" className="gap-1.5 whitespace-nowrap shrink-0">
                <CalendarIcon className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">Escala</span>
                <span className="hidden sm:inline">Calendário & WhatsApp</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#25D366] text-white">
                  WhatsApp
                </span>
              </TabsTrigger>
              <TabsTrigger value="cards" className="gap-1.5 whitespace-nowrap shrink-0">
                <LayoutGrid className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">Cards</span>
                <span className="hidden sm:inline">Cards do Dia</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 text-sm">
            <span className="text-xs text-muted-foreground uppercase font-bold">Data Ativa:</span>
            <Badge variant="secondary" className="text-xs sm:text-sm font-semibold">
              {parsedSelectedDate.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* 4. MAIN CONTENT AREA */}
      {activeTab === 'month' ? (
        <div className="space-y-4 sm:space-y-6">
          <InteractiveMonthCalendarView
            calendarMonth={calendarMonth}
            selectedDate={selectedDate}
            onStepMonth={stepCalendarMonth}
            onSelectDate={handleSelectDateSynced}
            reservations={reservations}
            boats={boats}
            clients={clients}
            boatFilter={calendarBoatFilter}
            setBoatFilter={setCalendarBoatFilter}
            marinaDatasFechadas={marinaDatasFechadas}
          />

          <DayAgendaSection
            selectedDate={selectedDate}
            parsedSelectedDate={parsedSelectedDate}
            dailyReservations={dailyReservations}
            reservations={filteredDailyReservations}
            allReservationsCount={dailyReservations.length}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            pierStatusFilter={pierStatusFilter}
            setPierStatusFilter={setPierStatusFilter}
            typeFilter={typeFilter}
            setTypeFilter={setTypeFilter}
            onlyOverdue={onlyOverdue}
            setOnlyOverdue={setOnlyOverdue}
            onOpenNewModal={() => setIsNewBookingModalOpen(true)}
            onOpenStatusModal={(res) => setStatusModalEvent(res)}
            onGeneratePDF={handleGeneratePDF}
            onDelete={handleDeleteReservation}
            onStepDate={stepDate}
            onSetToday={jumpToToday}
            onSelectDate={handleSelectDateSynced}
            daysRibbon={getSubsequentDays()}
            isLoading={isLoading}
            allSystemReservations={reservations}
            marinaDatasFechadas={marinaDatasFechadas}
            hideDateRibbon={true}
          />
        </div>
      ) : activeTab === 'calendar' ? (
        <div className="space-y-6">
          <Card className="bg-emerald-500/10 border-emerald-500/30">
            <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center gap-2">
                    <span>Escala Mensal e Envio para Grupos de WhatsApp</span>
                    <Badge className="bg-[#25D366] hover:bg-[#25D366] text-white text-[10px] uppercase font-extrabold">
                      Disparo Direto
                    </Badge>
                  </h3>
                  <p className="text-xs text-emerald-800 dark:text-emerald-300/90 mt-0.5 leading-relaxed">
                    Selecione a embarcação desejada para gerar a tabela gráfica oficial com o logo da marina e envie automaticamente para o grupo de WhatsApp da embarcação, ou copie a imagem renderizada para a área de transferência.
                  </p>
                </div>
              </div>

              <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('table')} className="shrink-0">
                Ver Tabela do Dia
              </Button>
            </CardContent>
          </Card>

          <MonthlyCalendarGenerator
            initialDate={selectedDate}
            providedBoats={boats}
            providedReservations={reservations}
            providedClients={clients}
            marinaDatasFechadas={marinaDatasFechadas}
          />
        </div>
      ) : activeTab === 'table' ? (
        <div className="space-y-6">
          <DayAgendaSection
            selectedDate={selectedDate}
            parsedSelectedDate={parsedSelectedDate}
            dailyReservations={dailyReservations}
            reservations={filteredDailyReservations}
            allReservationsCount={dailyReservations.length}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            pierStatusFilter={pierStatusFilter}
            setPierStatusFilter={setPierStatusFilter}
            typeFilter={typeFilter}
            setTypeFilter={setTypeFilter}
            onlyOverdue={onlyOverdue}
            setOnlyOverdue={setOnlyOverdue}
            onOpenNewModal={() => setIsNewBookingModalOpen(true)}
            onOpenStatusModal={(res) => setStatusModalEvent(res)}
            onGeneratePDF={handleGeneratePDF}
            onDelete={handleDeleteReservation}
            onStepDate={stepDate}
            onSetToday={jumpToToday}
            onSelectDate={handleSelectDateSynced}
            daysRibbon={getSubsequentDays()}
            isLoading={isLoading}
            allSystemReservations={reservations}
            marinaDatasFechadas={marinaDatasFechadas}
            forceView="table"
          />
        </div>
      ) : (
        <div className="space-y-6">
          <DayAgendaSection
            selectedDate={selectedDate}
            parsedSelectedDate={parsedSelectedDate}
            dailyReservations={dailyReservations}
            reservations={filteredDailyReservations}
            allReservationsCount={dailyReservations.length}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            pierStatusFilter={pierStatusFilter}
            setPierStatusFilter={setPierStatusFilter}
            typeFilter={typeFilter}
            setTypeFilter={setTypeFilter}
            onlyOverdue={onlyOverdue}
            setOnlyOverdue={setOnlyOverdue}
            onOpenNewModal={() => setIsNewBookingModalOpen(true)}
            onOpenStatusModal={(res) => setStatusModalEvent(res)}
            onGeneratePDF={handleGeneratePDF}
            onDelete={handleDeleteReservation}
            onStepDate={stepDate}
            onSetToday={jumpToToday}
            onSelectDate={handleSelectDateSynced}
            daysRibbon={getSubsequentDays()}
            isLoading={isLoading}
            allSystemReservations={reservations}
            marinaDatasFechadas={marinaDatasFechadas}
            forceView="cards"
          />
        </div>
      )}

      {/* 5. NEW RESERVATION MODAL */}
      {isNewBookingModalOpen && (
        <NewBookingModal
          defaultDate={selectedDate}
          boats={boats}
          marinaDatasFechadas={marinaDatasFechadas}
          onClose={() => setIsNewBookingModalOpen(false)}
          onSuccess={(msg, createdDates) => {
            setIsNewBookingModalOpen(false);
            if (createdDates && createdDates.length > 0) {
              handleSelectDateSynced(createdDates[0]);
            }
            loadData(false, true);
            showToast(msg);
          }}
        />
      )}

      {/* 6. STATUS MODAL */}
      {statusModalEvent && (
        <EditStatusModal
          reserva={statusModalEvent}
          onClose={() => setStatusModalEvent(null)}
          onSuccess={(msg) => {
            setStatusModalEvent(null);
            loadData(false, true);
            showToast(msg);
          }}
          onError={(msg) => showToast(msg, 'error')}
        />
      )}

      {ConfirmDialogElement}
    </div>
  );
}

/* ========================================================================= */
/* INTERACTIVE MONTH CALENDAR VIEW                                           */
/* ========================================================================= */
interface InteractiveMonthCalendarViewProps {
  calendarMonth: Date;
  selectedDate: string;
  onStepMonth: (offset: number) => void;
  onSelectDate: (dateStr: string) => void;
  reservations: Reserva[];
  boats: Embarcacao[];
  clients: Cliente[];
  boatFilter: string;
  setBoatFilter: (id: string) => void;
  marinaDatasFechadas: MarinaClosedDate[];
}

function InteractiveMonthCalendarView({
  calendarMonth,
  selectedDate,
  onStepMonth,
  onSelectDate,
  reservations,
  boats,
  clients,
  boatFilter,
  setBoatFilter,
  marinaDatasFechadas,
}: InteractiveMonthCalendarViewProps) {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();

  const daysMatrix = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);
    const cells: Array<{ date: Date; dateStr: string; isCurrentMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ date: d, dateStr: dStr, isCurrentMonth: d.getMonth() === month });
    }
    if (cells.slice(35).every(c => !c.isCurrentMonth)) {
      return cells.slice(0, 35);
    }
    return cells;
  }, [year, month]);

  const reservationsByDate = useMemo(() => {
    const map = new Map<string, Reserva[]>();
    reservations.forEach(r => {
      if (boatFilter !== 'all' && r.embarcacaoId !== boatFilter) return;
      const dStr = r.data?.slice(0, 10);
      if (!dStr) return;
      const list = map.get(dStr) || [];
      list.push(r);
      map.set(dStr, list);
    });
    return map;
  }, [reservations, boatFilter]);

  const closedMap = useMemo(() => {
    const map = new Map<string, MarinaClosedDate>();
    marinaDatasFechadas.forEach(d => map.set(d.data, d));
    return map;
  }, [marinaDatasFechadas]);

  const boatMap = useMemo(() => new Map(boats.map(b => [b.id, b])), [boats]);
  const clientMap = useMemo(() => new Map(clients.map(c => [c.id, c])), [clients]);

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const monthLabel = calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return (
    <Card className="overflow-hidden">
      {/* Header Controls */}
      <div className="p-3.5 sm:p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/40">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => onStepMonth(-1)}
            title="Mês anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <h3 className="text-sm sm:text-base font-bold text-foreground capitalize min-w-[145px] text-center">
            {monthLabel}
          </h3>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => onStepMonth(1)}
            title="Próximo mês"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-64">
          <Select value={boatFilter} onValueChange={setBoatFilter}>
            <SelectTrigger className="text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as embarcações ({boats.length})</SelectItem>
              {boats.map(b => (
                <SelectItem key={b.id} value={b.id}>
                  {getBoatCode(b)} - {b.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Weekday Header */}
      <div className="grid grid-cols-7 bg-muted/60 border-b border-border text-center py-2">
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
          <span key={i} className="md:hidden text-[11px] font-bold text-muted-foreground">{d}</span>
        ))}
        {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map((d) => (
          <span key={d} className="hidden md:inline text-xs font-bold text-muted-foreground">{d}</span>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 bg-border gap-px">
        {daysMatrix.map(({ date, dateStr, isCurrentMonth }) => {
          const dayRes = reservationsByDate.get(dateStr) || [];
          const activeDayRes = dayRes.filter(r => r.status !== 'cancelado');
          const confirmedCount = activeDayRes.filter(r => {
            const st = getPierStatus(r);
            return st.id === 'confirmado' || st.id === 'no_pier' || st.id === 'navegando' || st.id === 'retornou' || st.id === 'guardada';
          }).length;
          const pendingCount = activeDayRes.length - confirmedCount;
          const closedInfo = closedMap.get(dateStr);
          const isSelected = selectedDate === dateStr;
          const isToday = dateStr === todayStr;

          return (
            <button
              type="button"
              key={dateStr}
              onClick={() => onSelectDate(dateStr)}
              className={cn(
                'min-h-[54px] md:min-h-[92px] p-1 md:p-2 flex flex-col justify-between text-left transition-all cursor-pointer relative',
                isSelected
                  ? 'bg-accent ring-2 ring-inset ring-primary z-10'
                  : closedInfo
                    ? isCurrentMonth ? 'bg-rose-500/10 hover:bg-rose-500/15' : 'bg-rose-500/5 text-muted-foreground'
                    : isCurrentMonth ? 'bg-card hover:bg-muted/40' : 'bg-muted/30 text-muted-foreground'
              )}
            >
              <div className="flex items-center justify-between w-full">
                <span
                  className={cn(
                    'text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center',
                    isToday
                      ? 'bg-primary text-primary-foreground'
                      : isSelected
                        ? 'bg-primary/15 text-primary dark:text-accent-foreground'
                        : isCurrentMonth ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {date.getDate()}
                </span>

                {activeDayRes.length > 0 && (
                  <Badge variant="secondary" className="hidden md:inline-flex px-1.5 py-0 h-4 text-[10px]">
                    {activeDayRes.length}
                  </Badge>
                )}
              </div>

              {/* Mobile */}
              <div className="md:hidden flex items-center justify-center gap-1 mt-1 w-full">
                {closedInfo ? (
                  <span className="px-1 py-0.5 rounded text-[9px] font-extrabold bg-rose-600 text-white leading-none">
                    FECH
                  </span>
                ) : activeDayRes.length > 0 ? (
                  <div className="flex items-center gap-0.5">
                    {confirmedCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                    {pendingCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                    <span className="text-[10px] font-extrabold text-foreground leading-none">
                      {activeDayRes.length}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Desktop pills */}
              <div className="hidden md:flex flex-col gap-1 mt-1 w-full">
                {closedInfo && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-600 text-white truncate">
                    FECHADA
                  </span>
                )}
                {activeDayRes.slice(0, 2).map(r => {
                  const boat = boatMap.get(r.embarcacaoId);
                  const client = clientMap.get(r.clienteId);
                  const code = boat ? getBoatCode(boat) : 'EMB';
                  const owner = isInternalMexicano(r.clienteId) || r.origem === 'comercial'
                    ? 'Mexicano'
                    : (client?.nome?.split(' ')[0] || 'Cotista');
                  const st = getPierStatus(r);
                  const isConf = st.id !== 'agendado' && st.id !== 'cancelado';
                  return (
                    <span
                      key={r.id}
                      className={cn(
                        'px-1.5 py-0.5 rounded text-[10px] font-semibold truncate border',
                        isConf
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                      )}
                    >
                      {code} · {owner}
                    </span>
                  );
                })}
                {activeDayRes.length > 2 && (
                  <span className="text-[10px] font-bold text-primary pl-1">
                    +{activeDayRes.length - 2} mais
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="px-3.5 py-2.5 bg-muted/40 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Confirmadas / Píer</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" /> Agendadas</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-600" /> Marina Fechada</span>
        </div>
        <span className="text-[11px] text-primary font-medium">Toque em um dia para ver a agenda abaixo</span>
      </div>
    </Card>
  );
}

/* ========================================================================= */
/* DAY AGENDA COMPONENT (FILTERS, TABLE & CARDS)                             */
/* ========================================================================= */
interface DayAgendaSectionProps {
  selectedDate: string;
  parsedSelectedDate: Date;
  dailyReservations: Reserva[];
  reservations: Reserva[];
  allReservationsCount: number;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  pierStatusFilter: PierStatusKey;
  setPierStatusFilter: (v: PierStatusKey) => void;
  typeFilter: 'Todos' | 'Lancha' | 'Jetski';
  setTypeFilter: (v: 'Todos' | 'Lancha' | 'Jetski') => void;
  onlyOverdue: boolean;
  setOnlyOverdue: (v: boolean) => void;
  onOpenNewModal: () => void;
  onOpenStatusModal: (r: Reserva) => void;
  onGeneratePDF: (r: Reserva) => void;
  onDelete: (r: Reserva) => void;
  onStepDate?: (offset: number) => void;
  onSetToday?: () => void;
  onSelectDate?: (d: string) => void;
  daysRibbon?: Array<{ dateStr: string; label: string; weekday: string }>;
  isLoading?: boolean;
  allSystemReservations?: Reserva[];
  marinaDatasFechadas?: MarinaClosedDate[];
  forceView?: 'table' | 'cards';
  hideDateRibbon?: boolean;
}

function DayAgendaSection({
  selectedDate,
  parsedSelectedDate,
  dailyReservations,
  reservations,
  allReservationsCount,
  searchQuery,
  setSearchQuery,
  pierStatusFilter,
  setPierStatusFilter,
  typeFilter,
  setTypeFilter,
  onlyOverdue,
  setOnlyOverdue,
  onOpenNewModal,
  onOpenStatusModal,
  onGeneratePDF,
  onDelete,
  onStepDate,
  onSetToday,
  onSelectDate,
  daysRibbon,
  isLoading,
  allSystemReservations,
  marinaDatasFechadas = [],
  forceView,
  hideDateRibbon = false,
}: DayAgendaSectionProps) {
  const [internalView, setInternalView] = useState<'table' | 'cards'>(forceView || 'table');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const viewMode = forceView || internalView;

  const closedDatesMap = useMemo(() => {
    const map = new Map<string, MarinaClosedDate>();
    for (const item of marinaDatasFechadas) {
      map.set(item.data, item);
    }
    return map;
  }, [marinaDatasFechadas]);

  const selectedDateClosedInfo = closedDatesMap.get(selectedDate);

  const activeBookingDates = useMemo(() => {
    if (!allSystemReservations || allSystemReservations.length === 0) return [];
    const counts: Record<string, number> = {};
    allSystemReservations.forEach(r => {
      if (r.status !== 'cancelado') {
        counts[r.data] = (counts[r.data] || 0) + 1;
      }
    });
    return Object.entries(counts)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 6);
  }, [allSystemReservations]);

  const pierStatusCounts = useMemo(() => {
    const counts: Record<PierStatusKey, number> = {
      todos: dailyReservations.length,
      agendado: 0,
      confirmado: 0,
      no_pier: 0,
      navegando: 0,
      retornou: 0,
      guardada: 0,
      cancelado: 0
    };
    dailyReservations.forEach(r => {
      const p = getPierStatus(r);
      counts[p.id]++;
    });
    return counts;
  }, [dailyReservations]);

  const hasActiveFilters = pierStatusFilter !== 'todos' || typeFilter !== 'Todos' || onlyOverdue || searchQuery.trim() !== '';

  return (
    <div className="space-y-4">
      {/* Date Ribbon & Controls */}
      {!hideDateRibbon && daysRibbon && onStepDate && onSetToday && onSelectDate && (
        <Card>
          <CardContent className="p-3 sm:p-4 flex flex-col lg:flex-row items-center justify-between gap-3 sm:gap-4">
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-between lg:justify-start">
              <div className="flex items-center gap-1.5 shrink-0">
                <Button type="button" variant="outline" size="icon-sm" onClick={() => onStepDate(-1)} title="Dia Anterior">
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={onSetToday} className="uppercase text-xs">
                  Hoje
                </Button>
                <Button type="button" variant="outline" size="icon-sm" onClick={() => onStepDate(1)} title="Próximo Dia">
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => onSelectDate(e.target.value)}
                className="flex-1 sm:flex-none min-w-[140px] w-auto text-xs"
              />
            </div>

            {/* Quick Days Carousel */}
            <div className="flex items-center gap-2 overflow-x-auto subtle-scrollbar w-full lg:w-auto py-1">
              {daysRibbon.map((dobj) => {
                const isSelected = selectedDate === dobj.dateStr;
                const closedInfo = closedDatesMap.get(dobj.dateStr);
                return (
                  <button
                    type="button"
                    key={dobj.dateStr}
                    onClick={() => onSelectDate(dobj.dateStr)}
                    title={closedInfo ? `Marina fechada: ${closedInfo.motivo || 'Fechamento programado'}` : undefined}
                    className={cn(
                      'flex-1 lg:flex-none flex flex-col items-center justify-center px-4 py-2 rounded-lg transition-all text-center cursor-pointer min-w-[66px] border',
                      isSelected
                        ? closedInfo
                          ? 'bg-rose-600 text-white border-rose-600 font-semibold shadow-xs'
                          : 'bg-primary text-primary-foreground border-primary font-semibold shadow-xs'
                        : closedInfo
                          ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/30'
                          : 'bg-muted/50 hover:bg-card text-muted-foreground hover:text-foreground border-border'
                    )}
                  >
                    <span className="text-[10px] uppercase font-bold tracking-wider leading-none mb-1 opacity-80">
                      {dobj.weekday}
                    </span>
                    <span className="text-xs font-mono font-bold leading-none">
                      {dobj.label}
                    </span>
                    {closedInfo && (
                      <span
                        className={cn(
                          'mt-1 text-[8px] font-extrabold uppercase tracking-tight leading-none px-1 py-0.5 rounded',
                          isSelected ? 'bg-white/20 text-white' : 'bg-rose-500/20 text-rose-800 dark:text-rose-200'
                        )}
                      >
                        Fechado
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Marina Closed Date Alert Banner */}
      {selectedDateClosedInfo && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-lg p-3.5 shadow-2xs flex items-start sm:items-center gap-3 text-rose-900 dark:text-rose-200">
          <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
            <CalendarOff className="w-4 h-4" />
          </div>
          <div className="flex-1 text-xs">
            <span className="font-extrabold uppercase tracking-wider block">
              Marina Fechada nesta data ({formatClosedDateBR(selectedDate)})
            </span>
            <p className="opacity-90 mt-0.5">
              {selectedDateClosedInfo.motivo
                ? `Motivo: ${selectedDateClosedInfo.motivo}. `
                : 'Fechamento programado pelo administrador. '}
              Novos agendamentos pelo Portal do Cotista estão bloqueados neste dia.
            </p>
          </div>
        </div>
      )}

      {/* Header & Filter Controls Bar */}
      <Card>
        <CardContent className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
            <div>
              <h3 className="text-base font-bold text-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>Saídas Agendadas para</span>
                <span className="text-primary">
                  {parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                </span>
                <span className="text-xs font-normal text-muted-foreground capitalize">
                  ({parsedSelectedDate.toLocaleDateString('pt-BR', { weekday: 'long' })})
                </span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Exibindo <strong>{reservations.length}</strong> de <strong>{allReservationsCount}</strong> agendamento(s) cadastrado(s) para este dia.
              </p>
            </div>

            <div className="flex items-center justify-between md:justify-end gap-2.5">
              {!forceView && (
                <div className="hidden md:inline-flex bg-muted p-1 rounded-lg border border-border">
                  <Button
                    type="button"
                    variant={internalView === 'table' ? 'secondary' : 'ghost'}
                    size="icon-sm"
                    onClick={() => setInternalView('table')}
                    className={internalView === 'table' ? 'bg-card text-primary shadow-2xs' : ''}
                    title="Modo Tabela"
                  >
                    <List className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant={internalView === 'cards' ? 'secondary' : 'ghost'}
                    size="icon-sm"
                    onClick={() => setInternalView('cards')}
                    className={internalView === 'cards' ? 'bg-card text-primary shadow-2xs' : ''}
                    title="Modo Cards"
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </Button>
                </div>
              )}

              <Button type="button" size="sm" onClick={onOpenNewModal} className="w-full md:w-auto">
                <Plus className="w-4 h-4" />
                Agendar Saída
              </Button>
            </div>
          </div>

          <div className="h-px bg-border" />

          {/* Row 2: Search + Filters */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 max-w-full md:max-w-sm">
              <div className="relative flex-1">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Buscar por cotista, barco (M19), telefone..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={cn('pl-9 text-xs', searchQuery && 'pr-8')}
                />
                {searchQuery && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>

              <Button
                type="button"
                variant={showMobileFilters || hasActiveFilters ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => setShowMobileFilters(prev => !prev)}
                className="md:hidden shrink-0"
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filtros</span>
                {hasActiveFilters && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
              </Button>
            </div>

            <div className={`${showMobileFilters ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2.5`}>
              {/* Type Pills */}
              <div className="inline-flex bg-muted p-0.5 rounded-lg border border-border">
                {(['Todos', 'Lancha', 'Jetski'] as const).map(tp => (
                  <Button
                    key={tp}
                    type="button"
                    size="xs"
                    variant={typeFilter === tp ? 'secondary' : 'ghost'}
                    onClick={() => setTypeFilter(tp)}
                    className={typeFilter === tp ? 'bg-card shadow-2xs font-semibold' : 'text-muted-foreground'}
                  >
                    {tp}
                  </Button>
                ))}
              </div>

              {/* Inadimplentes Toggle Button */}
              <Button
                type="button"
                size="xs"
                variant={onlyOverdue ? 'destructive' : 'outline'}
                onClick={() => setOnlyOverdue(!onlyOverdue)}
                title="Filtrar apenas cotistas com pendências financeiras em aberto"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Inadimplentes</span>
              </Button>
            </div>
          </div>

          {/* Row 3: Pier Status Filter */}
          <div className={`${showMobileFilters ? 'block' : 'hidden md:block'} pt-2 border-t border-border/70`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Anchor className="w-3.5 h-3.5 text-primary" />
                <span>Status Operacional do Píer:</span>
              </span>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setPierStatusFilter('todos');
                    setTypeFilter('Todos');
                    setOnlyOverdue(false);
                    setSearchQuery('');
                  }}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Limpar todos os filtros
                </button>
              )}
            </div>

            <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto hide-scrollbar pb-1">
              {[
                { id: 'todos', label: 'Todos', count: pierStatusCounts.todos, dot: 'bg-foreground' },
                { id: 'agendado', label: 'Agendado', count: pierStatusCounts.agendado, dot: 'bg-muted-foreground' },
                { id: 'confirmado', label: 'Confirmado', count: pierStatusCounts.confirmado, dot: 'bg-primary' },
                { id: 'no_pier', label: 'Pronto no Píer', count: pierStatusCounts.no_pier, dot: 'bg-emerald-500' },
                { id: 'navegando', label: 'Em Navegação', count: pierStatusCounts.navegando, dot: 'bg-sky-500' },
                { id: 'retornou', label: 'No Píer (Retorno)', count: pierStatusCounts.retornou, dot: 'bg-amber-500' },
                { id: 'guardada', label: 'Guardada (Hangar)', count: pierStatusCounts.guardada, dot: 'bg-muted-foreground' },
                { id: 'cancelado', label: 'Cancelado', count: pierStatusCounts.cancelado, dot: 'bg-rose-500' }
              ].map((btn) => {
                const isSelected = pierStatusFilter === btn.id;
                return (
                  <Button
                    key={btn.id}
                    type="button"
                    size="xs"
                    variant={isSelected ? 'default' : 'outline'}
                    onClick={() => setPierStatusFilter(btn.id as PierStatusKey)}
                    className="shrink-0 whitespace-nowrap gap-2"
                  >
                    <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-primary-foreground' : btn.dot}`} />
                    <span>{btn.label}</span>
                    <Badge
                      variant={isSelected ? 'secondary' : 'outline'}
                      className={cn(
                        'px-1.5 py-0 h-4 text-[10px]',
                        isSelected && 'bg-primary-foreground/20 text-primary-foreground border-0'
                      )}
                    >
                      {btn.count}
                    </Badge>
                  </Button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Content Rendering */}
      {isLoading && allReservationsCount === 0 ? (
        <Card>
          <CardContent className="p-8 sm:p-12 text-center space-y-4">
            <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto" />
            <div className="space-y-1">
              <h4 className="text-base font-semibold text-foreground">Sincronizando agendamentos...</h4>
              <p className="text-xs text-muted-foreground">Carregando as reservas e embarcações do servidor.</p>
            </div>
            <div className="max-w-md mx-auto space-y-2 pt-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </CardContent>
        </Card>
      ) : allReservationsCount === 0 ? (
        <Card>
          <CardContent className="p-6 sm:p-10">
            <EmptyState
              icon={<CalendarIcon />}
              title="Nenhum agendamento para esta data"
              description={`Não há saídas marcadas para ${parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}.`}
              action={
                <Button type="button" size="sm" onClick={onOpenNewModal}>
                  <Plus className="w-4 h-4" />
                  Nova Reserva
                </Button>
              }
              className="border-0 bg-transparent py-4"
            />

            {activeBookingDates.length > 0 && onSelectDate && (
              <div className="pt-4 mt-4 border-t border-border max-w-lg mx-auto text-center">
                <span className="text-xs font-semibold text-foreground block mb-2">
                  Datas com agendamentos cadastrados no sistema:
                </span>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {activeBookingDates.map(([dStr, count]) => {
                    const parts = dStr.split('-');
                    const formatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
                    return (
                      <Button
                        key={dStr}
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => onSelectDate(dStr)}
                        className="gap-1.5"
                      >
                        <CalendarDays className="w-3.5 h-3.5 text-primary" />
                        <span>{formatted} ({count} {count === 1 ? 'saída' : 'saídas'})</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : reservations.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title="Nenhum agendamento para os filtros selecionados"
          description="Não foram encontradas saídas correspondentes aos filtros de status do píer ou busca ativa."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setPierStatusFilter('todos');
                setTypeFilter('Todos');
                setOnlyOverdue(false);
                setSearchQuery('');
              }}
            >
              Redefinir Filtros
            </Button>
          }
        />
      ) : (
        <>
          {/* DESKTOP TABLE VIEW */}
          {viewMode === 'table' && (
            <Card className="hidden md:block overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Embarcação</TableHead>
                    <TableHead>Cotista / Sócio</TableHead>
                    <TableHead>Status Píer / Marina</TableHead>
                    <TableHead>Observações</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reservations.map(res => {
                    const boat = boatDB.getById(res.embarcacaoId);
                    const client = clientDB.getById(res.clienteId);
                    const boatCode = boat ? getBoatCode(boat) : 'M00';
                    const isJet = boat?.tipo === 'jet';
                    const ownerName = client ? client.nome : 'Desconhecido';
                    const initials = ownerName.split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase() || 'SO';
                    const pStatus = getPierStatus(res);

                    return (
                      <TableRow key={res.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <div
                              className={cn(
                                'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border',
                                isJet
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                  : 'bg-accent text-primary dark:text-accent-foreground border-primary/25'
                              )}
                            >
                              {isJet ? <JetSkiIcon className="w-4 h-4" /> : <Anchor className="w-4 h-4" />}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 font-mono font-bold text-sm text-foreground">
                                <span>{boatCode}</span>
                                {boat?.emManutencao && (
                                  <Badge variant="destructive" className="text-[10px] font-sans">
                                    Manutenção
                                  </Badge>
                                )}
                              </div>
                              <span className="text-xs text-muted-foreground">
                                {boat?.nome || 'Embarcação'} • {isJet ? 'Jet' : 'Lancha'}
                              </span>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell>
                          {(() => {
                            const isCommercial = isInternalMexicano(res.clienteId) || isInternalMexicano(client?.nome) || res.origem === 'comercial';
                            if (isCommercial) {
                              return (
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold text-xs flex items-center justify-center shrink-0 border border-amber-500/40">
                                    <Anchor className="w-3.5 h-3.5" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-foreground block">El Mexicano</span>
                                      <Badge variant="warning" className="text-[10px]">
                                        {res.finalidadeComercial === 'sea_trial'
                                          ? 'Test Drive'
                                          : res.finalidadeComercial === 'evento'
                                            ? 'Evento'
                                            : res.finalidadeComercial === 'midia'
                                              ? 'Mídia / Foto'
                                              : 'Comercial'}
                                      </Badge>
                                    </div>
                                    <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                                      {res.cotaUtilizada ? `Fração ${res.cotaUtilizada} • Estoque` : 'Uso Comercial de Estoque'}
                                    </span>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-accent text-accent-foreground font-bold text-xs flex items-center justify-center shrink-0">
                                  {initials}
                                </div>
                                <div>
                                  <span className="font-semibold text-foreground block">{ownerName}</span>
                                  {client?.telefone && (
                                    <span className="text-xs text-muted-foreground">{client.telefone}</span>
                                  )}
                                </div>
                                {client?.statusFinanceiro === 'inadimplente' && (
                                  <Badge variant="destructive" className="text-[10px]">
                                    Inadimplente
                                  </Badge>
                                )}
                              </div>
                            );
                          })()}
                        </TableCell>

                        <TableCell>
                          <div className="space-y-1">
                            <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5', pStatus.bg, pStatus.text)}>
                              <span className={`w-2 h-2 rounded-full ${pStatus.dot}`} />
                              {pStatus.label}
                            </span>
                            {pStatus.timeLabel && (
                              <div className="text-[11px] text-muted-foreground flex items-center gap-1 font-mono">
                                <Clock className="w-3 h-3" />
                                <span>{pStatus.timeLabel}</span>
                              </div>
                            )}
                            {res.destino && (
                              <div className="text-[11px] text-muted-foreground truncate max-w-[170px] flex items-center gap-1" title={res.destino}>
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span className="truncate">{res.destino}</span>
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {res.observações ? `"${res.observações}"` : '—'}
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => onGeneratePDF(res)}
                              title="Aviso de Saída (PDF)"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </Button>

                            <Button
                              type="button"
                              size="xs"
                              onClick={() => onOpenStatusModal(res)}
                              title="Alterar Status"
                            >
                              Status
                            </Button>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onDelete(res)}
                              className="text-muted-foreground hover:text-destructive"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          )}

          {/* OPERATIONAL CARDS VIEW */}
          <div className={`grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4 ${viewMode === 'table' ? 'md:hidden' : ''}`}>
            {reservations.map(res => {
              const boat = boatDB.getById(res.embarcacaoId);
              const client = clientDB.getById(res.clienteId);
              const boatCode = boat ? getBoatCode(boat) : 'M00';
              const isJet = boat?.tipo === 'jet';
              const ownerName = client ? client.nome : 'Desconhecido';
              const initials = ownerName.split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase() || 'SO';
              const pStatus = getPierStatus(res);
              const isCommercial = isInternalMexicano(res.clienteId) || isInternalMexicano(client?.nome) || res.origem === 'comercial';
              const cleanPhone = client?.telefone ? client.telefone.replace(/\D/g, '') : '';

              return (
                <Card key={res.id} className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border',
                          isJet
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                            : 'bg-accent text-primary dark:text-accent-foreground border-primary/25'
                        )}
                      >
                        {isJet ? <JetSkiIcon className="w-4 h-4" /> : <Anchor className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm text-foreground font-mono truncate">
                          {boatCode} - {boat?.nome || 'Embarcação'}
                        </h4>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span>{isJet ? 'Jet Ski' : 'Lancha'}</span>
                          {boat?.emManutencao && (
                            <Badge variant="destructive" className="text-[10px]">
                              Manutenção
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={cn('px-2.5 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5', pStatus.bg, pStatus.text)}>
                        <span className={`w-2 h-2 rounded-full ${pStatus.dot}`} />
                        {pStatus.label}
                      </span>
                      {pStatus.timeLabel && (
                        <span className="text-[10px] text-muted-foreground font-mono">{pStatus.timeLabel}</span>
                      )}
                    </div>
                  </div>

                  {isCommercial ? (
                    <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-3 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-amber-500/25 text-amber-900 dark:text-amber-200 font-bold text-[10px] flex items-center justify-center shrink-0">
                          <Anchor className="w-3 h-3" />
                        </div>
                        <div className="min-w-0 truncate flex items-center gap-1.5">
                          <span className="font-semibold text-foreground">El Mexicano</span>
                          <Badge variant="warning" className="text-[9px]">
                            {res.finalidadeComercial === 'sea_trial'
                              ? 'Test Drive'
                              : res.finalidadeComercial === 'evento'
                                ? 'Evento'
                                : res.finalidadeComercial === 'midia'
                                  ? 'Mídia'
                                  : 'Comercial'}
                          </Badge>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 shrink-0">
                        {res.cotaUtilizada ? `Cota ${res.cotaUtilizada}` : 'Estoque'}
                      </span>
                    </div>
                  ) : (
                    <div className="bg-muted/50 rounded-lg p-3 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-accent text-accent-foreground font-bold text-[10px] flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-foreground truncate">{ownerName}</span>
                            {client?.statusFinanceiro === 'inadimplente' && (
                              <Badge variant="destructive" className="text-[9px]">
                                Inadimplente
                              </Badge>
                            )}
                          </div>
                          {client?.telefone && <span className="text-[11px] text-muted-foreground font-mono">{client.telefone}</span>}
                        </div>
                      </div>
                      {cleanPhone && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button variant="outline" size="icon-sm" asChild title="Ligar">
                            <a href={`tel:${cleanPhone}`}>
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          </Button>
                          <Button
                            variant="outline"
                            size="icon-sm"
                            asChild
                            className="bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                            title="WhatsApp"
                          >
                            <a href={`https://wa.me/55${cleanPhone}`} target="_blank" rel="noreferrer">
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {res.destino && (
                    <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>Destino:</span>
                      <span className="font-medium text-foreground truncate">{res.destino}</span>
                    </div>
                  )}

                  {res.observações && (
                    <p className="text-xs text-muted-foreground italic bg-amber-500/10 p-2.5 rounded-lg border border-amber-500/20">
                      "{res.observações}"
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onDelete(res)}
                      className="text-muted-foreground hover:text-destructive"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                    <div className="flex items-center gap-2 flex-1 justify-end">
                      <Button type="button" variant="outline" size="xs" onClick={() => onGeneratePDF(res)}>
                        <FileDown className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </Button>
                      <Button type="button" size="xs" onClick={() => onOpenStatusModal(res)}>
                        Status
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* ========================================================================= */
/* NEW BOOKING MODAL (REALIZAR AGENDAMENTOS RESERVAS)                        */
/* ========================================================================= */
async function persistReservationCreate(
  payload: Omit<Reserva, 'id' | 'createdAt'>,
  options?: { bypassFinancialBlock?: boolean }
): Promise<Reserva> {
  if (typeof (reservationDB as any).createAsync === 'function') {
    return await reservationDB.createAsync(payload, options);
  }
  const newReservation: Reserva = {
    ...payload,
    statusMarina: payload.statusMarina || 'agendado',
    id: `res_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString()
  };
  const token = localStorage.getItem('admin_token') || localStorage.getItem('client_token');
  const res = await fetch('/api/db/save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({
      type: 'reservations',
      action: 'create',
      data: newReservation,
      ...(options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : {})
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Erro HTTP ${res.status} ao salvar reserva.`);
  }
  await syncWithRemote(true).catch(() => {});
  return (json?.reservation as Reserva) || newReservation;
}

async function persistReservationUpdate(
  id: string,
  updatedFields: Partial<Omit<Reserva, 'id' | 'createdAt'>>,
  options?: { bypassFinancialBlock?: boolean }
): Promise<Reserva> {
  if (typeof (reservationDB as any).updateAsync === 'function') {
    return await reservationDB.updateAsync(id, updatedFields, options);
  }
  const existing = reservationDB.getById(id);
  if (!existing) throw new Error('Reserva não encontrada.');
  const updated: Reserva = { ...existing, ...updatedFields };
  const token = localStorage.getItem('admin_token') || localStorage.getItem('client_token');
  const res = await fetch('/api/db/save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({
      type: 'reservations',
      action: 'update',
      data: updated,
      ...(options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : {})
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Erro HTTP ${res.status} ao atualizar reserva.`);
  }
  await syncWithRemote(true).catch(() => {});
  return (json?.reservation as Reserva) || updated;
}

interface NewBookingModalProps {
  defaultDate: string;
  boats: Embarcacao[];
  marinaDatasFechadas?: MarinaClosedDate[];
  onClose: () => void;
  onSuccess: (msg: string, createdDates?: string[]) => void;
}

function NewBookingModal({ defaultDate, boats, marinaDatasFechadas = [], onClose, onSuccess }: NewBookingModalProps) {
  const todayStrBrasilia = useMemo(() => getTodayBrasiliaStr(), []);
  const [allReservations] = useState<Reserva[]>(() => reservationDB.getAll());
  const [boatTypeFilter, setBoatTypeFilter] = useState<'all' | 'lancha' | 'jet'>('all');
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [bookingMode, setBookingMode] = useState<'single' | 'range' | 'distinct'>('single');
  const [date, setDate] = useState(defaultDate || todayStrBrasilia);
  const [rangeStart, setRangeStart] = useState(defaultDate || todayStrBrasilia);
  const [rangeEnd, setRangeEnd] = useState(defaultDate || todayStrBrasilia);
  const [distinctDates, setDistinctDates] = useState<string[]>([]);
  const [observacoes, setObservacoes] = useState('');
  const [finalidadeComercial, setFinalidadeComercial] = useState<'sea_trial' | 'evento' | 'midia' | 'institucional'>('sea_trial');
  const [cotaUtilizada, setCotaUtilizada] = useState<string>('');
  const [modalView, setModalView] = useState<'booking' | 'financial_report' | 'generate_invoice'>('booking');
  const [mobileTab, setMobileTab] = useState<'booking' | 'client'>('booking');
  const [boatBlocks, setBoatBlocks] = useState<MarinaFinancialBlocksMap>(EMPTY_MARINA_FINANCIAL_BLOCKS);

  const refreshFinancialBlocks = useCallback((force = false) => {
    fetchMarinaFinancialBlocks(force)
      .then((res) => {
        if (res) setBoatBlocks(res);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshFinancialBlocks(false);
  }, [refreshFinancialBlocks]);

  useEffect(() => {
    setModalView('booking');
  }, [selectedClientId]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isSuccessState, setIsSuccessState] = useState(false);
  const [confirmedData, setConfirmedData] = useState<{
    boat: Embarcacao;
    client: Cliente;
    dates: string[];
    observacoes: string;
    isGoogleSynced: boolean;
  } | null>(null);

  const getDatesInRange = (startStr: string, endStr: string): string[] => {
    const dates: string[] = [];
    const start = new Date(startStr + 'T12:00:00');
    const end = new Date(endStr + 'T12:00:00');
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return [];
    const current = new Date(start);
    while (current <= end) {
      const y = current.getFullYear();
      const m = String(current.getMonth() + 1).padStart(2, '0');
      const d = String(current.getDate()).padStart(2, '0');
      dates.push(`${y}-${m}-${d}`);
      current.setDate(current.getDate() + 1);
    }
    return dates;
  };

  const selectedBoatObj = useMemo(
    () => boats.find(b => b.id === selectedBoatId) || null,
    [boats, selectedBoatId]
  );

  const boatRules = useMemo(() => getBoatOperationRules(selectedBoatObj), [selectedBoatObj]);
  const boatRuleBadges = useMemo(() => formatBoatRulesSummaryBadges(selectedBoatObj), [selectedBoatObj]);

  const boatStockResumo = useMemo(() => {
    if (!selectedBoatId) return null;
    const boat = boats.find(b => b.id === selectedBoatId);
    return getBoatEstoqueResumo(selectedBoatId, clientDB.getAll(), boat);
  }, [selectedBoatId, boats]);

  const availableOwners = useMemo(() => {
    if (!selectedBoatId) return [];
    const boat = boats.find(b => b.id === selectedBoatId);
    if (!boat) return [];

    const ownersMap = new Map<string, Cliente>();
    const isValeBoat = (boat.empresas && boat.empresas.length > 0 ? boat.empresas : ['VALE']).includes('VALE');

    if (Array.isArray(boat.donos)) {
      boat.donos.forEach(id => {
        if (!isValeBoat && isInternalMexicano(id)) return;
        const c = clientDB.getById(id);
        if (c) {
          if (!isValeBoat && (isInternalMexicano(c.id) || isInternalMexicano(c.nome))) return;
          ownersMap.set(c.id, c);
        }
      });
    }

    const hasStock = boatStockResumo ? boatStockResumo.cotasDisponiveis > 0 : true;
    if (isValeBoat && hasStock && !ownersMap.has(MEXICANO_INTERNAL_CLIENT_ID)) {
      const mexClient = clientDB.getById(MEXICANO_INTERNAL_CLIENT_ID) || {
        id: MEXICANO_INTERNAL_CLIENT_ID,
        nome: MEXICANO_INTERNAL_DISPLAY_NAME,
        status: 'ativo' as const,
        dataCadastro: new Date().toISOString(),
        embarcacaoId: selectedBoatId,
        cota: boatStockResumo?.listaDisponiveis[0] || 'C1'
      };
      ownersMap.set(MEXICANO_INTERNAL_CLIENT_ID, mexClient as Cliente);
    }

    return Array.from(ownersMap.values()).sort((a, b) => {
      const aIsMex = isInternalMexicano(a.id) || isInternalMexicano(a.nome);
      const bIsMex = isInternalMexicano(b.id) || isInternalMexicano(b.nome);
      if (aIsMex && !bIsMex) return -1;
      if (!aIsMex && bIsMex) return 1;
      return a.nome.localeCompare(b.nome);
    });
  }, [selectedBoatId, boats, boatStockResumo]);

  const selectedClientObj = useMemo(
    () => availableOwners.find(o => o.id === selectedClientId) || null,
    [availableOwners, selectedClientId]
  );

  const isSelectedCommercial = Boolean(
    selectedClientId &&
      (isInternalMexicano(selectedClientId) || isInternalMexicano(selectedClientObj?.nome))
  );

  const {
    summary: financialSummary,
    loading: financialLoading,
    error: financialError,
    refresh: refreshClientFinancial,
  } = useClientFinancialData(selectedClientId || null, { skip: isSelectedCommercial });

  const filteredBoats = useMemo(() => {
    if (boatTypeFilter === 'all') return boats;
    return boats.filter(b => b.tipo === boatTypeFilter);
  }, [boats, boatTypeFilter]);

  const boatComboboxOptions: ComboboxOption[] = useMemo(() => {
    return filteredBoats.map(b => ({
      value: b.id,
      label: `${getBoatCode(b)} (${b.tipo === 'jet' ? 'Jet Ski' : 'Lancha'})`,
      sublabel: b.nome,
      keywords: `${b.nome} ${getBoatCode(b)} ${b.tipo === 'jet' ? 'jet ski' : 'lancha'}`,
      badge: b.emManutencao ? (
        <Badge variant="destructive" className="text-[9px] uppercase gap-0.5">
          <Wrench className="w-2.5 h-2.5" />
          Manutenção
        </Badge>
      ) : undefined
    }));
  }, [filteredBoats]);

  const closedDatesMap = useMemo(() => {
    const map: Record<string, MarinaClosedDate> = {};
    marinaDatasFechadas.forEach(item => {
      if (item?.data) map[item.data] = item;
    });
    return map;
  }, [marinaDatasFechadas]);

  const occupiedDatesMap = useMemo(() => {
    const map: Record<string, OccupiedDateInfo> = {};
    if (!selectedBoatId) return map;
    allReservations.forEach(r => {
      if (
        r.embarcacaoId === selectedBoatId &&
        String(r.status || '').toLowerCase() !== 'cancelado' &&
        r.data
      ) {
        const owner = clientDB.getById(r.clienteId);
        const ownerName = owner ? owner.nome.trim().split(/\s+/).slice(0, 2).join(' ') : 'Reservado';
        map[r.data] = {
          clientName: ownerName,
          status: r.status || 'agendado'
        };
      }
    });
    return map;
  }, [selectedBoatId, allReservations]);

  const activeCountsByClientId = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!selectedBoatId) return counts;
    allReservations.forEach(r => {
      if (
        r.embarcacaoId === selectedBoatId &&
        String(r.status || '').toLowerCase() !== 'cancelado' &&
        r.data >= todayStrBrasilia &&
        r.clienteId
      ) {
        counts[r.clienteId] = (counts[r.clienteId] || 0) + 1;
      }
    });
    return counts;
  }, [selectedBoatId, allReservations, todayStrBrasilia]);

  const blockedByClientId = useMemo(() => {
    const map: Record<string, boolean> = {};
    if (!selectedBoatId) return map;
    availableOwners.forEach(o => {
      const bc = boatBlocks.byBoatClient[`${selectedBoatId}::${o.id}`];
      if (bc?.blocked) map[o.id] = true;
    });
    return map;
  }, [selectedBoatId, availableOwners, boatBlocks]);

  const selectedClientBlockInfo = useMemo(() => {
    if (!selectedBoatId || !selectedClientId) return null;
    return (
      boatBlocks.byBoatClient[`${selectedBoatId}::${selectedClientId}`] ||
      (boatBlocks.byBoatId[selectedBoatId]?.isBoatWideBlock ? boatBlocks.byBoatId[selectedBoatId] : null)
    );
  }, [selectedBoatId, selectedClientId, boatBlocks]);

  const targetDatesList = useMemo(() => {
    if (bookingMode === 'single') return date ? [date] : [];
    if (bookingMode === 'range') return getDatesInRange(rangeStart, rangeEnd);
    return distinctDates.filter(Boolean);
  }, [bookingMode, date, rangeStart, rangeEnd, distinctDates]);

  const selectedClientActiveCount = selectedClientId ? activeCountsByClientId[selectedClientId] || 0 : 0;

  const handleFinish = () => {
    if (confirmedData) {
      onSuccess(
        `Reserva de ${getBoatCode(confirmedData.boat)} realizada com sucesso para ${confirmedData.dates.length} data(s)!`,
        confirmedData.dates
      );
    } else {
      onClose();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedBoatId) {
      setErrorMsg('Selecione uma embarcação.');
      return;
    }
    if (!selectedClientId) {
      setErrorMsg('Selecione um cotista.');
      return;
    }

    const boat = boats.find(b => b.id === selectedBoatId);
    const client = availableOwners.find(c => c.id === selectedClientId);

    if (!boat || !client) {
      setErrorMsg('Dados inválidos.');
      return;
    }

    if (client.status === 'inativo') {
      setErrorMsg('Não é possível criar reservas para cliente com cadastro inativo.');
      return;
    }

    const datesToBook: string[] = targetDatesList.filter(Boolean);

    if (datesToBook.length === 0) {
      setErrorMsg(
        bookingMode === 'distinct'
          ? 'Por favor, adicione pelo menos uma data para a reserva.'
          : bookingMode === 'range'
            ? 'Selecione uma data inicial e final válida.'
            : 'Por favor, informe a data da saída.'
      );
      return;
    }

    const existing = reservationDB.getAll();
    const overlaps = datesToBook.filter(d =>
      existing.some(r => r.embarcacaoId === selectedBoatId && r.data === d && r.status !== 'cancelado')
    );

    if (overlaps.length > 0) {
      const formattedOverlaps = overlaps.map(d => {
        const p = new Date(d + 'T12:00:00');
        return isNaN(p.getTime()) ? d : p.toLocaleDateString('pt-BR');
      });
      setErrorMsg(`A embarcação ${getBoatCode(boat)} já possui reserva confirmada nas seguintes datas: ${formattedOverlaps.join(', ')}.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const isComercial = isInternalMexicano(selectedClientId) || isInternalMexicano(client.nome);
      const finalObs = isComercial
        ? `[COMERCIAL: ${
            finalidadeComercial === 'sea_trial'
              ? 'Test Drive de Venda'
              : finalidadeComercial === 'evento'
                ? 'Evento Comercial'
                : finalidadeComercial === 'midia'
                  ? 'Captação de Mídia'
                  : 'Uso Institucional'
          }${cotaUtilizada ? ` • Cota ${cotaUtilizada}` : ''}] ${observacoes}`.trim()
        : observacoes;

      const isMarinaOnlyBoat = boat.empresas?.includes('MARINA') && !boat.empresas?.includes('VALE');

      for (const d of datesToBook) {
        const saved = await persistReservationCreate(
          {
            embarcacaoId: selectedBoatId,
            clienteId: selectedClientId,
            data: d,
            periodo: 'dia_inteiro',
            observações: finalObs,
            status: 'agendado',
            statusMarina: 'agendado',
            origem: isComercial ? 'comercial' : isMarinaOnlyBoat ? 'marina' : 'cota',
            finalidadeComercial: isComercial ? finalidadeComercial : undefined,
            cotaUtilizada: isComercial ? (cotaUtilizada || boatStockResumo?.listaDisponiveis[0] || 'C1') : undefined,
          },
          { bypassFinancialBlock: true }
        );

        try {
          if (isCalendarConnected()) {
            const gResult = await createGoogleCalendarEvent(boat, client, {
              embarcacaoId: selectedBoatId,
              clienteId: selectedClientId,
              data: d,
              periodo: 'dia_inteiro',
              observações: finalObs,
              status: 'agendado'
            });
            if (gResult?.eventId) {
              await persistReservationUpdate(saved.id, { googleEventId: gResult.eventId }).catch((gUpdErr) => {
                console.warn('Google Calendar eventId link warning:', gUpdErr);
              });
            }
          }
        } catch (gErr) {
          console.warn('Google Calendar creation warning:', gErr);
        }
      }

      setConfirmedData({
        boat,
        client,
        dates: datesToBook,
        observacoes,
        isGoogleSynced: isCalendarConnected(),
      });
      setIsSuccessState(true);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'Erro ao gravar reserva.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSuccessState && confirmedData) {
    const { boat, client, dates, observacoes: obs, isGoogleSynced } = confirmedData;
    const formattedDates = dates.map(d => {
      const p = new Date(d + 'T12:00:00');
      return isNaN(p.getTime())
        ? d
        : p.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    });

    return (
      <Dialog open onOpenChange={(open) => { if (!open) handleFinish(); }}>
        <DialogContent
          showCloseButton={false}
          className="w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-4xl max-h-[94dvh] flex flex-col p-0 gap-0"
        >
          <DialogHeader className="px-5 py-3.5 border-b border-border bg-muted/40 shrink-0 flex-row items-center justify-between gap-2 space-y-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base truncate">Reserva Confirmada com Sucesso!</DialogTitle>
                <DialogDescription className="text-xs truncate">
                  O agendamento foi salvo. Confira o calendário da embarcação abaixo.
                </DialogDescription>
              </div>
            </div>
            <button
              type="button"
              onClick={handleFinish}
              aria-label="Fechar"
              className="size-11 rounded-xl inline-flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors touch-manipulation cursor-pointer shrink-0"
            >
              <X className="size-5" />
            </button>
          </DialogHeader>

          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 min-h-0 subtle-scrollbar">
            <div className="bg-muted/40 border border-border rounded-xl p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-0.5">Embarcação</span>
                  <p className="font-semibold text-foreground text-sm flex items-center gap-1.5">
                    <span>{getBoatCode(boat)}</span>
                    <span className="text-muted-foreground font-normal">•</span>
                    <span className="truncate">{boat.nome}</span>
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-0.5">Cotista / Coproprietário</span>
                  <p className="font-semibold text-foreground text-sm truncate">{client.nome}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {client.cota ? `Cota ${client.cota}` : 'Sem cota'}
                    {client.telefone ? ` • ${client.telefone}` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-0.5">Data(s) da Saída</span>
                  <p className="font-semibold text-foreground text-sm">
                    {formattedDates.join(', ')}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Dia Inteiro (8h às 18h)</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block mb-0.5">Google Agenda</span>
                  {isGoogleSynced ? (
                    <Badge variant="success" className="gap-1 text-[11px]">
                      <Check className="w-3 h-3" /> Sincronizado
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[11px]">
                      Salvo Localmente
                    </Badge>
                  )}
                </div>
              </div>

              {obs && (
                <div className="mt-3 pt-2.5 border-t border-border text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">Observações: </span>
                  <span>{obs}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-primary" />
                  Calendário Mensal da Embarcação
                </span>
                <span className="text-[11px] text-muted-foreground">
                  A reserva já está destacada na tabela abaixo
                </span>
              </div>

              <div id="new-booking-calendar-container" className="rounded-xl border border-border bg-muted/30 p-1">
                <MonthlyCalendarGenerator
                  initialBoatId={boat.id}
                  initialDate={dates[0]}
                  autoExport={false}
                  providedBoats={boats}
                  providedReservations={reservationDB.getAll()}
                  marinaDatasFechadas={marinaDatasFechadas}
                  clientName={client.nome}
                  reservationDates={dates.map(d => {
                    const p = new Date(d + 'T12:00:00');
                    return isNaN(p.getTime()) ? d : p.toLocaleDateString('pt-BR');
                  }).join(', ')}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="px-5 py-3.5 border-t border-border bg-muted/40 shrink-0">
            <Button type="button" onClick={handleFinish} className="h-12 px-6 rounded-xl font-bold touch-manipulation">
              <Check className="w-4 h-4" />
              <span>Concluir e Fechar</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-4xl lg:max-w-5xl max-h-[94dvh] flex flex-col p-0 gap-0 overflow-hidden"
      >
        <DialogHeader className="px-4 sm:px-6 py-3.5 border-b border-border shrink-0 flex-row items-center justify-between gap-2 space-y-0">
          <div className="min-w-0">
            <DialogTitle className="text-base sm:text-lg truncate">
              {modalView === 'financial_report'
                ? 'Relatório Financeiro do Cliente'
                : modalView === 'generate_invoice'
                  ? 'Gerar Fatura (Asaas)'
                  : 'Nova Reserva / Agendamento'}
            </DialogTitle>
            <DialogDescription className="text-xs truncate">
              {modalView === 'booking'
                ? 'Realize o agendamento de saída para embarcação cotizada.'
                : selectedClientObj?.nome || 'Consulta financeira integrada.'}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="size-11 rounded-xl inline-flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors touch-manipulation cursor-pointer shrink-0"
          >
            <X className="size-5" />
          </button>
        </DialogHeader>

        {modalView !== 'booking' && selectedClientObj && !isSelectedCommercial ? (
          <ClientFinancialReportView
            client={selectedClientObj}
            summary={financialSummary}
            loading={financialLoading}
            error={financialError}
            initialMode={modalView === 'generate_invoice' ? 'invoice' : 'report'}
            onBack={() => setModalView('booking')}
            onRefresh={() => {
              refreshClientFinancial();
              refreshFinancialBlocks(true);
            }}
            onInvoiceGenerated={() => {
              refreshClientFinancial();
              refreshFinancialBlocks(true);
            }}
            blockReason={selectedClientBlockInfo?.blocked ? selectedClientBlockInfo.motivo || 'Cliente com bloqueio financeiro.' : null}
          />
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Mobile Tabs (< md) */}
            <div className="md:hidden grid grid-cols-2 border-b border-border bg-muted/30 shrink-0">
              <button
                type="button"
                onClick={() => setMobileTab('booking')}
                className={cn(
                  'min-h-[48px] px-3 text-xs font-bold border-b-2 transition-colors touch-manipulation cursor-pointer flex items-center justify-center gap-1.5',
                  mobileTab === 'booking'
                    ? 'border-primary text-primary bg-card'
                    : 'border-transparent text-muted-foreground'
                )}
              >
                <span>Dados da Reserva</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('client')}
                className={cn(
                  'min-h-[48px] px-3 text-xs font-bold border-b-2 transition-colors touch-manipulation cursor-pointer flex items-center justify-center gap-1.5',
                  mobileTab === 'client'
                    ? 'border-primary text-primary bg-card'
                    : 'border-transparent text-muted-foreground'
                )}
              >
                <span>Cliente & Finan.</span>
                {selectedClientId && (
                  <Badge
                    variant={
                      !isSelectedCommercial &&
                      (financialSummary.overdueReceivables.length > 0 || selectedClientBlockInfo?.blocked)
                        ? 'destructive'
                        : 'secondary'
                    }
                    className="text-[10px] py-0 px-1.5 tabular-nums"
                  >
                    {selectedClientActiveCount}
                  </Badge>
                )}
              </button>
            </div>

            {/* 2-Column Tablet/Desktop Body */}
            <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden">
              {/* Left Column */}
              <div
                className={cn(
                  'md:col-span-7 overflow-y-auto p-4 sm:p-6 space-y-5 subtle-scrollbar',
                  mobileTab !== 'booking' && 'hidden md:block'
                )}
              >
                {errorMsg && (
                  <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* 1. Embarcação */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      1. Embarcação *
                    </Label>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'all', label: 'Todas' },
                          { id: 'lancha', label: 'Lanchas' },
                          { id: 'jet', label: 'Jet Skis' },
                        ] as const
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBoatTypeFilter(opt.id)}
                          className={cn(
                            'min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors touch-manipulation cursor-pointer',
                            boatTypeFilter === opt.id
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card text-muted-foreground border-border hover:bg-muted'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Combobox
                    options={boatComboboxOptions}
                    value={selectedBoatId}
                    onValueChange={(val) => {
                      setSelectedBoatId(val);
                      setSelectedClientId('');
                    }}
                    placeholder="Selecione uma embarcação..."
                    searchPlaceholder="Pesquisar por nome, código ou tipo..."
                    emptyText="Nenhuma embarcação correspondente"
                    clearable
                    className="h-12 text-sm rounded-xl touch-manipulation"
                    contentClassName="z-[60]"
                  />

                  {selectedBoatObj && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <Badge variant={boatRuleBadges.isCustom ? 'warning' : 'secondary'} className="text-[10px]">
                        {boatRuleBadges.activeLimitLabel}
                      </Badge>
                      <Badge variant={boatRuleBadges.isCustom ? 'warning' : 'secondary'} className="text-[10px]">
                        {boatRuleBadges.weekendRuleLabel}
                      </Badge>
                    </div>
                  )}

                  {selectedBoatObj?.emManutencao && (
                    <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 p-3 rounded-xl text-amber-800 dark:text-amber-300 text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold uppercase tracking-wider block text-[10px]">Aviso de Manutenção</span>
                        <span className="leading-tight">A embarcação selecionada encontra-se marcada em manutenção.</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Cotista / Coproprietário */}
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    2. Cotista / Coproprietário *
                  </Label>
                  <ReservationOwnerSelector
                    boatSelected={Boolean(selectedBoatId)}
                    owners={availableOwners}
                    selectedClientId={selectedClientId}
                    onSelectClient={(val) => setSelectedClientId(val)}
                    activeCountsByClientId={activeCountsByClientId}
                    maxActiveBookings={boatRules.maxReservasAtivas}
                    blockedByClientId={blockedByClientId}
                    commercialStockCount={boatStockResumo?.cotasDisponiveis || 1}
                  />

                  {selectedClientObj?.status === 'inativo' && (
                    <div className="flex items-start gap-2 bg-muted border border-border p-3 rounded-xl text-foreground text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground" />
                      <div>
                        <span className="font-bold uppercase tracking-wider block text-[10px]">Cadastro Inativo</span>
                        <span className="leading-tight text-muted-foreground">
                          Este cliente está com o cadastro inativo. Reative-o na tela de Clientes antes de prosseguir.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* PAINEL DE DIREITO DE USO COMERCIAL */}
                  {isSelectedCommercial && (
                    <div className="mt-2 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                      <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-xs">
                        <Anchor className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                        <span>Direito de Uso Comercial — Agendamento de Fração em Estoque</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Como a <strong>El Mexicano</strong> detém a titularidade das cotas não vendidas, este agendamento reserva uma fração do estoque para demonstrações, respeitando a agenda dos cotistas reais e manutenções.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                            Finalidade do Uso *
                          </Label>
                          <Select value={finalidadeComercial} onValueChange={(v) => setFinalidadeComercial(v as any)}>
                            <SelectTrigger className="h-10 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="sea_trial">Test Drive de Venda</SelectItem>
                              <SelectItem value="evento">Evento Comercial / Demonstração</SelectItem>
                              <SelectItem value="midia">Captação de Mídia / Marketing</SelectItem>
                              <SelectItem value="institucional">Uso Institucional Mexicano</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                            Cota de Estoque Utilizada
                          </Label>
                          <Select
                            value={cotaUtilizada || (boatStockResumo?.listaDisponiveis?.[0] ?? 'C1')}
                            onValueChange={setCotaUtilizada}
                          >
                            <SelectTrigger className="h-10 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {boatStockResumo?.listaDisponiveis && boatStockResumo.listaDisponiveis.length > 0 ? (
                                boatStockResumo.listaDisponiveis.map(cCode => (
                                  <SelectItem key={cCode} value={cCode}>
                                    {cCode} (Estoque El Mexicano)
                                  </SelectItem>
                                ))
                              ) : (
                                <SelectItem value="C1">C1 (Estoque El Mexicano)</SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Modo de Agendamento + Touch Calendar */}
                <div className="space-y-2.5">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    3. Data(s) da Saída *
                  </Label>
                  <div className="grid grid-cols-3 gap-2">
                    <Button
                      type="button"
                      variant={bookingMode === 'single' ? 'default' : 'outline'}
                      onClick={() => setBookingMode('single')}
                      className="h-11 rounded-xl text-xs font-bold touch-manipulation"
                    >
                      Dia Único
                    </Button>
                    <Button
                      type="button"
                      variant={bookingMode === 'range' ? 'default' : 'outline'}
                      onClick={() => setBookingMode('range')}
                      className="h-11 rounded-xl text-xs font-bold touch-manipulation"
                    >
                      Período
                    </Button>
                    <Button
                      type="button"
                      variant={bookingMode === 'distinct' ? 'default' : 'outline'}
                      onClick={() => setBookingMode('distinct')}
                      className="h-11 rounded-xl text-xs font-bold touch-manipulation"
                    >
                      Dias Distintos
                    </Button>
                  </div>

                  <ReservationDatePicker
                    mode={bookingMode}
                    singleDate={date}
                    onSingleDateChange={(ymd) => {
                      setDate(ymd);
                      if (bookingMode === 'single') {
                        setRangeStart(ymd);
                        setRangeEnd(ymd);
                      }
                    }}
                    rangeStart={rangeStart}
                    rangeEnd={rangeEnd}
                    onRangeChange={(s, e) => {
                      setRangeStart(s);
                      setRangeEnd(e);
                    }}
                    distinctDates={distinctDates}
                    onDistinctDatesChange={setDistinctDates}
                    occupiedDatesMap={occupiedDatesMap}
                    closedDatesMap={closedDatesMap}
                    todayStr={todayStrBrasilia}
                  />
                </div>

                {/* Marina Closed Dates Alert */}
                {(() => {
                  const matchedClosed = targetDatesList
                    .map(d => marinaDatasFechadas.find(cd => cd.data === d))
                    .filter((x): x is MarinaClosedDate => Boolean(x));
                  if (matchedClosed.length === 0) return null;
                  return (
                    <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3.5 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2.5">
                      <CalendarOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <span className="font-bold uppercase tracking-wider block text-[10px]">
                          Atenção: Marina Fechada na(s) data(s) selecionada(s)
                        </span>
                        <ul className="space-y-0.5 text-[11px]">
                          {matchedClosed.map(item => (
                            <li key={item.data}>
                              <strong>{formatClosedDateBR(item.data)}</strong>
                              {item.motivo ? ` — ${item.motivo}` : ' — Fechamento programado'}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Observações */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    4. Observações (Opcional)
                  </Label>
                  <Textarea
                    value={observacoes}
                    onChange={(e) => setObservacoes(e.target.value)}
                    placeholder="Ex: Saída com marinheiro, solicitação de gelo, etc..."
                    rows={3}
                    className="resize-none rounded-xl text-sm"
                  />
                </div>
              </div>

              {/* Right Column: Client Context Panel */}
              <div
                className={cn(
                  'md:col-span-5 md:border-l border-border bg-muted/20 overflow-y-auto p-4 sm:p-5 subtle-scrollbar',
                  mobileTab !== 'client' && 'hidden md:block'
                )}
              >
                <ReservationClientContextPanel
                  client={selectedClientObj}
                  selectedBoat={selectedBoatObj}
                  allBoats={boats}
                  allReservations={allReservations}
                  targetDateForMonth={date || rangeStart}
                  todayStr={todayStrBrasilia}
                  boatRules={boatRules}
                  boatBlockInfo={selectedClientBlockInfo}
                  financialSummary={financialSummary}
                  financialLoading={financialLoading}
                  financialError={financialError}
                  onRefreshFinancial={() => {
                    refreshClientFinancial();
                    refreshFinancialBlocks(true);
                  }}
                  onExpandFinancialReport={() => setModalView('financial_report')}
                  onOpenInvoiceGenerator={() => setModalView('generate_invoice')}
                  isCommercialInternal={isSelectedCommercial}
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2.5 p-4 sm:px-6 border-t border-border bg-muted/40 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSubmitting}
                className="flex-1 h-12 rounded-xl font-semibold touch-manipulation"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 h-12 rounded-xl font-bold touch-manipulation"
              >
                {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{isSubmitting ? 'Salvando...' : 'Confirmar Reserva'}</span>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ========================================================================= */
/* EDIT STATUS MODAL                                                         */
/* ========================================================================= */
interface EditStatusModalProps {
  reserva: Reserva;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

function EditStatusModal({ reserva, onClose, onSuccess, onError }: EditStatusModalProps) {
  const [statusVal, setStatusVal] = useState<'agendado' | 'confirmado' | 'cancelado'>((reserva.status as any) || 'agendado');
  const [destino, setDestino] = useState(reserva.destino || 'Iate Club - Rodeadouro');
  const [horaSaida, setHoraSaida] = useState(reserva.previsaoSaida || '11:30');
  const [horaChegada, setHoraChegada] = useState(reserva.previsaoChegada || '17:28');
  const [pessoasABordo, setPessoasABordo] = useState(String(reserva.pessoasABordo || '02'));
  const [observacoes, setObservacoes] = useState(reserva.observações || '');
  const [isUpdating, setIsUpdating] = useState(false);
  const [copiedManual, setCopiedManual] = useState(false);

  const boat = boatDB.getById(reserva.embarcacaoId);
  const client = clientDB.getById(reserva.clienteId);

  const getConfirmationFormattedText = () => {
    const boatCode = boat ? getBoatCode(boat) : (reserva.embarcacaoId ? `M${reserva.embarcacaoId}` : 'M00');
    const clientName = (client?.nome || 'CLIENTE').trim().toUpperCase();
    const saidaTime = (horaSaida || reserva.previsaoSaida || '13:30').trim();
    return `CONFIRMADO - ${boatCode} - ${clientName}    |  Saída: ${saidaTime}`;
  };

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      throw new Error('Clipboard API not available');
    } catch {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        return successful;
      } catch {
        return false;
      }
    }
  };

  const handleManualCopy = async () => {
    const text = getConfirmationFormattedText();
    const success = await copyToClipboard(text);
    if (success) {
      setCopiedManual(true);
      setTimeout(() => setCopiedManual(false), 2000);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    try {
      await persistReservationUpdate(reserva.id, {
        status: statusVal,
        statusMarina: reserva.statusMarina || 'agendado',
        posicaoFila: reserva.posicaoFila,
        destino,
        previsaoSaida: horaSaida,
        previsaoChegada: horaChegada,
        pessoasABordo: parseInt(pessoasABordo) || 2,
        observações: observacoes
      });

      if (reserva.googleEventId && isCalendarConnected() && boat && client) {
        try {
          const boatCode = getBoatCode(boat);
          const ownerName = client.nome || 'Desconhecido';
          const statusTitle = statusVal === 'confirmado' ? 'Confirmado' : statusVal === 'cancelado' ? 'Cancelado' : 'Agendado';
          const finalTitle = statusVal === 'cancelado' ? `${boatCode} - ${ownerName} (CANCELADO)` : `${boatCode} - ${ownerName}`;
          const lines = [
            'Reservado via Reservas Náuticas',
            `Status: ${statusTitle}`,
            ...(statusVal === 'confirmado' ? [
              `Destino: ${destino}`,
              `Previsão de Saída: ${horaSaida}`,
              `Previsão de Chegada: ${horaChegada}`,
              `Pessoas a bordo: ${pessoasABordo}`
            ] : []),
            `Embarcação: ${boatCode}`,
            `Proprietário: ${ownerName}`,
            `Obs: ${observacoes || 'Nenhuma'}`
          ];
          await updateGoogleCalendarEvent(reserva.googleEventId, boatCode, {
            summary: finalTitle,
            description: lines.join('\n')
          });
        } catch (gErr) {
          console.warn('Google Calendar update warning:', gErr);
        }
      }

      if (statusVal === 'confirmado') {
        const textToCopy = getConfirmationFormattedText();
        await copyToClipboard(textToCopy);
        onSuccess(`Status confirmado! Texto copiado para a área de transferência: "${textToCopy}"`);
      } else {
        onSuccess('Status do agendamento atualizado com sucesso!');
      }
    } catch (err: any) {
      console.error(err);
      onError(err.message || 'Erro ao atualizar agendamento.');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
          <DialogTitle className="text-base">Atualizar Status da Reserva</DialogTitle>
          <DialogDescription className="text-xs truncate">
            {boat ? getBoatCode(boat) : 'Barco'} • {client ? client.nome : 'Cliente'} ({reserva.data})
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto subtle-scrollbar">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase">Status da Reserva</Label>
              <Select value={statusVal} onValueChange={(v) => setStatusVal(v as any)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="agendado">Agendado (Pendente)</SelectItem>
                  <SelectItem value="confirmado">Confirmado (Liberado para Saída)</SelectItem>
                  <SelectItem value="cancelado">Cancelado</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {statusVal === 'confirmado' && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Texto formatado para cópia:
                  </span>
                  <Button type="button" variant="outline" size="xs" onClick={handleManualCopy}>
                    {copiedManual ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copiar</span>
                      </>
                    )}
                  </Button>
                </div>
                <p className="font-mono text-[11px] bg-card p-2 rounded border border-emerald-500/25 text-foreground break-all select-all">
                  {getConfirmationFormattedText()}
                </p>
                <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                  Ao salvar, este texto será copiado automaticamente para sua área de transferência.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase">Previsão Saída</Label>
                <Input
                  type="time"
                  value={horaSaida}
                  onChange={(e) => setHoraSaida(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase">Previsão Retorno</Label>
                <Input
                  type="time"
                  value={horaChegada}
                  onChange={(e) => setHoraChegada(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase">Pessoas a Bordo</Label>
                <Input
                  type="number"
                  min="1"
                  value={pessoasABordo}
                  onChange={(e) => setPessoasABordo(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase">Destino</Label>
                <Input
                  type="text"
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase">Observações</Label>
              <Textarea
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                rows={2}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="p-4 sm:px-6 border-t border-border bg-muted/40 flex flex-row justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={isUpdating}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isUpdating}>
              {isUpdating ? 'Salvando...' : 'Salvar Alterações'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
