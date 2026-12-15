import React, { useState, useEffect, useMemo } from "react";
import { User, AlertTriangle, CheckCircle } from "lucide-react";
import { UtvCotista, Cliente } from "../../types";
import { fetchWithAuth } from "../../utils/apiAuth";
import { clientDB } from "../../db";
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
  Combobox,
  toast,
} from "@/components/ui";

interface UtvCotistaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  cotistaToEdit?: UtvCotista | null;
}

export default function UtvCotistaModal({
  isOpen,
  onClose,
  onSuccess,
  cotistaToEdit,
}: UtvCotistaModalProps) {
  const [nome, setNome] = useState("");
  const [cotaNumero, setCotaNumero] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [cpf, setCpf] = useState("");
  const [limiteDiasAnual, setLimiteDiasAnual] = useState<number>(30);
  const [anoExercicio, setAnoExercicio] = useState<number>(
    new Date().getFullYear()
  );
  const [status, setStatus] = useState<"ativo" | "inativo">("ativo");
  const [selectedClienteId, setSelectedClienteId] = useState("");

  const [clientesBase, setClientesBase] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setClientesBase(clientDB.getAll() || []);

      if (cotistaToEdit) {
        setNome(cotistaToEdit.nome || "");
        setCotaNumero(cotistaToEdit.cotaNumero || "");
        setTelefone(cotistaToEdit.telefone || "");
        setEmail(cotistaToEdit.email || "");
        setCpf(cotistaToEdit.cpf || "");
        setLimiteDiasAnual(
          cotistaToEdit.limiteDiasAnual !== undefined
            ? cotistaToEdit.limiteDiasAnual
            : 30
        );
        setAnoExercicio(
          cotistaToEdit.anoExercicio || new Date().getFullYear()
        );
        setStatus(cotistaToEdit.status || "ativo");
        setSelectedClienteId(cotistaToEdit.clienteId || "");
      } else {
        setNome("");
        setCotaNumero("Cota 01");
        setTelefone("");
        setEmail("");
        setCpf("");
        setLimiteDiasAnual(30);
        setAnoExercicio(new Date().getFullYear());
        setStatus("ativo");
        setSelectedClienteId("");
      }
    }
  }, [isOpen, cotistaToEdit]);

  const clienteOptions = useMemo(
    () =>
      clientesBase.map((cli) => ({
        value: cli.id,
        label: cli.nome,
        sublabel: cli.cpf ? `CPF: ${cli.cpf}` : cli.telefone || undefined,
        keywords: `${cli.nome} ${cli.cpf || ""} ${cli.telefone || ""}`,
      })),
    [clientesBase]
  );

  // Quando seleciona um cliente da base náutica existente, preenche os dados automaticamente
  const handleSelectClienteExistente = (clienteId: string) => {
    setSelectedClienteId(clienteId);
    if (!clienteId) return;
    const cli = clientesBase.find((c) => c.id === clienteId);
    if (cli) {
      setNome(cli.nome);
      if (cli.telefone) setTelefone(cli.telefone);
      if (cli.email) setEmail(cli.email);
      if (cli.cpf) setCpf(cli.cpf);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome || !cotaNumero) {
      setError("Nome e número da cota são obrigatórios.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetchWithAuth("/api/utv/cotistas/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: cotistaToEdit?.id,
          clienteId: selectedClienteId || null,
          nome,
          cotaNumero,
          telefone,
          email,
          cpf,
          limiteDiasAnual: Number(limiteDiasAnual) || 30,
          anoExercicio: Number(anoExercicio) || new Date().getFullYear(),
          status,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.message || "Erro ao salvar cotista.");
      } else {
        toast.success(
          cotistaToEdit
            ? "Cotista UTV atualizado com sucesso!"
            : "Cotista UTV cadastrado com sucesso!"
        );
        onSuccess();
        onClose();
      }
    } catch (err: any) {
      setError(err.message || "Erro de comunicação ao salvar cotista.");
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
              <User className="size-5" />
            </div>
            <div>
              <DialogTitle>
                {cotistaToEdit ? "Editar Cotista UTV" : "Novo Cotista UTV"}
              </DialogTitle>
              <DialogDescription>
                Controle de franquia anual (30 dias) e cotas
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

          {/* Importar de Cliente Existente */}
          {clientesBase.length > 0 && !cotistaToEdit && (
            <div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/50 p-3">
              <Label>
                Vincular a Cliente Existente da Base Náutica (Opcional)
              </Label>
              <Combobox
                options={clienteOptions}
                value={selectedClienteId}
                onValueChange={handleSelectClienteExistente}
                placeholder="Nenhum (Cadastrar cotista avulso)"
                searchPlaceholder="Buscar cliente por nome ou CPF..."
                emptyText="Nenhum cliente encontrado."
                clearable
              />
            </div>
          )}

          {/* Nome e Cota */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-nome">Nome do Cotista</Label>
              <Input
                id="utv-cot-nome"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                placeholder="Ex: João da Silva"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-cota">Identificação da Cota</Label>
              <Input
                id="utv-cot-cota"
                type="text"
                value={cotaNumero}
                onChange={(e) => setCotaNumero(e.target.value)}
                required
                placeholder="Ex: Cota 01, Cota A..."
              />
            </div>
          </div>

          {/* Telefone e Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-tel">Telefone / WhatsApp</Label>
              <Input
                id="utv-cot-tel"
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="(00) 00000-0000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-email">E-mail</Label>
              <Input
                id="utv-cot-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@email.com"
              />
            </div>
          </div>

          {/* CPF */}
          <div className="space-y-1.5">
            <Label htmlFor="utv-cot-cpf">CPF</Label>
            <Input
              id="utv-cot-cpf"
              type="text"
              value={cpf}
              onChange={(e) => setCpf(e.target.value)}
              placeholder="000.000.000-00"
            />
          </div>

          {/* Franquia de Dias e Ano de Exercício */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-primary/15 bg-accent/50 p-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-limite">Limite Anual de Dias</Label>
              <Input
                id="utv-cot-limite"
                type="number"
                value={limiteDiasAnual}
                onChange={(e) => setLimiteDiasAnual(Number(e.target.value))}
                required
                className="font-bold tabular-nums"
              />
              <span className="block text-[11px] text-muted-foreground">
                Padrão operacional: 30 dias por ano
              </span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utv-cot-ano">Ano de Exercício</Label>
              <Input
                id="utv-cot-ano"
                type="number"
                value={anoExercicio}
                onChange={(e) => setAnoExercicio(Number(e.target.value))}
                required
                className="font-bold tabular-nums"
              />
              <span className="block text-[11px] text-muted-foreground">
                Ano vigente da cota
              </span>
            </div>
          </div>

          {/* Status */}
          <div className="space-y-1.5">
            <Label>Status do Cotista</Label>
            <Select
              value={status}
              onValueChange={(val) => setStatus(val as "ativo" | "inativo")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ativo">
                  Ativo (Habilitado para reservas)
                </SelectItem>
                <SelectItem value="inativo">Inativo (Bloqueado)</SelectItem>
              </SelectContent>
            </Select>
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
            <Button type="submit" isLoading={loading}>
              <CheckCircle className="size-4" />
              <span>Salvar Cotista</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
