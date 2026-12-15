import React, { useState, useMemo } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Fuel,
  AlertTriangle,
  XCircle,
  Plus,
  Play,
  RotateCcw,
  Eye,
  Trash2,
  Search,
} from "lucide-react";
import { UtvUso, UtvVeiculo, UtvCotista } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import {
  formatHorimetroDecimal,
  formatKm,
  formatDateBR,
} from "../../utils/utvUtils";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardContent,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  useConfirm,
  toast,
} from "@/components/ui";

interface UtvOperacaoTabProps {
  usos: UtvUso[];
  veiculos: UtvVeiculo[];
  cotistas: UtvCotista[];
  onOpenNovaReserva: () => void;
  onOpenChecklist: (
    uso: UtvUso,
    mode: "saida" | "devolucao" | "visualizar"
  ) => void;
  onReload: () => void;
}

export default function UtvOperacaoTab({
  usos,
  veiculos,
  onOpenNovaReserva,
  onOpenChecklist,
  onReload,
}: UtvOperacaoTabProps) {
  const [selectedStatus, setSelectedStatus] = useState<string>("todos");
  const [selectedVeiculo, setSelectedVeiculo] = useState<string>("todos");
  const [searchCotista, setSearchCotista] = useState("");
  const [currentDate, setCurrentDate] = useState(new Date());

  // Modal de Cancelamento
  const [cancelModalUso, setCancelModalUso] = useState<UtvUso | null>(null);
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [isCanceling, setIsCanceling] = useState(false);

  const { confirm, ConfirmDialogElement } = useConfirm();

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentYear, currentMonth + 1, 1));
  };

  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
    const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

    const days: Array<{ dayNumber: number; dateStr: string } | null> = [];
    for (let i = 0; i < firstDayIndex; i++) {
      days.push(null);
    }
    for (let d = 1; d <= lastDayOfMonth; d++) {
      const dayStr = `${currentYear}-${String(currentMonth + 1).padStart(
        2,
        "0"
      )}-${String(d).padStart(2, "0")}`;
      days.push({ dayNumber: d, dateStr: dayStr });
    }
    return days;
  }, [currentYear, currentMonth]);

  const ocupacaoMap = useMemo(() => {
    const map = new Map<string, UtvUso[]>();
    usos.forEach((u) => {
      if (u.status !== "cancelado") {
        const arr = map.get(u.dataUso) || [];
        arr.push(u);
        map.set(u.dataUso, arr);
      }
    });
    return map;
  }, [usos]);

  const filteredUsos = useMemo(() => {
    return usos.filter((u) => {
      if (selectedStatus !== "todos" && u.status !== selectedStatus)
        return false;
      if (selectedVeiculo !== "todos" && u.veiculoId !== selectedVeiculo)
        return false;
      if (searchCotista.trim()) {
        const q = searchCotista.toLowerCase();
        const nome = (u.cotistaNome || "").toLowerCase();
        const cota = (u.cotistaCota || "").toLowerCase();
        if (!nome.includes(q) && !cota.includes(q)) return false;
      }
      return true;
    });
  }, [usos, selectedStatus, selectedVeiculo, searchCotista]);

  const handleConfirmCancel = async () => {
    if (!cancelModalUso) return;
    setIsCanceling(true);

    try {
      const res = await fetchWithAuth("/api/utv/usos/cancelar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: cancelModalUso.id,
          motivoCancelamento:
            motivoCancelamento || "Cancelado pelo administrador",
        }),
      });

      if (res.ok) {
        toast.success("Reserva cancelada e dia estornado ao cotista.");
        setCancelModalUso(null);
        setMotivoCancelamento("");
        onReload();
      } else {
        const data = await res.json();
        toast.error(data.message || "Erro ao cancelar uso.");
      }
    } catch (e: any) {
      toast.error("Erro de comunicação: " + e.message);
    } finally {
      setIsCanceling(false);
    }
  };

  const handleDeleteUso = async (id: string, status: string) => {
    if (status === "realizado") {
      toast.error(
        "É terminantemente proibido apagar um uso já realizado (Regra de integridade do UTV)."
      );
      return;
    }

    const ok = await confirm({
      title: "Excluir registro de uso",
      description: "Deseja excluir este registro de uso cancelado?",
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const res = await fetchWithAuth(`/api/utv/usos/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success("Registro de uso excluído.");
        onReload();
      } else {
        const data = await res.json();
        toast.error(data.message || "Erro ao excluir uso.");
      }
    } catch (e: any) {
      toast.error("Erro: " + e.message);
    }
  };

  const monthNames = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  const todayStr = new Date().toISOString().split("T")[0];

  return (
    <div className="space-y-5">
      {ConfirmDialogElement}

      {/* BARRA SUPERIOR: CALENDÁRIO + REGRAS OPERACIONAIS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Calendário de Ocupação */}
        <Card className="lg:col-span-2">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <CalendarIcon className="size-4" />
              </div>
              <div>
                <CardTitle>
                  Ocupação de Trilhas • {monthNames[currentMonth]} {currentYear}
                </CardTitle>
                <CardDescription>
                  Clique em um agendamento para abrir saída, devolução ou
                  espelho
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={handlePrevMonth}
                  title="Mês anterior"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentDate(new Date())}
                >
                  Hoje
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={handleNextMonth}
                  title="Próximo mês"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </CardAction>
          </CardHeader>

          <CardContent>
            <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
              {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                (dia, idx) => (
                  <span
                    key={idx}
                    className="py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    {dia}
                  </span>
                )
              )}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((item, idx) => {
                if (!item) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="h-14 rounded-lg bg-muted/30"
                    />
                  );
                }

                const ocupacoes = ocupacaoMap.get(item.dateStr) || [];
                const hasOcupacao = ocupacoes.length > 0;
                const isToday = item.dateStr === todayStr;

                return (
                  <div
                    key={item.dateStr}
                    className={`h-14 p-1.5 rounded-lg border transition-colors flex flex-col justify-between ${
                      isToday
                        ? "border-primary bg-accent/50"
                        : hasOcupacao
                        ? "border-border bg-muted/40"
                        : "border-border/60 bg-card hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] tabular-nums ${
                          isToday
                            ? "font-bold text-primary"
                            : "font-medium text-muted-foreground"
                        }`}
                      >
                        {item.dayNumber}
                      </span>
                      {hasOcupacao && (
                        <span className="size-1.5 rounded-full bg-primary" />
                      )}
                    </div>

                    {hasOcupacao ? (
                      <div className="space-y-0.5">
                        {ocupacoes.map((u) => {
                          const isRealizado = u.status === "realizado";
                          const isEmUso = u.status === "em_uso";
                          return (
                            <button
                              type="button"
                              key={u.id}
                              onClick={() =>
                                onOpenChecklist(
                                  u,
                                  isRealizado
                                    ? "visualizar"
                                    : isEmUso
                                    ? "devolucao"
                                    : "saida"
                                )
                              }
                              className={`w-full text-left text-[9px] font-semibold px-1 py-0.5 rounded truncate cursor-pointer border ${
                                isRealizado
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35"
                                  : isEmUso
                                  ? "bg-sky-50 text-sky-800 border-sky-200 animate-pulse dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35"
                                  : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35"
                              }`}
                              title={`${u.cotistaNome || "Cotista"} - ${
                                u.status
                              }`}
                            >
                              {u.cotistaCota || u.cotistaNome?.split(" ")[0]}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[9px] text-muted-foreground/50 self-end">
                        Livre
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-border/70 flex flex-wrap items-center gap-4 text-xs font-medium text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-amber-400" />
                <span>Reservado (Saldo Bloqueado)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-sky-500" />
                <span>Em Uso (Na Trilha)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-emerald-500" />
                <span>Realizado (Baixa na Franquia Efetivada)</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card Lateral: Regras Operacionais */}
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <Badge variant="mx" size="sm">
                Operação UTV
              </Badge>
            </div>
            <CardTitle className="mt-2 text-lg font-bold">
              Gestão de Trilha & Cotistas
            </CardTitle>
            <CardDescription>
              Lançamento de reservas, checklists rigorosos e conferência de
              combustível full-to-full.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3 pt-2 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="rounded-xl border border-border/80 bg-muted/50 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Fuel className="size-4 text-primary" />
                  <span>Regra Tanque Cheio → Cheio</span>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  O UTV é retirado 100% abastecido e deve retornar da mesma
                  forma com comprovante anexado no checklist de devolução.
                </p>
              </div>

              <div className="rounded-xl border border-border/80 bg-muted/50 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Clock className="size-4 text-primary" />
                  <span>Horímetro Decimal</span>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Cada 0,1 h equivale a 6 minutos de motor. O KM e as horas ficam
                  acumulados permanentemente para rateios.
                </p>
              </div>
            </div>

            <Button
              onClick={onOpenNovaReserva}
              size="lg"
              className="w-full mt-2"
            >
              <Plus className="size-4" />
              <span>Nova Reserva de UTV</span>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* LISTAGEM DE REGISTROS DE USO */}
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>
                Histórico & Agendamentos de Uso ({filteredUsos.length})
              </CardTitle>
              <CardDescription>
                Acompanhamento de retiradas, retornos, comprovantes e
                integridade de dados
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {veiculos.length > 1 && (
                <div className="w-40">
                  <Select
                    value={selectedVeiculo}
                    onValueChange={setSelectedVeiculo}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue placeholder="Veículo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os Veículos</SelectItem>
                      {veiculos.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="w-40">
                <Select
                  value={selectedStatus}
                  onValueChange={setSelectedStatus}
                >
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os Status</SelectItem>
                    <SelectItem value="reservado">Reservado</SelectItem>
                    <SelectItem value="em_uso">Em Uso</SelectItem>
                    <SelectItem value="realizado">Realizado</SelectItem>
                    <SelectItem value="cancelado">Cancelado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="relative w-48">
                <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Buscar cotista ou cota..."
                  value={searchCotista}
                  onChange={(e) => setSearchCotista(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredUsos.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<CalendarIcon />}
                title="Nenhum agendamento ou uso encontrado"
                description="Ajuste os filtros aplicados ou crie uma nova reserva de UTV."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Cotista / Cota</TableHead>
                  <TableHead>Veículo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Saída (KM / Horímetro)</TableHead>
                  <TableHead>Retorno (KM / Horímetro)</TableHead>
                  <TableHead>Uso Real</TableHead>
                  <TableHead className="text-right">
                    Ações Operacionais
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsos.map((u) => {
                  const isReservado = u.status === "reservado";
                  const isEmUso = u.status === "em_uso";
                  const isRealizado = u.status === "realizado";
                  const isCancelado = u.status === "cancelado";

                  return (
                    <TableRow key={u.id}>
                      <TableCell className="font-semibold whitespace-nowrap tabular-nums">
                        {formatDateBR(u.dataUso)}
                      </TableCell>

                      <TableCell>
                        <div className="font-semibold text-foreground">
                          {u.cotistaNome || "Cotista"}
                        </div>
                        <div className="text-[11px] font-medium text-primary">
                          {u.cotistaCota || "Cota"}
                        </div>
                      </TableCell>

                      <TableCell className="text-muted-foreground font-medium">
                        {u.veiculoNome || "UTV"}
                      </TableCell>

                      <TableCell>
                        <Badge
                          size="sm"
                          variant={
                            isRealizado
                              ? "success"
                              : isEmUso
                              ? "info"
                              : isCancelado
                              ? "secondary"
                              : "warning"
                          }
                          className={
                            isEmUso ? "animate-pulse uppercase" : "uppercase"
                          }
                        >
                          {u.status}
                        </Badge>
                      </TableCell>

                      <TableCell className="text-muted-foreground whitespace-nowrap tabular-nums">
                        {u.kmInicial !== null && u.kmInicial !== undefined ? (
                          <div>
                            <div>
                              {formatKm(u.kmInicial)} • {u.horaSaida || "-"}
                            </div>
                            <div className="text-[11px] text-muted-foreground/80">
                              {formatHorimetroDecimal(u.horimetroInicial)}
                            </div>
                          </div>
                        ) : (
                          <span className="italic text-muted-foreground/70">
                            Pendente
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-muted-foreground whitespace-nowrap tabular-nums">
                        {u.kmFinal !== null && u.kmFinal !== undefined ? (
                          <div>
                            <div>
                              {formatKm(u.kmFinal)} • {u.horaChegada || "-"}
                            </div>
                            <div className="text-[11px] text-muted-foreground/80">
                              {formatHorimetroDecimal(u.horimetroFinal)}
                            </div>
                          </div>
                        ) : (
                          <span className="italic text-muted-foreground/70">
                            Pendente
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="whitespace-nowrap font-semibold tabular-nums">
                        {isRealizado ? (
                          <div>
                            <div className="text-emerald-700 dark:text-emerald-400">
                              +{formatKm(u.kmRodado)}
                            </div>
                            <div className="text-[11px] text-primary">
                              +{formatHorimetroDecimal(u.horasUtilizadas)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/50">-</span>
                        )}
                      </TableCell>

                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {isReservado && (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => onOpenChecklist(u, "saida")}
                              title="Registrar Retirada / Saída"
                              className="text-sky-700 border-sky-200 bg-sky-50 hover:bg-sky-100 dark:text-sky-300 dark:border-sky-500/35 dark:bg-sky-500/15"
                            >
                              <Play className="size-3" />
                              <span>Saída</span>
                            </Button>
                          )}

                          {isEmUso && (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => onOpenChecklist(u, "devolucao")}
                              title="Registrar Devolução e Fechar"
                              className="text-emerald-700 border-emerald-200 bg-emerald-50 hover:bg-emerald-100 dark:text-emerald-300 dark:border-emerald-500/35 dark:bg-emerald-500/15"
                            >
                              <RotateCcw className="size-3" />
                              <span>Devolução</span>
                            </Button>
                          )}

                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => onOpenChecklist(u, "visualizar")}
                            title="Visualizar detalhes do checklist"
                          >
                            <Eye className="size-4" />
                          </Button>

                          {(isReservado || isEmUso) && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setCancelModalUso(u)}
                              title="Cancelar uso (estorna a data)"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            >
                              <XCircle className="size-4" />
                            </Button>
                          )}

                          {isCancelado && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleDeleteUso(u.id, u.status)}
                              title="Excluir histórico cancelado"
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* MODAL DE CANCELAMENTO */}
      <Dialog
        open={Boolean(cancelModalUso)}
        onOpenChange={(open) => {
          if (!open && !isCanceling) setCancelModalUso(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              <DialogTitle>Confirmar Cancelamento de Reserva</DialogTitle>
            </div>
            <DialogDescription className="leading-relaxed">
              O cancelamento da reserva de{" "}
              <strong className="text-foreground">
                {cancelModalUso?.cotistaNome}
              </strong>{" "}
              em{" "}
              <strong className="text-foreground">
                {cancelModalUso ? formatDateBR(cancelModalUso.dataUso) : ""}
              </strong>{" "}
              liberará a data na agenda e{" "}
              <strong className="text-emerald-700 dark:text-emerald-400">
                não descontará
              </strong>{" "}
              o dia da cota anual do usuário.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="utv-cancel-motivo">Motivo do Cancelamento</Label>
            <Textarea
              id="utv-cancel-motivo"
              value={motivoCancelamento}
              onChange={(e) => setMotivoCancelamento(e.target.value)}
              placeholder="Ex: Imprevisto do cotista, condições climáticas desfavoráveis..."
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelModalUso(null)}
              disabled={isCanceling}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmCancel}
              isLoading={isCanceling}
            >
              Confirmar Cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
