import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Cake,
  Calendar,
  Check,
  Clock,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  DPConfig,
  Folga,
  Funcionario,
  FuncionarioDocumento,
} from "../../types";
import {
  computeAllDPAlerts,
  FOLGA_TIPO_META,
  formatDateBR,
  getTodayLocalISO,
  isDateCoveredByFolga,
  parseLocalDate,
  STATUS_FUNCIONARIO_META,
  toLocalISODate,
} from "../../utils/dpUtils";
import {
  KpiCard,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardContent,
  Button,
  Badge,
  EmptyState,
} from "@/components/ui";

interface DPVisaoGeralTabProps {
  funcionarios: Funcionario[];
  folgas: Folga[];
  documentos: FuncionarioDocumento[];
  config: DPConfig;
  onOpenFuncionario: (func: Funcionario) => void;
  onNavigateTab: (tab: "colaboradores" | "folgas" | "epi" | "config") => void;
  onApproveFolga: (id: string, status: "aprovada" | "rejeitada") => void;
}

const STATUS_BADGE_VARIANT: Record<
  NonNullable<Funcionario["status"]>,
  "success" | "info" | "warning" | "secondary"
> = {
  ativo: "success",
  experiencia: "info",
  ferias: "warning",
  afastado: "warning",
  desligado: "secondary",
};

