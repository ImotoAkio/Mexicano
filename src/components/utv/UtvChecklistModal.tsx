import React, { useState, useEffect } from "react";
import {
  Gauge,
  Fuel,
  Camera,
  AlertTriangle,
  CheckCircle,
  Upload,
  CheckCircle2,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { UtvUso, UtvVeiculo } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import {
  formatHorimetroDecimal,
  formatKm,
  calcularDelta,
} from "../../utils/utvUtils";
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
  Checkbox,
  Badge,
  toast,
} from "@/components/ui";

interface UtvChecklistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  uso: UtvUso | null;
  mode: "saida" | "devolucao" | "visualizar";
  veiculo?: UtvVeiculo | null;
}

export default function UtvChecklistModal({
  isOpen,
  onClose,
  onSuccess,
  uso,
  mode,
  veiculo,
}: UtvChecklistModalProps) {
  // Campos de Saída
  const [horaSaida, setHoraSaida] = useState("");
  const [kmInicial, setKmInicial] = useState<number | "">("");
  const [horimetroInicial, setHorimetroInicial] = useState<number | "">("");
  const [limpezaSaida, setLimpezaSaida] = useState<
    "limpo" | "regular" | "sujo"
  >("limpo");
  const [fotosSaida, setFotosSaida] = useState<string[]>([]);
  const [observacoesSaida, setObservacoesSaida] = useState("");
  const [operadorSaida, setOperadorSaida] = useState("");

  // Campos de Chegada
  const [horaChegada, setHoraChegada] = useState("");
  const [kmFinal, setKmFinal] = useState<number | "">("");
  const [horimetroFinal, setHorimetroFinal] = useState<number | "">("");
  const [limpezaChegada, setLimpezaChegada] = useState<
    "limpo" | "regular" | "sujo"
  >("limpo");
  const [tanqueCheioDevolvido, setTanqueCheioDevolvido] = useState(true);
  const [comprovanteAbastecimentoUrl, setComprovanteAbastecimentoUrl] =
    useState("");
  const [avarias, setAvarias] = useState("");
  const [fotosChegada, setFotosChegada] = useState<string[]>([]);
  const [observacoesChegada, setObservacoesChegada] = useState("");
  const [operadorChegada, setOperadorChegada] = useState("");

  // Estados de upload e submissão
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingComprovante, setUploadingComprovante] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && uso) {
      setError(null);
      const agoraHora = new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const currentAdminName =
        localStorage.getItem("admin_username") ||
        localStorage.getItem("admin_name") ||
        "Admin";

      // Inicializa saída
      setHoraSaida(uso.horaSaida || agoraHora);
      const initialKm =
        uso.kmInicial !== null && uso.kmInicial !== undefined
          ? uso.kmInicial
          : veiculo?.kmAtual || 0;
      const initialHorim =
        uso.horimetroInicial !== null && uso.horimetroInicial !== undefined
          ? uso.horimetroInicial
          : veiculo?.horimetroAtual || 0;
      setKmInicial(initialKm);
      setHorimetroInicial(initialHorim);
      setLimpezaSaida(uso.limpezaSaida || "limpo");
      setFotosSaida(uso.fotosSaida || []);
      setObservacoesSaida(uso.observacoesSaida || "");
      setOperadorSaida(uso.operadorSaida || currentAdminName);

      // Inicializa chegada
      setHoraChegada(uso.horaChegada || agoraHora);
      setKmFinal(
        uso.kmFinal !== null && uso.kmFinal !== undefined
          ? uso.kmFinal
          : initialKm
      );
      setHorimetroFinal(
        uso.horimetroFinal !== null && uso.horimetroFinal !== undefined
          ? uso.horimetroFinal
          : initialHorim
      );
      setLimpezaChegada(uso.limpezaChegada || "limpo");
      setTanqueCheioDevolvido(
        uso.tanqueCheioDevolvido !== undefined
          ? uso.tanqueCheioDevolvido
          : true
      );
      setComprovanteAbastecimentoUrl(uso.comprovanteAbastecimentoUrl || "");
      setAvarias(uso.avarias || "");
      setFotosChegada(uso.fotosChegada || []);
      setObservacoesChegada(uso.observacoesChegada || "");
      setOperadorChegada(uso.operadorChegada || currentAdminName);
    }
  }, [isOpen, uso, veiculo, mode]);

  if (!uso) return null;

  const deltaKm = calcularDelta(Number(kmInicial), Number(kmFinal));
  const deltaHoras = calcularDelta(
    Number(horimetroInicial),
    Number(horimetroFinal)
  );

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    isSaida: boolean
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingImage(true);
    setError(null);

    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const formData = new FormData();
        formData.append("image", files[i]);

        const res = await fetchWithAuth("/api/upload/checklist-image", {
          method: "POST",
          body: formData,
        });

        const data = await res.json();
        if (data.success && data.imageUrl) {
          uploadedUrls.push(data.imageUrl);
        }
      }

      if (isSaida) {
        setFotosSaida((prev) => [...prev, ...uploadedUrls]);
      } else {
        setFotosChegada((prev) => [...prev, ...uploadedUrls]);
      }
      if (uploadedUrls.length > 0) {
        toast.success(`${uploadedUrls.length} foto(s) anexada(s).`);
      }
    } catch (err: any) {
      setError("Erro ao enviar foto: " + (err.message || "Falha no upload."));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleComprovanteUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingComprovante(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("comprovante", file);

      const res = await fetchWithAuth("/api/upload/comprovante", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (data.success && data.url) {
        setComprovanteAbastecimentoUrl(data.url);
        toast.success("Comprovante de abastecimento anexado.");
      } else {
        setError(
          data.message || "Erro ao enviar comprovante de abastecimento."
        );
      }
    } catch (err: any) {
      setError("Falha ao enviar comprovante: " + err.message);
    } finally {
      setUploadingComprovante(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (mode === "saida") {
        if (kmInicial === "" || horimetroInicial === "") {
          setError("Informe o KM inicial e o Horímetro inicial.");
          setLoading(false);
          return;
        }

        const res = await fetchWithAuth("/api/utv/usos/retirada", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: uso.id,
            horaSaida,
            kmInicial: Number(kmInicial),
            horimetroInicial: Number(horimetroInicial),
            limpezaSaida,
            fotosSaida,
            observacoesSaida,
            operadorSaida,
          }),
        });

        const data = await res.json();
        if (!res.ok || data.error) {
          throw new Error(data.message || "Erro ao registrar saída.");
        }
        toast.success("Saída do UTV registrada com sucesso!");
      } else if (mode === "devolucao") {
        if (kmFinal === "" || horimetroFinal === "") {
          setError("Informe o KM final e o Horímetro final.");
          setLoading(false);
          return;
        }

        if (Number(kmFinal) < Number(kmInicial)) {
          setError(
            `KM final (${kmFinal}) não pode ser inferior ao KM inicial (${kmInicial}).`
          );
          setLoading(false);
          return;
        }

        if (Number(horimetroFinal) < Number(horimetroInicial)) {
          setError(
            `Horímetro final (${horimetroFinal} h) não pode ser inferior ao inicial (${horimetroInicial} h).`
          );
          setLoading(false);
          return;
        }

        if (!comprovanteAbastecimentoUrl) {
          setError(
            "É obrigatório anexar o comprovante de abastecimento no retorno (Regra Tanque Cheio → Tanque Cheio)."
          );
          setLoading(false);
          return;
        }

        const res = await fetchWithAuth("/api/utv/usos/devolucao", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: uso.id,
            horaChegada,
            kmFinal: Number(kmFinal),
            horimetroFinal: Number(horimetroFinal),
            limpezaChegada,
            tanqueCheioDevolvido,
            comprovanteAbastecimentoUrl,
            avarias,
            fotosChegada,
            observacoesChegada,
            operadorChegada,
          }),
        });

        const data = await res.json();
        if (!res.ok || data.error) {
          throw new Error(data.message || "Erro ao registrar devolução.");
        }
        toast.success("Devolução finalizada e franquia baixada!");
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || "Erro ao processar checklist.");
    } finally {
      setLoading(false);
    }
  };

  const isVisualizar = mode === "visualizar";

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto light-scrollbar">
        <DialogHeader>
          <div className="flex items-center gap-3 pr-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground border border-primary/15">
              <Gauge className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>
                  {mode === "saida" && "Checklist de Retirada (Saída)"}
                  {mode === "devolucao" && "Checklist de Devolução (Retorno)"}
                  {mode === "visualizar" && "Espelho Completo de Uso do UTV"}
                </DialogTitle>
                <Badge
                  variant={
                    mode === "saida"
                      ? "info"
                      : mode === "devolucao"
                      ? "success"
                      : "secondary"
                  }
                  size="sm"
                >
                  {mode === "saida"
                    ? "Saída"
                    : mode === "devolucao"
                    ? "Devolução"
                    : "Visualização"}
                </Badge>
              </div>
              <DialogDescription>
                {uso.cotistaNome || "Cotista"} ({uso.cotistaCota || "Cota"}) •
                Data: {uso.dataUso}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* SEÇÃO 1: RETIRADA / SAÍDA */}
          <div className="space-y-4 rounded-xl border border-border/80 bg-muted/40 p-4">
            <div className="flex items-center justify-between border-b border-border/70 pb-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <span className="size-2.5 rounded-full bg-sky-500" />
                <span>1. Dados de Retirada (Saída)</span>
              </div>
              {uso.horaSaida && (
                <span className="text-xs font-medium text-muted-foreground">
                  Saída às {uso.horaSaida}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="utv-chk-hora-saida">Horário de Saída</Label>
                <Input
                  id="utv-chk-hora-saida"
                  type="time"
                  value={horaSaida}
                  onChange={(e) => setHoraSaida(e.target.value)}
                  disabled={isVisualizar || mode === "devolucao"}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="utv-chk-km-ini">KM Inicial</Label>
                <Input
                  id="utv-chk-km-ini"
                  type="number"
                  step="0.1"
                  value={kmInicial}
                  onChange={(e) =>
                    setKmInicial(
                      e.target.value === "" ? "" : Number(e.target.value)
                    )
                  }
                  disabled={isVisualizar || mode === "devolucao"}
                  required
                  placeholder="0.0"
                  className="tabular-nums font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="utv-chk-horim-ini">Horímetro Inicial (h)</Label>
                <Input
                  id="utv-chk-horim-ini"
                  type="number"
                  step="0.1"
                  value={horimetroInicial}
                  onChange={(e) =>
                    setHorimetroInicial(
                      e.target.value === "" ? "" : Number(e.target.value)
                    )
                  }
                  disabled={isVisualizar || mode === "devolucao"}
                  required
                  placeholder="0.0"
                  className="tabular-nums font-semibold"
                />
                <span className="block text-[11px] text-muted-foreground tabular-nums">
                  {horimetroInicial !== ""
                    ? formatHorimetroDecimal(Number(horimetroInicial))
                    : "0.0 h"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label>Limpeza na Saída</Label>
                <Select
                  value={limpezaSaida}
                  onValueChange={(val) =>
                    setLimpezaSaida(val as "limpo" | "regular" | "sujo")
                  }
                  disabled={isVisualizar || mode === "devolucao"}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="limpo">
                      Limpo (Lavado / Pronto)
                    </SelectItem>
                    <SelectItem value="regular">
                      Regular (Poeira leve)
                    </SelectItem>
                    <SelectItem value="sujo">Sujo</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Combustível na Saída</Label>
                <div className="flex h-9 items-center gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Fuel className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Tanque 100% Cheio (Conferido)</span>
                </div>
              </div>
            </div>

            {/* Fotos de Saída */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Fotos da Retirada ({fotosSaida.length})</Label>
                {!isVisualizar && mode === "saida" && (
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline cursor-pointer">
                    <Camera className="size-3.5" />
                    <span>Adicionar Fotos</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={(e) => handlePhotoUpload(e, true)}
                      className="hidden"
                      disabled={uploadingImage}
                    />
                  </label>
                )}
              </div>

              {fotosSaida.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {fotosSaida.map((url, idx) => (
                    <div
                      key={idx}
                      className="relative group size-16 overflow-hidden rounded-lg border border-border"
                    >
                      <img
                        src={url}
                        alt="Foto saída"
                        className="h-full w-full object-cover"
                      />
                      {!isVisualizar && mode === "saida" && (
                        <button
                          type="button"
                          onClick={() =>
                            setFotosSaida(
                              fotosSaida.filter((_, i) => i !== idx)
                            )
                          }
                          className="absolute inset-0 flex items-center justify-center bg-destructive/80 text-white opacity-0 transition-opacity group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] italic text-muted-foreground">
                  Nenhuma foto anexada na saída.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="utv-chk-obs-saida">Observações de Saída</Label>
              <Textarea
                id="utv-chk-obs-saida"
                value={observacoesSaida}
                onChange={(e) => setObservacoesSaida(e.target.value)}
                disabled={isVisualizar || mode === "devolucao"}
                rows={2}
                placeholder="Ex: Pneus calibrados em 14 psi, nível de óleo OK..."
                className="min-h-[56px]"
              />
            </div>
          </div>

          {/* SEÇÃO 2: DEVOLUÇÃO / RETORNO */}
          {(mode === "devolucao" || isVisualizar) && (
            <div className="space-y-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/5">
              <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2 dark:border-emerald-500/20">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <span className="size-2.5 rounded-full bg-emerald-500" />
                  <span>2. Dados de Devolução (Retorno & Fechamento)</span>
                </div>
                {uso.horaChegada && (
                  <span className="text-xs font-medium text-muted-foreground">
                    Chegada às {uso.horaChegada}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="utv-chk-hora-cheg">Horário de Chegada</Label>
                  <Input
                    id="utv-chk-hora-cheg"
                    type="time"
                    value={horaChegada}
                    onChange={(e) => setHoraChegada(e.target.value)}
                    disabled={isVisualizar}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="utv-chk-km-fim">KM Final</Label>
                  <Input
                    id="utv-chk-km-fim"
                    type="number"
                    step="0.1"
                    value={kmFinal}
                    onChange={(e) =>
                      setKmFinal(
                        e.target.value === "" ? "" : Number(e.target.value)
                      )
                    }
                    disabled={isVisualizar}
                    required
                    placeholder="0.0"
                    className="tabular-nums font-semibold"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="utv-chk-horim-fim">
                    Horímetro Final (h)
                  </Label>
                  <Input
                    id="utv-chk-horim-fim"
                    type="number"
                    step="0.1"
                    value={horimetroFinal}
                    onChange={(e) =>
                      setHorimetroFinal(
                        e.target.value === "" ? "" : Number(e.target.value)
                      )
                    }
                    disabled={isVisualizar}
                    required
                    placeholder="0.0"
                    className="tabular-nums font-semibold"
                  />
                  <span className="block text-[11px] text-muted-foreground tabular-nums">
                    {horimetroFinal !== ""
                      ? formatHorimetroDecimal(Number(horimetroFinal))
                      : "0.0 h"}
                  </span>
                </div>
              </div>

              {/* CARD RESUMO DE USO REAL */}
              <div className="grid grid-cols-2 gap-4 rounded-xl border border-emerald-200/80 bg-card p-3.5 shadow-2xs dark:border-emerald-500/30">
                <div>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Distância Rodada (Δ KM)
                  </span>
                  <span className="text-lg font-bold text-foreground tabular-nums">
                    {formatKm(deltaKm)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Horas de Motor (Δ Horímetro)
                  </span>
                  <span className="text-lg font-bold text-primary tabular-nums">
                    {formatHorimetroDecimal(deltaHoras)}
                  </span>
                  <span className="block text-[10px] text-muted-foreground">
                    (0,1 h = 6 minutos)
                  </span>
                </div>
              </div>

              {/* Limpeza e Confirmação de Tanque Cheio */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Condição de Limpeza</Label>
                  <Select
                    value={limpezaChegada}
                    onValueChange={(val) =>
                      setLimpezaChegada(val as "limpo" | "regular" | "sujo")
                    }
                    disabled={isVisualizar}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="limpo">Limpo</SelectItem>
                      <SelectItem value="regular">
                        Regular (Poeira normal)
                      </SelectItem>
                      <SelectItem value="sujo">
                        Com muita lama / Necessita lavagem especial
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Regra Tanque Cheio → Cheio</Label>
                  <label className="flex h-9 items-center gap-2.5 rounded-lg border border-input bg-card px-3 text-xs font-semibold text-foreground cursor-pointer">
                    <Checkbox
                      checked={tanqueCheioDevolvido}
                      onCheckedChange={(checked) =>
                        setTanqueCheioDevolvido(Boolean(checked))
                      }
                      disabled={isVisualizar}
                    />
                    <span>Devolvido com Tanque 100% Cheio</span>
                  </label>
                </div>
              </div>

              {/* COMPROVANTE DE ABASTECIMENTO */}
              <div className="space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-500/35 dark:bg-amber-500/10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                    <Fuel className="size-4 text-amber-600 dark:text-amber-400" />
                    <span>Comprovante de Abastecimento (Obrigatório)</span>
                  </div>
                  {!isVisualizar && (
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300 cursor-pointer">
                      <Upload className="size-3.5" />
                      <span>
                        {uploadingComprovante
                          ? "Enviando..."
                          : comprovanteAbastecimentoUrl
                          ? "Substituir Anexo"
                          : "Anexar Cupom"}
                      </span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={handleComprovanteUpload}
                        className="hidden"
                        disabled={uploadingComprovante}
                      />
                    </label>
                  )}
                </div>

                {comprovanteAbastecimentoUrl ? (
                  <div className="flex items-center justify-between rounded-lg border border-amber-200/80 bg-card p-2 dark:border-amber-500/30">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate text-xs text-foreground">
                        Comprovante anexado com sucesso
                      </span>
                    </div>
                    <a
                      href={comprovanteAbastecimentoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0"
                    >
                      <span>Visualizar</span>
                      <ExternalLink className="size-3.5" />
                    </a>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    É obrigatório anexar o cupom/foto do posto comprovando que o
                    veículo retornou abastecido.
                  </p>
                )}
              </div>

              {/* Avarias */}
              <div className="space-y-1.5">
                <Label htmlFor="utv-chk-avarias">
                  Registro de Avarias / Incidentes na Trilha
                </Label>
                <Textarea
                  id="utv-chk-avarias"
                  value={avarias}
                  onChange={(e) => setAvarias(e.target.value)}
                  disabled={isVisualizar}
                  rows={2}
                  placeholder="Relate caso haja riscos na carenagem, furo de pneu, quebra de gaiola ou problemas mecânicos..."
                />
              </div>

              {/* Fotos de Chegada */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Fotos da Devolução ({fotosChegada.length})</Label>
                  {!isVisualizar && (
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer">
                      <Camera className="size-3.5" />
                      <span>Adicionar Fotos</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={(e) => handlePhotoUpload(e, false)}
                        className="hidden"
                        disabled={uploadingImage}
                      />
                    </label>
                  )}
                </div>

                {fotosChegada.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {fotosChegada.map((url, idx) => (
                      <div
                        key={idx}
                        className="relative group size-16 overflow-hidden rounded-lg border border-border"
                      >
                        <img
                          src={url}
                          alt="Foto devolução"
                          className="h-full w-full object-cover"
                        />
                        {!isVisualizar && (
                          <button
                            type="button"
                            onClick={() =>
                              setFotosChegada(
                                fotosChegada.filter((_, i) => i !== idx)
                              )
                            }
                            className="absolute inset-0 flex items-center justify-center bg-destructive/80 text-white opacity-0 transition-opacity group-hover:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] italic text-muted-foreground">
                    Nenhuma foto anexada na devolução.
                  </p>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 border-t border-border/80">
            <Button type="button" variant="outline" onClick={onClose}>
              Fechar
            </Button>

            {!isVisualizar && (
              <Button
                type="submit"
                variant={mode === "devolucao" ? "success" : "default"}
                isLoading={loading}
                disabled={uploadingImage || uploadingComprovante}
              >
                <CheckCircle className="size-4" />
                <span>
                  {mode === "saida"
                    ? "Liberar Veículo (Registrar Saída)"
                    : "Finalizar Devolução & Baixar Franquia"}
                </span>
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
