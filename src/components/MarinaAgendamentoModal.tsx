import React, { useState, useEffect, useMemo } from 'react';
import {
  X, Calendar, Clock, Anchor, Ship, User, Phone,
  Droplets, Users, Compass, AlertCircle,
  Sparkles, Save, CalendarOff
} from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  Button, Input, Label, Textarea, Checkbox, Combobox, Badge,
  type ComboboxOption
} from '@/components/ui';
import { boatDB, clientDB } from '../db';
import { isInternalMexicano } from '../utils/constants';
import { Embarcacao, Cliente } from '../types';
import { parseAcessoriosSolicitados } from '../utils/acessoriosUtils';
import { useMarinaClosedDates, formatClosedDateBR } from '../hooks/useMarinaClosedDates';

interface MarinaAgendamentoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (reserva: any) => void;
  editingAgendamento?: any | null;
  initialDate?: string;
}

export default function MarinaAgendamentoModal({
  isOpen,
  onClose,
  onSuccess,
  editingAgendamento = null,
  initialDate
}: MarinaAgendamentoModalProps) {
  const [tipoAgendamento, setTipoAgendamento] = useState<'marina' | 'avulso'>('marina');

  // Marina Boat state
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');

  // Avulso fields
  const [nomeAvulso, setNomeAvulso] = useState('');
  const [telefoneAvulso, setTelefoneAvulso] = useState('');
  const [modeloAvulso, setModeloAvulso] = useState('');
  const [tipoAvulso, setTipoAvulso] = useState<'jet' | 'lancha'>('lancha');

  // Shared fields
  const [data, setData] = useState(() => initialDate || new Date().toISOString().split('T')[0]);
  const { getClosedDate } = useMarinaClosedDates();
  const selectedClosedDateInfo = data ? getClosedDate(data) : undefined;
  const [previsaoSaida, setPrevisaoSaida] = useState('09:00');
  const [previsaoChegada, setPrevisaoChegada] = useState('');
  const [marinheiroPiloto, setMarinheiroPiloto] = useState('');
  const [destino, setDestino] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState('');

  // Fuel preparation
  const [combustivelModo, setCombustivelModo] = useState<'nivel_atual' | 'tanque_cheio' | 'especifico'>('nivel_atual');
  const [litrosAbastecer, setLitrosAbastecer] = useState('');

  // Accessories & Notes
  const [acessorios, setAcessorios] = useState<{
    levarAcessorios?: boolean;
    gelo: boolean;
    churrasqueira: boolean;
    tenda: boolean;
    mesa: boolean;
    bancos: number;
  }>({
    gelo: false,
    churrasqueira: false,
    tenda: false,
    mesa: false,
    bancos: 0
  });
  const [observacoesDescida, setObservacoesDescida] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [boatBlocks, setBoatBlocks] = useState<{ byBoatId: Record<string, any>; byBoatClient: Record<string, any> }>({
    byBoatId: {},
    byBoatClient: {},
  });

  // Load boats and clients from local DB
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);

  useEffect(() => {
    if (isOpen) {
      const allBoats = boatDB.getAll() || [];
      const allClients = clientDB.getAll() || [];
      setBoats(allBoats);
      setClients(allClients);

      const token = localStorage.getItem('admin_token');
      if (token) {
        fetch('/api/marina/bloqueios-financeiros', {
          headers: { Authorization: `Bearer ${token}` }
        })
          .then(r => r.ok ? r.json() : null)
          .then(d => {
            if (d) setBoatBlocks({ byBoatId: d.byBoatId || {}, byBoatClient: d.byBoatClient || {} });
          })
          .catch(() => {});
      }

      if (editingAgendamento) {
        const isAv = editingAgendamento.origem === 'avulso';
        setTipoAgendamento(isAv ? 'avulso' : 'marina');
        setSelectedBoatId(editingAgendamento.embarcacaoId || '');
        setSelectedClientId(editingAgendamento.clienteId || '');
        setNomeAvulso(editingAgendamento.nomeAvulso || '');
        setTelefoneAvulso(editingAgendamento.telefoneAvulso || '');
        setModeloAvulso(editingAgendamento.modeloAvulso || '');
        setTipoAvulso(editingAgendamento.tipoAvulso || 'lancha');
        setData(editingAgendamento.data || new Date().toISOString().split('T')[0]);
        setPrevisaoSaida(editingAgendamento.previsaoSaida || '09:00');
        setPrevisaoChegada(editingAgendamento.previsaoChegada || '');
        setMarinheiroPiloto(editingAgendamento.marinheiroPiloto || '');
        setDestino(editingAgendamento.destino || '');
        setPessoasABordo(editingAgendamento.pessoasABordo?.toString() || '');
        setCombustivelModo(editingAgendamento.combustivelInicial === 'tanque_cheio' ? 'tanque_cheio' : editingAgendamento.litrosAbastecerPrevio ? 'especifico' : 'nivel_atual');
        setLitrosAbastecer(editingAgendamento.litrosAbastecerPrevio || '');
        setObservacoesDescida(editingAgendamento.observacoesDescida || editingAgendamento.observacoes || editingAgendamento.observações || '');
        const parsedAc = parseAcessoriosSolicitados(editingAgendamento.acessoriosSolicitados);
        setAcessorios({
          levarAcessorios: parsedAc?.levarAcessorios,
          gelo: Boolean(parsedAc?.gelo),
          churrasqueira: Boolean(parsedAc?.churrasqueira),
          tenda: Boolean(parsedAc?.tenda),
          mesa: Boolean(parsedAc?.mesa),
          bancos: Number(parsedAc?.bancos) || 0
        });
      } else {
        setTipoAgendamento('marina');
        setSelectedBoatId('');
        setSelectedClientId('');
        setNomeAvulso('');
        setTelefoneAvulso('');
        setModeloAvulso('');
        setTipoAvulso('lancha');
        setData(initialDate || new Date().toISOString().split('T')[0]);
        setPrevisaoSaida('09:00');
        setPrevisaoChegada('');
        setMarinheiroPiloto('');
        setDestino('');
        setPessoasABordo('');
        setCombustivelModo('nivel_atual');
        setLitrosAbastecer('');
        setObservacoesDescida('');
        setAcessorios({ gelo: false, churrasqueira: false, tenda: false, mesa: false, bancos: 0 });
      }
      setErrorMsg('');
    }
  }, [isOpen, editingAgendamento, initialDate]);

  // When boat is picked, auto-populate client if boat has owner
  const handleSelectBoat = (boat: Embarcacao) => {
    setSelectedBoatId(boat.id);
    if (boat.donos && boat.donos.length > 0) {
      const validDono = boat.donos.find(id => !isInternalMexicano(id));
      if (validDono) {
        setSelectedClientId(validDono);
      } else if (boat.clienteId && !isInternalMexicano(boat.clienteId)) {
        setSelectedClientId(boat.clienteId);
      } else {
        setSelectedClientId('');
      }
    } else if (boat.clienteId && !isInternalMexicano(boat.clienteId)) {
      setSelectedClientId(boat.clienteId);
    } else {
      setSelectedClientId('');
    }
  };

  const isBoatMarina = (b: Embarcacao) => {
    const bEmpresas = b.empresas || ['VALE'];
    if (bEmpresas.includes('MARINA')) return true;
    return clients.some(c => 
      !isInternalMexicano(c.id) && !isInternalMexicano(c.nome) &&
      (c.embarcacaoId === b.id || (Array.isArray(c.embarcacoes) && c.embarcacoes.some(eb => eb.embarcacaoId === b.id)) || (Array.isArray(b.donos) && b.donos.includes(c.id))) &&
      (c.empresas || ['VALE']).includes('MARINA')
    );
  };

  // Filter boats: only MARINA boats or boats linked to MARINA clients
  const marinaBoats = useMemo(() => {
    return boats.filter(b => isBoatMarina(b)).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [boats, clients]);

  const boatOptions = useMemo<ComboboxOption[]>(() => {
    return marinaBoats.map((b) => {
      const bBlock = boatBlocks.byBoatId[b.id];
      return {
        value: b.id,
        label: b.nome,
        sublabel: [b.modelo || b.tipo, b.vaga ? `Vaga ${b.vaga}` : null].filter(Boolean).join(' • '),
        keywords: [b.nome, b.modelo, b.tipo, b.vaga].filter(Boolean).join(' '),
        badge: bBlock?.isBoatWideBlock ? (
          <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300 uppercase">
            Bloqueado
          </Badge>
        ) : b.empresas?.includes('MARINA') ? (
          <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300 uppercase">
            Marina
          </Badge>
        ) : undefined,
      };
    });
  }, [marinaBoats, boatBlocks]);

  const clientOptions = useMemo<ComboboxOption[]>(() => {
    return clients.map((c) => ({
      value: c.id,
      label: c.nome,
      sublabel: c.telefone || undefined,
      keywords: [c.nome, c.telefone, c.cpf].filter(Boolean).join(' '),
    }));
  }, [clients]);

  const selectedBoat = boats.find(b => b.id === selectedBoatId);

  const activeBlockInfo = useMemo(() => {
    if (tipoAgendamento !== 'marina' || !selectedBoatId) return null;
    if (selectedClientId && boatBlocks.byBoatClient[`${selectedBoatId}::${selectedClientId}`]?.blocked) {
      return boatBlocks.byBoatClient[`${selectedBoatId}::${selectedClientId}`];
    }
    if (boatBlocks.byBoatId[selectedBoatId]?.isBoatWideBlock) {
      return boatBlocks.byBoatId[selectedBoatId];
    }
    return null;
  }, [tipoAgendamento, selectedBoatId, selectedClientId, boatBlocks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    // Gerente da Marina pode agendar mesmo com alerta financeiro; o aviso permanece visível no formulário.

    if (tipoAgendamento === 'marina' && !selectedBoatId) {
      setErrorMsg('Por favor, selecione uma embarcação da marina.');
      return;
    }

    if (tipoAgendamento === 'avulso') {
      if (!nomeAvulso.trim()) {
        setErrorMsg('Informe o nome do cliente/responsável visitante.');
        return;
      }
      if (!modeloAvulso.trim()) {
        setErrorMsg('Informe o modelo ou nome da embarcação avulsa.');
        return;
      }
    }

    if (!data) {
      setErrorMsg('Informe a data do agendamento.');
      return;
    }

    setLoading(true);

    const payload = {
      embarcacaoId: tipoAgendamento === 'marina' ? selectedBoatId : 'embarcacao_avulsa',
      clienteId: tipoAgendamento === 'marina' ? selectedClientId : 'cliente_avulso',
      origem: tipoAgendamento,
      nomeAvulso: tipoAgendamento === 'avulso' ? nomeAvulso.trim() : null,
      telefoneAvulso: tipoAgendamento === 'avulso' ? telefoneAvulso.trim() : null,
      modeloAvulso: tipoAgendamento === 'avulso' ? modeloAvulso.trim() : null,
      tipoAvulso: tipoAgendamento === 'avulso' ? tipoAvulso : (selectedBoat?.tipo || 'lancha'),
      data,
      previsaoSaida: previsaoSaida || null,
      previsaoChegada: previsaoChegada || null,
      marinheiroPiloto: marinheiroPiloto.trim() || null,
      destino: destino.trim() || null,
      pessoasABordo: pessoasABordo ? parseInt(pessoasABordo, 10) : null,
      combustivelInicial: combustivelModo === 'tanque_cheio' ? 'tanque_cheio' : combustivelModo === 'especifico' ? 'abastecer_previamente' : 'descer_como_esta',
      litrosAbastecerPrevio: combustivelModo === 'especifico' && litrosAbastecer ? litrosAbastecer : null,
      acessoriosSolicitados: (() => {
        const hasAny =
          acessorios.gelo ||
          acessorios.churrasqueira ||
          acessorios.tenda ||
          acessorios.mesa ||
          (acessorios.bancos || 0) > 0;
        if (!hasAny && editingAgendamento && !editingAgendamento.acessoriosSolicitados) {
          return null;
        }
        return {
          ...acessorios,
          levarAcessorios: hasAny || acessorios.levarAcessorios === false ? hasAny : undefined
        };
      })(),
      observacoesDescida: observacoesDescida.trim() || null,
      observacoes: observacoesDescida.trim() || null
    };

    try {
      const token = localStorage.getItem('admin_token');
      const url = editingAgendamento
        ? `/api/marina/agendamentos/${editingAgendamento.id}`
        : `/api/marina/agendamentos`;
      const method = editingAgendamento ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Erro ao salvar agendamento.');
      }

      onSuccess(json.reservation);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao processar agendamento.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="w-[calc(100%-1.5rem)] max-w-2xl max-h-[92dvh] flex flex-col gap-0 p-0 overflow-hidden bg-card border-border text-foreground"
      >
        {/* Modal Header */}
        <DialogHeader className="flex flex-row items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-border bg-muted/40 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm shrink-0">
              <Anchor className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold text-foreground">
                {editingAgendamento ? 'Editar Agendamento de Descida' : 'Novo Agendamento de Descida'}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Programação de descida na rampa e preparação para o píer
              </DialogDescription>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            disabled={loading}
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </Button>
        </DialogHeader>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 subtle-scrollbar">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Type Toggle: Marina vs Avulso */}
          <div>
            <Label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-2">
              Tipo de Embarcação
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-muted rounded-xl border border-border">
              <button
                type="button"
                onClick={() => setTipoAgendamento('marina')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  tipoAgendamento === 'marina'
                    ? 'bg-card text-sky-700 dark:text-sky-300 shadow-sm border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Ship className="w-4 h-4" />
                <span>Embarcação da Marina (Mensalista / Vaga)</span>
              </button>
              <button
                type="button"
                onClick={() => setTipoAgendamento('avulso')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  tipoAgendamento === 'avulso'
                    ? 'bg-card text-amber-700 dark:text-amber-300 shadow-sm border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>Visitante Avulso (Rampa Externa)</span>
              </button>
            </div>
          </div>

          {/* MARINA BOAT SELECTION */}
          {tipoAgendamento === 'marina' ? (
            <div className="space-y-3 p-4 rounded-xl bg-sky-50/50 dark:bg-sky-500/10 border border-sky-200/80 dark:border-sky-500/25">
              <div>
                <Label className="text-xs font-bold text-foreground flex items-center justify-between mb-1.5">
                  <span>Selecionar Embarcação da Marina *</span>
                  {selectedBoat?.vaga && (
                    <Badge variant="outline" className="text-[11px] font-bold border-sky-200 bg-sky-100/80 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300">
                      Vaga: {selectedBoat.vaga}
                    </Badge>
                  )}
                </Label>
                <Combobox
                  options={boatOptions}
                  value={selectedBoatId}
                  onValueChange={(val) => {
                    const found = marinaBoats.find((b) => b.id === val);
                    if (found) handleSelectBoat(found);
                    else {
                      setSelectedBoatId('');
                    }
                  }}
                  placeholder="Clique para buscar barco por nome, vaga ou modelo..."
                  searchPlaceholder="Filtrar por nome, modelo ou vaga..."
                  emptyText="Nenhuma embarcação vinculada à Marina encontrada."
                  clearable
                />
              </div>

              {/* Owner / Client select */}
              <div>
                <Label className="text-xs font-bold text-foreground block mb-1.5">
                  Proprietário / Responsável Vinculado
                </Label>
                <Combobox
                  options={clientOptions}
                  value={selectedClientId}
                  onValueChange={setSelectedClientId}
                  placeholder="Selecione o proprietário..."
                  searchPlaceholder="Buscar cliente por nome ou telefone..."
                  emptyText="Nenhum cliente encontrado."
                  clearable
                />
              </div>
            </div>
          ) : (
            /* AVULSO FIELDS */
            <div className="space-y-3 p-4 rounded-xl bg-amber-50/60 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-bold text-foreground block mb-1.5">
                    Nome do Cliente / Responsável *
                  </Label>
                  <div className="relative">
                    <User className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      type="text"
                      placeholder="Ex: Carlos Mendonça"
                      value={nomeAvulso}
                      onChange={(e) => setNomeAvulso(e.target.value)}
                      className="pl-9 text-xs font-semibold"
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-bold text-foreground block mb-1.5">
                    Telefone / WhatsApp
                  </Label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      type="text"
                      placeholder="(74) 99999-9999"
                      value={telefoneAvulso}
                      onChange={(e) => setTelefoneAvulso(e.target.value)}
                      className="pl-9 text-xs font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-bold text-foreground block mb-1.5">
                    Embarcação (Modelo / Nome) *
                  </Label>
                  <div className="relative">
                    <Ship className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      type="text"
                      placeholder="Ex: Sea-Doo GTI / Fibrafort 240"
                      value={modeloAvulso}
                      onChange={(e) => setModeloAvulso(e.target.value)}
                      className="pl-9 text-xs font-semibold"
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-bold text-foreground block mb-1.5">
                    Tipo de Embarcação
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={tipoAvulso === 'lancha' ? 'default' : 'outline'}
                      onClick={() => setTipoAvulso('lancha')}
                      className={tipoAvulso === 'lancha' ? 'bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-600 dark:hover:bg-amber-500' : ''}
                    >
                      Lancha
                    </Button>
                    <Button
                      type="button"
                      variant={tipoAvulso === 'jet' ? 'default' : 'outline'}
                      onClick={() => setTipoAvulso('jet')}
                      className={tipoAvulso === 'jet' ? 'bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-600 dark:hover:bg-amber-500' : ''}
                    >
                      Jet Ski
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Date and Times */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Data da Descida *
              </Label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className="pl-9 text-xs font-semibold"
                  required
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Previsão de Descida / Saída *
              </Label>
              <div className="relative">
                <Clock className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="time"
                  value={previsaoSaida}
                  onChange={(e) => setPrevisaoSaida(e.target.value)}
                  className="pl-9 text-xs font-semibold"
                  required
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Previsão de Retorno
              </Label>
              <div className="relative">
                <Clock className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="time"
                  value={previsaoChegada}
                  onChange={(e) => setPrevisaoChegada(e.target.value)}
                  className="pl-9 text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          {selectedClosedDateInfo && (
            <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
              <CalendarOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold uppercase tracking-wider text-[10px] text-rose-800 dark:text-rose-300 block">
                  Aviso: Marina Fechada em {formatClosedDateBR(selectedClosedDateInfo.data)}
                </span>
                <span className="text-rose-700 dark:text-rose-300/90">
                  {selectedClosedDateInfo.motivo || 'Fechamento programado pelo administrador.'}
                </span>
              </div>
            </div>
          )}

          {/* Navigation & Pilot info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Marinheiro / Condutor
              </Label>
              <Input
                type="text"
                placeholder="Ex: Próprio dono / Marinheiro João"
                value={marinheiroPiloto}
                onChange={(e) => setMarinheiroPiloto(e.target.value)}
                className="text-xs font-semibold"
              />
            </div>

            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Destino Estimado
              </Label>
              <div className="relative">
                <Compass className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Ex: Ilha do Rodeadouro"
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                  className="pl-9 text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-bold text-foreground block mb-1.5">
                Pessoas a Bordo (NORMAM)
              </Label>
              <div className="relative">
                <Users className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="number"
                  placeholder="Ex: 6"
                  min="1"
                  max="30"
                  value={pessoasABordo}
                  onChange={(e) => setPessoasABordo(e.target.value)}
                  className="pl-9 text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          {/* Fuel Preparation Settings */}
          <div className="p-4 rounded-xl bg-muted/50 border border-border space-y-3">
            <div className="flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                Preparação de Combustível Antes da Descida
              </Label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setCombustivelModo('nivel_atual')}
                className={`p-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                  combustivelModo === 'nivel_atual'
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : 'bg-card border-border text-foreground hover:bg-muted'
                }`}
              >
                <span className="block font-bold">Descer no Nível Atual</span>
                <span className="text-[10px] opacity-80 block">Não abastecer previamente</span>
              </button>

              <button
                type="button"
                onClick={() => setCombustivelModo('tanque_cheio')}
                className={`p-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                  combustivelModo === 'tanque_cheio'
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : 'bg-card border-border text-foreground hover:bg-muted'
                }`}
              >
                <span className="block font-bold">Completar Tanque</span>
                <span className="text-[10px] opacity-80 block">Encher antes de descer na água</span>
              </button>

              <button
                type="button"
                onClick={() => setCombustivelModo('especifico')}
                className={`p-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                  combustivelModo === 'especifico'
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : 'bg-card border-border text-foreground hover:bg-muted'
                }`}
              >
                <span className="block font-bold">Litros Específicos</span>
                <span className="text-[10px] opacity-80 block">Informar quantidade exata</span>
              </button>
            </div>

            {combustivelModo === 'especifico' && (
              <div className="pt-2 animate-in fade-in duration-150">
                <Label className="text-xs font-bold text-foreground block mb-1.5">
                  Quantidade de Litros a Abastecer:
                </Label>
                <Input
                  type="number"
                  placeholder="Ex: 50"
                  value={litrosAbastecer}
                  onChange={(e) => setLitrosAbastecer(e.target.value)}
                  className="w-full sm:w-48 text-xs font-semibold"
                />
              </div>
            )}
          </div>

          {/* Accessories Checkbox list */}
          <div>
            <Label className="text-xs font-bold text-foreground block mb-2">
              Acessórios e Equipamentos Solicitados
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'gelo', label: 'Gelo' },
                { id: 'churrasqueira', label: 'Churrasqueira' },
                { id: 'tenda', label: 'Tenda' },
                { id: 'mesa', label: 'Mesa / Cadeiras' }
              ].map(item => {
                const checked = Boolean((acessorios as any)[item.id]);
                return (
                  <label
                    key={item.id}
                    className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                      checked
                        ? 'bg-sky-50 border-sky-300 text-sky-900 font-bold dark:bg-sky-500/15 dark:border-sky-500/40 dark:text-sky-200'
                        : 'bg-muted/40 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(val) =>
                        setAcessorios(prev => ({ ...prev, [item.id]: Boolean(val) }))
                      }
                    />
                    <span className="text-xs">{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Operational Notes */}
          <div>
            <Label className="text-xs font-bold text-foreground block mb-1.5">
              Observações para o Tratorista / Rampa / Píer
            </Label>
            <Textarea
              rows={2}
              placeholder="Ex: Barco precisa de auxílio para manobrar na vaga, levar boia circular extra, conferir cabo de âncora..."
              value={observacoesDescida}
              onChange={(e) => setObservacoesDescida(e.target.value)}
              className="text-xs font-medium min-h-[72px]"
            />
          </div>

          {activeBlockInfo?.blocked && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-900 dark:text-rose-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                    Aviso — Cliente bloqueado
                  </div>
                  <p className="text-xs font-medium text-rose-800 dark:text-rose-200/90 mt-0.5">
                    Este cliente está com bloqueio financeiro. Apenas informativo — o agendamento e a movimentação da embarcação continuam liberados.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Modal Footer */}
          <div className="pt-3 border-t border-border flex flex-wrap items-center justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={activeBlockInfo?.blocked ? 'destructive' : 'default'}
              isLoading={loading}
            >
              {!loading && <Save className="w-4 h-4" />}
              <span>
                {editingAgendamento
                  ? activeBlockInfo?.blocked
                    ? 'Salvar Alterações (c/ Alerta)'
                    : 'Salvar Alterações'
                  : activeBlockInfo?.blocked
                  ? 'Confirmar Agendamento (c/ Alerta)'
                  : 'Confirmar Agendamento'}
              </span>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