export default function DPVisaoGeralTab({
  funcionarios,
  folgas,
  documentos,
  config,
  onOpenFuncionario,
  onNavigateTab,
  onApproveFolga,
}: DPVisaoGeralTabProps) {
  const todayISO = getTodayLocalISO();
  const currentMonth = new Date().getMonth();

  const stats = useMemo(() => {
    const naoDesligados = funcionarios.filter((f) => f.status !== "desligado");
    const ativos = funcionarios.filter(
      (f) => !f.status || f.status === "ativo"
    ).length;
    const experiencia = funcionarios.filter(
      (f) => f.status === "experiencia"
    ).length;
    const feriasOuAfastados = funcionarios.filter(
      (f) => f.status === "ferias" || f.status === "afastado"
    ).length;

    const folgasHoje = folgas.filter((f) => isDateCoveredByFolga(f, todayISO));
    const pendentes = folgas.filter((f) => f.status === "pendente");

    return {
      totalEquipe: naoDesligados.length,
      ativos,
      experiencia,
      feriasOuAfastados,
      folgasHojeCount: folgasHoje.length,
      pendentesCount: pendentes.length,
      folgasHoje,
      pendentes,
    };
  }, [funcionarios, folgas, todayISO]);

  const alerts = useMemo(
    () => computeAllDPAlerts(funcionarios, documentos, config),
    [funcionarios, documentos, config]
  );

  const upcoming7Days = useMemo(() => {
    const today = new Date();
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const startIso = toLocalISODate(start);
    const endIso = toLocalISODate(end);

    return folgas
      .filter(
        (f) => f.status !== "rejeitada" && f.data >= startIso && f.data <= endIso
      )
      .sort((a, b) => a.data.localeCompare(b.data))
      .slice(0, 10);
  }, [folgas]);

  const aniversariantes = useMemo(() => {
    return funcionarios
      .filter((f) => {
        if (f.status === "desligado" || !f.dataNascimento) return false;
        const dt = parseLocalDate(f.dataNascimento);
        return dt ? dt.getMonth() === currentMonth : false;
      })
      .sort((a, b) => {
        const da = parseLocalDate(a.dataNascimento)?.getDate() || 0;
        const db = parseLocalDate(b.dataNascimento)?.getDate() || 0;
        return da - db;
      });
  }, [funcionarios, currentMonth]);

  const setorBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    const active = funcionarios.filter((f) => f.status !== "desligado");
    active.forEach((f) => {
      const s = f.setor || "Sem setor";
      counts.set(s, (counts.get(s) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([setor, total]) => ({
        setor,
        total,
        pct: active.length > 0 ? Math.round((total / active.length) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [funcionarios]);

  const funcMap = useMemo(() => {
    const m = new Map<string, Funcionario>();
    funcionarios.forEach((f) => m.set(f.id, f));
    return m;
  }, [funcionarios]);

  const hasCriticalAlert = alerts.some((a) => a.severity === "critical");

  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label="Equipe Ativa"
          value={stats.totalEquipe}
          icon={<Users />}
          iconTone="neutral"
          sublabel={`${stats.ativos} efetivos`}
        />
        <KpiCard
          label="Experiência & Férias"
          value={stats.experiencia + stats.feriasOuAfastados}
          icon={<UserCheck />}
          iconTone="info"
          sublabel={`${stats.experiencia} exp · ${stats.feriasOuAfastados} aus.`}
        />
        <KpiCard
          label="Folgas Hoje"
          value={stats.folgasHojeCount}
          icon={<Calendar />}
          iconTone="success"
          sublabel={`${stats.pendentesCount} pendente${
            stats.pendentesCount === 1 ? "" : "s"
          }`}
        />
        <KpiCard
          label="Vencimentos & Alertas"
          value={alerts.length}
          icon={<ShieldAlert />}
          iconTone={
            hasCriticalAlert
              ? "destructive"
              : alerts.length > 0
              ? "warning"
              : "neutral"
          }
          sublabel="itens exigem atenção"
        />
      </div>

      {/* Linha Principal: Alertas + Escala Imediata */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Central de Alertas */}
        <Card className="lg:col-span-7 overflow-hidden">
          <CardHeader className="border-b border-border/70 pb-3.5">
            <div>
              <CardTitle>Alertas de Vencimento & Experiência</CardTitle>
              <CardDescription>
                Acompanhamento de contrato de experiência (
                {config.diasAvisoExperiencia}d), ASO, CNH e CHA (
                {config.diasAvisoDocumentos}d).
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => onNavigateTab("config")}
              >
                Ajustar prazos
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="p-0">
            {alerts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ShieldAlert />}
                  title="Tudo em dia na equipe ativa"
                  description="Nenhum vencimento próximo ou documento expirado encontrado."
                />
              </div>
            ) : (
              <div className="divide-y divide-border/70 max-h-[340px] overflow-y-auto light-scrollbar">
                {alerts.slice(0, 15).map((alert) => {
                  const fn = funcMap.get(alert.funcionarioId);
                  return (
                    <div
                      key={alert.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-muted/40 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`size-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            alert.severity === "critical"
                              ? "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400"
                              : "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
                          }`}
                        >
                          <AlertTriangle className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-foreground truncate">
                              {alert.funcionarioNome}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {alert.setor}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {alert.titulo}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge
                              size="sm"
                              variant={
                                alert.severity === "critical"
                                  ? "destructive"
                                  : "warning"
                              }
                            >
                              {alert.detalhe}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              Data: {formatDateBR(alert.dataVencimento)}
                            </span>
                          </div>
                        </div>
                      </div>
                      {fn && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenFuncionario(fn)}
                        >
                          <span>Ver dossiê</span>
                          <ArrowRight className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Escala Imediata & Pendências */}
        <div className="lg:col-span-5 space-y-4">
          {stats.pendentes.length > 0 && (
            <Card className="border-amber-200/80 dark:border-amber-500/35 overflow-hidden">
              <CardHeader className="border-b border-amber-200/60 bg-amber-50/50 py-3 dark:border-amber-500/20 dark:bg-amber-500/10">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-amber-600 dark:text-amber-400" />
                  <CardTitle className="text-xs font-bold">
                    Folgas Pendentes ({stats.pendentes.length})
                  </CardTitle>
                </div>
                <CardAction>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => onNavigateTab("folgas")}
                  >
                    Abrir escala
                  </Button>
                </CardAction>
              </CardHeader>

              <CardContent className="p-0">
                <div className="divide-y divide-border/70 max-h-[180px] overflow-y-auto light-scrollbar">
                  {stats.pendentes.slice(0, 6).map((folga) => {
                    const fn = funcMap.get(folga.funcionarioId);
                    const meta =
                      FOLGA_TIPO_META[folga.tipo] || FOLGA_TIPO_META.outro;
                    return (
                      <div
                        key={folga.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground truncate">
                            {fn?.nome || "Colaborador"}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
                            <span className="tabular-nums">
                              {formatDateBR(folga.data)}
                            </span>
                            <Badge variant="outline" size="sm">
                              {meta.shortLabel}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() =>
                              onApproveFolga(folga.id, "aprovada")
                            }
                            className="size-7 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                            title="Aprovar"
                          >
                            <Check className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() =>
                              onApproveFolga(folga.id, "rejeitada")
                            }
                            className="size-7 border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-500/35 dark:bg-red-500/15 dark:text-red-300"
                            title="Rejeitar"
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Próximas Folgas (Hoje & 7 dias) */}
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border/70 pb-3.5">
              <div>
                <CardTitle>Escala dos Próximos 7 Dias</CardTitle>
                <CardDescription>
                  Folgas, férias e atestados programados.
                </CardDescription>
              </div>
              <CardAction>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={() => onNavigateTab("folgas")}
                >
                  Ver matriz
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent className="p-0">
              {upcoming7Days.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  Nenhuma folga programada para os próximos 7 dias.
                </div>
              ) : (
                <div className="divide-y divide-border/70 max-h-[260px] overflow-y-auto light-scrollbar">
                  {upcoming7Days.map((folga) => {
                    const fn = funcMap.get(folga.funcionarioId);
                    const meta =
                      FOLGA_TIPO_META[folga.tipo] || FOLGA_TIPO_META.outro;
                    const isToday = folga.data === todayISO;
                    return (
                      <div
                        key={folga.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {fn?.nome || "Colaborador"}
                            </span>
                            {isToday && (
                              <Badge variant="default" size="sm">
                                HOJE
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {fn?.setor || "Geral"} · {fn?.cargo || ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-semibold text-foreground tabular-nums">
                            {formatDateBR(folga.data)}
                          </div>
                          <Badge variant="secondary" size="sm" className="mt-0.5">
                            {meta.shortLabel}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Linha Inferior: Distribuição por Setor + Aniversariantes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-2">
            <div>
              <CardTitle>Distribuição por Setor</CardTitle>
              <CardDescription>
                Headcount ativo e limite de ausências simultâneas configurado.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => onNavigateTab("colaboradores")}
              >
                Ver equipe
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent>
            {setorBreakdown.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                Nenhum colaborador ativo cadastrado.
              </p>
            ) : (
              <div className="space-y-3">
                {setorBreakdown.map((item) => {
                  const maxAus = config.maxAusentesPorSetor?.[item.setor];
                  return (
                    <div key={item.setor} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground">
                          {item.setor}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {item.total} colab. ({item.pct}%)
                          {maxAus !== undefined &&
                            ` · máx ${maxAus} folga/dia`}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.max(item.pct, 4)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <Cake className="size-4 text-primary" />
              <div>
                <CardTitle>Aniversariantes do Mês</CardTitle>
                <CardDescription>
                  Colaboradores ativos que celebram neste mês.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {aniversariantes.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                Nenhum aniversariante registrado para este mês.
              </p>
            ) : (
              <div className="divide-y divide-border/70">
                {aniversariantes.map((fn) => {
                  const stKey = fn.status || "ativo";
                  const statusMeta = STATUS_FUNCIONARIO_META[stKey];
                  return (
                    <button
                      key={fn.id}
                      type="button"
                      onClick={() => onOpenFuncionario(fn)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-muted/50 rounded-lg px-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate">
                          {fn.nome}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {fn.cargo} · {fn.setor}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge
                          variant={STATUS_BADGE_VARIANT[stKey] || "secondary"}
                          size="sm"
                          title={statusMeta?.label}
                          className="tabular-nums"
                        >
                          {formatDateBR(fn.dataNascimento).slice(0, 5)}
                        </Badge>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
