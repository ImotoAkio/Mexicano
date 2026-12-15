import React, { useState, useEffect } from "react";
import {
  Calendar,
  CalendarCheck,
  Calculator,
  Truck,
  Plus,
  RefreshCw,
  ShieldAlert,
  Edit2,
  Trash2,
} from "lucide-react";
import {
  UtvVeiculo,
  UtvCotista,
  UtvUso,
  UtvControleAnualItem,
} from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import UtvOperacaoTab from "./UtvOperacaoTab";
import UtvControleAnualTab from "./UtvControleAnualTab";
import UtvRateioTab from "./UtvRateioTab";
import UtvReservaModal from "./UtvReservaModal";
import UtvChecklistModal from "./UtvChecklistModal";
import UtvCotistaModal from "./UtvCotistaModal";
import UtvVeiculoModal from "./UtvVeiculoModal";
import { formatHorimetroDecimal, formatKm } from "../../utils/utvUtils";
import {
  PageHeader,
  Badge,
  Button,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardContent,
  EmptyState,
  useConfirm,
  toast,
} from "@/components/ui";

export type UtvSubTab = "operacao" | "controle-anual" | "rateio" | "veiculos";

interface UtvPageProps {
  initialTab?: UtvSubTab;
}

export default function UtvPage({ initialTab = "operacao" }: UtvPageProps) {
  const [activeTab, setActiveTab] = useState<UtvSubTab>(initialTab);
  const [ano, setAno] = useState<number>(new Date().getFullYear());

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Estados dos dados
  const [veiculos, setVeiculos] = useState<UtvVeiculo[]>([]);
  const [cotistas, setCotistas] = useState<UtvCotista[]>([]);
  const [usos, setUsos] = useState<UtvUso[]>([]);
  const [controleAnual, setControleAnual] = useState<UtvControleAnualItem[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  // Estados dos Modais
  const [isReservaModalOpen, setIsReservaModalOpen] = useState(false);
  const [checklistModalState, setChecklistModalState] = useState<{
    isOpen: boolean;
    uso: UtvUso | null;
    mode: "saida" | "devolucao" | "visualizar";
  }>({ isOpen: false, uso: null, mode: "visualizar" });

  const [cotistaModalState, setCotistaModalState] = useState<{
    isOpen: boolean;
    cotistaToEdit: UtvCotista | null;
  }>({ isOpen: false, cotistaToEdit: null });

  const [veiculoModalState, setVeiculoModalState] = useState<{
    isOpen: boolean;
    veiculoToEdit: UtvVeiculo | null;
  }>({ isOpen: false, veiculoToEdit: null });

  const { confirm, ConfirmDialogElement } = useConfirm();

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [resVeiculos, resCotistas, resUsos, resControle] =
        await Promise.all([
          fetchWithAuth("/api/utv/veiculos"),
          fetchWithAuth(`/api/utv/cotistas?ano=${ano}`),
          fetchWithAuth(`/api/utv/usos?ano=${ano}`),
          fetchWithAuth(`/api/utv/controle-anual?ano=${ano}`),
        ]);

      if (resVeiculos.ok) {
        const d = await resVeiculos.json();
        setVeiculos(d.veiculos || []);
      }
      if (resCotistas.ok) {
        const d = await resCotistas.json();
        setCotistas(d.cotistas || []);
      }
      if (resUsos.ok) {
        const d = await resUsos.json();
        setUsos(d.usos || []);
      }
      if (resControle.ok) {
        const d = await resControle.json();
        setControleAnual(d.controle || []);
      }
    } catch (err) {
      console.error("Erro ao carregar dados do UTV:", err);
      toast.error("Erro ao carregar dados do módulo UTV.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, [ano]);

  const handleOpenChecklist = (
    uso: UtvUso,
    mode: "saida" | "devolucao" | "visualizar"
  ) => {
    setChecklistModalState({
      isOpen: true,
      uso,
      mode,
    });
  };

  const handleDeleteVeiculo = async (id: string, nome: string) => {
    const ok = await confirm({
      title: "Excluir veículo UTV",
      description: `Deseja realmente excluir o veículo "${nome}"?`,
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const res = await fetchWithAuth(`/api/utv/veiculos/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success(`Veículo "${nome}" removido.`);
        loadAllData();
      } else {
        const data = await res.json();
        toast.error(data.message || "Erro ao excluir veículo.");
      }
    } catch (e: any) {
      toast.error("Erro: " + e.message);
    }
  };

  const emTrilhaCount = usos.filter((u) => u.status === "em_uso").length;

  return (
    <div className="space-y-5 pb-12 font-sans">
      {ConfirmDialogElement}

      {/* TOPO: CABEÇALHO DO MÓDULO UTV */}
      <PageHeader
        title="UTV Trilha & Off-Road"
        subtitle="Operação restrita ao administrador • Franquia: 30 dias/ano por cotista • Tanque Cheio → Cheio"
        badge={
          <Badge variant="mx" size="sm">
            <ShieldAlert className="size-3" />
            <span>Restrito ao Admin</span>
          </Badge>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={loadAllData}
              disabled={loading}
              title="Recarregar dados"
            >
              <RefreshCw
                className={`size-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? "Atualizando…" : "Atualizar"}</span>
            </Button>
            <Button size="sm" onClick={() => setIsReservaModalOpen(true)}>
              <Plus className="size-4" />
              <span>Nova Reserva UTV</span>
            </Button>
          </>
        }
      />

      {/* NAVEGAÇÃO POR SUB-ABAS */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as UtvSubTab)}
        className="space-y-5"
      >
        <TabsList variant="line" className="overflow-x-auto light-scrollbar">
          <TabsTrigger value="operacao">
            <Calendar className="size-4" />
            <span>Agenda & Operação</span>
            {emTrilhaCount > 0 && (
              <Badge variant="info" size="sm" className="ml-1 tabular-nums">
                {emTrilhaCount} em trilha
              </Badge>
            )}
          </TabsTrigger>

          <TabsTrigger value="controle-anual">
            <CalendarCheck className="size-4" />
            <span>Controle Anual (30 Dias)</span>
          </TabsTrigger>

          <TabsTrigger value="rateio">
            <Calculator className="size-4" />
            <span>Rateio de Manutenção</span>
          </TabsTrigger>

          <TabsTrigger value="veiculos">
            <Truck className="size-4" />
            <span>Frota de Veículos ({veiculos.length})</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="operacao">
          <UtvOperacaoTab
            usos={usos}
            veiculos={veiculos}
            cotistas={cotistas}
            onOpenNovaReserva={() => setIsReservaModalOpen(true)}
            onOpenChecklist={handleOpenChecklist}
            onReload={loadAllData}
          />
        </TabsContent>

        <TabsContent value="controle-anual">
          <UtvControleAnualTab
            controle={controleAnual}
            ano={ano}
            onAnoChange={setAno}
            onOpenNovoCotista={() =>
              setCotistaModalState({ isOpen: true, cotistaToEdit: null })
            }
            onEditCotista={(cotista) =>
              setCotistaModalState({ isOpen: true, cotistaToEdit: cotista })
            }
            onReload={loadAllData}
          />
        </TabsContent>

        <TabsContent value="rateio">
          <UtvRateioTab veiculos={veiculos} ano={ano} />
        </TabsContent>

        <TabsContent value="veiculos">
          <Card>
            <CardHeader className="border-b border-border/70 pb-4">
              <div>
                <CardTitle>
                  Cadastro de Veículos UTV ({veiculos.length})
                </CardTitle>
                <CardDescription>
                  Máquinas registradas, controle de chassi e métricas atuais
                </CardDescription>
              </div>
              <CardAction>
                <Button
                  size="sm"
                  onClick={() =>
                    setVeiculoModalState({ isOpen: true, veiculoToEdit: null })
                  }
                >
                  <Plus className="size-4" />
                  <span>Novo Veículo</span>
                </Button>
              </CardAction>
            </CardHeader>

            <CardContent>
              {veiculos.length === 0 ? (
                <EmptyState
                  icon={<Truck />}
                  title="Nenhum veículo cadastrado"
                  description="Clique no botão acima para adicionar o primeiro UTV da frota."
                  action={
                    <Button
                      size="sm"
                      onClick={() =>
                        setVeiculoModalState({
                          isOpen: true,
                          veiculoToEdit: null,
                        })
                      }
                    >
                      <Plus className="size-4" />
                      <span>Novo Veículo</span>
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {veiculos.map((v) => (
                    <div
                      key={v.id}
                      className="space-y-3 rounded-xl border border-border/80 bg-muted/40 p-4"
                    >
                      {v.imagemUrl ? (
                        <div className="h-36 w-full overflow-hidden rounded-lg border border-border">
                          <img
                            src={v.imagemUrl}
                            alt={v.nome}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex h-24 w-full items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <Truck className="size-8" />
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-bold text-foreground">
                            {v.nome}
                          </h4>
                          <span className="text-xs font-medium text-muted-foreground">
                            {v.modelo || "Modelo padrão"}{" "}
                            {v.ano ? `• ${v.ano}` : ""}
                          </span>
                        </div>
                        <Badge
                          size="sm"
                          variant={
                            v.status === "disponivel"
                              ? "success"
                              : v.status === "em_uso"
                              ? "info"
                              : "warning"
                          }
                          className={
                            v.status === "em_uso"
                              ? "animate-pulse uppercase"
                              : "uppercase"
                          }
                        >
                          {v.status}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-border/80 bg-card p-2.5 text-xs">
                        <div>
                          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                            KM Atual
                          </span>
                          <span className="font-bold text-foreground tabular-nums">
                            {formatKm(v.kmAtual)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-semibold uppercase text-muted-foreground">
                            Horímetro
                          </span>
                          <span className="font-bold text-primary tabular-nums">
                            {formatHorimetroDecimal(v.horimetroAtual)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1.5 border-t border-border/70 pt-2">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() =>
                            setVeiculoModalState({
                              isOpen: true,
                              veiculoToEdit: v,
                            })
                          }
                        >
                          <Edit2 className="size-3" />
                          <span>Editar</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteVeiculo(v.id, v.nome)}
                          title="Excluir veículo"
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* MODAIS */}
      <UtvReservaModal
        isOpen={isReservaModalOpen}
        onClose={() => setIsReservaModalOpen(false)}
        onSuccess={loadAllData}
        veiculos={veiculos}
        cotistas={cotistas}
      />

      <UtvChecklistModal
        isOpen={checklistModalState.isOpen}
        onClose={() =>
          setChecklistModalState((prev) => ({ ...prev, isOpen: false }))
        }
        onSuccess={loadAllData}
        uso={checklistModalState.uso}
        mode={checklistModalState.mode}
        veiculo={veiculos.find(
          (v) => v.id === checklistModalState.uso?.veiculoId
        )}
      />

      <UtvCotistaModal
        isOpen={cotistaModalState.isOpen}
        onClose={() =>
          setCotistaModalState({ isOpen: false, cotistaToEdit: null })
        }
        onSuccess={loadAllData}
        cotistaToEdit={cotistaModalState.cotistaToEdit}
      />

      <UtvVeiculoModal
        isOpen={veiculoModalState.isOpen}
        onClose={() =>
          setVeiculoModalState({ isOpen: false, veiculoToEdit: null })
        }
        onSuccess={loadAllData}
        veiculoToEdit={veiculoModalState.veiculoToEdit}
      />
    </div>
  );
}
