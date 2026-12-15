import React, { useEffect, useState } from "react";
import {
  Briefcase,
  Camera,
  Check,
  Clock,
  CreditCard,
  FileText,
  Loader2,
  MapPin,
  Shield,
  Upload,
  X,
} from "lucide-react";
import { DPConfig, Funcionario, Turno } from "../../types";
import {
  DIAS_SEMANA_TURNOS,
  dpApi,
  formatCEP,
  formatCPF,
  formatPhone,
  getTurnosPreset,
} from "../../utils/dpUtils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsList,
  TabsTrigger,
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
  toast,
} from "@/components/ui";

interface DPColaboradorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    data: Partial<Funcionario>,
    existingId?: string
  ) => Promise<void> | void;
  initialData?: Funcionario | null;
  config: DPConfig;
}

type ModalTab = "dados" | "docs" | "contato" | "escala";

export default function DPColaboradorModal({
  isOpen,
  onClose,
  onSave,
  initialData,
  config,
}: DPColaboradorModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>("dados");
  const [form, setForm] = useState<Partial<Funcionario>>({});
  const [expDays, setExpDays] = useState<string>("");
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isLookingUpCep, setIsLookingUpCep] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab("dados");
    setErrorMsg(null);
    setExpDays("");
    if (initialData) {
      setForm({
        ...initialData,
        turnos: initialData.turnos ? [...initialData.turnos] : [],
      });
    } else {
      setForm({
        nome: "",
        cargo: "",
        setor: config.setores[0] || "Administrativo",
        status: "ativo",
        tipoContrato: "CLT",
        escalaTipo: "6x1",
        turnos: getTurnosPreset("6x1"),
        primeiroEmprego: false,
        dependentes: 0,
      });
    }
  }, [isOpen, initialData, config.setores]);

  const setField = <K extends keyof Funcionario>(
    key: K,
    value: Funcionario[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingPhoto(true);
    setErrorMsg(null);
    try {
      const res = await dpApi.uploadFile(file);
      setField("fotoUrl", res.url);
      toast.success("Foto enviada.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível enviar a foto.");
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = "";
    }
  };

  const handleCepChange = async (rawValue: string) => {
    const formatted = formatCEP(rawValue);
    setField("cep", formatted);
    const digits = formatted.replace(/\D/g, "");
    if (digits.length === 8) {
      setIsLookingUpCep(true);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
        if (res.ok) {
          const data = await res.json();
          if (!data.erro) {
            setForm((prev) => ({
              ...prev,
              cep: formatted,
              endereco: data.logradouro || prev.endereco || "",
              bairro: data.bairro || prev.bairro || "",
              cidade: data.localidade || prev.cidade || "",
              estado: data.uf || prev.estado || "",
            }));
          }
        }
      } catch {
        // Silencioso caso offline
      } finally {
        setIsLookingUpCep(false);
      }
    }
  };

  const applyExperienceDays = (daysVal: string, admissaoBase?: string) => {
    setExpDays(daysVal);
    const dias = parseInt(daysVal, 10);
    const adm = admissaoBase ?? form.admissao;
    if (!isNaN(dias) && dias > 0 && adm) {
      const [y, m, d] = adm.split("-").map(Number);
      if (y && m && d) {
        const dt = new Date(y, m - 1, d);
        dt.setDate(dt.getDate() + dias);
        const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(dt.getDate()).padStart(2, "0")}`;
        setField("contratoExperiencia", iso);
      }
    }
  };

  const toggleTurnoDia = (dia: number) => {
    const current = form.turnos || [];
    const exists = current.some((t) => t.dia === dia);
    if (exists) {
      setField(
        "turnos",
        current.filter((t) => t.dia !== dia)
      );
    } else {
      setField("turnos", [
        ...current,
        {
          dia,
          entrada: "08:00",
          pausaInicio: "12:00",
          pausaFim: "13:00",
          saida: "17:00",
        },
      ]);
    }
  };

  const updateTurnoField = (
    dia: number,
    field: keyof Turno,
    value: string
  ) => {
    const current = form.turnos || [];
    setField(
      "turnos",
      current.map((t) => (t.dia === dia ? { ...t, [field]: value } : t))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nome?.trim() || !form.cargo?.trim()) {
      setActiveTab("dados");
      setErrorMsg("Preencha Nome Completo e Cargo para continuar.");
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave(
        {
          ...form,
          nome: form.nome.trim(),
          cargo: form.cargo.trim(),
          setor: form.setor || config.setores[0] || "Administrativo",
        },
        initialData?.id
      );
      toast.success(
        initialData
          ? "Colaborador atualizado com sucesso."
          : "Colaborador cadastrado com sucesso."
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar colaborador.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const tabs: Array<{
    id: ModalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "dados", label: "Dados & Contrato", icon: Briefcase },
    { id: "docs", label: "Documentos & Habilitações", icon: FileText },
    { id: "contato", label: "Contato & Bancário", icon: MapPin },
    { id: "escala", label: "Escala & Fardamento", icon: Clock },
  ];

  const setoresList = Array.from(
    new Set([...(config.setores || []), ...(form.setor ? [form.setor] : [])])
  ).filter(Boolean);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-4xl max-h-[92dvh] flex flex-col p-0 overflow-hidden gap-0">
        {/* Header fixo */}
        <DialogHeader className="px-6 py-4 border-b border-border/80 bg-muted/30 shrink-0 pr-12">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
              {form.fotoUrl ? (
                <img
                  src={form.fotoUrl}
                  alt={form.nome || "Foto"}
                  className="size-full object-cover"
                />
              ) : (
                (form.nome?.trim().charAt(0) || "C").toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <DialogTitle className="truncate">
                {initialData
                  ? `Editar Colaborador — ${initialData.nome}`
                  : "Novo Colaborador"}
              </DialogTitle>
              <DialogDescription className="truncate">
                Preencha os dados funcionais, habilitações e jornada semanal.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Stepper / Tabs */}
        <div className="px-6 pt-2.5 border-b border-border/80 bg-card shrink-0">
          <Tabs
            value={activeTab}
            onValueChange={(val) => setActiveTab(val as ModalTab)}
            className="gap-0"
          >
            <TabsList variant="line" className="overflow-x-auto hide-scrollbar">
              {tabs.map((t) => {
                const Icon = t.icon;
                return (
                  <TabsTrigger key={t.id} value={t.id}>
                    <Icon className="size-3.5" />
                    <span>{t.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="flex-1 overflow-y-auto p-6 space-y-5 light-scrollbar">
            {errorMsg && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs font-medium text-destructive flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-destructive hover:opacity-75 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            )}

            {activeTab === "dados" && (
              <div className="space-y-5">
                {/* Foto + Identificação */}
                <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center p-4 rounded-xl bg-muted/40 border border-border/80">
                  <div className="relative size-16 rounded-2xl bg-card border border-border flex items-center justify-center overflow-hidden shrink-0">
                    {form.fotoUrl ? (
                      <img
                        src={form.fotoUrl}
                        alt="Foto do colaborador"
                        className="size-full object-cover"
                      />
                    ) : (
                      <Camera className="size-6 text-muted-foreground" />
                    )}
                    {isUploadingPhoto && (
                      <div className="absolute inset-0 bg-stone-950/50 flex items-center justify-center">
                        <Loader2 className="size-5 text-white animate-spin" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <div className="text-xs font-semibold text-foreground">
                      Foto do Colaborador
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Exibida no dossiê, crachá de impressão e escala de folgas.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="h-8 px-3 rounded-lg bg-card border border-border hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                        <Upload className="size-3.5" />
                        <span>
                          {form.fotoUrl ? "Trocar foto" : "Enviar foto"}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handlePhotoUpload}
                          disabled={isUploadingPhoto}
                        />
                      </label>
                      {form.fotoUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setField("fotoUrl", "")}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          Remover
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1.5">
                    <Label htmlFor="dp-col-nome">Nome Completo *</Label>
                    <Input
                      id="dp-col-nome"
                      type="text"
                      required
                      value={form.nome || ""}
                      onChange={(e) => setField("nome", e.target.value)}
                      placeholder="Ex: João Carlos da Silva"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Status Funcional</Label>
                    <Select
                      value={form.status || "ativo"}
                      onValueChange={(val) =>
                        setField("status", val as Funcionario["status"])
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ativo">Ativo</SelectItem>
                        <SelectItem value="experiencia">
                          Em Experiência
                        </SelectItem>
                        <SelectItem value="ferias">Em Férias</SelectItem>
                        <SelectItem value="afastado">Afastado</SelectItem>
                        <SelectItem value="desligado">Desligado</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Setor *</Label>
                    <Select
                      value={form.setor || setoresList[0] || undefined}
                      onValueChange={(val) => setField("setor", val)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o setor..." />
                      </SelectTrigger>
                      <SelectContent>
                        {setoresList.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-cargo">Cargo / Função *</Label>
                    <Input
                      id="dp-col-cargo"
                      type="text"
                      required
                      value={form.cargo || ""}
                      onChange={(e) => setField("cargo", e.target.value)}
                      placeholder="Ex: Marinheiro, Aux. Administrativo"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Tipo de Vínculo</Label>
                    <Select
                      value={form.tipoContrato || "CLT"}
                      onValueChange={(val) =>
                        setField(
                          "tipoContrato",
                          val as Funcionario["tipoContrato"]
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CLT">CLT</SelectItem>
                        <SelectItem value="PJ">PJ</SelectItem>
                        <SelectItem value="Temporário">Temporário</SelectItem>
                        <SelectItem value="Estágio">Estágio</SelectItem>
                        <SelectItem value="Diarista">Diarista</SelectItem>
                        <SelectItem value="Aprendiz">
                          Jovem Aprendiz
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-adm">Data de Admissão</Label>
                    <Input
                      id="dp-col-adm"
                      type="date"
                      value={form.admissao || ""}
                      onChange={(e) => {
                        setField("admissao", e.target.value);
                        if (expDays)
                          applyExperienceDays(expDays, e.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-exp-dias">
                      Calcular Experiência (dias)
                    </Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="dp-col-exp-dias"
                        type="number"
                        min={1}
                        placeholder="Ex: 45 ou 90"
                        value={expDays}
                        onChange={(e) => applyExperienceDays(e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyExperienceDays("45")}
                        className="h-9 px-2.5 text-[11px]"
                      >
                        45d
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyExperienceDays("90")}
                        className="h-9 px-2.5 text-[11px]"
                      >
                        90d
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-exp-fim">
                      Fim Contrato Experiência
                    </Label>
                    <Input
                      id="dp-col-exp-fim"
                      type="date"
                      value={form.contratoExperiencia || ""}
                      onChange={(e) =>
                        setField("contratoExperiencia", e.target.value)
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-sal">Salário Base</Label>
                    <Input
                      id="dp-col-sal"
                      type="text"
                      placeholder="Ex: 2.450,00"
                      value={form.salarioBase || ""}
                      onChange={(e) => setField("salarioBase", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-dep">Dependentes</Label>
                    <Input
                      id="dp-col-dep"
                      type="number"
                      min={0}
                      value={form.dependentes ?? 0}
                      onChange={(e) =>
                        setField("dependentes", Number(e.target.value || 0))
                      }
                    />
                  </div>

                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                      <Checkbox
                        checked={Boolean(form.primeiroEmprego)}
                        onCheckedChange={(checked) =>
                          setField("primeiroEmprego", Boolean(checked))
                        }
                      />
                      <span>Primeiro emprego (CTPS)</span>
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dp-col-obs">Observações Internas</Label>
                  <Textarea
                    id="dp-col-obs"
                    rows={2}
                    value={form.observacoes || ""}
                    onChange={(e) => setField("observacoes", e.target.value)}
                    placeholder="Anotações gerais sobre o contrato, restrições ou observações do DP..."
                    className="min-h-[60px] resize-none"
                  />
                </div>
              </div>
            )}

            {activeTab === "docs" && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-cpf">CPF</Label>
                    <Input
                      id="dp-col-cpf"
                      type="text"
                      value={form.cpf || ""}
                      onChange={(e) =>
                        setField("cpf", formatCPF(e.target.value))
                      }
                      placeholder="000.000.000-00"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-rg">RG</Label>
                    <Input
                      id="dp-col-rg"
                      type="text"
                      value={form.rg || ""}
                      onChange={(e) => setField("rg", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-rg-em">Emissão RG</Label>
                    <Input
                      id="dp-col-rg-em"
                      type="date"
                      value={form.rgEmissao || ""}
                      onChange={(e) => setField("rgEmissao", e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2 space-y-1.5">
                      <Label htmlFor="dp-col-rg-org">Órgão</Label>
                      <Input
                        id="dp-col-rg-org"
                        type="text"
                        placeholder="SSP"
                        value={form.rgOrgao || ""}
                        onChange={(e) => setField("rgOrgao", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-rg-uf">UF</Label>
                      <Input
                        id="dp-col-rg-uf"
                        type="text"
                        maxLength={2}
                        placeholder="BA"
                        value={form.rgUF || ""}
                        onChange={(e) =>
                          setField("rgUF", e.target.value.toUpperCase())
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-ctps">CTPS</Label>
                    <Input
                      id="dp-col-ctps"
                      type="text"
                      value={form.ctps || ""}
                      onChange={(e) => setField("ctps", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-pis">PIS / PASEP</Label>
                    <Input
                      id="dp-col-pis"
                      type="text"
                      value={form.pis || ""}
                      onChange={(e) => setField("pis", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-nasc">Data de Nascimento</Label>
                    <Input
                      id="dp-col-nasc"
                      type="date"
                      value={form.dataNascimento || ""}
                      onChange={(e) =>
                        setField("dataNascimento", e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Estado Civil</Label>
                    <Select
                      value={form.estadoCivil || "__none__"}
                      onValueChange={(val) =>
                        setField("estadoCivil", val === "__none__" ? "" : val)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Selecione</SelectItem>
                        <SelectItem value="Solteiro(a)">Solteiro(a)</SelectItem>
                        <SelectItem value="Casado(a)">Casado(a)</SelectItem>
                        <SelectItem value="União Estável">
                          União Estável
                        </SelectItem>
                        <SelectItem value="Divorciado(a)">
                          Divorciado(a)
                        </SelectItem>
                        <SelectItem value="Viúvo(a)">Viúvo(a)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="md:col-span-2 space-y-1.5">
                    <Label htmlFor="dp-col-fil">Filiação (Mãe / Pai)</Label>
                    <Input
                      id="dp-col-fil"
                      type="text"
                      value={form.filiacao || ""}
                      onChange={(e) => setField("filiacao", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-conj">Cônjuge</Label>
                    <Input
                      id="dp-col-conj"
                      type="text"
                      value={form.conjugue || ""}
                      onChange={(e) => setField("conjugue", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Grau de Instrução</Label>
                    <Select
                      value={form.grauInstrucao || "__none__"}
                      onValueChange={(val) =>
                        setField("grauInstrucao", val === "__none__" ? "" : val)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Selecione</SelectItem>
                        <SelectItem value="Ensino Fundamental">
                          Ensino Fundamental
                        </SelectItem>
                        <SelectItem value="Ensino Médio Completo">
                          Ensino Médio Completo
                        </SelectItem>
                        <SelectItem value="Ensino Técnico">
                          Ensino Técnico
                        </SelectItem>
                        <SelectItem value="Superior Incompleto">
                          Superior Incompleto
                        </SelectItem>
                        <SelectItem value="Superior Completo">
                          Superior Completo
                        </SelectItem>
                        <SelectItem value="Pós-Graduação">
                          Pós-Graduação
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Habilitações & Saúde Ocupacional */}
                <div className="pt-4 border-t border-border/80">
                  <h4 className="text-xs font-bold text-foreground mb-3 flex items-center gap-1.5">
                    <Shield className="size-4 text-primary" />
                    <span>
                      Habilitações (CNH / CHA Náutica) & ASO Ocupacional
                    </span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cnh">Número CNH</Label>
                      <Input
                        id="dp-col-cnh"
                        type="text"
                        value={form.cnhNumero || ""}
                        onChange={(e) => setField("cnhNumero", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cnh-cat">Categoria CNH</Label>
                      <Input
                        id="dp-col-cnh-cat"
                        type="text"
                        placeholder="Ex: AB, B, D"
                        value={form.cnhCategoria || ""}
                        onChange={(e) =>
                          setField("cnhCategoria", e.target.value.toUpperCase())
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cnh-val">Validade CNH</Label>
                      <Input
                        id="dp-col-cnh-val"
                        type="date"
                        value={form.cnhValidade || ""}
                        onChange={(e) =>
                          setField("cnhValidade", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-aso">Validade ASO (Exame)</Label>
                      <Input
                        id="dp-col-aso"
                        type="date"
                        value={form.asoValidade || ""}
                        onChange={(e) =>
                          setField("asoValidade", e.target.value)
                        }
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cha">
                        Número CHA / CIR (Marinha)
                      </Label>
                      <Input
                        id="dp-col-cha"
                        type="text"
                        value={form.chaNumero || ""}
                        onChange={(e) => setField("chaNumero", e.target.value)}
                      />
                    </div>
                    <div className="md:col-span-2 space-y-1.5">
                      <Label htmlFor="dp-col-cha-cat">Categoria Náutica</Label>
                      <Input
                        id="dp-col-cha-cat"
                        type="text"
                        placeholder="Ex: Arrais Amador + Motonauta / Marinheiro Aux. Convés"
                        value={form.chaCategoria || ""}
                        onChange={(e) =>
                          setField("chaCategoria", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cha-val">Validade CHA / CIR</Label>
                      <Input
                        id="dp-col-cha-val"
                        type="date"
                        value={form.chaValidade || ""}
                        onChange={(e) =>
                          setField("chaValidade", e.target.value)
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "contato" && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-cep">
                      CEP{" "}
                      {isLookingUpCep && (
                        <span className="text-primary font-normal">
                          (buscando...)
                        </span>
                      )}
                    </Label>
                    <Input
                      id="dp-col-cep"
                      type="text"
                      placeholder="00000-000"
                      value={form.cep || ""}
                      onChange={(e) => handleCepChange(e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1.5">
                    <Label htmlFor="dp-col-end">Logradouro (Rua / Av.)</Label>
                    <Input
                      id="dp-col-end"
                      type="text"
                      value={form.endereco || ""}
                      onChange={(e) => setField("endereco", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-num">Número / Complemento</Label>
                    <Input
                      id="dp-col-num"
                      type="text"
                      value={form.numero || ""}
                      onChange={(e) => setField("numero", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-bairro">Bairro</Label>
                    <Input
                      id="dp-col-bairro"
                      type="text"
                      value={form.bairro || ""}
                      onChange={(e) => setField("bairro", e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2 space-y-1.5">
                      <Label htmlFor="dp-col-cidade">Cidade</Label>
                      <Input
                        id="dp-col-cidade"
                        type="text"
                        value={form.cidade || ""}
                        onChange={(e) => setField("cidade", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-uf">UF</Label>
                      <Input
                        id="dp-col-uf"
                        type="text"
                        maxLength={2}
                        value={form.estado || ""}
                        onChange={(e) =>
                          setField("estado", e.target.value.toUpperCase())
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-tel">Telefone / WhatsApp</Label>
                    <Input
                      id="dp-col-tel"
                      type="text"
                      placeholder="(00) 00000-0000"
                      value={form.telefone || ""}
                      onChange={(e) =>
                        setField("telefone", formatPhone(e.target.value))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-email">E-mail</Label>
                    <Input
                      id="dp-col-email"
                      type="email"
                      placeholder="colaborador@email.com"
                      value={form.email || ""}
                      onChange={(e) => setField("email", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-emerg">Contato de Emergência</Label>
                    <Input
                      id="dp-col-emerg"
                      type="text"
                      placeholder="Nome — Telefone"
                      value={form.contatoEmergencia || ""}
                      onChange={(e) =>
                        setField("contatoEmergencia", e.target.value)
                      }
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-border/80">
                  <h4 className="text-xs font-bold text-foreground mb-3 flex items-center gap-1.5">
                    <CreditCard className="size-4 text-primary" />
                    <span>Pagamento & Dados Bancários</span>
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-pix">Chave PIX</Label>
                      <Input
                        id="dp-col-pix"
                        type="text"
                        placeholder="CPF, Celular, E-mail ou Aleatória"
                        value={form.chavePix || ""}
                        onChange={(e) => setField("chavePix", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-banco">
                        Banco / Agência / Conta
                      </Label>
                      <Input
                        id="dp-col-banco"
                        type="text"
                        placeholder="Ex: Nubank • Ag 0001 • CC 12345-6"
                        value={form.dadosBancarios || ""}
                        onChange={(e) =>
                          setField("dadosBancarios", e.target.value)
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "escala" && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label>Regime / Escala Padrão</Label>
                    <Select
                      value={form.escalaTipo || "6x1"}
                      onValueChange={(val) => {
                        const next = val as Funcionario["escalaTipo"];
                        setField("escalaTipo", next);
                        if (next !== "personalizada") {
                          setField("turnos", getTurnosPreset(next));
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="6x1">
                          Escala 6x1 (Seg a Sáb)
                        </SelectItem>
                        <SelectItem value="5x2">
                          Escala 5x2 (Seg a Sex)
                        </SelectItem>
                        <SelectItem value="12x36">Plantão 12x36</SelectItem>
                        <SelectItem value="personalizada">
                          Personalizada
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-lim-dom">
                      Limite Domingos/Mês{" "}
                      <span className="font-normal text-muted-foreground">
                        (opcional)
                      </span>
                    </Label>
                    <Input
                      id="dp-col-lim-dom"
                      type="number"
                      min={0}
                      placeholder={`Padrão DP (${config.maxDomingosMes})`}
                      value={form.limiteDomingosMes ?? ""}
                      onChange={(e) =>
                        setField(
                          "limiteDomingosMes",
                          e.target.value === ""
                            ? null
                            : Math.max(0, Number(e.target.value))
                        )
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dp-col-lim-sem">
                      Limite Semana/Mês{" "}
                      <span className="font-normal text-muted-foreground">
                        (opcional)
                      </span>
                    </Label>
                    <Input
                      id="dp-col-lim-sem"
                      type="number"
                      min={0}
                      placeholder={`Padrão DP (${config.maxSemanasMes})`}
                      value={form.limiteSemanasMes ?? ""}
                      onChange={(e) =>
                        setField(
                          "limiteSemanasMes",
                          e.target.value === ""
                            ? null
                            : Math.max(0, Number(e.target.value))
                        )
                      }
                    />
                  </div>
                </div>

                {/* Turnos por Dia da Semana */}
                <div className="border border-border/80 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-muted/50 border-b border-border/80 flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">
                      Horários por Dia da Semana
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Marque os dias trabalhados
                    </span>
                  </div>
                  <div className="divide-y divide-border/70">
                    {DIAS_SEMANA_TURNOS.map((d) => {
                      const turno = (form.turnos || []).find(
                        (t) => t.dia === d.dia
                      );
                      const checked = Boolean(turno);
                      return (
                        <div
                          key={d.dia}
                          className={`px-4 py-2.5 flex flex-wrap items-center gap-3 ${
                            checked ? "bg-card" : "bg-muted/30 opacity-75"
                          }`}
                        >
                          <label className="w-32 flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer shrink-0">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleTurnoDia(d.dia)}
                            />
                            <span>{d.label}</span>
                          </label>
                          {checked && turno ? (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <div className="flex items-center gap-1">
                                <span className="text-[11px] text-muted-foreground">
                                  Entrada
                                </span>
                                <Input
                                  type="time"
                                  value={turno.entrada}
                                  onChange={(e) =>
                                    updateTurnoField(
                                      d.dia,
                                      "entrada",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 w-auto px-2 text-xs"
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-[11px] text-muted-foreground">
                                  Pausa
                                </span>
                                <Input
                                  type="time"
                                  value={turno.pausaInicio || ""}
                                  onChange={(e) =>
                                    updateTurnoField(
                                      d.dia,
                                      "pausaInicio",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 w-auto px-2 text-xs"
                                />
                                <span className="text-muted-foreground">–</span>
                                <Input
                                  type="time"
                                  value={turno.pausaFim || ""}
                                  onChange={(e) =>
                                    updateTurnoField(
                                      d.dia,
                                      "pausaFim",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 w-auto px-2 text-xs"
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-[11px] text-muted-foreground">
                                  Saída
                                </span>
                                <Input
                                  type="time"
                                  value={turno.saida}
                                  onChange={(e) =>
                                    updateTurnoField(
                                      d.dia,
                                      "saida",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 w-auto px-2 text-xs"
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground italic">
                              Folga / Sem expediente
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Fardamento */}
                <div className="pt-2">
                  <h4 className="text-xs font-bold text-foreground mb-3">
                    Tamanhos de Fardamento & EPI
                  </h4>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-calca">Calça</Label>
                      <Input
                        id="dp-col-calca"
                        type="text"
                        placeholder="Ex: 42 ou M"
                        value={form.tamanhoCalca || ""}
                        onChange={(e) =>
                          setField("tamanhoCalca", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-camisa">Camisa</Label>
                      <Input
                        id="dp-col-camisa"
                        type="text"
                        placeholder="Ex: G"
                        value={form.tamanhoCamisa || ""}
                        onChange={(e) =>
                          setField("tamanhoCamisa", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-bota">Bota / Calçado</Label>
                      <Input
                        id="dp-col-bota"
                        type="text"
                        placeholder="Ex: 41"
                        value={form.tamanhoBota || ""}
                        onChange={(e) =>
                          setField("tamanhoBota", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dp-col-cinto">Cinto</Label>
                      <Input
                        id="dp-col-cinto"
                        type="text"
                        placeholder="Ex: 110cm"
                        value={form.tamanhoCinto || ""}
                        onChange={(e) =>
                          setField("tamanhoCinto", e.target.value)
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer fixo */}
          <DialogFooter className="px-6 py-3.5 border-t border-border/80 bg-muted/30 flex items-center justify-between gap-3 shrink-0 sm:justify-between">
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              Campos com * são obrigatórios.
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                <Check className="size-3.5" />
                <span>
                  {initialData ? "Salvar Alterações" : "Cadastrar Colaborador"}
                </span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
