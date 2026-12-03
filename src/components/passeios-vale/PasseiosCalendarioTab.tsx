import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Edit2,
  List,
  MapPin,
  Plus,
  User,
  Users,
  X,
} from 'lucide-react';
import { PasseiosValeAgendamento, PasseiosValeEmbarcacao } from '../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getMarinaSyncBadge,
  getTodayBrasilia,
  STATUS_PASSEIO_META,
} from './passeiosValeUtils';

interface PasseiosCalendarioTabProps {
  agendamentos: PasseiosValeAgendamento[];
  embarcacoes: PasseiosValeEmbarcacao[];
  onNewAgendamento: (dateStr?: string, boatId?: string) => void;
  onEditAgendamento: (ag: PasseiosValeAgendamento) => void;
  onOpenPlano: (ag: PasseiosValeAgendamento) => void;
}

export default function PasseiosCalendarioTab({
  agendamentos,
  embarcacoes,
  onNewAgendamento,
  onEditAgendamento,
  onOpenPlano,
}: PasseiosCalendarioTabProps) {
  const todayStr = getTodayBrasilia();
  const [currentDate, setCurrentDate] = useState(() => new Date(`${todayStr}T12:00:00`));
  const [selectedBoatId, setSelectedBoatId] = useState<string>('todas');
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [selectedDay, setSelectedDay] = useState<string>(todayStr);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const monthTitle = useMemo(() => {
    const str = currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [currentDate]);

  const monthAgendamentos = useMemo(() => {
    return agendamentos
      .filter((a) => a.data.startsWith(monthPrefix))
      .filter((a) => selectedBoatId === 'todas' || a.embarcacaoId === selectedBoatId)
      .sort((a, b) => a.data.localeCompare(b.data) || a.horaInicio.localeCompare(b.horaInicio));
  }, [agendamentos, monthPrefix, selectedBoatId]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const cells: Array<{
      day: number;
      dateStr: string;
      inMonth: boolean;
      items: PasseiosValeAgendamento[];
    }> = [];

    for (let i = firstWeekday - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const m = month === 0 ? 12 : month;
      const y = month === 0 ? year - 1 : year;
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateStr, inMonth: false, items: [] });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const items = monthAgendamentos.filter((a) => a.data === dateStr);
      cells.push({ day: d, dateStr, inMonth: true, items });
    }

    while (cells.length % 7 !== 0) {
      const d = cells.length - (firstWeekday + daysInMonth) + 1;
      const m = month === 11 ? 1 : month + 2;
      const y = month === 11 ? year + 1 : year;
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateStr, inMonth: false, items: [] });
    }

    return cells;
  }, [year, month, monthAgendamentos]);

  const selectedDayItems = useMemo(
    () => monthAgendamentos.filter((a) => a.data === selectedDay),
    [monthAgendamentos, selectedDay]
  );

  return (
    <div className="space-y-4">
      {/* Header & View Mode */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Calendário por Embarcação
          </h1>
          <p className="text-xs text-slate-500">
            Visualize e agende horários individuais para cada embarcação da Passeios do Vale
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Calendário</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNewAgendamento(selectedDay, selectedBoatId !== 'todas' ? selectedBoatId : undefined)}
            className="h-9 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Passeio</span>
          </button>
        </div>
      </div>

      {/* Embarcação Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedBoatId('todas')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap transition-colors cursor-pointer ${
            selectedBoatId === 'todas'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Todas ({agendamentos.filter((a) => a.data.startsWith(monthPrefix) && a.status !== 'cancelado').length})
        </button>
        {embarcacoes.map((boat) => {
          const count = agendamentos.filter(
            (a) => a.data.startsWith(monthPrefix) && a.embarcacaoId === boat.id && a.status !== 'cancelado'
          ).length;
          const active = selectedBoatId === boat.id;
          return (
            <button
              key={boat.id}
              type="button"
              onClick={() => setSelectedBoatId(boat.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: boat.corCalendario || '#0f766e' }}
              />
              <span>{boat.nome}</span>
              <span className={`font-mono text-[11px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Month Navigator */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">{monthTitle}</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrentDate(new Date(`${todayStr}T12:00:00`));
                setSelectedDay(todayStr);
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {viewMode === 'calendar' ? (
          <>
            <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50 text-center">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d, idx) => (
                <div
                  key={d}
                  className={`py-2 text-[11px] font-bold uppercase tracking-wider ${
                    idx === 0 || idx === 6 ? 'text-teal-700' : 'text-slate-500'
                  }`}
                >
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {calendarCells.map((cell) => {
                const isToday = cell.dateStr === todayStr;
                const isSelected = cell.dateStr === selectedDay;
                const activeItems = cell.items.filter((i) => i.status !== 'cancelado');

                return (
                  <div
                    key={cell.dateStr}
                    onClick={() => cell.inMonth && setSelectedDay(cell.dateStr)}
                    className={`min-h-[76px] sm:min-h-[104px] p-1.5 transition-colors relative ${
                      !cell.inMonth
                        ? 'bg-slate-50/60 text-slate-300'
                        : isSelected
                        ? 'bg-teal-50/70 ring-1 ring-inset ring-teal-500 cursor-pointer'
                        : 'bg-white hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
                          isToday
                            ? 'bg-teal-700 text-white'
                            : cell.inMonth
                            ? 'text-slate-800'
                            : 'text-slate-300'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {activeItems.length > 0 && (
                        <span className="text-[10px] font-mono font-bold text-slate-500 sm:hidden">
                          {activeItems.length}
                        </span>
                      )}
                    </div>

                    {/* Mobile dots */}
                    <div className="flex flex-wrap gap-1 sm:hidden">
                      {activeItems.slice(0, 4).map((ag) => (
                        <span
                          key={ag.id}
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: ag.embarcacaoCor || '#0f766e' }}
                        />
                      ))}
                    </div>

                    {/* Desktop chips */}
                    <div className="hidden sm:block space-y-1">
                      {activeItems.slice(0, 3).map((ag) => (
                        <div
                          key={ag.id}
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-white truncate flex items-center justify-between gap-1"
                          style={{ backgroundColor: ag.embarcacaoCor || '#0f766e' }}
                          title={`${ag.horaInicio}–${ag.horaFim} ${ag.embarcacaoNome} · ${ag.clienteNome}`}
                        >
                          <span className="truncate">{ag.embarcacaoNome}</span>
                          <span className="font-mono opacity-90 shrink-0">{ag.horaInicio}</span>
                        </div>
                      ))}
                      {activeItems.length > 3 && (
                        <span className="text-[10px] font-bold text-slate-500 block pl-1">
                          +{activeItems.length - 3} mais
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Selected Day Drawer */}
            <div className="border-t border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Passeios em {formatDateBR(selectedDay)}
                  </h3>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">
                    {selectedDayItems.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNewAgendamento(selectedDay, selectedBoatId !== 'todas' ? selectedBoatId : undefined)}
                  className="text-xs font-bold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agendar em {formatDateBR(selectedDay)}</span>
                </button>
              </div>

              {selectedDayItems.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  Nenhum passeio agendado para esta data.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {selectedDayItems.map((ag) => {
                    const st = STATUS_PASSEIO_META[ag.status] || STATUS_PASSEIO_META.agendado;
                    const sync = getMarinaSyncBadge(ag);
                    return (
                      <div
                        key={ag.id}
                        className="bg-white rounded-xl border border-slate-200 p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: ag.embarcacaoCor || '#0f766e' }}
                            />
                            <span className="font-bold text-slate-900 truncate">{ag.embarcacaoNome}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.bg} ${st.text} ${st.border}`}>
                            {st.label}
                          </span>
                        </div>

                        <div className="space-y-1 text-slate-600">
                          <div className="flex items-center gap-1.5 font-mono font-bold text-slate-800">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{ag.horaInicio} – {ag.horaFim}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate font-semibold text-slate-800">{ag.clienteNome}</span>
                            <span className="text-slate-400 shrink-0">({ag.pessoasABordo} pess.)</span>
                          </div>
                          {ag.rotaNome && (
                            <div className="flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                              <span className="truncate">{ag.rotaNome}</span>
                            </div>
                          )}
                          {ag.marinheiroNome && (
                            <div className="text-[11px] text-slate-500 truncate">
                              Marinheiro: <b className="text-slate-700">{ag.marinheiroNome}</b>
                            </div>
                          )}
                          {sync && (
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${sync.cls}`}>
                              {sync.label}
                            </span>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => onOpenPlano(ag)}
                            className="px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                            <span>Plano</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditAgendamento(ag)}
                            className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Editar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="divide-y divide-slate-100">
            {monthAgendamentos.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Nenhum passeio registrado em {monthTitle}.
              </p>
            ) : (
              monthAgendamentos.map((ag) => {
                const st = STATUS_PASSEIO_META[ag.status] || STATUS_PASSEIO_META.agendado;
                return (
                  <div
                    key={ag.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                        style={{ backgroundColor: ag.embarcacaoCor || '#0f766e' }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-900">{formatDateBR(ag.data)}</span>
                          <span className="font-mono text-slate-600">{ag.horaInicio}–{ag.horaFim}</span>
                          <span className="font-bold text-slate-900">{ag.embarcacaoNome}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.bg} ${st.text} ${st.border}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5 truncate">
                          {ag.clienteNome} · {ag.pessoasABordo} pess.
                          {ag.rotaNome ? ` · ${ag.rotaNome}` : ''}
                          {ag.marinheiroNome ? ` · Marinheiro: ${ag.marinheiroNome}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ag.valorTotal ? (
                        <span className="font-mono font-bold text-slate-800">
                          {formatCurrencyBRL(ag.valorTotal)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onEditAgendamento(ag)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                      >
                        Editar
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
