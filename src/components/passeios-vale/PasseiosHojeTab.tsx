import React, { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Droplets,
  Edit2,
  Eye,
  EyeOff,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Ship,
  Trash2,
  User,
  Users,
  CheckCircle2,
  Calendar,
  DollarSign,
} from "lucide-react";
import { PasseiosValeAgendamento, PasseiosValeEmbarcacao } from "../../types";
import {
  addDays,
  buildWhatsappShareUrl,
  formatCurrencyBRL,
  formatDateBR,
  formatDateLongBR,
  getMarinaSyncBadge,
  getTodayBrasilia,
  PAGAMENTO_META,
  STATUS_PASSEIO_META,
} from "./passeiosValeUtils";
import {
  PageHeader,
  KpiCard,
  Card,
  CardContent,
  Button,
  Input,
  Badge,
  EmptyState,
} from "@/components/ui";

interface PasseiosHojeTabProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  agendamentos: PasseiosValeAgendamento[];
  embarcacoes: PasseiosValeEmbarcacao[];
  onNewAgendamento: (boatId?: string) => void;
  onEditAgendamento: (ag: PasseiosValeAgendamento) => void;
  onChangeStatus: (
    ag: PasseiosValeAgendamento,
    nextStatus: PasseiosValeAgendamento["status"]
  ) => Promise<void>;
  onDeleteAgendamento: (ag: PasseiosValeAgendamento) => Promise<void>;
  onOpenPlano: (ag: PasseiosValeAgendamento) => void;
}

