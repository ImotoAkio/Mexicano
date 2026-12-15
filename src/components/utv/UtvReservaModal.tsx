import React, { useState, useEffect, useMemo } from "react";
import { Calendar, AlertTriangle, CheckCircle, ShieldAlert } from "lucide-react";
import { UtvVeiculo, UtvCotista, UtvControleAnualItem } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Combobox,
  Badge,
  toast,
} from "@/components/ui";

interface UtvReservaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  veiculos: UtvVeiculo[];
  cotistas: UtvCotista[];
}

export default function UtvReservaModal({
  isOpen,
  onClose,
  onSuccess,
  veiculos,
  cotistas,
}: UtvReservaModalProps) {
  const [selectedVeiculoId, setSelectedVeiculoId] = useState("");
  const [selectedCotistaId, setSelectedCotistaId] = useState("");
  const [dataUso, setDataUso] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [observacoes, setObservacoes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [controleAnual, setControleAnual] = useState<UtvControleAnualItem[]>(
    []
  );
  const [loadingControle, setLoadingControle] = useState(false);

  const anoSelecionado = useMemo(() => {
    const parsed = parseInt(dataUso.split("-")[0], 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  }, [dataUso]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (veiculos.length > 0 && !selectedVeiculoId) {
      setSelectedVeiculoId(veiculos[0].id);
    }
  }, [isOpen, veiculos, selectedVeiculoId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadControleAnual = async () => {
      setLoadingControle(true);
      try {
        const res = await fetchWithAuth(
          `/api/utv/controle-anual?ano=${anoSelecionado}`
        );
        if (res.ok && active) {
          const data = await res.json();
          setControleAnual(data.controle || []);
        }
      } catch (e) {
        console.warn("Erro ao carregar controle anual:", e);
      } finally {
        if (active) setLoadingControle(false);
      }
    };
    loadControleAnual();
    return () => {
      active = false;
    };
  }, [isOpen, anoSelecionado]);

  const cotistaOptions = useMemo(
    () =>
      cotistas.map((c) => {
        const info = controleAnual.find((ctrl) => ctrl.cotistaId === c.id);
        const saldo = info ? info.saldoDisponivel : c.limiteDiasAnual || 30;
        return {
          value: c.id,
          label: `${c.cotaNumero} — ${c.nome}`,
          sublabel: `Saldo em ${anoSelecionado}: ${saldo} dias disponíveis`,
          keywords: `${c.nome} ${c.cotaNumero}`,
          badge: (
            <Badge
              variant={saldo <= 0 ? "destructive" : saldo <= 5 ? "warning" : "success"}
              size="sm"
            >
              {saldo}d
            </Badge>
          ),
        };
      }),
    [cotistas, controleAnual, anoSelecionado]
  );

  const cotistaSelecionadoControle = controleAnual.find(
    (c) => c.cotistaId === selectedCotistaId
  );
  const semSaldo =
    Boolean(cotistaSelecionadoControle) &&
    cotistaSelecionadoControle!.saldoDisponivel <= 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVeiculoId || !selectedCotistaId || !dataUso) {
      setError("Selecione o veículo, o cotista e a data de uso.");
      return;
    }

    if (semSaldo) {
      setError(
        "Cotista esgotou a franquia de 30 dias anuais. Saldo restante: 0 dias."
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetchWithAuth("/api/utv/usos/reservar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          veiculoId: selectedVeiculoId,
          cotistaId: selectedCotistaId,
          dataUso,
          observacoesSaida: observacoes,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.message || "Erro ao realizar reserva de UTV.");
      } else {
        toast.success("Reserva de UTV confirmada!");
        setObservacoes("");
        onSuccess();
        onClose();
      }
    } catch (err: any) {
      setError(err.message || "Erro de comunicação ao criar reserva.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto light-scrollbar">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground border border-primary/15">
              <Calendar className="size-5" />
            </div>
            <div>
              <DialogTitle>Nova Reserva de UTV</DialogTitle>
              <DialogDescription>
                Bloqueia 1 dia na franquia anual do cotista
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Selecionar Veículo */}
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
                    {v.nome} {v.modelo ? `(${v.modelo})` : ""} — KM:{" "}
                    {v.kmAtual || 0} | Horímetro: {v.horimetroAtual || 0}h
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Selecionar Cotista */}
          <div className="space-y-1.5">
            <Label>Cotista Responsável</Label>
            <Combobox
              options={cotistaOptions}
              value={selectedCotistaId}
              onValueChange={setSelectedCotistaId}
              placeholder={
                loadingControle
                  ? "Carregando saldo dos cotistas..."
                  : "Selecione o cotista..."
              }
              searchPlaceholder="Buscar cotista ou cota..."
              emptyText="Nenhum cotista encontrado."
            />

            {/* Informações da Franquia do Cotista */}
            {cotistaSelecionadoControle && (
              <div
                className={`mt-2 flex items-center justify-between gap-2 rounded-xl border p-3 text-xs font-medium ${
                  semSaldo
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-emerald-200/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                }`}
              >
                <div>
                  <span className="font-bold">Franquia 30 Dias: </span>
                  <span>
                    {cotistaSelecionadoControle.diasRealizados} realizados,{" "}
                    {cotistaSelecionadoControle.diasReservados} reservados.
                  </span>
                </div>
                <Badge
                  variant={semSaldo ? "destructive" : "success"}
                  size="sm"
                  className="tabular-nums"
                >
                  {cotistaSelecionadoControle.saldoDisponivel} dias livres
                </Badge>
              </div>
            )}
          </div>

          {/* Data de Uso */}
          <div className="space-y-1.5">
            <Label htmlFor="utv-res-data">Data de Utilização</Label>
            <Input
              id="utv-res-data"
              type="date"
              value={dataUso}
              onChange={(e) => setDataUso(e.target.value)}
              required
            />
            <p className="text-[11px] text-muted-foreground">
              Apenas 1 uso por dia por veículo. O ato de reservar bloqueia
              temporariamente o dia do cotista.
            </p>
          </div>

          {/* Observações da Reserva */}
          <div className="space-y-1.5">
            <Label htmlFor="utv-res-obs">
              Observações Pré-Reserva (Opcional)
            </Label>
            <Textarea
              id="utv-res-obs"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Ex: Cotista solicitou saída às 08h com destino Trilha da Serra..."
              rows={2}
            />
          </div>

          {/* Regras Operacionais Resumo */}
          <div className="space-y-1 rounded-xl border border-border/80 bg-muted/50 p-3 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <ShieldAlert className="size-3.5 text-primary" />
              <span>Regras de Operação do UTV:</span>
            </div>
            <p>
              • O saldo só será efetivamente baixado após a devolução e
              conferência (&quot;Realizado&quot;).
            </p>
            <p>
              • Retirada obrigatória com tanque 100% cheio e retorno 100%
              abastecido com comprovante.
            </p>
          </div>

          <DialogFooter className="pt-2 border-t border-border/80">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={loading}
              disabled={semSaldo}
            >
              <CheckCircle className="size-4" />
              <span>Confirmar Reserva</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
