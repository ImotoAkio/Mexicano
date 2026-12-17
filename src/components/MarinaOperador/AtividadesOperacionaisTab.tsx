import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  Clock,
  Camera,
  Lock,
  Ship,
  MapPin,
  Calendar,
  Repeat,
  User,
  Loader2,
  X,
  RotateCcw,
  Check,
  Sparkles,
  FileText,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Timer,
  AlertTriangle,
  ListChecks,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  AtividadeOperacional,
  ClasseFuncionarioAtividade,
  EtapaAtividadeItem,
  FotoAtividadeItem,
} from '../../types';
import { getAdminToken } from '../../db';
import {
  MOTIVOS_PAUSA_PRESETS,
  formatDuration,
  formatShortTime,
  formatStopwatch,
  formatTimeTimestamp,
  getActiveElapsedSeconds,
  getEtapasProgress,
  getExigenciaFoto,
  getExigenciaFotoLabel,
  getFotosAntes,
  getFotosDepois,
  getSlaStatus,
  getTodayYmd,
  getTotalPausedSeconds,
  normalizeName,
} from '../../utils/atividadesUtils';
import { AtividadePhotoCaptureGrid } from '../atividades/AtividadePhotoCaptureGrid';
import { BeforeAfterCompare } from '../atividades/BeforeAfterCompare';
import { ZoomableImage } from '../ZoomableImage';
import { toast } from '@/components/ui';

// Re-export helpers for backward compatibility with existing imports
export { formatDuration, formatStopwatch, formatTimeTimestamp };

interface AtividadesOperacionaisTabProps {
  classeDestino: ClasseFuncionarioAtividade;
  operadorNome: string;
  selectedDate?: string;
  onDateChange?: (newDate: string) => void;
}

