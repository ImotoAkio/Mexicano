import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  AlertTriangle,
  Ship,
  Clock,
  Users,
  MapPin,
  Anchor,
  Compass,
  Wallet,
  Loader2,
  Check,
} from 'lucide-react';
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from '../../types';
import { getAdminToken } from '../../db';
import { getTodayBrasilia } from './passeiosValeUtils';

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
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const TURNO_PRESETS = [
  { id: 'manha', label: 'Manhã', inicio: '09:00', fim: '13:00' },
  { id: 'tarde', label: 'Tarde', inicio: '13:30', fim: '17:30' },
  { id: 'por_do_sol', label: 'Pôr do Sol', inicio: '16:30', fim: '19:00' },
  { id: 'dia_inteiro', label: 'Dia Inteiro', inicio: '09:00', fim: '17:00' },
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
    () => embarcacoes.filter((b) => b.ativo || b.id === editingItem?.embarcacaoId),
    [embarcacoes, editingItem]
  );
  const activeMarinheiros = useMemo(
    () => marinheiros.filter((m) => m.ativo || m.id === editingItem?.marinheiroId),
    [marinheiros, editingItem]
  );
  const activeRotas = useMemo(
    () => rotas.filter((r) => r.ativo || r.id === editingItem?.rotaId),
    [rotas, editingItem]
  );

  const [embarcacaoId, setEmbarcacaoId] = useState('');
  const [data, setData] = useState(getTodayBrasilia());
  const [periodo, setPeriodo] = useState('manha');
  const [horaInicio, setHoraInicio] = useState('09:00');
  const [horaFim, setHoraFim] = useState('13:00');
  const [tipoPasseio, setTipoPasseio] = useState('privativo');
  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [clienteDocumento, setClienteDocumento] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState('4');
  const [marinheiroId, setMarinheiroId] = useState('');
  const [marinheiroNome, setMarinheiroNome] = useState('');
  const [marinheiroTelefone, setMarinheiroTelefone] = useState('');
  const [rotaId, setRotaId] = useState('');
  const [rotaNome, setRotaNome] = useState('');
  const [pontoEmbarque, setPontoEmbarque] = useState('Marina Club Velho Chico');
  const [pontosParada, setPontosParada] = useState('');
  const [observacoesNavegacao, setObservacoesNavegacao] = useState('');
  const [status, setStatus] = useState<PasseiosValeAgendamento['status']>('confirmado');
  const [sincronizarMarina, setSincronizarMarina] = useState(true);
  const [valorTotal, setValorTotal] = useState('');
  const [valorSinal, setValorSinal] = useState('');
  const [statusPagamento, setStatusPagamento] = useState<'pendente' | 'sinal_pago' | 'pago' | 'cortesia'>('pendente');
  const [observacoesInternas, setObservacoesInternas] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editingItem) {
      setEmbarcacaoId(editingItem.embarcacaoId);
      setData(editingItem.data);
      setPeriodo(editingItem.periodo || 'personalizado');
      setHoraInicio(editingItem.horaInicio);
      setHoraFim(editingItem.horaFim);
      setTipoPasseio(editingItem.tipoPasseio || 'privativo');
      setClienteNome(editingItem.clienteNome || '');
      setClienteTelefone(editingItem.clienteTelefone || '');
      setClienteDocumento(editingItem.clienteDocumento || '');
      setPessoasABordo(String(editingItem.pessoasABordo || 2));
      setMarinheiroId(editingItem.marinheiroId || '');
      setMarinheiroNome(editingItem.marinheiroNome || '');
      setMarinheiroTelefone(editingItem.marinheiroTelefone || '');
      setRotaId(editingItem.rotaId || '');
      setRotaNome(editingItem.rotaNome || '');
      setPontoEmbarque(editingItem.pontoEmbarque || 'Marina Club Velho Chico');
      setPontosParada(editingItem.pontosParada || '');
      setObservacoesNavegacao(editingItem.observacoesNavegacao || '');
      setStatus(editingItem.status || 'confirmado');
      setSincronizarMarina(editingItem.sincronizarMarina !== false);
      setValorTotal(editingItem.valorTotal !== undefined && editingItem.valorTotal !== null ? String(editingItem.valorTotal) : '');
      setValorSinal(editingItem.valorSinal !== undefined && editingItem.valorSinal !== null ? String(editingItem.valorSinal) : '');
      setStatusPagamento(editingItem.statusPagamento || 'pendente');
      setObservacoesInternas(editingItem.observacoesInternas || '');
    } else {
      const defaultBoat =
        activeBoats.find((b) => b.id === initialEmbarcacaoId) ||
        activeBoats[0] ||
        null;
      setEmbarcacaoId(defaultBoat?.id || '');
      setData(initialDate || getTodayBrasilia());
      setPeriodo('manha');
      setHoraInicio('09:00');
      setHoraFim('13:00');
      setTipoPasseio('privativo');
      setClienteNome('');
      setClienteTelefone('');
      setClienteDocumento('');
      setPessoasABordo('4');
      setMarinheiroId('');
      setMarinheiroNome('');
      setMarinheiroTelefone('');
      const defaultRota = activeRotas[0];
      setRotaId(defaultRota?.id || '');
      setRotaNome(defaultRota?.nome || '');
      setPontoEmbarque(defaultRota?.pontoEmbarque || 'Marina Club Velho Chico');
      setPontosParada(defaultRota?.descricao || '');
      setObservacoesNavegacao('');
      setStatus('confirmado');
      setSincronizarMarina(true);
      setValorTotal(defaultBoat?.valorPadrao ? String(defaultBoat.valorPadrao) : '');
      setValorSinal('');
      setStatusPagamento('pendente');
      setObservacoesInternas('');
    }
  }, [isOpen, editingItem, initialDate, initialEmbarcacaoId, activeBoats, activeRotas]);

  const selectedBoat = useMemo(
    () => activeBoats.find((b) => b.id === embarcacaoId) || null,
    [activeBoats, embarcacaoId]
  );

  const localConflict = useMemo(() => {
    if (!embarcacaoId || !data || !horaInicio || !horaFim || status === 'cancelado') return null;
    if (horaFim <= horaInicio) return null;
    return agendamentosExistentes.find(
      (ag) =>
        ag.id !== editingItem?.id &&
        ag.embarcacaoId === embarcacaoId &&
        ag.data === data &&
        ag.status !== 'cancelado' &&
        ag.horaInicio < horaFim &&
        ag.horaFim > horaInicio
    ) || null;
  }, [agendamentosExistentes, editingItem?.id, embarcacaoId, data, horaInicio, horaFim, status]);

  const capacityExceeded =
    selectedBoat && Number(pessoasABordo) > selectedBoat.capacidadePassageiros;

  if (!isOpen) return null;

  const handleSelectTurno = (preset: typeof TURNO_PRESETS[number]) => {
    setPeriodo(preset.id);
    setHoraInicio(preset.inicio);
    setHoraFim(preset.fim);
  };

  const handleSelectMarinheiro = (id: string) => {
    setMarinheiroId(id);
    if (!id) {
      setMarinheiroTelefone('');
      return;
    }
    const found = activeMarinheiros.find((m) => m.id === id);
    if (found) {
      setMarinheiroNome(found.nome);
      setMarinheiroTelefone(found.telefone || '');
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
      setErrorMsg('Selecione uma embarcação.');
      return;
    }
    if (!clienteNome.trim()) {
      setErrorMsg('Informe o nome do cliente / contratante.');
      return;
    }
    if (!data || !horaInicio || !horaFim) {
      setErrorMsg('Informe data e horários do passeio.');
      return;
    }
    if (horaFim <= horaInicio) {
      setErrorMsg('O horário de retorno deve ser maior que o horário de saída.');
      return;
    }

    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingItem
        ? `/api/passeios-vale/agendamentos/${editingItem.id}`
        : '/api/passeios-vale/agendamentos';
      const method = editingItem ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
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
          pontoEmbarque: pontoEmbarque.trim() || 'Marina Club Velho Chico',
          pontosParada: pontosParada.trim() || null,
          observacoesNavegacao: observacoesNavegacao.trim() || null,
          status,
          sincronizarMarina,
          valorTotal: valorTotal !== '' ? Number(valorTotal) : null,
          valorSinal: valorSinal !== '' ? Number(valorSinal) : null,
          statusPagamento,
          observacoesInternas: observacoesInternas.trim() || null,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.message || 'Não foi possível salvar o agendamento.');
        return;
      }

      showToast(editingItem ? 'Passeio atualizado com sucesso.' : 'Passeio agendado com sucesso.', 'success');
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro de conexão ao salvar passeio.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col max-h-[92dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingItem ? 'Editar Passeio' : 'Novo Agendamento de Passeio'}
              </h2>
              <p className="text-xs text-slate-500">
                Programação completa para navegação e controle da Marina
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Embarcação */}
          <div className="space-y-2">
            <label className="block font-bold text-slate-700">Embarcação *</label>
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
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      selected
                        ? 'bg-teal-50/70 border-teal-600 ring-1 ring-teal-600'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: boat.corCalendario || '#0f766e' }}
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{boat.nome}</p>
                        <p className="text-[11px] text-slate-500">
                          {boat.tipo === 'catamara' ? 'Catamarã' : boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'} · até {boat.capacidadePassageiros} pess.
                        </p>
                      </div>
                    </div>
                    {boat.sempreNaAgua && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 shrink-0">
                        Na água
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Data & Horários */}
          <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Data *</label>
                <input
                  type="date"
                  required
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Saída *</label>
                <input
                  type="time"
                  required
                  value={horaInicio}
                  onChange={(e) => {
                    setHoraInicio(e.target.value);
                    setPeriodo('personalizado');
                  }}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Retorno *</label>
                <input
                  type="time"
                  required
                  value={horaFim}
                  onChange={(e) => {
                    setHoraFim(e.target.value);
                    setPeriodo('personalizado');
                  }}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 mr-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Turno rápido:
              </span>
              {TURNO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTurno(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    periodo === preset.id && horaInicio === preset.inicio && horaFim === preset.fim
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset.label} ({preset.inicio}–{preset.fim})
                </button>
              ))}
            </div>

            {localConflict && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Conflito detectado: <b>{selectedBoat?.nome}</b> já tem passeio de{' '}
                  <b>{localConflict.horaInicio}</b> às <b>{localConflict.horaFim}</b> ({localConflict.clienteNome}).
                </span>
              </div>
            )}
          </div>

          {/* Cliente & Passageiros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Cliente / Contratante *</label>
              <input
                type="text"
                required
                placeholder="Nome completo ou grupo"
                value={clienteNome}
                onChange={(e) => setClienteNome(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:bg-white focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">WhatsApp / Telefone</label>
              <input
                type="tel"
                placeholder="(87) 99999-9999"
                value={clienteTelefone}
                onChange={(e) => setClienteTelefone(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:bg-white focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pessoas a Bordo *</label>
                <div className="relative">
                  <Users className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={pessoasABordo}
                    onChange={(e) => setPessoasABordo(e.target.value)}
                    className="w-full pl-8 pr-2 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Modalidade</label>
                <select
                  value={tipoPasseio}
                  onChange={(e) => setTipoPasseio(e.target.value)}
                  className="w-full px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800 outline-none focus:bg-white focus:border-teal-600"
                >
                  <option value="privativo">Privativo</option>
                  <option value="compartilhado">Compartilhado</option>
                  <option value="evento">Evento</option>
                  <option value="translado">Translado</option>
                </select>
              </div>
            </div>

            {capacityExceeded && (
              <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Atenção: {pessoasABordo} passageiros excede a capacidade configurada de {selectedBoat?.capacidadePassageiros} pessoas para {selectedBoat?.nome}.
                </span>
              </div>
            )}
          </div>

          {/* Marinheiro & Rota / Navegação */}
          <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="flex items-center gap-1.5 font-bold text-slate-800">
              <MapPin className="w-4 h-4 text-teal-700" />
              <span>Marinheiro & Informações para Navegação</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Marinheiro Responsável</label>
                <select
                  value={marinheiroId}
                  onChange={(e) => handleSelectMarinheiro(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-semibold text-slate-800 outline-none focus:border-teal-600"
                >
                  <option value="">Selecionar ou digitar abaixo...</option>
                  {activeMarinheiros.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome} {m.telefone ? `(${m.telefone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome do Marinheiro (Livre)</label>
                <input
                  type="text"
                  placeholder="Nome do marinheiro piloto"
                  value={marinheiroNome}
                  onChange={(e) => {
                    setMarinheiroNome(e.target.value);
                    if (marinheiroId) setMarinheiroId('');
                  }}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Rota Pré-cadastrada</label>
                <select
                  value={rotaId}
                  onChange={(e) => handleSelectRota(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-semibold text-slate-800 outline-none focus:border-teal-600"
                >
                  <option value="">Rota personalizada...</option>
                  {activeRotas.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nome} {r.duracaoPadraoHoras ? `(${r.duracaoPadraoHoras}h)` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Rota / Destino Principal</label>
                <input
                  type="text"
                  placeholder="Ex: Ilha do Rodeadouro"
                  value={rotaNome}
                  onChange={(e) => setRotaNome(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Ponto de Embarque</label>
                <input
                  type="text"
                  placeholder="Marina Club Velho Chico"
                  value={pontoEmbarque}
                  onChange={(e) => setPontoEmbarque(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pontos de Parada</label>
                <input
                  type="text"
                  placeholder="Ex: Banco de areia, Orla, Ilha..."
                  value={pontosParada}
                  onChange={(e) => setPontosParada(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Orientações de Navegação (Visível para Marinheiro e Marina)
              </label>
              <textarea
                rows={2}
                placeholder="Ex: Levar cooler com gelo, parada para almoço às 13h, embarque prioritário no píer..."
                value={observacoesNavegacao}
                onChange={(e) => setObservacoesNavegacao(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-teal-600 resize-none"
              />
            </div>
          </div>

          {/* Financeiro & Status */}
          <div className="space-y-3 p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="flex items-center gap-1.5 font-bold text-slate-800">
              <Wallet className="w-4 h-4 text-slate-600" />
              <span>Gestão Comercial & Status</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as any)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800 outline-none focus:border-teal-600"
                >
                  <option value="agendado">Agendado</option>
                  <option value="confirmado">Confirmado</option>
                  <option value="em_navegacao">Em Navegação</option>
                  <option value="concluido">Concluído</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pagamento</label>
                <select
                  value={statusPagamento}
                  onChange={(e) => setStatusPagamento(e.target.value as any)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800 outline-none focus:border-teal-600"
                >
                  <option value="pendente">Pendente</option>
                  <option value="sinal_pago">Sinal Pago</option>
                  <option value="pago">Pago</option>
                  <option value="cortesia">Cortesia</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Valor Total (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={valorTotal}
                  onChange={(e) => setValorTotal(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Sinal (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={valorSinal}
                  onChange={(e) => setValorSinal(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Observações Internas (Restrito Passeios do Vale)
              </label>
              <input
                type="text"
                placeholder="Notas internas de pagamento, comissão ou contato (não aparece para a Marina)"
                value={observacoesInternas}
                onChange={(e) => setObservacoesInternas(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:bg-white focus:border-teal-600"
              />
            </div>
          </div>

          {/* Integração Marina */}
          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 cursor-pointer">
            <input
              type="checkbox"
              checked={sincronizarMarina}
              onChange={(e) => setSincronizarMarina(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-teal-300 text-teal-700 focus:ring-teal-600"
            />
            <div className="space-y-0.5">
              <span className="font-bold text-teal-950 flex items-center gap-1.5">
                <Anchor className="w-3.5 h-3.5 text-teal-700" />
                <span>Acompanhamento na Fila da Marina</span>
              </span>
              <p className="text-[11px] text-teal-800 leading-relaxed">
                Envia automaticamente este passeio para a fila diária da Marina. Como a embarcação permanece sempre na água, a equipe acompanha saída, retorno e abastecimento sem exigir descida de rampa.
              </p>
            </div>
          </label>
        </form>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{editingItem ? 'Salvar Alterações' : 'Agendar Passeio'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
