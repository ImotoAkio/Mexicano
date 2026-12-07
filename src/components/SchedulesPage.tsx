import React, { useState, useEffect, useMemo, useRef } from 'react';
import { reservationDB, boatDB, clientDB, syncWithRemote } from '../db';
import { io } from 'socket.io-client';
import { Reserva, Embarcacao, Cliente } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano, MEXICANO_INTERNAL_CLIENT_ID, MEXICANO_INTERNAL_DISPLAY_NAME } from '../utils/constants';
import { getBoatEstoqueResumo } from '../utils/cotaUtils';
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
  Sparkles,
  CheckCircle,
  XCircle,
  FileDown,
  ShieldAlert,
  Wrench,
  AlertTriangle,
  LayoutGrid,
  List,
  Phone,
  Navigation,
  Tent,
  Flame,
  Armchair,
  Table2,
  Sun,
  Sunset,
  Sunrise,
  User,
  X,
  Filter,
  Check,
  Send,
  MessageCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquare,
  CalendarOff
} from 'lucide-react';
import MonthlyCalendarGenerator from './MonthlyCalendarGenerator';
import SearchableSelect, { SelectOption } from './shared/SearchableSelect';
import {
  useMarinaClosedDates,
  setCachedMarinaClosedDates,
  MarinaClosedDate,
  formatClosedDateBR,
} from '../hooks/useMarinaClosedDates';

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
    return { id: 'cancelado', label: 'Cancelado', bg: 'bg-[#FEF2F2]', text: 'text-[#DC2626]', dot: 'bg-[#EF4444]' };
  }
  if (isGuardado) {
    return {
      id: 'guardada',
      label: 'Guardada (Hangar)',
      bg: 'bg-[#F3F4F6]',
      text: 'text-[#374151]',
      dot: 'bg-[#6B7280]',
      timeLabel: res.horaSubida ? `Subida: ${res.horaSubida}` : undefined
    };
  }
  if (isChegada) {
    return {
      id: 'retornou',
      label: 'No Píer (Retorno)',
      bg: 'bg-[#FFFBEB]',
      text: 'text-[#D97706]',
      dot: 'bg-[#F59E0B]',
      timeLabel: res.horaChegada ? `Chegada: ${res.horaChegada}` : undefined
    };
  }
  if (isNavegando) {
    return {
      id: 'navegando',
      label: 'Em Navegação',
      bg: 'bg-[#F0F9FF]',
      text: 'text-[#0284C7]',
      dot: 'bg-[#0EA5E9] animate-pulse',
      timeLabel: res.horaSaida ? `Saída: ${res.horaSaida}` : undefined
    };
  }
  if (isNoPier) {
    return {
      id: 'no_pier',
      label: 'Pronto no Píer',
      bg: 'bg-[#F0FDF4]',
      text: 'text-[#16A34A]',
      dot: 'bg-[#22C55E]',
      timeLabel: res.horaDescida ? `Descida: ${res.horaDescida}` : undefined
    };
  }
  if (res.status === 'confirmado' || (res.statusMarina as string) === 'confirmada' || (res.statusMarina as string) === 'confirmado') {
    return {
      id: 'confirmado',
      label: 'Confirmado',
      bg: 'bg-[#EEF2FF]',
      text: 'text-[#3758F9]',
      dot: 'bg-[#3758F9]'
    };
  }
  return {
    id: 'agendado',
    label: 'Agendado',
    bg: 'bg-[#F9FAFB]',
    text: 'text-[#6B7280]',
    dot: 'bg-[#9CA3AF]'
  };
}

