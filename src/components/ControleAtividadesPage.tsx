import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Calendar,
  Clock,
  Camera,
  CheckCircle2,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Edit2,
  Repeat,
  User,
  Ship,
  MapPin,
  Search,
  X,
  Check,
  Loader2,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Anchor,
  Wrench,
  Power,
  Timer,
  FileText,
  ArrowUpRight,
  BarChart3,
  LayoutGrid,
  List as ListIcon,
  Copy,
  ShieldCheck,
  AlertTriangle,
  History,
  ListChecks,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  AtividadeOperacional,
  AtividadeProgramada,
  ClasseFuncionarioAtividade,
  EtapaAtividadeItem,
  ExigenciaFotoAtividade,
  FrequenciaAtividadeOperacional,
  FotoAtividadeItem,
  PrioridadeAtividadeOperacional,
  Funcionario,
  Embarcacao,
} from '../types';
import { boatDB, funcionarioDB, getAdminToken } from '../db';
import { getBoatCode } from '../utils/boatUtils';
import {
  MOTIVOS_PAUSA_PRESETS,
  PROCESS_PRESETS,
  ProcessPreset,
  formatDateBR,
  formatDuration,
  formatShortTime,
  formatStopwatch,
  formatTimeTimestamp,
  formatWeekdayDateBR,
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
} from '../utils/atividadesUtils';
import { BeforeAfterCompare } from './atividades/BeforeAfterCompare';
import { AtividadePhotoCaptureGrid } from './atividades/AtividadePhotoCaptureGrid';
import { AtividadesIndicadoresView } from './atividades/AtividadesIndicadoresView';
import { ZoomableImage } from './ZoomableImage';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
  useConfirm,
} from './ui';

const DIAS_SEMANA = [
  { id: 1, short: 'Seg', full: 'Segunda' },
  { id: 2, short: 'Ter', full: 'Terça' },
  { id: 3, short: 'Qua', full: 'Quarta' },
  { id: 4, short: 'Qui', full: 'Quinta' },
  { id: 5, short: 'Sex', full: 'Sexta' },
  { id: 6, short: 'Sáb', full: 'Sábado' },
  { id: 0, short: 'Dom', full: 'Domingo' },
];

const SETORES_SUGERIDOS = [
  'Píer Principal',
  'Galpão Seco / Hangar',
  'Guarita / Recepção',
  'Banheiros & Vestiários',
  'Posto de Combustível',
  'Área de Convivência / Gourmet',
  'Pátio Externo / Estacionamento',
  'Embarcação',
];

const TEMPO_PRESETS = [15, 30, 45, 60, 90, 120];

type ViewMode = 'execucao' | 'recorrencias' | 'indicadores';
type StatusFilter =
  | 'todas'
  | 'pendente'
  | 'em_andamento'
  | 'pausada'
  | 'concluida'
  | 'aguardando_conferencia'
  | 'aprovada'
  | 'refacao';

