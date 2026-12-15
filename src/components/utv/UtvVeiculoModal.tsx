import React, { useState, useEffect } from "react";
import { Truck, AlertTriangle, CheckCircle, Upload } from "lucide-react";
import { UtvVeiculo } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import { formatHorimetroDecimal } from "../../utils/utvUtils";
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
  toast,
} from "@/components/ui";

interface UtvVeiculoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  veiculoToEdit?: UtvVeiculo | null;
}

export default function UtvVeiculoModal({
  isOpen,
  onClose,
  onSuccess,
  veiculoToEdit,
}: UtvVeiculoModalProps) {
  const [nome, setNome] = useState("");
  const [modelo, setModelo] = useState("");
  const [ano, setAno] = useState<number | "">(new Date().getFullYear());
  const [placaChassi, setPlacaChassi] = useState("");
  const [kmAtual, setKmAtual] = useState<number | "">(0);
  const [horimetroAtual, setHorimetroAtual] = useState<number | "">(0);
  const [status, setStatus] = useState<"disponivel" | "em_uso" | "manutencao">(
    "disponivel"
  );
  const [imagemUrl, setImagemUrl] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      if (veiculoToEdit) {
        setNome(veiculoToEdit.nome || "");
        setModelo(veiculoToEdit.modelo || "");
        setAno(veiculoToEdit.ano || new Date().getFullYear());
        setPlacaChassi(veiculoToEdit.placa_chassi || "");
        setKmAtual(
          veiculoToEdit.kmAtual !== undefined ? veiculoToEdit.kmAtual : 0
        );
        setHorimetroAtual(
          veiculoToEdit.horimetroAtual !== undefined
            ? veiculoToEdit.horimetroAtual
            : 0
        );
        setStatus(veiculoToEdit.status || "disponivel");
        setImagemUrl(veiculoToEdit.imagemUrl || "");
        setObservacoes(veiculoToEdit.observacoes || "");
      } else {
        setNome("UTV Can-Am Maverick X3");
        setModelo("Maverick X3 Turbo");
        setAno(new Date().getFullYear());
        setPlacaChassi("");
        setKmAtual(0);
        setHorimetroAtual(0);
        setStatus("disponivel");
        setImagemUrl("");
        setObservacoes("");
      }
    }
  }, [isOpen, veiculoToEdit]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("image", file);

      const res = await fetchWithAuth("/api/upload/boat-image", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (data.success && data.imageUrl) {
        setImagemUrl(data.imageUrl);
        toast.success("Foto do veículo enviada.");
      } else {
        setError(data.message || "Erro ao enviar foto do veículo.");
      }
    } catch (err: any) {
      setError("Falha ao enviar imagem: " + err.message);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome) {
      setError("O nome do veículo é obrigatório.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetchWithAuth("/api/utv/veiculos/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: veiculoToEdit?.id,
          nome,
          modelo,
          ano: ano !== "" ? Number(ano) : null,
          placa_chassi: placaChassi,
          kmAtual: kmAtual !== "" ? Number(kmAtual) : 0,
          horimetroAtual: horimetroAtual !== "" ? Number(horimetroAtual) : 0,
          status,
          imagemUrl,
          observacoes,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.message || "Erro ao salvar veículo UTV.");
      } else {
        toast.success(
          veiculoToEdit
            ? "Veículo UTV atualizado com sucesso!"
            : "Veículo UTV cadastrado com sucesso!"
        );
        onSuccess();
        onClose();
      }
    } catch (err: any) {
      setError(err.message || "Erro de comunicação ao salvar veículo.");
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
              <Truck className="size-5" />
            </div>
            <div>
              <DialogTitle>
                {veiculoToEdit ? "Editar Veículo UTV" : "Novo Veículo UTV"}
              </DialogTitle>
              <DialogDescription>
                Cadastro da máquina de trilha e métricas operacionais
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

          {/* Nome e Modelo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-nome">Nome do Veículo</Label>
              <Input
                id="utv-veic-nome"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                placeholder="Ex: UTV Can-Am 01"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-modelo">Modelo / Fabricante</Label>
              <Input
                id="utv-veic-modelo"
                type="text"
                value={modelo}
                onChange={(e) => setModelo(e.target.value)}
                placeholder="Ex: Can-Am Maverick X3"
              />
            </div>
          </div>

          {/* Ano e Placa/Chassi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-ano">Ano de Fabricação</Label>
              <Input
                id="utv-veic-ano"
                type="number"
                value={ano}
                onChange={(e) =>
                  setAno(e.target.value === "" ? "" : Number(e.target.value))
                }
                placeholder="2024"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-chassi">N° Chassi / Placa</Label>
              <Input
                id="utv-veic-chassi"
                type="text"
                value={placaChassi}
                onChange={(e) => setPlacaChassi(e.target.value)}
                placeholder="Ex: 3JBL... / ABC-1234"
              />
            </div>
          </div>

          {/* Métricas: KM e Horímetro */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border/80 bg-muted/50 p-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-km">Quilometragem Atual (KM)</Label>
              <Input
                id="utv-veic-km"
                type="number"
                step="0.1"
                value={kmAtual}
                onChange={(e) =>
                  setKmAtual(
                    e.target.value === "" ? "" : Number(e.target.value)
                  )
                }
                placeholder="0.0"
                className="tabular-nums font-semibold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-veic-horim">
                Horímetro Atual (Horas decimais)
              </Label>
              <Input
                id="utv-veic-horim"
                type="number"
                step="0.1"
                value={horimetroAtual}
                onChange={(e) =>
                  setHorimetroAtual(
                    e.target.value === "" ? "" : Number(e.target.value)
                  )
                }
                placeholder="0.0"
                className="tabular-nums font-semibold"
              />
              <span className="block text-[11px] font-medium text-primary tabular-nums">
                {horimetroAtual !== ""
                  ? formatHorimetroDecimal(Number(horimetroAtual))
                  : "0.0 h"}
              </span>
            </div>
          </div>

          {/* Status Operacional */}
          <div className="space-y-1.5">
            <Label>Status Operacional</Label>
            <Select
              value={status}
              onValueChange={(val) =>
                setStatus(val as "disponivel" | "em_uso" | "manutencao")
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Selecione o status..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="disponivel">
                  Disponível para Trilha
                </SelectItem>
                <SelectItem value="em_uso">Em Uso (Em Trilha)</SelectItem>
                <SelectItem value="manutencao">
                  Em Manutenção / Revisão
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Foto do UTV */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Foto do Veículo</Label>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline cursor-pointer">
                <Upload className="size-3.5" />
                <span>{uploadingImage ? "Enviando..." : "Upload Imagem"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                  disabled={uploadingImage}
                />
              </label>
            </div>
            {imagemUrl && (
              <div className="h-32 w-full overflow-hidden rounded-xl border border-border">
                <img
                  src={imagemUrl}
                  alt="UTV"
                  className="h-full w-full object-cover"
                />
              </div>
            )}
          </div>

          {/* Observações */}
          <div className="space-y-1.5">
            <Label htmlFor="utv-veic-obs">Observações Adicionais</Label>
            <Textarea
              id="utv-veic-obs"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              rows={2}
              placeholder="Detalhes mecânicos, histórico de revisão, acessórios instalados..."
            />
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
              disabled={uploadingImage}
            >
              <CheckCircle className="size-4" />
              <span>Salvar Veículo</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
