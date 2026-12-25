import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, List, Search, ChevronLeft, ChevronRight,
  Ship, User, CalendarDays,
  X, Plus, Clock,
  Droplets, Edit2, Trash2, RefreshCw,
  Compass, MapPin, CalendarOff
} from 'lucide-react';
import {
  Button, Input, Badge, EmptyState,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell
} from '@/components/ui';
import { io } from 'socket.io-client';
import MarinaAgendamentoModal from './MarinaAgendamentoModal';
import PlanoNavegacaoModal from './PlanoNavegacaoModal';
import RemoverFilaConfirmModal from './RemoverFilaConfirmModal';
import { boatDB, clientDB, reservationDB } from '../db';
import { useMarinaClosedDates, formatClosedDateBR } from '../hooks/useMarinaClosedDates';
import {
  EMPTY_MARINA_FINANCIAL_BLOCKS,
  fetchMarinaFinancialBlocks,
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
} from '../utils/marinaFinancialStatus';
import { FinancialStatusBadge } from './shared/FinancialStatusBadge';

type ViewMode = 'calendar' | 'list';

export default function MarinaAgendamentosView() {
  const [viewMode, setViewMode] = useState<ViewMode>(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'calendar'));
  const [currentDate, setCurrentDate] = useState(() => new Date());

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('todos');
  const [selectedOrigem, setSelectedOrigem] = useState<string>('todas');
  const [selectedDateStr, setSelectedDateStr] = useState<string>('');

  // Data
  const [reservas, setReservas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [boatBlocks, setBoatBlocks] = useState<MarinaFinancialBlocksMap>(EMPTY_MARINA_FINANCIAL_BLOCKS);

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [initialDateForModal, setInitialDateForModal] = useState<string | undefined>(undefined);
  const [selectedPlanoReserva, setSelectedPlanoReserva] = useState<any | null>(null);
  const [removingItem, setRemovingItem] = useState<any | null>(null);

  // Day Drawer in Calendar view
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
  const { getClosedDate } = useMarinaClosedDates();

  const fetchBoatBlocks = async (forceRefresh = false) => {
    const result = await fetchMarinaFinancialBlocks(forceRefresh);
    if (result) {
      setBoatBlocks(result);
    }
  };

  const getReservaFinStatus = (r: any) => {
    if (!r || r.status === 'cancelado') return null;
    const client = r.clienteId ? clientDB.getById(r.clienteId) : undefined;
    return getReservationFinancialStatus({
      reserva: r,
      client,
      boatBlocks,
    });
  };

  const fetchAgendamentos = async (showLoadingAnimation = true) => {
    if (showLoadingAnimation) setLoading(true);
    fetchBoatBlocks();
    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/marina/agendamentos', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setReservas(data);
      } else {
        // Fallback to local DB if endpoint unavailable
        setReservas(reservationDB.getAll() || []);
      }
    } catch (e) {
      setReservas(reservationDB.getAll() || []);
    } finally {
      if (showLoadingAnimation) {
        setTimeout(() => {
          setLoading(false);
        }, 400);
      } else {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchAgendamentos();

    const token = localStorage.getItem('admin_token');
    if (!token) return;

    const socket = io(window.location.origin, {
      auth: { token },
      transports: ['polling', 'websocket']
    });

    socket.on('marina_update', () => {
      fetchAgendamentos(false);
    });

    socket.on('finance_updated', () => {
      void fetchBoatBlocks(true);
    });

    const handleFinWindow = () => void fetchBoatBlocks(true);
    window.addEventListener('finance_updated', handleFinWindow);

    return () => {
      window.removeEventListener('finance_updated', handleFinWindow);
      socket.disconnect();
    };
  }, []);

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth(); // 0-indexed

  const nextMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth + 1, 1));
    setSelectedDayDate(null);
  };
  const prevMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth - 1, 1));
    setSelectedDayDate(null);
  };

  const monthName = currentDate.toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
  const capitalizedMonthName = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  // Filtered reservations
  const filteredReservas = useMemo(() => {
    return reservas.filter(r => {
      if (selectedDateStr && r.data !== selectedDateStr) return false;

      if (selectedStatus !== 'todos' && r.status !== selectedStatus) return false;

      if (selectedOrigem !== 'todas') {
        if (selectedOrigem === 'cota' && r.origem && r.origem !== 'cota') return false;
        if (selectedOrigem !== 'cota' && r.origem !== selectedOrigem) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const bNome = (r.embarcacaoNome || r.modeloAvulso || '').toLowerCase();
        const cNome = (r.clienteNome || r.nomeAvulso || '').toLowerCase();
        const vaga = (r.embarcacaoVaga || '').toLowerCase();
        if (!bNome.includes(q) && !cNome.includes(q) && !vaga.includes(q)) return false;
      }

      return true;
    }).sort((a, b) => {
      const cmpData = b.data.localeCompare(a.data);
      if (cmpData !== 0) return cmpData;
      const horaA = a.previsaoSaida || a.horaSaida || '99:99';
      const horaB = b.previsaoSaida || b.horaSaida || '99:99';
      return horaA.localeCompare(horaB);
    });
  }, [reservas, selectedDateStr, selectedStatus, selectedOrigem, searchQuery]);

  // Calendar matrix calculation
  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay(); // 0 = Sun
    const daysInCurrentMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();

    const days: Array<{
      day: number;
      dateStr: string;
      isCurrentMonth: boolean;
      reservasCount: number;
      reservas: any[];
    }> = [];

    // Prev month padding
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const m = currentMonth === 0 ? 12 : currentMonth;
      const y = currentMonth === 0 ? currentYear - 1 : currentYear;
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        day: d,
        dateStr,
        isCurrentMonth: false,
        reservasCount: 0,
        reservas: []
      });
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayReservas = reservas.filter(r => r.data === dateStr && r.status !== 'cancelado');
      days.push({
        day: d,
        dateStr,
        isCurrentMonth: true,
        reservasCount: dayReservas.length,
        reservas: dayReservas
      });
    }

    // Next month padding to fill 35 or 42 grid cells
    const remaining = (7 - (days.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const m = currentMonth === 11 ? 1 : currentMonth + 2;
      const y = currentMonth === 11 ? currentYear + 1 : currentYear;
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        day: d,
        dateStr,
        isCurrentMonth: false,
        reservasCount: 0,
        reservas: []
      });
    }

    return days;
  }, [currentYear, currentMonth, reservas]);

  const selectedDayInfo = useMemo(() => {
    if (!selectedDayDate) return null;
    const dayReservas = reservas
      .filter(r => r.data === selectedDayDate && r.status !== 'cancelado')
      .sort((a, b) => {
        const horaA = a.previsaoSaida || a.horaSaida || '99:99';
        const horaB = b.previsaoSaida || b.horaSaida || '99:99';
        return horaA.localeCompare(horaB);
      });
    return { dayStr: selectedDayDate, reservas: dayReservas };
  }, [selectedDayDate, reservas]);

  const todayStr = new Date().toISOString().split('T')[0];

  const handleConfirmCancelAgendamento = async (reserva: any) => {
    const token = localStorage.getItem('admin_token');
    const res = await fetch(`/api/marina/agendamentos/${reserva.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao cancelar agendamento.');
    }
    setReservas(prev => prev.map(r => (r.id === reserva.id ? { ...r, status: 'cancelado' } : r)));
    if (selectedPlanoReserva?.id === reserva.id) setSelectedPlanoReserva(null);
  };

  const handleConfirmDeletePermanentAgendamento = async (reserva: any) => {
    const token = localStorage.getItem('admin_token');
    const res = await fetch(`/api/marina/agendamentos/${reserva.id}?permanent=true`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao excluir agendamento.');
    }
    setReservas(prev => prev.filter(r => r.id !== reserva.id));
    if (selectedPlanoReserva?.id === reserva.id) setSelectedPlanoReserva(null);
  };

  const handleCancelAgendamento = (reserva: any) => {
    setRemovingItem(reserva);
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-4 rounded-2xl border border-border shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-black text-foreground tracking-tight">
              Agendamentos da Marina & Descidas
            </h1>
            {loading ? (
              <Badge variant="outline" className="text-[10px] font-bold bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 inline-flex items-center gap-1.5 animate-pulse">
                <RefreshCw className="w-2.5 h-2.5 animate-spin text-sky-600 dark:text-sky-400" />
                <span>Carregando...</span>
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] font-extrabold bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                {filteredReservas.length} {filteredReservas.length === 1 ? 'registro' : 'registros'}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Gestão de descidas programadas para embarcações da marina e visitantes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Refresh Button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchAgendamentos(true)}
            disabled={loading}
            title="Atualizar agendamentos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-primary' : 'text-muted-foreground'}`} />
            <span className="hidden sm:inline">Sincronizar</span>
          </Button>

          {/* View Mode Toggle */}
          <div className="flex bg-muted p-1 rounded-xl border border-border">
            <Button
              type="button"
              variant={viewMode === 'calendar' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setViewMode('calendar')}
              className={viewMode === 'calendar' ? 'bg-card text-foreground shadow-xs border-border/80' : 'text-muted-foreground'}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Calendário</span>
            </Button>
            <Button
              type="button"
              variant={viewMode === 'list' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setViewMode('list')}
              className={viewMode === 'list' ? 'bg-card text-foreground shadow-xs border-border/80' : 'text-muted-foreground'}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </Button>
          </div>

          {/* New Booking Button */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingItem(null);
              setInitialDateForModal(undefined);
              setIsModalOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            <span>Novo Agendamento</span>
          </Button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-2 bg-card p-3 rounded-2xl border border-border shadow-xs">
        {/* Search Input */}
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            placeholder="Buscar por barco, vaga ou cliente..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 pr-8 text-xs font-medium bg-muted/40 focus-visible:bg-card"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Origem Filter */}
        <Select value={selectedOrigem} onValueChange={setSelectedOrigem}>
          <SelectTrigger className="sm:w-52 bg-muted/40">
            <SelectValue placeholder="Origem: Todas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Origem: Todas</SelectItem>
            <SelectItem value="marina">Embarcações da Marina</SelectItem>
            <SelectItem value="avulso">Visitantes Avulsos</SelectItem>
            <SelectItem value="cota">Cotistas da Vale</SelectItem>
            <SelectItem value="passeios_vale">Passeios do Vale</SelectItem>
          </SelectContent>
        </Select>

        {/* Status Filter */}
        <Select value={selectedStatus} onValueChange={setSelectedStatus}>
          <SelectTrigger className="sm:w-44 bg-muted/40">
            <SelectValue placeholder="Status: Todos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Status: Todos</SelectItem>
            <SelectItem value="agendado">Agendados</SelectItem>
            <SelectItem value="confirmado">Confirmados</SelectItem>
            <SelectItem value="cancelado">Cancelados</SelectItem>
          </SelectContent>
        </Select>

        {/* Clear Date Filter Button if active */}
        {selectedDateStr && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSelectedDateStr('')}
            className="bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 dark:hover:bg-sky-500/25"
          >
            <span>Data: {selectedDateStr.split('-').reverse().join('/')}</span>
            <X className="w-3.5 h-3.5 ml-1" />
          </Button>
        )}
      </div>

      {/* MAIN CONTENT: SKELETON / LOADING ANIMATION OR ACTUAL CONTENT */}
      {loading ? (
        viewMode === 'calendar' ? (
          /* CALENDAR SKELETON WITH FLOATING NAUTICAL LOADER */
          <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden relative">
            {/* Calendar Month Navigation Skeleton */}
            <div className="flex items-center justify-between p-4 border-b border-border bg-card">
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-sky-100/80 dark:bg-sky-500/20 animate-pulse flex items-center justify-center">
                  <CalendarDays className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-pulse" />
                </div>
                <div className="h-4 w-36 bg-muted rounded-md animate-pulse" />
              </div>
              <div className="flex items-center gap-1">
                <div className="h-7 w-7 rounded-lg bg-muted animate-pulse" />
                <div className="h-7 w-12 rounded-lg bg-muted animate-pulse" />
                <div className="h-7 w-7 rounded-lg bg-muted animate-pulse" />
              </div>
            </div>

            {/* Weekday headers */}
            <div className="grid grid-cols-7 border-b border-border bg-muted/50 text-center py-2.5">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, idx) => (
                <div
                  key={day}
                  className={`text-[11px] font-extrabold uppercase tracking-wider ${
                    idx === 0 || idx === 6 ? 'text-primary/70' : 'text-muted-foreground'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar Days Matrix Skeleton */}
            <div className="grid grid-cols-7 divide-x divide-y divide-border/70 relative min-h-[500px]">
              {Array.from({ length: 35 }).map((_, idx) => (
                <div
                  key={idx}
                  className="min-h-[95px] p-2 bg-card flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="w-5 h-5 rounded-full bg-muted animate-pulse"
                      style={{ animationDelay: `${(idx % 7) * 50}ms` }}
                    />
                    {idx % 4 === 1 && (
                      <div
                        className="w-12 h-3.5 rounded-full bg-muted animate-pulse"
                        style={{ animationDelay: `${(idx % 5) * 70}ms` }}
                      />
                    )}
                  </div>

                  <div className="space-y-1.5 mt-2">
                    {idx % 3 === 0 ? (
                      <>
                        <div
                          className="h-3.5 w-full rounded-md bg-muted animate-pulse"
                          style={{ animationDelay: `${(idx % 7) * 60}ms` }}
                        />
                        <div
                          className="h-3.5 w-3/4 rounded-md bg-muted/70 animate-pulse"
                          style={{ animationDelay: `${(idx % 7) * 80}ms` }}
                        />
                      </>
                    ) : idx % 2 === 0 ? (
                      <div
                        className="h-3.5 w-4/5 rounded-md bg-muted animate-pulse"
                        style={{ animationDelay: `${(idx % 7) * 70}ms` }}
                      />
                    ) : null}
                  </div>
                </div>
              ))}

              {/* Central Floating Animated Glass Card */}
              <div className="absolute inset-0 bg-background/60 backdrop-blur-[2px] flex items-center justify-center p-4">
                <div className="bg-card/95 border border-border shadow-2xl rounded-3xl p-6 sm:p-8 flex flex-col items-center text-center max-w-sm mx-auto">
                  <div className="relative mb-4 flex items-center justify-center">
                    <div className="w-16 h-16 rounded-2xl bg-primary/15 animate-ping absolute" />
                    <div className="w-16 h-16 rounded-2xl bg-primary p-0.5 shadow-lg flex items-center justify-center">
                      <div className="w-full h-full bg-card/10 rounded-[14px] flex items-center justify-center">
                        <Ship className="w-8 h-8 text-primary-foreground animate-pulse" />
                      </div>
                    </div>
                    <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-card shadow-md border border-border flex items-center justify-center">
                      <RefreshCw className="w-3.5 h-3.5 text-primary animate-spin" />
                    </div>
                  </div>

                  <h3 className="text-sm font-black text-foreground tracking-tight">
                    Carregando Agendamentos da Marina
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1 font-medium leading-relaxed">
                    Sincronizando descidas programadas, planos de navegação e posições no píer...
                  </p>

                  <div className="w-48 h-1.5 bg-muted rounded-full overflow-hidden mt-4 relative">
                    <div className="h-full bg-primary rounded-full w-2/5 animate-pulse" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* LIST SKELETON */
          <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div className="h-4 w-40 bg-muted rounded animate-pulse" />
              <div className="h-4 w-20 bg-muted/70 rounded animate-pulse" />
            </div>
            <div className="divide-y divide-border/70">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-muted animate-pulse shrink-0" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-36 bg-muted rounded animate-pulse" />
                      <div className="h-3 w-24 bg-muted/70 rounded animate-pulse" />
                    </div>
                  </div>
                  <div className="h-3.5 w-28 bg-muted/70 rounded animate-pulse hidden sm:block" />
                  <div className="h-5 w-16 bg-muted rounded-full animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        )
      ) : viewMode === 'calendar' ? (
        <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
          {/* Calendar Month Navigation */}
          <div className="flex items-center justify-between p-4 border-b border-border">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays className="w-5 h-5 text-primary" />
              <h2 className="text-sm font-extrabold text-foreground">{capitalizedMonthName}</h2>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={prevMonth}
                title="Mês Anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setCurrentDate(new Date());
                  setSelectedDayDate(null);
                }}
              >
                Hoje
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={nextMonth}
                title="Próximo Mês"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Desktop Weekday headers + Days Grid */}
          <div className="hidden md:block overflow-x-auto subtle-scrollbar">
          <div className="min-w-[640px]">
          <div className="grid grid-cols-7 border-b border-border bg-muted/50 text-center">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, idx) => (
              <div
                key={day}
                className={`py-2 text-[11px] font-extrabold uppercase tracking-wider ${
                  idx === 0 || idx === 6 ? 'text-primary' : 'text-muted-foreground'
                }`}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 divide-x divide-y divide-border/70">
            {calendarDays.map((item, idx) => {
              const isToday = item.dateStr === todayStr;
              const isSelected = selectedDayInfo?.dayStr === item.dateStr;
              const closedInfo = getClosedDate(item.dateStr);

              return (
                <div
                  key={`${item.dateStr}-${idx}`}
                  title={closedInfo ? `Marina fechada: ${closedInfo.motivo || 'Fechamento programado'}` : undefined}
                  onClick={() => {
                    if (item.isCurrentMonth) {
                      setSelectedDayDate(item.dateStr);
                    }
                  }}
                  className={`min-h-[95px] p-2 transition-all flex flex-col justify-between cursor-pointer relative group ${
                    !item.isCurrentMonth
                      ? closedInfo ? 'bg-rose-50/40 dark:bg-rose-500/5 opacity-50' : 'bg-muted/30 opacity-45'
                      : isSelected
                      ? closedInfo ? 'bg-rose-100/70 dark:bg-rose-500/20 ring-2 ring-inset ring-rose-500/40' : 'bg-sky-50/70 dark:bg-sky-500/15 ring-2 ring-inset ring-sky-500/40'
                      : closedInfo
                      ? 'bg-rose-50/70 dark:bg-rose-500/10 hover:bg-rose-100/60 dark:hover:bg-rose-500/20'
                      : 'hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-extrabold w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : isSelected
                          ? closedInfo ? 'text-rose-700 dark:text-rose-300 font-black' : 'text-sky-700 dark:text-sky-300 font-black'
                          : closedInfo ? 'text-rose-800 dark:text-rose-300' : 'text-foreground'
                      }`}
                    >
                      {item.day}
                    </span>

                    {item.reservasCount > 0 ? (
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                        {item.reservasCount} {item.reservasCount === 1 ? 'barco' : 'barcos'}
                      </span>
                    ) : closedInfo ? (
                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-rose-600 text-white uppercase tracking-tight">
                        MARINA FECHADA
                      </span>
                    ) : null}
                  </div>

                  {/* Closed indicator + Preview badges inside day box */}
                  <div className="space-y-1 mt-1 overflow-hidden">
                    {closedInfo && item.reservasCount > 0 && (
                      <div className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-rose-600 text-white uppercase truncate">
                        MARINA FECHADA{closedInfo.motivo ? ` • ${closedInfo.motivo}` : ''}
                      </div>
                    )}
                    {closedInfo && item.reservasCount === 0 && closedInfo.motivo && (
                      <div className="text-[10px] font-bold text-rose-800 dark:text-rose-300 truncate px-0.5">
                        {closedInfo.motivo}
                      </div>
                    )}
                    {item.reservas.slice(0, 2).map((res) => (
                      <div
                        key={res.id}
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded truncate flex items-center gap-1 ${
                          res.origem === 'avulso'
                            ? 'bg-amber-100 text-amber-900 border border-amber-200/70 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/30'
                            : res.origem === 'marina'
                            ? 'bg-sky-100 text-sky-900 border border-sky-200/70 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/30'
                            : 'bg-muted text-foreground'
                        }`}
                      >
                        <span className="truncate">{res.embarcacaoNome || res.modeloAvulso}</span>
                        {res.previsaoSaida && (
                          <span className="opacity-75 text-[9px] shrink-0 font-mono">
                            {res.previsaoSaida}
                          </span>
                        )}
                      </div>
                    ))}
                    {item.reservasCount > 2 && (
                      <span className="text-[9px] text-muted-foreground font-bold block pl-1">
                        +{item.reservasCount - 2} mais...
                      </span>
                    )}
                  </div>

                  {/* Add on hover shortcut */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingItem(null);
                      setInitialDateForModal(item.dateStr);
                      setIsModalOpen(true);
                    }}
                    className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-card border border-border text-muted-foreground hover:text-primary hover:border-primary/40 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow-xs cursor-pointer"
                    title="Novo agendamento neste dia"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
          </div>
          </div>

          {/* Mobile Compact Calendar Grid (Zero horizontal scroll, thumb-ready) */}
          <div className="md:hidden">
            <div className="grid grid-cols-7 border-b border-border bg-muted/50 text-center py-2">
              {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, idx) => (
                <div
                  key={idx}
                  className={`text-[11px] font-extrabold uppercase ${
                    idx === 0 || idx === 6 ? 'text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-border/70">
              {calendarDays.map((item, idx) => {
                const isToday = item.dateStr === todayStr;
                const isSelected = selectedDayInfo?.dayStr === item.dateStr;
                const closedInfo = getClosedDate(item.dateStr);

                return (
                  <button
                    type="button"
                    key={`m-${item.dateStr}-${idx}`}
                    onClick={() => {
                      if (item.isCurrentMonth) {
                        setSelectedDayDate(item.dateStr);
                      }
                    }}
                    className={`min-h-[54px] p-1 flex flex-col items-center justify-between transition-all cursor-pointer ${
                      !item.isCurrentMonth
                        ? 'bg-muted/30 opacity-40'
                        : isSelected
                          ? 'bg-sky-50 dark:bg-sky-500/20 ring-2 ring-inset ring-primary'
                          : closedInfo
                            ? 'bg-rose-50/70 dark:bg-rose-500/15'
                            : 'bg-card'
                    }`}
                  >
                    <span className={`text-xs font-extrabold w-6 h-6 rounded-full flex items-center justify-center ${
                      isToday
                        ? 'bg-primary text-primary-foreground'
                        : isSelected
                          ? 'text-primary'
                          : closedInfo ? 'text-rose-800 dark:text-rose-300' : 'text-foreground'
                    }`}>
                      {item.day}
                    </span>

                    {closedInfo ? (
                      <span className="px-1 py-0.5 rounded text-[8px] font-black bg-rose-600 text-white leading-none">
                        FECH
                      </span>
                    ) : item.reservasCount > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 leading-none">
                        {item.reservasCount}
                      </span>
                    ) : (
                      <span className="h-3" />
                    )}
                  </button>
                );
              })}
            </div>
            {!selectedDayInfo && (
              <div className="px-3 py-2 bg-muted/40 border-t border-border text-center text-[11px] font-medium text-muted-foreground">
                Toque em qualquer dia para visualizar ou agendar descidas
              </div>
            )}
          </div>

          {/* Selected Day Slide-down / Inspector Drawer */}
          {selectedDayInfo && (
            <div className="border-t border-border p-4 bg-muted/40 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                    Descidas Agendadas para {selectedDayInfo.dayStr.split('-').reverse().join('/')}
                  </h3>
                  <Badge variant="outline" className="text-xs font-bold bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/30">
                    {selectedDayInfo.reservas.length} {selectedDayInfo.reservas.length === 1 ? 'embarcação' : 'embarcações'}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setEditingItem(null);
                      setInitialDateForModal(selectedDayInfo.dayStr);
                      setIsModalOpen(true);
                    }}
                    className="text-primary"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agendar para este dia</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSelectedDayDate(null)}
                    aria-label="Fechar painel do dia"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {(() => {
                const dayClosed = getClosedDate(selectedDayInfo.dayStr);
                if (!dayClosed) return null;
                return (
                  <div className="mb-3 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-rose-900 dark:text-rose-200">
                    <CalendarOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <div>
                      <span className="font-extrabold uppercase tracking-wider text-[10px] text-rose-800 dark:text-rose-300 mr-2">
                        Marina Fechada ({formatClosedDateBR(dayClosed.data)})
                      </span>
                      <span className="text-rose-700 dark:text-rose-200/90 font-medium">
                        {dayClosed.motivo || 'Fechamento programado pelo administrador.'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {selectedDayInfo.reservas.length === 0 ? (
                <EmptyState
                  icon={<CalendarDays />}
                  title="Nenhuma embarcação agendada"
                  description="Não há descidas programadas para esta data."
                  className="py-6"
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {selectedDayInfo.reservas.map(res => (
                    <div
                      key={res.id}
                      className="bg-card p-3.5 rounded-xl border border-border shadow-xs space-y-2 relative"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="font-extrabold text-xs text-foreground">
                              {res.embarcacaoNome || res.modeloAvulso}
                            </h4>
                            {res.origem === 'passeios_vale' ? (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300 uppercase">
                                Passeios do Vale
                              </span>
                            ) : res.origem === 'avulso' ? (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 uppercase">
                                Avulso
                              </span>
                            ) : res.origem === 'marina' ? (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 uppercase">
                                Marina
                              </span>
                            ) : null}
                            {(() => {
                              const finStatus = getReservaFinStatus(res);
                              return <FinancialStatusBadge finStatus={finStatus} compact />;
                            })()}
                          </div>
                          {res.embarcacaoVaga && (
                            <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400">
                              Vaga: {res.embarcacaoVaga}
                            </span>
                          )}
                        </div>

                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                          res.status === 'confirmado'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : res.status === 'cancelado'
                            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        }`}>
                          {res.status === 'confirmado' ? 'Confirmado' : res.status === 'cancelado' ? 'Cancelado' : 'Agendado'}
                        </span>
                      </div>

                      <div className="text-[11px] text-muted-foreground space-y-1">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate text-foreground">{res.clienteNome || res.nomeAvulso}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Descida: <b className="text-foreground">{res.previsaoSaida || '09:00'}</b></span>
                          {res.previsaoChegada && <span>• Retorno: <b className="text-foreground">{res.previsaoChegada}</b></span>}
                        </div>
                        {res.destino && (
                          <div className="flex items-center gap-1 text-foreground font-medium truncate text-[11px]">
                            <MapPin className="w-3 h-3 shrink-0 text-muted-foreground" />
                            <span className="truncate">{res.destino}</span>
                            {res.pessoasABordo && <span className="text-muted-foreground font-normal">({res.pessoasABordo} pess.)</span>}
                          </div>
                        )}
                        {res.combustivelInicial && res.combustivelInicial !== 'descer_como_esta' && (
                          <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                            <Droplets className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {res.combustivelInicial === 'tanque_cheio' ? 'Completar Tanque' : `${res.litrosAbastecerPrevio}L prévios`}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Card actions */}
                      <div className="pt-2 border-t border-border flex items-center justify-between gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setSelectedPlanoReserva(res)}
                          title="Ver Plano de Navegação / Confirmação do Cliente"
                        >
                          <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                          <span>Plano</span>
                        </Button>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => {
                              setEditingItem(res);
                              setIsModalOpen(true);
                            }}
                            title="Editar"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleCancelAgendamento(res)}
                            className="hover:text-rose-600 dark:hover:text-rose-400"
                            title="Cancelar ou excluir agendamento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* LIST / TABLE VIEW (Desktop Table + Mobile Cards) */
        <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50 border-border text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Data & Horário</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Embarcação / Vaga</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Cliente / Contato</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Origem</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Posição Trator</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Combustível</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Status</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-medium text-foreground">
                {filteredReservas.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                      Nenhum agendamento encontrado com os filtros selecionados.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredReservas.map(res => {
                    const isToday = res.data === todayStr;

                    return (
                      <TableRow key={res.id} className="hover:bg-muted/40 border-border/70">
                        {/* Data & Horário */}
                        <TableCell className="py-3 px-4">
                          <div className="flex flex-col">
                            <span className={`font-bold ${isToday ? 'text-primary' : 'text-foreground'}`}>
                              {res.data.split('-').reverse().join('/')}
                            </span>
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1 font-mono">
                              <Clock className="w-3 h-3" />
                              {res.previsaoSaida || '09:00'}
                            </span>
                          </div>
                        </TableCell>

                        {/* Embarcação & Vaga */}
                        <TableCell className="py-3 px-4">
                          <div className="flex flex-col">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-extrabold text-foreground">
                                {res.embarcacaoNome || res.modeloAvulso}
                              </span>
                              {(() => {
                                const finStatus = getReservaFinStatus(res);
                                return <FinancialStatusBadge finStatus={finStatus} compact />;
                              })()}
                            </div>
                            {res.embarcacaoVaga ? (
                              <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400">
                                Vaga {res.embarcacaoVaga}
                              </span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground capitalize">
                                {res.embarcacaoTipo || 'Lancha'}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Cliente / Contato */}
                        <TableCell className="py-3 px-4">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground truncate max-w-[150px]">
                              {res.clienteNome || res.nomeAvulso}
                            </span>
                            {res.clienteTelefone && (
                              <span className="text-[10px] text-muted-foreground">
                                {res.clienteTelefone}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Origem */}
                        <TableCell className="py-3 px-4">
                          {res.origem === 'passeios_vale' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30">
                              Passeios do Vale
                            </span>
                          ) : res.origem === 'avulso' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                              Avulso
                            </span>
                          ) : res.origem === 'marina' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                              Marina
                            </span>
                          ) : (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                              Vale Cota
                            </span>
                          )}
                        </TableCell>

                        {/* Posição Trator */}
                        <TableCell className="py-3 px-4">
                          {res.posicaoFila ? (
                            <span className="text-xs font-black font-mono px-2 py-0.5 rounded-md bg-muted text-foreground border border-border">
                              #{res.posicaoFila}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-[11px]">-</span>
                          )}
                        </TableCell>

                        {/* Combustível */}
                        <TableCell className="py-3 px-4">
                          {res.combustivelInicial === 'tanque_cheio' ? (
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 px-2 py-0.5 rounded flex items-center gap-1 w-max">
                              <Droplets className="w-3 h-3" /> Tanque Cheio
                            </span>
                          ) : res.litrosAbastecerPrevio ? (
                            <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 px-2 py-0.5 rounded flex items-center gap-1 w-max">
                              <Droplets className="w-3 h-3" /> {res.litrosAbastecerPrevio}L
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-[11px]">Nível Atual</span>
                          )}
                        </TableCell>

                        {/* Status */}
                        <TableCell className="py-3 px-4">
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                            res.status === 'confirmado'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : res.status === 'cancelado'
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                          }`}>
                            {res.status === 'confirmado' ? 'Confirmado' : res.status === 'cancelado' ? 'Cancelado' : 'Agendado'}
                          </span>
                        </TableCell>

                        {/* Actions */}
                        <TableCell className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setSelectedPlanoReserva(res)}
                              title="Ver Plano de Navegação / Confirmação do Cliente"
                            >
                              <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => {
                                setEditingItem(res);
                                setIsModalOpen(true);
                              }}
                              title="Editar Agendamento"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleCancelAgendamento(res)}
                              className="hover:text-rose-600 dark:hover:text-rose-400"
                              title="Cancelar ou excluir agendamento"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Operational Cards */}
          <div className="md:hidden divide-y divide-border/70">
            {filteredReservas.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-muted-foreground">
                Nenhum agendamento encontrado com os filtros selecionados.
              </div>
            ) : (
              filteredReservas.map(res => {
                const isToday = res.data === todayStr;

                return (
                  <div key={res.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`text-xs font-extrabold ${isToday ? 'text-primary' : 'text-foreground'}`}>
                            {res.data.split('-').reverse().join('/')}
                          </span>
                          <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-0.5">
                            <Clock className="w-3 h-3" />
                            {res.previsaoSaida || '09:00'}
                          </span>
                          {res.posicaoFila && (
                            <span className="text-[10px] font-black font-mono px-1.5 py-0.5 rounded bg-muted text-foreground border border-border">
                              Trator #{res.posicaoFila}
                            </span>
                          )}
                        </div>
                        <h4 className="font-extrabold text-sm text-foreground mt-1 truncate">
                          {res.embarcacaoNome || res.modeloAvulso}
                          {res.embarcacaoVaga && (
                            <span className="ml-1.5 text-xs font-bold text-sky-600 dark:text-sky-400">• Vaga {res.embarcacaoVaga}</span>
                          )}
                        </h4>
                        <p className="text-xs font-medium text-muted-foreground truncate">
                          {res.clienteNome || res.nomeAvulso}
                          {res.clienteTelefone ? ` • ${res.clienteTelefone}` : ''}
                        </p>
                        {(() => {
                          const finStatus = getReservaFinStatus(res);
                          if (!finStatus || finStatus.status === 'nao_aplicavel') return null;
                          return (
                            <div className="mt-1">
                              <FinancialStatusBadge finStatus={finStatus} compact />
                            </div>
                          );
                        })()}
                      </div>

                      <span className={`shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                        res.status === 'confirmado'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                          : res.status === 'cancelado'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      }`}>
                        {res.status === 'confirmado' ? 'Confirmado' : res.status === 'cancelado' ? 'Cancelado' : 'Agendado'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                          res.origem === 'passeios_vale'
                            ? 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30'
                            : res.origem === 'avulso'
                            ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                            : res.origem === 'marina'
                            ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
                            : 'bg-muted text-muted-foreground border-border'
                        }`}>
                          {res.origem === 'passeios_vale' ? 'Passeios' : res.origem === 'avulso' ? 'Avulso' : res.origem === 'marina' ? 'Marina' : 'Vale Cota'}
                        </span>
                        {res.combustivelInicial === 'tanque_cheio' ? (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 px-2 py-0.5 rounded inline-flex items-center gap-1">
                            <Droplets className="w-3 h-3" /> Tanque Cheio
                          </span>
                        ) : res.litrosAbastecerPrevio ? (
                          <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 px-2 py-0.5 rounded inline-flex items-center gap-1">
                            <Droplets className="w-3 h-3" /> {res.litrosAbastecerPrevio}L
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => setSelectedPlanoReserva(res)}
                          className="text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                          title="Plano de Navegação"
                        >
                          <Compass className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => {
                            setEditingItem(res);
                            setIsModalOpen(true);
                          }}
                          className="text-sky-700 bg-sky-50 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30"
                          title="Editar"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => handleCancelAgendamento(res)}
                          className="text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
                          title="Cancelar ou excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Booking Modal */}
      <MarinaAgendamentoModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={() => fetchAgendamentos()}
        editingAgendamento={editingItem}
        initialDate={initialDateForModal}
      />

      {/* Plano de Navegação Modal */}
      {selectedPlanoReserva && (
        <PlanoNavegacaoModal
          isOpen={!!selectedPlanoReserva}
          onClose={() => setSelectedPlanoReserva(null)}
          reservation={selectedPlanoReserva}
          boat={boatDB.getById(selectedPlanoReserva.embarcacaoId)}
          client={clientDB.getById(selectedPlanoReserva.clienteId)}
          onEdit={(res) => {
            setSelectedPlanoReserva(null);
            setEditingItem(res);
            setIsModalOpen(true);
          }}
          onDelete={(res) => {
            setSelectedPlanoReserva(null);
            setRemovingItem(res);
          }}
        />
      )}

      {/* Modal de Confirmação para Cancelar ou Excluir */}
      <RemoverFilaConfirmModal
        isOpen={!!removingItem}
        reservation={removingItem}
        boatTitle={removingItem ? (removingItem.embarcacaoNome || removingItem.modeloAvulso || boatDB.getById(removingItem.embarcacaoId)?.nome || 'Embarcação') : ''}
        clientTitle={removingItem ? (removingItem.clienteNome || removingItem.nomeAvulso || clientDB.getById(removingItem.clienteId)?.nome || 'Cliente') : ''}
        onClose={() => setRemovingItem(null)}
        onConfirmCancel={handleConfirmCancelAgendamento}
        onConfirmDeletePermanent={handleConfirmDeletePermanentAgendamento}
      />
    </div>
  );
}
