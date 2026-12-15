import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Download,
  LayoutDashboard,
  LayoutGrid,
  List,
  MessageCircle,
  RefreshCw,
  Search,
  Settings,
  Shield,
  UserPlus,
  Users,
} from "lucide-react";
import {
  folgaDB,
  funcionarioDB,
  isDbLoaded,
  onDbUpdate,
  syncWithRemote,
} from "../../db";
import {
  DPConfig,
  Folga,
  Funcionario,
  FuncionarioDocumento,
} from "../../types";
import {
  calcTempoCasa,
  computeAllDPAlerts,
  computeEmployeeAlerts,
  DEFAULT_DP_CONFIG,
  dpApi,
  exportFuncionariosCSV,
  formatDateBR,
  getWhatsAppLink,
  normalizeText,
  STATUS_FUNCIONARIO_META,
} from "../../utils/dpUtils";
import ControleAtividadesPage from "../ControleAtividadesPage";
import ControleEpiPage from "../ControleEpiPage";
import ControleFolgasPage from "../ControleFolgasPage";
import DPColaboradorModal from "./DPColaboradorModal";
import DPConfigTab from "./DPConfigTab";
import DPVisaoGeralTab from "./DPVisaoGeralTab";
import FuncionarioPerfil from "./FuncionarioPerfil";
import {
  PageHeader,
  Card,
  CardContent,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
  Skeleton,
  EmptyState,
} from "@/components/ui";

type DPSubTab =
  | "visao-geral"
  | "colaboradores"
  | "folgas"
  | "epi"
  | "atividades"
  | "config";

