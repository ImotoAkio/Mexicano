import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  Clock,
  Edit2,
  ExternalLink,
  FilePlus2,
  FileText,
  History,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  UserMinus,
  X,
} from "lucide-react";
import { epiDB, folgaDB, funcionarioDB, onDbUpdate } from "../../db";
import {
  DPConfig,
  EpiEntrega,
  Folga,
  Funcionario,
  FuncionarioDocumento,
  FuncionarioOcorrencia,
  Turno,
} from "../../types";
import {
  calcTempoCasa,
  computeEmployeeAlerts,
  DEFAULT_DP_CONFIG,
  DIAS_SEMANA_TURNOS,
  DOCUMENTO_CATEGORIAS,
  dpApi,
  FOLGA_TIPO_META,
  formatCEP,
  formatCPF,
  formatDateBR,
  formatPhone,
  getExpiryStatus,
  getTodayLocalISO,
  getTurnosPreset,
  getWhatsAppLink,
  normalizeSalaryDisplay,
  OCORRENCIA_TIPOS,
  parseLocalDate,
  STATUS_FUNCIONARIO_META,
  validateFolgaAgainstRules,
} from "../../utils/dpUtils";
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
  Checkbox,
  Badge,
  Tabs,
  TabsList,
  TabsTrigger,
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

interface FuncionarioPerfilProps {
  funcionario: Funcionario;
  funcionarios?: Funcionario[];
  config?: DPConfig;
  onBack: () => void;
  onUpdate: () => void;
  onNavigateToEpi?: (funcionarioId: string) => void;
}

type DossieTab =
  | "dados"
  | "escala"
  | "folgas"
  | "documentos"
  | "ocorrencias"
  | "epis";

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