export default function SchedulesPage() {
  // Helper for local YYYY-MM-DD string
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

  // Stepper functions for days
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

  // Search & Filters (including Pier and Overdue)
  const [searchQuery, setSearchQuery] = useState('');
  const [pierStatusFilter, setPierStatusFilter] = useState<PierStatusKey>('todos');
  const [typeFilter, setTypeFilter] = useState<'Todos' | 'Lancha' | 'Jetski'>('Todos');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  // Modals
  const [isNewBookingModalOpen, setIsNewBookingModalOpen] = useState(false);
  const [statusModalEvent, setStatusModalEvent] = useState<Reserva | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  };

  // Load Data
  const loadData = async (isInitial = false, forceRefresh = false) => {
    // 1. Instant display from in-memory cache if available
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
      // 2. Fetch full remote database from server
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

  // Filtered reservations for selected day
  const dailyReservations = useMemo(() => {
    return reservations.filter(r => r.data === selectedDate && r.origem !== 'passeios_vale');
  }, [reservations, selectedDate]);

  const filteredDailyReservations = useMemo(() => {
    return dailyReservations.filter((res) => {
      // 1. Pier Status Filter
      if (pierStatusFilter !== 'todos') {
        const pStatus = getPierStatus(res);
        if (pStatus.id !== pierStatusFilter) return false;
      }

      // 2. Type Filter
      const boat = boatDB.getById(res.embarcacaoId);
      const boatType = boat?.tipo === 'jet' ? 'Jetski' : 'Lancha';
      if (typeFilter !== 'Todos' && boatType !== typeFilter) return false;

      // 3. Overdue / Financial Filter
      if (onlyOverdue) {
        const client = clientDB.getById(res.clienteId);
        if (client?.statusFinanceiro !== 'inadimplente') return false;
      }

      // 4. Search query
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
    if (!window.confirm(confirmText)) return;

    // Atualização otimista imediata na UI
    setReservations(prev => prev.filter(r => r.id !== res.id));

    try {
      const deletedOk = await reservationDB.delete(res.id);
      if (!deletedOk) {
        await loadData(false, true);
        showToast('Erro ao excluir agendamento no servidor.', 'error');
        return;
      }

      // Remoção do Google Calendar em background (erros 404/410 não bloqueiam o sistema)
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

  // Metrics for Top Bento Cards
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
      {/* Toast Feedback */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[999] px-4 py-3 rounded-lg shadow-lg flex items-center space-x-2 border animate-in fade-in slide-in-from-bottom-2 ${
          toast.type === 'success' ? 'bg-[#F0FDF4] text-[#16A34A] border-[#22C55E]/30' : 'bg-[#FEF2F2] text-[#DC2626] border-[#EF4444]/30'
        }`}>
          {toast.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* 1. TailGrids Application Header */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs font-medium text-[#6B7280]">
            <span className="px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#3758F9] font-medium text-xs">
              Módulo Náutico
            </span>
            <span className="hidden sm:inline">/</span>
            <span className="hidden sm:inline">Administração</span>
            <span>/</span>
            <span className="text-[#111827] font-semibold">Agendamentos de Cotas</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
            Calendário e Agendamentos de Cotas
          </h1>
          <p className="text-xs sm:text-sm text-[#6B7280]">
            Controle de reservas em tempo real, visualização mensal da grade de embarcações e emissão de saídas.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3 w-full lg:w-auto">
          <button
            onClick={() => loadData(false, true)}
            disabled={isLoading}
            className="inline-flex items-center justify-center px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-medium rounded-lg text-[#374151] bg-white hover:bg-[#F3F4F6] border border-[#E5E7EB] transition-colors cursor-pointer disabled:opacity-40"
            title="Recarregar dados"
          >
            <RefreshCw className={`w-4 h-4 mr-1.5 sm:mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>

          <button
            onClick={jumpToToday}
            className="inline-flex items-center justify-center px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-medium rounded-lg text-[#3758F9] hover:bg-[#EEF2FF] border border-[#3758F9] bg-transparent transition-colors cursor-pointer"
          >
            Ir para Hoje
          </button>

          <button
            onClick={() => setIsNewBookingModalOpen(true)}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center px-4 sm:px-6 py-2.5 text-sm font-medium rounded-lg bg-[#3758F9] hover:bg-[#1B44C8] text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-2" />
            Nova Reserva
          </button>
        </div>
      </div>

      {/* 2. TailGrids Bento Metric Widgets (4 Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Card 1: Reservas no Mês */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-6 shadow-sm flex items-center justify-between gap-2">
          <div className="space-y-0.5 sm:space-y-1 min-w-0">
            <span className="text-[10px] sm:text-xs font-semibold text-[#6B7280] uppercase tracking-wider block truncate">
              Reservas no Mês
            </span>
            <h3 className="text-lg sm:text-2xl font-bold text-[#111827]">
              {metrics.monthTotal}
            </h3>
            <p className="text-[11px] sm:text-xs text-[#6B7280] capitalize truncate">
              {calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
            </p>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-lg bg-[#EEF2FF] flex items-center justify-center text-[#3758F9] shrink-0">
            <CalendarIcon className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
        </div>

        {/* Card 2: Saídas da Data Selecionada */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-6 shadow-sm flex items-center justify-between gap-2">
          <div className="space-y-0.5 sm:space-y-1 min-w-0">
            <span className="text-[10px] sm:text-xs font-semibold text-[#6B7280] uppercase tracking-wider block truncate">
              Saídas em {parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
            </span>
            <h3 className="text-lg sm:text-2xl font-bold text-[#111827] truncate">
              {metrics.dayTotal} <span className="text-xs sm:text-base font-semibold text-[#6B7280]">agend.</span>
            </h3>
            <p className="text-[11px] sm:text-xs text-[#6B7280] truncate">
              {metrics.dayLanchas} lancha • {metrics.dayJets} jet
            </p>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-lg bg-[#F0F9FF] flex items-center justify-center text-[#0EA5E9] shrink-0">
            <Anchor className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
        </div>

        {/* Card 3: Confirmadas / Na Água */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-6 shadow-sm flex items-center justify-between gap-2">
          <div className="space-y-0.5 sm:space-y-1 min-w-0">
            <span className="text-[10px] sm:text-xs font-semibold text-[#6B7280] uppercase tracking-wider block truncate">
              Confirmadas
            </span>
            <h3 className="text-lg sm:text-2xl font-bold text-[#16A34A]">
              {metrics.dayConfirmed}
            </h3>
            <p className="text-[11px] sm:text-xs text-[#6B7280] truncate">
              {metrics.dayTotal - metrics.dayConfirmed} pendente(s)
            </p>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-lg bg-[#F0FDF4] flex items-center justify-center text-[#22C55E] shrink-0">
            <CheckCircle className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
        </div>

        {/* Card 4: Alertas Financeiros */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-6 shadow-sm flex items-center justify-between gap-2">
          <div className="space-y-0.5 sm:space-y-1 min-w-0">
            <span className="text-[10px] sm:text-xs font-semibold text-[#6B7280] uppercase tracking-wider block truncate">
              Inadimplência
            </span>
            <h3 className={`text-base sm:text-2xl font-bold truncate ${metrics.overdueCount > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
              {metrics.overdueCount > 0 ? `${metrics.overdueCount} cotista(s)` : 'Em dia'}
            </h3>
            <p className="text-[11px] sm:text-xs text-[#6B7280] truncate">
              {metrics.overdueCount > 0 ? 'Valores em atraso' : 'Sem débitos na data'}
            </p>
          </div>
          <div className={`w-9 h-9 sm:w-12 sm:h-12 rounded-lg flex items-center justify-center shrink-0 ${
            metrics.overdueCount > 0 ? 'bg-[#FEF2F2] text-[#EF4444]' : 'bg-[#F0FDF4] text-[#22C55E]'
          }`}>
            {metrics.overdueCount > 0 ? <AlertTriangle className="w-4 h-4 sm:w-6 sm:h-6 animate-pulse" /> : <ShieldAlert className="w-4 h-4 sm:w-6 sm:h-6" />}
          </div>
        </div>
      </div>

      {/* 3. Navigation Tabs: Tabela do Dia vs Calendário Mensal vs Escala WhatsApp vs Cards */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-3 sm:p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        {/* Main View Tabs */}
        <div className="flex w-full md:w-auto overflow-x-auto hide-scrollbar bg-[#F3F4F6] p-1 rounded-lg border border-[#E5E7EB] gap-1">
          <button
            onClick={() => setActiveTab('month')}
            className={`px-3 sm:px-4 py-2 text-xs font-medium rounded-md transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'month'
                ? 'bg-[#3758F9] text-white shadow-xs font-semibold'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Calendário</span>
            <span className="hidden sm:inline">Calendário Mensal</span>
          </button>

          <button
            onClick={() => setActiveTab('table')}
            className={`px-3 sm:px-4 py-2 text-xs font-medium rounded-md transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'table'
                ? 'bg-[#3758F9] text-white shadow-xs font-semibold'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <List className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Agenda ({dailyReservations.length})</span>
            <span className="hidden sm:inline">Tabela do Dia ({dailyReservations.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('calendar')}
            className={`px-3 sm:px-4 py-2 text-xs font-medium rounded-md transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'calendar'
                ? 'bg-[#3758F9] text-white shadow-xs font-semibold'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <CalendarIcon className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Escala</span>
            <span className="hidden sm:inline">Calendário & WhatsApp</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
              activeTab === 'calendar' ? 'bg-white/20 text-white' : 'bg-[#25D366] text-white'
            }`}>
              WhatsApp
            </span>
          </button>

          <button
            onClick={() => setActiveTab('cards')}
            className={`px-3 sm:px-4 py-2 text-xs font-medium rounded-md transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'cards'
                ? 'bg-[#3758F9] text-white shadow-xs font-semibold'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Cards</span>
            <span className="hidden sm:inline">Cards do Dia</span>
          </button>
        </div>

        {/* Selected Date Indicator */}
        <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 text-sm text-[#374151]">
          <span className="text-xs text-[#6B7280] uppercase font-bold">Data Ativa:</span>
          <span className="px-3 py-1 bg-[#EEF2FF] text-[#3758F9] font-semibold rounded-md border border-[#3758F9]/20 text-xs sm:text-sm">
            {parsedSelectedDate.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}
          </span>
        </div>
      </div>

      {/* 4. MAIN CONTENT AREA */}
      {activeTab === 'month' ? (
        /* ========================================================================= */
        /* INTERACTIVE MONTHLY CALENDAR + SYNCHRONIZED DAY AGENDA                    */
        /* ========================================================================= */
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
        /* ========================================================================= */
        /* GERADOR DE CALENDÁRIO MENSAL & DISPARO PARA O WHATSAPP                    */
        /* ========================================================================= */
        <div className="space-y-6">
          {/* TailGrids Explanatory Banner for WhatsApp Dispatch */}
          <div className="bg-[#F0FDF4] border border-[#22C55E]/30 rounded-lg p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-[#DCFCE7] border border-[#22C55E]/40 flex items-center justify-center text-[#16A34A] shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#15803D] flex flex-wrap items-center gap-2">
                  <span>Escala Mensal e Envio para Grupos de WhatsApp</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#25D366] text-white uppercase">
                    Disparo Direto
                  </span>
                </h3>
                <p className="text-xs text-[#166534] mt-0.5 leading-relaxed">
                  Selecione a embarcação desejada para gerar a tabela gráfica oficial com o logo da marina e envie automaticamente para o grupo de WhatsApp da embarcação, ou copie a imagem renderizada para a área de transferência.
                </p>
              </div>
            </div>

            <button
              onClick={() => setActiveTab('table')}
              className="px-4 py-2 bg-white text-[#15803D] hover:bg-[#F0FDF4] border border-[#22C55E]/30 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors"
            >
              Ver Tabela do Dia
            </button>
          </div>

          {/* Componente Oficial do Gerador de Calendário com Envio para WhatsApp */}
          <MonthlyCalendarGenerator
            initialDate={selectedDate}
            providedBoats={boats}
            providedReservations={reservations}
            providedClients={clients}
            marinaDatasFechadas={marinaDatasFechadas}
          />
        </div>
      ) : activeTab === 'table' ? (
        /* ========================================================================= */
        /* STRUCTURED TABLE VIEW (PADRÃO)                                            */
        /* ========================================================================= */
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
        /* ========================================================================= */
        /* CARDS VIEW                                                                */
        /* ========================================================================= */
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

      {/* 5. NEW RESERVATION MODAL (REALIZAR AGENDAMENTOS RESERVAS) */}
      {isNewBookingModalOpen && (
        <NewBookingModal
          defaultDate={selectedDate}
          boats={boats}
          marinaDatasFechadas={marinaDatasFechadas}
          onClose={() => setIsNewBookingModalOpen(false)}
          onSuccess={(msg) => {
            setIsNewBookingModalOpen(false);
            loadData();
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
            loadData();
            showToast(msg);
          }}
          onError={(msg) => showToast(msg, 'error')}
        />
      )}
    </div>
  );
}

/* ========================================================================= */
/* INTERACTIVE MONTH CALENDAR VIEW (MOBILE-FIRST + DESKTOP GRID)             */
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
    <div className="bg-white border border-[#E5E7EB] rounded-lg shadow-sm overflow-hidden">
      {/* Header Controls */}
      <div className="p-3.5 sm:p-4 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F9FAFB]">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <button
            type="button"
            onClick={() => onStepMonth(-1)}
            className="p-2 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-[#374151] transition-colors cursor-pointer"
            title="Mês anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h3 className="text-sm sm:text-base font-bold text-[#111827] capitalize min-w-[145px] text-center">
            {monthLabel}
          </h3>
          <button
            type="button"
            onClick={() => onStepMonth(1)}
            className="p-2 rounded-lg border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-[#374151] transition-colors cursor-pointer"
            title="Próximo mês"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={boatFilter}
            onChange={(e) => setBoatFilter(e.target.value)}
            className="w-full sm:w-64 px-3 py-2 text-xs font-medium bg-white text-[#111827] border border-[#D1D5DB] rounded-lg focus:border-[#3758F9] outline-none"
          >
            <option value="all">Todas as embarcações ({boats.length})</option>
            {boats.map(b => (
              <option key={b.id} value={b.id}>
                {getBoatCode(b)} - {b.nome}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Weekday Header */}
      <div className="grid grid-cols-7 bg-[#F3F4F6] border-b border-[#E5E7EB] text-center py-2">
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
          <span key={i} className="md:hidden text-[11px] font-bold text-[#6B7280]">{d}</span>
        ))}
        {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map((d) => (
          <span key={d} className="hidden md:inline text-xs font-bold text-[#6B7280]">{d}</span>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 divide-x divide-y divide-[#E5E7EB]">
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
              className={`min-h-[54px] md:min-h-[92px] p-1 md:p-2 flex flex-col justify-between text-left transition-all cursor-pointer relative ${
                isSelected
                  ? 'bg-[#EEF2FF] ring-2 ring-inset ring-[#3758F9] z-10'
                  : closedInfo
                    ? isCurrentMonth ? 'bg-rose-50/70 hover:bg-rose-50' : 'bg-rose-50/30 text-[#9CA3AF]'
                    : isCurrentMonth ? 'bg-white hover:bg-[#F9FAFB]' : 'bg-[#F9FAFB]/60 text-[#9CA3AF]'
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <span className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                  isToday
                    ? 'bg-[#3758F9] text-white'
                    : isSelected
                      ? 'bg-[#3758F9]/15 text-[#3758F9]'
                      : isCurrentMonth ? 'text-[#111827]' : 'text-[#9CA3AF]'
                }`}>
                  {date.getDate()}
                </span>

                {/* Desktop count badge */}
                {activeDayRes.length > 0 && (
                  <span className="hidden md:inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF2FF] text-[#3758F9]">
                    {activeDayRes.length}
                  </span>
                )}
              </div>

              {/* Mobile: compact clear indicator (dots + count) */}
              <div className="md:hidden flex items-center justify-center gap-1 mt-1 w-full">
                {closedInfo ? (
                  <span className="px-1 py-0.5 rounded text-[9px] font-extrabold bg-rose-600 text-white leading-none">
                    FECH
                  </span>
                ) : activeDayRes.length > 0 ? (
                  <div className="flex items-center gap-0.5">
                    {confirmedCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                    {pendingCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                    <span className="text-[10px] font-extrabold text-[#111827] leading-none">
                      {activeDayRes.length}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Desktop: pills */}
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
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold truncate ${
                        isConf ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {code} · {owner}
                    </span>
                  );
                })}
                {activeDayRes.length > 2 && (
                  <span className="text-[10px] font-bold text-[#3758F9] pl-1">
                    +{activeDayRes.length - 2} mais
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="px-3.5 py-2.5 bg-[#F9FAFB] border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7280]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Confirmadas / Píer</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" /> Agendadas</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-600" /> Marina Fechada</span>
        </div>
        <span className="text-[11px] text-[#3758F9] font-medium">Toque em um dia para ver a agenda abaixo</span>
      </div>
    </div>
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

  // Active dates with bookings across system for empty state suggestions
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

  // Pier Status counts for the selected day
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
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-3 sm:p-4 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-between lg:justify-start">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => onStepDate(-1)}
                className="p-2 border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] text-[#374151] transition-colors cursor-pointer"
                title="Dia Anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={onSetToday}
                className="px-3.5 py-2 border border-[#D1D5DB] hover:bg-[#F3F4F6] text-[#374151] font-medium text-xs rounded-lg transition-colors cursor-pointer uppercase"
              >
                Hoje
              </button>
              <button
                onClick={() => onStepDate(1)}
                className="p-2 border border-[#D1D5DB] rounded-lg hover:bg-[#F3F4F6] text-[#374151] transition-colors cursor-pointer"
                title="Próximo Dia"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => onSelectDate(e.target.value)}
              className="flex-1 sm:flex-none min-w-[140px] px-3 py-2 sm:py-1.5 text-xs bg-white text-[#374151] border border-[#D1D5DB] rounded-lg focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 font-medium outline-none"
            />
          </div>

          {/* Quick Days Carousel */}
          <div className="flex items-center gap-2 overflow-x-auto subtle-scrollbar w-full lg:w-auto py-1">
            {daysRibbon.map((dobj) => {
              const isSelected = selectedDate === dobj.dateStr;
              const closedInfo = closedDatesMap.get(dobj.dateStr);
              return (
                <button
                  key={dobj.dateStr}
                  onClick={() => onSelectDate(dobj.dateStr)}
                  title={closedInfo ? `Marina fechada: ${closedInfo.motivo || 'Fechamento programado'}` : undefined}
                  className={`flex-1 lg:flex-none flex flex-col items-center justify-center px-4 py-2 rounded-lg transition-all text-center cursor-pointer min-w-[66px] ${
                    isSelected
                      ? closedInfo
                        ? 'bg-rose-600 text-white font-semibold shadow-xs'
                        : 'bg-[#3758F9] text-white font-semibold shadow-xs'
                      : closedInfo
                        ? 'bg-rose-50 hover:bg-rose-100/80 text-rose-800 border border-rose-200'
                        : 'bg-[#F9FAFB] hover:bg-white text-[#4B5563] border border-[#E5E7EB]'
                  }`}
                >
                  <span className="text-[10px] uppercase font-bold tracking-wider leading-none mb-1 opacity-80">
                    {dobj.weekday}
                  </span>
                  <span className="text-xs font-mono font-bold leading-none">
                    {dobj.label}
                  </span>
                  {closedInfo && (
                    <span className={`mt-1 text-[8px] font-extrabold uppercase tracking-tight leading-none px-1 py-0.5 rounded ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-rose-200/70 text-rose-900'
                    }`}>
                      Fechado
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Marina Closed Date Alert Banner */}
      {selectedDateClosedInfo && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-3.5 shadow-2xs flex items-start sm:items-center gap-3 text-rose-900">
          <div className="w-8 h-8 rounded-lg bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
            <CalendarOff className="w-4 h-4" />
          </div>
          <div className="flex-1 text-xs">
            <span className="font-extrabold uppercase tracking-wider text-rose-800 block">
              Marina Fechada nesta data ({formatClosedDateBR(selectedDate)})
            </span>
            <p className="text-rose-700 mt-0.5">
              {selectedDateClosedInfo.motivo
                ? `Motivo: ${selectedDateClosedInfo.motivo}. `
                : 'Fechamento programado pelo administrador. '}
              Novos agendamentos pelo Portal do Cotista estão bloqueados neste dia.
            </p>
          </div>
        </div>
      )}

      {/* Header & Filter Controls Bar */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-5 shadow-sm space-y-3.5 sm:space-y-4">
        {/* Row 1: Section Title & Action Button */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h3 className="text-base font-bold text-[#111827] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>Saídas Agendadas para</span>
              <span className="text-[#3758F9]">
                {parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </span>
              <span className="text-xs font-normal text-[#6B7280] capitalize">
                ({parsedSelectedDate.toLocaleDateString('pt-BR', { weekday: 'long' })})
              </span>
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Exibindo <strong>{reservations.length}</strong> de <strong>{allReservationsCount}</strong> agendamento(s) cadastrado(s) para este dia.
            </p>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-2.5">
            {/* View switcher when embedded (desktop only) */}
            {!forceView && (
              <div className="hidden md:inline-flex bg-[#F3F4F6] p-1 rounded-lg border border-[#E5E7EB]">
                <button
                  onClick={() => setInternalView('table')}
                  className={`p-1.5 rounded-md transition-colors ${internalView === 'table' ? 'bg-white text-[#3758F9] shadow-xs' : 'text-[#6B7280]'}`}
                  title="Modo Tabela"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setInternalView('cards')}
                  className={`p-1.5 rounded-md transition-colors ${internalView === 'cards' ? 'bg-white text-[#3758F9] shadow-xs' : 'text-[#6B7280]'}`}
                  title="Modo Cards"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              onClick={onOpenNewModal}
              className="w-full md:w-auto inline-flex items-center justify-center px-4 py-2 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-xs font-medium shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Agendar Saída
            </button>
          </div>
        </div>

        <div className="h-px bg-[#E5E7EB]" />

        {/* Row 2: Search Input + Mobile Filters Toggle, Boat Type Pills & Inadimplentes Toggle */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 max-w-full md:max-w-sm">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#9CA3AF]">
                <Search className="h-4 w-4" />
              </div>
              <input
                type="text"
                placeholder="Buscar por cotista, barco (M19), telefone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="block w-full pl-9 pr-8 py-2 text-xs bg-white text-[#374151] border border-[#D1D5DB] rounded-lg placeholder-[#9CA3AF] focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 outline-none transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-[#9CA3AF] hover:text-[#374151]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowMobileFilters(prev => !prev)}
              className={`md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                showMobileFilters || hasActiveFilters
                  ? 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9]/30'
                  : 'bg-white text-[#374151] border-[#D1D5DB]'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filtros</span>
              {hasActiveFilters && <span className="w-1.5 h-1.5 rounded-full bg-[#3758F9]" />}
            </button>
          </div>

          <div className={`${showMobileFilters ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2.5`}>
            {/* Type Pills */}
            <div className="inline-flex bg-[#F3F4F6] p-0.5 rounded-lg border border-[#E5E7EB]">
              {(['Todos', 'Lancha', 'Jetski'] as const).map(tp => (
                <button
                  key={tp}
                  onClick={() => setTypeFilter(tp)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    typeFilter === tp ? 'bg-white text-[#111827] shadow-xs font-semibold' : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>

            {/* Inadimplentes Toggle Button */}
            <button
              onClick={() => setOnlyOverdue(!onlyOverdue)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                onlyOverdue
                  ? 'bg-[#FEF2F2] text-[#DC2626] border-[#EF4444]/40 font-semibold shadow-2xs'
                  : 'bg-white text-[#6B7280] border-[#E5E7EB] hover:text-[#111827]'
              }`}
              title="Filtrar apenas cotistas com pendências financeiras em aberto"
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${onlyOverdue ? 'text-[#DC2626]' : 'text-[#9CA3AF]'}`} />
              <span>Inadimplentes</span>
            </button>
          </div>
        </div>

        {/* Row 3: FILTRO DE STATUS OPERACIONAL DO PÍER (MARINA) */}
        <div className={`${showMobileFilters ? 'block' : 'hidden md:block'} pt-2 border-t border-[#F3F4F6]`}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider flex items-center gap-1.5">
              <Anchor className="w-3.5 h-3.5 text-[#3758F9]" />
              <span>Status Operacional do Píer:</span>
            </span>

            {hasActiveFilters && (
              <button
                onClick={() => {
                  setPierStatusFilter('todos');
                  setTypeFilter('Todos');
                  setOnlyOverdue(false);
                  setSearchQuery('');
                }}
                className="text-[11px] font-semibold text-[#3758F9] hover:underline cursor-pointer"
              >
                Limpar todos os filtros
              </button>
            )}
          </div>

          <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto hide-scrollbar pb-1">
            {[
              { id: 'todos', label: 'Todos', count: pierStatusCounts.todos, dot: 'bg-[#111827]' },
              { id: 'agendado', label: 'Agendado', count: pierStatusCounts.agendado, dot: 'bg-[#9CA3AF]' },
              { id: 'confirmado', label: 'Confirmado', count: pierStatusCounts.confirmado, dot: 'bg-[#3758F9]' },
              { id: 'no_pier', label: 'Pronto no Píer', count: pierStatusCounts.no_pier, dot: 'bg-[#22C55E]' },
              { id: 'navegando', label: 'Em Navegação', count: pierStatusCounts.navegando, dot: 'bg-[#0EA5E9]' },
              { id: 'retornou', label: 'No Píer (Retorno)', count: pierStatusCounts.retornou, dot: 'bg-[#F59E0B]' },
              { id: 'guardada', label: 'Guardada (Hangar)', count: pierStatusCounts.guardada, dot: 'bg-[#6B7280]' },
              { id: 'cancelado', label: 'Cancelado', count: pierStatusCounts.cancelado, dot: 'bg-[#EF4444]' }
            ].map((btn) => {
              const isSelected = pierStatusFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  onClick={() => setPierStatusFilter(btn.id as PierStatusKey)}
                  className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-2 cursor-pointer border ${
                    isSelected
                      ? 'bg-[#111827] text-white border-[#111827] shadow-xs font-semibold'
                      : 'bg-white text-[#4B5563] border-[#E5E7EB] hover:bg-[#F9FAFB] hover:text-[#111827]'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white' : btn.dot}`} />
                  <span>{btn.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : btn.count > 0
                        ? 'bg-[#EEF2FF] text-[#3758F9]'
                        : 'bg-[#F3F4F6] text-[#9CA3AF]'
                    }`}
                  >
                    {btn.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Content Rendering: Table (Desktop) + Operational Cards (Mobile & Cards Mode) */}
      {isLoading && allReservationsCount === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-12 sm:p-16 text-center text-[#6B7280] space-y-3 shadow-sm">
          <RefreshCw className="w-8 h-8 text-[#3758F9] animate-spin mx-auto" />
          <h4 className="text-base font-semibold text-[#111827]">Sincronizando agendamentos...</h4>
          <p className="text-xs text-[#6B7280]">Carregando as reservas e embarcações do servidor.</p>
        </div>
      ) : allReservationsCount === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-8 sm:p-12 text-center text-[#6B7280] space-y-4 shadow-sm">
          <CalendarIcon className="w-10 h-10 text-[#9CA3AF] mx-auto" />
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-[#111827]">Nenhum agendamento para esta data</h4>
            <p className="text-xs text-[#6B7280] max-w-sm mx-auto">
              Não há saídas marcadas para {parsedSelectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}.
            </p>
          </div>

          {/* Quick jump to dates with active bookings */}
          {activeBookingDates.length > 0 && onSelectDate && (
            <div className="pt-3 border-t border-[#E5E7EB] max-w-lg mx-auto">
              <span className="text-xs font-semibold text-[#374151] block mb-2">
                📅 Datas com agendamentos cadastrados no sistema:
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {activeBookingDates.map(([dStr, count]) => {
                  const parts = dStr.split('-');
                  const formatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
                  return (
                    <button
                      key={dStr}
                      onClick={() => onSelectDate(dStr)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#EEF2FF] text-[#3758F9] hover:bg-[#E0E7FF] border border-[#3758F9]/20 cursor-pointer transition-colors inline-flex items-center gap-1.5"
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>{formatted} ({count} {count === 1 ? 'saída' : 'saídas'})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <button
              onClick={onOpenNewModal}
              className="inline-flex items-center px-5 py-2.5 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-xs font-medium shadow-xs transition-colors cursor-pointer mt-1"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Nova Reserva
            </button>
          </div>
        </div>
      ) : reservations.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-8 sm:p-12 text-center text-[#6B7280] space-y-3 shadow-sm">
          <Search className="w-10 h-10 text-[#9CA3AF] mx-auto" />
          <h4 className="text-sm font-semibold text-[#111827]">Nenhum agendamento para os filtros selecionados</h4>
          <p className="text-xs text-[#6B7280]">
            Não foram encontradas saídas correspondentes aos filtros de status do píer ou busca ativa.
          </p>
          <button
            onClick={() => {
              setPierStatusFilter('todos');
              setTypeFilter('Todos');
              setOnlyOverdue(false);
              setSearchQuery('');
            }}
            className="inline-flex items-center px-4 py-2 border border-[#D1D5DB] bg-white hover:bg-[#F3F4F6] text-[#374151] rounded-lg text-xs font-medium transition-colors cursor-pointer mt-2"
          >
            Redefinir Filtros
          </button>
        </div>
      ) : (
        <>
          {/* DESKTOP TABLE VIEW */}
          {viewMode === 'table' && (
            <div className="hidden md:block bg-white border border-[#E5E7EB] rounded-lg shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] text-xs font-semibold uppercase tracking-wider">
                      <th className="px-6 py-4">Embarcação</th>
                      <th className="px-6 py-4">Cotista / Sócio</th>
                      <th className="px-6 py-4">Status Píer / Marina</th>
                      <th className="px-6 py-4">Observações</th>
                      <th className="px-6 py-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-sm text-[#1F2937]">
                    {reservations.map(res => {
                      const boat = boatDB.getById(res.embarcacaoId);
                      const client = clientDB.getById(res.clienteId);
                      const boatCode = boat ? getBoatCode(boat) : 'M00';
                      const isJet = boat?.tipo === 'jet';
                      const ownerName = client ? client.nome : 'Desconhecido';
                      const initials = ownerName.split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase() || 'SO';
                      const pStatus = getPierStatus(res);

                      return (
                        <tr key={res.id} className="hover:bg-[#F9FAFB] transition-colors">
                          {/* Embarcação */}
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                                isJet ? 'bg-[#FFFBEB] text-[#D97706] border-[#F59E0B]/30' : 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9]/30'
                              }`}>
                                {isJet ? <JetSkiIcon className="w-4 h-4" /> : <Anchor className="w-4 h-4" />}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 font-mono font-bold text-sm text-[#111827]">
                                  <span>{boatCode}</span>
                                  {boat?.emManutencao && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#FEF2F2] text-[#DC2626] font-sans font-medium">
                                      Manutenção
                                    </span>
                                  )}
                                </div>
                                <span className="text-xs text-[#6B7280]">
                                  {boat?.nome || 'Embarcação'} • {isJet ? 'Jet' : 'Lancha'}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Cotista */}
                          <td className="px-6 py-4">
                            {(() => {
                              const isCommercial = isInternalMexicano(res.clienteId) || isInternalMexicano(client?.nome) || res.origem === 'comercial';
                              if (isCommercial) {
                                return (
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center shrink-0 border border-amber-300">
                                      ⚓
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold text-amber-950 block">El Mexicano</span>
                                        <span className="px-2 py-0.2 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                          {res.finalidadeComercial === 'sea_trial'
                                            ? 'Test Drive'
                                            : res.finalidadeComercial === 'evento'
                                            ? 'Evento'
                                            : res.finalidadeComercial === 'midia'
                                            ? 'Mídia / Foto'
                                            : 'Comercial'}
                                        </span>
                                      </div>
                                      <span className="text-[11px] text-amber-700/80 font-medium">
                                        {res.cotaUtilizada ? `Fração ${res.cotaUtilizada} • Estoque` : 'Uso Comercial de Estoque'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-full bg-[#EEF2FF] text-[#3758F9] font-bold text-xs flex items-center justify-center shrink-0">
                                    {initials}
                                  </div>
                                  <div>
                                    <span className="font-semibold text-[#1F2937] block">{ownerName}</span>
                                    {client?.telefone && (
                                      <span className="text-xs text-[#6B7280]">{client.telefone}</span>
                                    )}
                                  </div>
                                  {client?.statusFinanceiro === 'inadimplente' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#EF4444]/30">
                                      Inadimplente
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          {/* Status Píer / Marina */}
                          <td className="px-6 py-4">
                            <div className="space-y-1">
                              <span className={`px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border border-transparent ${pStatus.bg} ${pStatus.text}`}>
                                <span className={`w-2 h-2 rounded-full ${pStatus.dot}`} />
                                {pStatus.label}
                              </span>
                              {pStatus.timeLabel && (
                                <div className="text-[11px] text-[#6B7280] flex items-center gap-1 font-mono">
                                  <Clock className="w-3 h-3 text-[#9CA3AF]" />
                                  <span>{pStatus.timeLabel}</span>
                                </div>
                              )}
                              {res.destino && (
                                <div className="text-[11px] text-[#6B7280] truncate max-w-[170px]" title={res.destino}>
                                  📍 {res.destino}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Observações */}
                          <td className="px-6 py-4 text-xs text-[#6B7280] max-w-xs truncate">
                            {res.observações ? `"${res.observações}"` : '—'}
                          </td>

                          {/* Ações */}
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => onGeneratePDF(res)}
                                className="px-3 py-1.5 border border-[#3758F9] text-[#3758F9] hover:bg-[#EEF2FF] rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1"
                                title="Aviso de Saída (PDF)"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>

                              <button
                                onClick={() => onOpenStatusModal(res)}
                                className="px-3 py-1.5 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
                                title="Alterar Status"
                              >
                                Status
                              </button>

                              <button
                                onClick={() => onDelete(res)}
                                className="p-1.5 text-[#9CA3AF] hover:text-[#EF4444] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
                                title="Excluir"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* OPERATIONAL CARDS VIEW (Always on Mobile, or on Desktop when Cards selected) */}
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
                <div key={res.id} className="bg-white rounded-xl border border-[#E5E7EB] shadow-sm p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                        isJet ? 'bg-[#FFFBEB] text-[#D97706] border-[#F59E0B]/30' : 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9]/30'
                      }`}>
                        {isJet ? <JetSkiIcon className="w-4 h-4" /> : <Anchor className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm text-[#111827] font-mono truncate">
                          {boatCode} - {boat?.nome || 'Embarcação'}
                        </h4>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6B7280]">
                          <span>{isJet ? 'Jet Ski' : 'Lancha'}</span>
                          {boat?.emManutencao && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#FEF2F2] text-[#DC2626] font-medium">
                              Manutenção
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 ${pStatus.bg} ${pStatus.text}`}>
                        <span className={`w-2 h-2 rounded-full ${pStatus.dot}`} />
                        {pStatus.label}
                      </span>
                      {pStatus.timeLabel && (
                        <span className="text-[10px] text-[#6B7280] font-mono">{pStatus.timeLabel}</span>
                      )}
                    </div>
                  </div>

                  {isCommercial ? (
                    <div className="bg-amber-50/70 border border-amber-200/60 rounded-lg p-3 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-amber-200 text-amber-900 font-bold text-[10px] flex items-center justify-center shrink-0">
                          ⚓
                        </div>
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-amber-950">El Mexicano</span>
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-200/80 text-amber-900">
                            {res.finalidadeComercial === 'sea_trial'
                              ? 'Test Drive'
                              : res.finalidadeComercial === 'evento'
                              ? 'Evento'
                              : res.finalidadeComercial === 'midia'
                              ? 'Mídia'
                              : 'Comercial'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-amber-800 shrink-0">
                        {res.cotaUtilizada ? `Cota ${res.cotaUtilizada}` : 'Estoque'}
                      </span>
                    </div>
                  ) : (
                    <div className="bg-[#F9FAFB] rounded-lg p-3 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-[#EEF2FF] text-[#3758F9] font-bold text-[10px] flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[#1F2937] truncate">{ownerName}</span>
                            {client?.statusFinanceiro === 'inadimplente' && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#EF4444]/30">
                                Inadimplente
                              </span>
                            )}
                          </div>
                          {client?.telefone && <span className="text-[11px] text-[#6B7280] font-mono">{client.telefone}</span>}
                        </div>
                      </div>
                      {cleanPhone && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={`tel:${cleanPhone}`}
                            className="p-2 rounded-lg bg-white border border-[#E5E7EB] text-[#374151] hover:text-[#3758F9]"
                            title="Ligar"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={`https://wa.me/55${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700"
                            title="WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {res.destino && (
                    <div className="text-xs text-[#4B5563] flex items-center gap-1.5">
                      <span className="text-[#6B7280]">📍 Destino:</span>
                      <span className="font-medium truncate">{res.destino}</span>
                    </div>
                  )}

                  {res.observações && (
                    <p className="text-xs text-[#6B7280] italic bg-[#FFFBEB] p-2.5 rounded-lg border border-[#F59E0B]/20">
                      "{res.observações}"
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E7EB]">
                    <button
                      onClick={() => onDelete(res)}
                      className="p-2 text-[#9CA3AF] hover:text-[#EF4444] hover:bg-[#FEF2F2] rounded-lg cursor-pointer transition-colors"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <div className="flex items-center gap-2 flex-1 justify-end">
                      <button
                        onClick={() => onGeneratePDF(res)}
                        className="px-3 py-2 border border-[#3758F9] text-[#3758F9] hover:bg-[#EEF2FF] rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        onClick={() => onOpenStatusModal(res)}
                        className="px-4 py-2 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Status
                      </button>
                    </div>
                  </div>
                </div>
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
interface NewBookingModalProps {
  defaultDate: string;
  boats: Embarcacao[];
  marinaDatasFechadas?: MarinaClosedDate[];
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

function NewBookingModal({ defaultDate, boats, marinaDatasFechadas = [], onClose, onSuccess }: NewBookingModalProps) {
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [bookingMode, setBookingMode] = useState<'single' | 'distinct'>('single');
  const [date, setDate] = useState(defaultDate);
  const [distinctDates, setDistinctDates] = useState<string[]>([]);
  const [distinctInput, setDistinctInput] = useState(defaultDate);
  const [observacoes, setObservacoes] = useState('');
  const [finalidadeComercial, setFinalidadeComercial] = useState<'sea_trial' | 'evento' | 'midia' | 'institucional'>('sea_trial');
  const [cotaUtilizada, setCotaUtilizada] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Success state & confirmation details
  const [isSuccessState, setIsSuccessState] = useState(false);
  const [confirmedData, setConfirmedData] = useState<{
    boat: Embarcacao;
    client: Cliente;
    dates: string[];
    observacoes: string;
    isGoogleSynced: boolean;
  } | null>(null);

  // Available cotistas based on chosen boat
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

    // Se houver cotas disponíveis em estoque do grupo Mexicano em embarcações da Vale Administradora, garante a presença da entidade interna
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

  // Options for SearchableSelect
  const boatOptions: SelectOption[] = useMemo(() => {
    return boats.map(b => ({
      value: b.id,
      label: `${getBoatCode(b)} - ${b.nome}`,
      sublabel: `${b.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}${b.emManutencao ? ' • Em Manutenção' : ''}`,
      badge: b.emManutencao ? (
        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-md bg-rose-100 text-rose-800 flex items-center shadow-xs">
          <Wrench className="w-2.5 h-2.5 mr-0.5" />
          Manutenção
        </span>
      ) : undefined
    }));
  }, [boats]);

  const clientOptions: SelectOption[] = useMemo(() => {
    return availableOwners.map(c => {
      const isMex = isInternalMexicano(c.id) || isInternalMexicano(c.nome);
      const isInactive = c.status === 'inativo';
      const isOverdue = c.statusFinanceiro === 'inadimplente';

      if (isMex) {
        const disponiveisCount = boatStockResumo?.cotasDisponiveis || 1;
        return {
          value: c.id,
          label: `⚓ ${MEXICANO_INTERNAL_DISPLAY_NAME} (Uso Comercial / Test Drive)`,
          sublabel: `Estoque Comercial • ${disponiveisCount} cota(s) disponível(is) para agendamento`,
          badge: (
            <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-100 text-amber-800 border border-amber-300">
              COMERCIAL
            </span>
          )
        };
      }

      return {
        value: c.id,
        label: c.nome,
        sublabel: `${c.cota ? `Cota ${c.cota}` : 'Sem cota definida'}${c.telefone ? ` • ${c.telefone}` : ''}`,
        disabled: isInactive,
        badge: (
          <div className="flex items-center gap-1">
            {isOverdue && (
              <span className="px-1.5 py-0.5 text-[9px] font-bold rounded-md bg-rose-100 text-rose-700 border border-rose-200">
                ⚠️ Inadimplente
              </span>
            )}
            {isInactive && (
              <span className="px-1.5 py-0.5 text-[9px] font-bold rounded-md bg-slate-200 text-slate-700">
                Inativo
              </span>
            )}
          </div>
        )
      };
    });
  }, [availableOwners, boatStockResumo]);

  const handleAddDistinctDate = () => {
    if (!distinctInput) return;
    if (!distinctDates.includes(distinctInput)) {
      setDistinctDates(prev => [...prev, distinctInput].sort());
    }
  };

  const handleRemoveDistinctDate = (dToRemove: string) => {
    setDistinctDates(prev => prev.filter(d => d !== dToRemove));
  };

  const handleFinish = () => {
    if (confirmedData) {
      onSuccess(`Reserva de ${getBoatCode(confirmedData.boat)} realizada com sucesso para ${confirmedData.dates.length} data(s)!`);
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

    // Determine target dates
    const datesToBook: string[] = (
      bookingMode === 'single' ? [date] : distinctDates
    ).filter(Boolean);

    if (datesToBook.length === 0) {
      setErrorMsg(
        bookingMode === 'distinct'
          ? 'Por favor, adicione pelo menos uma data para a reserva.'
          : 'Por favor, informe a data da saída.'
      );
      return;
    }

    // Validation for double bookings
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
      for (const d of datesToBook) {
        // Create event in Google Agenda if connected
        let googleEventId: string | undefined = undefined;
        try {
          if (isCalendarConnected()) {
            const gResult = await createGoogleCalendarEvent(boat, client, {
              embarcacaoId: selectedBoatId,
              clienteId: selectedClientId,
              data: d,
              periodo: 'dia_inteiro',
              observações: observacoes,
              status: 'agendado'
            });
            googleEventId = gResult?.eventId;
          }
        } catch (gErr) {
          console.warn('Google Calendar creation warning:', gErr);
        }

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

        // Save in local DB
        const isMarinaOnlyBoat = boat.empresas?.includes('MARINA') && !boat.empresas?.includes('VALE');
        reservationDB.create({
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
          googleEventId
        });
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

  // TELA DE CONFIRMAÇÃO COM CALENDÁRIO E WHATSAPP
  if (isSuccessState && confirmedData) {
    const { boat, client, dates, observacoes: obs, isGoogleSynced } = confirmedData;
    const formattedDates = dates.map(d => {
      const p = new Date(d + 'T12:00:00');
      return isNaN(p.getTime())
        ? d
        : p.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    });

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
        <div className="bg-white rounded-xl shadow-2xl border border-[#E5E7EB] w-full max-w-4xl overflow-hidden flex flex-col max-h-[90dvh] animate-in zoom-in-95">
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#E5E7EB] bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#111827]">Reserva Confirmada com Sucesso!</h3>
                <p className="text-xs text-[#6B7280]">
                  O agendamento foi salvo. Confira o calendário da embarcação abaixo.
                </p>
              </div>
            </div>
            <button
              onClick={handleFinish}
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
              title="Fechar e atualizar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Content */}
          <div className="p-6 space-y-5 overflow-y-auto flex-1 subtle-scrollbar">
            {/* Reservation Summary Card */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#64748B] block mb-0.5">Embarcação</span>
                  <p className="font-semibold text-[#1E293B] text-sm flex items-center gap-1.5">
                    <span>{getBoatCode(boat)}</span>
                    <span className="text-slate-400 font-normal">•</span>
                    <span className="truncate">{boat.nome}</span>
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#64748B] block mb-0.5">Cotista / Coproprietário</span>
                  <p className="font-semibold text-[#1E293B] text-sm truncate">{client.nome}</p>
                  <p className="text-[11px] text-[#64748B]">
                    {client.cota ? `Cota ${client.cota}` : 'Sem cota'}
                    {client.telefone ? ` • ${client.telefone}` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#64748B] block mb-0.5">Data(s) da Saída</span>
                  <p className="font-semibold text-[#1E293B] text-sm">
                    {formattedDates.join(', ')}
                  </p>
                  <p className="text-[11px] text-[#64748B]">Dia Inteiro (8h às 18h)</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#64748B] block mb-0.5">Google Agenda</span>
                  {isGoogleSynced ? (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                      <Check className="w-3 h-3" /> Sincronizado
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-200 text-slate-700">
                      Salvo Localmente
                    </span>
                  )}
                </div>
              </div>

              {obs && (
                <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] text-xs text-[#475569]">
                  <span className="font-semibold text-[#334155]">Observações: </span>
                  <span>{obs}</span>
                </div>
              )}
            </div>

            {/* Calendar Display */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#374151] uppercase tracking-wider flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-[#3758F9]" />
                  Calendário Mensal da Embarcação
                </span>
                <span className="text-[11px] text-[#6B7280]">
                  A reserva já está destacada na tabela abaixo
                </span>
              </div>

              <div id="new-booking-calendar-container" className="rounded-xl border border-slate-200 bg-slate-50/40 p-1">
                <MonthlyCalendarGenerator
                  initialBoatId={boat.id}
                  initialDate={dates[0]}
                  autoExport={false}
                  providedBoats={boats}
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

          {/* Footer Actions */}
          <div className="px-6 py-3.5 border-t border-[#E5E7EB] bg-slate-50 flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={handleFinish}
              className="px-6 py-2.5 bg-[#3758F9] hover:bg-[#1B44C8] text-white font-semibold text-sm rounded-lg transition-colors cursor-pointer shadow-xs inline-flex items-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>Concluir e Fechar</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-xl sm:rounded-lg shadow-xl border border-[#E5E7EB] w-full max-w-lg overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#E5E7EB] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold text-[#111827]">Nova Reserva / Agendamento</h3>
            <p className="text-xs text-[#6B7280]">Realize o agendamento de saída para embarcação cotizada.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="bg-[#FEF2F2] border border-[#EF4444]/30 rounded-lg p-3 text-xs text-[#DC2626] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Embarcação com Busca */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151] uppercase">Embarcação *</label>
            <SearchableSelect
              options={boatOptions}
              value={selectedBoatId}
              onChange={(val) => {
                setSelectedBoatId(val);
                setSelectedClientId('');
              }}
              placeholder="Selecione uma embarcação..."
              searchPlaceholder="Pesquisar por nome ou código..."
              buttonClassName="w-full bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2.5 text-sm text-[#374151] focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 outline-none flex items-center justify-between"
            />
            {selectedBoatId && boats.find(b => b.id === selectedBoatId)?.emManutencao && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-amber-800 text-xs mt-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold uppercase tracking-wider block text-[10px]">Aviso de Manutenção</span>
                  <span className="leading-tight">A embarcação selecionada encontra-se marcada em manutenção.</span>
                </div>
              </div>
            )}
          </div>

          {/* 2. Cotista / Coproprietário com Busca */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151] uppercase">Cotista / Coproprietário *</label>
            <SearchableSelect
              options={clientOptions}
              value={selectedClientId}
              onChange={(val) => setSelectedClientId(val)}
              disabled={!selectedBoatId || availableOwners.length === 0}
              placeholder={
                !selectedBoatId
                  ? 'Selecione primeiro a embarcação'
                  : availableOwners.length === 0
                  ? 'Nenhum cotista vinculado a este barco'
                  : 'Selecione o cotista / coproprietário...'
              }
              searchPlaceholder="Pesquisar por nome ou telefone..."
              buttonClassName="w-full bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2.5 text-sm text-[#374151] focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 outline-none flex items-center justify-between disabled:bg-[#F3F4F6] disabled:text-[#9CA3AF]"
            />
            {selectedClientId && availableOwners.find(o => o.id === selectedClientId)?.statusFinanceiro === 'inadimplente' && (
              <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 p-2.5 rounded-lg text-rose-800 text-xs mt-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold uppercase tracking-wider block text-[10px]">Aviso Financeiro</span>
                  <span className="leading-tight">
                    Cliente com pendência financeira (Inadimplente). {availableOwners.find(o => o.id === selectedClientId)?.observacoesFinanceiras}
                  </span>
                </div>
              </div>
            )}
            {selectedClientId && availableOwners.find(o => o.id === selectedClientId)?.status === 'inativo' && (
              <div className="flex items-start gap-2 bg-slate-100 border border-slate-300 p-2.5 rounded-lg text-slate-800 text-xs mt-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-slate-600" />
                <div>
                  <span className="font-bold uppercase tracking-wider block text-[10px] text-slate-700">Cadastro Inativo</span>
                  <span className="leading-tight text-slate-600">Este cliente está com o cadastro inativo. Reative-o na tela de Clientes antes de prosseguir.</span>
                </div>
              </div>
            )}

            {/* PAINEL DE DIREITO DE USO COMERCIAL (EL MEXICANO) */}
            {selectedClientId && (isInternalMexicano(selectedClientId) || isInternalMexicano(availableOwners.find(o => o.id === selectedClientId)?.nome)) && (
              <div className="mt-2.5 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/90 space-y-3 animate-in fade-in">
                <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                  <Anchor className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Direito de Uso Comercial — Agendamento de Fração em Estoque</span>
                </div>
                <p className="text-[11px] text-amber-850 leading-relaxed text-stone-600">
                  Como a <strong>El Mexicano</strong> detém a titularidade das cotas não vendidas, este agendamento reserva uma fração do estoque para demonstrações, respeitando a agenda dos cotistas reais e manutenções.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block mb-1">
                      Finalidade do Uso *
                    </label>
                    <select
                      value={finalidadeComercial}
                      onChange={(e) => setFinalidadeComercial(e.target.value as any)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-xs font-semibold text-stone-800 focus:border-amber-500 outline-none"
                    >
                      <option value="sea_trial">Test Drive de Venda</option>
                      <option value="evento">Evento Comercial / Demonstração</option>
                      <option value="midia">Captação de Mídia / Marketing</option>
                      <option value="institucional">Uso Institucional Mexicano</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block mb-1">
                      Cota de Estoque Utilizada
                    </label>
                    <select
                      value={cotaUtilizada}
                      onChange={(e) => setCotaUtilizada(e.target.value)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-xs font-semibold text-stone-800 focus:border-amber-500 outline-none"
                    >
                      {boatStockResumo?.listaDisponiveis && boatStockResumo.listaDisponiveis.length > 0 ? (
                        boatStockResumo.listaDisponiveis.map(cCode => (
                          <option key={cCode} value={cCode}>
                            {cCode} (Estoque El Mexicano)
                          </option>
                        ))
                      ) : (
                        <option value="C1">C1 (Estoque El Mexicano)</option>
                      )}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Modo de Agendamento (Um Dia vs Dias Distintos) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151] uppercase">Tipo de Agendamento</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBookingMode('single')}
                className={`py-2 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                  bookingMode === 'single'
                    ? 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9] font-semibold'
                    : 'border-[#D1D5DB] text-[#4B5563] hover:bg-[#F9FAFB]'
                }`}
              >
                Um Dia
              </button>
              <button
                type="button"
                onClick={() => setBookingMode('distinct')}
                className={`py-2 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                  bookingMode === 'distinct'
                    ? 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9] font-semibold'
                    : 'border-[#D1D5DB] text-[#4B5563] hover:bg-[#F9FAFB]'
                }`}
              >
                Dias Distintos
              </button>
            </div>
          </div>

          {bookingMode === 'single' ? (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151] uppercase">Data da Saída *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2.5 text-sm text-[#374151] focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 outline-none"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#374151] uppercase">
                Datas da Saída (Dias Distintos) *
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={distinctInput}
                  onChange={(e) => setDistinctInput(e.target.value)}
                  className="flex-1 bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2 text-sm text-[#374151] focus:border-[#3758F9] focus:ring-2 focus:ring-[#3758F9]/10 outline-none"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddDistinctDate();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={handleAddDistinctDate}
                  className="px-4 py-2 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar</span>
                </button>
              </div>

              {/* Listagem dos dias distintos adicionados */}
              {distinctDates.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span>{distinctDates.length} {distinctDates.length === 1 ? 'dia selecionado' : 'dias selecionados'}:</span>
                    <button
                      type="button"
                      onClick={() => setDistinctDates([])}
                      className="text-rose-600 hover:underline cursor-pointer font-medium"
                    >
                      Limpar todos
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg subtle-scrollbar">
                    {distinctDates.map(dStr => {
                      const p = new Date(dStr + 'T12:00:00');
                      const formatted = isNaN(p.getTime())
                        ? dStr
                        : p.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
                      const closedMatch = marinaDatasFechadas.find(cd => cd.data === dStr);
                      return (
                        <span
                          key={dStr}
                          title={closedMatch ? `Marina fechada: ${closedMatch.motivo || 'Fechamento programado'}` : undefined}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                            closedMatch
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-[#EEF2FF] text-[#3758F9] border-[#3758F9]/20'
                          }`}
                        >
                          {closedMatch ? (
                            <CalendarOff className="w-3 h-3 text-rose-600" />
                          ) : (
                            <CalendarIcon className="w-3 h-3 text-[#3758F9]" />
                          )}
                          <span>{formatted}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDistinctDate(dStr)}
                            className="text-current opacity-70 hover:text-rose-600 cursor-pointer ml-0.5"
                            title="Remover data"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#9CA3AF] bg-[#F9FAFB] border border-[#E5E7EB] rounded-lg p-2.5 text-center">
                  Nenhum dia adicionado ainda. Escolha a data acima e clique em "Adicionar".
                </p>
              )}
            </div>
          )}

          {/* Marina Closed Dates Alert */}
          {(() => {
            const targetList = bookingMode === 'single' ? (date ? [date] : []) : distinctDates;
            const matchedClosed = targetList
              .map(d => marinaDatasFechadas.find(cd => cd.data === d))
              .filter((x): x is MarinaClosedDate => Boolean(x));
            if (matchedClosed.length === 0) return null;
            return (
              <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-900 flex items-start gap-2.5">
                <CalendarOff className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-bold uppercase tracking-wider block text-[10px] text-rose-800">
                    Atenção: Marina Fechada na(s) data(s) selecionada(s)
                  </span>
                  <ul className="space-y-0.5 text-[11px] text-rose-800">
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
            <label className="text-xs font-semibold text-[#374151] uppercase">Observações (Opcional)</label>
            <textarea
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Ex: Saída com marinheiro, solicitação de gelo, etc..."
              rows={2}
              className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2 text-sm text-[#374151] focus:border-[#3758F9] outline-none"
            />
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-[#E5E7EB] flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 border border-[#E5E7EB] rounded-lg text-sm font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-sm font-medium shadow-xs cursor-pointer inline-flex items-center gap-2"
            >
              {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{isSubmitting ? 'Salvando...' : 'Confirmar Reserva'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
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
  const [statusVal, setStatusVal] = useState<'agendado' | 'confirmado' | 'cancelado'>(reserva.status as any || 'agendado');
  const [destino, setDestino] = useState(reserva.destino || 'Iate Club - Rodeadouro');
  const [horaSaida, setHoraSaida] = useState(reserva.previsaoSaida || '11:30');
  const [horaChegada, setHoraChegada] = useState(reserva.previsaoChegada || '17:28');
  const [pessoasABordo, setPessoasABordo] = useState(String(reserva.pessoasABordo || '02'));
  const [observacoes, setObservacoes] = useState(reserva.observações || '');
  const [isUpdating, setIsUpdating] = useState(false);
  const [copiedManual, setCopiedManual] = useState(false);

  const boat = boatDB.getById(reserva.embarcacaoId);
  const client = clientDB.getById(reserva.clienteId);

  // Gera o texto padronizado: "CONFIRMADO - M49 - JOSE PHELIPE AQUINO BRANDAO    |  Saída: 13:30"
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
      const updated = reservationDB.update(reserva.id, {
        status: statusVal,
        statusMarina: reserva.statusMarina || 'agendado',
        posicaoFila: reserva.posicaoFila,
        destino,
        previsaoSaida: horaSaida,
        previsaoChegada: horaChegada,
        pessoasABordo: parseInt(pessoasABordo) || 2,
        observações: observacoes
      });

      // Update in Google Calendar if connected
      if (reserva.googleEventId && isCalendarConnected() && boat && client) {
        try {
          await updateGoogleCalendarEvent(reserva.googleEventId, boat, client, updated);
        } catch (gErr) {
          console.warn('Google Calendar update warning:', gErr);
        }
      }

      // Ao marcar como confirmado, copia para a área de transferência no formato solicitado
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-xl sm:rounded-lg shadow-xl border border-[#E5E7EB] w-full max-w-md overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#E5E7EB] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#111827]">Atualizar Status da Reserva</h3>
            <p className="text-xs text-[#6B7280] truncate">
              {boat ? getBoatCode(boat) : 'Barco'} • {client ? client.nome : 'Cliente'} ({reserva.data})
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#111827] cursor-pointer shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto subtle-scrollbar">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151] uppercase">Status da Reserva</label>
            <select
              value={statusVal}
              onChange={(e) => setStatusVal(e.target.value as any)}
              className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3.5 py-2.5 text-sm text-[#374151] focus:border-[#3758F9] outline-none"
            >
              <option value="agendado">Agendado (Pendente)</option>
              <option value="confirmado">Confirmado (Liberado para Saída)</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </div>

          {/* Banner de Cópia Automática se Confirmado */}
          {statusVal === 'confirmado' && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Texto formatado para cópia:
                </span>
                <button
                  type="button"
                  onClick={handleManualCopy}
                  className="px-2 py-0.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-800 rounded font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  {copiedManual ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span>Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-emerald-700" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
              <p className="font-mono text-[11px] bg-white/80 p-2 rounded border border-emerald-200/60 text-slate-800 break-all select-all">
                {getConfirmationFormattedText()}
              </p>
              <p className="text-[10px] text-emerald-700">
                ✨ Ao salvar, este texto será copiado automaticamente para sua área de transferência.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151] uppercase">Previsão Saída</label>
              <input
                type="time"
                value={horaSaida}
                onChange={(e) => setHoraSaida(e.target.value)}
                className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3 py-2 text-xs text-[#374151] focus:border-[#3758F9] outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151] uppercase">Previsão Retorno</label>
              <input
                type="time"
                value={horaChegada}
                onChange={(e) => setHoraChegada(e.target.value)}
                className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3 py-2 text-xs text-[#374151] focus:border-[#3758F9] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151] uppercase">Pessoas a Bordo</label>
              <input
                type="number"
                min="1"
                value={pessoasABordo}
                onChange={(e) => setPessoasABordo(e.target.value)}
                className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3 py-2 text-xs text-[#374151] focus:border-[#3758F9] outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151] uppercase">Destino</label>
              <input
                type="text"
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3 py-2 text-xs text-[#374151] focus:border-[#3758F9] outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151] uppercase">Observações</label>
            <textarea
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              rows={2}
              className="w-full bg-white border border-[#D1D5DB] rounded-lg px-3 py-2 text-xs text-[#374151] focus:border-[#3758F9] outline-none"
            />
          </div>

          <div className="pt-4 border-t border-[#E5E7EB] flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isUpdating}
              className="px-4 py-2 border border-[#E5E7EB] rounded-lg text-sm font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isUpdating}
              className="px-5 py-2 bg-[#3758F9] hover:bg-[#1B44C8] text-white rounded-lg text-sm font-medium shadow-xs cursor-pointer"
            >
              {isUpdating ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
