import React, { useState, useEffect, useMemo } from 'react';
import { io } from 'socket.io-client';
import {
  CalendarDays,
  Calendar as CalendarIcon,
  Ship,
  Plus,
  RefreshCw,
  Search,
  Anchor,
  CheckCircle2,
  Clock,
  ChevronLeft,
  ChevronRight,
  Wrench,
  Edit3,
  Trash2,
  Lock,
  Send,
  Copy,
  X,
  CalendarOff,
  AlertTriangle,
  MapPin,
  Users,
  Sparkles,
  Loader2
} from 'lucide-react';
import { boatDB, clientDB, reservationDB, syncWithRemote, onDbUpdate, isDbLoaded, getAdminToken } from '../../db';
import { Embarcacao, Cliente, Reserva } from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import {
  isInternalMexicano,
  MEXICANO_INTERNAL_DISPLAY_NAME
} from '../../utils/constants';
import { getBoatsWithMexicanoQuota, BoatMexicanoQuotaInfo } from '../../utils/cotaUtils';
import { deleteGoogleCalendarEvent } from '../../googleCalendar';
import { getPierStatus } from '../SchedulesPage';
import MonthlyCalendarGenerator from '../MonthlyCalendarGenerator';
import { useMarinaClosedDates, formatClosedDateBR } from '../../hooks/useMarinaClosedDates';
import ComercialReservaModal, { FINALIDADE_LABELS, FinalidadeComercial } from './ComercialReservaModal';

interface ComercialReservasPageProps {
  operadorNome?: string;
}

type SubTabType = 'agenda' | 'calendario' | 'embarcacoes';
type ScopeFilter = 'comercial' | 'todas';
type PeriodFilter = 'proximas' | 'hoje' | 'mes' | 'todas';
type StatusFilter = 'ativas' | 'canceladas' | 'todas';