export default function ControleAtividadesPage() {
  const todayStr = getTodayYmd();
  const { confirm, ConfirmDialogElement } = useConfirm();

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [viewMode, setViewMode] = useState<ViewMode>('execucao');
  const [layoutMode, setLayoutMode] = useState<'tabela' | 'cards'>('tabela');

  const [atividades, setAtividades] = useState<AtividadeOperacional[]>([]);
  const [programacoes, setProgramacoes] = useState<AtividadeProgramada[]>([]);
  const [colaboradores, setColaboradores] = useState<Funcionario[]>([]);
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Filters
  const [classeFilter, setClasseFilter] = useState<'todas' | ClasseFuncionarioAtividade>('todas');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todas');
  const [funcionarioFilter, setFuncionarioFilter] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modal Create / Edit
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingModo, setEditingModo] = useState<'avulsa' | 'programacao'>('avulsa');

  // Form states
  const [titulo, setTitulo] = useState<string>('');
  const [descricao, setDescricao] = useState<string>('');
  const [classeDestino, setClasseDestino] = useState<ClasseFuncionarioAtividade>('marinheiro');
  const [funcionarioDestinoId, setFuncionarioDestinoId] = useState<string>('');
  const [embarcacaoId, setEmbarcacaoId] = useState<string>('');
  const [setorLocal, setSetorLocal] = useState<string>('');
  const [prioridade, setPrioridade] = useState<PrioridadeAtividadeOperacional>('normal');
  const [frequencia, setFrequencia] = useState<FrequenciaAtividadeOperacional>('avulsa');
  const [diasSemana, setDiasSemana] = useState<number[]>([1, 3, 5]);
  const [diaMes, setDiaMes] = useState<number>(1);
  const [dataProgramada, setDataProgramada] = useState<string>(todayStr);
  const [horarioLimite, setHorarioLimite] = useState<string>('');
  const [tempoEstimadoMinutos, setTempoEstimadoMinutos] = useState<string>('30');
  const [exigenciaFoto, setExigenciaFoto] = useState<ExigenciaFotoAtividade>('antes_e_depois');
  const [etapasForm, setEtapasForm] = useState<string[]>([]);
  const [novaEtapaInput, setNovaEtapaInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Slide-over Inspection & Validation Drawer
  const [inspectAtvId, setInspectAtvId] = useState<string | null>(null);
  const [inspectSnapshot, setInspectSnapshot] = useState<AtividadeOperacional | null>(null);
  const [inspectFotosAntes, setInspectFotosAntes] = useState<FotoAtividadeItem[]>([]);
  const [inspectFotosDepois, setInspectFotosDepois] = useState<FotoAtividadeItem[]>([]);
  const [inspectObservacao, setInspectObservacao] = useState<string>('');
  const [inspectExecutorOverride, setInspectExecutorOverride] = useState<string>('');
  const [showPausePicker, setShowPausePicker] = useState<boolean>(false);
  const [pauseMotivo, setPauseMotivo] = useState<string>(MOTIVOS_PAUSA_PRESETS[0]);
  const [showRefacaoBox, setShowRefacaoBox] = useState<boolean>(false);
  const [refacaoMotivo, setRefacaoMotivo] = useState<string>('');
  const [showTimeline, setShowTimeline] = useState<boolean>(false);
  const [isActionLoading, setIsActionLoading] = useState<boolean>(false);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; label?: string } | null>(null);

  const inspectAtv = useMemo(() => {
    if (!inspectAtvId) return null;
    return atividades.find((a) => a.id === inspectAtvId) || inspectSnapshot;
  }, [inspectAtvId, atividades, inspectSnapshot]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const gestorNome =
    localStorage.getItem('admin_name') || localStorage.getItem('admin_username') || 'Gestor';

  const loadAuxData = useCallback(async () => {
    setBoats(boatDB.getAll());
    setColaboradores(funcionarioDB.getAll());
    try {
      const token = getAdminToken();
      const res = await fetch('/api/funcionarios', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) setColaboradores(list);
      }
    } catch {}
  }, []);

  const fetchAtividades = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const token = getAdminToken();
        const res = await fetch(
          `/api/atividades-operacionais?data=${encodeURIComponent(selectedDate)}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.atividades)) setAtividades(data.atividades);
          if (Array.isArray(data.programacoes)) setProgramacoes(data.programacoes);
        }
      } catch (err) {
        console.error('Erro ao buscar controle de atividades:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedDate]
  );

  useEffect(() => {
    loadAuxData();
  }, [loadAuxData]);

  useEffect(() => {
    fetchAtividades(false);
  }, [fetchAtividades]);

  useEffect(() => {
    const token = getAdminToken();
    const socket = io('/', { path: '/socket.io', auth: { token } });
    const onUpdate = () => fetchAtividades(true);
    socket.on('atividades_operacionais_update', onUpdate);
    return () => {
      socket.off('atividades_operacionais_update', onUpdate);
      socket.disconnect();
    };
  }, [fetchAtividades]);

  // Sync drawer local state when target changes
  useEffect(() => {
    if (!inspectAtv) return;
    setInspectFotosAntes(getFotosAntes(inspectAtv));
    setInspectFotosDepois(getFotosDepois(inspectAtv));
    setInspectObservacao(inspectAtv.observacaoExecucao || '');
    setInspectExecutorOverride(inspectAtv.funcionarioDestinoNome || inspectAtv.executadoPorNome || '');
  }, [inspectAtv?.id, inspectAtv?.updatedAt]);

  const openInspectModal = (atv: AtividadeOperacional) => {
    setInspectAtvId(atv.id);
    setInspectSnapshot(atv);
    setInspectFotosAntes(getFotosAntes(atv));
    setInspectFotosDepois(getFotosDepois(atv));
    setInspectObservacao(atv.observacaoExecucao || '');
    setInspectExecutorOverride(atv.funcionarioDestinoNome || atv.executadoPorNome || '');
    setShowPausePicker(false);
    setShowRefacaoBox(false);
    setRefacaoMotivo('');
    setShowTimeline(false);
  };

  const closeInspectModal = () => {
    setInspectAtvId(null);
    setInspectSnapshot(null);
  };

  const applyProcessPreset = (preset: ProcessPreset) => {
    setTitulo(preset.titulo);
    setDescricao(preset.descricao);
    setClasseDestino(preset.classeDestino);
    setSetorLocal(preset.setorLocal);
    setTempoEstimadoMinutos(String(preset.tempoEstimadoMinutos));
    setExigenciaFoto(preset.exigenciaFoto);
    setEtapasForm([...preset.etapasPadrao]);
  };

  const handleOpenNewModal = (defaultFreq: FrequenciaAtividadeOperacional = 'avulsa') => {
    setEditingId(null);
    setEditingModo(defaultFreq === 'avulsa' ? 'avulsa' : 'programacao');
    setTitulo('');
    setDescricao('');
    setClasseDestino('marinheiro');
    setFuncionarioDestinoId('');
    setEmbarcacaoId('');
    setSetorLocal('');
    setPrioridade('normal');
    setFrequencia(defaultFreq);
    setDiasSemana([1, 3, 5]);
    setDiaMes(new Date().getDate());
    setDataProgramada(selectedDate);
    setHorarioLimite('');
    setTempoEstimadoMinutos('30');
    setExigenciaFoto('antes_e_depois');
    setEtapasForm([]);
    setNovaEtapaInput('');
    setIsModalOpen(true);
  };

  const handleDuplicateAtividade = (atv: AtividadeOperacional, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingId(null);
    setEditingModo('avulsa');
    setTitulo(atv.titulo);
    setDescricao(atv.descricao || '');
    setClasseDestino(atv.classeDestino);
    setFuncionarioDestinoId(atv.funcionarioDestinoId || '');
    setEmbarcacaoId(atv.embarcacaoId || '');
    setSetorLocal(atv.setorLocal || '');
    setPrioridade(atv.prioridade);
    setFrequencia('avulsa');
    setDataProgramada(selectedDate);
    setHorarioLimite(atv.horarioLimite || '');
    setTempoEstimadoMinutos(atv.tempoEstimadoMinutos ? String(atv.tempoEstimadoMinutos) : '30');
    setExigenciaFoto(getExigenciaFoto(atv));
    setEtapasForm((atv.etapas || []).map((et) => et.titulo));
    setNovaEtapaInput('');
    setIsModalOpen(true);
  };

  const handleOpenEditAtividade = (atv: AtividadeOperacional, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    closeInspectModal();
    setEditingId(atv.id);
    setEditingModo('avulsa');
    setTitulo(atv.titulo);
    setDescricao(atv.descricao || '');
    setClasseDestino(atv.classeDestino);
    setFuncionarioDestinoId(atv.funcionarioDestinoId || '');
    setEmbarcacaoId(atv.embarcacaoId || '');
    setSetorLocal(atv.setorLocal || '');
    setPrioridade(atv.prioridade);
    setFrequencia('avulsa');
    setDataProgramada(atv.dataProgramada);
    setHorarioLimite(atv.horarioLimite || '');
    setTempoEstimadoMinutos(atv.tempoEstimadoMinutos ? String(atv.tempoEstimadoMinutos) : '');
    setExigenciaFoto(getExigenciaFoto(atv));
    setEtapasForm((atv.etapas || []).map((et) => et.titulo));
    setNovaEtapaInput('');
    setIsModalOpen(true);
  };

  const handleOpenEditProgramacao = (prog: AtividadeProgramada) => {
    setEditingId(prog.id);
    setEditingModo('programacao');
    setTitulo(prog.titulo);
    setDescricao(prog.descricao || '');
    setClasseDestino(prog.classeDestino);
    setFuncionarioDestinoId(prog.funcionarioDestinoId || '');
    setEmbarcacaoId(prog.embarcacaoId || '');
    setSetorLocal(prog.setorLocal || '');
    setPrioridade(prog.prioridade);
    setFrequencia(prog.frequencia);
    setDiasSemana(Array.isArray(prog.diasSemana) && prog.diasSemana.length > 0 ? prog.diasSemana : [1]);
    setDiaMes(prog.diaMes || 1);
    setDataProgramada(prog.dataInicio || selectedDate);
    setHorarioLimite(prog.horarioLimite || '');
    setTempoEstimadoMinutos(prog.tempoEstimadoMinutos ? String(prog.tempoEstimadoMinutos) : '');
    setExigenciaFoto(getExigenciaFoto(prog));
    setEtapasForm(Array.isArray(prog.etapasPadrao) ? [...prog.etapasPadrao] : []);
    setNovaEtapaInput('');
    setIsModalOpen(true);
  };

  const toggleDiaSemana = (dow: number) => {
    setDiasSemana((prev) =>
      prev.includes(dow)
        ? prev.length > 1
          ? prev.filter((d) => d !== dow)
          : prev
        : [...prev, dow].sort()
    );
  };

  const handleAddEtapaForm = () => {
    const clean = novaEtapaInput.trim();
    if (!clean) return;
    setEtapasForm((prev) => [...prev, clean]);
    setNovaEtapaInput('');
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) {
      toast.error('Informe o título da atividade.');
      return;
    }

    setIsSaving(true);
    try {
      const token = getAdminToken();
      const matchedColab = colaboradores.find((c) => c.id === funcionarioDestinoId);
      const matchedBoat = boats.find((b) => b.id === embarcacaoId);

      const isProgramacao = frequencia !== 'avulsa';
      const cleanEtapas = etapasForm.map((s) => s.trim()).filter(Boolean);
      const payload = {
        modo: isProgramacao ? 'programacao' : 'avulsa',
        data: {
          id: editingId || undefined,
          titulo: titulo.trim(),
          descricao: descricao.trim() || null,
          classeDestino,
          funcionarioDestinoId: matchedColab ? matchedColab.id : null,
          funcionarioDestinoNome: matchedColab ? matchedColab.nome : null,
          embarcacaoId: matchedBoat ? matchedBoat.id : null,
          embarcacaoNome: matchedBoat ? matchedBoat.nome : null,
          setorLocal: setorLocal.trim() || null,
          prioridade,
          frequencia: isProgramacao ? frequencia : undefined,
          frequenciaOrigem: !isProgramacao ? 'avulsa' : frequencia,
          diasSemana: frequencia === 'semanal' ? diasSemana : [],
          diaMes: frequencia === 'mensal' ? Number(diaMes) || 1 : null,
          dataInicio: dataProgramada,
          dataProgramada: dataProgramada,
          dataReferencia: selectedDate,
          horarioLimite: horarioLimite || null,
          tempoEstimadoMinutos: tempoEstimadoMinutos ? Number(tempoEstimadoMinutos) : null,
          fotoObrigatoria: exigenciaFoto !== 'nenhuma',
          exigenciaFoto,
          etapasPadrao: isProgramacao ? cleanEtapas : undefined,
          etapas: !isProgramacao ? cleanEtapas : undefined,
          ativo: true,
        },
      };

      const res = await fetch('/api/atividades-operacionais/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        toast.success(
          isProgramacao
            ? 'Rotina recorrente salva com sucesso!'
            : editingId
            ? 'Processo atualizado com sucesso!'
            : 'Processo criado e enviado para a equipe!'
        );
        setIsModalOpen(false);
        fetchAtividades(true);
      } else {
        const errJson = await res.json().catch(() => ({}));
        toast.error(errJson.message || 'Erro ao salvar atividade.');
      }
    } catch (err) {
      console.error('Erro ao salvar atividade:', err);
      toast.error('Erro de conexão ao salvar.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRecord = async (
    id: string,
    modo: 'avulsa' | 'programacao',
    label: string,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    const ok = await confirm({
      title: modo === 'programacao' ? 'Excluir rotina recorrente?' : 'Excluir processo do dia?',
      description: `Tem certeza que deseja remover "${label}"? Essa ação não pode ser desfeita.`,
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });
    if (!ok) return;

    try {
      const token = getAdminToken();
      const res = await fetch('/api/atividades-operacionais/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ id, modo }),
      });
      if (res.ok) {
        toast.success('Registro removido.');
        if (inspectAtvId === id) closeInspectModal();
        fetchAtividades(true);
      } else {
        toast.error('Não foi possível excluir o registro.');
      }
    } catch (err) {
      console.error('Erro ao excluir:', err);
      toast.error('Erro de conexão ao excluir.');
    }
  };

  const handleToggleProgramacaoAtiva = async (prog: AtividadeProgramada) => {
    try {
      const token = getAdminToken();
      const res = await fetch('/api/atividades-operacionais/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          modo: 'programacao',
          data: {
            ...prog,
            ativo: !prog.ativo,
            dataReferencia: selectedDate,
          },
        }),
      });
      if (res.ok) {
        toast.success(prog.ativo ? 'Rotina pausada.' : 'Rotina ativada.');
        fetchAtividades(true);
      }
    } catch (err) {
      console.error('Erro ao alternar programação:', err);
    }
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
          executorNome: gestorNome,
          ...patch,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.atividade) {
          setInspectSnapshot(json.atividade);
        }
        await fetchAtividades(true);
      }
    } catch (err) {
      console.error('Erro ao atualizar progresso:', err);
    }
  };

  const handleToggleEtapaInspect = async (atv: AtividadeOperacional, etapaId: string) => {
    const nextEtapas = (atv.etapas || []).map((et) =>
      et.id === etapaId
        ? {
            ...et,
            concluida: !et.concluida,
            concluidaEm: !et.concluida ? new Date().toISOString() : null,
            concluidaPor: !et.concluida ? gestorNome : null,
          }
        : et
    );
    await syncProgresso(atv, { etapas: nextEtapas });
  };

  const handleIniciarAtividadeGestor = async (atv: AtividadeOperacional) => {
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const chosenExecutor = inspectExecutorOverride.trim() || atv.funcionarioDestinoNome || gestorNome;
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/iniciar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          executorNome: chosenExecutor,
          fotosAntes: inspectFotosAntes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(`Processo iniciado para ${chosenExecutor}.`);
        if (json.atividade) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao iniciar atividade.');
      }
    } catch (err) {
      console.error('Erro ao iniciar:', err);
      toast.error('Erro de conexão ao iniciar.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handlePausarGestor = async (atv: AtividadeOperacional) => {
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/pausar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ executorNome: gestorNome, motivo: pauseMotivo }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.info('Cronômetro pausado.');
        setShowPausePicker(false);
        if (json.atividade) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao pausar.');
      }
    } catch {
      toast.error('Erro de conexão ao pausar.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRetomarGestor = async (atv: AtividadeOperacional) => {
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/retomar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ executorNome: gestorNome }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Execução retomada.');
        if (json.atividade) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao retomar.');
      }
    } catch {
      toast.error('Erro de conexão ao retomar.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleConcluirAtividadeGestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectAtv) return;
    const exigencia = getExigenciaFoto(inspectAtv);
    if (exigencia === 'depois' && inspectFotosDepois.length === 0) {
      toast.error('Anexe pelo menos 1 foto de DEPOIS para concluir.');
      return;
    }
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch(
        `/api/atividades-operacionais/${encodeURIComponent(inspectAtv.id)}/concluir`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            executorNome:
              inspectAtv.executadoPorNome ||
              inspectExecutorOverride.trim() ||
              inspectAtv.funcionarioDestinoNome ||
              gestorNome,
            fotosAntes: inspectFotosAntes,
            fotosDepois: inspectFotosDepois,
            fotoConferenciaUrl: inspectFotosDepois[0]?.url || null,
            observacaoExecucao: inspectObservacao.trim() || null,
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Atividade concluída!');
        if (json.atividade) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao concluir atividade.');
      }
    } catch (err) {
      console.error('Erro ao concluir:', err);
      toast.error('Erro de conexão ao concluir.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleValidarAtividade = async (
    atv: AtividadeOperacional,
    decisao: 'aprovada' | 'refacao'
  ) => {
    if (decisao === 'refacao' && !refacaoMotivo.trim()) {
      toast.error('Descreva o que precisa ser refeito pelo colaborador.');
      return;
    }
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/validar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          decisao,
          observacao: decisao === 'refacao' ? refacaoMotivo.trim() : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(
          decisao === 'aprovada'
            ? 'Conferência aprovada!'
            : 'Refação solicitada e tarefa devolvida ao operador.'
        );
        setShowRefacaoBox(false);
        setRefacaoMotivo('');
        if (json.atividade) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao registrar conferência.');
      }
    } catch {
      toast.error('Erro de conexão ao validar.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReabrirAtividade = async (atv: AtividadeOperacional, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const ok = await confirm({
      title: 'Reabrir atividade?',
      description: `Deseja zerar a execução atual de "${atv.titulo}" e devolvê-la para Pendente?`,
      confirmLabel: 'Reabrir',
      cancelLabel: 'Cancelar',
    });
    if (!ok) return;
    setIsActionLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/atividades-operacionais/${encodeURIComponent(atv.id)}/reabrir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.info('Atividade reaberta como Pendente.');
        if (json.atividade && inspectAtvId === atv.id) setInspectSnapshot(json.atividade);
        await fetchAtividades(true);
      } else {
        toast.error(json.message || 'Erro ao reabrir.');
      }
    } catch (err) {
      console.error('Erro ao reabrir:', err);
    } finally {
      setIsActionLoading(false);
    }
  };

  // Opções de funcionários para filtro e seleção
  const { equipeMarina, outrosColaboradores, opcoesFiltroFuncionario } = useMemo(() => {
    const marinaKeywords = ['marinheiro', 'marina', 'servi', 'limpeza', 'zelador', 'operacional', 'cais', 'pier'];
    const marina: Funcionario[] = [];
    const outros: Funcionario[] = [];
    for (const c of colaboradores) {
      const texto = `${c.setor || ''} ${c.cargo || ''}`.toLowerCase();
      if (marinaKeywords.some((k) => texto.includes(k))) marina.push(c);
      else outros.push(c);
    }

    const namesSet = new Map<string, string>();
    for (const c of colaboradores) {
      if (c.nome) namesSet.set(normalizeName(c.nome), c.nome);
    }
    for (const a of atividades) {
      if (a.executadoPorNome) namesSet.set(normalizeName(a.executadoPorNome), a.executadoPorNome);
      if (a.funcionarioDestinoNome)
        namesSet.set(normalizeName(a.funcionarioDestinoNome), a.funcionarioDestinoNome);
    }
    return {
      equipeMarina: marina,
      outrosColaboradores: outros,
      opcoesFiltroFuncionario: Array.from(namesSet.values()).sort((a, b) => a.localeCompare(b)),
    };
  }, [colaboradores, atividades]);

  const filteredAtividades = atividades.filter((a) => {
    if (classeFilter !== 'todas' && a.classeDestino !== classeFilter) return false;
    if (statusFilter !== 'todas') {
      if (statusFilter === 'aguardando_conferencia') {
        if (a.status !== 'concluida' || (a.validacaoStatus && a.validacaoStatus !== 'pendente')) {
          return false;
        }
      } else if (statusFilter === 'aprovada') {
        if (a.status !== 'concluida' || a.validacaoStatus !== 'aprovada') return false;
      } else if (statusFilter === 'refacao') {
        if (a.validacaoStatus !== 'refacao' && !(Number(a.contagemRefacoes || 0) > 0)) return false;
      } else if (a.status !== statusFilter) {
        return false;
      }
    }
    if (funcionarioFilter !== 'todos') {
      const target = normalizeName(funcionarioFilter);
      if (
        normalizeName(a.executadoPorNome) !== target &&
        normalizeName(a.funcionarioDestinoNome) !== target
      ) {
        return false;
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitulo = (a.titulo || '').toLowerCase().includes(q);
      const matchExec = (a.executadoPorNome || '').toLowerCase().includes(q);
      const matchDest = (a.funcionarioDestinoNome || '').toLowerCase().includes(q);
      const matchSetor = (a.setorLocal || '').toLowerCase().includes(q);
      const matchBoat = (a.embarcacaoNome || '').toLowerCase().includes(q);
      if (!matchTitulo && !matchExec && !matchDest && !matchSetor && !matchBoat) return false;
    }
    return true;
  });

  const filteredProgramacoes = programacoes.filter((p) => {
    if (classeFilter !== 'todas' && p.classeDestino !== classeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!(p.titulo || '').toLowerCase().includes(q) && !(p.setorLocal || '').toLowerCase().includes(q))
        return false;
    }
    return true;
  });

  // KPIs do Dia
  const totalDia = atividades.length;
  const pendentesDia = atividades.filter((a) => a.status === 'pendente').length;
  const emAndamentoDia = atividades.filter((a) => a.status === 'em_andamento').length;
  const pausadasDia = atividades.filter((a) => a.status === 'pausada').length;
  const concluidasDia = atividades.filter((a) => a.status === 'concluida').length;
  const atrasadasDia = atividades.filter((a) => getSlaStatus(a, nowMs).isDeadlineOverdue).length;
  const aguardandoConferenciaDia = atividades.filter(
    (a) => a.status === 'concluida' && (!a.validacaoStatus || a.validacaoStatus === 'pendente')
  ).length;
  const aprovadasDia = atividades.filter(
    (a) => a.status === 'concluida' && a.validacaoStatus === 'aprovada'
  ).length;
  const comAntesDepoisDia = atividades.filter(
    (a) => a.status === 'concluida' && getFotosAntes(a).length > 0 && getFotosDepois(a).length > 0
  ).length;

  const concluidasComTempo = atividades.filter(
    (a) => a.status === 'concluida' && a.duracaoSegundos != null && a.duracaoSegundos > 0
  );
  const tempoMedioSegundos =
    concluidasComTempo.length > 0
      ? Math.round(
          concluidasComTempo.reduce((acc, cur) => acc + (cur.duracaoSegundos || 0), 0) /
            concluidasComTempo.length
        )
      : null;

  const concluidasComEstimado = concluidasComTempo.filter(
    (a) => a.tempoEstimadoMinutos != null && a.tempoEstimadoMinutos > 0
  );
  const tempoMedioEstimadoSegundos =
    concluidasComEstimado.length > 0
      ? Math.round(
          concluidasComEstimado.reduce((acc, cur) => acc + (cur.tempoEstimadoMinutos || 0) * 60, 0) /
            concluidasComEstimado.length
        )
      : null;

  const changeDate = (days: number) => {
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setSelectedDate(`${yyyy}-${mm}-${dd}`);
  };

  const getPrioridadeStyle = (p: string) => {
    switch (p) {
      case 'urgente':
        return 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';
      case 'alta':
        return 'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
      case 'baixa':
        return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
      default:
        return 'bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Principal */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-foreground">
            Controle de Processos &amp; Atividades da Marina
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Acompanhe designações, etapas, tempo real de realização e evidências{' '}
            <strong className="text-foreground">Antes &amp; Depois</strong> de <strong className="text-foreground">Marinheiros</strong> e{' '}
            <strong className="text-foreground">Serviços Gerais</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleOpenNewModal('semanal')}
            className="rounded-xl font-bold text-xs h-10 px-4"
          >
            <Repeat className="w-4 h-4 text-primary" />
            Nova Recorrência
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => handleOpenNewModal('avulsa')}
            className="rounded-xl font-bold text-xs h-10 px-4"
          >
            <Plus className="w-4 h-4" />
            Novo Processo
          </Button>
        </div>
      </div>

      {/* Resumo Operacional do Dia (visível nas abas diárias) */}
      {viewMode !== 'indicadores' && (
        <div className="bg-card border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden">
          <div className="p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                {totalDia}
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 font-mono tabular-nums">
                  {pendentesDia} pend.
                </span>
                {atrasadasDia > 0 && (
                  <span className="text-[11px] font-bold text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded-md border border-rose-200 dark:border-rose-800 font-mono tabular-nums">
                    {atrasadasDia} atraso
                  </span>
                )}
              </div>
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              Processos ({selectedDate === todayStr ? 'Hoje' : formatDateBR(selectedDate)})
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-sky-700 dark:text-sky-400">
                {emAndamentoDia}
              </span>
              <span className="text-[11px] font-bold font-mono tabular-nums text-muted-foreground">
                {pausadasDia > 0 ? `${pausadasDia} pausada(s)` : 'Cronômetro ativo'}
              </span>
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              Em Execução Agora
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {concluidasDia}
              </span>
              <span className="text-[11px] font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                {totalDia > 0 ? `${Math.round((concluidasDia / totalDia) * 100)}%` : '0%'}
              </span>
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              Concluídas{' '}
              {aguardandoConferenciaDia > 0 && `(${aguardandoConferenciaDia} p/ conferir)`}
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                {formatDuration(tempoMedioSegundos)}
              </span>
              {tempoMedioEstimadoSegundos && (
                <span className="text-[11px] font-bold font-mono tabular-nums text-muted-foreground">
                  meta {formatDuration(tempoMedioEstimadoSegundos)}
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              Tempo Médio Líquido
            </p>
          </div>

          <div className="p-4 col-span-2 lg:col-span-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                {comAntesDepoisDia}
                <span className="text-sm font-bold text-muted-foreground">/{concluidasDia}</span>
              </span>
              <span className="text-[11px] font-bold font-mono tabular-nums text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-800">
                {aprovadasDia} aprov.
              </span>
            </div>
            <p className="text-xs font-semibold text-muted-foreground mt-1">
              Pares Antes &amp; Depois
            </p>
          </div>
        </div>
      )}

      {/* Barra de Navegação e Filtros */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-border/70 pb-3">
          {/* Sub-abas */}
          <div className="inline-flex flex-wrap p-1 rounded-xl bg-muted self-start gap-1">
            <button
              type="button"
              onClick={() => setViewMode('execucao')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'execucao'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Execução Diária ({atividades.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('recorrencias')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'recorrencias'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              Rotinas Recorrentes ({programacoes.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('indicadores')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'indicadores'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Indicadores &amp; Desempenho
            </button>
          </div>

          {/* Seletor de Data & Layout */}
          {viewMode === 'execucao' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Dia anterior"
                  onClick={() => changeDate(-1)}
                  className="rounded-xl"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="flex items-center gap-2 px-3 py-1 rounded-xl border border-border bg-muted/50">
                  <Calendar className="w-4 h-4 text-primary shrink-0" />
                  <Input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="h-7 w-auto border-0 shadow-none px-0 text-xs font-bold bg-transparent focus-visible:ring-0"
                  />
                  <span className="hidden sm:inline text-[11px] font-semibold text-muted-foreground capitalize">
                    · {formatWeekdayDateBR(selectedDate)}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Próximo dia"
                  onClick={() => changeDate(1)}
                  className="rounded-xl"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
                {selectedDate !== todayStr && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedDate(todayStr)}
                    className="rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800 text-xs font-bold"
                  >
                    Hoje
                  </Button>
                )}
              </div>

              <div className="inline-flex p-0.5 rounded-xl border border-border bg-muted">
                <button
                  type="button"
                  title="Visualização em Tabela"
                  onClick={() => setLayoutMode('tabela')}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    layoutMode === 'tabela'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ListIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Visualização em Cartões"
                  onClick={() => setLayoutMode('cards')}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    layoutMode === 'cards'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Filtros de Classe, Status, Funcionário e Busca */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={classeFilter === 'todas' ? 'default' : 'outline'}
              onClick={() => setClasseFilter('todas')}
              className="rounded-xl text-xs font-bold"
            >
              Todas as Classes
            </Button>
            <button
              type="button"
              onClick={() => setClasseFilter('marinheiro')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                classeFilter === 'marinheiro'
                  ? 'bg-sky-800 text-white border-sky-800'
                  : 'bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-300 border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-950/60'
              }`}
            >
              <Anchor className="w-3.5 h-3.5" />
              Marinheiros
            </button>
            <button
              type="button"
              onClick={() => setClasseFilter('servicos_gerais')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                classeFilter === 'servicos_gerais'
                  ? 'bg-teal-800 text-white border-teal-800'
                  : 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-300 border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-950/60'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Serviços Gerais
            </button>

            {viewMode === 'execucao' && (
              <>
                <Select
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as StatusFilter)}
                >
                  <SelectTrigger className="w-auto min-w-[165px] h-9 rounded-xl text-xs font-bold bg-muted/50">
                    <SelectValue placeholder="Todos os Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todos os Status</SelectItem>
                    <SelectItem value="pendente">Pendentes</SelectItem>
                    <SelectItem value="em_andamento">Em Execução</SelectItem>
                    <SelectItem value="pausada">Pausadas</SelectItem>
                    <SelectItem value="concluida">Concluídas</SelectItem>
                    <SelectItem value="aguardando_conferencia">Aguard. Conferência</SelectItem>
                    <SelectItem value="aprovada">Aprovadas</SelectItem>
                    <SelectItem value="refacao">Com Refação</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={funcionarioFilter}
                  onValueChange={setFuncionarioFilter}
                >
                  <SelectTrigger className="w-auto min-w-[180px] max-w-[220px] h-9 rounded-xl text-xs font-bold bg-muted/50">
                    <SelectValue placeholder="Todos os Funcionários" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os Funcionários</SelectItem>
                    {opcoesFiltroFuncionario.map((nome) => (
                      <SelectItem key={nome} value={nome}>
                        {nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
          </div>

          {viewMode !== 'indicadores' && (
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5 pointer-events-none z-10" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar processo, funcionário ou setor..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-muted/50 rounded-xl"
              />
            </div>
          )}
        </div>
      </div>

      {/* VISÃO 1: EXECUÇÃO DIÁRIA */}
      {viewMode === 'execucao' && (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-muted animate-pulse" />
              ))}
            </div>
          ) : filteredAtividades.length === 0 ? (
            <div className="p-14 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-muted text-muted-foreground flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-foreground">
                Nenhum processo encontrado para esta data e filtros
              </h4>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Crie um processo avulso a partir dos modelos da marina ou configure uma rotina recorrente para gerar tarefas automaticamente.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => handleOpenNewModal('avulsa')}
                className="rounded-xl text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                Criar Processo Agora
              </Button>
            </div>
          ) : layoutMode === 'tabela' ? (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Processo &amp; Etapas</TableHead>
                  <TableHead>Equipe / Designação</TableHead>
                  <TableHead>Status &amp; Conferência</TableHead>
                  <TableHead>Tempo de Realização</TableHead>
                  <TableHead>Antes &amp; Depois</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAtividades.map((atv) => {
                  const sla = getSlaStatus(atv, nowMs);
                  const pausedSec = getTotalPausedSeconds(atv, nowMs);
                  const fotosAntes = getFotosAntes(atv);
                  const fotosDepois = getFotosDepois(atv);
                  const etapasProg = getEtapasProgress(atv.etapas);
                  const exigencia = getExigenciaFoto(atv);

                  return (
                    <TableRow
                      key={atv.id}
                      onClick={() => openInspectModal(atv)}
                      className="cursor-pointer group"
                    >
                      <TableCell className="max-w-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-foreground text-xs group-hover:text-primary transition-colors">
                            {atv.titulo}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${getPrioridadeStyle(
                              atv.prioridade
                            )}`}
                          >
                            {atv.prioridade}
                          </span>
                          {Number(atv.contagemRefacoes || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 font-mono tabular-nums">
                              {atv.contagemRefacoes}x refação
                            </span>
                          )}
                        </div>
                        {atv.descricao && (
                          <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                            {atv.descricao}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {atv.embarcacaoNome && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px] font-semibold">
                              <Ship className="w-3 h-3" />
                              {atv.embarcacaoNome}
                            </span>
                          )}
                          {atv.setorLocal && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-muted text-foreground text-[10px] font-semibold">
                              <MapPin className="w-3 h-3" />
                              {atv.setorLocal}
                            </span>
                          )}
                          {atv.horarioLimite && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums font-semibold ${
                                sla.isDeadlineOverdue
                                  ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                                  : 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              Até {atv.horarioLimite} {sla.isDeadlineOverdue ? '(Atrasada)' : ''}
                            </span>
                          )}
                          {etapasProg.total > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-muted text-foreground text-[10px] font-mono tabular-nums font-bold">
                              <ListChecks className="w-3 h-3 text-primary" />
                              {etapasProg.done}/{etapasProg.total}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase ${
                            atv.classeDestino === 'marinheiro'
                              ? 'bg-sky-100 text-sky-900 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800'
                              : 'bg-teal-100 text-teal-900 border border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                          }`}
                        >
                          {atv.classeDestino === 'marinheiro' ? 'Marinheiros' : 'Serviços Gerais'}
                        </span>
                        <div className="text-[11px] text-muted-foreground mt-1">
                          {atv.funcionarioDestinoNome
                            ? `Designado: ${atv.funcionarioDestinoNome}`
                            : 'Livre para o turno'}
                        </div>
                      </TableCell>

                      <TableCell>
                        {atv.status === 'pendente' && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              {atv.validacaoStatus === 'refacao' ? 'Aguard. Refação' : 'Pendente'}
                            </span>
                          </div>
                        )}
                        {atv.status === 'em_andamento' && (
                          <div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-ping" />
                              Em Execução
                            </span>
                            <div className="text-[11px] font-bold text-foreground mt-1">
                              {atv.executadoPorNome}
                            </div>
                          </div>
                        )}
                        {atv.status === 'pausada' && (
                          <div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 dark:bg-orange-950/50 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-[11px] font-bold">
                              <Pause className="w-3 h-3" />
                              Pausada
                            </span>
                            <div className="text-[11px] font-semibold text-muted-foreground mt-1 truncate max-w-[140px]">
                              {atv.motivoPausa || atv.executadoPorNome}
                            </div>
                          </div>
                        )}
                        {atv.status === 'concluida' && (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              Concluída
                            </span>
                            <div className="text-[11px] font-bold text-foreground">
                              {atv.executadoPorNome}
                            </div>
                            <div className="text-[10px] font-bold">
                              {atv.validacaoStatus === 'aprovada' ? (
                                <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3" />
                                  Aprovada ({atv.validadoPor})
                                </span>
                              ) : (
                                <span className="text-amber-700 dark:text-amber-400">
                                  Aguardando conferência
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="font-mono tabular-nums text-[11px]">
                        <div className="text-foreground">
                          {formatShortTime(atv.iniciadoEm)} → {formatShortTime(atv.concluidoEm)}
                        </div>
                        {(atv.status === 'em_andamento' || atv.status === 'pausada' || sla.netSeconds > 0) && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-primary dark:text-teal-400">
                              {atv.status === 'em_andamento'
                                ? formatStopwatch(sla.netSeconds)
                                : formatDuration(sla.netSeconds)}
                            </span>
                            {atv.tempoEstimadoMinutos && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  sla.state === 'excedido'
                                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                    : sla.state === 'atencao'
                                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                    : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                }`}
                              >
                                meta {atv.tempoEstimadoMinutos}m
                              </span>
                            )}
                          </div>
                        )}
                        {pausedSec > 0 && (
                          <div className="text-[10px] text-muted-foreground mt-0.5">
                            Pausas: {formatDuration(pausedSec)}
                          </div>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1">
                            {fotosAntes[0] ? (
                              <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-amber-300 dark:border-amber-700 shrink-0">
                                <img src={fotosAntes[0].url} alt="Antes" className="w-full h-full object-cover" />
                                <span className="absolute bottom-0 inset-x-0 bg-slate-950/75 text-[8px] font-extrabold text-amber-300 text-center">
                                  ANT
                                </span>
                              </div>
                            ) : (
                              <div className="w-10 h-10 rounded-lg border border-dashed border-border flex items-center justify-center text-[9px] font-bold text-muted-foreground">
                                Ant
                              </div>
                            )}
                            {fotosDepois[0] ? (
                              <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-emerald-300 dark:border-emerald-700 shrink-0">
                                <img src={fotosDepois[0].url} alt="Depois" className="w-full h-full object-cover" />
                                <span className="absolute bottom-0 inset-x-0 bg-slate-950/75 text-[8px] font-extrabold text-emerald-300 text-center">
                                  DEP
                                </span>
                              </div>
                            ) : (
                              <div className="w-10 h-10 rounded-lg border border-dashed border-border flex items-center justify-center text-[9px] font-bold text-muted-foreground">
                                Dep
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold text-foreground">
                              {getExigenciaFotoLabel(exigencia)}
                            </div>
                            <div className="text-[11px] font-semibold text-primary dark:text-teal-400 flex items-center gap-0.5 mt-0.5">
                              Conferir
                              <ArrowUpRight className="w-3 h-3" />
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => handleDuplicateAtividade(atv, e)}
                            title="Duplicar processo"
                          >
                            <Copy className="w-4 h-4" />
                          </Button>
                          {atv.status !== 'pendente' && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={(e) => handleReabrirAtividade(atv, e)}
                              title="Reabrir atividade"
                              className="text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => handleOpenEditAtividade(atv, e)}
                            title="Editar processo"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => handleDeleteRecord(atv.id, 'avulsa', atv.titulo, e)}
                            title="Excluir processo"
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            /* VISUALIZAÇÃO EM CARTÕES */
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredAtividades.map((atv) => {
                const sla = getSlaStatus(atv, nowMs);
                const fotosAntes = getFotosAntes(atv);
                const fotosDepois = getFotosDepois(atv);
                const etapasProg = getEtapasProgress(atv.etapas);
                return (
                  <div
                    key={atv.id}
                    onClick={() => openInspectModal(atv)}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 hover:border-[#186b77] p-4 space-y-3 cursor-pointer transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${getPrioridadeStyle(
                              atv.prioridade
                            )}`}
                          >
                            {atv.prioridade}
                          </span>
                          <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-400 uppercase">
                            {atv.classeDestino === 'marinheiro' ? 'Marinheiros' : 'Serv. Gerais'}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-zinc-100 truncate">
                          {atv.titulo}
                        </h4>
                      </div>

                      <span className="font-mono tabular-nums text-xs font-extrabold text-[#186b77] dark:text-teal-400 shrink-0">
                        {atv.status === 'em_andamento'
                          ? formatStopwatch(sla.netSeconds)
                          : sla.netSeconds > 0
                          ? formatDuration(sla.netSeconds)
                          : atv.tempoEstimadoMinutos
                          ? `~${atv.tempoEstimadoMinutos}m`
                          : '--'}
                      </span>
                    </div>

                    {/* Miniaturas Antes & Depois */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="relative h-24 rounded-lg overflow-hidden bg-slate-200 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700">
                        {fotosAntes[0] ? (
                          <img src={fotosAntes[0].url} alt="Antes" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500">
                            Sem foto Antes
                          </div>
                        )}
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-amber-300 text-[9px] font-extrabold uppercase">
                          Antes ({fotosAntes.length})
                        </span>
                      </div>
                      <div className="relative h-24 rounded-lg overflow-hidden bg-slate-200 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700">
                        {fotosDepois[0] ? (
                          <img src={fotosDepois[0].url} alt="Depois" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500">
                            Sem foto Depois
                          </div>
                        )}
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-emerald-300 text-[9px] font-extrabold uppercase">
                          Depois ({fotosDepois.length})
                        </span>
                      </div>
                    </div>

                    {etapasProg.total > 0 && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                          <span>Etapas</span>
                          <span className="font-mono tabular-nums">
                            {etapasProg.done}/{etapasProg.total}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full bg-[#186b77] transition-all"
                            style={{ width: `${etapasProg.pct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/70 dark:border-zinc-800">
                      <span className="font-semibold text-slate-700 dark:text-zinc-300 truncate">
                        {atv.executadoPorNome || atv.funcionarioDestinoNome || 'Livre para o turno'}
                      </span>
                      <span className="font-bold text-[#186b77] dark:text-teal-400 shrink-0">
                        {atv.status === 'concluida'
                          ? atv.validacaoStatus === 'aprovada'
                            ? 'Aprovada'
                            : 'Conferir'
                          : atv.status === 'pausada'
                          ? 'Pausada'
                          : atv.status === 'em_andamento'
                          ? 'Em curso'
                          : 'Pendente'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VISÃO 2: ROTINAS RECORRENTES */}
      {viewMode === 'recorrencias' && (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          {filteredProgramacoes.length === 0 ? (
            <div className="p-14 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-muted text-muted-foreground flex items-center justify-center mx-auto">
                <Repeat className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-foreground">
                Nenhuma rotina recorrente cadastrada
              </h4>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Configure rotinas diárias, semanais, quinzenais ou mensais com etapas e meta de tempo para geração automática.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => handleOpenNewModal('semanal')}
                className="rounded-xl text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                Criar Rotina Recorrente
              </Button>
            </div>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Rotina &amp; Etapas</TableHead>
                  <TableHead>Classe &amp; Responsável</TableHead>
                  <TableHead>Regra &amp; Meta SLA</TableHead>
                  <TableHead>Política de Fotos</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProgramacoes.map((prog) => (
                  <TableRow key={prog.id}>
                    <TableCell>
                      <div className="font-bold text-foreground">{prog.titulo}</div>
                      {prog.descricao && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {prog.descricao}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {prog.setorLocal && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-muted text-foreground">
                            {prog.setorLocal}
                          </span>
                        )}
                        {prog.embarcacaoNome && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-300">
                            {prog.embarcacaoNome}
                          </span>
                        )}
                        {Array.isArray(prog.etapasPadrao) && prog.etapasPadrao.length > 0 && (
                          <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300">
                            {prog.etapasPadrao.length} etapas
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase ${
                          prog.classeDestino === 'marinheiro'
                            ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'bg-teal-100 text-teal-900 dark:bg-teal-950/50 dark:text-teal-300'
                        }`}
                      >
                        {prog.classeDestino === 'marinheiro' ? 'Marinheiros' : 'Serviços Gerais'}
                      </span>
                      <div className="text-[11px] text-muted-foreground mt-1">
                        {prog.funcionarioDestinoNome || 'Qualquer 1 do turno'}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="font-bold text-foreground uppercase text-[11px]">
                        {prog.frequencia}
                      </div>
                      {prog.frequencia === 'semanal' && Array.isArray(prog.diasSemana) && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Dias:{' '}
                          {prog.diasSemana
                            .map((d) => DIAS_SEMANA.find((x) => x.id === d)?.short)
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      )}
                      {prog.frequencia === 'quinzenal' && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          A cada 14 dias desde {formatDateBR(prog.dataInicio)}
                        </div>
                      )}
                      {prog.frequencia === 'mensal' && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Todo dia {prog.diaMes || 1} do mês
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-1 font-mono tabular-nums text-[11px]">
                        {prog.horarioLimite && (
                          <span className="text-amber-800 dark:text-amber-300 font-semibold">
                            Até {prog.horarioLimite}
                          </span>
                        )}
                        {prog.tempoEstimadoMinutos && (
                          <span className="text-primary dark:text-teal-400 font-bold">
                            Meta: {prog.tempoEstimadoMinutos}m
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <span
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${
                          getExigenciaFoto(prog) === 'antes_e_depois'
                            ? 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                            : getExigenciaFoto(prog) === 'depois'
                            ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                            : 'bg-muted text-foreground border-border'
                        }`}
                      >
                        {getExigenciaFotoLabel(getExigenciaFoto(prog))}
                      </span>
                    </TableCell>

                    <TableCell>
                      <button
                        type="button"
                        onClick={() => handleToggleProgramacaoAtiva(prog)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          prog.ativo
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-muted text-muted-foreground border border-border'
                        }`}
                      >
                        <Power className="w-3 h-3" />
                        {prog.ativo ? 'Ativa' : 'Pausada'}
                      </button>
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleOpenEditProgramacao(prog)}
                          title="Editar rotina"
                        >
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteRecord(prog.id, 'programacao', prog.titulo)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="Excluir rotina"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      {/* VISÃO 3: INDICADORES & DESEMPENHO */}
      {viewMode === 'indicadores' && (
        <AtividadesIndicadoresView
          classeFilter={classeFilter}
          onInspectAtividade={(atv) => openInspectModal(atv)}
        />
      )}

      {/* DRAWER LATERAL DE INSPEÇÃO, TEMPO E CONFERÊNCIA ANTES/DEPOIS */}
      <Sheet open={Boolean(inspectAtv)} onOpenChange={(open) => { if (!open) closeInspectModal(); }}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="w-full max-w-2xl p-0 gap-0 flex flex-col border-l border-border bg-card shadow-2xl"
        >
          {inspectAtv && (
            <>
              {/* Header da Ficha */}
              <SheetHeader className="px-6 py-4 border-b border-border flex-row items-start justify-between gap-4 space-y-0 shrink-0">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                        inspectAtv.classeDestino === 'marinheiro'
                          ? 'bg-sky-100 text-sky-900 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800'
                          : 'bg-teal-100 text-teal-900 border border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                      }`}
                    >
                      {inspectAtv.classeDestino === 'marinheiro' ? 'Marinheiros' : 'Serviços Gerais'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${getPrioridadeStyle(
                        inspectAtv.prioridade
                      )}`}
                    >
                      {inspectAtv.prioridade}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-muted text-foreground">
                      {formatDateBR(inspectAtv.dataProgramada)}
                    </span>
                    {inspectAtv.status === 'concluida' && inspectAtv.validacaoStatus === 'aprovada' && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        Aprovada
                      </span>
                    )}
                  </div>

                  <SheetTitle className="text-lg font-extrabold text-foreground leading-snug">
                    {inspectAtv.titulo}
                  </SheetTitle>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => handleOpenEditAtividade(inspectAtv)}
                    title="Editar processo"
                  >
                    <Edit2 className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={closeInspectModal}
                    aria-label="Fechar painel"
                  >
                    <X className="w-5 h-5" />
                  </Button>
                </div>
              </SheetHeader>

            {/* Corpo do Drawer */}
            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {/* Alerta de Refação */}
              {inspectAtv.validacaoStatus === 'refacao' && inspectAtv.observacaoValidacao && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-xs">
                    <div className="font-extrabold text-rose-900 dark:text-rose-200">
                      Refação solicitada por {inspectAtv.validadoPor || 'Gestor'}
                    </div>
                    <p className="text-rose-800 dark:text-rose-300">{inspectAtv.observacaoValidacao}</p>
                  </div>
                </div>
              )}

              {/* Instruções e Metadados */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950/50 border border-slate-200 dark:border-zinc-800 space-y-3">
                {inspectAtv.descricao ? (
                  <p className="text-xs text-slate-800 dark:text-zinc-200 whitespace-pre-line leading-relaxed">
                    {inspectAtv.descricao}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Sem instruções adicionais cadastradas.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {inspectAtv.embarcacaoNome && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-semibold">
                      <Ship className="w-3.5 h-3.5 text-[#186b77]" />
                      {inspectAtv.embarcacaoNome}
                    </span>
                  )}
                  {inspectAtv.setorLocal && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-semibold">
                      <MapPin className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-400" />
                      {inspectAtv.setorLocal}
                    </span>
                  )}
                  {inspectAtv.horarioLimite && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-mono tabular-nums font-semibold">
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      Limite: {inspectAtv.horarioLimite}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 font-semibold">
                    <User className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-400" />
                    {inspectAtv.funcionarioDestinoNome
                      ? `Designada: ${inspectAtv.funcionarioDestinoNome}`
                      : 'Livre para o turno'}
                  </span>
                </div>
              </div>

              {/* Telemetria de Tempo */}
              {(() => {
                const sla = getSlaStatus(inspectAtv, nowMs);
                const pausedSec = getTotalPausedSeconds(inspectAtv, nowMs);
                const barPct = sla.pctUsed != null ? Math.min(100, sla.pctUsed) : 0;
                return (
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Timer className="w-4 h-4 text-teal-400" />
                        <span className="text-xs font-bold">
                          {inspectAtv.status === 'em_andamento'
                            ? 'Tempo Líquido em Execução'
                            : inspectAtv.status === 'pausada'
                            ? 'Cronômetro Pausado'
                            : inspectAtv.status === 'concluida'
                            ? 'Tempo Líquido Realizado'
                            : 'Aguardando Início'}
                        </span>
                      </div>
                      <span className="text-lg font-black font-mono tabular-nums text-teal-300">
                        {inspectAtv.status === 'em_andamento'
                          ? formatStopwatch(sla.netSeconds)
                          : inspectAtv.status === 'pausada'
                          ? formatStopwatch(sla.netSeconds)
                          : inspectAtv.status === 'concluida'
                          ? formatDuration(inspectAtv.duracaoSegundos)
                          : '00:00'}
                      </span>
                    </div>

                    {inspectAtv.tempoEstimadoMinutos && (
                      <div className="px-4 py-2.5 bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className="text-slate-600 dark:text-zinc-400">
                            Meta Estimada: <strong className="font-mono tabular-nums">{inspectAtv.tempoEstimadoMinutos} min</strong>
                          </span>
                          <span
                            className={`font-mono tabular-nums font-bold ${
                              sla.state === 'excedido'
                                ? 'text-rose-700 dark:text-rose-400'
                                : sla.state === 'atencao'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {sla.pctUsed != null ? `${sla.pctUsed}% da meta` : '--'}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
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

                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-zinc-800 bg-white dark:bg-zinc-900 text-center">
                      <div className="p-3">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                          Início
                        </span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-100 mt-0.5 block">
                          {formatTimeTimestamp(inspectAtv.iniciadoEm)}
                        </span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                          Conclusão
                        </span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-100 mt-0.5 block">
                          {formatTimeTimestamp(inspectAtv.concluidoEm)}
                        </span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                          Tempo Pausado
                        </span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-100 mt-0.5 block">
                          {pausedSec > 0 ? formatDuration(pausedSec) : '0s'}
                        </span>
                      </div>
                      <div className="p-3">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                          Executor
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 mt-0.5 block truncate">
                          {inspectAtv.executadoPorNome || 'Não iniciado'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Se pendente e sem designado fixo, gestor pode escolher quem inicia */}
              {inspectAtv.status === 'pendente' && !inspectAtv.funcionarioDestinoNome && (
                <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-1.5">
                  <Label className="text-xs font-bold text-foreground block">
                    Iniciar em nome de (opcional):
                  </Label>
                  <Select
                    value={inspectExecutorOverride || '__gestor__'}
                    onValueChange={(v) => setInspectExecutorOverride(v === '__gestor__' ? '' : v)}
                  >
                    <SelectTrigger className="w-full h-9 text-xs bg-card rounded-xl">
                      <SelectValue placeholder={`${gestorNome} (Gestor)`} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__gestor__">{gestorNome} (Gestor)</SelectItem>
                      {colaboradores.map((c) => (
                        <SelectItem key={c.id} value={c.nome}>
                          {c.nome} {c.cargo ? `(${c.cargo})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Pausa rápida pelo gestor se em andamento */}
              {inspectAtv.status === 'em_andamento' && showPausePicker && (
                <div className="p-3.5 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/30 space-y-2.5">
                  <div className="text-xs font-bold text-orange-900 dark:text-orange-200">
                    Motivo da pausa:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MOTIVOS_PAUSA_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPauseMotivo(m)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          pauseMotivo === m
                            ? 'bg-orange-700 text-white border-orange-700'
                            : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 border-slate-200 dark:border-zinc-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPausePicker(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-zinc-300 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => handlePausarGestor(inspectAtv)}
                      className="px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Confirmar Pausa
                    </button>
                  </div>
                </div>
              )}

              {/* Etapas do Processo */}
              {Array.isArray(inspectAtv.etapas) && inspectAtv.etapas.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                      <ListChecks className="w-4 h-4 text-[#186b77]" />
                      Etapas do Processo
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-bold text-slate-600 dark:text-zinc-400">
                      {getEtapasProgress(inspectAtv.etapas).done}/{inspectAtv.etapas.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {inspectAtv.etapas.map((et) => (
                      <button
                        key={et.id}
                        type="button"
                        disabled={inspectAtv.status === 'concluida'}
                        onClick={() => handleToggleEtapaInspect(inspectAtv, et.id)}
                        className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs transition ${
                          et.concluida
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-zinc-950/40 border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-200'
                        } ${inspectAtv.status !== 'concluida' ? 'cursor-pointer hover:border-[#186b77]' : 'cursor-default'}`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              et.concluida
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                            }`}
                          >
                            {et.concluida && <Check className="w-3 h-3" />}
                          </span>
                          <span className={et.concluida ? 'line-through opacity-80' : 'font-medium'}>
                            {et.titulo}
                          </span>
                        </span>
                        {et.concluidaEm && (
                          <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                            {formatShortTime(et.concluidaEm)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Evidências Antes & Depois */}
              {inspectAtv.status === 'concluida' ? (
                <div className="space-y-3">
                  <BeforeAfterCompare
                    fotosAntes={inspectFotosAntes}
                    fotosDepois={inspectFotosDepois}
                    onZoomImage={(url, label) => setZoomPhoto({ url, label })}
                  />

                  {inspectAtv.observacaoExecucao && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950/50 border border-slate-200 dark:border-zinc-800 space-y-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 block">
                        Observação da execução
                      </span>
                      <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                        {inspectAtv.observacaoExecucao}
                      </p>
                    </div>
                  )}

                  {/* Painel de Solicitação de Refação */}
                  {showRefacaoBox && (
                    <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2.5">
                      <Label className="text-xs font-extrabold text-rose-900 dark:text-rose-200 block">
                        Descreva o motivo da refação (visível ao funcionário):
                      </Label>
                      <Textarea
                        rows={2}
                        value={refacaoMotivo}
                        onChange={(e) => setRefacaoMotivo(e.target.value)}
                        placeholder="Ex: Faltou limpar os vidros da cabine e secar o convés..."
                        className="text-xs bg-card border-rose-300 dark:border-rose-700 rounded-xl"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowRefacaoBox(false)}
                          className="rounded-lg text-xs font-bold"
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isActionLoading}
                          onClick={() => handleValidarAtividade(inspectAtv, 'refacao')}
                          className="rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
                        >
                          Confirmar Refação
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <form id="gestor-concluir-form" onSubmit={handleConcluirAtividadeGestor} className="space-y-4">
                  <AtividadePhotoCaptureGrid
                    phase="antes"
                    title="Fotos de ANTES"
                    required={getExigenciaFoto(inspectAtv) === 'antes_e_depois'}
                    photos={inspectFotosAntes}
                    actorName={gestorNome}
                    onChange={(next) => {
                      setInspectFotosAntes(next);
                      void syncProgresso(inspectAtv, { fotosAntes: next });
                    }}
                    onZoom={(url, label) => setZoomPhoto({ url, label })}
                  />

                  <AtividadePhotoCaptureGrid
                    phase="depois"
                    title="Fotos de DEPOIS (Entrega)"
                    required={getExigenciaFoto(inspectAtv) !== 'nenhuma'}
                    photos={inspectFotosDepois}
                    actorName={gestorNome}
                    onChange={(next) => {
                      setInspectFotosDepois(next);
                      void syncProgresso(inspectAtv, { fotosDepois: next });
                    }}
                    onZoom={(url, label) => setZoomPhoto({ url, label })}
                  />

                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                      Observações de Execução / Conferência (Opcional)
                    </Label>
                    <Textarea
                      rows={2}
                      value={inspectObservacao}
                      onChange={(e) => setInspectObservacao(e.target.value)}
                      placeholder="Registre observações sobre a execução..."
                      className="text-xs bg-muted/50 rounded-xl"
                    />
                  </div>
                </form>
              )}

              {/* Linha do Tempo / Auditoria */}
              {Array.isArray(inspectAtv.historicoEventos) && inspectAtv.historicoEventos.length > 0 && (
                <div className="border-t border-slate-200 dark:border-zinc-800 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowTimeline((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-bold text-slate-700 dark:text-zinc-300 py-1 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <History className="w-4 h-4 text-[#186b77]" />
                      Histórico do Processo ({inspectAtv.historicoEventos.length} eventos)
                    </span>
                    {showTimeline ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {showTimeline && (
                    <div className="mt-2 space-y-2 pl-2 border-l border-slate-200 dark:border-zinc-700">
                      {inspectAtv.historicoEventos.map((ev) => (
                        <div key={ev.id} className="text-[11px] flex items-start justify-between gap-3">
                          <div>
                            <span className="font-bold text-slate-900 dark:text-zinc-100 uppercase">
                              {ev.tipo.replace('_', ' ')}
                            </span>{' '}
                            <span className="text-slate-600 dark:text-zinc-400">por {ev.atorNome}</span>
                            {ev.detalhe && (
                              <div className="text-slate-500 dark:text-zinc-400">{ev.detalhe}</div>
                            )}
                          </div>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                            {formatTimeTimestamp(ev.timestamp)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Rodapé de Ações */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              {inspectAtv.status === 'pendente' && (
                <>
                  <button
                    type="button"
                    onClick={closeInspectModal}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 cursor-pointer"
                  >
                    Fechar
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => handleIniciarAtividadeGestor(inspectAtv)}
                      className="px-4 py-2.5 rounded-xl bg-[#186b77] hover:bg-[#135660] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Iniciar Processo
                    </button>
                    <button
                      type="submit"
                      form="gestor-concluir-form"
                      disabled={isActionLoading}
                      className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      Concluir Direto
                    </button>
                  </div>
                </>
              )}

              {inspectAtv.status === 'em_andamento' && (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => setShowPausePicker((v) => !v)}
                      className="px-3.5 py-2.5 rounded-xl border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-xs font-bold text-orange-900 dark:text-orange-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pausar
                    </button>
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => handleReabrirAtividade(inspectAtv)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reiniciar
                    </button>
                  </div>
                  <button
                    type="submit"
                    form="gestor-concluir-form"
                    disabled={isActionLoading}
                    className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    Concluir Processo
                  </button>
                </>
              )}

              {inspectAtv.status === 'pausada' && (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => handleReabrirAtividade(inspectAtv)}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reiniciar
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => handleRetomarGestor(inspectAtv)}
                      className="px-4 py-2.5 rounded-xl bg-[#186b77] hover:bg-[#135660] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Retomar Execução
                    </button>
                    <button
                      type="submit"
                      form="gestor-concluir-form"
                      disabled={isActionLoading}
                      className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      Concluir
                    </button>
                  </div>
                </>
              )}

              {inspectAtv.status === 'concluida' && (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => setShowRefacaoBox((v) => !v)}
                    className="px-4 py-2.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-xs font-bold text-rose-900 dark:text-rose-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Solicitar Refação
                  </button>
                  <div className="flex items-center gap-2">
                    {inspectAtv.validacaoStatus !== 'aprovada' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isActionLoading}
                        onClick={() => handleValidarAtividade(inspectAtv, 'aprovada')}
                        className="px-4 py-2.5 h-10 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Aprovar Conferência
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      onClick={closeInspectModal}
                      className="px-4 py-2.5 h-10 rounded-xl text-xs font-bold"
                    >
                      Fechar
                    </Button>
                  </div>
                </>
              )}
            </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* MODAL CRIAR / EDITAR PROCESSO OU RECORRÊNCIA */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-2xl w-[calc(100%-2rem)] max-h-[92dvh] p-0 gap-0 flex flex-col overflow-hidden rounded-2xl">
          <DialogHeader className="px-5 py-4 border-b border-border bg-muted/50 shrink-0 pr-12">
            <DialogTitle className="text-base font-extrabold text-foreground">
              {editingId ? 'Editar Processo Operacional' : 'Novo Processo Operacional'}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Configure responsável, meta de tempo, etapas e política de fotos Antes &amp; Depois.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveForm} className="p-5 space-y-4 overflow-y-auto flex-1">
            {/* Modelos Rápidos da Marina (apenas ao criar) */}
            {!editingId && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-muted-foreground block">
                  Modelos rápidos da Marina (preenche título, meta e etapas):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PROCESS_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyProcessPreset(preset)}
                      className="px-2.5 py-1.5 rounded-lg border border-border bg-muted/50 hover:border-primary text-[11px] font-bold text-foreground cursor-pointer transition"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Classe Destino */}
            <div className="space-y-1.5">
              <Label className="block text-xs font-bold text-foreground">
                Classe de Funcionários Responsável *
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setClasseDestino('marinheiro')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                    classeDestino === 'marinheiro'
                      ? 'bg-sky-800 text-white border-sky-800'
                      : 'bg-muted/50 text-foreground border-border'
                  }`}
                >
                  <Anchor className="w-4 h-4" />
                  Marinheiro
                </button>
                <button
                  type="button"
                  onClick={() => setClasseDestino('servicos_gerais')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                    classeDestino === 'servicos_gerais'
                      ? 'bg-teal-800 text-white border-teal-800'
                      : 'bg-muted/50 text-foreground border-border'
                  }`}
                >
                  <Wrench className="w-4 h-4" />
                  Serviços Gerais
                </button>
              </div>
            </div>

            {/* Título */}
            <div className="space-y-1.5">
              <Label className="block text-xs font-bold text-foreground">
                Título do Processo / Atividade *
              </Label>
              <Input
                type="text"
                required
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Lavar píer flutuante, Limpeza dos banheiros, Conferir amarras..."
                className="h-9 text-xs bg-muted/50 rounded-xl"
              />
            </div>

            {/* Descrição */}
            <div className="space-y-1.5">
              <Label className="block text-xs font-bold text-foreground">
                Instruções / Detalhes (Opcional)
              </Label>
              <Textarea
                rows={2}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Descreva os pontos de atenção para execução e conferência..."
                className="text-xs bg-muted/50 rounded-xl"
              />
            </div>

            {/* Setor / Embarcação */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground">
                  Setor / Área da Marina
                </Label>
                <Input
                  type="text"
                  list="setores-marina-list"
                  value={setorLocal}
                  onChange={(e) => setSetorLocal(e.target.value)}
                  placeholder="Ex: Píer Principal, Banheiros..."
                  className="h-9 text-xs bg-muted/50 rounded-xl"
                />
                <datalist id="setores-marina-list">
                  {SETORES_SUGERIDOS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground">
                  Embarcação Vinculada (Opcional)
                </Label>
                <Select
                  value={embarcacaoId || '__none__'}
                  onValueChange={(v) => setEmbarcacaoId(v === '__none__' ? '' : v)}
                >
                  <SelectTrigger className="w-full h-9 text-xs bg-muted/50 rounded-xl">
                    <SelectValue placeholder="Sem embarcação específica" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Sem embarcação específica</SelectItem>
                    {boats.map((b) => {
                      const code = getBoatCode(b);
                      return (
                        <SelectItem key={b.id} value={b.id}>
                          {b.nome} {code && code !== b.nome ? `(${code})` : ''}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Funcionário & Prioridade */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground">
                  Designar Funcionário (Opcional)
                </Label>
                <Select
                  value={funcionarioDestinoId || '__none__'}
                  onValueChange={(v) => setFuncionarioDestinoId(v === '__none__' ? '' : v)}
                >
                  <SelectTrigger className="w-full h-9 text-xs bg-muted/50 rounded-xl">
                    <SelectValue placeholder="Livre para a classe (1º que iniciar assume)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Livre para a classe (1º que iniciar assume)</SelectItem>
                    {equipeMarina.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Equipe Marina &amp; Serviços Gerais</SelectLabel>
                        {equipeMarina.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.nome} {c.cargo ? `(${c.cargo})` : ''}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                    {outrosColaboradores.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Outros Colaboradores</SelectLabel>
                        {outrosColaboradores.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.nome} {c.cargo ? `(${c.cargo})` : ''}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground">
                  Prioridade
                </Label>
                <Select
                  value={prioridade}
                  onValueChange={(v) => setPrioridade(v as PrioridadeAtividadeOperacional)}
                >
                  <SelectTrigger className="w-full h-9 text-xs bg-muted/50 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="baixa">Baixa</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="alta">Alta</SelectItem>
                    <SelectItem value="urgente">Urgente</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Tempo Estimado & Política de Fotos Antes/Depois */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-2">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Timer className="w-4 h-4 text-primary" />
                  Tempo Estimado (minutos)
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={480}
                  value={tempoEstimadoMinutos}
                  onChange={(e) => setTempoEstimadoMinutos(e.target.value)}
                  placeholder="Ex: 30"
                  className="h-9 text-xs font-mono tabular-nums bg-card rounded-xl"
                />
                <div className="flex flex-wrap gap-1">
                  {TEMPO_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTempoEstimadoMinutos(String(m))}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono tabular-nums font-bold border cursor-pointer ${
                        tempoEstimadoMinutos === String(m)
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-muted-foreground border-border'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-2">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-primary" />
                  Exigência de Fotos
                </Label>
                <div className="space-y-1.5">
                  {(
                    [
                      { id: 'antes_e_depois', label: 'Antes e Depois (Obrigatórias)' },
                      { id: 'depois', label: 'Somente Foto Depois (Entrega)' },
                      { id: 'nenhuma', label: 'Opcional (Sem bloqueio)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setExigenciaFoto(opt.id)}
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        exigenciaFoto === opt.id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground border-border'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Etapas do Processo */}
            <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-2.5">
              <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <ListChecks className="w-4 h-4 text-primary" />
                Etapas / Sub-checklist do Processo (Opcional)
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  value={novaEtapaInput}
                  onChange={(e) => setNovaEtapaInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEtapaForm();
                    }
                  }}
                  placeholder="Ex: Enxaguar convés com água doce..."
                  className="flex-1 h-9 text-xs bg-card rounded-xl"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddEtapaForm}
                  className="h-9 rounded-xl text-xs font-bold"
                >
                  Adicionar
                </Button>
              </div>

              {etapasForm.length > 0 && (
                <div className="space-y-1.5">
                  {etapasForm.map((et, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs"
                    >
                      <span className="font-medium text-foreground">
                        <span className="font-mono tabular-nums text-muted-foreground mr-1.5">{idx + 1}.</span>
                        {et}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEtapasForm((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-muted-foreground hover:text-destructive cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Programação / Frequência */}
            <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-3">
              <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Repeat className="w-4 h-4 text-primary" />
                Frequência / Programação
              </Label>

              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    { id: 'avulsa', label: 'Avulsa' },
                    { id: 'diaria', label: 'Diária' },
                    { id: 'semanal', label: 'Semanal' },
                    { id: 'quinzenal', label: 'Quinzenal' },
                    { id: 'mensal', label: 'Mensal' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(editingId) && editingModo === 'avulsa' && opt.id !== 'avulsa'}
                    onClick={() => setFrequencia(opt.id)}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      frequencia === opt.id
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-foreground border-border'
                    } disabled:opacity-40`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {frequencia === 'semanal' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {DIAS_SEMANA.map((d) => {
                    const active = diasSemana.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggleDiaSemana(d.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-foreground text-background border-foreground'
                            : 'bg-card text-foreground border-border'
                        }`}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
              )}

              {frequencia === 'mensal' && (
                <div className="flex items-center gap-3 pt-1">
                  <Label className="text-xs font-bold text-foreground">
                    Dia do mês (1 a 31):
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={diaMes}
                    onChange={(e) => setDiaMes(Number(e.target.value) || 1)}
                    className="w-20 h-9 text-xs bg-card rounded-xl font-bold"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <Label className="block text-[11px] font-bold text-muted-foreground">
                    {frequencia === 'avulsa' ? 'Data do Processo' : 'Data de Início'}
                  </Label>
                  <Input
                    type="date"
                    value={dataProgramada}
                    onChange={(e) => setDataProgramada(e.target.value)}
                    className="h-9 text-xs bg-card rounded-xl font-semibold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="block text-[11px] font-bold text-muted-foreground">
                    Horário Limite (Opcional)
                  </Label>
                  <Input
                    type="time"
                    value={horarioLimite}
                    onChange={(e) => setHorarioLimite(e.target.value)}
                    className="h-9 text-xs bg-card rounded-xl font-semibold"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsModalOpen(false)}
                className="px-4 h-10 rounded-xl text-xs font-bold"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className="px-5 h-10 rounded-xl text-xs font-bold"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Salvar Processo
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL ZOOM DA FOTO COM ZOOMABLE IMAGE */}
      <Dialog open={Boolean(zoomPhoto)} onOpenChange={(open) => { if (!open) setZoomPhoto(null); }}>
        <DialogContent className="max-w-4xl w-[calc(100%-2rem)] h-[85vh] bg-zinc-950 border-zinc-800 text-white p-4 flex flex-col gap-3 [&>button[data-slot=dialog-close]]:text-zinc-300 [&>button[data-slot=dialog-close]]:hover:bg-white/10 [&>button[data-slot=dialog-close]]:hover:text-white">
          <DialogTitle className="text-xs font-bold text-white pr-10">
            {zoomPhoto?.label || 'Evidência Fotográfica'}
          </DialogTitle>
          {zoomPhoto && (
            <div className="flex-1 min-h-0 flex items-center justify-center">
              <ZoomableImage
                src={zoomPhoto.url}
                alt={zoomPhoto.label || 'Conferência'}
                className="max-h-full max-w-full rounded-xl"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {ConfirmDialogElement}
    </div>
  );
}
