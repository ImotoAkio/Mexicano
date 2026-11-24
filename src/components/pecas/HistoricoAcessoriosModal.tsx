import React, { useState } from 'react';
import { X, Package, Calendar, Clock, Plus, Trash2, History, CheckCircle, AlertTriangle, CheckSquare, Square } from 'lucide-react';
import { Embarcacao, RegistroAcessorios } from '../../types';
import { boatDB } from '../../db';
import { getBoatCode } from '../../utils/boatUtils';

interface HistoricoAcessoriosModalProps {
  boat: Embarcacao;
  isOpen: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

export default function HistoricoAcessoriosModal({ boat, isOpen, onClose, onRefresh }: HistoricoAcessoriosModalProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [novasHoras, setNovasHoras] = useState<number | ''>(boat.horasMotor || 0);
  const [dataRegistro, setDataRegistro] = useState<string>(() => {
    const now = new Date();
    return now.toISOString().slice(0, 16);
  });
  
  const [acessoriosState, setAcessoriosState] = useState({
    tenda: boat.acessorios?.tenda ?? true,
    mesa: boat.acessorios?.mesa ?? true,
    bancosCadeiras: boat.acessorios?.bancosCadeiras ?? true,
    churrasqueira: boat.acessorios?.churrasqueira ?? true,
    extintores: boat.acessorios?.extintores ?? true,
    observacoes: ''
  });
  const [isSaving, setIsSaving] = useState(false);

  if (!isOpen) return null;

  const historico: RegistroAcessorios[] = [...(boat.acessorios?.historico || [])].sort(
    (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()
  );

  const handleAddRegistro = async (e: React.FormEvent) => {
    e.preventDefault();

    setIsSaving(true);
    try {
      const timestamp = new Date(dataRegistro).toISOString();
      boatDB.registrarConferenciaAcessorios(
        boat.id,
        {
          tenda: acessoriosState.tenda,
          mesa: acessoriosState.mesa,
          bancosCadeiras: acessoriosState.bancosCadeiras,
          churrasqueira: acessoriosState.churrasqueira,
          extintores: acessoriosState.extintores,
          observacoes: acessoriosState.observacoes || 'Conferência manual registrada'
        },
        novasHoras !== '' ? Number(novasHoras) : undefined,
        timestamp
      );
      setIsAdding(false);
      setAcessoriosState(prev => ({ ...prev, observacoes: '' }));
      onRefresh();
    } catch (err) {
      console.error('Erro ao registrar conferência de acessórios:', err);
      alert('Erro ao salvar registro de conferência.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRegistro = async (registroId: string) => {
    if (!confirm('Deseja realmente excluir este registro do histórico de acessórios?')) return;

    try {
      const novoHistorico = (boat.acessorios?.historico || []).filter(r => r.id !== registroId);
      const sorted = [...novoHistorico].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
      const ultimaConf = sorted.length > 0 ? sorted[0].data : undefined;
      const ultimoReg = sorted.length > 0 ? sorted[0] : undefined;

      const updatedAcessorios = {
        ...boat.acessorios,
        tenda: ultimoReg ? ultimoReg.tenda : boat.acessorios?.tenda,
        mesa: ultimoReg ? ultimoReg.mesa : boat.acessorios?.mesa,
        bancosCadeiras: ultimoReg ? ultimoReg.bancosCadeiras : boat.acessorios?.bancosCadeiras,
        churrasqueira: ultimoReg ? ultimoReg.churrasqueira : boat.acessorios?.churrasqueira,
        extintores: ultimoReg ? ultimoReg.extintores : boat.acessorios?.extintores,
        observacoes: ultimoReg ? ultimoReg.observacoes : boat.acessorios?.observacoes,
        ultimaConferencia: ultimaConf,
        historico: novoHistorico
      };

      boatDB.update(boat.id, { acessorios: updatedAcessorios });
      onRefresh();
    } catch (err) {
      console.error('Erro ao excluir registro:', err);
      alert('Erro ao excluir registro do histórico.');
    }
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return 'N/A';
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return isoString;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh] font-sans">
        
        {/* Header Modal */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">{getBoatCode(boat)}</h3>
                <span className="px-1.5 py-0.2 bg-slate-100 text-slate-700 text-[10px] font-mono font-medium rounded border border-slate-200">
                  Lancha
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {boat.modelo || 'Sem Modelo'} {boat.fabricante ? `(${boat.fabricante})` : ''}
              </p>
            </div>
          </div>

          <button 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Info & Action Bar */}
        <div className="p-5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-medium text-slate-500 block mb-0.5">
              Última conferência semanal
            </span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">
                {formatDate(boat.acessorios?.ultimaConferencia)}
              </span>
              <span className="text-xs text-slate-400">
                • Horímetro: <span className="text-slate-900 font-mono font-semibold">{boat.horasMotor || 0} h</span>
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              setIsAdding(!isAdding);
              setNovasHoras(boat.horasMotor || 0);
            }}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {isAdding ? 'Cancelar lançamento' : 'Nova conferência'}
          </button>
        </div>

        {/* Form para Nova Conferência */}
        {isAdding && (
          <form onSubmit={handleAddRegistro} className="p-5 bg-slate-50 border-b border-slate-200 space-y-3.5">
            <h4 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-slate-600" />
              Registrar conferência de acessórios e horímetro
            </h4>

            {/* Checklist de Itens */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-white p-3 rounded-lg border border-slate-200">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={acessoriosState.tenda}
                  onChange={(e) => setAcessoriosState(prev => ({ ...prev, tenda: e.target.checked }))}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Tenda</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={acessoriosState.mesa}
                  onChange={(e) => setAcessoriosState(prev => ({ ...prev, mesa: e.target.checked }))}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Mesa</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={acessoriosState.bancosCadeiras}
                  onChange={(e) => setAcessoriosState(prev => ({ ...prev, bancosCadeiras: e.target.checked }))}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Bancos/Cadeiras</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={acessoriosState.churrasqueira}
                  onChange={(e) => setAcessoriosState(prev => ({ ...prev, churrasqueira: e.target.checked }))}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Churrasqueira</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={acessoriosState.extintores}
                  onChange={(e) => setAcessoriosState(prev => ({ ...prev, extintores: e.target.checked }))}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Extintores</span>
              </label>
            </div>

            {/* Inputs de Horímetro & Data */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Horímetro atual (h)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={novasHoras}
                  onChange={(e) => setNovasHoras(e.target.value === '' ? '' : parseFloat(e.target.value))}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-semibold focus:ring-1 focus:ring-slate-900 outline-none"
                  placeholder="Ex: 154.5"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Data e hora da conferência
                </label>
                <input
                  type="datetime-local"
                  required
                  value={dataRegistro}
                  onChange={(e) => setDataRegistro(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:ring-1 focus:ring-slate-900 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Observações / Faltas / Avarias (opcional)
              </label>
              <input
                type="text"
                value={acessoriosState.observacoes}
                onChange={(e) => setAcessoriosState(prev => ({ ...prev, observacoes: e.target.value }))}
                placeholder="Ex: Mesa higienizada; Faltando 1 banco..."
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Salvando...' : 'Salvar registro'}
              </button>
            </div>
          </form>
        )}

        {/* Lista de Registros do Histórico */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2 custom-scrollbar">
          <div className="flex items-center justify-between mb-1">
            <h4 className="text-xs font-semibold text-slate-500">
              Histórico de conferências ({historico.length})
            </h4>
          </div>

          {historico.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 border border-slate-200 rounded-xl text-slate-500 space-y-1">
              <Package className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">Nenhuma conferência registrada ainda.</p>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Ao registrar novas conferências semanais de acessórios, cada verificação ficará salva aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {historico.map((item, index) => {
                const isOK = item.tenda !== false && item.mesa !== false && item.bancosCadeiras !== false && item.churrasqueira !== false && item.extintores !== false;

                return (
                  <div
                    key={item.id}
                    className="p-3 bg-white border border-slate-200 rounded-lg space-y-2 transition-all group hover:border-slate-300"
                  >
                    {/* Header da linha do tempo */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 border border-slate-200 font-mono font-semibold text-xs">
                          #{historico.length - index}
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-medium text-slate-900 flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-slate-400" />
                              {formatDate(item.data)}
                            </span>
                            {item.horasMotor !== undefined && (
                              <span className="text-[11px] font-mono font-medium text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                                {item.horasMotor} h
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isOK ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            <CheckCircle className="w-3 h-3 text-emerald-600" />
                            Completo (OK)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            <AlertTriangle className="w-3 h-3 text-amber-500" />
                            Pendente
                          </span>
                        )}

                        <button
                          onClick={() => handleDeleteRegistro(item.id)}
                          title="Excluir este registro"
                          className="text-slate-300 hover:text-red-600 p-1.5 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Status individual dos 5 itens */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-slate-100 text-xs">
                      <div className={`flex items-center gap-1.5 text-xs ${item.tenda !== false ? 'text-slate-700' : 'text-red-600 font-medium'}`}>
                        {item.tenda !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5 text-red-500" />}
                        <span>Tenda</span>
                      </div>

                      <div className={`flex items-center gap-1.5 text-xs ${item.mesa !== false ? 'text-slate-700' : 'text-red-600 font-medium'}`}>
                        {item.mesa !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5 text-red-500" />}
                        <span>Mesa</span>
                      </div>

                      <div className={`flex items-center gap-1.5 text-xs ${item.bancosCadeiras !== false ? 'text-slate-700' : 'text-red-600 font-medium'}`}>
                        {item.bancosCadeiras !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5 text-red-500" />}
                        <span>Bancos</span>
                      </div>

                      <div className={`flex items-center gap-1.5 text-xs ${item.churrasqueira !== false ? 'text-slate-700' : 'text-red-600 font-medium'}`}>
                        {item.churrasqueira !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5 text-red-500" />}
                        <span>Churrasq.</span>
                      </div>

                      <div className={`flex items-center gap-1.5 text-xs ${item.extintores !== false ? 'text-slate-700' : 'text-red-600 font-medium'}`}>
                        {item.extintores !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5 text-red-500" />}
                        <span>Extintores</span>
                      </div>
                    </div>

                    {/* Observação */}
                    {item.observacoes && (
                      <div className="bg-slate-50 p-2 rounded border border-slate-100 text-xs text-slate-600 italic">
                        <strong className="not-italic text-slate-700 font-medium">Obs:</strong> {item.observacoes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Modal */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-all cursor-pointer"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  );
}
