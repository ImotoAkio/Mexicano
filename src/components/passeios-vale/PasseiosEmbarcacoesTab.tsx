import React, { useState } from "react";
import {
  Anchor,
  Check,
  Edit2,
  Plus,
  Ship,
  Trash2,
  Users,
} from "lucide-react";
import { PasseiosValeEmbarcacao } from "../../types";
import { getAdminToken } from "../../db";
import { formatCurrencyBRL } from "./passeiosValeUtils";
import {
  PageHeader,
  Card,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  useConfirm,
} from "@/components/ui";

interface PasseiosEmbarcacoesTabProps {
  embarcacoes: PasseiosValeEmbarcacao[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const COLOR_PRESETS = [
  "#2b1120",
  "#0f766e",
  "#2563eb",
  "#0369a1",
  "#d97706",
  "#b4402f",
];

export default function PasseiosEmbarcacoesTab({
  embarcacoes,
  onRefresh,
  showToast,
}: PasseiosEmbarcacoesTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PasseiosValeEmbarcacao | null>(null);
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<"lancha" | "catamara" | "jet" | "outro">(
    "lancha"
  );
  const [capacidadePassageiros, setCapacidadePassageiros] = useState("12");
  const [corCalendario, setCorCalendario] = useState("#0f766e");
  const [sempreNaAgua, setSempreNaAgua] = useState(true);
  const [localAtracao, setLocalAtracao] = useState("Vaga Molhada (Na Água)");
  const [modelo, setModelo] = useState("");
  const [tamanhoPes, setTamanhoPes] = useState("");
  const [valorPadrao, setValorPadrao] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [saving, setSaving] = useState(false);

  const { confirm, ConfirmDialogElement } = useConfirm();

  const openCreate = () => {
    setEditing(null);
    setNome("");
    setTipo("lancha");
    setCapacidadePassageiros("12");
    setCorCalendario("#0f766e");
    setSempreNaAgua(true);
    setLocalAtracao("Vaga Molhada (Na Água)");
    setModelo("");
    setTamanhoPes("");
    setValorPadrao("");
    setObservacoes("");
    setAtivo(true);
    setModalOpen(true);
  };

  const openEdit = (boat: PasseiosValeEmbarcacao) => {
    setEditing(boat);
    setNome(boat.nome);
    setTipo(boat.tipo);
    setCapacidadePassageiros(String(boat.capacidadePassageiros || 12));
    setCorCalendario(boat.corCalendario || "#0f766e");
    setSempreNaAgua(boat.sempreNaAgua);
    setLocalAtracao(boat.localAtracao || "Vaga Molhada (Na Água)");
    setModelo(boat.modelo || "");
    setTamanhoPes(boat.tamanhoPes || "");
    setValorPadrao(
      boat.valorPadrao !== undefined && boat.valorPadrao !== null
        ? String(boat.valorPadrao)
        : ""
    );
    setObservacoes(boat.observacoes || "");
    setAtivo(boat.ativo);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editing
        ? `/api/passeios-vale/embarcacoes/${editing.id}`
        : "/api/passeios-vale/embarcacoes";
      const res = await fetch(url, {
        method: editing ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: nome.trim(),
          tipo,
          capacidadePassageiros: Math.max(
            1,
            Number(capacidadePassageiros) || 12
          ),
          corCalendario,
          sempreNaAgua,
          localAtracao: localAtracao.trim() || "Vaga Molhada (Na Água)",
          modelo: modelo.trim() || null,
          tamanhoPes: tamanhoPes.trim() || null,
          valorPadrao: valorPadrao !== "" ? Number(valorPadrao) : null,
          observacoes: observacoes.trim() || null,
          ativo,
          ordem: editing?.ordem ?? embarcacoes.length + 1,
        }),
      });
      const json = await res.json();
      if (!res.ok)
        throw new Error(json?.message || "Erro ao salvar embarcação.");
      showToast(
        editing ? "Embarcação atualizada." : "Embarcação cadastrada.",
        "success"
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Falha ao salvar embarcação.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (boat: PasseiosValeEmbarcacao) => {
    const ok = await confirm({
      title: "Remover ou desativar embarcação",
      description: `Remover ou desativar a embarcação "${boat.nome}"?`,
      confirmLabel: "Remover",
      variant: "destructive",
    });
    if (!ok) return;

    try {
      const token = getAdminToken();
      const res = await fetch(`/api/passeios-vale/embarcacoes/${boat.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Erro ao remover.");
      showToast(
        json.deactivated
          ? "Embarcação desativada para preservar o histórico de passeios."
          : "Embarcação removida.",
        "info"
      );
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Erro ao remover embarcação.", "error");
    }
  };

  return (
    <div className="space-y-4">
      {ConfirmDialogElement}

      <PageHeader
        title="Embarcações da Passeios do Vale"
        subtitle="Configure lanchas, catamarãs, capacidade, cores do calendário e regime de atracação na água"
        actions={
          <Button type="button" onClick={openCreate}>
            <Plus className="size-4" />
            <span>Nova Embarcação</span>
          </Button>
        }
      />

      {embarcacoes.length === 0 ? (
        <EmptyState
          icon={<Ship />}
          title="Nenhuma embarcação cadastrada"
          description="Adicione as embarcações operadas pela Passeios do Vale para gerenciar agenda e capacidade."
          action={
            <Button type="button" onClick={openCreate}>
              <Plus className="size-4" />
              <span>Nova Embarcação</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {embarcacoes.map((boat) => (
            <Card key={boat.id} className={!boat.ativo ? "opacity-65" : undefined}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="size-10 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{
                        backgroundColor: boat.corCalendario || "#2b1120",
                      }}
                    >
                      <Ship className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-foreground truncate">
                        {boat.nome}
                      </h3>
                      <p className="text-xs text-muted-foreground capitalize">
                        {boat.tipo === "catamara" ? "Catamarã" : boat.tipo}
                        {boat.modelo ? ` · ${boat.modelo}` : ""}
                        {boat.tamanhoPes ? ` · ${boat.tamanhoPes}` : ""}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={boat.ativo ? "success" : "secondary"}
                    size="sm"
                  >
                    {boat.ativo ? "Ativa" : "Inativa"}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge variant="outline" size="md">
                    <Users className="size-3.5 text-muted-foreground" />
                    {boat.capacidadePassageiros} passageiros
                  </Badge>
                  {boat.sempreNaAgua && (
                    <Badge variant="info" size="md">
                      <Anchor className="size-3.5" />
                      Sempre na água
                    </Badge>
                  )}
                  {boat.valorPadrao ? (
                    <Badge variant="mx" size="md" className="font-mono tabular-nums">
                      Base: {formatCurrencyBRL(boat.valorPadrao)}
                    </Badge>
                  ) : null}
                </div>

                {boat.localAtracao && (
                  <p className="text-[11px] text-muted-foreground">
                    Local:{" "}
                    <b className="text-foreground">{boat.localAtracao}</b>
                  </p>
                )}
                {boat.observacoes && (
                  <p className="rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs text-muted-foreground">
                    {boat.observacoes}
                  </p>
                )}

                <div className="pt-2 border-t border-border/70 flex items-center justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEdit(boat)}
                  >
                    <Edit2 className="size-3.5" />
                    <span>Configurar</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleDelete(boat)}
                    className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                    title="Remover ou desativar"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto light-scrollbar">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Configurar Embarcação" : "Nova Embarcação"}
            </DialogTitle>
            <DialogDescription>
              Defina capacidade, valor base e cor de identificação no calendário
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="pv-boat-nome">Nome da Embarcação *</Label>
              <Input
                id="pv-boat-nome"
                type="text"
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex: Passeios do Vale, Catamarã II..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <Select
                  value={tipo}
                  onValueChange={(val) =>
                    setTipo(val as "lancha" | "catamara" | "jet" | "outro")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lancha">Lancha</SelectItem>
                    <SelectItem value="catamara">Catamarã</SelectItem>
                    <SelectItem value="jet">Jet Ski</SelectItem>
                    <SelectItem value="outro">Outro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-boat-cap">Capacidade (Pessoas) *</Label>
                <Input
                  id="pv-boat-cap"
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={capacidadePassageiros}
                  onChange={(e) => setCapacidadePassageiros(e.target.value)}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-boat-modelo">Modelo</Label>
                <Input
                  id="pv-boat-modelo"
                  type="text"
                  value={modelo}
                  onChange={(e) => setModelo(e.target.value)}
                  placeholder="Ex: Focker 275"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-boat-tam">Tamanho</Label>
                <Input
                  id="pv-boat-tam"
                  type="text"
                  value={tamanhoPes}
                  onChange={(e) => setTamanhoPes(e.target.value)}
                  placeholder="Ex: 28 pés"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-boat-local">Local de Atracação</Label>
                <Input
                  id="pv-boat-local"
                  type="text"
                  value={localAtracao}
                  onChange={(e) => setLocalAtracao(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-boat-valor">Valor Base (R$)</Label>
                <Input
                  id="pv-boat-valor"
                  type="number"
                  step="0.01"
                  min="0"
                  value={valorPadrao}
                  onChange={(e) => setValorPadrao(e.target.value)}
                  placeholder="Opcional"
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Cor no Calendário</Label>
              <div className="flex items-center gap-2 pt-1">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCorCalendario(c)}
                    className={`size-7 rounded-full border-2 cursor-pointer transition-transform ${
                      corCalendario === c
                        ? "border-foreground scale-110"
                        : "border-card"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={corCalendario}
                  onChange={(e) => setCorCalendario(e.target.value)}
                  className="size-8 rounded border border-border cursor-pointer bg-transparent"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-boat-obs">Observações</Label>
              <Textarea
                id="pv-boat-obs"
                rows={2}
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="min-h-[60px] resize-none"
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={sempreNaAgua}
                  onCheckedChange={(c) => setSempreNaAgua(Boolean(c))}
                />
                <span className="font-medium text-foreground">
                  Fica sempre na água (sem necessidade de descida na rampa da
                  Marina)
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={ativo}
                  onCheckedChange={(c) => setAtivo(Boolean(c))}
                />
                <span className="font-medium text-foreground">
                  Embarcação ativa para novos agendamentos
                </span>
              </label>
            </div>

            <DialogFooter className="pt-3 border-t border-border/80">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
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
