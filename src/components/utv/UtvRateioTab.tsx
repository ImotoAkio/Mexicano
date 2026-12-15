import React, { useState, useEffect } from "react";
import {
  Calculator,
  Clock,
  Gauge,
  Save,
  CheckCircle,
  AlertTriangle,
  History,
  Trash2,
} from "lucide-react";
import { UtvVeiculo, UtvManutencao } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import {
  formatCurrencyBRL,
  formatHorimetroDecimal,
  formatKm,
  formatDateBR,
} from "../../utils/utvUtils";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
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

interface UtvRateioTabProps {
  veiculos: UtvVeiculo[];
  ano: number;
}

export default function UtvRateioTab({ veiculos, ano }: UtvRateioTabProps) {
  const [selectedVeiculoId, setSelectedVeiculoId] = useState("");
  const [dataManutencao, setDataManutencao] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [descricao, setDescricao] = useState("");
  const [valorTotalInput, setValorTotalInput] = useState<number | "">("");
  const [criterioRateio, setCriterioRateio] = useState<"horas" | "km">(
    "horas"
  );

  const [calculoResultado, setCalculoResultado] = useState<any | null>(null);
  const [isCalculando, setIsCalculando] = useState(false);
  const [isSalvando, setIsSalvando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [manutencoes, setManutencoes] = useState<UtvManutencao[]>([]);
  const [loadingManutencoes, setLoadingManutencoes] = useState(false);

  const { confirm, ConfirmDialogElement } = useConfirm();

  useEffect(() => {
    if (veiculos.length > 0 && !selectedVeiculoId) {
      setSelectedVeiculoId(veiculos[0].id);
    }
  }, [veiculos, selectedVeiculoId]);

  useEffect(() => {
    loadManutencoes();
  }, []);

  useEffect(() => {
    if (
      selectedVeiculoId &&
      valorTotalInput !== "" &&
      Number(valorTotalInput) > 0
    ) {
      handleCalcular();
    } else {
      setCalculoResultado(null);
    }
  }, [selectedVeiculoId, valorTotalInput, criterioRateio, ano]);

  const loadManutencoes = async () => {
    setLoadingManutencoes(true);
    try {
      const res = await fetchWithAuth("/api/utv/manutencoes");
      if (res.ok) {
        const data = await res.json();
        setManutencoes(data.manutencoes || []);
      }
    } catch (e) {
      console.warn("Erro ao carregar manutenções:", e);
    } finally {
      setLoadingManutencoes(false);
    }
  };

  const handleCalcular = async () => {
    if (
      !selectedVeiculoId ||
      valorTotalInput === "" ||
      Number(valorTotalInput) <= 0
    )
      return;
    setIsCalculando(true);
    setError(null);

    try {
      const res = await fetchWithAuth("/api/utv/manutencoes/calcular", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          veiculoId: selectedVeiculoId,
          valorTotal: Number(valorTotalInput),
          criterioRateio,
          ano,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setCalculoResultado(data.calculo);
      } else {
        setError(data.message || "Erro ao calcular rateio.");
      }
    } catch (err: any) {
      setError(err.message || "Erro de conexão ao calcular rateio.");
    } finally {
      setIsCalculando(false);
    }
  };

  const handleSalvarRateio = async () => {
    if (
      !selectedVeiculoId ||
      !descricao ||
      valorTotalInput === "" ||
      !calculoResultado
    ) {
      setError("Preencha a descrição, valor e gere o cálculo antes de salvar.");
      return;
    }

    setIsSalvando(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetchWithAuth("/api/utv/manutencoes/salvar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          veiculoId: selectedVeiculoId,
          data: dataManutencao,
          descricao,
          valorTotal: Number(valorTotalInput),
          criterioRateio,
          detalhesRateio: calculoResultado.detalhes,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const msg = "Rateio de manutenção registrado com sucesso!";
        setSuccessMessage(msg);
        toast.success(msg);
        setDescricao("");
        setValorTotalInput("");
        setCalculoResultado(null);
        loadManutencoes();
      } else {
        const errMsg = data.message || "Erro ao salvar rateio.";
        setError(errMsg);
        toast.error(errMsg);
      }
    } catch (err: any) {
      const errMsg = err.message || "Erro ao registrar rateio.";
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSalvando(false);
    }
  };

  const handleDeleteManutencao = async (id: string) => {
    const ok = await confirm({
      title: "Excluir manutenção",
      description: "Deseja excluir este registro de manutenção e rateio?",
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const res = await fetchWithAuth(`/api/utv/manutencoes/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success("Registro de manutenção excluído.");
        loadManutencoes();
      } else {
        const data = await res.json();
        toast.error(data.message || "Erro ao excluir manutenção.");
      }
    } catch (e: any) {
      toast.error("Erro: " + e.message);
    }
  };

  return (
    <div className="space-y-5">
      {ConfirmDialogElement}

      {/* SIMULADOR DE RATEIO */}
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground border border-primary/15">
              <Calculator className="size-5" />
            </div>
            <div>
              <CardTitle>Rateio Proporcional de Manutenção UTV</CardTitle>
              <CardDescription>
                Apoio a rateios com base no acúmulo real de KM rodados ou Horas
                de motor
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle className="size-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Formulário */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 rounded-xl border border-border/80 bg-muted/40 p-4">
            <div className="space-y-1.5">
              <Label>Veículo UTV</Label>
              <Select
                value={selectedVeiculoId || undefined}
                onValueChange={setSelectedVeiculoId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o veículo..." />
                </SelectTrigger>
                <SelectContent>
                  {veiculos.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="utv-rat-data">Data da Despesa</Label>
              <Input
                id="utv-rat-data"
                type="date"
                value={dataManutencao}
                onChange={(e) => setDataManutencao(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="utv-rat-valor">Valor Total da Despesa (R$)</Label>
              <Input
                id="utv-rat-valor"
                type="number"
                step="0.01"
                value={valorTotalInput}
                onChange={(e) =>
                  setValorTotalInput(
                    e.target.value === "" ? "" : Number(e.target.value)
                  )
                }
                placeholder="0,00"
                className="font-bold text-primary tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Critério Proporcional</Label>
              <Tabs
                value={criterioRateio}
                onValueChange={(val) =>
                  setCriterioRateio(val as "horas" | "km")
                }
                className="gap-0"
              >
                <TabsList className="w-full grid grid-cols-2">
                  <TabsTrigger value="horas">
                    <Clock className="size-3.5" />
                    <span>Horímetro</span>
                  </TabsTrigger>
                  <TabsTrigger value="km">
                    <Gauge className="size-3.5" />
                    <span>KM</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="md:col-span-4 space-y-1.5">
              <Label htmlFor="utv-rat-desc">
                Descrição do Serviço / Peças Trocadas
              </Label>
              <Input
                id="utv-rat-desc"
                type="text"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Ex: Troca de correia dentada CVT, pastilhas de freio dianteiras e troca de óleo do motor..."
              />
            </div>
          </div>

          {/* Tabela Calculada */}
          {calculoResultado ? (
            <div className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Partilha Calculada por Cotista (Critério:{" "}
                    {criterioRateio === "horas"
                      ? "Horas de Motor"
                      : "Quilometragem"}
                    )
                  </h4>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Total acumulado considerado:{" "}
                    {criterioRateio === "horas"
                      ? formatHorimetroDecimal(calculoResultado.totalUsoGeral)
                      : formatKm(calculoResultado.totalUsoGeral)}
                  </p>
                </div>

                <Badge variant="mx" size="md" className="text-xs tabular-nums">
                  Total: {formatCurrencyBRL(calculoResultado.valorTotal)}
                </Badge>
              </div>

              <div className="overflow-hidden rounded-xl border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cota</TableHead>
                      <TableHead>Cotista</TableHead>
                      <TableHead className="text-right">
                        Uso Acumulado Real
                      </TableHead>
                      <TableHead className="text-right">
                        Participação (%)
                      </TableHead>
                      <TableHead className="text-right">
                        Valor a Pagar
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {calculoResultado.detalhes.map((d: any) => (
                      <TableRow key={d.cotistaId}>
                        <TableCell className="font-semibold uppercase text-primary">
                          {d.cotaNumero}
                        </TableCell>
                        <TableCell className="font-semibold">
                          {d.cotistaNome}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground tabular-nums">
                          {criterioRateio === "horas"
                            ? formatHorimetroDecimal(d.usoAcumulado)
                            : formatKm(d.usoAcumulado)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {d.percentual.toFixed(1)}%
                        </TableCell>
                        <TableCell className="text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatCurrencyBRL(d.valorRateado)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  onClick={handleSalvarRateio}
                  isLoading={isSalvando}
                  disabled={!descricao.trim() || isCalculando}
                >
                  <Save className="size-4" />
                  <span>Gravar Histórico de Rateio</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-xs italic text-muted-foreground">
              {isCalculando
                ? "Calculando partilha proporcional..."
                : "Insira o valor da manutenção acima para gerar a simulação do rateio proporcional."}
            </div>
          )}
        </CardContent>
      </Card>

      {/* HISTÓRICO DE RATEIOS SALVOS */}
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-2">
            <History className="size-4 text-muted-foreground" />
            <CardTitle>
              Histórico de Manutenções & Rateios Registrados (
              {manutencoes.length})
            </CardTitle>
          </div>
        </CardHeader>

        <CardContent>
          {loadingManutencoes && manutencoes.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              Carregando histórico de manutenções...
            </div>
          ) : manutencoes.length === 0 ? (
            <EmptyState
              icon={<History />}
              title="Nenhuma manutenção registrada"
              description="As despesas e partilhas gravadas no simulador acima aparecerão aqui."
            />
          ) : (
            <div className="space-y-3">
              {manutencoes.map((m) => (
                <div
                  key={m.id}
                  className="space-y-3 rounded-xl border border-border/80 bg-muted/35 p-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">
                        {m.descricao}
                      </h4>
                      <span className="text-xs text-muted-foreground">
                        {formatDateBR(m.data)} • Critério:{" "}
                        {m.criterioRateio === "horas"
                          ? "Horímetro Decimal"
                          : "Quilometragem (KM)"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="success"
                        size="md"
                        className="tabular-nums font-bold"
                      >
                        {formatCurrencyBRL(m.valorTotal)}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeleteManutencao(m.id)}
                        title="Excluir manutenção"
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  {m.detalhesRateio && m.detalhesRateio.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {m.detalhesRateio.map((d) => (
                        <div
                          key={d.cotistaId}
                          className="flex items-center justify-between rounded-lg border border-border/80 bg-card p-2.5 text-xs shadow-2xs"
                        >
                          <div className="min-w-0 pr-2">
                            <span className="block truncate font-semibold text-foreground">
                              {d.cotistaNome}
                            </span>
                            <span className="text-[11px] font-medium text-primary tabular-nums">
                              {d.cotaNumero} • {d.percentual}%
                            </span>
                          </div>
                          <span className="font-bold text-foreground tabular-nums shrink-0">
                            {formatCurrencyBRL(d.valorRateado)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