interface DPPageProps {
  initialTab?: DPSubTab;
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

export default function DPPage({ initialTab = "colaboradores" }: DPPageProps) {
  const [dpSubTab, setDpSubTab] = useState<DPSubTab>(initialTab);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [folgas, setFolgas] = useState<Folga[]>([]);
  const [documentos, setDocumentos] = useState<FuncionarioDocumento[]>([]);
  const [dpConfig, setDpConfig] = useState<DPConfig>(DEFAULT_DP_CONFIG);

  const [isLoading, setIsLoading] = useState(
    () => !isDbLoaded && funcionarioDB.getAll().length === 0
  );
  const [isSyncing, setIsSyncing] = useState(false);

  // Filtros da aba Colaboradores
  const [searchTerm, setSearchTerm] = useState("");
  const [setorFilter, setSetorFilter] = useState("todos");
  const [statusFilter, setStatusFilter] = useState<
    "todos" | NonNullable<Funcionario["status"]>
  >("todos");
  const [contratoFilter, setContratoFilter] = useState("todos");
  const [viewMode, setViewMode] = useState<"table" | "grid">(() =>
    typeof window !== "undefined" && window.innerWidth < 768
      ? "grid"
      : "table"
  );

  // Dossiê / Modal / EPI Preselect
  const [selectedFuncId, setSelectedFuncId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFunc, setEditingFunc] = useState<Funcionario | null>(null);
  const [epiSelectedFuncId, setEpiSelectedFuncId] = useState<
    string | undefined
  >(undefined);

  const loadLocal = () => {
    setFuncionarios(funcionarioDB.getAll());
    setFolgas(folgaDB.getAll());
    if (isDbLoaded || funcionarioDB.getAll().length > 0) {
      setIsLoading(false);
    }
  };

  const loadDPExtras = async () => {
    const [cfg, docs] = await Promise.all([
      dpApi.getConfig(),
      dpApi.getAllDocumentos(),
    ]);
    setDpConfig(cfg);
    setDocumentos(docs);
  };

  useEffect(() => {
    let mounted = true;
    loadLocal();
    loadDPExtras();

    const unsub = onDbUpdate(() => {
      if (mounted) loadLocal();
    });

    if (!isDbLoaded) {
      setIsLoading(true);
      syncWithRemote()
        .then(() => {
          if (mounted) loadLocal();
        })
        .catch((err) => console.error("[DP] Falha ao sincronizar:", err))
        .finally(() => {
          if (mounted) setIsLoading(false);
        });
    }

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await Promise.all([syncWithRemote(), loadDPExtras()]);
      loadLocal();
    } finally {
      setIsSyncing(false);
    }
  };

  const selectedFunc = useMemo(
    () =>
      selectedFuncId
        ? funcionarios.find((f) => f.id === selectedFuncId) || null
        : null,
    [selectedFuncId, funcionarios]
  );

  const allAlerts = useMemo(
    () => computeAllDPAlerts(funcionarios, documentos, dpConfig),
    [funcionarios, documentos, dpConfig]
  );

  const alertsByFuncId = useMemo(() => {
    const map = new Map<string, number>();
    funcionarios.forEach((f) => {
      const count = computeEmployeeAlerts(f, documentos, dpConfig).length;
      if (count > 0) map.set(f.id, count);
    });
    return map;
  }, [funcionarios, documentos, dpConfig]);

  const pendingFolgasCount = useMemo(
    () => folgas.filter((f) => f.status === "pendente").length,
    [folgas]
  );

  const activeEquipeCount = useMemo(
    () => funcionarios.filter((f) => f.status !== "desligado").length,
    [funcionarios]
  );

  const availableSetores = useMemo(() => {
    const set = new Set<string>(dpConfig.setores || []);
    funcionarios.forEach((f) => {
      if (f.setor) set.add(f.setor);
    });
    return Array.from(set).filter(Boolean);
  }, [dpConfig.setores, funcionarios]);

  const filteredFuncs = useMemo(() => {
    const q = normalizeText(searchTerm);
    return funcionarios.filter((f) => {
      if (statusFilter !== "todos" && (f.status || "ativo") !== statusFilter)
        return false;
      if (setorFilter !== "todos" && f.setor !== setorFilter) return false;
      if (
        contratoFilter !== "todos" &&
        (f.tipoContrato || "CLT") !== contratoFilter
      )
        return false;
      if (!q) return true;
      return (
        normalizeText(f.nome).includes(q) ||
        normalizeText(f.cargo).includes(q) ||
        normalizeText(f.setor).includes(q) ||
        normalizeText(f.cpf).includes(q) ||
        normalizeText(f.telefone).includes(q)
      );
    });
  }, [funcionarios, statusFilter, setorFilter, contratoFilter, searchTerm]);

  const handleSaveFuncionarioModal = async (
    data: Partial<Funcionario>,
    existingId?: string
  ) => {
    if (existingId) {
      funcionarioDB.update(existingId, data);
    } else {
      const created = funcionarioDB.create(
        data as Omit<Funcionario, "id" | "createdAt">
      );
      if (created.admissao) {
        dpApi
          .saveOcorrencia(created.id, {
            tipo: "admissao",
            titulo: "Admissão registrada no sistema",
            data: created.admissao,
            descricao: `${created.cargo} · ${created.setor} (${
              created.tipoContrato || "CLT"
            })`,
          })
          .catch(() => {});
      }
    }
    loadLocal();
  };

  const handleSaveDPConfig = async (next: DPConfig) => {
    const saved = await dpApi.saveConfig(next);
    setDpConfig(saved);
  };

  const handleApproveFolga = (
    id: string,
    status: "aprovada" | "rejeitada"
  ) => {
    folgaDB.update(id, { status });
    loadLocal();
  };

  // Se um colaborador está aberto no Dossiê 360°
  if (selectedFunc && dpSubTab === "colaboradores") {
    return (
      <div className="space-y-4">
        <FuncionarioPerfil
          funcionario={selectedFunc}
          funcionarios={funcionarios}
          config={dpConfig}
          onBack={() => setSelectedFuncId(null)}
          onUpdate={() => {
            loadLocal();
            loadDPExtras();
          }}
          onNavigateToEpi={(funcId) => {
            setEpiSelectedFuncId(funcId);
            setSelectedFuncId(null);
            setDpSubTab("epi");
          }}
        />
      </div>
    );
  }

  const navTabs: Array<{
    id: DPSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: "amber" | "neutral";
  }> = [
    {
      id: "visao-geral",
      label: "Visão Geral",
      icon: LayoutDashboard,
      badge: allAlerts.length > 0 ? allAlerts.length : undefined,
      badgeTone: "amber",
    },
    {
      id: "colaboradores",
      label: "Colaboradores",
      icon: Users,
      badge: activeEquipeCount,
      badgeTone: "neutral",
    },
    {
      id: "folgas",
      label: "Folgas & Escala",
      icon: Calendar,
      badge: pendingFolgasCount > 0 ? pendingFolgasCount : undefined,
      badgeTone: "amber",
    },
    {
      id: "epi",
      label: "Controle de EPI",
      icon: Shield,
    },
    {
      id: "atividades",
      label: "Atividades",
      icon: CheckCircle2,
    },
    {
      id: "config",
      label: "Regras & Setores",
      icon: Settings,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header do Hub DP */}
      <PageHeader
        title="Departamento Pessoal"
        subtitle="Dossiê 360° da equipe, programação de folgas, documentos, ocorrências e EPIs."
        className="print:hidden"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={handleSync}
              disabled={isSyncing}
            >
              <RefreshCw
                className={`size-3.5 ${isSyncing ? "animate-spin" : ""}`}
              />
              <span>{isSyncing ? "Sincronizando…" : "Sincronizar"}</span>
            </Button>

            {dpSubTab === "colaboradores" && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => exportFuncionariosCSV(filteredFuncs)}
                  disabled={filteredFuncs.length === 0}
                >
                  <Download className="size-3.5" />
                  <span>Exportar CSV</span>
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setEditingFunc(null);
                    setIsModalOpen(true);
                  }}
                >
                  <UserPlus className="size-4" />
                  <span>Novo Colaborador</span>
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Barra de Navegação Interna */}
      <Tabs
        value={dpSubTab}
        onValueChange={(val) => setDpSubTab(val as DPSubTab)}
        className="space-y-5"
      >
        <TabsList className="w-full justify-start overflow-x-auto hide-scrollbar bg-card border border-border/80 p-1.5 h-auto print:hidden">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = dpSubTab === tab.id;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="h-9 px-3.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <Badge
                    size="sm"
                    variant={
                      active
                        ? "secondary"
                        : tab.badgeTone === "amber"
                        ? "warning"
                        : "secondary"
                    }
                    className={
                      active
                        ? "bg-white/20 text-white border-transparent tabular-nums"
                        : "tabular-nums"
                    }
                  >
                    {tab.badge}
                  </Badge>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {/* CONTEÚDO DAS ABAS */}
      {dpSubTab === "visao-geral" && (
        <DPVisaoGeralTab
          funcionarios={funcionarios}
          folgas={folgas}
          documentos={documentos}
          config={dpConfig}
          onOpenFuncionario={(func) => {
            setSelectedFuncId(func.id);
            setDpSubTab("colaboradores");
          }}
          onNavigateTab={(tab) => setDpSubTab(tab)}
          onApproveFolga={handleApproveFolga}
        />
      )}

      {dpSubTab === "colaboradores" && (
        <div className="space-y-4">
          {/* Barra de Busca e Filtros */}
          <Card>
            <CardContent className="p-3">
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Buscar por nome, cargo, setor, CPF ou telefone..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-9 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <Select
                      value={setorFilter}
                      onValueChange={setSetorFilter}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Todos os setores" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos os setores</SelectItem>
                        {availableSetores.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="w-40">
                    <Select
                      value={statusFilter}
                      onValueChange={(val) =>
                        setStatusFilter(
                          val as "todos" | NonNullable<Funcionario["status"]>
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Todos os status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos os status</SelectItem>
                        <SelectItem value="ativo">Ativos</SelectItem>
                        <SelectItem value="experiencia">
                          Em Experiência
                        </SelectItem>
                        <SelectItem value="ferias">Em Férias</SelectItem>
                        <SelectItem value="afastado">Afastados</SelectItem>
                        <SelectItem value="desligado">Desligados</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="w-36">
                    <Select
                      value={contratoFilter}
                      onValueChange={setContratoFilter}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Todos vínculos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos vínculos</SelectItem>
                        <SelectItem value="CLT">CLT</SelectItem>
                        <SelectItem value="PJ">PJ</SelectItem>
                        <SelectItem value="Temporário">Temporário</SelectItem>
                        <SelectItem value="Estágio">Estágio</SelectItem>
                        <SelectItem value="Diarista">Diarista</SelectItem>
                        <SelectItem value="Aprendiz">Aprendiz</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <Tabs
                    value={viewMode}
                    onValueChange={(val) =>
                      setViewMode(val as "table" | "grid")
                    }
                    className="gap-0"
                  >
                    <TabsList>
                      <TabsTrigger
                        value="table"
                        className="px-2"
                        title="Visualização em Tabela"
                      >
                        <List className="size-4" />
                      </TabsTrigger>
                      <TabsTrigger
                        value="grid"
                        className="px-2"
                        title="Visualização em Cartões"
                      >
                        <LayoutGrid className="size-4" />
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Lista / Grid */}
          {isLoading ? (
            <Card>
              <CardContent className="p-6 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </CardContent>
            </Card>
          ) : filteredFuncs.length === 0 ? (
            <EmptyState
              icon={<Users />}
              title="Nenhum colaborador encontrado"
              description="Ajuste os filtros aplicados ou cadastre um novo colaborador na equipe."
              action={
                <Button
                  type="button"
                  onClick={() => {
                    setEditingFunc(null);
                    setIsModalOpen(true);
                  }}
                >
                  <UserPlus className="size-3.5" />
                  <span>Cadastrar Colaborador</span>
                </Button>
              }
            />
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredFuncs.map((func) => {
                const stKey = func.status || "ativo";
                const statusMeta = STATUS_FUNCIONARIO_META[stKey];
                const alertCount = alertsByFuncId.get(func.id) || 0;
                const wa = getWhatsAppLink(func.telefone);
                return (
                  <Card
                    key={func.id}
                    className="hover:border-border transition-colors"
                  >
                    <CardContent className="p-4 flex flex-col justify-between gap-4 h-full">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="size-11 rounded-xl bg-accent text-accent-foreground font-bold text-sm flex items-center justify-center shrink-0 overflow-hidden">
                            {func.fotoUrl ? (
                              <img
                                src={func.fotoUrl}
                                alt={func.nome}
                                className="size-full object-cover"
                              />
                            ) : (
                              func.nome.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-foreground truncate">
                              {func.nome}
                            </div>
                            <div className="text-xs text-muted-foreground truncate">
                              {func.cargo || "Cargo não definido"}
                            </div>
                          </div>
                        </div>
                        <Badge
                          variant={STATUS_BADGE_VARIANT[stKey] || "secondary"}
                          size="sm"
                        >
                          <span
                            className={`size-1.5 rounded-full ${statusMeta.dotClass}`}
                          />
                          {statusMeta.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="block text-[10px] text-muted-foreground">
                            Setor / Vínculo
                          </span>
                          <span className="font-medium text-foreground">
                            {func.setor} · {func.tipoContrato || "CLT"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-muted-foreground">
                            Admissão
                          </span>
                          <span className="font-medium text-foreground tabular-nums">
                            {func.admissao ? formatDateBR(func.admissao) : "—"}
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-border/70 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {alertCount > 0 && (
                            <Badge variant="warning" size="sm">
                              <AlertTriangle className="size-3" />
                              {alertCount} alerta{alertCount > 1 ? "s" : ""}
                            </Badge>
                          )}
                          {wa && (
                            <Button
                              asChild
                              variant="ghost"
                              size="icon-sm"
                              className="text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                            >
                              <a
                                href={wa}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="WhatsApp"
                              >
                                <MessageCircle className="size-4" />
                              </a>
                            </Button>
                          )}
                        </div>

                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedFuncId(func.id)}
                        >
                          <span>Abrir Dossiê</span>
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Colaborador</TableHead>
                      <TableHead>Setor / Cargo</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Admissão</TableHead>
                      <TableHead>Alertas</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredFuncs.map((func) => {
                      const stKey = func.status || "ativo";
                      const statusMeta = STATUS_FUNCIONARIO_META[stKey];
                      const alertCount = alertsByFuncId.get(func.id) || 0;
                      const wa = getWhatsAppLink(func.telefone);
                      return (
                        <TableRow key={func.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div className="size-9 rounded-xl bg-accent text-accent-foreground font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                                {func.fotoUrl ? (
                                  <img
                                    src={func.fotoUrl}
                                    alt={func.nome}
                                    className="size-full object-cover"
                                  />
                                ) : (
                                  func.nome.charAt(0).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-foreground">
                                  {func.nome}
                                </div>
                                <div className="text-[11px] text-muted-foreground tabular-nums">
                                  {func.cpf || "CPF pendente"}
                                  {func.telefone ? ` · ${func.telefone}` : ""}
                                </div>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center gap-1.5 text-foreground font-medium text-xs">
                              <Building2 className="size-3.5 text-muted-foreground" />
                              <span>{func.setor}</span>
                              <Badge variant="secondary" size="sm">
                                {func.tipoContrato || "CLT"}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {func.cargo}
                            </div>
                          </TableCell>

                          <TableCell>
                            <Badge
                              variant={
                                STATUS_BADGE_VARIANT[stKey] || "secondary"
                              }
                              size="sm"
                            >
                              <span
                                className={`size-1.5 rounded-full ${statusMeta.dotClass}`}
                              />
                              {statusMeta.label}
                            </Badge>
                          </TableCell>

                          <TableCell>
                            <div className="text-foreground font-medium text-xs tabular-nums">
                              {func.admissao
                                ? formatDateBR(func.admissao)
                                : "—"}
                            </div>
                            {func.admissao && (
                              <div className="text-[11px] text-muted-foreground">
                                {calcTempoCasa(func.admissao)}
                              </div>
                            )}
                          </TableCell>

                          <TableCell>
                            {alertCount > 0 ? (
                              <Badge
                                variant="warning"
                                size="sm"
                                className="tabular-nums"
                              >
                                <AlertTriangle className="size-3" />
                                {alertCount}
                              </Badge>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Em dia
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {wa && (
                                <Button
                                  asChild
                                  variant="ghost"
                                  size="icon-sm"
                                  className="text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                                >
                                  <a
                                    href={wa}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="WhatsApp"
                                  >
                                    <MessageCircle className="size-4" />
                                  </a>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setSelectedFuncId(func.id)}
                              >
                                <span>Abrir Dossiê</span>
                                <ChevronRight className="size-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {dpSubTab === "folgas" && (
        <ControleFolgasPage
          embedded
          dpConfig={dpConfig}
          onOpenConfig={() => setDpSubTab("config")}
        />
      )}

      {dpSubTab === "epi" && (
        <ControleEpiPage
          embedded
          initialFuncionarioId={epiSelectedFuncId}
        />
      )}

      {dpSubTab === "atividades" && <ControleAtividadesPage />}

      {dpSubTab === "config" && (
        <DPConfigTab config={dpConfig} onSaveConfig={handleSaveDPConfig} />
      )}

      {/* Modal de Cadastro / Edição */}
      <DPColaboradorModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveFuncionarioModal}
        initialData={editingFunc}
        config={dpConfig}
      />
    </div>
  );
}
