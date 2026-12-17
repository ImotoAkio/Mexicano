import React, { useState, useEffect, useMemo } from 'react';
import {
  X, Calendar, Clock, Anchor, Ship, User, Phone,
  Droplets, Users, MapPin, Compass, AlertCircle,
  CheckCircle2, Search, Sparkles, Plus, Save, CalendarOff
} from 'lucide-react';
import { boatDB, clientDB } from '../db';
import { isInternalMexicano } from '../utils/constants';
import { Embarcacao, Cliente } from '../types';
import { getBoatCode } from '../utils/boatUtils';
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
  const [boatSearch, setBoatSearch] = useState('');
  const [isBoatSelectOpen, setIsBoatSelectOpen] = useState(false);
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
    setIsBoatSelectOpen(false);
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
  const filteredBoats = useMemo(() => {
    const term = boatSearch.toLowerCase().trim();
    return boats.filter(b => {
      // Exibir apenas embarcações vinculadas à Marina (diretamente ou via cliente)
      if (!isBoatMarina(b)) return false;

      const matchTerm = !term || b.nome.toLowerCase().includes(term) || (b.vaga && b.vaga.toLowerCase().includes(term)) || (b.modelo && b.modelo.toLowerCase().includes(term));
      return matchTerm;
    }).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [boats, clients, boatSearch]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
              <Anchor className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingAgendamento ? 'Editar Agendamento de Descida' : 'Novo Agendamento de Descida'}
              </h2>
              <p className="text-xs text-slate-500">
                Programação de descida na rampa e preparação para o píer
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 subtle-scrollbar">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Type Toggle: Marina vs Avulso */}
          <div>
            <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-2">
              Tipo de Embarcação
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setTipoAgendamento('marina')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  tipoAgendamento === 'marina'
                    ? 'bg-white text-blue-700 shadow-sm border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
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
                    ? 'bg-white text-amber-700 shadow-sm border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>Visitante Avulso (Rampa Externa)</span>
              </button>
            </div>
          </div>

          {/* MARINA BOAT SELECTION */}
          {tipoAgendamento === 'marina' ? (
            <div className="space-y-3 p-4 rounded-xl bg-blue-50/40 border border-blue-100">
              <div className="relative">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between mb-1.5">
                  <span>Selecionar Embarcação da Marina *</span>
                  {selectedBoat?.vaga && (
                    <span className="text-[11px] font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md">
                      Vaga: {selectedBoat.vaga}
                    </span>
                  )}
                </label>

                {/* Dropdown trigger button */}
                <button
                  type="button"
                  onClick={() => setIsBoatSelectOpen(!isBoatSelectOpen)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-xs cursor-pointer"
                >
                  {selectedBoat ? (
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-extrabold text-slate-900">{selectedBoat.nome}</span>
                      <span className="text-slate-500 font-normal">({selectedBoat.modelo || selectedBoat.tipo})</span>
                      {selectedBoat.vaga && <span className="text-blue-600 font-bold">• Vaga {selectedBoat.vaga}</span>}
                    </div>
                  ) : (
                    <span className="text-slate-400">Clique para buscar barco por nome, vaga ou modelo...</span>
                  )}
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                {/* Dropdown search container */}
                {isBoatSelectOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
                    <div className="p-2 border-b border-slate-100 bg-slate-50">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Filtrar por nome, modelo ou vaga..."
                        value={boatSearch}
                        onChange={(e) => setBoatSearch(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto p-1 space-y-0.5 subtle-scrollbar">
                      {filteredBoats.length > 0 ? (
                        filteredBoats.map((b) => {
                          const bBlock = boatBlocks.byBoatId[b.id];
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => handleSelectBoat(b)}
                              className={`w-full flex items-center justify-between p-2 rounded-lg text-xs text-left cursor-pointer transition-colors ${
                                bBlock?.isBoatWideBlock
                                  ? 'bg-rose-50/70 text-rose-900 hover:bg-rose-50'
                                  : b.id === selectedBoatId
                                  ? 'bg-blue-50 text-blue-900 font-bold'
                                  : 'hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className="font-bold">{b.nome}</span>
                                <span className="text-[11px] text-slate-400">({b.modelo || b.tipo})</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {bBlock?.isBoatWideBlock && (
                                  <span className="text-[9px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded uppercase">
                                    Bloqueada
                                  </span>
                                )}
                                {b.vaga && (
                                  <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                    Vaga {b.vaga}
                                  </span>
                                )}
                                {b.empresas?.includes('MARINA') && (
                                  <span className="text-[9px] font-extrabold bg-blue-100 text-blue-700 px-1 py-0.2 rounded uppercase">
                                    Marina
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      ) : (
                        <p className="p-3 text-center text-xs text-slate-400">Nenhuma embarcação vinculada à Marina encontrada.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Owner / Client select */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Proprietário / Responsável Vinculado
                </label>
                <select
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                >
                  <option value="">Selecione o proprietário...</option>
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.nome} {c.telefone ? `(${c.telefone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            /* AVULSO FIELDS */
            <div className="space-y-3 p-4 rounded-xl bg-amber-50/50 border border-amber-200/80">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Nome do Cliente / Responsável *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Ex: Carlos Mendonça"
                      value={nomeAvulso}
                      onChange={(e) => setNomeAvulso(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Telefone / WhatsApp
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="(74) 99999-9999"
                      value={telefoneAvulso}
                      onChange={(e) => setTelefoneAvulso(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Embarcação (Modelo / Nome) *
                  </label>
                  <div className="relative">
                    <Ship className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Ex: Sea-Doo GTI / Fibrafort 240"
                      value={modeloAvulso}
                      onChange={(e) => setModeloAvulso(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Tipo de Embarcação
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTipoAvulso('lancha')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                        tipoAvulso === 'lancha'
                          ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Lancha
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipoAvulso('jet')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                        tipoAvulso === 'jet'
                          ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Jet Ski
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Date and Times */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Data da Descida *
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Previsão de Descida / Saída *
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="time"
                  value={previsaoSaida}
                  onChange={(e) => setPrevisaoSaida(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Previsão de Retorno
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="time"
                  value={previsaoChegada}
                  onChange={(e) => setPrevisaoChegada(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {selectedClosedDateInfo && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-900">
              <CalendarOff className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold uppercase tracking-wider text-[10px] text-rose-800 block">
                  Aviso: Marina Fechada em {formatClosedDateBR(selectedClosedDateInfo.data)}
                </span>
                <span className="text-rose-700">
                  {selectedClosedDateInfo.motivo || 'Fechamento programado pelo administrador.'}
                </span>
              </div>
            </div>
          )}

          {/* Navigation & Pilot info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Marinheiro / Condutor
              </label>
              <input
                type="text"
                placeholder="Ex: Próprio dono / Marinheiro João"
                value={marinheiroPiloto}
                onChange={(e) => setMarinheiroPiloto(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Destino Estimado
              </label>
              <div className="relative">
                <Compass className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Ex: Ilha do Rodeadouro"
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Pessoas a Bordo (NORMAM)
              </label>
              <div className="relative">
                <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  placeholder="Ex: 6"
                  min="1"
                  max="30"
                  value={pessoasABordo}
                  onChange={(e) => setPessoasABordo(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Fuel Preparation Settings */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center gap-2">
              <Droplets className="w-4 h-4 text-blue-600" />
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Preparação de Combustível Antes da Descida
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setCombustivelModo('nivel_atual')}
                className={`p-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                  combustivelModo === 'nivel_atual'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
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
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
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
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="block font-bold">Litros Específicos</span>
                <span className="text-[10px] opacity-80 block">Informar quantidade exata</span>
              </button>
            </div>

            {combustivelModo === 'especifico' && (
              <div className="pt-2 animate-in fade-in duration-150">
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Quantidade de Litros a Abastecer:
                </label>
                <input
                  type="number"
                  placeholder="Ex: 50"
                  value={litrosAbastecer}
                  onChange={(e) => setLitrosAbastecer(e.target.value)}
                  className="w-full sm:w-48 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>

          {/* Accessories Checkbox list */}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-2">
              Acessórios e Equipamentos Solicitados
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'gelo', label: 'Gelo' },
                { id: 'churrasqueira', label: 'Churrasqueira' },
                { id: 'tenda', label: 'Tenda' },
                { id: 'mesa', label: 'Mesa / Cadeiras' }
              ].map(item => (
                <label
                  key={item.id}
                  className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                    (acessorios as any)[item.id] ? 'bg-blue-50 border-blue-300 text-blue-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={(acessorios as any)[item.id]}
                    onChange={(e) => setAcessorios(prev => ({ ...prev, [item.id]: e.target.checked }))}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-xs">{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Operational Notes */}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">
              Observações para o Tratorista / Rampa / Píer
            </label>
            <textarea
              rows={2}
              placeholder="Ex: Barco precisa de auxílio para manobrar na vaga, levar boia circular extra, conferir cabo de âncora..."
              value={observacoesDescida}
              onChange={(e) => setObservacoesDescida(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-xl p-3 text-xs font-medium text-slate-800 outline-none focus:border-blue-500"
            />
          </div>

          {activeBlockInfo?.blocked && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-rose-800">
                    Alerta Financeiro — Embarcação/Cliente Inadimplente
                  </div>
                  <p className="text-xs font-medium text-rose-800 mt-0.5">{activeBlockInfo.motivo}</p>
                  <p className="text-[11px] font-semibold text-rose-700 mt-1">
                    Registro liberado para a gerência da marina. Confira com o financeiro antes de autorizar a descida.
                  </p>
                </div>
              </div>
              {Array.isArray(activeBlockInfo.titulos) && activeBlockInfo.titulos.length > 0 && (
                <div className="pl-6 space-y-1">
                  {activeBlockInfo.titulos.slice(0, 4).map((t: any) => (
                    <div key={t.id} className="text-[11px] bg-white/80 border border-rose-200/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-rose-950">
                        {t.descricao} <span className="text-rose-600 font-normal">({t.empresa || 'Financeiro'})</span>
                      </span>
                      <span className="shrink-0 font-mono font-bold text-rose-700">
                        Venc. {t.dataVencimento ? t.dataVencimento.split('-').reverse().join('/') : '—'} • R$ {Number(t.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Modal Footer */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold flex items-center gap-2 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                activeBlockInfo?.blocked
                  ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
                  : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'
              }`}
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {editingAgendamento
                  ? activeBlockInfo?.blocked
                    ? 'Salvar Alterações (c/ Alerta)'
                    : 'Salvar Alterações'
                  : activeBlockInfo?.blocked
                  ? 'Confirmar Agendamento (c/ Alerta)'
                  : 'Confirmar Agendamento'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
