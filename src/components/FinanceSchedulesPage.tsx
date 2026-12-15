import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, List, Search, ChevronLeft, ChevronRight,
  CheckCircle2, XCircle, Clock, Ship, User, CalendarDays, X
} from 'lucide-react';
import { JetSkiIcon } from './icons/JetSkiIcon';
import { reservationDB, boatDB, clientDB } from '../db';
import { Embarcacao, Cliente, Reserva } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import {
  PageHeader,
  KpiCard,
  Card,
  CardContent,
  Button,
  Badge,
  Input,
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
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  EmptyState,
} from '@/components/ui';
import { cn } from '@/lib/utils';

type ViewMode = 'calendar' | 'list';

export default function FinanceSchedulesPage() {
  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [currentDate, setCurrentDate] = useState(() => new Date());

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBoatId, setSelectedBoatId] = useState<string>('todos');
  const [selectedStatus, setSelectedStatus] = useState<string>('todos');
  const [selectedDateStr, setSelectedDateStr] = useState<string>('');

  // DB Data
  const [reservations, setReservations] = useState<Reserva[]>([]);
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);

  // Detailed day drawer
  const [selectedDayReservations, setSelectedDayReservations] = useState<{
    day: number;
    reservas: Reserva[];
  } | null>(null);

  useEffect(() => {
    setReservations(reservationDB.getAll());
    setBoats(boatDB.getAll());
    setClients(clientDB.getAll());
  }, []);

  const getClientName = (id: string) => clients.find(c => c.id === id)?.nome || 'Cliente não encontrado';
  const getBoatName = (id: string) => {
    const b = boats.find(b => b.id === id);
    return b ? getBoatCode(b) : 'Embarcação não encontrada';
  };

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();

  const nextMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth + 1, 1));
    setSelectedDayReservations(null);
    setSelectedDateStr('');
  };
  const prevMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth - 1, 1));
    setSelectedDayReservations(null);
    setSelectedDateStr('');
  };

  const monthName = currentDate.toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
  const capitalizedMonthName = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  const filteredReservations = useMemo(() => {
    return reservations.filter(r => {
      if (selectedDateStr) {
        if (r.data !== selectedDateStr) return false;
      } else {
        const rDate = new Date(r.data + 'T00:00:00');
        if (rDate.getFullYear() !== currentYear || rDate.getMonth() !== currentMonth) return false;
      }

      if (selectedStatus !== 'todos' && r.status !== selectedStatus) return false;
      if (selectedBoatId !== 'todos' && r.embarcacaoId !== selectedBoatId) return false;

      if (searchQuery) {
        const clientName = getClientName(r.clienteId).toLowerCase();
        if (!clientName.includes(searchQuery.toLowerCase())) return false;
      }

      return true;
    });
  }, [reservations, currentYear, currentMonth, selectedStatus, selectedBoatId, searchQuery, selectedDateStr, clients]);

  const stats = useMemo(() => {
    let total = 0;
    let confirmed = 0;
    let cancelled = 0;
    let pending = 0;

    filteredReservations.forEach(r => {
      total++;
      if (r.status === 'confirmado') confirmed++;
      else if (r.status === 'cancelado') cancelled++;
      else pending++;
    });

    return { total, confirmed, cancelled, pending };
  }, [filteredReservations]);

  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();

  const calendarDays = useMemo(() => {
    const days: { day: number | null; reservas: Reserva[] }[] = [];

    for (let i = 0; i < firstDayIndex; i++) {
      days.push({ day: null, reservas: [] });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const formattedDate = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayReservas = filteredReservations.filter(r => r.data === formattedDate);
      days.push({ day, reservas: dayReservas });
    }

    return days;
  }, [firstDayIndex, daysInMonth, filteredReservations, currentYear, currentMonth]);

  const weekDays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  const getStatusVariant = (status: string): 'success' | 'destructive' | 'warning' => {
    switch (status) {
      case 'confirmado':
        return 'success';
      case 'cancelado':
        return 'destructive';
      default:
        return 'warning';
    }
  };

  const getPeriodLabel = (period: string) => {
    switch (period) {
      case 'dia_inteiro': return 'Dia Inteiro';
      case 'manha': return 'Manhã';
      case 'tarde': return 'Tarde';
      default: return period;
    }
  };

  return (
    <div className="h-full flex flex-col space-y-6">
      <Card>
        <CardContent className="p-5 sm:p-6">
          <PageHeader
            title={
              <span className="flex items-center gap-2.5">
                <span className="w-9 h-9 bg-emerald-600 text-white rounded-xl flex items-center justify-center shadow-xs shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </span>
                <span>Consulta de Agendamentos</span>
              </span>
            }
            subtitle="Histórico e agenda de reservas da marina para controle financeiro"
            actions={
              <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)}>
                <TabsList>
                  <TabsTrigger value="calendar" className="gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    Calendário
                  </TabsTrigger>
                  <TabsTrigger value="list" className="gap-1.5">
                    <List className="w-3.5 h-3.5" />
                    Lista
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            }
          />
        </CardContent>
      </Card>

      {/* Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard
          label="Reservas no Mês"
          value={stats.total}
          sublabel="Total de Saídas"
          icon={<CalendarDays />}
          iconTone="neutral"
        />
        <KpiCard
          label="Confirmadas"
          value={stats.confirmed}
          icon={<CheckCircle2 />}
          iconTone="success"
        />
        <KpiCard
          label="Pendentes"
          value={stats.pending}
          sublabel="Agendadas / Outros"
          icon={<Clock />}
          iconTone="warning"
        />
        <KpiCard
          label="Canceladas"
          value={stats.cancelled}
          icon={<XCircle />}
          iconTone="destructive"
        />
      </div>

      {/* Main filters box */}
      <Card>
        <CardContent className="p-4 sm:p-5 flex flex-wrap items-center gap-3 sm:gap-4">
          {/* Month Selector */}
          <div className="flex items-center gap-1 border border-border rounded-xl p-1 bg-muted/50 shrink-0">
            <Button type="button" variant="ghost" size="icon-sm" onClick={prevMonth} title="Mês anterior">
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <span className="text-xs font-bold text-foreground px-3 min-w-[130px] text-center">
              {capitalizedMonthName}
            </span>
            <Button type="button" variant="ghost" size="icon-sm" onClick={nextMonth} title="Próximo mês">
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {/* Client Search */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar por cliente..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {/* Boat Filter */}
          <div className="min-w-[175px]">
            <Select value={selectedBoatId} onValueChange={setSelectedBoatId}>
              <SelectTrigger>
                <SelectValue placeholder="Todas Embarcações" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas Embarcações</SelectItem>
                {boats.map(boat => (
                  <SelectItem key={boat.id} value={boat.id}>
                    {getBoatCode(boat)} ({boat.tipo === 'jet' ? 'Jet' : 'Lancha'})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Status Filter */}
          <div className="min-w-[160px]">
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger>
                <SelectValue placeholder="Todos Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos Status</SelectItem>
                <SelectItem value="confirmado">Confirmado</SelectItem>
                <SelectItem value="agendado">Agendado</SelectItem>
                <SelectItem value="cancelado">Cancelado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Date Filter */}
          <div className="relative min-w-[170px]">
            <Input
              type="date"
              value={selectedDateStr}
              onChange={e => {
                setSelectedDateStr(e.target.value);
                if (e.target.value) {
                  const pickedDate = new Date(e.target.value + 'T00:00:00');
                  setCurrentDate(pickedDate);
                }
              }}
              className={selectedDateStr ? 'pr-9' : ''}
            />
            {selectedDateStr && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setSelectedDateStr('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2"
                title="Limpar filtro de data"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Content Layouts */}
      <div className="flex-1">
        {viewMode === 'calendar' && (
          <Card className="overflow-hidden">
            <div className="grid grid-cols-7 border-b border-border bg-muted/50 shrink-0 text-center font-bold text-xs text-muted-foreground py-2.5 sm:py-3.5">
              {weekDays.map(day => (
                <div key={day} className="font-semibold text-[11px] sm:text-xs">
                  <span className="sm:hidden">{day.charAt(0)}</span>
                  <span className="hidden sm:inline">{day}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 md:min-h-[480px] bg-border gap-px">
              {calendarDays.map((cell, idx) => {
                const isCurrentMonthDay = cell.day !== null;
                const hasReservas = cell.reservas.length > 0;
                const isDaySelected = selectedDayReservations?.day === cell.day && isCurrentMonthDay;
                const confirmedCount = cell.reservas.filter(r => r.status === 'confirmado').length;
                const canceledCount = cell.reservas.filter(r => r.status === 'cancelado').length;
                const pendingCount = cell.reservas.length - confirmedCount - canceledCount;

                return (
                  <div
                    key={idx}
                    onClick={() => isCurrentMonthDay && hasReservas && setSelectedDayReservations({ day: cell.day!, reservas: cell.reservas })}
                    className={cn(
                      'p-1.5 sm:p-3 flex flex-col justify-between relative group select-none min-h-[54px] md:min-h-[90px] transition-all',
                      isDaySelected
                        ? 'bg-accent ring-2 ring-inset ring-primary'
                        : isCurrentMonthDay
                          ? hasReservas
                            ? 'bg-card cursor-pointer hover:bg-muted/40'
                            : 'bg-card cursor-default'
                          : 'bg-muted/30'
                    )}
                  >
                    {isCurrentMonthDay && (
                      <span className={cn('text-xs font-bold', hasReservas ? 'text-foreground font-black' : 'text-muted-foreground')}>
                        {cell.day}
                      </span>
                    )}

                    {/* Mobile readable dots + count */}
                    {isCurrentMonthDay && hasReservas && (
                      <div className="md:hidden flex items-center justify-center gap-0.5 mt-1">
                        {confirmedCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                        {pendingCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                        {canceledCount > 0 && confirmedCount === 0 && pendingCount === 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                        )}
                        <span className="text-[10px] font-black text-foreground ml-0.5">{cell.reservas.length}</span>
                      </div>
                    )}

                    {/* Desktop Bookings inside cell */}
                    {isCurrentMonthDay && hasReservas && (
                      <div className="hidden md:block mt-2 space-y-1 flex-1 overflow-hidden max-h-[70px]">
                        {cell.reservas.slice(0, 3).map((reserva, rIdx) => {
                          const boatName = getBoatName(reserva.embarcacaoId);
                          let dotColor = 'bg-amber-500';
                          if (reserva.status === 'confirmado') dotColor = 'bg-emerald-500';
                          else if (reserva.status === 'cancelado') dotColor = 'bg-rose-500';

                          return (
                            <div
                              key={rIdx}
                              className="flex items-center gap-1.5 text-[9px] font-semibold text-foreground/80 bg-muted/60 px-1.5 py-0.5 rounded border border-border/70 truncate"
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`} />
                              <span className="truncate">{boatName} - {getClientName(reserva.clienteId).split(' ')[0]}</span>
                            </div>
                          );
                        })}
                        {cell.reservas.length > 3 && (
                          <div className="text-[8px] font-bold text-muted-foreground pl-1">
                            + {cell.reservas.length - 3} reservas
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* Selected Day Sheet Drawer */}
        <Sheet
          open={Boolean(selectedDayReservations)}
          onOpenChange={(open) => {
            if (!open) setSelectedDayReservations(null);
          }}
        >
          <SheetContent side="right" className="w-full sm:max-w-md p-0 gap-0">
            <SheetHeader>
              <SheetTitle>Reservas do dia {selectedDayReservations?.day}</SheetTitle>
              <SheetDescription>{capitalizedMonthName}</SheetDescription>
            </SheetHeader>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 subtle-scrollbar">
              {selectedDayReservations?.reservas.map((res, idx) => {
                const client = clients.find(c => c.id === res.clienteId);
                const boat = boats.find(b => b.id === res.embarcacaoId);

                return (
                  <div
                    key={idx}
                    className="border border-border rounded-xl p-3.5 sm:p-4 bg-muted/30 hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex justify-between items-start gap-2 mb-2">
                      <Badge variant={getStatusVariant(res.status)} className="uppercase text-[10px]">
                        {res.status}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {getPeriodLabel(res.periodo)}
                      </Badge>
                    </div>

                    <div className="space-y-2 mt-2.5">
                      <div className="flex items-center gap-2 text-xs text-foreground">
                        {boat?.tipo === 'jet' ? (
                          <JetSkiIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        ) : (
                          <Ship className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        )}
                        <span className="font-bold">{getBoatCode(boat)}</span>
                        <span className="text-muted-foreground">({boat?.tipo === 'jet' ? 'Jet' : 'Lancha'})</span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-foreground">
                        <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="font-bold">{client?.nome || 'N/A'}</span>
                      </div>

                      {client?.telefone && (
                        <p className="text-[10px] text-muted-foreground pl-5 font-mono">{client.telefone}</p>
                      )}
                    </div>

                    {res.observações && (
                      <div className="mt-3 pt-2.5 border-t border-border/70 text-[10px] text-muted-foreground leading-relaxed">
                        <span className="font-bold block uppercase mb-0.5">Observações:</span>
                        {res.observações}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>

        {/* LIST VIEW */}
        {viewMode === 'list' && (
          <Card className="overflow-hidden">
            {filteredReservations.length === 0 ? (
              <EmptyState
                icon={<CalendarDays />}
                title="Nenhum agendamento encontrado"
                description="Nenhum agendamento encontrado para os filtros selecionados."
                className="border-0 rounded-none"
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data</TableHead>
                        <TableHead>Embarcação</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Período</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Observações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredReservations.map((res, idx) => {
                        const rDate = new Date(res.data + 'T00:00:00');
                        const formattedDate = rDate.toLocaleDateString('pt-BR');

                        return (
                          <TableRow key={res.id || idx}>
                            <TableCell className="font-bold whitespace-nowrap">{formattedDate}</TableCell>
                            <TableCell className="whitespace-nowrap font-bold">{getBoatName(res.embarcacaoId)}</TableCell>
                            <TableCell className="font-semibold">{getClientName(res.clienteId)}</TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground font-medium">
                              {getPeriodLabel(res.periodo)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <Badge variant={getStatusVariant(res.status)} className="uppercase text-[10px]">
                                {res.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-xs truncate" title={res.observações}>
                              {res.observações || '-'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile Cards for List View */}
                <div className="md:hidden divide-y divide-border">
                  {filteredReservations.map((res, idx) => {
                    const rDate = new Date(res.data + 'T00:00:00');
                    const formattedDate = rDate.toLocaleDateString('pt-BR');

                    return (
                      <div key={res.id || idx} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-extrabold text-foreground">{formattedDate}</span>
                              <Badge variant="secondary" className="text-[10px]">
                                {getPeriodLabel(res.periodo)}
                              </Badge>
                            </div>
                            <p className="text-sm font-bold text-foreground mt-0.5 truncate">{getBoatName(res.embarcacaoId)}</p>
                            <p className="text-xs font-medium text-muted-foreground truncate">{getClientName(res.clienteId)}</p>
                          </div>
                          <Badge variant={getStatusVariant(res.status)} className="shrink-0 uppercase text-[10px]">
                            {res.status}
                          </Badge>
                        </div>
                        {res.observações && (
                          <p className="text-[11px] text-muted-foreground bg-muted/50 rounded-lg px-2.5 py-1.5">
                            {res.observações}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
