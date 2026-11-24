import React, { useState } from 'react';
import { 
  Package, 
  Search, 
  Ship, 
  CheckSquare, 
  Square, 
  Save, 
  History, 
  Clock, 
  CheckCircle, 
  AlertTriangle, 
  Calendar,
  Filter,
  RefreshCw,
  Zap,
  Info,
  Check,
  ChevronDown,
  ChevronUp,
  X,
  Edit3
} from 'lucide-react';
import { Embarcacao, Manutencao, RegistroAcessorios } from '../../types';
import { boatDB } from '../../db';
import { getBoatCode } from '../../utils/boatUtils';
import HistoricoAcessoriosModal from './HistoricoAcessoriosModal';

interface AccessoriesControlProps {
  embarcacoes: Embarcacao[];
  manutencoes: Manutencao[];
  onRefresh: () => void;
}

export default function AccessoriesControl({ embarcacoes, onRefresh }: AccessoriesControlProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'em_dia' | 'pendente' | 'com_falta'>('todos');
  const [selectedBoatForHistory, setSelectedBoatForHistory] = useState<Embarcacao | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [acessoriosState, setAcessoriosState] = useState<{
    tenda?: boolean;
    mesa?: boolean;
    bancosCadeiras?: boolean;
    churrasqueira?: boolean;
    extintores?: boolean;
    observacoes?: string;
  }>({});
  const [horasMotorInput, setHorasMotorInput] = useState<number | ''>('');
  const [isSaving, setIsSaving] = useState(false);
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [batchData, setBatchData] = useState<Record<string, {
    tenda: boolean;
    mesa: boolean;
    bancosCadeiras: boolean;
    churrasqueira: boolean;
    extintores: boolean;
    observacoes: string;
    horasMotor: number | '';
  }>>({});
  const [isSavingBatch, setIsSavingBatch] = useState(false);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);

  const lanchas = embarcacoes.filter(b => b.tipo === 'lancha');

  const getDaysSinceLastConf = (ultimaConfIso?: string) => {
    if (!ultimaConfIso) return Infinity;
    const diffTime = Math.abs(new Date().getTime() - new Date(ultimaConfIso).getTime());
    return Math.floor(diffTime / (1000 * 60 * 60 * 24));
  };

  const metrics = lanchas.reduce((acc, boat) => {
    const days = getDaysSinceLastConf(boat.acessorios?.ultimaConferencia);
    const accObj = boat.acessorios || {};
    const isOK = accObj.tenda !== false && accObj.mesa !== false && accObj.bancosCadeiras !== false && accObj.churrasqueira !== false && accObj.extintores !== false;
    if (!isOK) acc.comFaltas++;
    if (days <= 7) acc.emDia++;
    else acc.pendentes++;
    return acc;
  }, { total: lanchas.length, emDia: 0, pendentes: 0, comFaltas: 0 });

  const filteredLanchas = lanchas.filter(boat => {
    const matchesSearch = 
      boat.nome.toLowerCase().includes(searchTerm.toLowerCase()) || 
      (boat.numero && boat.numero.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (boat.modelo && boat.modelo.toLowerCase().includes(searchTerm.toLowerCase()));
    if (!matchesSearch) return false;
    const days = getDaysSinceLastConf(boat.acessorios?.ultimaConferencia);
    const accObj = boat.acessorios || {};
    const isOK = accObj.tenda !== false && accObj.mesa !== false && accObj.bancosCadeiras !== false && accObj.churrasqueira !== false && accObj.extintores !== false;
    if (statusFilter === 'em_dia' && days > 7) return false;
    if (statusFilter === 'pendente' && days <= 7) return false;
    if (statusFilter === 'com_falta' && isOK) return false;
    return true;
  }).sort((a, b) => a.nome.localeCompare(b.nome));

  const handleEditClick = (boat: Embarcacao) => {
    setEditingId(boat.id);
    const acc = boat.acessorios || {};
    setAcessoriosState({
      tenda: acc.tenda ?? true,
      mesa: acc.mesa ?? true,
      bancosCadeiras: acc.bancosCadeiras ?? true,
      churrasqueira: acc.churrasqueira ?? true,
      extintores: acc.extintores ?? true,
      observacoes: acc.observacoes || ''
    });
    setHorasMotorInput(boat.horasMotor || 0);
    setExpandedCardId(boat.id);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setAcessoriosState({});
    setHorasMotorInput('');
  };

  const handleSaveConferencia = async (boat: Embarcacao) => {
    setIsSaving(true);
    try {
      boatDB.registrarConferenciaAcessorios(
        boat.id,
        {
          tenda: acessoriosState.tenda,
          mesa: acessoriosState.mesa,
          bancosCadeiras: acessoriosState.bancosCadeiras,
          churrasqueira: acessoriosState.churrasqueira,
          extintores: acessoriosState.extintores,
          observacoes: acessoriosState.observacoes
        },
        horasMotorInput !== '' ? Number(horasMotorInput) : boat.horasMotor
      );
      setEditingId(null);
      setAcessoriosState({});
      onRefresh();
    } catch (error) {
      console.error('Erro ao salvar conferência de acessórios:', error);
      alert('Erro ao salvar conferência de acessórios.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleAcessorio = (key: keyof typeof acessoriosState) => {
    setAcessoriosState(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const toggleBatchMode = () => {
    if (!isBatchMode) {
      const initial: Record<string, any> = {};
      lanchas.forEach(b => {
        const acc = b.acessorios || {};
        initial[b.id] = {
          tenda: acc.tenda ?? true,
          mesa: acc.mesa ?? true,
          bancosCadeiras: acc.bancosCadeiras ?? true,
          churrasqueira: acc.churrasqueira ?? true,
          extintores: acc.extintores ?? true,
          observacoes: acc.observacoes || '',
          horasMotor: b.horasMotor || 0
        };
      });
      setBatchData(initial);
      setIsBatchMode(true);
    } else {
      setIsBatchMode(false);
      setBatchData({});
    }
  };

  const handleSaveBatch = async () => {
    setIsSavingBatch(true);
    try {
      const nowIso = new Date().toISOString();
      lanchas.forEach(b => {
        const item = batchData[b.id];
        if (item) {
          boatDB.registrarConferenciaAcessorios(
            b.id,
            {
              tenda: item.tenda,
              mesa: item.mesa,
              bancosCadeiras: item.bancosCadeiras,
              churrasqueira: item.churrasqueira,
              extintores: item.extintores,
              observacoes: item.observacoes
            },
            item.horasMotor !== '' ? Number(item.horasMotor) : undefined,
            nowIso
          );
        }
      });
      setIsBatchMode(false);
      setBatchData({});
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar lote de conferências:', err);
      alert('Erro ao salvar lote de conferências.');
    } finally {
      setIsSavingBatch(false);
    }
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return 'Nunca conferido';
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (e) {
      return 'Nunca conferido';
    }
  };

  // ── Shared checkbox renderer ──
  const renderCheckbox = (
    label: string,
    checked: boolean | undefined,
    onToggle: () => void,
    disabled: boolean
  ) => (
    <button
      disabled={disabled}
      onClick={onToggle}
      className={`flex items-center gap-2 py-1.5 px-2 rounded-lg transition-colors text-xs font-semibold select-none ${
        disabled ? 'cursor-default' : 'cursor-pointer active:scale-95'
      } ${checked !== false ? 'text-emerald-700' : 'text-red-600'}`}
    >
      {checked !== false
        ? <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0" />
        : <Square className="w-5 h-5 text-red-400 shrink-0" />}
      <span>{label}</span>
    </button>
  );

  // ── Mobile Card for a single lancha ──
  const renderMobileCard = (boat: Embarcacao) => {
    const isEditing = editingId === boat.id;
    const isExpanded = expandedCardId === boat.id;
    const batchVal = batchData[boat.id];
    const acc = isBatchMode ? batchVal : isEditing ? acessoriosState : (boat.acessorios || {});
    const days = getDaysSinceLastConf(boat.acessorios?.ultimaConferencia);
    const isOK = acc?.tenda !== false && acc?.mesa !== false && acc?.bancosCadeiras !== false && acc?.churrasqueira !== false && acc?.extintores !== false;

    return (
      <div
        key={boat.id}
        className={`bg-white rounded-xl border shadow-xs overflow-hidden transition-all ${
          isEditing ? 'border-slate-900 ring-1 ring-slate-900' : isBatchMode ? 'border-slate-300' : 'border-slate-200'
        }`}
      >
        {/* Card header – always visible */}
        <button
          onClick={() => {
            if (!isEditing) setExpandedCardId(isExpanded ? null : boat.id);
          }}
          className="w-full flex items-center gap-3 p-4 text-left cursor-pointer active:bg-slate-50"
        >
          <div className="w-8 h-8 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
            <Ship className="w-4 h-4" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm text-slate-900 truncate">{boat.nome}</span>
              <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                M{boat.numero}
              </span>
            </div>
            <div className="text-xs text-slate-500 truncate mt-0.5">
              {boat.modelo || 'Modelo N/A'} {boat.fabricante ? `• ${boat.fabricante}` : ''}
            </div>
          </div>

          {/* Mini status + hours on the right */}
          <div className="flex flex-col items-end gap-1 shrink-0">
            <span className="font-mono text-sm font-bold text-slate-900">{boat.horasMotor || 0}h</span>
            {days <= 7 ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 bg-slate-100 rounded border border-slate-200">
                <CheckCircle className="w-3 h-3 text-emerald-600" /> Em dia
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-red-700 bg-red-50 rounded border border-red-200">
                <Clock className="w-3 h-3 text-red-500" /> Pendente
              </span>
            )}
          </div>

          <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isExpanded || isEditing ? 'rotate-180' : ''}`} />
        </button>

        {/* Collapsed quick-view: 5 tiny checkmarks */}
        {!isExpanded && !isEditing && (
          <div className="flex items-center gap-2 sm:gap-3 px-4 pb-3 -mt-1 flex-wrap">
            <div className={`flex items-center gap-1 text-[11px] font-medium ${acc?.tenda !== false ? 'text-slate-700' : 'text-red-500'}`}>
              {acc?.tenda !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5" />}
              <span>Tenda</span>
            </div>
            <div className={`flex items-center gap-1 text-[11px] font-medium ${acc?.mesa !== false ? 'text-slate-700' : 'text-red-500'}`}>
              {acc?.mesa !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5" />}
              <span>Mesa</span>
            </div>
            <div className={`flex items-center gap-1 text-[11px] font-medium ${acc?.bancosCadeiras !== false ? 'text-slate-700' : 'text-red-500'}`}>
              {acc?.bancosCadeiras !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5" />}
              <span>Bancos</span>
            </div>
            <div className={`flex items-center gap-1 text-[11px] font-medium ${acc?.churrasqueira !== false ? 'text-slate-700' : 'text-red-500'}`}>
              {acc?.churrasqueira !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5" />}
              <span>Churrasq.</span>
            </div>
            <div className={`flex items-center gap-1 text-[11px] font-medium ${acc?.extintores !== false ? 'text-slate-700' : 'text-red-500'}`}>
              {acc?.extintores !== false ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> : <Square className="w-3.5 h-3.5" />}
              <span>Extintores</span>
            </div>
            <span className="ml-auto text-[10px] text-slate-400">{formatDate(boat.acessorios?.ultimaConferencia)}</span>
          </div>
        )}

        {/* Expanded detail / edit mode */}
        {(isExpanded || isEditing) && (
          <div className="border-t border-slate-100 p-4 space-y-3.5">

            {/* Horímetro */}
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">
                Horímetro (Horas do motor)
              </label>
              {isBatchMode ? (
                <input
                  type="number" step="0.1" min="0"
                  value={batchVal?.horasMotor ?? (boat.horasMotor || 0)}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : parseFloat(e.target.value);
                    setBatchData(prev => ({ ...prev, [boat.id]: { ...prev[boat.id], horasMotor: val } }));
                  }}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold text-sm outline-none focus:ring-1 focus:ring-slate-900"
                />
              ) : isEditing ? (
                <input
                  type="number" step="0.1" min="0"
                  value={horasMotorInput}
                  onChange={(e) => setHorasMotorInput(e.target.value === '' ? '' : parseFloat(e.target.value))}
                  className="w-full px-3 py-1.5 bg-white border border-slate-900 rounded-lg font-mono font-bold text-sm outline-none focus:ring-1 focus:ring-slate-900"
                />
              ) : (
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-base font-bold text-slate-900">{boat.horasMotor || 0} h</span>
                  <span className="text-[11px] text-slate-400">Atualizado: {formatDate(boat.ultimaAtualizacaoHoras)}</span>
                </div>
              )}
            </div>

            {/* Checklist 3×2 */}
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1.5">
                Checklist de acessórios e equipamentos
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 bg-slate-50 p-2 rounded-lg border border-slate-200">
                {renderCheckbox('Tenda', acc?.tenda, () => {
                  if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], tenda: !p[boat.id].tenda } }));
                  else if (isEditing) toggleAcessorio('tenda');
                }, !isEditing && !isBatchMode)}

                {renderCheckbox('Mesa', acc?.mesa, () => {
                  if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], mesa: !p[boat.id].mesa } }));
                  else if (isEditing) toggleAcessorio('mesa');
                }, !isEditing && !isBatchMode)}

                {renderCheckbox('Bancos', acc?.bancosCadeiras, () => {
                  if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], bancosCadeiras: !p[boat.id].bancosCadeiras } }));
                  else if (isEditing) toggleAcessorio('bancosCadeiras');
                }, !isEditing && !isBatchMode)}

                {renderCheckbox('Churrasq.', acc?.churrasqueira, () => {
                  if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], churrasqueira: !p[boat.id].churrasqueira } }));
                  else if (isEditing) toggleAcessorio('churrasqueira');
                }, !isEditing && !isBatchMode)}

                {renderCheckbox('Extintores', acc?.extintores, () => {
                  if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], extintores: !p[boat.id].extintores } }));
                  else if (isEditing) toggleAcessorio('extintores');
                }, !isEditing && !isBatchMode)}
              </div>
            </div>

            {/* Observações */}
            {(isEditing || isBatchMode) && (
              <div>
                <label className="text-xs font-medium text-slate-600 block mb-1">
                  Observações / Faltas
                </label>
                <input
                  type="text"
                  value={isBatchMode ? (batchVal?.observacoes || '') : (acessoriosState.observacoes || '')}
                  onChange={(e) => {
                    if (isBatchMode) setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], observacoes: e.target.value } }));
                    else setAcessoriosState(p => ({ ...p, observacoes: e.target.value }));
                  }}
                  placeholder="Ex: Faltando 1 cadeira de apoio..."
                  className="w-full px-3 py-1.5 text-xs rounded-lg outline-none border border-slate-200 focus:ring-1 focus:ring-slate-900 bg-white"
                />
              </div>
            )}

            {/* Última conferência info */}
            {!isEditing && !isBatchMode && (
              <div className="flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-500">Última conferência: </span>
                  <span className="font-medium text-slate-800">{formatDate(boat.acessorios?.ultimaConferencia)}</span>
                </div>
                <div>
                  {days <= 7 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded">
                      <CheckCircle className="w-3 h-3 text-emerald-600" /> Em dia
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 rounded">
                      <Clock className="w-3 h-3 text-red-500" /> {days === Infinity ? 'Sem registro' : `há ${days}d`}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Observações (read-only) */}
            {!isEditing && !isBatchMode && acc?.observacoes && (
              <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-100 text-xs text-slate-600 italic">
                <strong className="not-italic text-slate-700">Obs:</strong> {acc.observacoes}
              </div>
            )}

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-1">
              {isEditing ? (
                <>
                  <button
                    onClick={handleCancelEdit}
                    className="flex-1 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer text-center"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => handleSaveConferencia(boat)}
                    disabled={isSaving}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isSaving ? 'Salvando...' : 'Salvar conferência'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => setSelectedBoatForHistory(boat)}
                    className="flex-1 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 border border-slate-200"
                  >
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    Histórico
                  </button>
                  <button
                    onClick={() => handleEditClick(boat)}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Conferir
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-3 sm:p-4 lg:p-6 h-full flex flex-col space-y-4 overflow-hidden font-sans">
      
      {/* 1. Info Banner */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-3 text-xs text-slate-700">
        <div className="flex items-start sm:items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <div>
            <span className="font-semibold text-xs sm:text-sm block text-slate-900">Conferência Semanal de Acessórios</span>
            <p className="text-slate-500 mt-0.5 text-[11px] leading-relaxed hidden sm:block">
              Conferência realizada semanalmente junto com a leitura do horímetro (tenda, mesa, bancos, churrasqueira, extintores).
            </p>
            <p className="text-slate-400 mt-0.5 text-[11px] sm:hidden">Exclusivo lanchas • Horímetro + Acessórios</p>
          </div>
        </div>
        <span className="px-2.5 py-1 bg-white font-mono font-medium text-slate-700 rounded-lg border border-slate-200 text-xs shrink-0">
          {lanchas.length} lanchas
        </span>
      </div>

      {/* 2. KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          onClick={() => setStatusFilter('todos')}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'todos' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Frota de Lanchas</span>
            <Ship className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.total}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Total monitorado</p>
          </div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'em_dia' ? 'todos' : 'em_dia')}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'em_dia' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Em Dia</span>
            <CheckCircle className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.emDia}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Últimos 7 dias</p>
          </div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'com_falta' ? 'todos' : 'com_falta')}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'com_falta' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Com Pendência</span>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.comFaltas}</span>
            <p className="text-[11px] text-amber-600 font-medium mt-0.5">Falta acessório</p>
          </div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'pendente' ? 'todos' : 'pendente')}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'pendente' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Sem Leitura Recente</span>
            <Clock className="w-3.5 h-3.5 text-red-500" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.pendentes}</span>
            <p className="text-[11px] text-red-600 font-medium mt-0.5">&gt; 7 dias sem check</p>
          </div>
        </button>
      </div>

      {/* 3. Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="Buscar lancha por nome, código M..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:ring-1 focus:ring-slate-900 outline-none transition-all"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          {statusFilter !== 'todos' && (
            <button
              onClick={() => setStatusFilter('todos')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 hover:text-slate-900 underline"
            >
              Limpar
            </button>
          )}
        </div>

        {/* Action buttons row */}
        <div className="flex items-center gap-2">
          <button
            onClick={onRefresh}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer border border-slate-200 sm:border-0"
            title="Atualizar dados"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            onClick={toggleBatchMode}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer border ${
              isBatchMode 
                ? 'bg-slate-900 border-slate-900 text-white shadow-xs' 
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Zap className={`w-3.5 h-3.5 ${isBatchMode ? 'text-amber-400 fill-amber-400' : 'text-slate-400'}`} />
            <span className="sm:inline">{isBatchMode ? 'Sair do Modo Lote' : 'Conferência em Lote'}</span>
          </button>

          {isBatchMode && (
            <button
              onClick={handleSaveBatch}
              disabled={isSavingBatch}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingBatch ? 'Salvando...' : 'Salvar em Lote'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4. Content area: Cards on mobile, Table on lg+ */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">

        {/* ═══ MOBILE CARD LAYOUT (below lg) ═══ */}
        <div className="lg:hidden space-y-2.5">
          {filteredLanchas.map(boat => renderMobileCard(boat))}

          {filteredLanchas.length === 0 && (
            <div className="p-10 text-center text-slate-500">
              <Ship className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">Nenhuma lancha encontrada.</p>
              <p className="text-xs text-slate-400 mt-1">Verifique o termo buscado ou ajuste os filtros.</p>
            </div>
          )}
        </div>

        {/* ═══ DESKTOP TABLE LAYOUT (lg+) ═══ */}
        <div className="hidden lg:block bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50/80 sticky top-0 z-10 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-xs font-semibold text-slate-600">Lancha</th>
                  <th className="px-5 py-3 text-xs font-semibold text-slate-600">Horímetro</th>
                  <th className="px-3 py-3 text-xs font-semibold text-slate-600 text-center">Tenda</th>
                  <th className="px-3 py-3 text-xs font-semibold text-slate-600 text-center">Mesa</th>
                  <th className="px-3 py-3 text-xs font-semibold text-slate-600 text-center">Bancos</th>
                  <th className="px-3 py-3 text-xs font-semibold text-slate-600 text-center">Churrasq.</th>
                  <th className="px-3 py-3 text-xs font-semibold text-slate-600 text-center">Extintores</th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-600">Última conf.</th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-600">Obs.</th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-600 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLanchas.map(boat => {
                  const isEditing = editingId === boat.id;
                  const batchVal = batchData[boat.id];
                  const acc = isBatchMode ? batchVal : isEditing ? acessoriosState : (boat.acessorios || {});
                  const days = getDaysSinceLastConf(boat.acessorios?.ultimaConferencia);

                  const toggleBatchField = (field: 'tenda' | 'mesa' | 'bancosCadeiras' | 'churrasqueira' | 'extintores') => {
                    setBatchData(prev => ({ ...prev, [boat.id]: { ...prev[boat.id], [field]: !prev[boat.id][field] } }));
                  };

                  const renderTdCheck = (field: 'tenda' | 'mesa' | 'bancosCadeiras' | 'churrasqueira' | 'extintores') => (
                    <td className="px-3 py-3 text-center">
                      <button
                        disabled={!isEditing && !isBatchMode}
                        onClick={() => {
                          if (isBatchMode) toggleBatchField(field);
                          else if (isEditing) toggleAcessorio(field);
                        }}
                        className={`inline-flex p-1 rounded-md transition-colors ${
                          !isEditing && !isBatchMode ? 'cursor-default' : 'hover:bg-slate-100 cursor-pointer'
                        } ${acc?.[field] !== false ? 'text-slate-800' : 'text-slate-300'}`}
                      >
                        {acc?.[field] !== false ? <CheckSquare className="w-4 h-4 text-emerald-600" /> : <Square className="w-4 h-4 text-red-400" />}
                      </button>
                    </td>
                  );

                  return (
                    <tr key={boat.id} className={`hover:bg-slate-50/70 transition-colors ${isEditing ? 'bg-slate-50' : isBatchMode ? 'bg-amber-50/20' : ''}`}>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
                            <Ship className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <span>{getBoatCode(boat)}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">{boat.modelo || 'N/A'} {boat.fabricante ? `• ${boat.fabricante}` : ''}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {isBatchMode ? (
                          <input type="number" step="0.1" min="0" value={batchVal?.horasMotor ?? (boat.horasMotor || 0)}
                            onChange={(e) => setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], horasMotor: e.target.value === '' ? '' : parseFloat(e.target.value) } }))}
                            className="w-24 px-2 py-1 bg-white border border-slate-300 rounded font-mono font-bold outline-none text-xs focus:ring-1 focus:ring-slate-900" />
                        ) : isEditing ? (
                          <input type="number" step="0.1" min="0" value={horasMotorInput}
                            onChange={(e) => setHorasMotorInput(e.target.value === '' ? '' : parseFloat(e.target.value))}
                            className="w-24 px-2 py-1 bg-white border border-slate-900 rounded font-mono font-bold outline-none text-xs focus:ring-1 focus:ring-slate-900" />
                        ) : (
                          <div className="flex flex-col">
                            <span className="font-mono text-sm font-bold text-slate-900">{boat.horasMotor || 0} h</span>
                            <span className="text-[10px] text-slate-400">{formatDate(boat.ultimaAtualizacaoHoras)}</span>
                          </div>
                        )}
                      </td>
                      {renderTdCheck('tenda')}
                      {renderTdCheck('mesa')}
                      {renderTdCheck('bancosCadeiras')}
                      {renderTdCheck('churrasqueira')}
                      {renderTdCheck('extintores')}
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium text-slate-800">{formatDate(boat.acessorios?.ultimaConferencia)}</span>
                          {days <= 7 ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 text-[10px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded w-fit">
                              <CheckCircle className="w-2.5 h-2.5 text-emerald-600" /> Em dia
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 text-[10px] font-medium text-red-700 bg-red-50 border border-red-200 rounded w-fit">
                              <Clock className="w-2.5 h-2.5 text-red-500" /> Pendente
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {isBatchMode ? (
                          <input type="text" value={batchVal?.observacoes || ''}
                            onChange={(e) => setBatchData(p => ({ ...p, [boat.id]: { ...p[boat.id], observacoes: e.target.value } }))}
                            placeholder="Faltas..." className="w-full px-2 py-1 text-xs border border-slate-200 rounded outline-none focus:ring-1 focus:ring-slate-900" />
                        ) : isEditing ? (
                          <input type="text" value={acessoriosState.observacoes || ''}
                            onChange={(e) => setAcessoriosState(p => ({ ...p, observacoes: e.target.value }))}
                            placeholder="Faltando 1 cadeira..." className="w-full px-2 py-1 text-xs border border-slate-900 rounded outline-none focus:ring-1 focus:ring-slate-900" />
                        ) : (
                          <span className="text-xs text-slate-500 line-clamp-2">{acc?.observacoes || '-'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button onClick={handleCancelEdit} className="text-slate-500 hover:bg-slate-100 px-2 py-1 rounded text-xs font-medium cursor-pointer">Cancelar</button>
                            <button onClick={() => handleSaveConferencia(boat)} disabled={isSaving}
                              className="text-white bg-slate-900 hover:bg-slate-800 flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer shadow-xs">
                              <Save className="w-3.5 h-3.5" /> Salvar
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button onClick={() => setSelectedBoatForHistory(boat)}
                              className="text-slate-600 hover:bg-slate-100 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer border border-slate-200">
                              <History className="w-3.5 h-3.5 text-slate-400" /> Histórico
                            </button>
                            <button onClick={() => handleEditClick(boat)}
                              className="text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer">
                              Conferir
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredLanchas.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-6 py-12 text-center text-slate-500">
                      <Ship className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                      <p className="font-semibold text-slate-700">Nenhuma lancha encontrada.</p>
                      <p className="text-xs text-slate-400 mt-1">Verifique o termo buscado ou ajuste os filtros.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal de Histórico */}
      {selectedBoatForHistory && (
        <HistoricoAcessoriosModal
          boat={selectedBoatForHistory}
          isOpen={!!selectedBoatForHistory}
          onClose={() => setSelectedBoatForHistory(null)}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