export default function PasseiosHojeTab({
  selectedDate,
  onSelectDate,
  agendamentos,
  embarcacoes,
  onNewAgendamento,
  onEditAgendamento,
  onChangeStatus,
  onDeleteAgendamento,
  onOpenPlano,
}: PasseiosHojeTabProps) {
  const [boatFilter, setBoatFilter] = useState<string>("todas");
  const [showRevenue, setShowRevenue] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const todayStr = getTodayBrasilia();

  const dayList = useMemo(() => {
    return agendamentos
      .filter((a) => a.data === selectedDate)
      .filter((a) => boatFilter === "todas" || a.embarcacaoId === boatFilter)
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  }, [agendamentos, selectedDate, boatFilter]);

  const metrics = useMemo(() => {
    const activeDay = agendamentos.filter(
      (a) => a.data === selectedDate && a.status !== "cancelado"
    );
    const passengers = activeDay.reduce(
      (sum, a) => sum + (Number(a.pessoasABordo) || 0),
      0
    );
    const sailing = activeDay.filter(
      (a) => a.status === "em_navegacao"
    ).length;

    const monthPrefix = selectedDate.slice(0, 7);
    const monthRevenue = agendamentos
      .filter((a) => a.data.startsWith(monthPrefix) && a.status !== "cancelado")
      .reduce((sum, a) => sum + (Number(a.valorTotal) || 0), 0);

    return {
      totalDay: activeDay.length,
      passengers,
      sailing,
      monthRevenue,
    };
  }, [agendamentos, selectedDate]);

  const handleQuickStatus = async (
    ag: PasseiosValeAgendamento,
    nextStatus: PasseiosValeAgendamento["status"]
  ) => {
    setUpdatingId(ag.id);
    try {
      await onChangeStatus(ag, nextStatus);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Date Navigation & Primary CTA */}
      <PageHeader
        title="Programação do Dia"
        subtitle={
          <span className="capitalize">
            {formatDateLongBR(selectedDate)}
            {selectedDate === todayStr && " · Hoje"}
          </span>
        }
        actions={
          <>
            <div className="inline-flex items-center h-9 rounded-lg border border-input bg-card px-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onSelectDate(addDays(selectedDate, -1))}
                title="Dia anterior"
                className="size-7"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && onSelectDate(e.target.value)}
                className="h-7 w-auto border-0 bg-transparent px-1.5 text-xs font-semibold shadow-none focus-visible:ring-0"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onSelectDate(addDays(selectedDate, 1))}
                title="Próximo dia"
                className="size-7"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            {selectedDate !== todayStr && (
              <Button
                type="button"
                variant="secondary"
                size="default"
                onClick={() => onSelectDate(todayStr)}
              >
                Hoje
              </Button>
            )}

            <Button
              type="button"
              onClick={() =>
                onNewAgendamento(
                  boatFilter !== "todas" ? boatFilter : undefined
                )
              }
            >
              <Plus className="size-4" />
              <span>Novo Passeio</span>
            </Button>
          </>
        }
      />

      {/* Compact Operational Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Passeios no dia"
          value={metrics.totalDay}
          icon={<Calendar />}
          iconTone="neutral"
        />
        <KpiCard
          label="Passageiros previstos"
          value={metrics.passengers}
          icon={<Users />}
          iconTone="info"
        />
        <KpiCard
          label="Em navegação agora"
          value={metrics.sailing}
          icon={<Navigation />}
          iconTone="mx"
        />
        <KpiCard
          label="Receita do mês"
          value={
            showRevenue ? formatCurrencyBRL(metrics.monthRevenue) : "R$ •••••"
          }
          icon={
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowRevenue((v) => !v);
              }}
              className="flex size-full items-center justify-center cursor-pointer"
              title={showRevenue ? "Ocultar valor" : "Mostrar valor"}
            >
              {showRevenue ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          }
          iconTone="success"
          sublabel={
            <span className="inline-flex items-center gap-1">
              <DollarSign className="size-3" />
              {showRevenue ? "Clique no olho para ocultar" : "Valor oculto"}
            </span>
          }
        />
      </div>

      {/* Embarcação Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 light-scrollbar">
        <button
          type="button"
          onClick={() => setBoatFilter("todas")}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition-colors cursor-pointer ${
            boatFilter === "todas"
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card text-muted-foreground border-border hover:bg-muted/60 hover:text-foreground"
          }`}
        >
          Todas ({agendamentos.filter((a) => a.data === selectedDate).length})
        </button>
        {embarcacoes
          .filter((b) => b.ativo)
          .map((boat) => {
            const count = agendamentos.filter(
              (a) => a.data === selectedDate && a.embarcacaoId === boat.id
            ).length;
            const active = boatFilter === boat.id;
            return (
              <button
                key={boat.id}
                type="button"
                onClick={() => setBoatFilter(boat.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-muted/60"
                }`}
              >
                <span
                  className="size-2 rounded-full shrink-0"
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

      {/* Agenda Cards */}
      {dayList.length === 0 ? (
        <EmptyState
          icon={<Ship />}
          title={`Nenhum passeio agendado para ${formatDateBR(selectedDate)}`}
          description="Toque em Novo Passeio para programar uma saída de lancha ou catamarã."
          action={
            <Button
              type="button"
              onClick={() =>
                onNewAgendamento(
                  boatFilter !== "todas" ? boatFilter : undefined
                )
              }
            >
              <Plus className="size-4" />
              <span>Agendar Passeio</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {dayList.map((ag) => {
            const st =
              STATUS_PASSEIO_META[ag.status] || STATUS_PASSEIO_META.agendado;
            const pg = PAGAMENTO_META[ag.statusPagamento || "pendente"];
            const marinaSync = getMarinaSyncBadge(ag);
            const isCanceled = ag.status === "cancelado";
            const isBusy = updatingId === ag.id;

            return (
              <Card
                key={ag.id}
                className={
                  isCanceled ? "border-destructive/30 opacity-75" : undefined
                }
              >
                <CardContent className="p-4 space-y-3">
                  {/* Top row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="size-3 rounded-full shrink-0"
                        style={{
                          backgroundColor: ag.embarcacaoCor || "#2b1120",
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-foreground">
                            {ag.embarcacaoNome}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                            <Clock className="size-3 text-muted-foreground" />
                            {ag.horaInicio} – {ag.horaFim}
                          </span>
                          {ag.embarcacaoSempreNaAgua !== false && (
                            <Badge variant="info" size="sm">
                              Sempre na água
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={st.variant} size="sm">
                        <span className={`size-1.5 rounded-full ${st.dot}`} />
                        {st.label}
                      </Badge>
                      {marinaSync && (
                        <Badge variant={marinaSync.variant} size="sm">
                          {marinaSync.label}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Main Details Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-border/70 bg-muted/40 p-3 text-xs">
                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Contratante & Grupo
                      </span>
                      <p className="flex items-center gap-1.5 font-semibold text-foreground">
                        <User className="size-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate">{ag.clienteNome}</span>
                      </p>
                      <div className="flex items-center gap-2.5 text-muted-foreground flex-wrap">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Users className="size-3.5" />
                          {ag.pessoasABordo} pess.
                        </span>
                        {ag.clienteTelefone && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                            <Phone className="size-3" />
                            {ag.clienteTelefone}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Rota & Embarque
                      </span>
                      <p className="flex items-center gap-1.5 font-semibold text-foreground">
                        <MapPin className="size-3.5 text-primary shrink-0" />
                        <span className="truncate">
                          {ag.rotaNome || "Rota a definir"}
                        </span>
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        Embarque:{" "}
                        {ag.pontoEmbarque || "Marina Club Velho Chico"}
                        {ag.pontosParada ? ` · ${ag.pontosParada}` : ""}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Marinheiro & Cobrança
                      </span>
                      <p className="font-semibold text-foreground truncate">
                        {ag.marinheiroNome
                          ? `Marinheiro: ${ag.marinheiroNome}`
                          : "Marinheiro não definido"}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={pg.variant} size="sm">
                          {pg.label}
                        </Badge>
                        {ag.valorTotal !== undefined &&
                          ag.valorTotal !== null && (
                            <span className="font-mono font-bold text-foreground tabular-nums">
                              {formatCurrencyBRL(ag.valorTotal)}
                            </span>
                          )}
                        {ag.marinaAbastecimentoLitros &&
                          Number(ag.marinaAbastecimentoLitros) > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                              <Droplets className="size-3" />{" "}
                              {ag.marinaAbastecimentoLitros}L
                            </span>
                          )}
                      </div>
                    </div>
                  </div>

                  {ag.observacoesNavegacao && (
                    <p className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                      <span className="font-semibold">Info Navegação: </span>
                      {ag.observacoesNavegacao}
                    </p>
                  )}

                  {/* Action Bar */}
                  <div className="pt-2 border-t border-border/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenPlano(ag)}
                      >
                        <Compass className="size-3.5 text-primary" />
                        <span>Plano</span>
                      </Button>

                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                      >
                        <a
                          href={buildWhatsappShareUrl(
                            ag,
                            ag.marinheiroTelefone ? "marinheiro" : "cliente"
                          )}
                          target="_blank"
                          rel="noreferrer"
                          title={
                            ag.marinheiroTelefone
                              ? "Enviar programação ao marinheiro"
                              : "Compartilhar programação no WhatsApp"
                          }
                        >
                          <MessageCircle className="size-3.5" />
                          <span>
                            {ag.marinheiroTelefone
                              ? "Zap Marinheiro"
                              : "WhatsApp"}
                          </span>
                        </a>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEditAgendamento(ag)}
                      >
                        <Edit2 className="size-3.5" />
                        <span>Editar</span>
                      </Button>

                      {!isCanceled && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          disabled={isBusy}
                          onClick={() => onDeleteAgendamento(ag)}
                          className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                          title="Excluir ou cancelar passeio"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>

                    {/* Quick 1-tap Status Transitions */}
                    {!isCanceled && ag.status !== "concluido" && (
                      <div className="flex items-center gap-1.5">
                        {ag.status === "agendado" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => handleQuickStatus(ag, "confirmado")}
                          >
                            <CheckCircle2 className="size-3.5" />
                            <span>Confirmar</span>
                          </Button>
                        )}
                        {(ag.status === "agendado" ||
                          ag.status === "confirmado") && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              handleQuickStatus(ag, "em_navegacao")
                            }
                          >
                            <Navigation className="size-3.5" />
                            <span>Iniciar Saída</span>
                          </Button>
                        )}
                        {ag.status === "em_navegacao" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="success"
                            disabled={isBusy}
                            onClick={() => handleQuickStatus(ag, "concluido")}
                          >
                            <CheckCircle2 className="size-3.5" />
                            <span>Concluir Passeio</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