function getTodayBrasiliaISO(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

function formatDateLongBR(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function isCommercialReservation(r: Reserva): boolean {
  return isInternalMexicano(r.clienteId) || r.origem === 'comercial';
}

export default function ComercialReservasPage({ operadorNome }: ComercialReservasPageProps) {
  const [boats, setBoats] = useState<Embarcacao[]>(() => [...boatDB.getAll()]);
  const [clients, setClients] = useState<Cliente[]>(() => [...clientDB.getAll()]);
  const [reservations, setReservations] = useState<Reserva[]>(() => [...reservationDB.getAll()]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [subTab, setSubTab] = useState<SubTabType>('agenda');

  // Filtros da Aba Agenda
  const [searchQuery, setSearchQuery] = useState('');
  const [boatFilter, setBoatFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('comercial');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('proximas');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ativas');

  // Calendário Mensal
  const [calendarBoatId, setCalendarBoatId] = useState<string>('');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Modais
  const [reservaModalOpen, setReservaModalOpen] = useState(false);
  const [modalInitialBoatId, setModalInitialBoatId] = useState<string | null>(null);
  const [modalInitialDate, setModalInitialDate] = useState<string | null>(null);
  const [editingReservation, setEditingReservation] = useState<Reserva | null>(null);

  const [calendarShareContext, setCalendarShareContext] = useState<{
    boat: Embarcacao;
    date: string;
    reserva?: Reserva;
  } | null>(null);
  const [whatsappShareStatus, setWhatsappShareStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [shareTextCopied, setShareTextCopied] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<Reserva | null>(null);
  const [isCanceling, setIsCanceling] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const { closedDates: marinaDatasFechadas, getClosedDate } = useMarinaClosedDates();
  const todayStr = useMemo(() => getTodayBrasiliaISO(), []);
  const currentMonthPrefix = useMemo(() => todayStr.slice(0, 7), [todayStr]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const reloadLocal = () => {
    setBoats([...boatDB.getAll()]);
    setClients([...clientDB.getAll()]);
    setReservations([...reservationDB.getAll()]);
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await syncWithRemote(true);
      reloadLocal();
      showToast('Agenda e cotas atualizadas');
    } catch {
      showToast('Falha ao atualizar dados do servidor');
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    reloadLocal();
    if (!isDbLoaded || boatDB.getAll().length === 0) {
      setIsSyncing(true);
      syncWithRemote()
        .then(reloadLocal)
        .catch(() => {})
        .finally(() => setIsSyncing(false));
    }

    const unsub = onDbUpdate(reloadLocal);

    const token = getAdminToken() || localStorage.getItem('admin_token');
    const socket = io('/', {
      path: '/socket.io',
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 10,
    });

    const handleMarinaUpdate = () => {
      syncWithRemote(true).then(reloadLocal).catch(() => {});
    };

    socket.on('marina_update', handleMarinaUpdate);

    return () => {
      unsub();
      socket.off('marina_update', handleMarinaUpdate);
      socket.disconnect();
    };
  }, []);

  // Embarcações com pelo menos 1 cota da El Mexicano
  const eligibleBoats = useMemo(
    () => getBoatsWithMexicanoQuota(boats, clients),
    [boats, clients]
  );

  const eligibleBoatIds = useMemo(
    () => new Set(eligibleBoats.map(e => e.boat.id)),
    [eligibleBoats]
  );

  const quotaInfoByBoatId = useMemo(() => {
    const m = new Map<string, BoatMexicanoQuotaInfo>();
    eligibleBoats.forEach(e => m.set(e.boat.id, e.quotaInfo));
    return m;
  }, [eligibleBoats]);

  const boatsMap = useMemo(() => {
    const m = new Map<string, Embarcacao>();
    boats.forEach(b => m.set(b.id, b));
    return m;
  }, [boats]);

  const clientsMap = useMemo(() => {
    const m = new Map<string, Cliente>();
    clients.forEach(c => m.set(c.id, c));
    return m;
  }, [clients]);

  // Mantém calendarBoatId válido
  useEffect(() => {
    if (eligibleBoats.length === 0) {
      setCalendarBoatId('');
      return;
    }
    if (!calendarBoatId || !eligibleBoatIds.has(calendarBoatId)) {
      setCalendarBoatId(eligibleBoats[0].boat.id);
    }
  }, [eligibleBoats, eligibleBoatIds, calendarBoatId]);

  // Reservas apenas das embarcações elegíveis
  const eligibleReservations = useMemo(
    () => reservations.filter(r => eligibleBoatIds.has(r.embarcacaoId)),
    [reservations, eligibleBoatIds]
  );

  // KPIs
  const kpis = useMemo(() => {
    const totalCotasMexicano = eligibleBoats.reduce((sum, item) => sum + item.quotaInfo.mexicanoCount, 0);
    const activeEligible = eligibleReservations.filter(r => r.status !== 'cancelado');

    const comerciaisAtivas = activeEligible.filter(
      r => r.data >= todayStr && isCommercialReservation(r)
    ).length;

    const saidasHojeAll = activeEligible.filter(r => r.data === todayStr);
    const saidasHojeComerciais = saidasHojeAll.filter(isCommercialReservation).length;
    const saidasHojeCotistas = saidasHojeAll.length - saidasHojeComerciais;

    const saidasMesAll = activeEligible.filter(r => String(r.data || '').startsWith(currentMonthPrefix));
    const saidasMesComerciais = saidasMesAll.filter(isCommercialReservation).length;

    return {
      totalEmbarcacoesElegiveis: eligibleBoats.length,
      totalCotasMexicano,
      comerciaisAtivas,
      saidasHojeTotal: saidasHojeAll.length,
      saidasHojeComerciais,
      saidasHojeCotistas,
      saidasMesTotal: saidasMesAll.length,
      saidasMesComerciais,
    };
  }, [eligibleBoats, eligibleReservations, todayStr, currentMonthPrefix]);

  // Reservas filtradas da Aba Agenda
  const filteredReservations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = eligibleReservations.filter(r => {
      if (boatFilter !== 'all' && r.embarcacaoId !== boatFilter) return false;

      const isCom = isCommercialReservation(r);
      if (scopeFilter === 'comercial' && !isCom) return false;

      if (statusFilter === 'ativas' && r.status === 'cancelado') return false;
      if (statusFilter === 'canceladas' && r.status !== 'cancelado') return false;

      if (periodFilter === 'proximas' && r.data < todayStr) return false;
      if (periodFilter === 'hoje' && r.data !== todayStr) return false;
      if (periodFilter === 'mes' && !String(r.data || '').startsWith(currentMonthPrefix)) return false;

      if (q) {
        const boat = boatsMap.get(r.embarcacaoId);
        const client = clientsMap.get(r.clienteId);
        const obs = String(r.observações || (r as any).observacoes || '').toLowerCase();
        const haystack = [
          boat?.nome || '',
          boat ? getBoatCode(boat) : '',
          client?.nome || '',
          MEXICANO_INTERNAL_DISPLAY_NAME,
          r.cotaUtilizada || '',
          r.destino || '',
          obs,
          r.data,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return list.sort((a, b) => {
      if (periodFilter === 'proximas' || periodFilter === 'hoje') {
        return a.data.localeCompare(b.data);
      }
      return b.data.localeCompare(a.data);
    });
  }, [
    eligibleReservations,
    boatFilter,
    scopeFilter,
    statusFilter,
    periodFilter,
    searchQuery,
    todayStr,
    currentMonthPrefix,
    boatsMap,
    clientsMap,
  ]);

  const openCreateModal = (boatId?: string | null, date?: string | null) => {
    setEditingReservation(null);
    setModalInitialBoatId(boatId || (boatFilter !== 'all' ? boatFilter : null));
    setModalInitialDate(date || null);
    setReservaModalOpen(true);
  };

  const openEditModal = (res: Reserva) => {
    setEditingReservation(res);
    setModalInitialBoatId(res.embarcacaoId);
    setModalInitialDate(res.data);
    setReservaModalOpen(true);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setIsCanceling(true);
    try {
      await reservationDB.updateAsync(cancelTarget.id, { status: 'cancelado' });
      if (cancelTarget.googleEventId) {
        const boat = boatsMap.get(cancelTarget.embarcacaoId);
        deleteGoogleCalendarEvent(cancelTarget.googleEventId, boat ? getBoatCode(boat) : undefined).catch(() => {});
      }
      reloadLocal();
      showToast('Reserva comercial cancelada com sucesso');
      setCancelTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao cancelar reserva');
    } finally {
      setIsCanceling(false);
    }
  };

  // Dados da grade mensal (Aba Calendário)
  const selectedCalendarBoat = calendarBoatId ? boatsMap.get(calendarBoatId) || null : null;
  const selectedCalendarQuota = calendarBoatId ? quotaInfoByBoatId.get(calendarBoatId) || null : null;

  const calendarGridDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{
      dateStr: string | null;
      dayNum: number | null;
      reserva?: Reserva;
      closed?: { data: string; motivo: string };
    }> = [];

    for (let i = 0; i < startWeekday; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }

    const boatResMap = new Map<string, Reserva>();
    if (calendarBoatId) {
      reservations
        .filter(r => r.embarcacaoId === calendarBoatId && r.status !== 'cancelado')
        .forEach(r => boatResMap.set(r.data, r));
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNum: d,
        reserva: boatResMap.get(dateStr),
        closed: getClosedDate(dateStr),
      });
    }

    return cells;
  }, [calendarMonth, calendarBoatId, reservations, getClosedDate]);

  const calendarMonthLabel = useMemo(() => {
    return calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  }, [calendarMonth]);

  const handleOpenCalendarShare = (boat: Embarcacao, date: string, reserva?: Reserva) => {
    setWhatsappShareStatus('idle');
    setShareTextCopied(false);
    setCalendarShareContext({ boat, date, reserva });
  };

  const handleSendCalendarWhatsapp = async (base64: string) => {
    if (!calendarShareContext) return;
    const { boat, date, reserva } = calendarShareContext;
    if (!boat.whatsappGroupId) {
      alert('Grupo de WhatsApp não configurado para esta embarcação.');
      return;
    }
    setWhatsappShareStatus('sending');
    try {
      const token = getAdminToken() || localStorage.getItem('admin_token') || '';
      const formattedDate = formatClosedDateBR(date);
      const finLabel = reserva?.finalidadeComercial
        ? FINALIDADE_LABELS[reserva.finalidadeComercial as FinalidadeComercial] || 'Uso Comercial'
        : 'Agenda da Embarcação';

      const res = await fetch('/api/whatsapp/send-calendar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          base64Image: base64,
          groupId: boat.whatsappGroupId,
          boatName: boat.nome,
          clientName: MEXICANO_INTERNAL_DISPLAY_NAME,
          dates: formattedDate,
          caption:
            `⛵ *AGENDA NÁUTICA — ${getBoatCode(boat)} (${boat.nome.toUpperCase()})*\n` +
            `📅 *Referência:* ${formattedDate}\n` +
            (reserva ? `🎯 *Reserva El Mexicano:* ${finLabel}${reserva.cotaUtilizada ? ` (Cota ${reserva.cotaUtilizada})` : ''}\n` : '') +
            `_Atualização enviada pelo Comercial (${operadorNome || 'El Mexicano'})_`,
        }),
      });
      setWhatsappShareStatus(res.ok ? 'sent' : 'error');
    } catch {
      setWhatsappShareStatus('error');
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-stone-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900">
            Reservas — Cotas El Mexicano
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Agendamento comercial exclusivo para embarcações que possuem cota ativa da El Mexicano.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing}
            className="h-9 px-3.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-stone-400 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Atualizando…' : 'Atualizar'}</span>
          </button>

          <button
            type="button"
            disabled={eligibleBoats.length === 0}
            onClick={() => openCreateModal()}
            className="h-9 px-4 rounded-xl bg-[#2D0A16] hover:bg-[#3B0D1E] text-white flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Reserva</span>
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-stone-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Embarcações Elegíveis</span>
            <div className="w-7 h-7 rounded-lg bg-stone-100 flex items-center justify-center text-stone-600">
              <Ship className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900 tabular-nums">
              {kpis.totalEmbarcacoesElegiveis}
            </span>
            <span className="text-xs text-stone-400">barcos</span>
          </div>
          <div className="mt-2.5 pt-2 border-t border-stone-100 text-[11px] text-stone-500">
            {kpis.totalCotasMexicano} {kpis.totalCotasMexicano === 1 ? 'cota El Mexicano' : 'cotas El Mexicano'} na frota
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Reservas Comerciais Ativas</span>
            <div className="w-7 h-7 rounded-lg bg-[#2D0A16]/10 flex items-center justify-center text-[#2D0A16]">
              <Anchor className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900 tabular-nums">
              {kpis.comerciaisAtivas}
            </span>
            <span className="text-xs text-stone-400">agendadas</span>
          </div>
          <div className="mt-2.5 pt-2 border-t border-stone-100 text-[11px] text-stone-500">
            A partir de hoje ({formatClosedDateBR(todayStr)})
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Saídas Hoje</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-700">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900 tabular-nums">
              {kpis.saidasHojeTotal}
            </span>
            <span className="text-xs text-stone-400">saídas</span>
          </div>
          <div className="mt-2.5 pt-2 border-t border-stone-100 text-[11px] text-stone-500">
            {kpis.saidasHojeComerciais} comercial • {kpis.saidasHojeCotistas} cotistas
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Saídas no Mês</span>
            <div className="w-7 h-7 rounded-lg bg-stone-100 flex items-center justify-center text-stone-600">
              <CalendarDays className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900 tabular-nums">
              {kpis.saidasMesTotal}
            </span>
            <span className="text-xs text-stone-400">no mês</span>
          </div>
          <div className="mt-2.5 pt-2 border-t border-stone-100 text-[11px] text-stone-500">
            {kpis.saidasMesComerciais} realizadas pela El Mexicano
          </div>
        </div>
      </div>

      {/* Empty State Global quando nenhuma embarcação possui cota da El Mexicano */}
      {eligibleBoats.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200/80 p-10 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
            <Anchor className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-stone-900">
            Nenhuma embarcação com cota da El Mexicano disponível
          </h3>
          <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
            O usuário comercial só pode realizar reservas em embarcações administradas pela Vale que possuam ao menos uma cota em estoque da El Mexicano.
          </p>
        </div>
      ) : (
        <>
          {/* Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-white border border-stone-200/80 rounded-xl shadow-2xs">
              <button
                type="button"
                onClick={() => setSubTab('agenda')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  subTab === 'agenda'
                    ? 'bg-[#2D0A16] text-white'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                <span>Agenda de Reservas</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('calendario')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  subTab === 'calendario'
                    ? 'bg-[#2D0A16] text-white'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Calendário Mensal</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('embarcacoes')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  subTab === 'embarcacoes'
                    ? 'bg-[#2D0A16] text-white'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Ship className="w-3.5 h-3.5" />
                <span>Embarcações Elegíveis ({eligibleBoats.length})</span>
              </button>
            </div>
          </div>

          {/* =============================================================== */}
          {/* SUB-TAB 1: AGENDA DE RESERVAS                                   */}
          {/* =============================================================== */}
          {subTab === 'agenda' && (
            <div className="space-y-3.5">
              {/* Filtros */}
              <div className="bg-white rounded-2xl border border-stone-200/70 p-3.5 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <div className="md:col-span-4 relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Buscar embarcação, lead, cota ou destino..."
                      className="w-full h-9 pl-8 pr-3 rounded-xl border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:outline-hidden focus:border-[#2D0A16]"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <select
                      value={boatFilter}
                      onChange={e => setBoatFilter(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                    >
                      <option value="all">Todas as embarcações com cota Mexicano</option>
                      {eligibleBoats.map(({ boat, quotaInfo }) => (
                        <option key={boat.id} value={boat.id}>
                          {getBoatCode(boat)} — {boat.nome} ({quotaInfo.mexicanoCount} {quotaInfo.mexicanoCount === 1 ? 'cota' : 'cotas'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <select
                      value={periodFilter}
                      onChange={e => setPeriodFilter(e.target.value as PeriodFilter)}
                      className="w-full h-9 px-3 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                    >
                      <option value="proximas">Próximas saídas (hoje+)</option>
                      <option value="hoje">Somente hoje</option>
                      <option value="mes">Este mês</option>
                      <option value="todas">Todo o histórico</option>
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <select
                      value={statusFilter}
                      onChange={e => setStatusFilter(e.target.value as StatusFilter)}
                      className="w-full h-9 px-3 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                    >
                      <option value="ativas">Ativas</option>
                      <option value="canceladas">Canceladas</option>
                      <option value="todas">Todos os status</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-100">
                  <div className="inline-flex rounded-lg border border-stone-200 p-0.5 bg-stone-50">
                    <button
                      type="button"
                      onClick={() => setScopeFilter('comercial')}
                      className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        scopeFilter === 'comercial'
                          ? 'bg-[#2D0A16] text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Comerciais (El Mexicano)
                    </button>
                    <button
                      type="button"
                      onClick={() => setScopeFilter('todas')}
                      className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        scopeFilter === 'todas'
                          ? 'bg-[#2D0A16] text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Todas (incl. Cotistas)
                    </button>
                  </div>

                  <span className="text-[11px] text-stone-500 tabular-nums">
                    {filteredReservations.length}{' '}
                    {filteredReservations.length === 1 ? 'reserva encontrada' : 'reservas encontradas'}
                  </span>
                </div>
              </div>

              {/* Lista de Reservas */}
              {filteredReservations.length === 0 ? (
                <div className="bg-white rounded-2xl border border-stone-200/70 p-10 text-center space-y-2">
                  <CalendarDays className="w-8 h-8 text-stone-300 mx-auto" />
                  <p className="text-sm font-semibold text-stone-800">
                    Nenhuma reserva encontrada para os filtros selecionados
                  </p>
                  <p className="text-xs text-stone-500">
                    Você pode agendar uma nova reserva comercial ou alternar para "Todas (incl. Cotistas)" para consultar saídas de coproprietários.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredReservations.map(res => {
                    const boat = boatsMap.get(res.embarcacaoId);
                    const client = clientsMap.get(res.clienteId);
                    const isCom = isCommercialReservation(res);
                    const pierStatus = getPierStatus(res);
                    const finLabel = res.finalidadeComercial
                      ? FINALIDADE_LABELS[res.finalidadeComercial as FinalidadeComercial] || 'Uso Comercial'
                      : 'Uso Comercial';
                    const obsText = String(res.observações || (res as any).observacoes || '').trim();
                    const isCanceled = res.status === 'cancelado';
                    const canEditOrCancel = isCom && !isCanceled;
                    const canEdit = canEditOrCancel && res.data >= todayStr;

                    return (
                      <div
                        key={res.id}
                        className={`bg-white rounded-2xl border p-4 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                          isCanceled
                            ? 'border-stone-200/60 opacity-70'
                            : 'border-stone-200/80 hover:border-stone-300'
                        }`}
                      >
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
                          <div
                            className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 border ${
                              res.data === todayStr && !isCanceled
                                ? 'bg-[#2D0A16] text-white border-[#2D0A16]'
                                : 'bg-stone-50 text-stone-800 border-stone-200/80'
                            }`}
                          >
                            <span className="text-sm font-bold leading-none tabular-nums">
                              {res.data.slice(8, 10)}
                            </span>
                            <span className="text-[10px] uppercase font-medium opacity-80 mt-0.5">
                              {new Date(`${res.data}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-800">
                                {boat ? getBoatCode(boat) : res.embarcacaoId}
                              </span>
                              <span className="text-sm font-bold text-stone-900 truncate">
                                {boat?.nome || 'Embarcação'}
                              </span>
                              <span className="text-[11px] text-stone-400">
                                • {formatDateLongBR(res.data)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {isCom ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold bg-[#2D0A16]/10 text-[#2D0A16]">
                                    <Anchor className="w-3 h-3" />
                                    El Mexicano • {finLabel}
                                  </span>
                                  {res.cotaUtilizada && (
                                    <span className="px-2 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                                      Cota {res.cotaUtilizada}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold bg-sky-50 text-sky-800 border border-sky-200/80">
                                  <Lock className="w-3 h-3" />
                                  Cotista: {client?.nome ? getFirstTwoNames(client.nome) : 'Coproprietário'}
                                </span>
                              )}

                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-medium ${pierStatus.bg} ${pierStatus.text}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${pierStatus.dot}`} />
                                {pierStatus.label}
                              </span>
                            </div>

                            {(obsText || res.destino || res.previsaoSaida || res.pessoasABordo) && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 pt-0.5">
                                {res.previsaoSaida && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-stone-400" />
                                    {res.previsaoSaida}
                                    {res.previsaoChegada ? `–${res.previsaoChegada}` : ''}
                                  </span>
                                )}
                                {res.destino && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3 text-stone-400" />
                                    {res.destino}
                                  </span>
                                )}
                                {res.pessoasABordo && (
                                  <span className="inline-flex items-center gap-1">
                                    <Users className="w-3 h-3 text-stone-400" />
                                    {res.pessoasABordo} pessoas
                                  </span>
                                )}
                                {obsText && (
                                  <span className="text-stone-600 truncate max-w-xl" title={obsText}>
                                    {obsText}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 justify-end">
                          {boat && (
                            <button
                              type="button"
                              onClick={() => handleOpenCalendarShare(boat, res.data, isCom ? res : undefined)}
                              className="h-8 px-2.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-700 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                              title="Ver calendário mensal e enviar no WhatsApp"
                            >
                              <Send className="w-3 h-3 text-stone-500" />
                              <span>Calendário</span>
                            </button>
                          )}

                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(res)}
                              className="h-8 px-2.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-700 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3 text-stone-500" />
                              <span>Editar</span>
                            </button>
                          )}

                          {canEditOrCancel && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(res)}
                              className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Cancelar</span>
                            </button>
                          )}

                          {!isCom && (
                            <span className="text-[10px] text-stone-400 font-medium px-2">
                              Cotista • Somente leitura
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 2: CALENDÁRIO MENSAL INTERATIVO                         */}
          {/* =============================================================== */}
          {subTab === 'calendario' && (
            <div className="bg-white rounded-2xl border border-stone-200/70 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-stone-100">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={calendarBoatId}
                    onChange={e => setCalendarBoatId(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-900 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                  >
                    {eligibleBoats.map(({ boat, quotaInfo }) => (
                      <option key={boat.id} value={boat.id}>
                        {getBoatCode(boat)} — {boat.nome} ({quotaInfo.mexicanoCotas.join(', ')})
                      </option>
                    ))}
                  </select>

                  {selectedCalendarQuota && (
                    <div className="flex flex-wrap items-center gap-1">
                      {selectedCalendarQuota.mexicanoCotas.map(c => (
                        <span
                          key={c}
                          className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                        >
                          {c} Mexicano
                        </span>
                      ))}
                    </div>
                  )}

                  {selectedCalendarBoat?.emManutencao && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                      <Wrench className="w-3 h-3" />
                      Em Manutenção
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-xl border border-stone-200 bg-stone-50/70 p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
                      }
                      className="w-8 h-8 rounded-lg hover:bg-white flex items-center justify-center text-stone-600 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-3 text-xs font-bold text-stone-900 capitalize min-w-[130px] text-center">
                      {calendarMonthLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
                      }
                      className="w-8 h-8 rounded-lg hover:bg-white flex items-center justify-center text-stone-600 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                    }}
                    className="h-9 px-3 rounded-xl border border-stone-200 hover:bg-stone-50 text-xs font-medium text-stone-700 cursor-pointer"
                  >
                    Hoje
                  </button>

                  {selectedCalendarBoat && (
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenCalendarShare(
                          selectedCalendarBoat,
                          `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, '0')}-01`
                        )
                      }
                      className="h-9 px-3.5 rounded-xl bg-[#2D0A16] hover:bg-[#3B0D1E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Gerar Imagem / WhatsApp</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Legenda */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-stone-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#2D0A16]" />
                  Reserva Comercial (El Mexicano)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                  Ocupado por Cotista
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  Marina Fechada
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Livre (clique no dia para reservar)
                </span>
              </div>

              {/* Grade 7 colunas */}
              <div className="grid grid-cols-7 gap-1.5">
                {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(w => (
                  <div
                    key={w}
                    className="text-center text-[11px] font-bold uppercase tracking-wider text-stone-400 py-1.5"
                  >
                    {w}
                  </div>
                ))}

                {calendarGridDays.map((cell, idx) => {
                  if (!cell.dateStr || !cell.dayNum) {
                    return <div key={`empty-${idx}`} className="min-h-[82px] rounded-xl bg-stone-50/40" />;
                  }

                  const dateStr = cell.dateStr;
                  const isToday = dateStr === todayStr;
                  const isPast = dateStr < todayStr;
                  const isClosed = Boolean(cell.closed);
                  const res = cell.reserva;
                  const isCom = res ? isCommercialReservation(res) : false;
                  const isFreeBookable = !isClosed && !res && !isPast && Boolean(selectedCalendarBoat);

                  const clientName = res && !isCom
                    ? getFirstTwoNames(clientsMap.get(res.clienteId)?.nome || 'Cotista')
                    : '';

                  const finShort = res?.finalidadeComercial
                    ? FINALIDADE_LABELS[res.finalidadeComercial as FinalidadeComercial] || 'Comercial'
                    : 'Comercial';

                  return (
                    <div
                      key={dateStr}
                      onClick={() => {
                        if (isFreeBookable && selectedCalendarBoat) {
                          openCreateModal(selectedCalendarBoat.id, dateStr);
                        } else if (res && isCom && dateStr >= todayStr) {
                          openEditModal(res);
                        }
                      }}
                      className={`min-h-[86px] rounded-xl border p-2 flex flex-col justify-between transition-all ${
                        isClosed
                          ? 'bg-rose-50/60 border-rose-200/80 cursor-not-allowed'
                          : res && isCom
                          ? 'bg-[#2D0A16]/[0.04] border-[#2D0A16]/30 hover:border-[#2D0A16]/60 cursor-pointer'
                          : res
                          ? 'bg-sky-50/60 border-sky-200/80 cursor-default'
                          : isFreeBookable
                          ? 'bg-white border-stone-200/80 hover:border-emerald-400 hover:bg-emerald-50/30 cursor-pointer group'
                          : 'bg-stone-50/60 border-stone-200/60 opacity-60 cursor-default'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            isToday
                              ? 'w-5 h-5 rounded-full bg-[#2D0A16] text-white flex items-center justify-center text-[11px]'
                              : 'text-stone-800'
                          }`}
                        >
                          {cell.dayNum}
                        </span>

                        {isFreeBookable && (
                          <span className="text-[10px] font-semibold text-emerald-700 opacity-0 group-hover:opacity-100 transition-opacity">
                            + Reservar
                          </span>
                        )}
                      </div>

                      {isClosed ? (
                        <div className="mt-1 px-1.5 py-1 rounded-md bg-rose-100 text-rose-800 text-[10px] font-semibold truncate flex items-center gap-1">
                          <CalendarOff className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{cell.closed?.motivo || 'Fechada'}</span>
                        </div>
                      ) : res && isCom ? (
                        <div className="mt-1 px-1.5 py-1 rounded-md bg-[#2D0A16] text-white text-[10px] font-semibold truncate">
                          {res.cotaUtilizada ? `${res.cotaUtilizada} • ` : ''}
                          {finShort}
                        </div>
                      ) : res ? (
                        <div className="mt-1 px-1.5 py-1 rounded-md bg-sky-100 text-sky-900 text-[10px] font-semibold truncate">
                          {clientName || 'Ocupado (Cotista)'}
                        </div>
                      ) : isPast ? (
                        <span className="text-[10px] text-stone-400">—</span>
                      ) : (
                        <span className="text-[10px] font-medium text-emerald-700/80">Disponível</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SUB-TAB 3: EMBARCAÇÕES ELEGÍVEIS                                */}
          {/* =============================================================== */}
          {subTab === 'embarcacoes' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {eligibleBoats.map(({ boat, quotaInfo }) => {
                const upcomingForBoat = reservations
                  .filter(r => r.embarcacaoId === boat.id && r.data >= todayStr && r.status !== 'cancelado')
                  .sort((a, b) => a.data.localeCompare(b.data))
                  .slice(0, 2);

                return (
                  <div
                    key={boat.id}
                    className="bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col"
                  >
                    <div className="p-4 flex items-start gap-3.5 border-b border-stone-100">
                      {boat.imagemUrl ? (
                        <img
                          src={boat.imagemUrl}
                          alt={boat.nome}
                          className="w-16 h-16 rounded-xl object-cover border border-stone-200 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-stone-100 text-stone-500 flex items-center justify-center shrink-0">
                          <Ship className="w-6 h-6" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-800">
                            {getBoatCode(boat)}
                          </span>
                          {boat.emManutencao ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              <Wrench className="w-2.5 h-2.5" />
                              Manutenção
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Disponível
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-stone-900 truncate mt-1">
                          {boat.nome}
                        </h3>
                        <p className="text-[11px] text-stone-500 truncate">
                          {boat.modelo || (boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha')}
                          {boat.vaga ? ` • Vaga ${boat.vaga}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 space-y-3 flex-1">
                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1.5">
                          <span className="font-semibold text-stone-700">Cotas da El Mexicano</span>
                          <span className="text-stone-500 tabular-nums">
                            {quotaInfo.mexicanoCount} de {quotaInfo.totalCotas} cotas
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {quotaInfo.mexicanoCotas.map(c => (
                            <span
                              key={c}
                              className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#2D0A16]/10 text-[#2D0A16]"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-stone-100 space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 block">
                          Próximas saídas
                        </span>
                        {upcomingForBoat.length === 0 ? (
                          <p className="text-[11px] text-stone-500">
                            Livre nos próximos dias para agendamentos.
                          </p>
                        ) : (
                          upcomingForBoat.map(u => {
                            const isCom = isCommercialReservation(u);
                            const holder = isCom
                              ? `El Mexicano (${u.cotaUtilizada || 'Comercial'})`
                              : getFirstTwoNames(clientsMap.get(u.clienteId)?.nome || 'Cotista');
                            return (
                              <div
                                key={u.id}
                                className="flex items-center justify-between text-[11px] bg-stone-50 px-2.5 py-1.5 rounded-lg"
                              >
                                <span className="font-semibold text-stone-800 tabular-nums">
                                  {formatClosedDateBR(u.data)}
                                </span>
                                <span className="text-stone-600 truncate max-w-[160px]">
                                  {holder}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="p-3 bg-stone-50/70 border-t border-stone-100 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCalendarBoatId(boat.id);
                          setSubTab('calendario');
                        }}
                        className="flex-1 h-9 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        <span>Ver Calendário</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreateModal(boat.id)}
                        className="flex-1 h-9 rounded-xl bg-[#2D0A16] hover:bg-[#3B0D1E] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Reservar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal de Criação / Edição */}
      <ComercialReservaModal
        isOpen={reservaModalOpen}
        onClose={() => {
          setReservaModalOpen(false);
          setEditingReservation(null);
        }}
        initialBoatId={modalInitialBoatId}
        initialDate={modalInitialDate}
        editingReservation={editingReservation}
        providedBoats={boats}
        onSuccess={() => {
          reloadLocal();
          showToast(editingReservation ? 'Reserva atualizada' : 'Reserva comercial criada');
        }}
      />

      {/* Modal de Calendário / Envio WhatsApp */}
      {calendarShareContext && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto"
          onClick={() => setCalendarShareContext(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-stone-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between shrink-0 bg-stone-50/70">
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  Calendário Mensal — {getBoatCode(calendarShareContext.boat)} ({calendarShareContext.boat.nome})
                </h3>
                <p className="text-[11px] text-stone-500">
                  Envie o calendário atualizado diretamente para o grupo da embarcação
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalendarShareContext(null)}
                className="w-7 h-7 rounded-lg hover:bg-stone-200 text-stone-400 hover:text-stone-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 subtle-scrollbar">
              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs">
                  <span className="font-bold text-stone-900 block">
                    Envio para Grupo de WhatsApp
                  </span>
                  <span className="text-[11px] text-stone-500">
                    {!calendarShareContext.boat.whatsappGroupId
                      ? 'Grupo de WhatsApp não vinculado a esta embarcação.'
                      : whatsappShareStatus === 'sent'
                      ? 'Calendário enviado ao grupo com sucesso!'
                      : whatsappShareStatus === 'error'
                      ? 'Falha ao enviar calendário. Tente novamente.'
                      : 'Pronto para gerar a imagem e enviar ao grupo.'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      const txt = `⛵ *AGENDA ${getBoatCode(calendarShareContext.boat)} — ${calendarShareContext.boat.nome.toUpperCase()}*\n📅 Data ref.: ${formatClosedDateBR(calendarShareContext.date)}`;
                      await navigator.clipboard.writeText(txt).catch(() => {});
                      setShareTextCopied(true);
                      setTimeout(() => setShareTextCopied(false), 2000);
                    }}
                    className="px-3 py-2 border border-stone-200 hover:bg-stone-100 rounded-xl text-stone-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{shareTextCopied ? 'Copiado!' : 'Copiar Texto'}</span>
                  </button>

                  {calendarShareContext.boat.whatsappGroupId && (
                    <button
                      type="button"
                      disabled={whatsappShareStatus === 'sending'}
                      onClick={() => {
                        const canvas = document.querySelector('#comercial-page-calendar-container canvas') as HTMLCanvasElement;
                        if (canvas) {
                          handleSendCalendarWhatsapp(canvas.toDataURL('image/png'));
                        }
                      }}
                      className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        whatsappShareStatus === 'sent'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#2D0A16] hover:bg-[#3B0D1E] text-white'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {whatsappShareStatus === 'sending'
                          ? 'Enviando...'
                          : whatsappShareStatus === 'sent'
                          ? 'Enviar Novamente'
                          : 'Enviar ao Grupo'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div
                id="comercial-page-calendar-container"
                className="p-1 border border-stone-200 rounded-xl bg-white"
              >
                <MonthlyCalendarGenerator
                  initialBoatId={calendarShareContext.boat.id}
                  initialDate={calendarShareContext.date}
                  autoExport={false}
                  providedBoats={boats}
                  providedReservations={reservations}
                  marinaDatasFechadas={marinaDatasFechadas}
                  clientName={MEXICANO_INTERNAL_DISPLAY_NAME}
                  reservationDates={
                    calendarShareContext.reserva
                      ? formatClosedDateBR(calendarShareContext.reserva.data)
                      : undefined
                  }
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-stone-100 bg-stone-50/70 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setCalendarShareContext(null)}
                className="px-4 py-2 rounded-xl bg-[#2D0A16] text-white text-xs font-semibold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Cancelamento */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => !isCanceling && setCancelTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-stone-200 max-w-md w-full p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">Cancelar Reserva Comercial</h3>
                <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                  Tem certeza que deseja cancelar a reserva de{' '}
                  <strong className="text-stone-800">
                    {boatsMap.get(cancelTarget.embarcacaoId)?.nome || 'embarcação'}
                  </strong>{' '}
                  para o dia <strong className="text-stone-800">{formatClosedDateBR(cancelTarget.data)}</strong>?
                  A data ficará imediatamente livre para cotistas e novas reservas.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => setCancelTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Manter Reserva
              </button>
              <button
                type="button"
                disabled={isCanceling}
                onClick={handleConfirmCancel}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isCanceling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isCanceling ? 'Cancelando...' : 'Confirmar Cancelamento'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold shadow-lg border border-stone-700 flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