export default function FuncionarioPerfil({
  funcionario,
  funcionarios = [],
  config = DEFAULT_DP_CONFIG,
  onBack,
  onUpdate,
  onNavigateToEpi,
}: FuncionarioPerfilProps) {
  const [activeTab, setActiveTab] = useState<DossieTab>("dados");
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<Funcionario>(funcionario);
  const [epis, setEpis] = useState<EpiEntrega[]>([]);
  const [folgas, setFolgas] = useState<Folga[]>([]);
  const [documentos, setDocumentos] = useState<FuncionarioDocumento[]>([]);
  const [ocorrencias, setOcorrencias] = useState<FuncionarioOcorrencia[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadingOcos, setLoadingOcos] = useState(true);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Modal de Folga rápida do colaborador
  const [isFolgaModalOpen, setIsFolgaModalOpen] = useState(false);
  const [folgaForm, setFolgaForm] = useState<{
    id?: string;
    data: string;
    dataFim: string;
    tipo: Folga["tipo"];
    status: Folga["status"];
    feriadoTrabalhado: string;
    observacao: string;
  }>({
    data: getTodayLocalISO(),
    dataFim: "",
    tipo: "semana",
    status: "aprovada",
    feriadoTrabalhado: "",
    observacao: "",
  });

  // Form Documento
  const [isDocFormOpen, setIsDocFormOpen] = useState(false);
  const [docTitulo, setDocTitulo] = useState("");
  const [docCategoria, setDocCategoria] = useState(DOCUMENTO_CATEGORIAS[0]);
  const [docEmissao, setDocEmissao] = useState("");
  const [docValidade, setDocValidade] = useState("");
  const [docObs, setDocObs] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [isSavingDoc, setIsSavingDoc] = useState(false);

  // Form Ocorrência
  const [isOcoFormOpen, setIsOcoFormOpen] = useState(false);
  const [ocoTipo, setOcoTipo] =
    useState<FuncionarioOcorrencia["tipo"]>("anotacao");
  const [ocoTitulo, setOcoTitulo] = useState("");
  const [ocoData, setOcoData] = useState(getTodayLocalISO());
  const [ocoDataFim, setOcoDataFim] = useState("");
  const [ocoDescricao, setOcoDescricao] = useState("");
  const [ocoFile, setOcoFile] = useState<File | null>(null);
  const [isSavingOco, setIsSavingOco] = useState(false);

  // Modal Desligamento
  const [isTerminateModalOpen, setIsTerminateModalOpen] = useState(false);
  const [termData, setTermData] = useState(getTodayLocalISO());
  const [termMotivo, setTermMotivo] = useState("");

  const { confirm, ConfirmDialogElement } = useConfirm();

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    if (type === "error") toast.error(msg);
    else toast.success(msg);
  };

  useEffect(() => {
    setFormData({
      ...funcionario,
      turnos: funcionario.turnos ? [...funcionario.turnos] : [],
    });
    setIsEditing(false);
  }, [funcionario]);

  const loadLocalSubData = () => {
    setEpis(epiDB.getByFuncionarioId(funcionario.id));
    setFolgas(folgaDB.getByFuncionarioId(funcionario.id));
  };

  useEffect(() => {
    loadLocalSubData();
    const unsub = onDbUpdate(() => loadLocalSubData());
    return () => unsub();
  }, [funcionario.id]);

  useEffect(() => {
    let active = true;
    setLoadingDocs(true);
    setLoadingOcos(true);
    dpApi.getDocumentos(funcionario.id).then((res) => {
      if (active) {
        setDocumentos(res);
        setLoadingDocs(false);
      }
    });
    dpApi.getOcorrencias(funcionario.id).then((res) => {
      if (active) {
        setOcorrencias(res);
        setLoadingOcos(false);
      }
    });
    return () => {
      active = false;
    };
  }, [funcionario.id]);

  const allFuncionarios =
    funcionarios.length > 0 ? funcionarios : [funcionario];
  const allFolgas = folgaDB.getAll();

  const employeeAlerts = useMemo(
    () => computeEmployeeAlerts(funcionario, documentos, config),
    [funcionario, documentos, config]
  );

  const monthLeaveSummary = useMemo(() => {
    const now = new Date();
    const m = now.getMonth();
    const y = now.getFullYear();
    const doMes = folgas.filter((f) => {
      if (f.status === "rejeitada") return false;
      const dt = parseLocalDate(f.data);
      return dt && dt.getMonth() === m && dt.getFullYear() === y;
    });
    const domingos = doMes.filter((f) => f.tipo === "domingo").length;
    const semanas = doMes.filter((f) => f.tipo === "semana").length;
    const maxDom =
      funcionario.limiteDomingosMes !== null &&
      funcionario.limiteDomingosMes !== undefined
        ? funcionario.limiteDomingosMes
        : config.maxDomingosMes;
    const maxSem =
      funcionario.limiteSemanasMes !== null &&
      funcionario.limiteSemanasMes !== undefined
        ? funcionario.limiteSemanasMes
        : config.maxSemanasMes;
    return {
      totalMes: doMes.length,
      domingos,
      semanas,
      maxDom,
      maxSem,
      monthLabel: now.toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      }),
    };
  }, [folgas, funcionario, config]);

  const folgaValidation = useMemo(() => {
    if (!isFolgaModalOpen) return null;
    return validateFolgaAgainstRules({
      funcionario,
      funcionarios: allFuncionarios,
      folgas: allFolgas,
      config,
      data: folgaForm.data,
      tipo: folgaForm.tipo,
      status: folgaForm.status,
      editingFolgaId: folgaForm.id,
    });
  }, [
    isFolgaModalOpen,
    folgaForm,
    funcionario,
    allFuncionarios,
    allFolgas,
    config,
  ]);

  const handleFieldChange = (name: keyof Funcionario, value: any) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSaveDados = async () => {
    if (!formData.nome?.trim() || !formData.cargo?.trim()) {
      showToast("Nome e cargo são obrigatórios.", "error");
      return;
    }
    try {
      funcionarioDB.update(funcionario.id, {
        ...formData,
        nome: formData.nome.trim(),
        cargo: formData.cargo.trim(),
      });
      setIsEditing(false);
      onUpdate();
      showToast("Ficha cadastral atualizada.");
    } catch (err) {
      console.error(err);
      showToast("Erro ao salvar alterações.", "error");
    }
  };

  const handleQuickPhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingPhoto(true);
    try {
      const uploaded = await dpApi.uploadFile(file);
      funcionarioDB.update(funcionario.id, { fotoUrl: uploaded.url });
      setFormData((prev) => ({ ...prev, fotoUrl: uploaded.url }));
      onUpdate();
      showToast("Foto atualizada.");
    } catch (err: any) {
      showToast(err?.message || "Falha ao enviar foto.", "error");
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = "";
    }
  };

  const handleQuickStatusChange = (
    nextStatus: NonNullable<Funcionario["status"]>
  ) => {
    if (nextStatus === "desligado") {
      setIsTerminateModalOpen(true);
      return;
    }
    funcionarioDB.update(funcionario.id, { status: nextStatus });
    onUpdate();
    showToast(
      `Status alterado para ${STATUS_FUNCIONARIO_META[nextStatus].label}.`
    );
  };

  const handleConfirmTerminate = async (e: React.FormEvent) => {
    e.preventDefault();
    funcionarioDB.update(funcionario.id, {
      status: "desligado",
      dataDesligamento: termData,
      motivoDesligamento: termMotivo || "Desligamento registrado no DP",
    });
    try {
      const created = await dpApi.saveOcorrencia(funcionario.id, {
        tipo: "desligamento",
        titulo: "Desligamento registrado",
        data: termData,
        descricao: termMotivo || "Encerramento do vínculo contratual.",
      });
      setOcorrencias((prev) => [created, ...prev]);
    } catch {
      // Não bloqueia o desligamento se falhar o log
    }
    setIsTerminateModalOpen(false);
    setTermMotivo("");
    onUpdate();
    showToast("Colaborador marcado como desligado.");
  };

  const handleDeleteFuncionario = async () => {
    const ok = await confirm({
      title: "Excluir colaborador",
      description: `Remover definitivamente o cadastro de ${funcionario.nome}? Isso excluirá também suas folgas, documentos, ocorrências e EPIs vinculados.`,
      confirmLabel: "Excluir definitivamente",
      variant: "destructive",
    });
    if (!ok) return;
    funcionarioDB.delete(funcionario.id);
    toast.success("Cadastro do colaborador removido.");
    onUpdate();
    onBack();
  };

  const toggleTurnoDia = (dia: number) => {
    const current = formData.turnos || [];
    const exists = current.some((t) => t.dia === dia);
    const next = exists
      ? current.filter((t) => t.dia !== dia)
      : [
          ...current,
          {
            dia,
            entrada: "08:00",
            pausaInicio: "12:00",
            pausaFim: "13:00",
            saida: "17:00",
          },
        ];
    setFormData((prev) => ({ ...prev, turnos: next }));
  };

  const updateTurno = (dia: number, field: keyof Turno, val: string) => {
    setFormData((prev) => ({
      ...prev,
      turnos: (prev.turnos || []).map((t) =>
        t.dia === dia ? { ...t, [field]: val } : t
      ),
    }));
  };

  const handleSaveEscala = () => {
    funcionarioDB.update(funcionario.id, {
      escalaTipo: formData.escalaTipo || "6x1",
      turnos: formData.turnos || [],
      limiteDomingosMes: formData.limiteDomingosMes ?? null,
      limiteSemanasMes: formData.limiteSemanasMes ?? null,
    });
    onUpdate();
    showToast("Escala e turnos salvos.");
  };

  const handleSaveFolga = (e: React.FormEvent) => {
    e.preventDefault();
    if (folgaValidation?.blockingError) {
      showToast(folgaValidation.blockingError, "error");
      return;
    }
    if (
      folgaForm.tipo === "compensacao_feriado" &&
      !folgaForm.feriadoTrabalhado
    ) {
      showToast("Informe a data do feriado trabalhado.", "error");
      return;
    }
    const payload = {
      funcionarioId: funcionario.id,
      data: folgaForm.data,
      dataFim: folgaForm.dataFim || undefined,
      tipo: folgaForm.tipo,
      status: folgaForm.status,
      feriadoTrabalhado:
        folgaForm.tipo === "compensacao_feriado"
          ? folgaForm.feriadoTrabalhado
          : undefined,
      observacao: folgaForm.observacao || undefined,
    };
    if (folgaForm.id) {
      folgaDB.update(folgaForm.id, payload);
      showToast("Folga atualizada.");
    } else {
      folgaDB.create(payload);
      showToast("Folga lançada com sucesso.");
    }
    setIsFolgaModalOpen(false);
    loadLocalSubData();
  };

  const handleDeleteFolga = async (folgaId: string) => {
    const ok = await confirm({
      title: "Excluir registro de folga",
      description: "Deseja excluir este registro de folga do colaborador?",
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;
    folgaDB.delete(folgaId);
    showToast("Folga removida.");
  };

  const handleSaveDocumento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitulo.trim() || !docFile) {
      showToast("Informe o título e selecione um arquivo.", "error");
      return;
    }
    setIsSavingDoc(true);
    try {
      const up = await dpApi.uploadFile(docFile);
      const saved = await dpApi.saveDocumento(funcionario.id, {
        titulo: docTitulo.trim(),
        categoria: docCategoria,
        url: up.url,
        nomeArquivo: up.fileName,
        mimeType: up.mimeType,
        dataEmissao: docEmissao || undefined,
        dataValidade: docValidade || undefined,
        observacao: docObs || undefined,
      });
      setDocumentos((prev) => [saved, ...prev]);
      setDocTitulo("");
      setDocEmissao("");
      setDocValidade("");
      setDocObs("");
      setDocFile(null);
      setIsDocFormOpen(false);
      onUpdate();
      showToast("Documento anexado ao dossiê.");
    } catch (err: any) {
      showToast(err?.message || "Erro ao enviar documento.", "error");
    } finally {
      setIsSavingDoc(false);
    }
  };

  const handleDeleteDocumento = async (docId: string) => {
    const ok = await confirm({
      title: "Remover documento",
      description: "Remover este documento do dossiê do colaborador?",
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;
    try {
      await dpApi.deleteDocumento(docId);
      setDocumentos((prev) => prev.filter((d) => d.id !== docId));
      onUpdate();
      showToast("Documento removido.");
    } catch {
      showToast("Erro ao remover documento.", "error");
    }
  };

  const handleSaveOcorrencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ocoTitulo.trim() || !ocoData) {
      showToast("Informe título e data da ocorrência.", "error");
      return;
    }
    setIsSavingOco(true);
    try {
      let anexoUrl: string | undefined;
      if (ocoFile) {
        const up = await dpApi.uploadFile(ocoFile);
        anexoUrl = up.url;
      }
      const saved = await dpApi.saveOcorrencia(funcionario.id, {
        tipo: ocoTipo,
        titulo: ocoTitulo.trim(),
        data: ocoData,
        dataFim: ocoDataFim || undefined,
        descricao: ocoDescricao || undefined,
        anexoUrl,
      });
      setOcorrencias((prev) => [saved, ...prev]);
      setOcoTitulo("");
      setOcoDataFim("");
      setOcoDescricao("");
      setOcoFile(null);
      setIsOcoFormOpen(false);
      showToast("Ocorrência registrada no histórico.");
    } catch (err: any) {
      showToast(err?.message || "Erro ao registrar ocorrência.", "error");
    } finally {
      setIsSavingOco(false);
    }
  };

  const handleDeleteOcorrencia = async (ocoId: string) => {
    const ok = await confirm({
      title: "Remover ocorrência",
      description: "Remover esta ocorrência do histórico do colaborador?",
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;
    try {
      await dpApi.deleteOcorrencia(ocoId);
      setOcorrencias((prev) => prev.filter((o) => o.id !== ocoId));
      showToast("Ocorrência removida.");
    } catch {
      showToast("Erro ao remover ocorrência.", "error");
    }
  };

  const handleDeleteEpi = async (epiId: string) => {
    const ok = await confirm({
      title: "Remover EPI",
      description: "Remover este EPI do colaborador?",
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;
    await epiDB.delete(epiId);
    loadLocalSubData();
    showToast("EPI removido.");
  };

  const stKey = funcionario.status || "ativo";
  const statusMeta = STATUS_FUNCIONARIO_META[stKey];
  const waLink = getWhatsAppLink(funcionario.telefone);
  const setoresList = Array.from(
    new Set([
      ...(config.setores || []),
      ...(formData.setor ? [formData.setor] : []),
    ])
  ).filter(Boolean);

  const dossieTabs: Array<{
    id: DossieTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: "dados", label: "Ficha Cadastral", icon: User },
    { id: "escala", label: "Escala & Turnos", icon: Clock },
    {
      id: "folgas",
      label: "Folgas & Ausências",
      icon: Calendar,
      count: folgas.length,
    },
    {
      id: "documentos",
      label: "Documentos",
      icon: FileText,
      count: documentos.length,
    },
    {
      id: "ocorrencias",
      label: "Ocorrências",
      icon: History,
      count: ocorrencias.length,
    },
    { id: "epis", label: "EPIs", icon: Shield, count: epis.length },
  ];

  return (
    <div className="space-y-5" id="print-area">
      {ConfirmDialogElement}

      {/* Header Executivo do Dossiê */}
      <Card className="print:border-0 print:shadow-none">
        <CardContent className="p-4 sm:p-5 print:p-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={onBack}
                className="shrink-0 print:hidden"
                title="Voltar para lista"
              >
                <ArrowLeft className="size-4" />
              </Button>

              <div className="relative group size-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-lg shrink-0 overflow-hidden">
                {formData.fotoUrl ? (
                  <img
                    src={formData.fotoUrl}
                    alt={funcionario.nome}
                    className="size-full object-cover"
                  />
                ) : (
                  funcionario.nome.charAt(0).toUpperCase()
                )}
                <label
                  className="absolute inset-0 bg-stone-950/55 opacity-0 group-hover:opacity-100 flex items-center justify-center cursor-pointer transition-opacity print:hidden"
                  title="Alterar foto"
                >
                  {isUploadingPhoto ? (
                    <Loader2 className="size-4 text-white animate-spin" />
                  ) : (
                    <Camera className="size-4 text-white" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleQuickPhotoUpload}
                  />
                </label>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-bold text-foreground truncate">
                    {funcionario.nome}
                  </h2>
                  <Badge
                    variant={STATUS_BADGE_VARIANT[stKey] || "secondary"}
                    size="sm"
                  >
                    <span
                      className={`size-1.5 rounded-full ${statusMeta.dotClass}`}
                    />
                    {statusMeta.label}
                  </Badge>
                  <Badge variant="secondary" size="sm">
                    {funcionario.tipoContrato || "CLT"}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {funcionario.cargo || "Cargo não definido"} ·{" "}
                    {funcionario.setor || "Geral"}
                  </span>
                  {funcionario.admissao && (
                    <span className="tabular-nums">
                      Admissão: {formatDateBR(funcionario.admissao)} (
                      {calcTempoCasa(funcionario.admissao)})
                    </span>
                  )}
                  {funcionario.cpf && (
                    <span className="tabular-nums">CPF: {funcionario.cpf}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden shrink-0">
              <div className="w-40">
                <Select
                  value={funcionario.status || "ativo"}
                  onValueChange={(val) =>
                    handleQuickStatusChange(
                      val as NonNullable<Funcionario["status"]>
                    )
                  }
                >
                  <SelectTrigger aria-label="Alterar status funcional">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ativo">Status: Ativo</SelectItem>
                    <SelectItem value="experiencia">
                      Status: Experiência
                    </SelectItem>
                    <SelectItem value="ferias">Status: Férias</SelectItem>
                    <SelectItem value="afastado">Status: Afastado</SelectItem>
                    <SelectItem value="desligado">
                      Status: Desligar...
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {waLink && (
                <Button
                  asChild
                  variant="outline"
                  className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <a href={waLink} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="size-3.5" />
                    <span>WhatsApp</span>
                  </a>
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                onClick={() => window.print()}
              >
                <Printer className="size-3.5" />
                <span>Imprimir</span>
              </Button>

              {funcionario.status !== "desligado" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsTerminateModalOpen(true)}
                  className="hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
                  title="Registrar desligamento"
                >
                  <UserMinus className="size-3.5" />
                  <span>Desligar</span>
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleDeleteFuncionario}
                className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                title="Excluir cadastro"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>

          {/* Alertas do Colaborador */}
          {employeeAlerts.length > 0 && (
            <div className="mt-4 pt-3.5 border-t border-border/70 flex flex-wrap gap-2 print:hidden">
              {employeeAlerts.map((al) => (
                <Badge
                  key={al.id}
                  size="md"
                  variant={
                    al.severity === "critical" ? "destructive" : "warning"
                  }
                  className="rounded-lg py-1"
                >
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    {al.titulo}: {al.detalhe} ({formatDateBR(al.dataVencimento)})
                  </span>
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Navegação de Abas */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as DossieTab)}
        className="space-y-4"
      >
        <TabsList className="w-full justify-start overflow-x-auto hide-scrollbar bg-card border border-border/80 p-1.5 h-auto print:hidden">
          {dossieTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="h-9 px-3.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <Badge
                    size="sm"
                    variant="secondary"
                    className={
                      active
                        ? "bg-white/20 text-white border-transparent tabular-nums"
                        : "tabular-nums"
                    }
                  >
                    {tab.count}
                  </Badge>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {/* ABA 1: FICHA CADASTRAL */}
      {activeTab === "dados" && (
        <Card>
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              <CardTitle>Dados Cadastrais, Habilitações & Contrato</CardTitle>
            </div>
            <CardAction className="print:hidden">
              {!isEditing ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsEditing(true)}
                >
                  <Edit2 className="size-3.5" />
                  <span>Editar Ficha</span>
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setIsEditing(false);
                      setFormData(funcionario);
                    }}
                  >
                    <X className="size-3.5" />
                    <span>Cancelar</span>
                  </Button>
                  <Button
                    type="button"
                    variant="success"
                    onClick={handleSaveDados}
                  >
                    <Save className="size-3.5" />
                    <span>Salvar Ficha</span>
                  </Button>
                </div>
              )}
            </CardAction>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Seção Funcional */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Vínculo & Contrato
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Nome Completo
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.nome}
                      onChange={(e) =>
                        handleFieldChange("nome", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-semibold text-foreground">
                      {funcionario.nome}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Cargo
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.cargo || ""}
                      onChange={(e) =>
                        handleFieldChange("cargo", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.cargo || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Setor
                  </Label>
                  {isEditing ? (
                    <Select
                      value={formData.setor || setoresList[0] || undefined}
                      onValueChange={(val) => handleFieldChange("setor", val)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent>
                        {setoresList.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.setor || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Tipo de Contrato
                  </Label>
                  {isEditing ? (
                    <Select
                      value={formData.tipoContrato || "CLT"}
                      onValueChange={(val) =>
                        handleFieldChange("tipoContrato", val)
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
                        <SelectItem value="Aprendiz">Jovem Aprendiz</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.tipoContrato || "CLT"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Admissão
                  </Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={formData.admissao || ""}
                      onChange={(e) =>
                        handleFieldChange("admissao", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {formatDateBR(funcionario.admissao)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Fim Experiência
                  </Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={formData.contratoExperiencia || ""}
                      onChange={(e) =>
                        handleFieldChange(
                          "contratoExperiencia",
                          e.target.value
                        )
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {formatDateBR(funcionario.contratoExperiencia)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Salário Base
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.salarioBase || ""}
                      onChange={(e) =>
                        handleFieldChange("salarioBase", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-semibold text-foreground tabular-nums">
                      {normalizeSalaryDisplay(funcionario.salarioBase)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Primeiro Emprego
                  </Label>
                  {isEditing ? (
                    <label className="flex items-center gap-2 h-9 cursor-pointer">
                      <Checkbox
                        checked={Boolean(formData.primeiroEmprego)}
                        onCheckedChange={(checked) =>
                          handleFieldChange("primeiroEmprego", Boolean(checked))
                        }
                      />
                      <span>Sim</span>
                    </label>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.primeiroEmprego ? "Sim" : "Não"}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Documentação Pessoal */}
            <div className="pt-4 border-t border-border/70 space-y-3">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Documentação Pessoal
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    CPF
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.cpf || ""}
                      onChange={(e) =>
                        handleFieldChange("cpf", formatCPF(e.target.value))
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {funcionario.cpf || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    RG
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.rg || ""}
                      onChange={(e) => handleFieldChange("rg", e.target.value)}
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.rg || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Emissão RG
                  </Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={formData.rgEmissao || ""}
                      onChange={(e) =>
                        handleFieldChange("rgEmissao", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {formatDateBR(funcionario.rgEmissao)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Órgão / UF
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <Input
                        placeholder="Órgão"
                        value={formData.rgOrgao || ""}
                        onChange={(e) =>
                          handleFieldChange("rgOrgao", e.target.value)
                        }
                      />
                      <Input
                        placeholder="UF"
                        maxLength={2}
                        value={formData.rgUF || ""}
                        onChange={(e) =>
                          handleFieldChange(
                            "rgUF",
                            e.target.value.toUpperCase()
                          )
                        }
                        className="w-16"
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.rgOrgao || "—"} / {funcionario.rgUF || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    CTPS
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.ctps || ""}
                      onChange={(e) =>
                        handleFieldChange("ctps", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.ctps || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    PIS / PASEP
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.pis || ""}
                      onChange={(e) => handleFieldChange("pis", e.target.value)}
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.pis || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Data de Nascimento
                  </Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={formData.dataNascimento || ""}
                      onChange={(e) =>
                        handleFieldChange("dataNascimento", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {formatDateBR(funcionario.dataNascimento)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Estado Civil / Dependentes
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <Select
                        value={formData.estadoCivil || "__none__"}
                        onValueChange={(val) =>
                          handleFieldChange(
                            "estadoCivil",
                            val === "__none__" ? "" : val
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Selecione</SelectItem>
                          <SelectItem value="Solteiro(a)">
                            Solteiro(a)
                          </SelectItem>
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
                      <Input
                        type="number"
                        min={0}
                        value={formData.dependentes ?? 0}
                        onChange={(e) =>
                          handleFieldChange(
                            "dependentes",
                            Number(e.target.value || 0)
                          )
                        }
                        className="w-16"
                        title="Dependentes"
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.estadoCivil || "—"} ·{" "}
                      {funcionario.dependentes ?? 0} dep.
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Filiação
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.filiacao || ""}
                      onChange={(e) =>
                        handleFieldChange("filiacao", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.filiacao || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Cônjuge
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.conjugue || ""}
                      onChange={(e) =>
                        handleFieldChange("conjugue", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.conjugue || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Escolaridade
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.grauInstrucao || ""}
                      onChange={(e) =>
                        handleFieldChange("grauInstrucao", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.grauInstrucao || "—"}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Habilitações & ASO */}
            <div className="pt-4 border-t border-border/70 space-y-3">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Habilitações (CNH / CHA Náutica) & ASO
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    CNH (Nº / Cat.)
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <Input
                        placeholder="Número"
                        value={formData.cnhNumero || ""}
                        onChange={(e) =>
                          handleFieldChange("cnhNumero", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Cat."
                        value={formData.cnhCategoria || ""}
                        onChange={(e) =>
                          handleFieldChange(
                            "cnhCategoria",
                            e.target.value.toUpperCase()
                          )
                        }
                        className="w-16"
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.cnhNumero || "—"}{" "}
                      {funcionario.cnhCategoria
                        ? `(${funcionario.cnhCategoria})`
                        : ""}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Validade CNH
                  </Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={formData.cnhValidade || ""}
                      onChange={(e) =>
                        handleFieldChange("cnhValidade", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {formatDateBR(funcionario.cnhValidade)}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    CHA / CIR Náutica
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <Input
                        placeholder="Nº CHA"
                        value={formData.chaNumero || ""}
                        onChange={(e) =>
                          handleFieldChange("chaNumero", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Cat."
                        value={formData.chaCategoria || ""}
                        onChange={(e) =>
                          handleFieldChange("chaCategoria", e.target.value)
                        }
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.chaNumero || "—"}{" "}
                      {funcionario.chaCategoria
                        ? `· ${funcionario.chaCategoria}`
                        : ""}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Validade CHA / ASO
                  </Label>
                  {isEditing ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        type="date"
                        title="Validade CHA"
                        value={formData.chaValidade || ""}
                        onChange={(e) =>
                          handleFieldChange("chaValidade", e.target.value)
                        }
                      />
                      <Input
                        type="date"
                        title="Validade ASO"
                        value={formData.asoValidade || ""}
                        onChange={(e) =>
                          handleFieldChange("asoValidade", e.target.value)
                        }
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      CHA: {formatDateBR(funcionario.chaValidade)} · ASO:{" "}
                      {formatDateBR(funcionario.asoValidade)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Endereço, Contato & Bancário */}
            <div className="pt-4 border-t border-border/70 space-y-3">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Endereço, Contato & Pagamento
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    CEP
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.cep || ""}
                      onChange={(e) =>
                        handleFieldChange("cep", formatCEP(e.target.value))
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {funcionario.cep || "—"}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Endereço / Número
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <Input
                        value={formData.endereco || ""}
                        onChange={(e) =>
                          handleFieldChange("endereco", e.target.value)
                        }
                        placeholder="Rua"
                      />
                      <Input
                        value={formData.numero || ""}
                        onChange={(e) =>
                          handleFieldChange("numero", e.target.value)
                        }
                        placeholder="Nº"
                        className="w-28"
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.endereco
                        ? `${funcionario.endereco}${
                            funcionario.numero
                              ? `, ${funcionario.numero}`
                              : ""
                          }`
                        : "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Bairro / Cidade / UF
                  </Label>
                  {isEditing ? (
                    <div className="flex gap-1.5">
                      <Input
                        placeholder="Bairro"
                        value={formData.bairro || ""}
                        onChange={(e) =>
                          handleFieldChange("bairro", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Cidade"
                        value={formData.cidade || ""}
                        onChange={(e) =>
                          handleFieldChange("cidade", e.target.value)
                        }
                      />
                      <Input
                        placeholder="UF"
                        maxLength={2}
                        value={formData.estado || ""}
                        onChange={(e) =>
                          handleFieldChange(
                            "estado",
                            e.target.value.toUpperCase()
                          )
                        }
                        className="w-14"
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      {[
                        funcionario.bairro,
                        funcionario.cidade,
                        funcionario.estado,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Telefone / WhatsApp
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.telefone || ""}
                      onChange={(e) =>
                        handleFieldChange(
                          "telefone",
                          formatPhone(e.target.value)
                        )
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground tabular-nums">
                      {funcionario.telefone || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    E-mail
                  </Label>
                  {isEditing ? (
                    <Input
                      type="email"
                      value={formData.email || ""}
                      onChange={(e) =>
                        handleFieldChange("email", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground truncate">
                      {funcionario.email || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Contato de Emergência
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.contatoEmergencia || ""}
                      onChange={(e) =>
                        handleFieldChange("contatoEmergencia", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.contatoEmergencia || "—"}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Chave PIX
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.chavePix || ""}
                      onChange={(e) =>
                        handleFieldChange("chavePix", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.chavePix || "—"}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Dados Bancários
                  </Label>
                  {isEditing ? (
                    <Input
                      value={formData.dadosBancarios || ""}
                      onChange={(e) =>
                        handleFieldChange("dadosBancarios", e.target.value)
                      }
                    />
                  ) : (
                    <p className="font-medium text-foreground">
                      {funcionario.dadosBancarios || "—"}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Fardamento (Calça / Camisa / Bota / Cinto)
                  </Label>
                  {isEditing ? (
                    <div className="grid grid-cols-4 gap-2">
                      <Input
                        placeholder="Calça"
                        value={formData.tamanhoCalca || ""}
                        onChange={(e) =>
                          handleFieldChange("tamanhoCalca", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Camisa"
                        value={formData.tamanhoCamisa || ""}
                        onChange={(e) =>
                          handleFieldChange("tamanhoCamisa", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Bota"
                        value={formData.tamanhoBota || ""}
                        onChange={(e) =>
                          handleFieldChange("tamanhoBota", e.target.value)
                        }
                      />
                      <Input
                        placeholder="Cinto"
                        value={formData.tamanhoCinto || ""}
                        onChange={(e) =>
                          handleFieldChange("tamanhoCinto", e.target.value)
                        }
                      />
                    </div>
                  ) : (
                    <p className="font-medium text-foreground">
                      Calça {funcionario.tamanhoCalca || "—"} · Camisa{" "}
                      {funcionario.tamanhoCamisa || "—"} · Bota{" "}
                      {funcionario.tamanhoBota || "—"} · Cinto{" "}
                      {funcionario.tamanhoCinto || "—"}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ABA 2: ESCALA & TURNOS */}
      {activeTab === "escala" && (
        <Card>
          <CardHeader className="border-b border-border/70 pb-4">
            <div>
              <CardTitle>Jornada Semanal & Regras Individuais</CardTitle>
              <CardDescription>
                Defina turnos e limites específicos de folga para este
                colaborador.
              </CardDescription>
            </div>
            <CardAction>
              <Button type="button" onClick={handleSaveEscala}>
                <Save className="size-3.5" />
                <span>Salvar Escala</span>
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Regime de Escala</Label>
                <Select
                  value={formData.escalaTipo || "6x1"}
                  onValueChange={(val) => {
                    const next = val as Funcionario["escalaTipo"];
                    setFormData((prev) => ({
                      ...prev,
                      escalaTipo: next,
                      turnos:
                        next !== "personalizada"
                          ? getTurnosPreset(next)
                          : prev.turnos,
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="6x1">Escala 6x1 (Seg a Sáb)</SelectItem>
                    <SelectItem value="5x2">Escala 5x2 (Seg a Sex)</SelectItem>
                    <SelectItem value="12x36">Plantão 12x36</SelectItem>
                    <SelectItem value="personalizada">Personalizada</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dp-prof-lim-dom">
                  Limite Domingos/Mês (opcional)
                </Label>
                <Input
                  id="dp-prof-lim-dom"
                  type="number"
                  min={0}
                  placeholder={`Padrão DP (${config.maxDomingosMes})`}
                  value={formData.limiteDomingosMes ?? ""}
                  onChange={(e) =>
                    handleFieldChange(
                      "limiteDomingosMes",
                      e.target.value === ""
                        ? null
                        : Math.max(0, Number(e.target.value))
                    )
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dp-prof-lim-sem">
                  Limite Semana/Mês (opcional)
                </Label>
                <Input
                  id="dp-prof-lim-sem"
                  type="number"
                  min={0}
                  placeholder={`Padrão DP (${config.maxSemanasMes})`}
                  value={formData.limiteSemanasMes ?? ""}
                  onChange={(e) =>
                    handleFieldChange(
                      "limiteSemanasMes",
                      e.target.value === ""
                        ? null
                        : Math.max(0, Number(e.target.value))
                    )
                  }
                />
              </div>
            </div>

            <div className="border border-border/80 rounded-xl divide-y divide-border/70 overflow-hidden">
              {DIAS_SEMANA_TURNOS.map((d) => {
                const turno = (formData.turnos || []).find(
                  (t) => t.dia === d.dia
                );
                const active = Boolean(turno);
                return (
                  <div
                    key={d.dia}
                    className={`px-4 py-3 flex flex-wrap items-center gap-3 ${
                      active ? "bg-card" : "bg-muted/35"
                    }`}
                  >
                    <label className="w-36 flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer shrink-0">
                      <Checkbox
                        checked={active}
                        onCheckedChange={() => toggleTurnoDia(d.dia)}
                      />
                      <span>{d.label}</span>
                    </label>
                    {active && turno ? (
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <label className="flex items-center gap-1.5 text-muted-foreground">
                          <span>Entrada</span>
                          <Input
                            type="time"
                            value={turno.entrada}
                            onChange={(e) =>
                              updateTurno(d.dia, "entrada", e.target.value)
                            }
                            className="h-8 w-auto px-2 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-muted-foreground">
                          <span>Pausa</span>
                          <Input
                            type="time"
                            value={turno.pausaInicio || ""}
                            onChange={(e) =>
                              updateTurno(d.dia, "pausaInicio", e.target.value)
                            }
                            className="h-8 w-auto px-2 text-xs"
                          />
                          <span>–</span>
                          <Input
                            type="time"
                            value={turno.pausaFim || ""}
                            onChange={(e) =>
                              updateTurno(d.dia, "pausaFim", e.target.value)
                            }
                            className="h-8 w-auto px-2 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-muted-foreground">
                          <span>Saída</span>
                          <Input
                            type="time"
                            value={turno.saida}
                            onChange={(e) =>
                              updateTurno(d.dia, "saida", e.target.value)
                            }
                            className="h-8 w-auto px-2 text-xs"
                          />
                        </label>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        Sem expediente programado
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ABA 3: FOLGAS & AUSÊNCIAS */}
      {activeTab === "folgas" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-muted-foreground capitalize">
                  Resumo — {monthLeaveSummary.monthLabel}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                  {monthLeaveSummary.totalMes}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    registro(s)
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                  <span>Folgas de Domingo</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {monthLeaveSummary.domingos} / {monthLeaveSummary.maxDom}
                  </span>
                </div>
                <div className="mt-2.5 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      monthLeaveSummary.domingos > monthLeaveSummary.maxDom
                        ? "bg-destructive"
                        : "bg-indigo-600"
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        (monthLeaveSummary.domingos /
                          Math.max(1, monthLeaveSummary.maxDom)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                  <span>Folgas na Semana</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {monthLeaveSummary.semanas} / {monthLeaveSummary.maxSem}
                  </span>
                </div>
                <div className="mt-2.5 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      monthLeaveSummary.semanas > monthLeaveSummary.maxSem
                        ? "bg-destructive"
                        : "bg-emerald-600"
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        (monthLeaveSummary.semanas /
                          Math.max(1, monthLeaveSummary.maxSem)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border/70 pb-3.5">
              <CardTitle>Histórico e Programação de Folgas</CardTitle>
              <CardAction>
                <Button
                  type="button"
                  onClick={() => {
                    setFolgaForm({
                      data: getTodayLocalISO(),
                      dataFim: "",
                      tipo: "semana",
                      status: "aprovada",
                      feriadoTrabalhado: "",
                      observacao: "",
                    });
                    setIsFolgaModalOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  <span>Lançar Folga</span>
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent className="p-0">
              {folgas.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Calendar />}
                    title="Nenhuma folga ou ausência registrada"
                    description={`Nenhuma folga ou ausência registrada para ${funcionario.nome}.`}
                  />
                </div>
              ) : (
                <div className="divide-y divide-border/70">
                  {folgas.map((f) => {
                    const meta =
                      FOLGA_TIPO_META[f.tipo] || FOLGA_TIPO_META.outro;
                    return (
                      <div
                        key={f.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-foreground tabular-nums">
                              {formatDateBR(f.data)}
                              {f.dataFim ? ` até ${formatDateBR(f.dataFim)}` : ""}
                            </span>
                            <Badge variant="outline" size="sm">
                              {meta.label}
                            </Badge>
                            <Badge
                              size="sm"
                              variant={
                                f.status === "aprovada"
                                  ? "success"
                                  : f.status === "rejeitada"
                                  ? "destructive"
                                  : "warning"
                              }
                            >
                              {f.status === "aprovada"
                                ? "Aprovada"
                                : f.status === "rejeitada"
                                ? "Rejeitada"
                                : "Pendente"}
                            </Badge>
                          </div>
                          {f.feriadoTrabalhado && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Compensação do feriado trabalhado em{" "}
                              {formatDateBR(f.feriadoTrabalhado)}
                            </div>
                          )}
                          {f.observacao && (
                            <div className="text-[11px] text-muted-foreground">
                              {f.observacao}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          {f.status === "pendente" && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() =>
                                  folgaDB.update(f.id, { status: "aprovada" })
                                }
                                className="text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                                title="Aprovar"
                              >
                                <Check className="size-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() =>
                                  folgaDB.update(f.id, { status: "rejeitada" })
                                }
                                className="text-destructive hover:bg-destructive/10"
                                title="Rejeitar"
                              >
                                <X className="size-4" />
                              </Button>
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => {
                              setFolgaForm({
                                id: f.id,
                                data: f.data,
                                dataFim: f.dataFim || "",
                                tipo: f.tipo,
                                status: f.status,
                                feriadoTrabalhado: f.feriadoTrabalhado || "",
                                observacao: f.observacao || "",
                              });
                              setIsFolgaModalOpen(true);
                            }}
                            title="Editar"
                          >
                            <Edit2 className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleDeleteFolga(f.id)}
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            title="Excluir"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ABA 4: DOCUMENTOS */}
      {activeTab === "documentos" && (
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/70 pb-3.5">
            <div>
              <CardTitle>Pasta Digital de Documentos</CardTitle>
              <CardDescription>
                Contratos, CNH, CHA/Arrais, ASO, atestados e certidões com
                controle de validade.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                onClick={() => setIsDocFormOpen((v) => !v)}
              >
                <FilePlus2 className="size-3.5" />
                <span>{isDocFormOpen ? "Fechar" : "Anexar Documento"}</span>
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="p-0">
            {isDocFormOpen && (
              <form
                onSubmit={handleSaveDocumento}
                className="p-4 bg-muted/40 border-b border-border/80 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <Label htmlFor="dp-doc-titulo">
                      Título do Documento *
                    </Label>
                    <Input
                      id="dp-doc-titulo"
                      type="text"
                      required
                      placeholder="Ex: ASO Admissional 2026"
                      value={docTitulo}
                      onChange={(e) => setDocTitulo(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Categoria</Label>
                    <Select
                      value={docCategoria}
                      onValueChange={setDocCategoria}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DOCUMENTO_CATEGORIAS.filter(Boolean).map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-doc-file">
                      Arquivo (PDF ou Imagem) *
                    </Label>
                    <input
                      id="dp-doc-file"
                      type="file"
                      required
                      accept="image/*,.pdf"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-muted-foreground file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:bg-card file:text-foreground file:font-semibold cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-doc-emissao">Emissão</Label>
                    <Input
                      id="dp-doc-emissao"
                      type="date"
                      value={docEmissao}
                      onChange={(e) => setDocEmissao(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-doc-val">Validade (opcional)</Label>
                    <Input
                      id="dp-doc-val"
                      type="date"
                      value={docValidade}
                      onChange={(e) => setDocValidade(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <Label htmlFor="dp-doc-obs">Observação</Label>
                    <Input
                      id="dp-doc-obs"
                      type="text"
                      value={docObs}
                      onChange={(e) => setDocObs(e.target.value)}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="success"
                    isLoading={isSavingDoc}
                  >
                    <Upload className="size-3.5" />
                    <span>Enviar e Salvar</span>
                  </Button>
                </div>
              </form>
            )}

            {loadingDocs ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Carregando documentos...
              </div>
            ) : documentos.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText />}
                  title="Nenhum documento anexado"
                  description="Nenhum documento anexado ao dossiê deste colaborador."
                />
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {documentos.map((doc) => {
                  const exp = getExpiryStatus(
                    doc.dataValidade,
                    config.diasAvisoDocumentos
                  );
                  return (
                    <div
                      key={doc.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-foreground">
                            {doc.titulo}
                          </span>
                          <Badge variant="secondary" size="sm">
                            {doc.categoria}
                          </Badge>
                          {doc.dataValidade && (
                            <Badge
                              size="sm"
                              variant={
                                exp.state === "expired"
                                  ? "destructive"
                                  : exp.state === "warning"
                                  ? "warning"
                                  : "success"
                              }
                            >
                              Validade {formatDateBR(doc.dataValidade)} ·{" "}
                              {exp.label}
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {doc.nomeArquivo || "Arquivo anexado"}
                          {doc.dataEmissao &&
                            ` · Emitido em ${formatDateBR(doc.dataEmissao)}`}
                          {doc.observacao && ` · ${doc.observacao}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button asChild variant="secondary" size="sm">
                          <a
                            href={doc.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span>Abrir</span>
                            <ExternalLink className="size-3" />
                          </a>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteDocumento(doc.id)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="Excluir documento"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ABA 5: OCORRÊNCIAS */}
      {activeTab === "ocorrencias" && (
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/70 pb-3.5">
            <div>
              <CardTitle>Linha do Tempo & Ocorrências</CardTitle>
              <CardDescription>
                Registros de férias, atestados, promoções, reajustes,
                advertências e elogios.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                onClick={() => setIsOcoFormOpen((v) => !v)}
              >
                <Plus className="size-3.5" />
                <span>{isOcoFormOpen ? "Fechar" : "Nova Ocorrência"}</span>
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="p-0">
            {isOcoFormOpen && (
              <form
                onSubmit={handleSaveOcorrencia}
                className="p-4 bg-muted/40 border-b border-border/80 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label>Tipo</Label>
                    <Select
                      value={ocoTipo}
                      onValueChange={(val) =>
                        setOcoTipo(val as FuncionarioOcorrencia["tipo"])
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {OCORRENCIA_TIPOS.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <Label htmlFor="dp-oco-titulo">Título *</Label>
                    <Input
                      id="dp-oco-titulo"
                      type="text"
                      required
                      placeholder="Ex: Atestado médico 2 dias / Reajuste salarial"
                      value={ocoTitulo}
                      onChange={(e) => setOcoTitulo(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-oco-data">Data *</Label>
                    <Input
                      id="dp-oco-data"
                      type="date"
                      required
                      value={ocoData}
                      onChange={(e) => setOcoData(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-oco-datafim">Data Fim (opcional)</Label>
                    <Input
                      id="dp-oco-datafim"
                      type="date"
                      value={ocoDataFim}
                      onChange={(e) => setOcoDataFim(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <Label htmlFor="dp-oco-desc">Descrição</Label>
                    <Input
                      id="dp-oco-desc"
                      type="text"
                      value={ocoDescricao}
                      onChange={(e) => setOcoDescricao(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dp-oco-file">Anexo (opcional)</Label>
                    <input
                      id="dp-oco-file"
                      type="file"
                      accept="image/*,.pdf"
                      onChange={(e) =>
                        setOcoFile(e.target.files?.[0] || null)
                      }
                      className="w-full text-xs text-muted-foreground file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:bg-card file:text-foreground file:font-semibold cursor-pointer"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="success"
                    isLoading={isSavingOco}
                  >
                    <Check className="size-3.5" />
                    <span>Registrar Ocorrência</span>
                  </Button>
                </div>
              </form>
            )}

            {loadingOcos ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Carregando ocorrências...
              </div>
            ) : ocorrencias.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<History />}
                  title="Nenhuma ocorrência registrada"
                  description="Nenhuma ocorrência registrada para este colaborador."
                />
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {ocorrencias.map((oco) => {
                  const meta =
                    OCORRENCIA_TIPOS.find((t) => t.value === oco.tipo) ||
                    OCORRENCIA_TIPOS[OCORRENCIA_TIPOS.length - 1];
                  return (
                    <div
                      key={oco.id}
                      className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 hover:bg-muted/40"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" size="sm">
                            {meta.label}
                          </Badge>
                          <span className="text-xs font-bold text-foreground">
                            {oco.titulo}
                          </span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formatDateBR(oco.data)}
                            {oco.dataFim ? ` – ${formatDateBR(oco.dataFim)}` : ""}
                          </span>
                        </div>
                        {oco.descricao && (
                          <p className="text-xs text-muted-foreground">
                            {oco.descricao}
                          </p>
                        )}
                        <div className="text-[11px] text-muted-foreground/80">
                          Registrado por {oco.registradoPor || "Admin"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {oco.anexoUrl && (
                          <Button asChild variant="secondary" size="xs">
                            <a
                              href={oco.anexoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <span>Anexo</span>
                              <ExternalLink className="size-3" />
                            </a>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteOcorrencia(oco.id)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="Excluir ocorrência"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ABA 6: EPIs */}
      {activeTab === "epis" && (
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/70 pb-3.5">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Shield className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span>Equipamentos de Proteção Individual (EPIs)</span>
              </CardTitle>
              <CardDescription>
                Equipamentos vinculados ao colaborador e emissões de ficha.
              </CardDescription>
            </div>
            {onNavigateToEpi && (
              <CardAction>
                <Button
                  type="button"
                  onClick={() => onNavigateToEpi(funcionario.id)}
                >
                  <Printer className="size-3.5" />
                  <span>Gerenciar / Emitir Ficha no Controle de EPI</span>
                </Button>
              </CardAction>
            )}
          </CardHeader>

          <CardContent className="p-0">
            {epis.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Shield />}
                  title="Nenhum EPI registrado"
                  description="Nenhum EPI registrado para este colaborador."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>EPI / Descrição</TableHead>
                    <TableHead>C.A.</TableHead>
                    <TableHead>Qtd</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Entrega</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {epis.map((epi) => (
                    <TableRow key={epi.id}>
                      <TableCell className="font-semibold">
                        {epi.descricao}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {epi.ca || "—"}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {epi.quantidade}
                      </TableCell>
                      <TableCell>
                        <Badge
                          size="sm"
                          variant={
                            epi.status === "em_uso"
                              ? "success"
                              : epi.status === "devolvido"
                              ? "secondary"
                              : "warning"
                          }
                        >
                          {epi.status === "em_uso"
                            ? "Em uso"
                            : epi.status === "devolvido"
                            ? "Devolvido"
                            : "Pendente"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {formatDateBR(epi.dataEntrega)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteEpi(epi.id)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="Excluir EPI"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* MODAL FOLGA DO COLABORADOR */}
      <Dialog open={isFolgaModalOpen} onOpenChange={setIsFolgaModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {folgaForm.id
                ? "Editar Folga"
                : `Lançar Folga — ${funcionario.nome}`}
            </DialogTitle>
            <DialogDescription>
              Programe folgas semanais, de domingo, férias ou atestados
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveFolga} className="space-y-4">
            {folgaValidation?.blockingError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs font-semibold text-destructive flex items-start gap-2">
                <ShieldAlert className="size-4 shrink-0 mt-0.5" />
                <span>{folgaValidation.blockingError}</span>
              </div>
            )}
            {folgaValidation &&
              folgaValidation.warnings.length > 0 &&
              !folgaValidation.blockingError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800 space-y-1 dark:bg-amber-500/15 dark:border-amber-500/35 dark:text-amber-300">
                  {folgaValidation.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="size-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="dp-folga-data">Data *</Label>
                <Input
                  id="dp-folga-data"
                  type="date"
                  required
                  value={folgaForm.data}
                  onChange={(e) =>
                    setFolgaForm((p) => ({ ...p, data: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Situação</Label>
                <Select
                  value={folgaForm.status}
                  onValueChange={(val) =>
                    setFolgaForm((p) => ({
                      ...p,
                      status: val as Folga["status"],
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aprovada">Aprovada</SelectItem>
                    <SelectItem value="pendente">Pendente</SelectItem>
                    <SelectItem value="rejeitada">Rejeitada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select
                value={folgaForm.tipo}
                onValueChange={(val) =>
                  setFolgaForm((p) => ({
                    ...p,
                    tipo: val as Folga["tipo"],
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="semana">Folga Semanal</SelectItem>
                  <SelectItem value="domingo">Folga de Domingo</SelectItem>
                  <SelectItem value="compensacao_feriado">
                    Troca de Feriado Trabalhado
                  </SelectItem>
                  <SelectItem value="ferias">Férias</SelectItem>
                  <SelectItem value="atestado">Atestado / Licença</SelectItem>
                  <SelectItem value="outro">Outro / Exceção</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(folgaForm.tipo === "ferias" ||
              folgaForm.tipo === "atestado") && (
              <div className="space-y-1.5">
                <Label htmlFor="dp-folga-fim">Data Fim (opcional)</Label>
                <Input
                  id="dp-folga-fim"
                  type="date"
                  value={folgaForm.dataFim}
                  onChange={(e) =>
                    setFolgaForm((p) => ({ ...p, dataFim: e.target.value }))
                  }
                />
              </div>
            )}

            {folgaForm.tipo === "compensacao_feriado" && (
              <div className="space-y-1.5">
                <Label htmlFor="dp-folga-feriado">Feriado Trabalhado *</Label>
                <Input
                  id="dp-folga-feriado"
                  type="date"
                  required
                  value={folgaForm.feriadoTrabalhado}
                  onChange={(e) =>
                    setFolgaForm((p) => ({
                      ...p,
                      feriadoTrabalhado: e.target.value,
                    }))
                  }
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="dp-folga-obs">Observação</Label>
              <Textarea
                id="dp-folga-obs"
                rows={2}
                value={folgaForm.observacao}
                onChange={(e) =>
                  setFolgaForm((p) => ({ ...p, observacao: e.target.value }))
                }
                className="min-h-[60px] resize-none"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFolgaModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={Boolean(folgaValidation?.blockingError)}
              >
                <Check className="size-3.5" />
                <span>Salvar Folga</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL DESLIGAMENTO */}
      <Dialog
        open={isTerminateModalOpen}
        onOpenChange={setIsTerminateModalOpen}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Desligar Colaborador</DialogTitle>
            <DialogDescription>
              O colaborador{" "}
              <strong className="text-foreground">{funcionario.nome}</strong>{" "}
              terá o status alterado para{" "}
              <strong className="text-foreground">Desligado</strong> e uma
              ocorrência será gravada no dossiê.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmTerminate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="dp-term-data">Data do Desligamento</Label>
              <Input
                id="dp-term-data"
                type="date"
                required
                value={termData}
                onChange={(e) => setTermData(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dp-term-motivo">Motivo / Observação</Label>
              <Input
                id="dp-term-motivo"
                type="text"
                placeholder="Ex: Pedido de demissão / Término de experiência"
                value={termMotivo}
                onChange={(e) => setTermMotivo(e.target.value)}
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsTerminateModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="destructive">
                Confirmar Desligamento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
