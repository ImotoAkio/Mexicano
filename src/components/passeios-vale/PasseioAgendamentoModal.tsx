import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Users,
  MapPin,
  Anchor,
  Compass,
  Wallet,
  Check,
} from "lucide-react";
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from "../../types";
import { getAdminToken } from "../../db";
import { getTodayBrasilia } from "./passeiosValeUtils";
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
  Textarea,
  Checkbox,
  Badge,
} from "@/components/ui";

interface PasseioAgendamentoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  embarcacoes: PasseiosValeEmbarcacao[];
  marinheiros: PasseiosValeMarinheiro[];
  rotas: PasseiosValeRota[];
  agendamentosExistentes: PasseiosValeAgendamento[];
  editingItem?: PasseiosValeAgendamento | null;
  initialDate?: string;
  initialEmbarcacaoId?: string;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const TURNO_PRESETS = [
  { id: "manha", label: "Manhã", inicio: "09:00", fim: "13:00" },
  { id: "tarde", label: "Tarde", inicio: "13:30", fim: "17:30" },
  { id: "por_do_sol", label: "Pôr do Sol", inicio: "16:30", fim: "19:00" },
  { id: "dia_inteiro", label: "Dia Inteiro", inicio: "09:00", fim: "17:00" },
];

export default function PasseioAgendamentoModal({
  isOpen,
  onClose,
  onSaved,
  embarcacoes,
  marinheiros,
  rotas,
  agendamentosExistentes,
  editingItem,
  initialDate,
  initialEmbarcacaoId,
  showToast,
}: PasseioAgendamentoModalProps) {
  const activeBoats = useMemo(
    () =>
      embarcacoes.filter(
        (b) => b.ativo || b.id === editingItem?.embarcacaoId
      ),
    [embarcacoes, editingItem]
  );
  const activeMarinheiros = useMemo(
    () =>
      marinheiros.filter(
        (m) => m.ativo || m.id === editingItem?.marinheiroId
      ),
    [marinheiros, editingItem]
  );
  const activeRotas = useMemo(
    () => rotas.filter((r) => r.ativo || r.id === editingItem?.rotaId),
    [rotas, editingItem]
  );

  const [embarcacaoId, setEmbarcacaoId] = useState("");
  const [data, setData] = useState(getTodayBrasilia());
  const [periodo, setPeriodo] = useState("manha");
  const [horaInicio, setHoraInicio] = useState("09:00");
  const [horaFim, setHoraFim] = useState("13:00");
  const [tipoPasseio, setTipoPasseio] = useState("privativo");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteTelefone, setClienteTelefone] = useState("");
  const [clienteDocumento, setClienteDocumento] = useState("");
  const [pessoasABordo, setPessoasABordo] = useState("4");
  const [marinheiroId, setMarinheiroId] = useState("");
  const [marinheiroNome, setMarinheiroNome] = useState("");
  const [marinheiroTelefone, setMarinheiroTelefone] = useState("");
  const [rotaId, setRotaId] = useState("");
  const [rotaNome, setRotaNome] = useState("");
  const [pontoEmbarque, setPontoEmbarque] = useState(
    "Marina Club Velho Chico"
  );
  const [pontosParada, setPontosParada] = useState("");
  const [observacoesNavegacao, setObservacoesNavegacao] = useState("");
  const [status, setStatus] =
    useState<PasseiosValeAgendamento["status"]>("confirmado");
  const [sincronizarMarina, setSincronizarMarina] = useState(true);
  const [valorTotal, setValorTotal] = useState("");
  const [valorSinal, setValorSinal] = useState("");
  const [statusPagamento, setStatusPagamento] = useState<
    "pendente" | "sinal_pago" | "pago" | "cortesia"
  >("pendente");
  const [observacoesInternas, setObservacoesInternas] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editingItem) {
      setEmbarcacaoId(editingItem.embarcacaoId);
      setData(editingItem.data);
      setPeriodo(editingItem.periodo || "personalizado");
      setHoraInicio(editingItem.horaInicio);
      setHoraFim(editingItem.horaFim);
      setTipoPasseio(editingItem.tipoPasseio || "privativo");
      setClienteNome(editingItem.clienteNome || "");
      setClienteTelefone(editingItem.clienteTelefone || "");
      setClienteDocumento(editingItem.clienteDocumento || "");
      setPessoasABordo(String(editingItem.pessoasABordo || 2));
      setMarinheiroId(editingItem.marinheiroId || "");
      setMarinheiroNome(editingItem.marinheiroNome || "");
      setMarinheiroTelefone(editingItem.marinheiroTelefone || "");
      setRotaId(editingItem.rotaId || "");
      setRotaNome(editingItem.rotaNome || "");
      setPontoEmbarque(
        editingItem.pontoEmbarque || "Marina Club Velho Chico"
      );
      setPontosParada(editingItem.pontosParada || "");
      setObservacoesNavegacao(editingItem.observacoesNavegacao || "");
      setStatus(editingItem.status || "confirmado");
      setSincronizarMarina(editingItem.sincronizarMarina !== false);
      setValorTotal(
        editingItem.valorTotal !== undefined && editingItem.valorTotal !== null
          ? String(editingItem.valorTotal)
          : ""
      );
      setValorSinal(
        editingItem.valorSinal !== undefined && editingItem.valorSinal !== null
          ? String(editingItem.valorSinal)
          : ""
      );
      setStatusPagamento(editingItem.statusPagamento || "pendente");
      setObservacoesInternas(editingItem.observacoesInternas || "");
    } else {
      const defaultBoat =
        activeBoats.find((b) => b.id === initialEmbarcacaoId) ||
        activeBoats[0] ||
        null;
      setEmbarcacaoId(defaultBoat?.id || "");
      setData(initialDate || getTodayBrasilia());
      setPeriodo("manha");
      setHoraInicio("09:00");
      setHoraFim("13:00");
      setTipoPasseio("privativo");
      setClienteNome("");
      setClienteTelefone("");
      setClienteDocumento("");
      setPessoasABordo("4");
      setMarinheiroId("");
      setMarinheiroNome("");
      setMarinheiroTelefone("");
      const defaultRota = activeRotas[0];
      setRotaId(defaultRota?.id || "");
      setRotaNome(defaultRota?.nome || "");
      setPontoEmbarque(
        defaultRota?.pontoEmbarque || "Marina Club Velho Chico"
      );
      setPontosParada(defaultRota?.descricao || "");
      setObservacoesNavegacao("");
      setStatus("confirmado");
      setSincronizarMarina(true);
      setValorTotal(
        defaultBoat?.valorPadrao ? String(defaultBoat.valorPadrao) : ""
      );
      setValorSinal("");
      setStatusPagamento("pendente");
      setObservacoesInternas("");
    }
  }, [
    isOpen,
    editingItem,
    initialDate,
    initialEmbarcacaoId,
    activeBoats,
    activeRotas,
  ]);

  const selectedBoat = useMemo(
    () => activeBoats.find((b) => b.id === embarcacaoId) || null,
    [activeBoats, embarcacaoId]
  );

  const localConflict = useMemo(() => {
    if (
      !embarcacaoId ||
      !data ||
      !horaInicio ||
      !horaFim ||
      status === "cancelado"
    )
      return null;
    if (horaFim <= horaInicio) return null;
    return (
      agendamentosExistentes.find(
        (ag) =>
          ag.id !== editingItem?.id &&
          ag.embarcacaoId === embarcacaoId &&
          ag.data === data &&
          ag.status !== "cancelado" &&
          ag.horaInicio < horaFim &&
          ag.horaFim > horaInicio
      ) || null
    );
  }, [
    agendamentosExistentes,
    editingItem?.id,
    embarcacaoId,
    data,
    horaInicio,
    horaFim,
    status,
  ]);

  const marinheiroOptions = useMemo(
    () =>
      activeMarinheiros.map((m) => ({
        value: m.id,
        label: m.nome,
        sublabel: m.telefone || m.habilitacao || undefined,
        keywords: `${m.nome} ${m.telefone || ""}`,
      })),
    [activeMarinheiros]
  );

  const rotaOptions = useMemo(
    () =>
      activeRotas.map((r) => ({
        value: r.id,
        label: r.nome,
        sublabel: r.duracaoPadraoHoras
          ? `${r.duracaoPadraoHoras}h • ${
              r.pontoEmbarque || "Marina Club Velho Chico"
            }`
          : r.pontoEmbarque || undefined,
        keywords: `${r.nome} ${r.descricao || ""}`,
      })),
    [activeRotas]
  );

  const capacityExceeded =
    selectedBoat && Number(pessoasABordo) > selectedBoat.capacidadePassageiros;

  const handleSelectTurno = (preset: (typeof TURNO_PRESETS)[number]) => {
    setPeriodo(preset.id);
    setHoraInicio(preset.inicio);
    setHoraFim(preset.fim);
  };

  const handleSelectMarinheiro = (id: string) => {
    setMarinheiroId(id);
    if (!id) {
      setMarinheiroTelefone("");
      return;
    }
    const found = activeMarinheiros.find((m) => m.id === id);
    if (found) {
      setMarinheiroNome(found.nome);
      setMarinheiroTelefone(found.telefone || "");
    }
  };

  const handleSelectRota = (id: string) => {
    setRotaId(id);
    if (!id) return;
    const found = activeRotas.find((r) => r.id === id);
    if (found) {
      setRotaNome(found.nome);
      if (found.pontoEmbarque) setPontoEmbarque(found.pontoEmbarque);
      if (found.descricao) setPontosParada(found.descricao);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!embarcacaoId) {
      setErrorMsg("Selecione uma embarcação.");
      return;
    }
    if (!clienteNome.trim()) {
      setErrorMsg("Informe o nome do cliente / contratante.");
      return;
    }
    if (!data || !horaInicio || !horaFim) {
      setErrorMsg("Informe data e horários do passeio.");
      return;
    }
    if (horaFim <= horaInicio) {
      setErrorMsg(
        "O horário de retorno deve ser maior que o horário de saída."
      );
      return;
    }

    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingItem
        ? `/api/passeios-vale/agendamentos/${editingItem.id}`
        : "/api/passeios-vale/agendamentos";
      const method = editingItem ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          embarcacaoId,
          data,
          periodo,
          horaInicio,
          horaFim,
          tipoPasseio,
          clienteNome: clienteNome.trim(),
          clienteTelefone: clienteTelefone.trim() || null,
          clienteDocumento: clienteDocumento.trim() || null,
          pessoasABordo: Math.max(1, Number(pessoasABordo) || 1),
          marinheiroId: marinheiroId || null,
          marinheiroNome: marinheiroNome.trim() || null,
          marinheiroTelefone: marinheiroTelefone.trim() || null,
          rotaId: rotaId || null,
          rotaNome: rotaNome.trim() || null,
          pontoEmbarque: pontoEmbarque.trim() || "Marina Club Velho Chico",
          pontosParada: pontosParada.trim() || null,
          observacoesNavegacao: observacoesNavegacao.trim() || null,
          status,
          sincronizarMarina,
          valorTotal: valorTotal !== "" ? Number(valorTotal) : null,
          valorSinal: valorSinal !== "" ? Number(valorSinal) : null,
          statusPagamento,
          observacoesInternas: observacoesInternas.trim() || null,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(
          json?.message || "Não foi possível salvar o agendamento."
        );
        return;
      }

      showToast(
        editingItem
          ? "Passeio atualizado com sucesso."
          : "Passeio agendado com sucesso.",
        "success"
      );
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro de conexão ao salvar passeio.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[92dvh] flex flex-col p-0 overflow-hidden gap-0">
        {/* Header fixo */}
        <DialogHeader className="px-6 py-4 border-b border-border/80 shrink-0 pr-12">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground border border-primary/15">
              <Compass className="size-5" />
            </div>
            <div>
              <DialogTitle>
                {editingItem ? "Editar Passeio" : "Novo Agendamento de Passeio"}
              </DialogTitle>
              <DialogDescription>
                Programação completa para navegação e controle da Marina
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Form Body rolável */}
        <form
          id="passeio-agendamento-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-6 space-y-5 text-xs light-scrollbar"
        >
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Embarcação */}
          <div className="space-y-2">
            <Label>Embarcação *</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeBoats.map((boat) => {
                const selected = boat.id === embarcacaoId;
                return (
                  <button
                    key={boat.id}
                    type="button"
                    onClick={() => {
                      setEmbarcacaoId(boat.id);
                      if (!editingItem && boat.valorPadrao && !valorTotal) {
                        setValorTotal(String(boat.valorPadrao));
                      }
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-accent/60 ring-1 ring-primary"
                        : "border-border bg-card hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="size-3 rounded-full shrink-0"
                        style={{
                          backgroundColor: boat.corCalendario || "#2b1120",
                        }}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">
                          {boat.nome}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {boat.tipo === "catamara"
                            ? "Catamarã"
                            : boat.tipo === "jet"
                            ? "Jet Ski"
                            : "Lancha"}{" "}
                          · até {boat.capacidadePassageiros} pess.
                        </p>
                      </div>
                    </div>
                    {boat.sempreNaAgua && (
                      <Badge variant="info" size="sm">
                        Na água
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Data & Horários */}
          <div className="space-y-3 rounded-xl border border-border/80 bg-muted/40 p-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-data">Data *</Label>
                <Input
                  id="pv-ag-data"
                  type="date"
                  required
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-inicio">Saída *</Label>
                <Input
                  id="pv-ag-inicio"
                  type="time"
                  required
                  value={horaInicio}
                  onChange={(e) => {
                    setHoraInicio(e.target.value);
                    setPeriodo("personalizado");
                  }}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-fim">Retorno *</Label>
                <Input
                  id="pv-ag-fim"
                  type="time"
                  required
                  value={horaFim}
                  onChange={(e) => {
                    setHoraFim(e.target.value);
                    setPeriodo("personalizado");
                  }}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <Clock className="size-3.5" /> Turno rápido:
              </span>
              {TURNO_PRESETS.map((preset) => {
                const isSelectedTurno =
                  periodo === preset.id &&
                  horaInicio === preset.inicio &&
                  horaFim === preset.fim;
                return (
                  <Button
                    key={preset.id}
                    type="button"
                    size="xs"
                    variant={isSelectedTurno ? "default" : "outline"}
                    onClick={() => handleSelectTurno(preset)}
                  >
                    {preset.label} ({preset.inicio}–{preset.fim})
                  </Button>
                );
              })}
            </div>

            {localConflict && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300">
                <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Conflito detectado: <b>{selectedBoat?.nome}</b> já tem passeio
                  de <b>{localConflict.horaInicio}</b> às{" "}
                  <b>{localConflict.horaFim}</b> ({localConflict.clienteNome}).
                </span>
              </div>
            )}
          </div>

          {/* Cliente & Passageiros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="pv-ag-cliente">Cliente / Contratante *</Label>
              <Input
                id="pv-ag-cliente"
                type="text"
                required
                placeholder="Nome completo ou grupo"
                value={clienteNome}
                onChange={(e) => setClienteNome(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-ag-tel">WhatsApp / Telefone</Label>
              <Input
                id="pv-ag-tel"
                type="tel"
                placeholder="(87) 99999-9999"
                value={clienteTelefone}
                onChange={(e) => setClienteTelefone(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-pax">Pessoas a Bordo *</Label>
                <div className="relative">
                  <Users className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="pv-ag-pax"
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={pessoasABordo}
                    onChange={(e) => setPessoasABordo(e.target.value)}
                    className="pl-8 font-mono font-semibold tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Modalidade</Label>
                <Select value={tipoPasseio} onValueChange={setTipoPasseio}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="privativo">Privativo</SelectItem>
                    <SelectItem value="compartilhado">Compartilhado</SelectItem>
                    <SelectItem value="evento">Evento</SelectItem>
                    <SelectItem value="translado">Translado</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {capacityExceeded && (
              <div className="sm:col-span-2 flex items-center gap-2 rounded-lg border border-amber-200/80 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300">
                <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Atenção: {pessoasABordo} passageiros excede a capacidade
                  configurada de {selectedBoat?.capacidadePassageiros} pessoas
                  para {selectedBoat?.nome}.
                </span>
              </div>
            )}
          </div>

          {/* Marinheiro & Rota / Navegação */}
          <div className="space-y-3 rounded-xl border border-border/80 bg-muted/40 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <MapPin className="size-4 text-primary" />
              <span>Marinheiro & Informações para Navegação</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Marinheiro Responsável</Label>
                <Combobox
                  options={marinheiroOptions}
                  value={marinheiroId}
                  onValueChange={handleSelectMarinheiro}
                  placeholder="Selecionar ou digitar ao lado..."
                  searchPlaceholder="Buscar marinheiro..."
                  emptyText="Nenhum marinheiro encontrado."
                  clearable
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-mar-nome">
                  Nome do Marinheiro (Livre)
                </Label>
                <Input
                  id="pv-ag-mar-nome"
                  type="text"
                  placeholder="Nome do marinheiro piloto"
                  value={marinheiroNome}
                  onChange={(e) => {
                    setMarinheiroNome(e.target.value);
                    if (marinheiroId) setMarinheiroId("");
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Rota Pré-cadastrada</Label>
                <Combobox
                  options={rotaOptions}
                  value={rotaId}
                  onValueChange={handleSelectRota}
                  placeholder="Rota personalizada..."
                  searchPlaceholder="Buscar rota..."
                  emptyText="Nenhuma rota cadastrada."
                  clearable
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-rota-nome">
                  Rota / Destino Principal
                </Label>
                <Input
                  id="pv-ag-rota-nome"
                  type="text"
                  placeholder="Ex: Ilha do Rodeadouro"
                  value={rotaNome}
                  onChange={(e) => setRotaNome(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-embarque">Ponto de Embarque</Label>
                <Input
                  id="pv-ag-embarque"
                  type="text"
                  placeholder="Marina Club Velho Chico"
                  value={pontoEmbarque}
                  onChange={(e) => setPontoEmbarque(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-paradas">Pontos de Parada</Label>
                <Input
                  id="pv-ag-paradas"
                  type="text"
                  placeholder="Ex: Banco de areia, Orla, Ilha..."
                  value={pontosParada}
                  onChange={(e) => setPontosParada(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-ag-obs-nav">
                Orientações de Navegação (Visível para Marinheiro e Marina)
              </Label>
              <Textarea
                id="pv-ag-obs-nav"
                rows={2}
                placeholder="Ex: Levar cooler com gelo, parada para almoço às 13h, embarque prioritário no píer..."
                value={observacoesNavegacao}
                onChange={(e) => setObservacoesNavegacao(e.target.value)}
                className="min-h-[60px]"
              />
            </div>
          </div>

          {/* Financeiro & Status */}
          <div className="space-y-3 rounded-xl border border-border/80 bg-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Wallet className="size-4 text-muted-foreground" />
              <span>Gestão Comercial & Status</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(val) =>
                    setStatus(val as PasseiosValeAgendamento["status"])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="agendado">Agendado</SelectItem>
                    <SelectItem value="confirmado">Confirmado</SelectItem>
                    <SelectItem value="em_navegacao">Em Navegação</SelectItem>
                    <SelectItem value="concluido">Concluído</SelectItem>
                    <SelectItem value="cancelado">Cancelado</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Pagamento</Label>
                <Select
                  value={statusPagamento}
                  onValueChange={(val) =>
                    setStatusPagamento(
                      val as "pendente" | "sinal_pago" | "pago" | "cortesia"
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pendente">Pendente</SelectItem>
                    <SelectItem value="sinal_pago">Sinal Pago</SelectItem>
                    <SelectItem value="pago">Pago</SelectItem>
                    <SelectItem value="cortesia">Cortesia</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-val">Valor Total (R$)</Label>
                <Input
                  id="pv-ag-val"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={valorTotal}
                  onChange={(e) => setValorTotal(e.target.value)}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-ag-sinal">Sinal (R$)</Label>
                <Input
                  id="pv-ag-sinal"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={valorSinal}
                  onChange={(e) => setValorSinal(e.target.value)}
                  className="font-mono font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-ag-obs-int">
                Observações Internas (Restrito Passeios do Vale)
              </Label>
              <Input
                id="pv-ag-obs-int"
                type="text"
                placeholder="Notas internas de pagamento, comissão ou contato (não aparece para a Marina)"
                value={observacoesInternas}
                onChange={(e) => setObservacoesInternas(e.target.value)}
              />
            </div>
          </div>

          {/* Integração Marina */}
          <label className="flex items-start gap-3 rounded-xl border border-primary/20 bg-accent/50 p-3.5 cursor-pointer">
            <Checkbox
              checked={sincronizarMarina}
              onCheckedChange={(checked) =>
                setSincronizarMarina(Boolean(checked))
              }
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Anchor className="size-3.5 text-primary" />
                <span>Acompanhamento na Fila da Marina</span>
              </span>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Envia automaticamente este passeio para a fila diária da Marina.
                Como a embarcação permanece sempre na água, a equipe acompanha
                saída, retorno e abastecimento sem exigir descida de rampa.
              </p>
            </div>
          </label>
        </form>

        {/* Footer fixo */}
        <DialogFooter className="px-6 py-3.5 border-t border-border/80 bg-muted/30 shrink-0">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="passeio-agendamento-form"
            isLoading={saving}
          >
            <Check className="size-4" />
            <span>
              {editingItem ? "Salvar Alterações" : "Agendar Passeio"}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