export const AtividadesOperacionaisTab: React.FC<AtividadesOperacionaisTabProps> = ({
  classeDestino,
  operadorNome,
  selectedDate: propSelectedDate,
  onDateChange,
}) => {
  const [internalDate, setInternalDate] = useState<string>(() => getTodayYmd());
  const activeDate = propSelectedDate || internalDate;

  const [atividades, setAtividades] = useState<AtividadeOperacional[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [scopeFilter, setScopeFilter] = useState<'minhas' | 'equipe'>('minhas');
  const [statusFilter, setStatusFilter] = useState<'todas' | 'pendente' | 'em_curso' | 'concluida'>('todas');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Live ticker for active stopwatch
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Bottom Sheet State
  const [selectedAtvId, setSelectedAtvId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<AtividadeOperacional | null>(null);
  const [fotosAntes, setFotosAntes] = useState<FotoAtividadeItem[]>([]);
  const [fotosDepois, setFotosDepois] = useState<FotoAtividadeItem[]>([]);
  const [observacaoExecucao, setObservacaoExecucao] = useState<string>('');
  const [isSubmittingConcluir, setIsSubmittingConcluir] = useState<boolean>(false);
  const [showPauseDrawer, setShowPauseDrawer] = useState<boolean>(false);
  const [pauseMotivo, setPauseMotivo] = useState<string>(MOTIVOS_PAUSA_PRESETS[0]);
  const [confirmCancelStart, setConfirmCancelStart] = useState<boolean>(false);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; label?: string } | null>(null);

  const selectedAtv = useMemo(() => {
    if (!selectedAtvId) return null;
    return atividades.find((a) => a.id === selectedAtvId) || selectedSnapshot;
  }, [selectedAtvId, atividades, selectedSnapshot]);

  const fetchAtividades = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const token = getAdminToken();
        const res = await fetch(
          `/api/atividades-operacionais?data=${encodeURIComponent(activeDate)}&classe=${encodeURIComponent(
            classeDestino
          )}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.atividades)) {
            setAtividades(data.atividades);
          }
        }
      } catch (err) {
        console.error('Erro ao buscar atividades operacionais:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeDate, classeDestino]
  );

  useEffect(() => {
    fetchAtividades(false);
  }, [fetchAtividades]);

  useEffect(() => {
    const token = getAdminToken();
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const handleRemoteUpdate = () => {
      fetchAtividades(true);
    };
    socket.on('atividades_operacionais_update', handleRemoteUpdate);
    return () => {
      socket.off('atividades_operacionais_update', handleRemoteUpdate);
      socket.disconnect();
    };
  }, [fetchAtividades]);

  // Sync sheet inputs when selectedAtv updates
  useEffect(() => {
    if (!selectedAtv) return;
    setFotosAntes(getFotosAntes(selectedAtv));
    setFotosDepois(getFotosDepois(selectedAtv));
    setObservacaoExecucao(selectedAtv.observacaoExecucao || '');
  }, [selectedAtv?.id, selectedAtv?.updatedAt]);

  const handleChangeDate = (offsetDays: number) => {
    const d = new Date(`${activeDate}T12:00:00`);
    d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const nextStr = `${yyyy}-${mm}-${dd}`;
    if (onDateChange) onDateChange(nextStr);
    else setInternalDate(nextStr);
  };

  const openActivitySheet = (atv: AtividadeOperacional) => {
    setSelectedAtvId(atv.id);
    setSelectedSnapshot(atv);
    setFotosAntes(getFotosAntes(atv));
    setFotosDepois(getFotosDepois(atv));
    setObservacaoExecucao(atv.observacaoExecucao || '');
    setShowPauseDrawer(false);
    setConfirmCancelStart(false);
  };

  const closeActivitySheet = () => {
    setSelectedAtvId(null);
    setSelectedSnapshot(null);
    setShowPauseDrawer(false);
    setConfirmCancelStart(false);
  };

  const syncProgresso = async (
    atv: AtividadeOperacional,
    patch: {
      fotosAntes?: FotoAtividadeItem[];
      fotosDepois?: FotoAtividadeItem[];
      etapas?: EtapaAtividadeItem[];
      observacaoExecucao?: string | null;
    }
  ) => {
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/progresso`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          executorNome: operadorNome,
          ...patch,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.atividade) setSelectedSnapshot(json.atividade);
        await fetchAtividades(true);
      }
    } catch (err) {
      console.error('Erro ao salvar progresso:', err);
    }
  };

  const handleIniciarAtividade = async (
    atv: AtividadeOperacional,
    fotosAntesToSubmit: FotoAtividadeItem[] = [],
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    const exigencia = getExigenciaFoto(atv);
    const currentAntes = fotosAntesToSubmit.length > 0 ? fotosAntesToSubmit : getFotosAntes(atv);

    // Se exigir Antes & Depois e não tiver foto de ANTES ainda, abre a ficha guiada para fotografar primeiro
    if (exigencia === 'antes_e_depois' && currentAntes.length === 0) {
      openActivitySheet(atv);
      toast.info('Registre primeiro a foto de ANTES para iniciar o cronômetro.');
      return;
    }

    setActionLoadingId(atv.id);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/iniciar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          executorNome: operadorNome,
          fotosAntes: currentAntes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || 'Não foi possível iniciar o processo.');
        fetchAtividades(true);
        return;
      }
      toast.success('Processo iniciado! Cronômetro em andamento.');
      if (data.atividade) setSelectedSnapshot(data.atividade);
      await fetchAtividades(true);
      setSelectedAtvId(atv.id);
    } catch {
      toast.error('Erro de conexão ao iniciar processo.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handlePausarAtividade = async (atv: AtividadeOperacional) => {
    setActionLoadingId(atv.id);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/pausar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          executorNome: operadorNome,
          motivo: pauseMotivo,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || 'Não foi possível pausar.');
        return;
      }
      toast.info('Cronômetro pausado.');
      setShowPauseDrawer(false);
      if (data.atividade) setSelectedSnapshot(data.atividade);
      await fetchAtividades(true);
    } catch {
      toast.error('Erro de conexão ao pausar.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRetomarAtividade = async (atv: AtividadeOperacional, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActionLoadingId(atv.id);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/retomar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ executorNome: operadorNome }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || 'Não foi possível retomar.');
        return;
      }
      toast.success('Execução retomada!');
      if (data.atividade) setSelectedSnapshot(data.atividade);
      await fetchAtividades(true);
    } catch {
      toast.error('Erro de conexão ao retomar.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReabrirAtividade = async (atv: AtividadeOperacional) => {
    setActionLoadingId(atv.id);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/reabrir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ executorNome: operadorNome }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || 'Erro ao cancelar início.');
        return;
      }
      toast.info('Início cancelado. Processo devolvido para Pendente.');
      setConfirmCancelStart(false);
      closeActivitySheet();
      await fetchAtividades(true);
    } catch {
      toast.error('Erro de conexão ao cancelar início.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleToggleEtapa = async (atv: AtividadeOperacional, etapaId: string) => {
    const nextEtapas = (atv.etapas || []).map((et) =>
      et.id === etapaId
        ? {
            ...et,
            concluida: !et.concluida,
            concluidaEm: !et.concluida ? new Date().toISOString() : null,
            concluidaPor: !et.concluida ? operadorNome : null,
          }
        : et
    );
    await syncProgresso(atv, { etapas: nextEtapas });
  };

  const handleConfirmarConclusao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAtv) return;

    const exigencia = getExigenciaFoto(selectedAtv);
    if (exigencia === 'antes_e_depois' && fotosAntes.length === 0) {
      toast.error('Anexe pelo menos 1 foto de ANTES para concluir este processo.');
      return;
    }
    if (exigencia !== 'nenhuma' && fotosDepois.length === 0) {
      toast.error('Anexe pelo menos 1 foto de DEPOIS para concluir este processo.');
      return;
    }

    setIsSubmittingConcluir(true);
    try {
      const token = getAdminToken();
      const res = await fetch(
        `/api/atividades-operacionais/${encodeURIComponent(selectedAtv.id)}/concluir`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            executorNome: operadorNome,
            fotosAntes,
            fotosDepois,
            fotoConferenciaUrl: fotosDepois[0]?.url || null,
            observacaoExecucao: observacaoExecucao.trim() || null,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || 'Erro ao concluir processo.');
        return;
      }
      toast.success('Processo concluído e enviado para conferência!');
      closeActivitySheet();
      await fetchAtividades(true);
    } catch {
      toast.error('Erro de conexão ao concluir processo.');
    } finally {
      setIsSubmittingConcluir(false);
    }
  };

  const normOperador = normalizeName(operadorNome);

  // Processo ativo ou pausado do operador atual (para banner fixo no topo)
  const myActiveTask = useMemo(() => {
    return (
      atividades.find(
        (a) =>
          (a.status === 'em_andamento' || a.status === 'pausada') &&
          (!a.executadoPorNome || normalizeName(a.executadoPorNome) === normOperador)
      ) || null
    );
  }, [atividades, normOperador]);

  const scopedAtividades = useMemo(() => {
    if (scopeFilter === 'equipe') return atividades;
    return atividades.filter((a) => {
      const destNorm = normalizeName(a.funcionarioDestinoNome);
      const execNorm = normalizeName(a.executadoPorNome);
      if (execNorm && execNorm === normOperador) return true;
      if (destNorm && destNorm === normOperador) return true;
      if (!destNorm && (!execNorm || execNorm === normOperador)) return true;
      return false;
    });
  }, [atividades, scopeFilter, normOperador]);

  const totalCount = scopedAtividades.length;
  const pendentesCount = scopedAtividades.filter((a) => a.status === 'pendente').length;
  const emCursoCount = scopedAtividades.filter(
    (a) => a.status === 'em_andamento' || a.status === 'pausada'
  ).length;
  const concluidasCount = scopedAtividades.filter((a) => a.status === 'concluida').length;

  const filteredList = scopedAtividades.filter((a) => {
    if (statusFilter === 'todas') return true;
    if (statusFilter === 'em_curso') return a.status === 'em_andamento' || a.status === 'pausada';
    return a.status === statusFilter;
  });

  const getPrioridadeStyle = (p: string) => {
    switch (p) {
      case 'urgente':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'alta':
        return 'bg-amber-100 text-amber-900 border-amber-200';
      case 'baixa':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      default:
        return 'bg-sky-100 text-sky-900 border-sky-200';
    }
  };

  const getFrequenciaLabel = (freq: string) => {
    switch (freq) {
      case 'diaria':
        return 'Diária';
      case 'semanal':
        return 'Semanal';
      case 'quinzenal':
        return 'Quinzenal';
      case 'mensal':
        return 'Mensal';
      default:
        return 'Avulsa';
    }
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Seletor de Data Compacto caso não venha controlado do pai */}
      {!propSelectedDate && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleChangeDate(-1)}
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#186b77]" />
            <input
              type="date"
              value={activeDate}
              onChange={(e) => e.target.value && setInternalDate(e.target.value)}
              className="text-xs font-bold text-slate-900 bg-transparent focus:outline-none"
            />
            {activeDate !== getTodayYmd() && (
              <button
                type="button"
                onClick={() => setInternalDate(getTodayYmd())}
                className="px-2 py-0.5 text-[11px] font-bold bg-teal-50 text-[#186b77] rounded-md border border-teal-200 cursor-pointer"
              >
                Hoje
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleChangeDate(1)}
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Banner de Processo em Execução / Pausado Agora */}
      {myActiveTask && (() => {
        const sla = getSlaStatus(myActiveTask, nowMs);
        const isPaused = myActiveTask.status === 'pausada';
        const etapasProg = getEtapasProgress(myActiveTask.etapas);
        return (
          <div
            onClick={() => openActivitySheet(myActiveTask)}
            className={`rounded-2xl p-4 border cursor-pointer transition ${
              isPaused
                ? 'bg-orange-50 border-orange-300 text-orange-950'
                : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isPaused ? 'bg-orange-600' : 'bg-teal-400 animate-ping'
                    }`}
                  />
                  <span className={isPaused ? 'text-orange-800' : 'text-teal-300'}>
                    {isPaused ? `Pausada · ${myActiveTask.motivoPausa || 'Pausa'}` : 'Em Execução Agora'}
                  </span>
                </div>
                <h4 className="text-sm font-extrabold truncate mt-0.5">{myActiveTask.titulo}</h4>
                <div className={`text-[11px] mt-0.5 ${isPaused ? 'text-orange-800' : 'text-slate-300'}`}>
                  {etapasProg.total > 0 ? `${etapasProg.done}/${etapasProg.total} etapas · ` : ''}
                  {myActiveTask.tempoEstimadoMinutos
                    ? `Meta ${myActiveTask.tempoEstimadoMinutos} min`
                    : 'Cronômetro ativo'}
                </div>
              </div>

              <div className="text-right shrink-0">
                <div
                  className={`text-xl font-black font-mono tabular-nums ${
                    isPaused ? 'text-orange-950' : 'text-teal-300'
                  }`}
                >
                  {formatStopwatch(sla.netSeconds)}
                </div>
                <div className="flex items-center justify-end gap-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
                  {isPaused ? (
                    <button
                      type="button"
                      disabled={actionLoadingId === myActiveTask.id}
                      onClick={(e) => handleRetomarAtividade(myActiveTask, e)}
                      className="px-2.5 py-1 rounded-lg bg-[#186b77] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Retomar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openActivitySheet(myActiveTask)}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      Gerenciar / Concluir
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Alternador de Escopo: Minhas & Livres vs Toda a Equipe */}
      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-1.5">
        <button
          type="button"
          onClick={() => setScopeFilter('minhas')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            scopeFilter === 'minhas'
              ? 'bg-[#186b77] text-white'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          Minhas &amp; Livres
        </button>
        <button
          type="button"
          onClick={() => setScopeFilter('equipe')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            scopeFilter === 'equipe'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Toda a Equipe ({atividades.length})
        </button>
      </div>

      {/* Filtros de Status */}
      <div className="grid grid-cols-4 gap-2">
        {(
          [
            { id: 'todas', label: 'Todas', count: totalCount, activeClass: 'bg-slate-900 text-white border-slate-900' },
            { id: 'pendente', label: 'Pendentes', count: pendentesCount, activeClass: 'bg-amber-600 text-white border-amber-600' },
            { id: 'em_curso', label: 'Em Curso', count: emCursoCount, activeClass: 'bg-blue-600 text-white border-blue-600' },
            { id: 'concluida', label: 'Concluídas', count: concluidasCount, activeClass: 'bg-emerald-700 text-white border-emerald-700' },
          ] as const
        ).map((tab) => {
          const isActive = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`py-2.5 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                isActive ? tab.activeClass : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-black font-mono tabular-nums leading-none">{tab.count}</div>
              <div
                className={`text-[11px] font-semibold mt-1 truncate ${
                  isActive ? 'text-white' : 'text-slate-600'
                }`}
              >
                {tab.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* Lista de Processos */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : filteredList.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-900">Nenhum processo encontrado</h4>
          <p className="text-xs text-slate-600 max-w-xs mx-auto">
            {statusFilter === 'todas'
              ? 'Não há atividades programadas para esta data neste filtro.'
              : 'Nenhuma atividade neste status para a data selecionada.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredList.map((atv) => {
            const isMine =
              !atv.executadoPorNome || normalizeName(atv.executadoPorNome) === normOperador;
            const isAssignedToOther =
              Boolean(atv.funcionarioDestinoNome) &&
              normalizeName(atv.funcionarioDestinoNome) !== normOperador;
            const isLockedByOther =
              atv.status !== 'pendente' && Boolean(atv.executadoPorNome) && !isMine;

            const sla = getSlaStatus(atv, nowMs);
            const exigencia = getExigenciaFoto(atv);
            const etapasProg = getEtapasProgress(atv.etapas);
            const fAntes = getFotosAntes(atv);
            const fDepois = getFotosDepois(atv);

            return (
              <div
                key={atv.id}
                onClick={() => openActivitySheet(atv)}
                className={`bg-white rounded-2xl border transition-all overflow-hidden cursor-pointer ${
                  atv.validacaoStatus === 'refacao' && atv.status !== 'concluida'
                    ? 'border-rose-300'
                    : atv.status === 'concluida'
                    ? 'border-emerald-200 hover:border-emerald-300'
                    : atv.status === 'em_andamento'
                    ? 'border-blue-300 hover:border-blue-400'
                    : atv.status === 'pausada'
                    ? 'border-orange-300'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Banner de Refação solicitada */}
                {atv.validacaoStatus === 'refacao' && atv.status !== 'concluida' && atv.observacaoValidacao && (
                  <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-900">
                      <span className="font-extrabold">Refação solicitada: </span>
                      <span>{atv.observacaoValidacao}</span>
                    </div>
                  </div>
                )}

                <div className="p-4 space-y-3">
                  {/* Meta Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${getPrioridadeStyle(
                          atv.prioridade
                        )}`}
                      >
                        {atv.prioridade}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1">
                        <Repeat className="w-3 h-3" />
                        {getFrequenciaLabel(atv.frequenciaOrigem)}
                      </span>
                      {exigencia !== 'nenhuma' && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
                            exigencia === 'antes_e_depois'
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          <Camera className="w-3 h-3" />
                          {getExigenciaFotoLabel(exigencia)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {atv.tempoEstimadoMinutos && (
                        <span className="text-[11px] font-bold font-mono tabular-nums text-[#186b77] bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                          <Timer className="w-3 h-3" />
                          ~{atv.tempoEstimadoMinutos}m
                        </span>
                      )}
                      {atv.horarioLimite && (
                        <span
                          className={`text-[11px] font-bold font-mono tabular-nums px-2 py-0.5 rounded-md flex items-center gap-1 border ${
                            sla.isDeadlineOverdue
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          {atv.horarioLimite}
                        </span>
                      )}
                      <span className="text-xs font-bold text-[#186b77] inline-flex items-center gap-0.5">
                        Abrir
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>

                  {/* Título e Descrição */}
                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug">{atv.titulo}</h3>
                    {atv.descricao && (
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                        {atv.descricao}
                      </p>
                    )}
                  </div>

                  {/* Etapas progress bar */}
                  {etapasProg.total > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <ListChecks className="w-3.5 h-3.5 text-[#186b77]" />
                          Etapas do processo
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          {etapasProg.done}/{etapasProg.total}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#186b77] transition-all"
                          style={{ width: `${etapasProg.pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Badges Local / Embarcação / Designação */}
                  {(atv.embarcacaoNome || atv.setorLocal || atv.funcionarioDestinoNome) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {atv.embarcacaoNome && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-50 text-cyan-900 border border-cyan-200 font-semibold">
                          <Ship className="w-3.5 h-3.5" />
                          {atv.embarcacaoNome}
                        </span>
                      )}
                      {atv.setorLocal && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-semibold">
                          <MapPin className="w-3.5 h-3.5 text-slate-600" />
                          {atv.setorLocal}
                        </span>
                      )}
                      {atv.funcionarioDestinoNome && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-900 border border-purple-200 font-semibold">
                          <User className="w-3.5 h-3.5" />
                          {atv.funcionarioDestinoNome}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Em andamento / Pausada */}
                  {(atv.status === 'em_andamento' || atv.status === 'pausada') && (
                    <div
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        atv.status === 'pausada'
                          ? 'bg-orange-50 border-orange-200'
                          : 'bg-blue-50 border-blue-200'
                      }`}
                    >
                      <div>
                        <div
                          className={`text-xs font-bold flex items-center gap-1.5 ${
                            atv.status === 'pausada' ? 'text-orange-950' : 'text-blue-950'
                          }`}
                        >
                          {atv.status === 'pausada' ? (
                            <Pause className="w-3.5 h-3.5 text-orange-700" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping" />
                          )}
                          {atv.status === 'pausada'
                            ? `Pausada (${atv.motivoPausa || 'Pausa'})`
                            : `Em execução por ${atv.executadoPorNome}`}
                        </div>
                        <div
                          className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                            atv.status === 'pausada' ? 'text-orange-800' : 'text-blue-800'
                          }`}
                        >
                          Início: {formatTimeTimestamp(atv.iniciadoEm)}
                        </div>
                      </div>
                      <div className="text-right">
                        <span
                          className={`text-base font-black font-mono tabular-nums block ${
                            atv.status === 'pausada' ? 'text-orange-950' : 'text-blue-950'
                          }`}
                        >
                          {formatStopwatch(sla.netSeconds)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            atv.status === 'pausada' ? 'text-orange-800' : 'text-blue-800'
                          }`}
                        >
                          líquidos
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Concluída */}
                  {atv.status === 'concluida' && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span className="truncate">Concluída por {atv.executadoPorNome}</span>
                        </div>
                        <div className="text-[11px] text-emerald-800 font-mono tabular-nums mt-0.5">
                          {formatShortTime(atv.iniciadoEm)} → {formatShortTime(atv.concluidoEm)} (
                          {formatDuration(atv.duracaoSegundos)})
                        </div>
                        <div className="text-[10px] font-bold mt-1">
                          {atv.validacaoStatus === 'aprovada' ? (
                            <span className="text-emerald-800 inline-flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              Aprovada por {atv.validadoPor || 'Gestor'}
                            </span>
                          ) : (
                            <span className="text-amber-800">Aguardando conferência do gestor</span>
                          )}
                        </div>
                      </div>
                      {(fAntes[0] || fDepois[0]) && (
                        <div className="flex items-center gap-1 shrink-0">
                          {fAntes[0] && (
                            <img
                              src={fAntes[0].url}
                              alt="Antes"
                              className="w-11 h-11 rounded-lg object-cover border border-amber-300"
                            />
                          )}
                          {fDepois[0] && (
                            <img
                              src={fDepois[0].url}
                              alt="Depois"
                              className="w-11 h-11 rounded-lg object-cover border border-emerald-300"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Primary Action Row */}
                  <div className="pt-1" onClick={(e) => e.stopPropagation()}>
                    {atv.status === 'pendente' && (
                      <>
                        {isAssignedToOther ? (
                          <div className="w-full py-2.5 px-3 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center gap-2">
                            <Lock className="w-4 h-4" />
                            Direcionada para {atv.funcionarioDestinoNome}
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={actionLoadingId === atv.id}
                            onClick={(e) => handleIniciarAtividade(atv, [], e)}
                            className="w-full py-3 px-4 rounded-xl bg-[#186b77] hover:bg-[#135660] active:scale-[0.99] text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                          >
                            {actionLoadingId === atv.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : exigencia === 'antes_e_depois' && fAntes.length === 0 ? (
                              <Camera className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 fill-current" />
                            )}
                            {exigencia === 'antes_e_depois' && fAntes.length === 0
                              ? 'Foto Antes & Iniciar'
                              : 'Iniciar Processo'}
                          </button>
                        )}
                      </>
                    )}

                    {(atv.status === 'em_andamento' || atv.status === 'pausada') && (
                      <>
                        {isLockedByOther ? (
                          <div className="w-full py-2.5 px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-center gap-2">
                            <Lock className="w-4 h-4 shrink-0" />
                            Em execução por {atv.executadoPorNome}
                          </div>
                        ) : (
                          <div className="grid grid-cols-3 gap-2">
                            {atv.status === 'em_andamento' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  openActivitySheet(atv);
                                  setShowPauseDrawer(true);
                                }}
                                className="py-3 px-3 rounded-xl border border-orange-300 bg-orange-50 text-orange-900 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Pause className="w-4 h-4" />
                                Pausar
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={actionLoadingId === atv.id}
                                onClick={(e) => handleRetomarAtividade(atv, e)}
                                className="py-3 px-3 rounded-xl bg-[#186b77] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Play className="w-4 h-4 fill-current" />
                                Retomar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openActivitySheet(atv)}
                              className="col-span-2 py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <Camera className="w-4 h-4" />
                              Etapas, Fotos &amp; Concluir
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FICHA MOBILE (BOTTOM SHEET) DE EXECUÇÃO E CONFERÊNCIA */}
      {selectedAtv && (
        <div
          onClick={closeActivitySheet}
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
          >
            {/* Header da Ficha */}
            <div className="px-5 py-4 border-b border-slate-200 bg-white flex items-start justify-between gap-3 shrink-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${getPrioridadeStyle(
                      selectedAtv.prioridade
                    )}`}
                  >
                    {selectedAtv.prioridade}
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    {getFrequenciaLabel(selectedAtv.frequenciaOrigem)}
                  </span>
                  {selectedAtv.status === 'pendente' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900">
                      Pendente
                    </span>
                  )}
                  {selectedAtv.status === 'em_andamento' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-100 text-blue-900">
                      Em Execução
                    </span>
                  )}
                  {selectedAtv.status === 'pausada' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-orange-100 text-orange-900">
                      Pausada
                    </span>
                  )}
                  {selectedAtv.status === 'concluida' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-900">
                      Concluída
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-extrabold text-slate-900 leading-snug">
                  {selectedAtv.titulo}
                </h3>
              </div>

              <button
                type="button"
                onClick={closeActivitySheet}
                aria-label="Fechar ficha"
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Corpo da Ficha */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Motivo de Refação (se houver) */}
              {selectedAtv.validacaoStatus === 'refacao' &&
                selectedAtv.status !== 'concluida' &&
                selectedAtv.observacaoValidacao && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-900">
                      <div className="font-extrabold">
                        Refação solicitada por {selectedAtv.validadoPor || 'Gestor'}
                      </div>
                      <p className="mt-0.5">{selectedAtv.observacaoValidacao}</p>
                    </div>
                  </div>
                )}

              {/* Descrição e Localização */}
              {(selectedAtv.descricao ||
                selectedAtv.setorLocal ||
                selectedAtv.embarcacaoNome ||
                selectedAtv.horarioLimite) && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  {selectedAtv.descricao && (
                    <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">
                      {selectedAtv.descricao}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {selectedAtv.embarcacaoNome && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold">
                        <Ship className="w-3.5 h-3.5 text-[#186b77]" />
                        {selectedAtv.embarcacaoNome}
                      </span>
                    )}
                    {selectedAtv.setorLocal && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold">
                        <MapPin className="w-3.5 h-3.5 text-slate-600" />
                        {selectedAtv.setorLocal}
                      </span>
                    )}
                    {selectedAtv.horarioLimite && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-mono tabular-nums font-semibold">
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        Limite: {selectedAtv.horarioLimite}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Painel de Cronometragem */}
              {(() => {
                const sla = getSlaStatus(selectedAtv, nowMs);
                const pausedSec = getTotalPausedSeconds(selectedAtv, nowMs);
                const barPct = sla.pctUsed != null ? Math.min(100, sla.pctUsed) : 0;
                return (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Timer className="w-4 h-4 text-teal-400" />
                        <span className="text-xs font-bold">
                          {selectedAtv.status === 'em_andamento'
                            ? 'Tempo Líquido em Execução'
                            : selectedAtv.status === 'pausada'
                            ? 'Cronômetro Pausado'
                            : selectedAtv.status === 'concluida'
                            ? 'Tempo Líquido Total'
                            : 'Aguardando Início'}
                        </span>
                      </div>
                      <span className="text-lg font-black font-mono tabular-nums text-teal-300">
                        {selectedAtv.status === 'em_andamento' || selectedAtv.status === 'pausada'
                          ? formatStopwatch(sla.netSeconds)
                          : selectedAtv.status === 'concluida'
                          ? formatDuration(selectedAtv.duracaoSegundos)
                          : '00:00'}
                      </span>
                    </div>

                    {selectedAtv.tempoEstimadoMinutos && (
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold">
                          <span className="text-slate-600">
                            Meta: <strong className="font-mono tabular-nums">{selectedAtv.tempoEstimadoMinutos}m</strong>
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-800">
                            {sla.pctUsed != null ? `${sla.pctUsed}%` : '0%'}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              sla.state === 'excedido'
                                ? 'bg-rose-600'
                                : sla.state === 'atencao'
                                ? 'bg-amber-500'
                                : 'bg-emerald-600'
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 divide-x divide-slate-200 bg-white text-center">
                      <div className="p-2.5">
                        <span className="text-[11px] font-semibold text-slate-500 block">Início</span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5 block">
                          {formatShortTime(selectedAtv.iniciadoEm)}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <span className="text-[11px] font-semibold text-slate-500 block">Pausado</span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5 block">
                          {pausedSec > 0 ? formatDuration(pausedSec) : '0s'}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <span className="text-[11px] font-semibold text-slate-500 block">Responsável</span>
                        <span className="text-xs font-bold text-slate-900 mt-0.5 block truncate">
                          {selectedAtv.executadoPorNome || operadorNome}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Seletor de Motivo de Pausa */}
              {selectedAtv.status === 'em_andamento' && showPauseDrawer && (
                <div className="p-3.5 rounded-xl bg-orange-50 border border-orange-200 space-y-2.5">
                  <div className="text-xs font-extrabold text-orange-950">
                    Por que você está pausando este processo?
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MOTIVOS_PAUSA_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPauseMotivo(m)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          pauseMotivo === m
                            ? 'bg-orange-700 text-white border-orange-700'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowPauseDrawer(false)}
                      className="px-3 py-2 rounded-lg text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      disabled={actionLoadingId === selectedAtv.id}
                      onClick={() => handlePausarAtividade(selectedAtv)}
                      className="px-4 py-2 rounded-lg bg-orange-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Confirmar Pausa
                    </button>
                  </div>
                </div>
              )}

              {/* FLUXO PENDENTE: Se exigir Antes & Depois, captura foto ANTES antes de iniciar */}
              {selectedAtv.status === 'pendente' && (
                <div className="space-y-3">
                  {getExigenciaFoto(selectedAtv) === 'antes_e_depois' && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                        Passo 1: Tire a foto de <strong>ANTES</strong> para registrar o estado inicial e liberar o cronômetro.
                      </div>
                      <AtividadePhotoCaptureGrid
                        phase="antes"
                        title="1. Foto de ANTES (Estado Inicial)"
                        required={true}
                        photos={fotosAntes}
                        actorName={operadorNome}
                        captureCamera={true}
                        onChange={(next) => {
                          setFotosAntes(next);
                          void syncProgresso(selectedAtv, { fotosAntes: next });
                        }}
                        onZoom={(url, label) => setZoomPhoto({ url, label })}
                      />
                    </div>
                  )}

                  {Array.isArray(selectedAtv.etapas) && selectedAtv.etapas.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <ListChecks className="w-4 h-4 text-[#186b77]" />
                        Etapas previstas ({selectedAtv.etapas.length}):
                      </div>
                      <ul className="space-y-1 text-xs text-slate-600 pl-1">
                        {selectedAtv.etapas.map((et, idx) => (
                          <li key={et.id}>
                            <span className="font-mono tabular-nums text-slate-400 mr-1.5">{idx + 1}.</span>
                            {et.titulo}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* FLUXO EM ANDAMENTO / PAUSADA PELO OPERADOR ATUAL */}
              {(selectedAtv.status === 'em_andamento' || selectedAtv.status === 'pausada') &&
                (!selectedAtv.executadoPorNome ||
                  normalizeName(selectedAtv.executadoPorNome) === normOperador) && (
                  <form id="concluir-atv-form" onSubmit={handleConfirmarConclusao} className="space-y-4">
                    {/* Etapas interativas */}
                    {Array.isArray(selectedAtv.etapas) && selectedAtv.etapas.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                            <ListChecks className="w-4 h-4 text-[#186b77]" />
                            Etapas do Processo
                          </span>
                          <span className="text-xs font-mono tabular-nums font-bold text-[#186b77]">
                            {getEtapasProgress(selectedAtv.etapas).done}/{selectedAtv.etapas.length}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {selectedAtv.etapas.map((et) => (
                            <button
                              key={et.id}
                              type="button"
                              onClick={() => handleToggleEtapa(selectedAtv, et.id)}
                              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                                et.concluida
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-[#186b77]'
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <span
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    et.concluida
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white border-slate-300'
                                  }`}
                                >
                                  {et.concluida && <Check className="w-3.5 h-3.5" />}
                                </span>
                                <span className={et.concluida ? 'line-through opacity-80 font-medium' : 'font-semibold'}>
                                  {et.titulo}
                                </span>
                              </span>
                              {et.concluidaEm && (
                                <span className="text-[10px] font-mono tabular-nums text-emerald-800">
                                  {formatShortTime(et.concluidaEm)}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Fotos ANTES */}
                    <AtividadePhotoCaptureGrid
                      phase="antes"
                      title="Fotos de ANTES"
                      required={getExigenciaFoto(selectedAtv) === 'antes_e_depois'}
                      photos={fotosAntes}
                      actorName={operadorNome}
                      captureCamera={true}
                      onChange={(next) => {
                        setFotosAntes(next);
                        void syncProgresso(selectedAtv, { fotosAntes: next });
                      }}
                      onZoom={(url, label) => setZoomPhoto({ url, label })}
                    />

                    {/* Fotos DEPOIS */}
                    <AtividadePhotoCaptureGrid
                      phase="depois"
                      title="Fotos de DEPOIS (Resultado Final)"
                      required={getExigenciaFoto(selectedAtv) !== 'nenhuma'}
                      photos={fotosDepois}
                      actorName={operadorNome}
                      captureCamera={true}
                      onChange={(next) => {
                        setFotosDepois(next);
                        void syncProgresso(selectedAtv, { fotosDepois: next });
                      }}
                      onZoom={(url, label) => setZoomPhoto({ url, label })}
                    />

                    {/* Observações */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-600" />
                        Observações da Execução (Opcional)
                      </label>
                      <textarea
                        rows={2}
                        value={observacaoExecucao}
                        onChange={(e) => setObservacaoExecucao(e.target.value)}
                        placeholder="Informe se houve alguma ocorrência ou observação..."
                        className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#186b77] focus:bg-white"
                      />
                    </div>
                  </form>
                )}

              {/* CONCLUÍDA */}
              {selectedAtv.status === 'concluida' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                    <span className="font-bold text-emerald-900 inline-flex items-center gap-1.5">
                      {selectedAtv.validacaoStatus === 'aprovada' ? (
                        <>
                          <ShieldCheck className="w-4 h-4 text-emerald-700" />
                          Aprovada por {selectedAtv.validadoPor || 'Gestor'}
                        </>
                      ) : (
                        <>
                          <Clock className="w-4 h-4 text-amber-700" />
                          Aguardando conferência da gerência
                        </>
                      )}
                    </span>
                  </div>

                  <BeforeAfterCompare
                    fotosAntes={fotosAntes}
                    fotosDepois={fotosDepois}
                    compact={true}
                    onZoomImage={(url, label) => setZoomPhoto({ url, label })}
                  />

                  {selectedAtv.observacaoExecucao && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <span className="text-xs font-bold text-slate-800 block">Observação registrada</span>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {selectedAtv.observacaoExecucao}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Rodapé de Ações */}
            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
              {selectedAtv.status === 'pendente' && (
                <div className="flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={closeActivitySheet}
                    className="px-4 py-3 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="button"
                    disabled={
                      actionLoadingId === selectedAtv.id ||
                      (Boolean(selectedAtv.funcionarioDestinoNome) &&
                        normalizeName(selectedAtv.funcionarioDestinoNome) !== normOperador) ||
                      (getExigenciaFoto(selectedAtv) === 'antes_e_depois' && fotosAntes.length === 0)
                    }
                    onClick={() => handleIniciarAtividade(selectedAtv, fotosAntes)}
                    className="flex-1 py-3 px-4 rounded-xl bg-[#186b77] hover:bg-[#135660] text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {actionLoadingId === selectedAtv.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    {getExigenciaFoto(selectedAtv) === 'antes_e_depois' && fotosAntes.length === 0
                      ? 'Anexe a foto ANTES acima'
                      : 'Iniciar Cronômetro Agora'}
                  </button>
                </div>
              )}

              {(selectedAtv.status === 'em_andamento' || selectedAtv.status === 'pausada') && (
                <>
                  {!selectedAtv.executadoPorNome ||
                  normalizeName(selectedAtv.executadoPorNome) === normOperador ? (
                    confirmCancelStart ? (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50 border border-amber-200">
                        <span className="text-xs font-bold text-amber-950 pl-1">
                          Cancelar início e zerar tempo?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmCancelStart(false)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            Não
                          </button>
                          <button
                            type="button"
                            disabled={actionLoadingId === selectedAtv.id}
                            onClick={() => handleReabrirAtividade(selectedAtv)}
                            className="px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Sim, zerar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmCancelStart(true)}
                          className="px-3 py-3 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Zerar
                        </button>

                        {selectedAtv.status === 'em_andamento' ? (
                          <button
                            type="button"
                            onClick={() => setShowPauseDrawer((v) => !v)}
                            className="px-3.5 py-3 rounded-xl border border-orange-300 bg-orange-50 text-xs font-bold text-orange-900 flex items-center gap-1 cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            Pausar
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actionLoadingId === selectedAtv.id}
                            onClick={(e) => handleRetomarAtividade(selectedAtv, e)}
                            className="px-3.5 py-3 rounded-xl bg-[#186b77] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Retomar
                          </button>
                        )}

                        <button
                          type="submit"
                          form="concluir-atv-form"
                          disabled={
                            isSubmittingConcluir ||
                            (getExigenciaFoto(selectedAtv) === 'antes_e_depois' &&
                              (fotosAntes.length === 0 || fotosDepois.length === 0)) ||
                            (getExigenciaFoto(selectedAtv) === 'depois' && fotosDepois.length === 0)
                          }
                          className="flex-1 py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isSubmittingConcluir ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          Concluir
                        </button>
                      </div>
                    )
                  ) : (
                    <div className="w-full py-2.5 px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-center gap-2">
                      <Lock className="w-4 h-4" />
                      Em execução por {selectedAtv.executadoPorNome}
                    </div>
                  )}
                </>
              )}

              {selectedAtv.status === 'concluida' && (
                <button
                  type="button"
                  onClick={closeActivitySheet}
                  className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Fechar Detalhes
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Zoom da Foto */}
      {zoomPhoto && (
        <div
          onClick={() => setZoomPhoto(null)}
          className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="relative w-full max-w-2xl h-[82vh] flex flex-col">
            <div className="flex items-center justify-between text-white pb-3">
              <span className="text-xs font-bold">{zoomPhoto.label || 'Foto'}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <ZoomableImage
                src={zoomPhoto.url}
                alt={zoomPhoto.label || 'Evidência'}
                className="max-h-full max-w-full rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AtividadesOperacionaisTab;
