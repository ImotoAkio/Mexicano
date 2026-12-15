import React, { useState } from "react";
import {
  UserPlus,
  Clock,
  Gauge,
  Edit2,
  Trash2,
  Search,
  Users,
  CheckCircle2,
  CalendarClock,
} from "lucide-react";
import { UtvControleAnualItem, UtvCotista } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import { formatHorimetroDecimal, formatKm } from "../../utils/utvUtils";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  KpiCard,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  EmptyState,
  useConfirm,
  toast,
} from "@/components/ui";

interface UtvControleAnualTabProps {
  controle: UtvControleAnualItem[];
  ano: number;
  onAnoChange: (ano: number) => void;
  onOpenNovoCotista: () => void;
  onEditCotista: (cotista: UtvCotista) => void;
  onReload: () => void;
}

export default function UtvControleAnualTab({
  controle,
  ano,
  onAnoChange,
  onOpenNovoCotista,
  onEditCotista,
  onReload,
}: UtvControleAnualTabProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const { confirm, ConfirmDialogElement } = useConfirm();

  const totalCotistas = controle.length;
  const totalDiasRealizados = controle.reduce(
    (acc, c) => acc + c.diasRealizados,
    0
  );
  const totalDiasReservados = controle.reduce(
    (acc, c) => acc + c.diasReservados,
    0
  );
  const totalKmAcumulado = controle.reduce(
    (acc, c) => acc + c.kmTotalAcumulado,
    0
  );
  const totalHorasAcumuladas = controle.reduce(
    (acc, c) => acc + c.horasMotorAcumuladas,
    0
  );

  const filteredControle = controle.filter((c) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      c.nome.toLowerCase().includes(q) ||
      c.cotaNumero.toLowerCase().includes(q)
    );
  });

  const handleDeleteCotista = async (cotistaId: string, nome: string) => {
    const ok = await confirm({
      title: "Excluir cotista UTV",
      description: `Deseja realmente excluir o cotista "${nome}"? Esta ação removerá seus dados cadastrais.`,
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const res = await fetchWithAuth(`/api/utv/cotistas/${cotistaId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success(`Cotista "${nome}" removido.`);
        onReload();
      } else {
        const data = await res.json();
        toast.error(data.message || "Erro ao excluir cotista.");
      }
    } catch (e: any) {
      toast.error("Erro: " + e.message);
    }
  };

  return (
    <div className="space-y-5">
      {ConfirmDialogElement}

      {/* CARDS RESUMO DO CONTROLE ANUAL */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KpiCard
          label="Cotistas Ativos"
          value={totalCotistas}
          icon={<Users />}
          iconTone="neutral"
          sublabel={`Exercício ${ano}`}
        />
        <KpiCard
          label="Dias Realizados"
          value={totalDiasRealizados}
          icon={<CheckCircle2 />}
          iconTone="success"
          sublabel="Baixas efetivas na cota"
        />
        <KpiCard
          label="Dias Reservados"
          value={totalDiasReservados}
          icon={<CalendarClock />}
          iconTone="warning"
          sublabel="Bloqueio provisório"
        />
        <KpiCard
          label="KM Total Rodado"
          value={formatKm(totalKmAcumulado)}
          icon={<Gauge />}
          iconTone="info"
          sublabel="Acumulado temporada"
        />
        <KpiCard
          label="Horas de Motor"
          value={formatHorimetroDecimal(totalHorasAcumuladas)}
          icon={<Clock />}
          iconTone="mx"
          sublabel="Para rateio de revisões"
          className="col-span-2 lg:col-span-1"
        />
      </div>

      {/* TABELA DE COTISTAS E FRANQUIA */}
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <CardTitle>
                Controle Anual de Cotas & Franquia (30 Dias)
              </CardTitle>
              <CardDescription>
                Acompanhamento estrito de saldo de dias, acúmulo de horas de
                motor e quilometragem
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Ano:
                </span>
                <div className="w-24">
                  <Select
                    value={String(ano)}
                    onValueChange={(val) => onAnoChange(Number(val))}
                  >
                    <SelectTrigger size="sm" className="font-semibold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[2024, 2025, 2026, 2027, 2028].map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="relative w-44">
                <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Buscar cotista..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <Button size="sm" onClick={onOpenNovoCotista}>
                <UserPlus className="size-3.5" />
                <span>Novo Cotista</span>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredControle.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Users />}
                title={`Nenhum cotista cadastrado para ${ano}`}
                description='Clique em "Novo Cotista" para cadastrar o primeiro participante da cota.'
                action={
                  <Button size="sm" onClick={onOpenNovoCotista}>
                    <UserPlus className="size-3.5" />
                    <span>Novo Cotista</span>
                  </Button>
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cotista / Cota</TableHead>
                  <TableHead>Contato</TableHead>
                  <TableHead className="text-center">Franquia Anual</TableHead>
                  <TableHead className="text-center">Reservados</TableHead>
                  <TableHead className="text-center">Realizados</TableHead>
                  <TableHead className="min-w-[190px]">
                    Saldo Disponível
                  </TableHead>
                  <TableHead className="text-right">KM Acumulado</TableHead>
                  <TableHead className="text-right">
                    Horímetro Acumulado
                  </TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredControle.map((item) => {
                  const percentualUsado = Math.min(
                    100,
                    Math.round(
                      ((item.diasRealizados + item.diasReservados) /
                        Math.max(1, item.limiteDiasAnual)) *
                        100
                    )
                  );
                  const saldoVariant =
                    item.saldoDisponivel > 15
                      ? "success"
                      : item.saldoDisponivel > 5
                      ? "warning"
                      : "destructive";

                  const barColor =
                    item.saldoDisponivel > 15
                      ? "bg-emerald-500"
                      : item.saldoDisponivel > 5
                      ? "bg-amber-500"
                      : "bg-red-500";

                  return (
                    <TableRow key={item.cotistaId}>
                      <TableCell>
                        <div className="font-semibold text-foreground">
                          {item.nome}
                        </div>
                        <div className="text-[11px] font-medium uppercase text-primary">
                          {item.cotaNumero}
                        </div>
                      </TableCell>

                      <TableCell className="text-muted-foreground font-medium whitespace-nowrap">
                        {item.telefone || "-"}
                      </TableCell>

                      <TableCell className="text-center font-semibold tabular-nums">
                        {item.limiteDiasAnual} dias
                      </TableCell>

                      <TableCell className="text-center tabular-nums">
                        <Badge variant="warning" size="sm">
                          {item.diasReservados}
                        </Badge>
                      </TableCell>

                      <TableCell className="text-center tabular-nums">
                        <Badge variant="success" size="sm">
                          {item.diasRealizados}
                        </Badge>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <Badge
                              variant={saldoVariant}
                              size="sm"
                              className="tabular-nums"
                            >
                              {item.saldoDisponivel} dias restantes
                            </Badge>
                            <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                              {percentualUsado}% usado
                            </span>
                          </div>

                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full ${barColor} transition-all duration-300`}
                              style={{ width: `${percentualUsado}%` }}
                            />
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="text-right font-semibold whitespace-nowrap tabular-nums">
                        {formatKm(item.kmTotalAcumulado)}
                      </TableCell>

                      <TableCell className="text-right font-semibold text-primary whitespace-nowrap tabular-nums">
                        {formatHorimetroDecimal(item.horasMotorAcumuladas)}
                      </TableCell>

                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                              onEditCotista({
                                id: item.cotistaId,
                                clienteId: item.clienteId,
                                nome: item.nome,
                                cotaNumero: item.cotaNumero,
                                telefone: item.telefone,
                                limiteDiasAnual: item.limiteDiasAnual,
                                anoExercicio: item.anoExercicio,
                                status: "ativo",
                                createdAt: "",
                              })
                            }
                            title="Editar cotista"
                          >
                            <Edit2 className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                              handleDeleteCotista(item.cotistaId, item.nome)
                            }
                            title="Excluir cotista"
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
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
    </div>
  );
}
