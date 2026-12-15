import React, { useMemo, useState } from "react";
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
} from "lucide-react";
import { PasseiosValeAgendamento, PasseiosValeEmbarcacao } from "../../types";
import {
  formatCurrencyBRL,
  formatDateBR,
  getMarinaSyncBadge,
  getTodayBrasilia,
  STATUS_PASSEIO_META,
} from "./passeiosValeUtils";
import {
  PageHeader,
  Card,
  CardHeader,
  CardTitle,
  CardAction,
  CardContent,
  Button,
  Badge,
  Tabs,
  TabsList,
  TabsTrigger,
  EmptyState,
} from "@/components/ui";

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
  const [currentDate, setCurrentDate] = useState(
    () => new Date(`${todayStr}T12:00:00`)
  );
  const [selectedBoatId, setSelectedBoatId] = useState<string>("todas");
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");
  const [selectedDay, setSelectedDay] = useState<string>(todayStr);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  const monthTitle = useMemo(() => {
    const str = currentDate.toLocaleDateString("pt-BR", {
      month: "long",
      year: "numeric",
    });
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [currentDate]);

  const monthAgendamentos = useMemo(() => {
    return agendamentos
      .filter((a) => a.data.startsWith(monthPrefix))
      .filter(
        (a) => selectedBoatId === "todas" || a.embarcacaoId === selectedBoatId
      )
      .sort(
        (a, b) =>
          a.data.localeCompare(b.data) ||
          a.horaInicio.localeCompare(b.horaInicio)
      );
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
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(
        2,
        "0"
      )}`;
      cells.push({ day: d, dateStr, inMonth: false, items: [] });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(
        d
      ).padStart(2, "0")}`;
      const items = monthAgendamentos.filter((a) => a.data === dateStr);
      cells.push({ day: d, dateStr, inMonth: true, items });
    }

    while (cells.length % 7 !== 0) {
      const d = cells.length - (firstWeekday + daysInMonth) + 1;
      const m = month === 11 ? 1 : month + 2;
      const y = month === 11 ? year + 1 : year;
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(
        2,
        "0"
      )}`;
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
      <PageHeader
        title="Calendário por Embarcação"
        subtitle="Visualize e agende horários individuais para cada embarcação da Passeios do Vale"
        actions={
          <>
            <Tabs
              value={viewMode}
              onValueChange={(val) => setViewMode(val as "calendar" | "list")}
              className="gap-0"
            >
              <TabsList>
                <TabsTrigger value="calendar">
                  <CalendarDays className="size-3.5" />
                  <span>Calendário</span>
                </TabsTrigger>
                <TabsTrigger value="list">
                  <List className="size-3.5" />
                  <span>Lista</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <Button
              type="button"
              onClick={() =>
                onNewAgendamento(
                  selectedDay,
                  selectedBoatId !== "todas" ? selectedBoatId : undefined
                )
              }
            >
              <Plus className="size-4" />
              <span>Novo Passeio</span>
            </Button>
          </>
        }
      />

      {/* Embarcação Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 light-scrollbar">
        <button
          type="button"
          onClick={() => setSelectedBoatId("todas")}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition-colors cursor-pointer ${
            selectedBoatId === "todas"
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card text-muted-foreground border-border hover:bg-muted/60 hover:text-foreground"
          }`}
        >
          Todas (
          {
            agendamentos.filter(
              (a) => a.data.startsWith(monthPrefix) && a.status !== "cancelado"
            ).length
          }
          )
        </button>
        {embarcacoes.map((boat) => {
          const count = agendamentos.filter(
            (a) =>
              a.data.startsWith(monthPrefix) &&
              a.embarcacaoId === boat.id &&
              a.status !== "cancelado"
          ).length;
          const active = selectedBoatId === boat.id;
          return (
            <button
              key={boat.id}
              type="button"
              onClick={() => setSelectedBoatId(boat.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-foreground border-border hover:bg-muted/60"
              }`}
            >
              <span
                className="size-2.5 rounded-full shrink-0"
                style={{ backgroundColor: boat.corCalendario || "#2b1120" }}
              />
              <span>{boat.nome}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active
                    ? "text-primary-foreground/80"
                    : "text-muted-foreground"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Month Navigator */}
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/70 px-4 py-3">
          <CardTitle className="text-sm font-bold">{monthTitle}</CardTitle>
          <CardAction>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setCurrentDate(new Date(`${todayStr}T12:00:00`));
                  setSelectedDay(todayStr);
                }}
              >
                Hoje
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </CardAction>
        </CardHeader>

        <CardContent className="p-0">
          {viewMode === "calendar" ? (
            <>
              <div className="grid grid-cols-7 border-b border-border/70 bg-muted/50 text-center">
                {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                  (d, idx) => (
                    <div
                      key={d}
                      className={`py-2 text-[11px] font-semibold uppercase tracking-wider ${
                        idx === 0 || idx === 6
                          ? "text-primary"
                          : "text-muted-foreground"
                      }`}
                    >
                      {d}
                    </div>
                  )
                )}
              </div>

              <div className="grid grid-cols-7 divide-x divide-y divide-border/60">
                {calendarCells.map((cell) => {
                  const isToday = cell.dateStr === todayStr;
                  const isSelected = cell.dateStr === selectedDay;
                  const activeItems = cell.items.filter(
                    (i) => i.status !== "cancelado"
                  );

                  return (
                    <div
                      key={cell.dateStr}
                      onClick={() =>
                        cell.inMonth && setSelectedDay(cell.dateStr)
                      }
                      className={`min-h-[76px] sm:min-h-[104px] p-1.5 transition-colors relative ${
                        !cell.inMonth
                          ? "bg-muted/30 text-muted-foreground/40"
                          : isSelected
                          ? "bg-accent/60 ring-1 ring-inset ring-primary cursor-pointer"
                          : "bg-card hover:bg-muted/30 cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`size-6 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
                            isToday
                              ? "bg-primary text-primary-foreground"
                              : cell.inMonth
                              ? "text-foreground"
                              : "text-muted-foreground/40"
                          }`}
                        >
                          {cell.day}
                        </span>
                        {activeItems.length > 0 && (
                          <span className="text-[10px] font-mono font-bold text-muted-foreground sm:hidden">
                            {activeItems.length}
                          </span>
                        )}
                      </div>

                      {/* Mobile dots */}
                      <div className="flex flex-wrap gap-1 sm:hidden">
                        {activeItems.slice(0, 4).map((ag) => (
                          <span
                            key={ag.id}
                            className="size-2 rounded-full"
                            style={{
                              backgroundColor: ag.embarcacaoCor || "#2b1120",
                            }}
                          />
                        ))}
                      </div>

                      {/* Desktop chips */}
                      <div className="hidden sm:block space-y-1">
                        {activeItems.slice(0, 3).map((ag) => (
                          <div
                            key={ag.id}
                            className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-white truncate flex items-center justify-between gap-1"
                            style={{
                              backgroundColor: ag.embarcacaoCor || "#2b1120",
                            }}
                            title={`${ag.horaInicio}–${ag.horaFim} ${ag.embarcacaoNome} · ${ag.clienteNome}`}
                          >
                            <span className="truncate">
                              {ag.embarcacaoNome}
                            </span>
                            <span className="font-mono opacity-90 shrink-0">
                              {ag.horaInicio}
                            </span>
                          </div>
                        ))}
                        {activeItems.length > 3 && (
                          <span className="text-[10px] font-semibold text-muted-foreground block pl-1">
                            +{activeItems.length - 3} mais
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Day Drawer */}
              <div className="border-t border-border bg-muted/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Passeios em {formatDateBR(selectedDay)}
                    </h3>
                    <Badge variant="mx" size="sm" className="tabular-nums">
                      {selectedDayItems.length}
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() =>
                      onNewAgendamento(
                        selectedDay,
                        selectedBoatId !== "todas" ? selectedBoatId : undefined
                      )
                    }
                  >
                    <Plus className="size-3.5" />
                    <span>Agendar em {formatDateBR(selectedDay)}</span>
                  </Button>
                </div>

                {selectedDayItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-3 text-center">
                    Nenhum passeio agendado para esta data.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {selectedDayItems.map((ag) => {
                      const st =
                        STATUS_PASSEIO_META[ag.status] ||
                        STATUS_PASSEIO_META.agendado;
                      const sync = getMarinaSyncBadge(ag);
                      return (
                        <div
                          key={ag.id}
                          className="rounded-xl border border-border/80 bg-card p-3 space-y-2 text-xs shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="size-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor:
                                    ag.embarcacaoCor || "#2b1120",
                                }}
                              />
                              <span className="font-bold text-foreground truncate">
                                {ag.embarcacaoNome}
                              </span>
                            </div>
                            <Badge variant={st.variant} size="sm">
                              {st.label}
                            </Badge>
                          </div>

                          <div className="space-y-1 text-muted-foreground">
                            <div className="flex items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums">
                              <Clock className="size-3.5 text-muted-foreground" />
                              <span>
                                {ag.horaInicio} – {ag.horaFim}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <User className="size-3.5 shrink-0" />
                              <span className="truncate font-semibold text-foreground">
                                {ag.clienteNome}
                              </span>
                              <span className="shrink-0">
                                ({ag.pessoasABordo} pess.)
                              </span>
                            </div>
                            {ag.rotaNome && (
                              <div className="flex items-center gap-1.5 truncate">
                                <MapPin className="size-3.5 text-primary shrink-0" />
                                <span className="truncate">{ag.rotaNome}</span>
                              </div>
                            )}
                            {ag.marinheiroNome && (
                              <div className="text-[11px] truncate">
                                Marinheiro:{" "}
                                <b className="text-foreground">
                                  {ag.marinheiroNome}
                                </b>
                              </div>
                            )}
                            {sync && (
                              <Badge variant={sync.variant} size="sm">
                                {sync.label}
                              </Badge>
                            )}
                          </div>

                          <div className="pt-2 border-t border-border/70 flex items-center justify-between">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => onOpenPlano(ag)}
                            >
                              <Compass className="size-3.5 text-primary" />
                              <span>Plano</span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => onEditAgendamento(ag)}
                            >
                              <Edit2 className="size-3" />
                              <span>Editar</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="divide-y divide-border/70">
              {monthAgendamentos.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<CalendarDays />}
                    title={`Nenhum passeio registrado em ${monthTitle}`}
                    description="Selecione outra embarcação ou crie um novo agendamento."
                  />
                </div>
              ) : (
                monthAgendamentos.map((ag) => {
                  const st =
                    STATUS_PASSEIO_META[ag.status] ||
                    STATUS_PASSEIO_META.agendado;
                  return (
                    <div
                      key={ag.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-muted/30 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className="size-2.5 rounded-full mt-1 shrink-0"
                          style={{
                            backgroundColor: ag.embarcacaoCor || "#2b1120",
                          }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-foreground tabular-nums">
                              {formatDateBR(ag.data)}
                            </span>
                            <span className="font-mono text-muted-foreground tabular-nums">
                              {ag.horaInicio}–{ag.horaFim}
                            </span>
                            <span className="font-bold text-foreground">
                              {ag.embarcacaoNome}
                            </span>
                            <Badge variant={st.variant} size="sm">
                              {st.label}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground mt-0.5 truncate">
                            {ag.clienteNome} · {ag.pessoasABordo} pess.
                            {ag.rotaNome ? ` · ${ag.rotaNome}` : ""}
                            {ag.marinheiroNome
                              ? ` · Marinheiro: ${ag.marinheiroNome}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {ag.valorTotal ? (
                          <span className="font-mono font-bold text-foreground tabular-nums">
                            {formatCurrencyBRL(ag.valorTotal)}
                          </span>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => onEditAgendamento(ag)}
                        >
                          Editar
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
