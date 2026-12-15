import React, { useState } from "react";
import {
  Check,
  Clock,
  Edit2,
  MapPin,
  Phone,
  Plus,
  Shield,
  Trash2,
  User,
} from "lucide-react";
import {
  PasseiosValeAgendamento,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from "../../types";
import { getAdminToken } from "../../db";
import {
  PageHeader,
  Card,
  CardContent,
  Button,
  Input,
  Label,
  Textarea,
  Checkbox,
  Badge,
  Tabs,
  TabsList,
  TabsTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  useConfirm,
} from "@/components/ui";

interface PasseiosEquipeRotasTabProps {
  marinheiros: PasseiosValeMarinheiro[];
  rotas: PasseiosValeRota[];
  agendamentos: PasseiosValeAgendamento[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export default function PasseiosEquipeRotasTab({
  marinheiros,
  rotas,
  agendamentos,
  onRefresh,
  showToast,
}: PasseiosEquipeRotasTabProps) {
  const [subTab, setSubTab] = useState<"marinheiros" | "rotas">(
    "marinheiros"
  );

  // Marinheiro Modal
  const [marModalOpen, setMarModalOpen] = useState(false);
  const [editingMar, setEditingMar] = useState<PasseiosValeMarinheiro | null>(
    null
  );
  const [marNome, setMarNome] = useState("");
  const [marTelefone, setMarTelefone] = useState("");
  const [marHabilitacao, setMarHabilitacao] = useState("");
  const [marObs, setMarObs] = useState("");
  const [marAtivo, setMarAtivo] = useState(true);

  // Rota Modal
  const [rotaModalOpen, setRotaModalOpen] = useState(false);
  const [editingRota, setEditingRota] = useState<PasseiosValeRota | null>(null);
  const [rotaNome, setRotaNome] = useState("");
  const [rotaDuracao, setRotaDuracao] = useState("4");
  const [rotaEmbarque, setRotaEmbarque] = useState("Marina Club Velho Chico");
  const [rotaDesc, setRotaDesc] = useState("");
  const [rotaAtivo, setRotaAtivo] = useState(true);

  const [saving, setSaving] = useState(false);
  const { confirm, ConfirmDialogElement } = useConfirm();

  const openCreateMar = () => {
    setEditingMar(null);
    setMarNome("");
    setMarTelefone("");
    setMarHabilitacao("");
    setMarObs("");
    setMarAtivo(true);
    setMarModalOpen(true);
  };

  const openEditMar = (m: PasseiosValeMarinheiro) => {
    setEditingMar(m);
    setMarNome(m.nome);
    setMarTelefone(m.telefone || "");
    setMarHabilitacao(m.habilitacao || "");
    setMarObs(m.observacoes || "");
    setMarAtivo(m.ativo);
    setMarModalOpen(true);
  };

  const handleSaveMar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!marNome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingMar
        ? `/api/passeios-vale/marinheiros/${editingMar.id}`
        : "/api/passeios-vale/marinheiros";
      const res = await fetch(url, {
        method: editingMar ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: marNome.trim(),
          telefone: marTelefone.trim() || null,
          habilitacao: marHabilitacao.trim() || null,
          observacoes: marObs.trim() || null,
          ativo: marAtivo,
        }),
      });
      if (!res.ok) throw new Error("Falha ao salvar marinheiro.");
      showToast(
        editingMar ? "Marinheiro atualizado." : "Marinheiro cadastrado.",
        "success"
      );
      setMarModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Erro ao salvar marinheiro.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMar = async (m: PasseiosValeMarinheiro) => {
    const ok = await confirm({
      title: "Remover marinheiro",
      description: `Remover o marinheiro "${m.nome}"?`,
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const token = getAdminToken();
      await fetch(`/api/passeios-vale/marinheiros/${m.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast("Marinheiro removido.", "info");
      await onRefresh();
    } catch {
      showToast("Erro ao remover marinheiro.", "error");
    }
  };

  const openCreateRota = () => {
    setEditingRota(null);
    setRotaNome("");
    setRotaDuracao("4");
    setRotaEmbarque("Marina Club Velho Chico");
    setRotaDesc("");
    setRotaAtivo(true);
    setRotaModalOpen(true);
  };

  const openEditRota = (r: PasseiosValeRota) => {
    setEditingRota(r);
    setRotaNome(r.nome);
    setRotaDuracao(r.duracaoPadraoHoras ? String(r.duracaoPadraoHoras) : "");
    setRotaEmbarque(r.pontoEmbarque || "Marina Club Velho Chico");
    setRotaDesc(r.descricao || "");
    setRotaAtivo(r.ativo);
    setRotaModalOpen(true);
  };

  const handleSaveRota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotaNome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingRota
        ? `/api/passeios-vale/rotas/${editingRota.id}`
        : "/api/passeios-vale/rotas";
      const res = await fetch(url, {
        method: editingRota ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: rotaNome.trim(),
          duracaoPadraoHoras: rotaDuracao !== "" ? Number(rotaDuracao) : null,
          pontoEmbarque: rotaEmbarque.trim() || "Marina Club Velho Chico",
          descricao: rotaDesc.trim() || null,
          ativo: rotaAtivo,
        }),
      });
      if (!res.ok) throw new Error("Falha ao salvar rota.");
      showToast(
        editingRota ? "Rota atualizada." : "Rota cadastrada.",
        "success"
      );
      setRotaModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Erro ao salvar rota.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRota = async (r: PasseiosValeRota) => {
    const ok = await confirm({
      title: "Remover rota",
      description: `Remover a rota "${r.nome}"?`,
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const token = getAdminToken();
      await fetch(`/api/passeios-vale/rotas/${r.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast("Rota removida.", "info");
      await onRefresh();
    } catch {
      showToast("Erro ao remover rota.", "error");
    }
  };

  return (
    <div className="space-y-4">
      {ConfirmDialogElement}

      <PageHeader
        title="Marinheiros & Rotas de Navegação"
        subtitle="Cadastre os pilotos disponíveis e os roteiros padrão para agilizar os agendamentos"
        actions={
          <>
            <Tabs
              value={subTab}
              onValueChange={(val) =>
                setSubTab(val as "marinheiros" | "rotas")
              }
              className="gap-0"
            >
              <TabsList>
                <TabsTrigger value="marinheiros">
                  Marinheiros ({marinheiros.length})
                </TabsTrigger>
                <TabsTrigger value="rotas">
                  Rotas ({rotas.length})
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <Button
              type="button"
              onClick={
                subTab === "marinheiros" ? openCreateMar : openCreateRota
              }
            >
              <Plus className="size-4" />
              <span>
                {subTab === "marinheiros" ? "Novo Marinheiro" : "Nova Rota"}
              </span>
            </Button>
          </>
        }
      />

      {subTab === "marinheiros" ? (
        marinheiros.length === 0 ? (
          <EmptyState
            icon={<User />}
            title="Nenhum marinheiro cadastrado ainda"
            description="Adicione os pilotos da equipe para vincular aos passeios."
            action={
              <Button type="button" onClick={openCreateMar}>
                <Plus className="size-4" />
                <span>Cadastrar Marinheiro</span>
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {marinheiros.map((m) => {
              const totalTrips = agendamentos.filter(
                (a) => a.marinheiroId === m.id && a.status !== "cancelado"
              ).length;
              return (
                <Card key={m.id}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="size-9 rounded-full bg-accent border border-primary/15 text-accent-foreground flex items-center justify-center font-bold text-xs shrink-0">
                          {m.nome.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-foreground truncate">
                            {m.nome}
                          </h3>
                          <p className="text-[11px] text-muted-foreground">
                            {totalTrips}{" "}
                            {totalTrips === 1
                              ? "passeio vinculado"
                              : "passeios vinculados"}
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant={m.ativo ? "success" : "secondary"}
                        size="sm"
                      >
                        {m.ativo ? "Ativo" : "Inativo"}
                      </Badge>
                    </div>

                    <div className="space-y-1 text-xs text-muted-foreground">
                      {m.telefone && (
                        <p className="flex items-center gap-1.5 font-mono">
                          <Phone className="size-3.5" />
                          <span>{m.telefone}</span>
                        </p>
                      )}
                      {m.habilitacao && (
                        <p className="flex items-center gap-1.5">
                          <Shield className="size-3.5" />
                          <span>{m.habilitacao}</span>
                        </p>
                      )}
                      {m.observacoes && (
                        <p className="text-[11px] text-muted-foreground">
                          {m.observacoes}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-border/70 flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditMar(m)}
                      >
                        <Edit2 className="size-3.5" />
                        <span>Editar</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => handleDeleteMar(m)}
                        className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : rotas.length === 0 ? (
        <EmptyState
          icon={<MapPin />}
          title="Nenhuma rota cadastrada"
          description="Adicione roteiros padrão para agilizar a criação de passeios."
          action={
            <Button type="button" onClick={openCreateRota}>
              <Plus className="size-4" />
              <span>Cadastrar Rota</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rotas.map((r) => (
            <Card key={r.id}>
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="size-4 text-primary shrink-0" />
                    <h3 className="text-sm font-bold text-foreground truncate">
                      {r.nome}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {r.duracaoPadraoHoras && (
                      <Badge variant="secondary" size="sm" className="font-mono">
                        <Clock className="size-3" /> {r.duracaoPadraoHoras}h
                      </Badge>
                    )}
                    <Badge
                      variant={r.ativo ? "success" : "secondary"}
                      size="sm"
                    >
                      {r.ativo ? "Ativa" : "Inativa"}
                    </Badge>
                  </div>
                </div>

                {r.pontoEmbarque && (
                  <p className="text-xs text-muted-foreground">
                    Embarque padrão:{" "}
                    <b className="text-foreground">{r.pontoEmbarque}</b>
                  </p>
                )}
                {r.descricao && (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {r.descricao}
                  </p>
                )}

                <div className="pt-2 border-t border-border/70 flex justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEditRota(r)}
                  >
                    <Edit2 className="size-3.5" />
                    <span>Editar</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleDeleteRota(r)}
                    className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Modal Marinheiro */}
      <Dialog open={marModalOpen} onOpenChange={setMarModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingMar ? "Editar Marinheiro" : "Novo Marinheiro"}
            </DialogTitle>
            <DialogDescription>
              Dados do piloto para escala e envio de programação via WhatsApp
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMar} className="space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="pv-mar-nome">Nome Completo *</Label>
              <Input
                id="pv-mar-nome"
                type="text"
                required
                value={marNome}
                onChange={(e) => setMarNome(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-mar-tel">WhatsApp / Telefone</Label>
              <Input
                id="pv-mar-tel"
                type="tel"
                value={marTelefone}
                onChange={(e) => setMarTelefone(e.target.value)}
                placeholder="(87) 99999-9999"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-mar-hab">
                Habilitação (CHA / Arrais / Mestre)
              </Label>
              <Input
                id="pv-mar-hab"
                type="text"
                value={marHabilitacao}
                onChange={(e) => setMarHabilitacao(e.target.value)}
                placeholder="Ex: Arrais Amador / Aquaviário"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-mar-obs">Observações</Label>
              <Input
                id="pv-mar-obs"
                type="text"
                value={marObs}
                onChange={(e) => setMarObs(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <Checkbox
                checked={marAtivo}
                onCheckedChange={(c) => setMarAtivo(Boolean(c))}
              />
              <span className="font-medium text-foreground">
                Marinheiro ativo
              </span>
            </label>
            <DialogFooter className="pt-3 border-t border-border/80">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMarModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" isLoading={saving}>
                <Check className="size-4" />
                <span>Salvar</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Rota */}
      <Dialog open={rotaModalOpen} onOpenChange={setRotaModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingRota ? "Editar Rota" : "Nova Rota de Navegação"}
            </DialogTitle>
            <DialogDescription>
              Roteiro padrão com duração, ponto de embarque e paradas
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveRota} className="space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="pv-rota-nome">Nome da Rota / Destino *</Label>
              <Input
                id="pv-rota-nome"
                type="text"
                required
                value={rotaNome}
                onChange={(e) => setRotaNome(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-rota-dur">Duração Padrão (h)</Label>
                <Input
                  id="pv-rota-dur"
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={rotaDuracao}
                  onChange={(e) => setRotaDuracao(e.target.value)}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-rota-emb">Ponto de Embarque</Label>
                <Input
                  id="pv-rota-emb"
                  type="text"
                  value={rotaEmbarque}
                  onChange={(e) => setRotaEmbarque(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pv-rota-desc">
                Paradas & Descrição do Roteiro
              </Label>
              <Textarea
                id="pv-rota-desc"
                rows={3}
                value={rotaDesc}
                onChange={(e) => setRotaDesc(e.target.value)}
                className="resize-none"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <Checkbox
                checked={rotaAtivo}
                onCheckedChange={(c) => setRotaAtivo(Boolean(c))}
              />
              <span className="font-medium text-foreground">Rota ativa</span>
            </label>
            <DialogFooter className="pt-3 border-t border-border/80">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRotaModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" isLoading={saving}>
                <Check className="size-4" />
                <span>Salvar</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
