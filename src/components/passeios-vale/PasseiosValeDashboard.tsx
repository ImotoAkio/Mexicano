import React, { useCallback, useEffect, useState } from "react";
import {
  Anchor,
  BarChart3,
  CalendarDays,
  Compass,
  Droplets,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Ship,
  Users,
} from "lucide-react";
import { io } from "socket.io-client";
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from "../../types";
import { getAdminToken } from "../../db";
import PlanoNavegacaoModal from "../PlanoNavegacaoModal";
import PasseiosHojeTab from "./PasseiosHojeTab";
import PasseiosCalendarioTab from "./PasseiosCalendarioTab";
import PasseiosEmbarcacoesTab from "./PasseiosEmbarcacoesTab";
import PasseiosEquipeRotasTab from "./PasseiosEquipeRotasTab";
import PasseiosGestaoTab from "./PasseiosGestaoTab";
import PasseiosCombustivelTab from "./PasseiosCombustivelTab";
import PasseioAgendamentoModal from "./PasseioAgendamentoModal";
import { getTodayBrasilia, toPlanoReservation } from "./passeiosValeUtils";
import {
  Button,
  Input,
  Label,
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useConfirm,
  toast,
} from "@/components/ui";

type PasseiosTab =
  | "hoje"
  | "calendario"
  | "embarcacoes"
  | "equipe"
  | "combustivel"
  | "gestao";

interface PasseiosValeDashboardProps {
  onLogout?: () => void;
  operadorNome?: string;
  embedded?: boolean;
}

