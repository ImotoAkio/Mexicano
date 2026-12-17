import React, { useState, useEffect, useRef } from 'react';
import { JetSkiIcon } from '../icons/JetSkiIcon';
import {
  Ship,
  User as UserIcon,
  Navigation,
  Anchor,
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronRight,
  Search,
  Filter,
  X,
  CheckCircle2,
  Circle,
  MapPin,
  Users,
  Droplets,
  Plus,
  Ban,
  Camera,
  Trash2,
  Package,
  CalendarOff,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import { getBoatCode } from '../../utils/boatUtils';
import { ChecklistDraftSummary, matchDraftSummaryForBoat } from '../../utils/checklistDraftStore';
import { analyzeReservaAcessorios, aggregateDayAcessorios } from '../../utils/acessoriosUtils';
import { countChecklistPhotos } from '../../utils/checklistConfig';
import { MarinaClosedDate, formatClosedDateBR } from '../../hooks/useMarinaClosedDates';
import {
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
} from '../../utils/marinaFinancialStatus';
import {
  FinancialLaunchAlertBox,
  FinancialStatusBadge,
} from '../shared/FinancialStatusBadge';

export interface OperationsTabProps {
  reservasDoDia: any[];
  getEmbarcacao: (id: string) => any;
  getCliente: (id: string) => any;
  selectedDate: string;
  formatDisplayDate: (date: string) => string;
  onPrevDay?: () => void;
  onNextDay?: () => void;
  onSetToday?: () => void;
  onSelectDate?: (dateStr: string) => void;
  totalDayReservationsCount?: number;

  onMarcarDescida: (reserva: any) => void;
  onChecklistDescida: (reserva: any) => void;
  onMarcarSaida: (reserva: any) => void;
  onChegadaEAbastecimento: (reserva: any) => void;
  onChecklistSubida: (reserva: any) => void;
  onFinalizarNaAgua?: (reserva: any) => void;
  onAbastecer: (reserva: any) => void;

  showOnlyConfirmed: boolean;
  setShowOnlyConfirmed: (val: boolean) => void;
  sortOrder: 'hora' | 'az';
  setSortOrder: (val: 'hora' | 'az') => void;
  searchTerm: string;
  setSearchTerm: (val: string) => void;
  onAdicionarFila?: () => void;
  draftSummaries?: ChecklistDraftSummary[];
  onResumeDraft?: (draftKey: string) => void;
  onDiscardDraft?: (draftKey: string) => void;
  closedDateInfo?: MarinaClosedDate | null;
  boatBlocks?: MarinaFinancialBlocksMap;
  onRefreshFinance?: () => void;
  isRefreshingFinance?: boolean;
}

// Removed generateAvatar as it's no longer used

export const OperationsTab: React.FC<OperationsTabProps> = ({
  reservasDoDia,
  getEmbarcacao,
  getCliente,
  selectedDate,
  formatDisplayDate,
  onPrevDay,
  onNextDay,
  onSetToday,
  onSelectDate,
  totalDayReservationsCount,
  onMarcarDescida,
  onChecklistDescida,
  onMarcarSaida,
  onChegadaEAbastecimento,
  onChecklistSubida,
  onFinalizarNaAgua,
  onAbastecer,
  showOnlyConfirmed,
  setShowOnlyConfirmed,
  sortOrder,
  setSortOrder,
  searchTerm,
  setSearchTerm,
  onAdicionarFila,
  draftSummaries = [],
  onResumeDraft,
  onDiscardDraft,
  closedDateInfo = null,
  boatBlocks,
  onRefreshFinance,
  isRefreshingFinance = false
}) => {
  const [showFilters, setShowFilters] = useState(false);
  const [boatFilter, setBoatFilter] = useState<'todos' | 'jet' | 'lancha'>('todos');
  const [opStatusFilter, setOpStatusFilter] = useState<'todos' | 'pendente_descida' | 'pronto' | 'navegando' | 'retornou' | 'guardado' | 'cancelado'>('todos');
  const [acessoriosFilter, setAcessoriosFilter] = useState<'todos' | 'com_acessorios' | 'sem_acessorios'>('todos');
  const [financeFilter, setFinanceFilter] = useState<'todos' | 'inadimplente' | 'em_dia'>('todos');
  const filterRef = useRef<HTMLDivElement>(null);

  const dayAcessorios = React.useMemo(
    () => aggregateDayAcessorios(reservasDoDia, getCliente, getEmbarcacao),
    [reservasDoDia, getCliente, getEmbarcacao]
  );

  const dayFinancialSummary = React.useMemo(() => {
    let inadimplentes = 0;
    let alertas = 0;
    let pendentesDescidaInadimplentes = 0;
    for (const r of reservasDoDia || []) {
      const isCancelado = r.status === 'cancelado' || r.statusMarina === 'cancelada';
      if (isCancelado) continue;
      const client = getCliente(r.clienteId);
      const st = getReservationFinancialStatus({ reserva: r, client, boatBlocks });
      if (st.status === 'inadimplente') {
        inadimplentes += 1;
        const isGuardado = r.statusMarina === 'guardada' || r.statusOperacional === 'guardado';
        const isChegada = r.statusMarina === 'chegada' || r.statusOperacional === 'retornou';
        const isPronto =
          r.statusMarina === 'pronta' ||
          r.statusOperacional === 'pronto_na_agua' ||
          (r.horaDescida && !r.horaSubida && !isGuardado && !isChegada);
        const isSaidaMar = !!r.horaSaida;
        if (!isPronto && !isSaidaMar && !isChegada && !isGuardado) {
          pendentesDescidaInadimplentes += 1;
        }
      } else if (st.status === 'alerta_cliente') {
        alertas += 1;
      }
    }
    return {
      inadimplentes,
      alertas,
      totalComPendencia: inadimplentes + alertas,
      pendentesDescidaInadimplentes,
    };
  }, [reservasDoDia, getCliente, boatBlocks]);

  // Fechar o filtro ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setShowFilters(false);
      }
    }

    if (showFilters) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showFilters]);

  // Aplicar filtro local de tipo de embarcação, status operacional e acessórios
  const filteredReservas = reservasDoDia.filter((reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId);
    const client = getCliente(reserva.clienteId);

    // 1. Boat type
    if (boatFilter !== 'todos') {
      const effectiveTipo = boat?.tipo || (reserva.tipoAvulso === 'jet' ? 'jet' : 'lancha');
      if (effectiveTipo !== boatFilter) return false;
    }

    // Calcular flags de status
    const isCancelado = reserva.status === 'cancelado' || reserva.statusMarina === 'cancelada';
    const isGuardado = !isCancelado && (reserva.statusMarina === 'guardada' || reserva.statusOperacional === 'guardado');
    const isChegada = !isCancelado && (reserva.statusMarina === 'chegada' || reserva.statusOperacional === 'retornou');
    const isPronto = !isCancelado && (reserva.statusMarina === 'pronta' || reserva.statusOperacional === 'pronto_na_agua' || (reserva.horaDescida && !reserva.horaSubida && !isGuardado && !isChegada));
    const isSaidaMar = !isCancelado && !!reserva.horaSaida;

    // 2. OpStatus Filter
    if (opStatusFilter !== 'todos') {
      if (opStatusFilter === 'pendente_descida') {
        if (isCancelado || isPronto || isSaidaMar || isChegada || isGuardado) return false;
      } else if (opStatusFilter === 'pronto') {
        if (!isPronto || isSaidaMar || isChegada || isGuardado) return false;
      } else if (opStatusFilter === 'navegando') {
        if (!isSaidaMar || isChegada || isGuardado) return false;
      } else if (opStatusFilter === 'retornou') {
        if (!isChegada || isGuardado) return false;
      } else if (opStatusFilter === 'guardado') {
        if (!isGuardado) return false;
      } else if (opStatusFilter === 'cancelado') {
        if (!isCancelado) return false;
      }
    }

    // 3. Acessórios Filter
    if (acessoriosFilter !== 'todos') {
      const acInfo = analyzeReservaAcessorios(reserva, client, boat);
      if (acessoriosFilter === 'com_acessorios' && acInfo.status !== 'com_acessorios') {
        return false;
      }
      if (acessoriosFilter === 'sem_acessorios' && acInfo.status !== 'sem_acessorios_confirmado') {
        return false;
      }
    }

    // 4. Financeiro Filter
    if (financeFilter !== 'todos') {
      const finSt = getReservationFinancialStatus({ reserva, client, boatBlocks });
      if (financeFilter === 'inadimplente') {
        if (finSt.status !== 'inadimplente' && finSt.status !== 'alerta_cliente') return false;
      } else if (financeFilter === 'em_dia') {
        if (finSt.status !== 'em_dia') return false;
      }
    }

    return true;
  });

  // Garantir que cancelados fiquem sempre no final da lista
  const sortedReservas = [...filteredReservas].sort((a: any, b: any) => {
    const isCanceladoA = a.status === 'cancelado' || a.statusMarina === 'cancelada';
    const isCanceladoB = b.status === 'cancelado' || b.statusMarina === 'cancelada';
    if (isCanceladoA !== isCanceladoB) {
      return isCanceladoA ? 1 : -1;
    }
    return 0;
  });

  return (
    <main className="flex-1 p-3 pb-8 w-full mx-auto max-w-7xl text-slate-800 space-y-3">
      {/* Banner de Marina Fechada na data selecionada */}
      {closedDateInfo && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 shadow-xs flex items-start gap-2.5 text-rose-900">
          <div className="w-8 h-8 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
            <CalendarOff className="w-4 h-4" />
          </div>
          <div className="text-xs leading-snug">
            <span className="font-black uppercase tracking-wider text-[11px] text-rose-800 block">
              Marina Fechada nesta data ({formatClosedDateBR(closedDateInfo.data)})
            </span>
            <span className="text-rose-700 font-medium">
              {closedDateInfo.motivo || 'Fechamento programado pelo administrador.'}
            </span>
          </div>
        </div>
      )}

      {/* Banner compacto de Checklists em Andamento (rascunhos salvos no aparelho) */}
      {draftSummaries.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-amber-600" />
              Checklist em andamento ({draftSummaries.length})
            </span>
            <span className="text-[10px] font-semibold text-amber-700">
              Salvo neste aparelho
            </span>
          </div>
          <div className="space-y-1.5">
            {draftSummaries.map((draft) => {
              const tipoLabel =
                draft.tipo === 'descida'
                  ? 'Descida'
                  : draft.tipo === 'subida'
                  ? 'Subida'
                  : 'Checklist';
              return (
                <div
                  key={draft.draftKey}
                  className="bg-white border border-amber-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-black text-xs bg-slate-900 text-amber-300 px-1.5 py-0.5 rounded">
                        {draft.boatCode}
                      </span>
                      <span className="text-xs font-extrabold text-slate-800 truncate">
                        {tipoLabel} · {draft.boatName}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                      {draft.filledCount}/{draft.totalRequired || '?'} fotos
                      {draft.pendingUploadCount > 0 && ` · ${draft.pendingUploadCount} aguardando envio`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onResumeDraft && (
                      <button
                        type="button"
                        onClick={() => onResumeDraft(draft.draftKey)}
                        className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold active:scale-95 transition cursor-pointer"
                      >
                        Continuar ({draft.filledCount}/{draft.totalRequired || '?'})
                      </button>
                    )}
                    {onDiscardDraft && (
                      <button
                        type="button"
                        onClick={() => onDiscardDraft(draft.draftKey)}
                        title="Descartar rascunho"
                        className="p-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 active:scale-95 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Filter Header (Ligth, Clean) */}
      <div ref={filterRef} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden relative z-20">
        <div className="p-2 flex items-center gap-2">
          {/* Search Input */}
          <div className="flex-1 relative flex items-center bg-slate-50 rounded-xl border border-transparent focus-within:border-blue-500 focus-within:bg-white focus-within:ring-4 focus-within:ring-blue-500/10 transition-all">
            <Search className="w-5 h-5 text-slate-400 absolute left-3" />
            <input
              type="text"
              placeholder="Buscar barco ou cliente..."
              value={searchTerm || ''}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-transparent py-3.5 pl-10 pr-10 text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-200 active:scale-95 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Add to Queue Button */}
          {onAdicionarFila && (
            <button
              onClick={onAdicionarFila}
              className="p-3 sm:px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-blue-600/20 active:scale-95 transition-all cursor-pointer shrink-0"
              title="Colocar barco na fila de descida"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Fila</span>
            </button>
          )}

          {/* Toggle Filters Button */}
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`p-3.5 rounded-xl border flex items-center justify-center transition-colors active:scale-95 ${
              showFilters || showOnlyConfirmed || sortOrder !== 'hora' || boatFilter !== 'todos' || opStatusFilter !== 'todos' || acessoriosFilter !== 'todos' || financeFilter !== 'todos'
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Filter className={`w-5 h-5 ${showOnlyConfirmed || sortOrder !== 'hora' || boatFilter !== 'todos' || opStatusFilter !== 'todos' || acessoriosFilter !== 'todos' || financeFilter !== 'todos' ? 'fill-blue-100' : ''}`} />
          </button>
        </div>

        {/* Expanded Filters Selection */}
        {showFilters && (
          <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-5">
            <div className="flex flex-col gap-5">
              {/* Boat Type Filter */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Tipo de Embarcação
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setBoatFilter('todos')}
                    className={`p-3 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      boatFilter === 'todos'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setBoatFilter('lancha')}
                    className={`p-3 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      boatFilter === 'lancha'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Lanchas
                  </button>
                  <button
                    onClick={() => setBoatFilter('jet')}
                    className={`p-3 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      boatFilter === 'jet'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Jets
                  </button>
                </div>
              </div>

              {/* Status Operacional Filter */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Fase da Operação
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setOpStatusFilter('todos')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      opStatusFilter === 'todos'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('pendente_descida')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 ${
                      opStatusFilter === 'pendente_descida'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Pendente Descida</span>
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('pronto')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 ${
                      opStatusFilter === 'pronto'
                        ? 'bg-cyan-600 border-cyan-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Na Água / Píer</span>
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('navegando')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 ${
                      opStatusFilter === 'navegando'
                        ? 'bg-purple-600 border-purple-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Navegando</span>
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('retornou')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 ${
                      opStatusFilter === 'retornou'
                        ? 'bg-amber-600 border-amber-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Retornou / Vaga</span>
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('guardado')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 ${
                      opStatusFilter === 'guardado'
                        ? 'bg-emerald-600 border-emerald-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Guardado</span>
                  </button>
                  <button
                    onClick={() => setOpStatusFilter('cancelado')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] flex flex-col items-center justify-center gap-0.5 col-span-2 ${
                      opStatusFilter === 'cancelado'
                        ? 'bg-rose-600 border-rose-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-rose-600 hover:bg-rose-50 shadow-sm'
                    }`}
                  >
                    <span>Cancelados</span>
                  </button>
                </div>
              </div>

              {/* Acessórios Filter */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Acessórios do Passeio
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setAcessoriosFilter('todos')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      acessoriosFilter === 'todos'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setAcessoriosFilter('com_acessorios')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      acessoriosFilter === 'com_acessorios'
                        ? 'bg-amber-600 border-amber-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-amber-800 hover:bg-amber-50 shadow-sm'
                    }`}
                  >
                    Com Acessórios
                  </button>
                  <button
                    onClick={() => setAcessoriosFilter('sem_acessorios')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      acessoriosFilter === 'sem_acessorios'
                        ? 'bg-slate-800 border-slate-900 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Sem Acessórios
                  </button>
                </div>
              </div>

              {/* Situação Financeira Filter */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Situação Financeira
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => setFinanceFilter('todos')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      financeFilter === 'todos'
                        ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setFinanceFilter('inadimplente')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      financeFilter === 'inadimplente'
                        ? 'bg-rose-600 border-rose-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-rose-700 hover:bg-rose-50 shadow-sm'
                    }`}
                  >
                    Inadimplentes
                  </button>
                  <button
                    onClick={() => setFinanceFilter('em_dia')}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                      financeFilter === 'em_dia'
                        ? 'bg-emerald-600 border-emerald-700 text-white shadow-md'
                        : 'bg-white border-slate-200 text-emerald-700 hover:bg-emerald-50 shadow-sm'
                    }`}
                  >
                    Em dia
                  </button>
                </div>
              </div>

              {/* Confirmed Only Toggle */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Filtrar Status
                </label>
                <button
                  onClick={() => setShowOnlyConfirmed(!showOnlyConfirmed)}
                  className={`w-full flex items-center justify-between p-4 rounded-xl border transition-all active:scale-[0.98] ${
                    showOnlyConfirmed
                      ? 'bg-blue-600 border-blue-700 text-white shadow-md'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-sm'
                  }`}
                >
                  <span className="font-bold text-sm tracking-wide">Exibir somente confirmados</span>
                  {showOnlyConfirmed ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-slate-300" />}
                </button>
              </div>

              {/* Sort Order */}
              <div>
                <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2.5 block">
                  Ordenação
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setSortOrder('hora')}
                    className={`p-3.5 rounded-xl border text-sm font-bold transition-all flex flex-col items-center justify-center gap-1.5 active:scale-[0.97] ${
                      sortOrder === 'hora'
                        ? 'bg-blue-50 border-blue-300 text-blue-700 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Prev. Saída</span>
                  </button>
                  <button
                    onClick={() => setSortOrder('az')}
                    className={`p-3.5 rounded-xl border text-sm font-bold transition-all flex flex-col items-center justify-center gap-1.5 active:scale-[0.97] ${
                      sortOrder === 'az'
                        ? 'bg-blue-50 border-blue-300 text-blue-700 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <span>Nome (A-Z)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Faixa de Alerta Financeiro / Inadimplência do Dia */}
      {(dayFinancialSummary.totalComPendencia > 0 || financeFilter === 'inadimplente') && (
        <div className="bg-rose-50/90 border border-rose-200 rounded-2xl p-3 shadow-xs flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            </div>
            <div className="min-w-0 text-xs">
              <span className="font-black uppercase tracking-wider text-rose-950 text-[11px] block">
                Conferência Financeira: {dayFinancialSummary.totalComPendencia}{' '}
                {dayFinancialSummary.totalComPendencia === 1 ? 'cliente com pendência' : 'clientes com pendência'}
              </span>
              {dayFinancialSummary.pendentesDescidaInadimplentes > 0 && (
                <span className="text-[11px] font-bold text-rose-700">
                  {dayFinancialSummary.pendentesDescidaInadimplentes} aguardando descida — conferir antes de descer
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onRefreshFinance && (
              <button
                type="button"
                onClick={onRefreshFinance}
                disabled={isRefreshingFinance}
                className="px-2.5 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingFinance ? 'animate-spin' : ''}`} />
                <span>Reverificar</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setFinanceFilter((prev) => (prev === 'inadimplente' ? 'todos' : 'inadimplente'))
              }
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all active:scale-95 cursor-pointer ${
                financeFilter === 'inadimplente'
                  ? 'bg-rose-700 border-rose-800 text-white'
                  : 'bg-white border-rose-300 text-rose-900 hover:bg-rose-100/70'
              }`}
            >
              {financeFilter === 'inadimplente' ? 'Mostrar todos' : 'Filtrar'}
            </button>
          </div>
        </div>
      )}

      {/* Faixa Inteligente de Resumo de Acessórios do Dia */}
      {dayAcessorios.totalReservasComAcessorios > 0 && (
        <div className="bg-amber-50/90 border border-amber-200/90 rounded-2xl p-3 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
                <Package className="w-4 h-4 text-amber-700" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-950">
                    Acessórios do Dia ({dayAcessorios.totalReservasComAcessorios}{' '}
                    {dayAcessorios.totalReservasComAcessorios === 1 ? 'barco' : 'barcos'})
                  </span>
                  {dayAcessorios.pendentesDescidaComAcessorios > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-black uppercase tracking-wide">
                      {dayAcessorios.pendentesDescidaComAcessorios} a separar
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setAcessoriosFilter((prev) =>
                  prev === 'com_acessorios' ? 'todos' : 'com_acessorios'
                )
              }
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all active:scale-95 cursor-pointer shrink-0 ${
                acessoriosFilter === 'com_acessorios'
                  ? 'bg-amber-700 border-amber-800 text-white'
                  : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-100/70'
              }`}
            >
              {acessoriosFilter === 'com_acessorios' ? 'Mostrar todos' : 'Filtrar'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {dayAcessorios.totalTendas > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5">
                <span>{dayAcessorios.totalTendas}x Tenda{dayAcessorios.totalTendas > 1 ? 's' : ''}</span>
                {dayAcessorios.pendentesTendas > 0 && dayAcessorios.pendentesTendas !== dayAcessorios.totalTendas && (
                  <span className="text-[10px] font-bold text-amber-700">({dayAcessorios.pendentesTendas} pend.)</span>
                )}
              </span>
            )}
            {dayAcessorios.totalMesas > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5">
                <span>{dayAcessorios.totalMesas}x Mesa{dayAcessorios.totalMesas > 1 ? 's' : ''}</span>
                {dayAcessorios.pendentesMesas > 0 && dayAcessorios.pendentesMesas !== dayAcessorios.totalMesas && (
                  <span className="text-[10px] font-bold text-amber-700">({dayAcessorios.pendentesMesas} pend.)</span>
                )}
              </span>
            )}
            {dayAcessorios.totalChurrasqueiras > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5">
                <span>{dayAcessorios.totalChurrasqueiras}x Churrasq.</span>
                {dayAcessorios.pendentesChurrasqueiras > 0 && dayAcessorios.pendentesChurrasqueiras !== dayAcessorios.totalChurrasqueiras && (
                  <span className="text-[10px] font-bold text-amber-700">({dayAcessorios.pendentesChurrasqueiras} pend.)</span>
                )}
              </span>
            )}
            {dayAcessorios.totalCadeiras > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5">
                <span>{dayAcessorios.totalCadeiras}x Cadeiras</span>
                {dayAcessorios.pendentesCadeiras > 0 && dayAcessorios.pendentesCadeiras !== dayAcessorios.totalCadeiras && (
                  <span className="text-[10px] font-bold text-amber-700">({dayAcessorios.pendentesCadeiras} pend.)</span>
                )}
              </span>
            )}
            {dayAcessorios.totalGelo > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5">
                <span>{dayAcessorios.totalGelo}x Gelo</span>
                {dayAcessorios.pendentesGelo > 0 && dayAcessorios.pendentesGelo !== dayAcessorios.totalGelo && (
                  <span className="text-[10px] font-bold text-amber-700">({dayAcessorios.pendentesGelo} pend.)</span>
                )}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Resultados / Cards */}
      {sortedReservas.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 shadow-sm space-y-3 mt-4">
          <Ship className="w-12 h-12 text-slate-300 mx-auto stroke-1" />
          <h3 className="text-base font-bold text-slate-700">Nenhum agendamento encontrado</h3>
          <p className="text-xs text-slate-500">Nenhum registro encontrado para essa busca em {formatDisplayDate(selectedDate)}.</p>
        </div>
      ) : (
        <div className="space-y-4 relative z-10 block mt-2">
          {sortedReservas.map((reserva: any) => {
            const boat = getEmbarcacao(reserva.embarcacaoId);
            const client = getCliente(reserva.clienteId);

            const isCancelado = reserva.status === 'cancelado' || reserva.statusMarina === 'cancelada';
            const isPasseiosVale = reserva.origem === 'passeios_vale';
            const isGuardado = !isCancelado && (reserva.statusMarina === 'guardada' || reserva.statusOperacional === 'guardado');
            const isChegada = !isCancelado && (reserva.statusMarina === 'chegada' || reserva.statusOperacional === 'retornou');
            const isPronto = !isCancelado && (reserva.statusMarina === 'pronta' || reserva.statusOperacional === 'pronto_na_agua' || (reserva.horaDescida && !reserva.horaSubida && !isGuardado && !isChegada));
            const isSaidaMar = !isCancelado && !!reserva.horaSaida;
            const isConfirmado = !isCancelado && !isGuardado && !isChegada && !isPronto && (reserva.status === 'confirmado' || reserva.statusMarina === 'confirmada');

            const titleName = boat ? getBoatCode(boat) : (reserva.modeloAvulso || reserva.barcoNome || reserva.embarcacaoNome || 'Embarcação');
            const clientName = client?.nome || reserva.nomeAvulso || reserva.clienteNome || 'Cliente';

            const isJet = boat?.tipo === 'jet' || reserva.tipoAvulso === 'jet';
            const isCatamara = reserva.tipoAvulso === 'catamara';
            const displaySizeText = isJet ? 'JET' : (boat?.tamanho ? `${boat.tamanho}'` : '');
            const descidaDraft = matchDraftSummaryForBoat(draftSummaries, {
              tipo: 'descida',
              reservaId: reserva.id,
              embarcacaoId: reserva.embarcacaoId,
              selectedDate,
            });
            const subidaDraft = matchDraftSummaryForBoat(draftSummaries, {
              tipo: 'subida',
              reservaId: reserva.id,
              embarcacaoId: reserva.embarcacaoId,
              selectedDate,
            });
            const descidaFotosCount = countChecklistPhotos(
              reserva.fotosChecklistDescida,
              reserva.fotosExtrasDescida
            );
            const hasDescidaChecklist =
              descidaFotosCount > 0 || Boolean(reserva.checklistEquipamentos?.porEtapa?.descida);
            const finStatus = isCancelado
              ? null
              : getReservationFinancialStatus({ reserva, client, boatBlocks });
            const isLaunchPhase = !isCancelado && !isPronto && !isSaidaMar && !isChegada && !isGuardado;

            return (
              <div
                key={reserva.id}
                className={`rounded-2xl border p-4 shadow-sm relative overflow-hidden space-y-4 transition-all duration-300 ${
                  isCancelado
                    ? 'bg-rose-50/25 border-rose-200/90 shadow-2xs'
                    : finStatus?.status === 'inadimplente' && isLaunchPhase
                    ? 'bg-white border-rose-300 ring-1 ring-rose-200'
                    : isGuardado
                    ? 'bg-slate-50/70 border-slate-200 opacity-90'
                    : 'bg-white border-slate-200'
                }`}
              >
                {/* Left vertical status indicator */}
                <div className={`absolute top-0 left-0 bottom-0 w-1.5 ${
                  isCancelado ? 'bg-rose-600' : isGuardado ? 'bg-emerald-500' : isChegada ? 'bg-amber-500' : isSaidaMar ? 'bg-purple-500' : isPronto ? 'bg-cyan-500' : isConfirmado ? 'bg-green-500' : 'bg-blue-600'
                }`} />

                {/* Header */}
                <div className="pl-2 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-11 h-11 rounded-full flex shrink-0 items-center justify-center border shadow-sm ${
                      isCancelado
                        ? 'bg-rose-50 text-rose-600 border-rose-200'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}>
                      {isJet ? (
                        <JetSkiIcon className={`w-6 h-6 ${isCancelado ? 'text-rose-600' : 'text-slate-600'}`} />
                      ) : boat?.tamanho ? (
                        <span className="font-extrabold text-[11px] tracking-widest">{boat.tamanho}'</span>
                      ) : (
                        <Ship className={`w-5 h-5 ${isCancelado ? 'text-rose-600' : 'text-slate-400'}`} />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className={`font-black text-lg leading-tight uppercase tracking-tight ${
                          isCancelado ? 'text-rose-950' : 'text-slate-800'
                        }`}>
                          {titleName}
                        </h3>
                        {isCancelado && (
                          <span className="text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-700 border border-rose-300 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs">
                            <Ban className="w-3 h-3 text-rose-600" /> Cancelado
                          </span>
                        )}
                        {!isCancelado && reserva.posicaoFila ? (
                          <span className="text-[10px] font-mono font-black bg-slate-900 text-white px-1.5 py-0.5 rounded shadow-2xs">
                            #{reserva.posicaoFila} na Fila
                          </span>
                        ) : null}
                        {isPasseiosVale ? (
                          <>
                            <span className="text-[9px] font-black bg-teal-100 text-teal-800 border border-teal-200 px-1.5 py-0.5 rounded uppercase">
                              Passeios do Vale
                            </span>
                            <span className="text-[9px] font-bold bg-sky-50 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded uppercase">
                              Sempre na Água · Sem Descida
                            </span>
                            {isCatamara && (
                              <span className="text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded uppercase">
                                Catamarã
                              </span>
                            )}
                          </>
                        ) : reserva.origem === 'avulso' ? (
                          <span className="text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded uppercase">
                            Avulso
                          </span>
                        ) : (boat?.vaga || reserva.embarcacaoVaga) ? (
                          <span className={`text-[10px] font-bold border px-1.5 py-0.5 rounded ${
                            isCancelado ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            Vaga {boat?.vaga || reserva.embarcacaoVaga}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-500 font-semibold uppercase flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate max-w-[180px]">{clientName}</span>
                        {finStatus && <FinancialStatusBadge finStatus={finStatus} compact className="normal-case" />}
                        {isPasseiosVale && reserva.marinheiroPiloto && (
                          <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200 normal-case">
                            Marinheiro: {reserva.marinheiroPiloto}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Status Badge */}
                  <span className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border shrink-0 flex items-center justify-center gap-1.5 ${
                    isCancelado ? 'bg-rose-100 text-rose-800 border-rose-300 shadow-2xs' :
                    isGuardado ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                    isChegada ? 'bg-amber-50 text-amber-700 border-amber-200' :
                    isSaidaMar ? 'bg-purple-50 text-purple-700 border-purple-200' :
                    isPronto ? 'bg-cyan-50 text-cyan-700 border-cyan-200' :
                    isConfirmado ? 'bg-green-50 text-green-700 border-green-200' :
                    'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    {isCancelado && <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />}
                    {isCancelado ? 'Cancelado' : isGuardado ? (isPasseiosVale ? 'Finalizado' : 'Guardado') : isChegada ? 'Chegou' : isSaidaMar ? 'Navegando' : isPronto ? 'Na Água' : isPasseiosVale ? 'Na Água' : isConfirmado ? 'Confirmado' : 'Agendado'}
                  </span>
                </div>

                {/* Fuel Prep alert if specified */}
                {!isCancelado && (reserva.combustivelInicial === 'tanque_cheio' || (reserva.litrosAbastecerPrevio && Number(reserva.litrosAbastecerPrevio) > 0)) && !reserva.abastecimentoLitros && (
                  <div className="ml-2 p-2 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-between text-xs font-bold text-amber-900">
                    <div className="flex items-center gap-1.5">
                      <Droplets className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Abastecer {reserva.combustivelInicial === 'tanque_cheio' ? 'Tanque Cheio' : `${reserva.litrosAbastecerPrevio}L`} antes de descer
                      </span>
                    </div>
                    <button
                      onClick={() => onAbastecer(reserva)}
                      className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white text-[10px] rounded-lg transition-colors cursor-pointer"
                    >
                      Abastecer Agora
                    </button>
                  </div>
                )}

                {/* Info Bar (Prev Saida & Chegada & Tripulação) */}
                <div className="pl-2">
                  <div className={`rounded-xl p-3 border flex items-center justify-between ${
                    isCancelado ? 'bg-rose-50/40 border-rose-100 text-slate-400' : 'bg-slate-50 border-slate-100 text-slate-600'
                  }`}>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-black uppercase tracking-widest flex items-center gap-1 text-slate-400">
                        <ArrowDownCircle className={`w-3 h-3 ${isCancelado ? 'text-slate-400' : 'text-cyan-500'}`} /> Saída
                      </span>
                      <span className={`font-mono text-sm font-bold leading-none ${isCancelado ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                        {reserva.previsaoSaida || '--:--'}
                      </span>
                    </div>

                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0 mx-2" />

                    <div className="flex flex-col gap-1 items-start">
                      <span className="text-[10px] font-black uppercase tracking-widest flex items-center gap-1 text-slate-400">
                        <ArrowUpCircle className={`w-3 h-3 ${isCancelado ? 'text-slate-400' : 'text-amber-500'}`} /> Chegada
                      </span>
                      <span className={`font-mono text-sm font-bold leading-none ${isCancelado ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                        {reserva.previsaoChegada || '--:--'}
                      </span>
                    </div>

                    <div className="h-6 w-px bg-slate-200 ml-2 mr-1" />

                    <div className="flex flex-col gap-1 items-center">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">A Bordo</span>
                      <span className={`font-mono text-sm font-bold leading-none flex items-center gap-1 ${isCancelado ? 'text-slate-400' : 'text-slate-800'}`}>
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {reserva.pessoasABordo || '-'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Destino Box (Se houver) */}
                {reserva.destino && (
                  <div className="pl-2">
                    <p className={`text-xs font-semibold rounded-lg p-2.5 flex items-center gap-2 border ${
                      isCancelado ? 'bg-rose-50/30 border-rose-100 text-slate-500' : 'bg-slate-50/80 border-slate-100 text-slate-600'
                    }`}>
                      <MapPin className={`w-4 h-4 shrink-0 ${isCancelado ? 'text-rose-400' : 'text-blue-500'}`} />
                      <span className="truncate uppercase tracking-wider">{reserva.destino}</span>
                    </p>
                  </div>
                )}

                {/* Bloco Inteligente de Acessórios do Passeio */}
                {!isCancelado && (() => {
                  const acInfo = analyzeReservaAcessorios(reserva, client, boat);
                  if (acInfo.status === 'nao_aplicavel') return null;

                  if (acInfo.status === 'com_acessorios') {
                    const phaseBadge = (!isPronto && !isSaidaMar && !isChegada && !isGuardado)
                      ? { label: 'Separar', cls: 'bg-amber-600 text-white' }
                      : (isChegada || isGuardado)
                        ? { label: isGuardado ? 'Retornou' : 'Conferir retorno', cls: 'bg-emerald-600 text-white' }
                        : { label: 'A bordo', cls: 'bg-blue-600 text-white' };

                    return (
                      <div className="pl-2">
                        <div className="bg-amber-50 border border-amber-200/90 rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                              <Package className="w-4 h-4 text-amber-700 shrink-0" />
                              <span>Levar Acessórios</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${phaseBadge.cls}`}>
                              {phaseBadge.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {acInfo.items.map((item) => (
                              <span
                                key={item.key}
                                className="bg-white border border-amber-300/80 text-amber-950 font-extrabold text-xs px-2.5 py-1 rounded-lg shadow-2xs"
                              >
                                {item.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (acInfo.status === 'sem_acessorios_confirmado') {
                    return (
                      <div className="pl-2">
                        <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600 font-semibold flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Sem acessórios neste passeio</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-700 text-[10px] font-bold uppercase tracking-wider shrink-0">
                            Confirmado
                          </span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="pl-2">
                      <div className="text-[11px] text-slate-500 bg-slate-50/70 border border-dashed border-slate-200 rounded-xl px-3 py-1.5 flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>Acessórios: cliente ainda não confirmou se levará</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Alerta Financeiro antes da descida */}
                {isLaunchPhase && finStatus && (finStatus.status === 'inadimplente' || finStatus.status === 'alerta_cliente') && (
                  <div className="pl-2">
                    <FinancialLaunchAlertBox
                      finStatus={finStatus}
                      onRefreshFinance={finStatus.status === 'inadimplente' ? onRefreshFinance : undefined}
                      isRefreshing={isRefreshingFinance}
                    />
                  </div>
                )}

                {/* Big Action Buttons - Phase logic included, sized up for dirty fingers */}
                <div className="pl-2 space-y-3 pt-1">
                  {isCancelado ? (
                    <div className="w-full py-3.5 px-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-rose-800 shadow-2xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center shrink-0 text-rose-600 border border-rose-200">
                          <Ban className="w-5 h-5 stroke-[2.5]" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-xs uppercase tracking-wide text-rose-900 flex items-center gap-1.5">
                            <span>Reserva Cancelada</span>
                          </p>
                          <p className="text-[11px] text-rose-700 font-medium truncate mt-0.5">
                            {reserva.motivoCancelamento || reserva.observacoes || 'Cancelamento registrado no sistema administrativo'}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-rose-200 text-rose-900 border border-rose-300 shrink-0">
                        Não Descer
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Phase 1: Agendado/Confirmado -> Descida Píer (ou Saída Direta para Passeios do Vale na água) */}
                      {(!isPronto && !isChegada && !isGuardado && !isSaidaMar) && (
                        isPasseiosVale ? (
                          <button
                            onClick={() => onMarcarSaida(reserva)}
                            className="w-full py-4 sm:py-5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-3 transition-all shadow-md active:scale-[0.98] cursor-pointer"
                          >
                            <Navigation className="w-6 h-6" />
                            <span>Marcar Saída / Partida</span>
                          </button>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              onClick={() => onMarcarDescida(reserva)}
                              className={`w-full py-4 sm:py-5 text-white rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2.5 transition-all shadow-md active:scale-[0.98] cursor-pointer ${
                                finStatus?.blocksLaunch
                                  ? 'bg-rose-600 hover:bg-rose-700'
                                  : 'bg-blue-600 hover:bg-blue-700'
                              }`}
                            >
                              {finStatus?.blocksLaunch ? (
                                <AlertTriangle className="w-6 h-6 shrink-0" />
                              ) : (
                                <ArrowDownCircle className="w-6 h-6 shrink-0" />
                              )}
                              <span>
                                {finStatus?.blocksLaunch ? 'Bloqueado · Inadimplente' : 'Marcar Descida Píer'}
                              </span>
                            </button>

                            <button
                              onClick={() => onChecklistDescida(reserva)}
                              className={`w-full py-4 sm:py-5 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                                descidaDraft
                                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md ring-2 ring-indigo-300'
                                  : hasDescidaChecklist
                                  ? 'bg-emerald-50 border-2 border-emerald-500 text-emerald-700 hover:bg-emerald-100 shadow-sm'
                                  : 'bg-white border-2 border-blue-500 text-blue-700 hover:bg-blue-50 shadow-sm'
                              }`}
                            >
                              <Camera className="w-5 h-5 shrink-0" />
                              <span>
                                {descidaDraft
                                  ? `Continuar Checklist (${descidaDraft.filledCount}/${descidaDraft.totalRequired || '?'})`
                                  : hasDescidaChecklist
                                  ? `Checklist Feito ✓ (${descidaFotosCount} fotos)`
                                  : 'Fazer Checklist'}
                              </span>
                            </button>
                          </div>
                        )
                      )}

                      {/* Phase 2: Na Água (Pronto) -> Marcar Saída (+ Checklist independente se ainda quiser realizar/revisar) */}
                      {isPronto && !isSaidaMar && !isChegada && !isGuardado && (
                        <div className="space-y-2">
                          <button
                            onClick={() => onMarcarSaida(reserva)}
                            className="w-full py-4 sm:py-5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-3 transition-all shadow-md active:scale-[0.98] cursor-pointer"
                          >
                            <Navigation className="w-6 h-6" />
                            <span>Marcar Saída / Partida</span>
                          </button>

                          {!isPasseiosVale && (
                            <button
                              onClick={() => onChecklistDescida(reserva)}
                              className={`w-full py-3 rounded-xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                                descidaDraft
                                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'
                                  : hasDescidaChecklist
                                  ? 'bg-emerald-50 border border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700'
                              }`}
                            >
                              <Camera className="w-4 h-4 shrink-0" />
                              <span>
                                {descidaDraft
                                  ? `Continuar Checklist (${descidaDraft.filledCount}/${descidaDraft.totalRequired || '?'})`
                                  : hasDescidaChecklist
                                  ? `Checklist Feito ✓ (${descidaFotosCount} fotos)`
                                  : 'Fazer Checklist'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Phase 2.5/3: Na água (Pronto) OU Navegando (Saída) -> Chegada no Píer */}
                      {(isPronto || isSaidaMar) && !isChegada && !isGuardado && (
                        <button
                          onClick={() => onChegadaEAbastecimento(reserva)}
                          className={`w-full py-4 sm:py-5 rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-3 transition-all active:scale-[0.98] cursor-pointer ${
                            isSaidaMar
                              ? "bg-amber-600 hover:bg-amber-700 text-white shadow-md"
                              : "bg-white border-2 border-amber-500 text-amber-600 hover:bg-amber-50 shadow-sm"
                          }`}
                        >
                          <Anchor className="w-6 h-6" />
                          <span>Chegada no Píer</span>
                        </button>
                      )}

                      {/* Phase 4: Chegada -> Subida Vaga & Combustível */}
                      {isChegada && !isGuardado && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => onAbastecer(reserva)}
                            className={`w-full py-4 rounded-xl font-black text-xs uppercase tracking-widest flex flex-col items-center justify-center gap-1.5 transition-all shadow-md active:scale-[0.98] cursor-pointer ${
                              reserva.abastecimentoLitros ? "bg-indigo-600 hover:bg-indigo-700 text-white" : "bg-cyan-600 hover:bg-cyan-700 text-white"
                            }`}
                          >
                            <Droplets className="w-5 h-5 mb-0.5" />
                            <div className="flex flex-col items-center">
                              <span>{reserva.abastecimentoLitros ? 'Re-Abastecer' : 'Abastecer'}</span>
                              {reserva.abastecimentoLitros && (
                                <span className="text-[9px] bg-black/20 px-1.5 py-0.5 rounded mt-0.5">
                                  {reserva.abastecimentoLitros}L ·{' '}
                                  {reserva.abastecimentoStatusCobranca === 'pago'
                                    ? 'Pago'
                                    : !reserva.abastecimentoFormaPagamento || reserva.abastecimentoFormaPagamento === 'sem_cobranca'
                                      ? 'Conferir'
                                      : 'Faturado'}
                                </span>
                              )}
                            </div>
                          </button>
                          <button
                            onClick={() => (isPasseiosVale && onFinalizarNaAgua ? onFinalizarNaAgua(reserva) : onChecklistSubida(reserva))}
                            className={`w-full py-4 text-white rounded-xl font-black text-xs uppercase tracking-widest flex flex-col items-center justify-center gap-1.5 transition-all shadow-md active:scale-[0.98] cursor-pointer ${
                              subidaDraft && !isPasseiosVale
                                ? 'bg-emerald-700 hover:bg-emerald-800 ring-2 ring-emerald-300'
                                : 'bg-emerald-600 hover:bg-emerald-700'
                            }`}
                          >
                            <ArrowUpCircle className="w-5 h-5 mb-0.5" />
                            <span>
                              {isPasseiosVale
                                ? 'Finalizar (Na Água)'
                                : subidaDraft
                                ? `Continuar Subida (${subidaDraft.filledCount}/${subidaDraft.totalRequired || '?'})`
                                : 'Subida / Vaga'}
                            </span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