export default function PasseiosValeDashboard({
  onLogout,
  operadorNome,
  embedded = false,
}: PasseiosValeDashboardProps) {
  const [activeTab, setActiveTab] = useState<PasseiosTab>("hoje");
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getTodayBrasilia()
  );

  const [embarcacoes, setEmbarcacoes] = useState<PasseiosValeEmbarcacao[]>(
    []
  );
  const [marinheiros, setMarinheiros] = useState<PasseiosValeMarinheiro[]>(
    []
  );
  const [rotas, setRotas] = useState<PasseiosValeRota[]>([]);
  const [agendamentos, setAgendamentos] = useState<
    PasseiosValeAgendamento[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [isSocketConnected, setIsSocketConnected] = useState(false);

  // Modals
  const [agendamentoModal, setAgendamentoModal] = useState<{
    isOpen: boolean;
    editing: PasseiosValeAgendamento | null;
    initialDate?: string;
    initialBoatId?: string;
  }>({ isOpen: false, editing: null });

  const [planoTarget, setPlanoTarget] =
    useState<PasseiosValeAgendamento | null>(null);

  // Change password modal (standalone only)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const { confirm, ConfirmDialogElement } = useConfirm();

  const showToast = useCallback(
    (msg: string, type: "success" | "error" | "info" = "info") => {
      if (type === "success") toast.success(msg);
      else if (type === "error") toast.error(msg);
      else toast.info(msg);
    },
    []
  );

  const loadBootstrap = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const token = getAdminToken();
        if (!token) return;
        const res = await fetch("/api/passeios-vale/bootstrap", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          if (!embedded && onLogout) onLogout();
          return;
        }
        if (!res.ok)
          throw new Error("Falha ao carregar dados da Passeios do Vale.");
        const json = await res.json();
        setEmbarcacoes(json.embarcacoes || []);
        setMarinheiros(json.marinheiros || []);
        setRotas(json.rotas || []);
        setAgendamentos(json.agendamentos || []);
      } catch (err: any) {
        showToast(err?.message || "Erro de conexão com o servidor.", "error");
      } finally {
        setLoading(false);
      }
    },
    [embedded, onLogout, showToast]
  );

  useEffect(() => {
    void loadBootstrap(true);
    const token = getAdminToken();
    if (!token) return;

    const socket = io(window.location.origin, {
      path: "/socket.io",
      auth: { token },
      transports: ["polling", "websocket"],
    });

    socket.on("connect", () => setIsSocketConnected(true));
    socket.on("disconnect", () => setIsSocketConnected(false));
    socket.on("passeios_vale_update", () => {
      void loadBootstrap(false);
    });
    socket.on("marina_update", (payload: any) => {
      const origem = payload?.reservation?.origem;
      const resId = String(payload?.reservation?.id || "");
      if (
        !origem ||
        origem === "passeios_vale" ||
        resId.startsWith("res_pv_")
      ) {
        void loadBootstrap(false);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [loadBootstrap]);

  const handleOpenNew = (dateStr?: string, boatId?: string) => {
    setAgendamentoModal({
      isOpen: true,
      editing: null,
      initialDate: dateStr || selectedDate,
      initialBoatId: boatId,
    });
  };

  const handleOpenEdit = (ag: PasseiosValeAgendamento) => {
    setAgendamentoModal({
      isOpen: true,
      editing: ag,
    });
  };

  const handleChangeStatus = async (
    ag: PasseiosValeAgendamento,
    nextStatus: PasseiosValeAgendamento["status"]
  ) => {
    try {
      const token = getAdminToken();
      const res = await fetch(
        `/api/passeios-vale/agendamentos/${ag.id}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const json = await res.json();
      if (!res.ok)
        throw new Error(json?.message || "Falha ao atualizar status.");
      showToast("Status do passeio atualizado.", "success");
      await loadBootstrap(false);
    } catch (err: any) {
      showToast(err?.message || "Erro ao atualizar status.", "error");
    }
  };

  const handleDeleteAgendamento = async (ag: PasseiosValeAgendamento) => {
    const ok = await confirm({
      title: "Excluir passeio",
      description: `Deseja excluir o passeio de ${ag.clienteNome} (${ag.embarcacaoNome})?`,
      confirmLabel: "Excluir",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const token = getAdminToken();
      const res = await fetch(`/api/passeios-vale/agendamentos/${ag.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Falha ao excluir passeio.");
      showToast("Passeio excluído e removido da fila da Marina.", "info");
      await loadBootstrap(false);
    } catch (err: any) {
      showToast(err?.message || "Erro ao excluir passeio.", "error");
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 6) {
      setPasswordError("A nova senha deve ter no mínimo 6 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("As senhas não coincidem.");
      return;
    }
    setPasswordSaving(true);
    try {
      const token = getAdminToken();
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Erro ao alterar senha.");
      showToast("Senha alterada com sucesso.", "success");
      setPasswordModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setPasswordError(err?.message || "Não foi possível alterar a senha.");
    } finally {
      setPasswordSaving(false);
    }
  };

  const navItems: Array<{
    id: PasseiosTab;
    label: string;
    shortLabel: string;
    icon: any;
  }> = [
    {
      id: "hoje",
      label: "Programação do Dia",
      shortLabel: "Hoje",
      icon: Compass,
    },
    {
      id: "calendario",
      label: "Calendário & Frota",
      shortLabel: "Agenda",
      icon: CalendarDays,
    },
    {
      id: "embarcacoes",
      label: "Embarcações",
      shortLabel: "Barcos",
      icon: Ship,
    },
    {
      id: "equipe",
      label: "Marinheiros & Rotas",
      shortLabel: "Equipe",
      icon: Users,
    },
    {
      id: "combustivel",
      label: "Combustível & Faturas",
      shortLabel: "Combust.",
      icon: Droplets,
    },
    {
      id: "gestao",
      label: "Gestão & Relatórios",
      shortLabel: "Gestão",
      icon: BarChart3,
    },
  ];

  const todayCount = agendamentos.filter(
    (a) => a.data === selectedDate && a.status !== "cancelado"
  ).length;

  return (
    <div
      className={`${
        embedded
          ? "h-full overflow-y-auto bg-background light-scrollbar"
          : "min-h-[100dvh] bg-background"
      } flex flex-col md:flex-row text-foreground font-sans`}
    >
      {ConfirmDialogElement}

      {/* Desktop Sidebar */}
      <aside
        className={`${
          embedded ? "hidden lg:flex lg:w-60" : "hidden md:flex md:w-64"
        } shrink-0 bg-sidebar border-r border-sidebar-border flex-col justify-between`}
      >
        <div className="p-4 space-y-5">
          <div className="flex items-center gap-3 pb-3 border-b border-sidebar-border">
            <div className="size-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <Anchor className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate leading-tight">
                Passeios do Vale
              </p>
              <p className="text-[11px] font-medium text-muted-foreground truncate flex items-center gap-1.5 mt-0.5">
                <span
                  className={`size-1.5 rounded-full ${
                    isSocketConnected ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                <span>Marina Velho Chico</span>
              </p>
            </div>
          </div>

          <Button
            type="button"
            onClick={() => handleOpenNew()}
            className="w-full"
          >
            <Plus className="size-4" />
            <span>Novo Passeio</span>
          </Button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full flex items-center justify-between px-3 h-9 rounded-lg text-[13px] transition-colors cursor-pointer ${
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold"
                      : "text-sidebar-foreground font-medium hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {active && (
                    <span className="absolute -left-4 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-sidebar-primary" />
                  )}
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon
                      className={`size-4 shrink-0 ${
                        active
                          ? "text-sidebar-accent-foreground"
                          : "text-muted-foreground"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === "hoje" && todayCount > 0 && (
                    <Badge
                      variant={active ? "default" : "mx"}
                      size="sm"
                      className="font-mono tabular-nums"
                    >
                      {todayCount}
                    </Badge>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-sidebar-border space-y-2 bg-muted/30">
          {operadorNome && (
            <div className="px-2 py-1">
              <p className="text-xs font-bold text-foreground truncate">
                {operadorNome}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Painel Parceiro
              </p>
            </div>
          )}
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => loadBootstrap(false)}
              className="flex-1"
              title="Sincronizar"
            >
              <RefreshCw className="size-3.5" />
              <span>Atualizar</span>
            </Button>
            {!embedded && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setPasswordModalOpen(true)}
                title="Alterar senha"
              >
                <KeyRound className="size-4" />
              </Button>
            )}
            {!embedded && onLogout && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onLogout}
                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                title="Sair"
              >
                <LogOut className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header (somente standalone) */}
        {!embedded && (
          <header className="md:hidden sticky top-0 z-30 bg-card border-b border-border px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <Anchor className="size-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground truncate leading-none">
                  Passeios do Vale
                </p>
                <p className="text-[10px] font-medium text-muted-foreground mt-0.5 flex items-center gap-1">
                  <span
                    className={`size-1.5 rounded-full ${
                      isSocketConnected ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  <span>{operadorNome || "Painel Parceiro"}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => loadBootstrap(false)}
                title="Atualizar"
              >
                <RefreshCw className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setPasswordModalOpen(true)}
                title="Alterar senha"
              >
                <KeyRound className="size-4" />
              </Button>
              {onLogout && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onLogout}
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  title="Sair"
                >
                  <LogOut className="size-4" />
                </Button>
              )}
            </div>
          </header>
        )}

        {/* Sub-barra horizontal rolável de navegação quando embedded ou mobile/tablet */}
        <div
          className={`${
            embedded ? "lg:hidden" : "md:hidden"
          } sticky top-0 z-20 bg-card border-b border-border px-3 py-2 flex items-center gap-2 overflow-x-auto hide-scrollbar`}
        >
          <Button type="button" size="xs" onClick={() => handleOpenNew()}>
            <Plus className="size-3.5" />
            <span>Novo</span>
          </Button>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? "bg-accent text-accent-foreground border border-primary/20"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Workspace */}
        <main
          className={`flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto ${
            embedded ? "pb-10" : "pb-24 md:pb-10"
          }`}
        >
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Loader2 className="size-7 animate-spin text-primary" />
              <span className="text-xs font-medium">
                Carregando agenda e embarcações...
              </span>
            </div>
          ) : (
            <>
              {activeTab === "hoje" && (
                <PasseiosHojeTab
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  onNewAgendamento={(boatId) =>
                    handleOpenNew(selectedDate, boatId)
                  }
                  onEditAgendamento={handleOpenEdit}
                  onChangeStatus={handleChangeStatus}
                  onDeleteAgendamento={handleDeleteAgendamento}
                  onOpenPlano={(ag) => setPlanoTarget(ag)}
                />
              )}

              {activeTab === "calendario" && (
                <PasseiosCalendarioTab
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  onNewAgendamento={(dateStr, boatId) =>
                    handleOpenNew(dateStr, boatId)
                  }
                  onEditAgendamento={handleOpenEdit}
                  onOpenPlano={(ag) => setPlanoTarget(ag)}
                />
              )}

              {activeTab === "embarcacoes" && (
                <PasseiosEmbarcacoesTab
                  embarcacoes={embarcacoes}
                  onRefresh={() => loadBootstrap(false)}
                  showToast={showToast}
                />
              )}

              {activeTab === "equipe" && (
                <PasseiosEquipeRotasTab
                  marinheiros={marinheiros}
                  rotas={rotas}
                  agendamentos={agendamentos}
                  onRefresh={() => loadBootstrap(false)}
                  showToast={showToast}
                />
              )}

              {activeTab === "combustivel" && (
                <PasseiosCombustivelTab
                  embarcacoes={embarcacoes}
                  showToast={showToast}
                />
              )}

              {activeTab === "gestao" && (
                <PasseiosGestaoTab
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  marinheiros={marinheiros}
                  onEditAgendamento={handleOpenEdit}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (somente standalone) */}
      {!embedded && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border safe-area-bottom">
          <div className="grid grid-cols-6 h-16 max-w-lg mx-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    active
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="size-5" />
                  <span className="text-[10px] font-semibold">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Agendamento Modal */}
      <PasseioAgendamentoModal
        isOpen={agendamentoModal.isOpen}
        onClose={() =>
          setAgendamentoModal({ isOpen: false, editing: null })
        }
        onSaved={() => loadBootstrap(false)}
        embarcacoes={embarcacoes}
        marinheiros={marinheiros}
        rotas={rotas}
        agendamentosExistentes={agendamentos}
        editingItem={agendamentoModal.editing}
        initialDate={agendamentoModal.initialDate}
        initialEmbarcacaoId={agendamentoModal.initialBoatId}
        showToast={showToast}
      />

      {/* Plano de Navegação Modal */}
      <PlanoNavegacaoModal
        isOpen={!!planoTarget}
        onClose={() => setPlanoTarget(null)}
        reservation={planoTarget ? toPlanoReservation(planoTarget) : null}
      />

      {/* Change Password Modal */}
      <Dialog open={passwordModalOpen} onOpenChange={setPasswordModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Alterar Senha de Acesso</DialogTitle>
            <DialogDescription>
              Atualize sua senha de acesso ao painel Passeios do Vale
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePasswordSubmit} className="space-y-3 text-xs">
            {passwordError && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs font-medium text-destructive">
                {passwordError}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="pv-pwd-curr">Senha Atual</Label>
              <Input
                id="pv-pwd-curr"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-pwd-new">Nova Senha</Label>
              <Input
                id="pv-pwd-new"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-pwd-conf">Confirmar Nova Senha</Label>
              <Input
                id="pv-pwd-conf"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPasswordModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" isLoading={passwordSaving}>
                Alterar Senha
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
