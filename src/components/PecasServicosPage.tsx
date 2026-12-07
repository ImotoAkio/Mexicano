import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Ship,
  Search,
  RefreshCw,
  ClipboardList,
  FileText,
  Clock,
  CheckCircle,
  Wrench,
  AlertTriangle,
  ChevronRight,
  Plus,
  DollarSign,
  Calendar,
  User,
  Building2,
  Filter,
  ArrowRight,
  Sparkles,
  Package,
  X,
  LayoutGrid,
  List,
  Camera,
  MapPin,
  TrendingUp,
  Lock,
  MessageSquare,
  Send
} from 'lucide-react';
import { Chamado, Embarcacao, Cliente, Manutencao, Mecanico, Fornecedor, ModoBloqueioOS, Reserva } from '../types';
import { getBoatCode, doesOSBlockBoat } from '../utils/boatUtils';
import { getHorimetroSettings, calcularStatusRevisao } from '../utils/horimetroUtils';
import {
  getDeadlineInfo,
  getStageAgeDays,
  getConflictingReservations,
  formatDateBR
} from '../utils/maintenanceUtils';
import {
  getOSBlockDuration,
  getClientFollowupStatus,
  buildBlockedBoatsSummary,
  BlockedBoatSummary
} from '../utils/maintenanceFollowup';
import { chamadoDB, boatDB, clientDB, maintenanceDB, mecanicoDB, fornecedorDB, reservationDB, syncWithRemote } from '../db';
import UserAvatarMenu from './header/UserAvatarMenu';
import ServicoDetalhesModal from './pecas/ServicoDetalhesModal';
import FornecedoresModal from './pecas/FornecedoresModal';

// ─── Tab definitions ───
type TabId = 'triagem' | 'orcamento' | 'aprovacao' | 'aguardando_peca' | 'execucao' | 'finalizados' | 'reprovados';

interface TabDef {
  id: TabId;
  label: string;
  icon: React.ElementType;
}

const TABS: TabDef[] = [
  { id: 'triagem',         label: 'Triagem',          icon: ClipboardList },
  { id: 'orcamento',       label: 'Orçamento',        icon: DollarSign },
  { id: 'aprovacao',       label: 'Aprovação',        icon: Clock },
  { id: 'aguardando_peca', label: 'Aguardando Peça',  icon: Package },
  { id: 'execucao',        label: 'Em Serviço',       icon: Wrench },
  { id: 'finalizados',     label: 'Finalizados',      icon: CheckCircle },
  { id: 'reprovados',      label: 'Reprovados',       icon: X },
];

const KANBAN_STAGE_TABS: TabDef[] = TABS.filter(t => t.id !== 'reprovados');

const KANBAN_STAGE_STYLE: Record<TabId, { dot: string; activeBg: string }> = {
  triagem:         { dot: 'bg-slate-500',   activeBg: 'bg-slate-100' },
  orcamento:       { dot: 'bg-sky-500',     activeBg: 'bg-sky-50' },
  aprovacao:       { dot: 'bg-amber-500',   activeBg: 'bg-amber-50' },
  aguardando_peca: { dot: 'bg-orange-500',  activeBg: 'bg-orange-50' },
  execucao:        { dot: 'bg-teal-600',    activeBg: 'bg-teal-50' },
  finalizados:     { dot: 'bg-emerald-600', activeBg: 'bg-emerald-50' },
  reprovados:      { dot: 'bg-rose-500',    activeBg: 'bg-rose-50' },
};

// ─── Urgency helpers ───
function urgencyBadge(urgencia: string) {
  const map: Record<string, string> = {
    critica: 'bg-red-50 text-red-700 border-red-200',
    alta:    'bg-red-50 text-red-600 border-red-100',
    media:   'bg-slate-100 text-slate-700 border-slate-200',
    baixa:   'bg-slate-50 text-slate-600 border-slate-200',
  };
  return map[urgencia] || map.baixa;
}

function statusLabel(status: string) {
  const map: Record<string, { label: string; cls: string; Icon: React.ElementType }> = {
    pendente:              { label: 'Pendente',              cls: 'text-slate-700 bg-slate-100 border-slate-200',  Icon: Clock },
    em_analise:            { label: 'Em Análise',            cls: 'text-slate-800 bg-slate-100 border-slate-200',  Icon: Search },
    aguardando_orcamento:  { label: 'Aguardando Orçamento',  cls: 'text-slate-800 bg-slate-100 border-slate-200',  Icon: DollarSign },
    aguardando_aprovacao:  { label: 'Aguardando Aprovação',  cls: 'text-slate-800 bg-slate-100 border-slate-200',  Icon: Clock },
    aguardando_peca:       { label: 'Aguardando Peça',       cls: 'text-amber-800 bg-amber-50 border-amber-200',    Icon: Package },
    em_execucao:           { label: 'Em Execução',           cls: 'text-slate-900 bg-slate-100 border-slate-300 font-semibold', Icon: Wrench },
    concluido:             { label: 'Concluído',             cls: 'text-slate-600 bg-slate-50 border-slate-200',   Icon: CheckCircle },
    os_gerada:             { label: 'OS Gerada',             cls: 'text-slate-800 bg-slate-100 border-slate-200',  Icon: FileText },
    reprovado:             { label: 'Reprovado',             cls: 'text-red-700 bg-red-50 border-red-200',        Icon: X },
  };
  const s = map[status] || { label: status, cls: 'text-slate-700 bg-slate-50 border-slate-200', Icon: Clock };
  return s;
}

// ─── Main Component ───
interface PecasServicosPageProps {
  initialOSId?: string | null;
  onConsumeInitialOS?: () => void;
  onNavigateToIndicadores?: () => void;
}

export default function PecasServicosPage({ initialOSId, onConsumeInitialOS, onNavigateToIndicadores }: PecasServicosPageProps) {
  const [chamados, setChamados] = useState<Chamado[]>([]);
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [manutencoes, setManutencoes] = useState<Manutencao[]>([]);
  const [mecanicos, setMecanicos] = useState<Mecanico[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [reservations, setReservations] = useState<Reserva[]>([]);
  const [showFornecedoresModal, setShowFornecedoresModal] = useState(false);

  const [viewMode, setViewMode] = useState<'kanban' | 'abas'>(() => {
    try {
      const saved = localStorage.getItem('pecas_servicos_view_mode');
      if (saved === 'abas' || saved === 'kanban') return saved;
      return typeof window !== 'undefined' && window.innerWidth < 768 ? 'abas' : 'kanban';
    } catch {
      return typeof window !== 'undefined' && window.innerWidth < 768 ? 'abas' : 'kanban';
    }
  });
  const handleViewModeChange = (mode: 'kanban' | 'abas') => {
    setViewMode(mode);
    try { localStorage.setItem('pecas_servicos_view_mode', mode); } catch {}
  };

  const [activeTab, setActiveTab] = useState<TabId>('triagem');
  const [searchTerm, setSearchTerm] = useState('');
  const [urgenciaFilter, setUrgenciaFilter] = useState<string>('todos');
  const [boatFilter, setBoatFilter] = useState<string>('todos');
  const [oficinaFilter, setOficinaFilter] = useState<string>('todos');
  const [origemFilter, setOrigemFilter] = useState<string>('todos');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [onlyOverdue, setOnlyOverdue] = useState<boolean>(false);
  const [onlyNeedsReturn, setOnlyNeedsReturn] = useState<boolean>(false);
  const [showBlockedPanel, setShowBlockedPanel] = useState<boolean>(false);
  const [showFinalizadosInKanban, setShowFinalizadosInKanban] = useState(false);
  const [onlyWithItems, setOnlyWithItems] = useState(false);

  // Modal state
  const [selectedChamadoId, setSelectedChamadoId] = useState<string | null>(null);
  const [selectedOSId, setSelectedOSId] = useState<string | null>(null);
  const [initialFocusSection, setInitialFocusSection] = useState<'retorno' | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Nova OS / Revisão Direta Modal
  const [showNewOSModal, setShowNewOSModal] = useState(false);
  const [newOSBoatId, setNewOSBoatId] = useState('');
  const [newOSTipo, setNewOSTipo] = useState<'revisao_periodica' | 'corretiva' | 'estetica' | 'dano'>('revisao_periodica');
  const [newOSTitulo, setNewOSTitulo] = useState('');
  const [newOSDescricao, setNewOSDescricao] = useState('');
  const [newOSUrgencia, setNewOSUrgencia] = useState<'baixa' | 'media' | 'alta' | 'critica'>('media');
  const [newOSModoBloqueio, setNewOSModoBloqueio] = useState<ModoBloqueioOS>('na_execucao');
  const [newOSRequerAprovacao, setNewOSRequerAprovacao] = useState(false);
  const [creatingOS, setCreatingOS] = useState(false);

  const selectedChamado = useMemo(() => {
    if (!selectedChamadoId) return null;
    return chamados.find(c => c.id === selectedChamadoId) || null;
  }, [chamados, selectedChamadoId]);

  const selectedOS = useMemo(() => {
    if (!selectedOSId) return null;
    return manutencoes.find(m => m.id === selectedOSId) || null;
  }, [manutencoes, selectedOSId]);

  const loadData = useCallback(() => {
    setChamados(chamadoDB.getAll());
    setEmbarcacoes(boatDB.getAll());
    setClientes(clientDB.getAll());
    setManutencoes(maintenanceDB.getAll());
    setMecanicos(mecanicoDB.getAll());
    setFornecedores(fornecedorDB.getAll());
    setReservations(reservationDB.getAll());
  }, []);

  const handleManualRefresh = async () => {
    setIsSyncing(true);
    try {
      await syncWithRemote(true);
      loadData();
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  useEffect(() => {
    if (!initialOSId) return;
    const os = manutencoes.find(m => m.id === initialOSId);
    if (os) {
      const targetTab: TabId =
        os.status === 'aguardando_orcamento' ? 'orcamento' :
        os.status === 'aguardando_aprovacao' ? 'aprovacao' :
        os.status === 'aguardando_peca' ? 'aguardando_peca' :
        os.status === 'em_execucao' ? 'execucao' :
        os.status === 'concluido' ? 'finalizados' :
        os.status === 'reprovado' ? 'reprovados' : 'orcamento';
      setActiveTab(targetTab);
      setSelectedOSId(os.id);
      setSelectedChamadoId(null);
      onConsumeInitialOS?.();
    } else {
      loadData();
    }
  }, [initialOSId, manutencoes, loadData, onConsumeInitialOS]);

  const applyNewOSTypeDefaults = (tipo: 'revisao_periodica' | 'corretiva' | 'estetica' | 'dano', boatId: string) => {
    setNewOSTipo(tipo);
    const boat = embarcacoes.find(b => b.id === boatId);
    const code = boat ? getBoatCode(boat) : '';
    if (tipo === 'revisao_periodica') {
      const info = boat ? calcularStatusRevisao(boat, manutencoes, getHorimetroSettings()) : null;
      setNewOSTitulo(boat ? `Revisão Periódica (${info?.proximaRevisaoHoras || 0}h) — ${code}` : 'Revisão Periódica');
      setNewOSModoBloqueio('na_execucao');
      setNewOSRequerAprovacao(false);
    } else if (tipo === 'estetica') {
      setNewOSTitulo('');
      setNewOSModoBloqueio('nao_bloqueia');
      setNewOSRequerAprovacao(true);
    } else {
      setNewOSTitulo('');
      setNewOSModoBloqueio('imediato');
      setNewOSRequerAprovacao(true);
    }
  };

  const openNewOSModal = () => {
    const defaultBoatId = embarcacoes[0]?.id || '';
    setNewOSBoatId(defaultBoatId);
    setNewOSDescricao('');
    setNewOSUrgencia('media');
    applyNewOSTypeDefaults('revisao_periodica', defaultBoatId);
    setShowNewOSModal(true);
  };

  const handleCreateDirectOS = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOSBoatId) {
      alert('Selecione uma embarcação.');
      return;
    }
    const boat = embarcacoes.find(b => b.id === newOSBoatId);
    if (!boat) return;
    setCreatingOS(true);
    try {
      const info = calcularStatusRevisao(boat, manutencoes, getHorimetroSettings());
      const nowIso = new Date().toISOString();
      const tituloFinal = newOSTitulo.trim() || (
        newOSTipo === 'revisao_periodica'
          ? `Revisão Periódica (${info.proximaRevisaoHoras}h) — ${getBoatCode(boat)}`
          : newOSTipo === 'estetica'
          ? `Serviço Estético / Acabamento — ${getBoatCode(boat)}`
          : newOSTipo === 'dano'
          ? `Reparo de Dano — ${getBoatCode(boat)}`
          : `Manutenção Corretiva — ${getBoatCode(boat)}`
      );

      const created = await maintenanceDB.createAsync({
        embarcacaoId: boat.id,
        titulo: tituloFinal,
        tituloChamado: tituloFinal,
        descricaoServico: newOSDescricao.trim() || (
          newOSTipo === 'revisao_periodica'
            ? `Revisão periódica programada por horímetro.\nHorímetro atual: ${boat.horasMotor || 0}h | Intervalo: ${info.intervalo}h | Meta: ${info.proximaRevisaoHoras}h.`
            : tituloFinal
        ),
        origemServico: newOSTipo === 'revisao_periodica' ? 'revisao_periodica' : 'avulso',
        categoria: newOSTipo === 'revisao_periodica' ? 'revisao_periodica' : 'corretiva',
        status: 'aguardando_orcamento',
        urgencia: newOSUrgencia,
        modoBloqueio: newOSModoBloqueio,
        modalidadeCobranca: newOSTipo === 'dano' ? 'dano_individual' : 'rateio_cotistas',
        incluirCotaAdministradora: false,
        requerAprovacao: newOSRequerAprovacao,
        quorumMinimoAprovacao: newOSTipo === 'dano' ? 1 : 3,
        horasMotorAtual: boat.horasMotor || 0,
        proximaRevisaoHoras: newOSTipo === 'revisao_periodica' ? (boat.horasMotor || 0) + info.intervalo : undefined,
        dataSaida: nowIso.split('T')[0],
        gerarFinanceiro: false,
      });

      if (newOSModoBloqueio === 'imediato') {
        boatDB.update(boat.id, {
          statusOperacional: 'em_manutencao',
          motivoStatus: `Manutenção OS ${created.codigoOS} — ${tituloFinal}`,
          dataAlteracaoStatus: nowIso,
          emManutencao: true,
        });
      }

      setShowNewOSModal(false);
      setNewOSTitulo('');
      setNewOSDescricao('');
      loadData();
      setActiveTab('orcamento');
      setSelectedOSId(created.id);
      setSelectedChamadoId(null);
    } catch (err: any) {
      console.error('Erro ao criar OS direta:', err);
      alert(err?.message || 'Erro ao criar Ordem de Serviço.');
    } finally {
      setCreatingOS(false);
    }
  };

  // ─── Metrics ───
  const metrics = useMemo(() => {
    const activeChamados = chamados.filter(c => c.status === 'pendente' || c.status === 'em_analise');
    const aguardandoOrc = manutencoes.filter(m => m.status === 'aguardando_orcamento');
    const aguardandoAprov = manutencoes.filter(m => m.status === 'aguardando_aprovacao');
    const aguardandoPeca = manutencoes.filter(m => m.status === 'aguardando_peca');
    const emExecucao = manutencoes.filter(m => m.status === 'em_execucao');
    const concluidos = manutencoes.filter(m => m.status === 'concluido');
    const reprovados = manutencoes.filter(m => m.status === 'reprovado');

    return {
      triagem: activeChamados.length,
      orcamento: aguardandoOrc.length,
      aprovacao: aguardandoAprov.length,
      aguardando_peca: aguardandoPeca.length,
      execucao: emExecucao.length,
      finalizados: concluidos.length,
      reprovados: reprovados.length,
    };
  }, [chamados, manutencoes]);

  const overdueCount = useMemo(() => {
    return manutencoes.filter(m => {
      const dl = getDeadlineInfo(m.prazoEntrega, m.status);
      return dl.status === 'overdue' || dl.status === 'today';
    }).length;
  }, [manutencoes]);

  const blockedBoats: BlockedBoatSummary[] = useMemo(
    () => buildBlockedBoatsSummary(embarcacoes, manutencoes, reservations),
    [embarcacoes, manutencoes, reservations]
  );

  const blockedUrgentCount = useMemo(
    () => blockedBoats.filter(b => b.needsFollowup || !b.hasForecast || b.forecastStatus === 'overdue').length,
    [blockedBoats]
  );

  const needsReturnCount = useMemo(() => {
    return manutencoes.filter(m => {
      if (m.status === 'concluido' || m.status === 'reprovado') return false;
      const fu = getClientFollowupStatus(m);
      const missingForecast = doesOSBlockBoat(m) && !(m.prazoEntrega || m.previsaoTermino);
      return fu.needsAttention || missingForecast;
    }).length;
  }, [manutencoes]);

  const oficinaOptions = useMemo(() => {
    const names = new Set<string>();
    manutencoes.forEach(m => {
      if (m.oficinaNome && m.oficinaNome.trim()) names.add(m.oficinaNome.trim());
    });
    fornecedores.forEach(f => {
      const n = (f.nomeFantasia || f.razaoSocial || '').trim();
      if (n) names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [manutencoes, fornecedores]);

  // ─── Unified filtering across Kanban & Abas ───
  type CardItem = { type: 'chamado'; data: Chamado } | { type: 'os'; data: Manutencao };

  const applyCommonFilters = useCallback((items: CardItem[]): CardItem[] => {
    let result = items;

    if (searchTerm.trim()) {
      const term = searchTerm.trim().toLowerCase();
      result = result.filter(item => {
        if (item.type === 'chamado') {
          const c = item.data;
          const boat = embarcacoes.find(b => b.id === c.embarcacaoId);
          return (
            (c.codigoChamado || '').toLowerCase().includes(term) ||
            (c.titulo || '').toLowerCase().includes(term) ||
            (c.descricaoAvaria || '').toLowerCase().includes(term) ||
            (c.solicitanteNome || '').toLowerCase().includes(term) ||
            (boat?.nome || '').toLowerCase().includes(term) ||
            getBoatCode(boat).toLowerCase().includes(term)
          );
        } else {
          const m = item.data;
          const boat = embarcacoes.find(b => b.id === m.embarcacaoId);
          return (
            (m.codigoOS || '').toLowerCase().includes(term) ||
            (m.tituloChamado || '').toLowerCase().includes(term) ||
            (m.titulo || '').toLowerCase().includes(term) ||
            (m.descricaoServico || '').toLowerCase().includes(term) ||
            (m.oficinaNome || '').toLowerCase().includes(term) ||
            (m.responsavelInterno || '').toLowerCase().includes(term) ||
            (boat?.nome || '').toLowerCase().includes(term) ||
            getBoatCode(boat).toLowerCase().includes(term)
          );
        }
      });
    }

    if (urgenciaFilter !== 'todos') {
      result = result.filter(item => item.data.urgencia === urgenciaFilter);
    }

    if (boatFilter !== 'todos') {
      result = result.filter(item => item.data.embarcacaoId === boatFilter);
    }

    if (oficinaFilter !== 'todos') {
      result = result.filter(item => {
        if (item.type === 'chamado') return false;
        return (item.data.oficinaNome || '').trim().toLowerCase() === oficinaFilter.toLowerCase();
      });
    }

    if (origemFilter !== 'todos') {
      result = result.filter(item => {
        if (item.type === 'chamado') return origemFilter === 'chamado';
        const orig = item.data.origemServico || (item.data.chamadoId ? 'chamado' : (item.data.categoria === 'revisao_periodica' ? 'revisao_periodica' : 'avulso'));
        return orig === origemFilter;
      });
    }

    if (onlyOverdue) {
      result = result.filter(item => {
        if (item.type === 'chamado') return false;
        const dl = getDeadlineInfo(item.data.prazoEntrega, item.data.status);
        return dl.status === 'overdue' || dl.status === 'today';
      });
    }

    if (onlyNeedsReturn) {
      result = result.filter(item => {
        if (item.type === 'chamado') return false;
        if (item.data.status === 'concluido' || item.data.status === 'reprovado') return false;
        const fu = getClientFollowupStatus(item.data);
        const missingForecast = doesOSBlockBoat(item.data) && !(item.data.prazoEntrega || item.data.previsaoTermino);
        return fu.needsAttention || missingForecast;
      });
    }

    return result;
  }, [embarcacoes, searchTerm, urgenciaFilter, boatFilter, oficinaFilter, origemFilter, onlyOverdue, onlyNeedsReturn]);

  const filteredItemsByStage = useMemo((): Record<TabId, CardItem[]> => {
    const raw: Record<TabId, CardItem[]> = {
      triagem: chamados
        .filter(c => c.status === 'pendente' || c.status === 'em_analise')
        .map(c => ({ type: 'chamado' as const, data: c })),
      orcamento: manutencoes
        .filter(m => m.status === 'aguardando_orcamento')
        .map(m => ({ type: 'os' as const, data: m })),
      aprovacao: manutencoes
        .filter(m => m.status === 'aguardando_aprovacao')
        .map(m => ({ type: 'os' as const, data: m })),
      aguardando_peca: manutencoes
        .filter(m => m.status === 'aguardando_peca')
        .map(m => ({ type: 'os' as const, data: m })),
      execucao: manutencoes
        .filter(m => m.status === 'em_execucao')
        .map(m => ({ type: 'os' as const, data: m })),
      finalizados: manutencoes
        .filter(m => m.status === 'concluido')
        .map(m => ({ type: 'os' as const, data: m })),
      reprovados: manutencoes
        .filter(m => m.status === 'reprovado')
        .map(m => ({ type: 'os' as const, data: m })),
    };

    return {
      triagem: applyCommonFilters(raw.triagem),
      orcamento: applyCommonFilters(raw.orcamento),
      aprovacao: applyCommonFilters(raw.aprovacao),
      aguardando_peca: applyCommonFilters(raw.aguardando_peca),
      execucao: applyCommonFilters(raw.execucao),
      finalizados: applyCommonFilters(raw.finalizados),
      reprovados: applyCommonFilters(raw.reprovados),
    };
  }, [chamados, manutencoes, applyCommonFilters]);

  const tabItems = filteredItemsByStage[activeTab] || [];

  const visibleKanbanCols = useMemo(() => {
    const baseKanbanCols = showFinalizadosInKanban
      ? KANBAN_STAGE_TABS
      : KANBAN_STAGE_TABS.filter(t => t.id !== 'finalizados');
    const nonEmptyCols = onlyWithItems
      ? baseKanbanCols.filter(col => (filteredItemsByStage[col.id] || []).length > 0)
      : baseKanbanCols;
    return nonEmptyCols.length > 0 ? nonEmptyCols : baseKanbanCols;
  }, [showFinalizadosInKanban, onlyWithItems, filteredItemsByStage]);

  const activeOpenCount =
    metrics.triagem +
    metrics.orcamento +
    metrics.aprovacao +
    metrics.aguardando_peca +
    metrics.execucao;

  // ─── Handle card click ───
  const handleCardClick = (item: CardItem) => {
    setInitialFocusSection(null);
    if (item.type === 'chamado') {
      setSelectedChamadoId(item.data.id);
      setSelectedOSId(null);
    } else {
      setSelectedOSId(item.data.id);
      setSelectedChamadoId(null);
    }
  };

  const handleCloseModal = () => {
    setSelectedChamadoId(null);
    setSelectedOSId(null);
    setInitialFocusSection(null);
    loadData();
  };

  // ─── Tab badge count ───
  function getTabCount(tabId: TabId): number {
    return metrics[tabId] || 0;
  }

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
    urgenciaFilter !== 'todos' ||
    boatFilter !== 'todos' ||
    oficinaFilter !== 'todos' ||
    origemFilter !== 'todos' ||
    onlyOverdue ||
    onlyNeedsReturn
  );

  // ─── Render ───
  return (
    <div className="flex h-full min-h-0 min-w-0 w-full bg-slate-50 flex-col overflow-hidden font-sans">

      {/* ── Compact Single-Row Header ── */}
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 leading-tight truncate">
              Painel de Manutenções
            </h1>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0 font-mono">
              {activeOpenCount} em aberto
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => handleViewModeChange('kanban')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'kanban'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                title="Visão Kanban em colunas"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange('abas')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'abas'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                title="Visão por Abas e Grade"
              >
                <List className="w-3.5 h-3.5" />
                <span>Abas</span>
              </button>
            </div>

            <button
              onClick={openNewOSModal}
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
              title="Abrir Ordem de Serviço direta ou Revisão Periódica"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova OS</span>
            </button>

            <button
              onClick={() => setShowFornecedoresModal(true)}
              className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer flex items-center gap-1.5"
              title="Gerenciar Fornecedores, Prestadores de Serviço e Oficinas"
            >
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden lg:inline">Fornecedores</span>
              <span className="bg-slate-100 text-slate-700 text-[10px] font-mono font-bold px-1.5 py-0.2 rounded border border-slate-200">
                {fornecedores.length}
              </span>
            </button>

            {onNavigateToIndicadores && (
              <button
                type="button"
                onClick={onNavigateToIndicadores}
                className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer flex items-center gap-1.5"
                title="Abrir Indicadores, SLA e Relatórios Gerenciais"
              >
                <TrendingUp className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden lg:inline">Indicadores</span>
              </button>
            )}

            <button
              onClick={handleManualRefresh}
              disabled={isSyncing}
              className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
              title="Atualizar Dados"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
            <UserAvatarMenu />
          </div>
        </div>
      </header>

      {/* ── Compact Single-Row Filter Toolbar ── */}
      <div className="px-3 sm:px-4 py-2 bg-white border-b border-slate-200 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56 lg:w-64">
            <input
              type="text"
              placeholder="Buscar OS, barco, oficina..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-8 pl-8 pr-7 bg-slate-50 focus:bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:ring-1 focus:ring-slate-900 outline-none transition-all"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters(v => !v)}
            className={`md:hidden h-8 px-2.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 shrink-0 cursor-pointer ${
              showMobileFilters || hasActiveFilters || onlyWithItems
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filtros</span>
          </button>
          </div>

          <div className={`${showMobileFilters ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2 flex-1 min-w-0`}>
          <select
            value={boatFilter}
            onChange={(e) => setBoatFilter(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:ring-1 focus:ring-slate-900 w-full sm:w-auto sm:max-w-[175px] truncate"
          >
            <option value="todos">Todas embarcações</option>
            {embarcacoes.map(b => (
              <option key={b.id} value={b.id}>{getBoatCode(b)} — {b.modelo || b.nome}</option>
            ))}
          </select>

          <select
            value={oficinaFilter}
            onChange={(e) => setOficinaFilter(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:ring-1 focus:ring-slate-900 w-full sm:w-auto sm:max-w-[160px] truncate"
          >
            <option value="todos">Todas oficinas</option>
            {oficinaOptions.map(ofNome => (
              <option key={ofNome} value={ofNome}>{ofNome}</option>
            ))}
          </select>

          <select
            value={origemFilter}
            onChange={(e) => setOrigemFilter(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:ring-1 focus:ring-slate-900 w-full sm:w-auto sm:max-w-[140px]"
          >
            <option value="todos">Todas origens</option>
            <option value="chamado">Chamados</option>
            <option value="revisao_periodica">Revisões Periódicas</option>
            <option value="achado_revisao">Achados de Revisão</option>
            <option value="avulso">Avulso / Direto</option>
          </select>

          <select
            value={urgenciaFilter}
            onChange={(e) => setUrgenciaFilter(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:ring-1 focus:ring-slate-900 w-full sm:w-auto"
          >
            <option value="todos">Urgência: Todas</option>
            <option value="baixa">Urgência: Baixa</option>
            <option value="media">Urgência: Média</option>
            <option value="alta">Urgência: Alta</option>
            <option value="critica">Urgência: Crítica</option>
          </select>

          <div className="ml-auto flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowBlockedPanel(true)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                blockedUrgentCount > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  : blockedBoats.length > 0
                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Visualizar embarcações bloqueadas, tempo parado, previsão de liberação e retorno aos cotistas"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Bloqueadas ({blockedBoats.length})</span>
              {blockedUrgentCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setOnlyNeedsReturn(v => !v)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                onlyNeedsReturn
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : needsReturnCount > 0
                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Filtrar ordens que precisam de retorno ao cliente ou estão bloqueadas sem previsão"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Retorno ({needsReturnCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyOverdue(v => !v)}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                onlyOverdue
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : overdueCount > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Filtrar apenas serviços com prazo vencendo hoje ou atrasado"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Atrasados ({overdueCount})</span>
            </button>

            {viewMode === 'kanban' && (
              <>
                <button
                  type="button"
                  onClick={() => setOnlyWithItems(v => !v)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                    onlyWithItems
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                  title="Ocultar colunas vazias no quadro Kanban"
                >
                  <span>Só com itens</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFinalizadosInKanban(v => !v)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                    showFinalizadosInKanban
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                  title="Exibir ou ocultar a coluna de serviços finalizados no Kanban"
                >
                  <span>Finalizados ({metrics.finalizados})</span>
                </button>
              </>
            )}

            {metrics.reprovados > 0 && (
              <button
                type="button"
                onClick={() => {
                  handleViewModeChange('abas');
                  setActiveTab('reprovados');
                }}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'abas' && activeTab === 'reprovados'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <X className="w-3.5 h-3.5 text-rose-600" />
                <span>Reprovados ({metrics.reprovados})</span>
              </button>
            )}

            {(hasActiveFilters || onlyWithItems) && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setUrgenciaFilter('todos');
                  setBoatFilter('todos');
                  setOficinaFilter('todos');
                  setOrigemFilter('todos');
                  setOnlyOverdue(false);
                  setOnlyNeedsReturn(false);
                  setOnlyWithItems(false);
                }}
                className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* ── Main Board / Abas Area ── */}
      <main className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
        {viewMode === 'kanban' ? (
          <div className="flex-1 min-h-0 min-w-0 overflow-x-auto overflow-y-hidden p-3 bg-slate-100/70 light-scrollbar">
            <div
              className="grid gap-2.5 h-full min-h-0"
              style={{
                gridTemplateColumns:
                  visibleKanbanCols.length <= 3
                    ? `repeat(${visibleKanbanCols.length}, minmax(260px, 350px))`
                    : `repeat(${visibleKanbanCols.length}, minmax(215px, 1fr))`
              }}
            >
              {visibleKanbanCols.map(col => {
                const colItems = filteredItemsByStage[col.id] || [];
                const totalCount = getTabCount(col.id);
                const stageStyle = KANBAN_STAGE_STYLE[col.id];
                const isFilteredDiff = colItems.length !== totalCount;

                return (
                  <div
                    key={col.id}
                    className="flex flex-col h-full min-h-0 min-w-0 bg-slate-50/90 rounded-xl border border-slate-200/90 overflow-hidden"
                  >
                    <div className="px-3 py-2 bg-white border-b border-slate-200/80 flex items-center justify-between gap-1.5 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${stageStyle.dot}`} />
                        <span className="text-xs font-bold text-slate-800 truncate">{col.label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {col.id === 'orcamento' && (
                          <button
                            type="button"
                            onClick={openNewOSModal}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Nova OS / Revisão"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                            colItems.length > 0
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {isFilteredDiff ? `${colItems.length}/${totalCount}` : colItems.length}
                        </span>
                      </div>
                    </div>

                    <div className="p-2 space-y-2 overflow-y-auto flex-1 min-h-0 light-scrollbar">
                      {colItems.length === 0 ? (
                        <div className="py-6 px-2 text-center text-[11px] text-slate-400 border border-dashed border-slate-200/80 rounded-lg">
                          Sem itens
                        </div>
                      ) : (
                        colItems.map(item =>
                          item.type === 'chamado' ? (
                            <ChamadoCard
                              key={item.data.id}
                              chamado={item.data}
                              embarcacoes={embarcacoes}
                              compact
                              onClick={() => handleCardClick(item)}
                            />
                          ) : (
                            <OSCard
                              key={item.data.id}
                              os={item.data}
                              embarcacoes={embarcacoes}
                              chamados={chamados}
                              reservations={reservations}
                              compact
                              onClick={() => handleCardClick(item)}
                            />
                          )
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            {/* Stage Tab Strip (Abas Mode) */}
            <div className="shrink-0 flex border-b border-slate-200 overflow-x-auto bg-white light-scrollbar">
              {TABS.map(tab => {
                const isActive = activeTab === tab.id;
                const count = getTabCount(tab.id);
                const TabIcon = tab.icon;
                const stageStyle = KANBAN_STAGE_STYLE[tab.id];

                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold transition-all border-b-2 whitespace-nowrap cursor-pointer text-center ${
                      isActive
                        ? 'border-slate-900 text-slate-900 font-bold bg-slate-50/70'
                        : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${stageStyle.dot}`} />
                    <TabIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                    <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                      isActive ? 'bg-slate-900 text-white font-bold' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-slate-50/60 light-scrollbar">
              {tabItems.length === 0 ? (
                <div className="py-16 text-center text-slate-500">
                  <Wrench className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
                  <h3 className="font-bold text-slate-800 text-sm">
                    {activeTab === 'triagem' ? 'Nenhum chamado pendente' :
                     activeTab === 'finalizados' ? 'Nenhum serviço finalizado' :
                     activeTab === 'reprovados' ? 'Nenhuma OS reprovada' :
                     'Nenhum serviço nesta etapa'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5 max-w-sm mx-auto">
                    {activeTab === 'triagem'
                      ? 'Todos os chamados foram triados. Novas avarias aparecerão aqui automaticamente.'
                      : 'Ajuste os filtros ou avance os serviços pelas etapas do fluxo.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {tabItems.map(item => {
                    if (item.type === 'chamado') {
                      return (
                        <ChamadoCard
                          key={item.data.id}
                          chamado={item.data}
                          embarcacoes={embarcacoes}
                          compact={false}
                          onClick={() => handleCardClick(item)}
                        />
                      );
                    } else {
                      return (
                        <OSCard
                          key={item.data.id}
                          os={item.data}
                          embarcacoes={embarcacoes}
                          chamados={chamados}
                          reservations={reservations}
                          compact={false}
                          onClick={() => handleCardClick(item)}
                        />
                      );
                    }
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ── Modal: Detalhes do Serviço ── */}
      {(selectedChamado || selectedOS) && (
        <ServicoDetalhesModal
          chamado={selectedChamado}
          os={selectedOS}
          embarcacoes={embarcacoes}
          clientes={clientes}
          chamados={chamados}
          manutencoes={manutencoes}
          mecanicos={mecanicos}
          fornecedores={fornecedores}
          initialFocusSection={initialFocusSection}
          onClose={handleCloseModal}
          onRefresh={loadData}
        />
      )}

      {/* ── Modal: Embarcações Bloqueadas & Controle de Retorno ── */}
      {showBlockedPanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-5xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                  <h3 className="font-semibold text-sm text-slate-900">
                    Embarcações Bloqueadas & Controle de Retorno aos Cotistas
                  </h3>
                </div>
                <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700 font-mono">
                    {blockedBoats.length} embarcações bloqueadas
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 font-semibold text-amber-800 font-mono">
                    {blockedBoats.filter(b => !b.hasForecast).length} sem previsão
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 font-semibold text-rose-700 font-mono">
                    {blockedBoats.filter(b => b.needsFollowup).length} com retorno pendente
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBlockedPanel(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 light-scrollbar">
              {blockedBoats.length === 0 ? (
                <div className="py-16 text-center text-slate-500">
                  <CheckCircle className="w-9 h-9 text-emerald-500 mx-auto mb-2.5" />
                  <h4 className="font-semibold text-sm text-slate-800">Nenhuma embarcação bloqueada no momento</h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Todas as embarcações da frota estão liberadas para agendamento.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {blockedBoats.map((item) => {
                    const primaryOS = item.primaryOS;
                    const osTitle = primaryOS
                      ? (primaryOS.tituloChamado || primaryOS.titulo || primaryOS.descricaoServico || 'Ordem de Serviço')
                      : (item.boat.motivoStatus || 'Bloqueio operacional manual');

                    return (
                      <div
                        key={item.boatId}
                        className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors grid grid-cols-1 lg:grid-cols-12 gap-3 items-center text-xs"
                      >
                        {/* Boat + Primary OS */}
                        <div className="lg:col-span-4 min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 text-xs">
                              <Ship className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              {item.boatCode}
                            </span>
                            {(item.boat.modelo || item.boat.tipo) && (
                              <span className="text-[11px] text-slate-500 truncate">
                                {item.boat.modelo || item.boat.tipo}
                              </span>
                            )}
                            {item.blockingOSs.length > 1 && (
                              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {item.blockingOSs.length} OS bloqueando
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            {primaryOS && (
                              <span className="font-mono font-semibold text-slate-800 mr-1.5">
                                {primaryOS.codigoOS}
                              </span>
                            )}
                            <span>{osTitle}</span>
                          </div>
                        </div>

                        {/* Tempo Bloqueada */}
                        <div className="lg:col-span-2 space-y-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Tempo bloqueada
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              item.blockedDays >= 5
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-800 border-slate-200'
                            }`}
                          >
                            <Clock className="w-3 h-3" /> {item.blockDurationLabel}
                          </span>
                          {item.blockStartIso && (
                            <span className="text-[10px] text-slate-400 block font-mono">
                              Desde {formatDateBR(item.blockStartIso)}
                            </span>
                          )}
                        </div>

                        {/* Previsão de Retorno */}
                        <div className="lg:col-span-2 space-y-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Previsão de retorno
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                item.forecastStatus === 'overdue'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : item.forecastStatus === 'missing' || item.forecastStatus === 'today' || item.forecastStatus === 'soon'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              <Calendar className="w-3 h-3" />
                              {item.hasForecast ? `${formatDateBR(item.forecastIso)} · ${item.forecastLabel}` : 'Sem previsão'}
                            </span>
                            {item.conflictCount > 0 && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100/80 text-amber-900 border border-amber-300"
                                title={`${item.conflictCount} reserva(s) agendada(s) no período`}
                              >
                                <AlertTriangle className="w-2.5 h-2.5" /> {item.conflictCount} res.
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Retorno ao Cliente */}
                        <div className="lg:col-span-2 min-w-0 space-y-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Retorno ao cliente
                          </span>
                          {item.lastReturnIso ? (
                            <div className="space-y-0.5">
                              <span className="text-[10px] font-mono text-slate-500 block">
                                Último: {formatDateBR(item.lastReturnIso)}
                              </span>
                              {item.lastReturnSummary && (
                                <p className="text-[11px] text-slate-700 line-clamp-1">
                                  {item.lastReturnSummary}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic block">
                              Nenhum retorno enviado ainda
                            </span>
                          )}
                          {item.followupLabel && (
                            <span
                              className={`inline-block text-[10px] font-semibold px-1.5 py-0.2 rounded border ${
                                item.followupStatus === 'overdue'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : item.followupStatus === 'today'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : item.followupStatus === 'ok'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {item.followupLabel}
                            </span>
                          )}
                        </div>

                        {/* Ações */}
                        <div className="lg:col-span-2 flex items-center justify-end gap-1.5 flex-wrap">
                          {primaryOS ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBlockedPanel(false);
                                  setSelectedChamadoId(null);
                                  setSelectedOSId(primaryOS.id);
                                  setInitialFocusSection('retorno');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                Dar retorno
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBlockedPanel(false);
                                  setSelectedChamadoId(null);
                                  setSelectedOSId(primaryOS.id);
                                  setInitialFocusSection(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold cursor-pointer"
                              >
                                Abrir OS
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setShowBlockedPanel(false);
                                setNewOSBoatId(item.boatId);
                                setNewOSDescricao(item.boat.motivoStatus || '');
                                setNewOSUrgencia('media');
                                applyNewOSTypeDefaults('corretiva', item.boatId);
                                setShowNewOSModal(true);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[11px] font-semibold cursor-pointer"
                            >
                              Abrir OS
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Gestão de Fornecedores ── */}
      {showFornecedoresModal && (
        <FornecedoresModal
          onClose={() => {
            setShowFornecedoresModal(false);
            loadData();
          }}
          onRefresh={loadData}
        />
      )}

      {/* ── Modal: Nova OS / Revisão Direta ── */}
      {showNewOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-slate-700" />
                <h3 className="font-semibold text-sm text-slate-900">Nova Ordem de Serviço / Revisão</h3>
              </div>
              <button
                onClick={() => setShowNewOSModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDirectOS} className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              <div className="space-y-1">
                <label className="block font-medium text-slate-700">Embarcação *</label>
                <select
                  value={newOSBoatId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewOSBoatId(id);
                    if (newOSTipo === 'revisao_periodica') {
                      applyNewOSTypeDefaults('revisao_periodica', id);
                    }
                  }}
                  required
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="">Selecione a embarcação...</option>
                  {embarcacoes.map(b => (
                    <option key={b.id} value={b.id}>
                      {getBoatCode(b)} — {b.modelo || b.nome} ({b.horasMotor || 0}h)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-medium text-slate-700">Origem / Tipo *</label>
                  <select
                    value={newOSTipo}
                    onChange={(e) => applyNewOSTypeDefaults(e.target.value as any, newOSBoatId)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="revisao_periodica">Revisão Periódica</option>
                    <option value="corretiva">Corretiva / Mecânica</option>
                    <option value="estetica">Estética / Estofado</option>
                    <option value="dano">Dano por Cliente</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block font-medium text-slate-700">Urgência</label>
                  <select
                    value={newOSUrgencia}
                    onChange={(e) => setNewOSUrgencia(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="baixa">Baixa</option>
                    <option value="media">Média</option>
                    <option value="alta">Alta</option>
                    <option value="critica">Crítica</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-slate-700">Título da OS</label>
                <input
                  type="text"
                  value={newOSTitulo}
                  onChange={(e) => setNewOSTitulo(e.target.value)}
                  placeholder="Ex: Revisão Periódica 100h ou Reforma de Estofado..."
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-slate-700">Impacto na agenda da embarcação</label>
                <select
                  value={newOSModoBloqueio}
                  onChange={(e) => setNewOSModoBloqueio(e.target.value as ModoBloqueioOS)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="nao_bloqueia">Não bloqueia reservas (serviço superficial/estético)</option>
                  <option value="na_execucao">Bloquear apenas quando entrar em execução</option>
                  <option value="imediato">Bloqueio imediato (indisponível desde já)</option>
                </select>
              </div>

              <label className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newOSRequerAprovacao}
                  onChange={(e) => setNewOSRequerAprovacao(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="text-slate-700 font-medium">
                  Exigir aprovação dos clientes antes de iniciar o serviço
                </span>
              </label>

              <div className="space-y-1">
                <label className="block font-medium text-slate-700">Descrição inicial</label>
                <textarea
                  rows={2}
                  value={newOSDescricao}
                  onChange={(e) => setNewOSDescricao(e.target.value)}
                  placeholder="Observações técnicas, falhas detectadas ou instruções..."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewOSModal(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingOS}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creatingOS ? 'Criando OS...' : 'Criar OS e abrir orçamento'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Sub-components: Card renderers ───

function ChamadoCard({
  chamado,
  embarcacoes,
  compact = false,
  onClick
}: {
  chamado: Chamado;
  embarcacoes: Embarcacao[];
  compact?: boolean;
  onClick: () => void;
}) {
  const boat = embarcacoes.find(b => b.id === chamado.embarcacaoId);
  const st = statusLabel(chamado.status);
  const ageDays = getStageAgeDays(chamado);
  const fotosCount = Array.isArray(chamado.fotos) ? chamado.fotos.length : 0;
  const isDano = Boolean(chamado.possivelDanoCliente);

  if (compact) {
    const leftAccent =
      chamado.urgencia === 'critica'
        ? 'border-l-2 border-l-red-500'
        : chamado.urgencia === 'alta'
        ? 'border-l-2 border-l-amber-400'
        : '';

    return (
      <div
        onClick={onClick}
        className={`bg-white rounded-lg p-2.5 border border-slate-200 hover:border-slate-400 hover:shadow-xs transition-all cursor-pointer group space-y-1.5 ${leftAccent}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-[11px] text-slate-800 truncate">
              {chamado.codigoChamado}
            </span>
            {ageDays > 0 && (
              <span
                className={`text-[10px] font-semibold px-1 py-0.2 rounded shrink-0 ${
                  ageDays >= 3 ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'text-slate-400'
                }`}
              >
                {ageDays}d
              </span>
            )}
          </div>
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium capitalize border shrink-0 ${urgencyBadge(chamado.urgencia)}`}>
            {chamado.urgencia}
          </span>
        </div>

        <h3 className="font-semibold text-slate-900 text-xs leading-snug line-clamp-2">
          {chamado.titulo}
        </h3>

        <div className="flex items-center justify-between gap-1.5 text-[11px] bg-slate-50 px-2 py-1 rounded-md border border-slate-100">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Ship className="w-3 h-3 text-slate-400 shrink-0" />
            <span className="font-semibold text-slate-800 shrink-0">{getBoatCode(boat)}</span>
            {(boat?.modelo || boat?.tipo) && (
              <span className="text-slate-400 truncate flex-1">
                {boat?.modelo || boat?.tipo}
              </span>
            )}
          </div>
          {fotosCount > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-600 shrink-0">
              <Camera className="w-2.5 h-2.5" /> {fotosCount}
            </span>
          )}
        </div>

        {Boolean(chamado.descricaoAvaria) && (
          <p className="text-[11px] text-slate-500 line-clamp-1">
            {chamado.descricaoAvaria}
          </p>
        )}

        <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-1.5 text-[10px] text-slate-500">
          <div className="flex items-center gap-1 min-w-0">
            <span className="truncate">{chamado.solicitanteNome}</span>
            {isDano && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1 py-0.2 rounded border border-amber-200 shrink-0">
                Dano
              </span>
            )}
          </div>
          <span className="shrink-0 text-slate-400">{formatDateBR(chamado.dataAbertura)}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className="bg-white rounded-xl p-3.5 border border-slate-200 hover:border-slate-300 hover:shadow-xs transition-all flex flex-col justify-between space-y-2.5 cursor-pointer group"
    >
      {/* Header */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono font-semibold text-xs text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
              {chamado.codigoChamado}
            </span>
            <span className="text-[11px] font-medium text-slate-400">
              {formatDateBR(chamado.dataAbertura)}
            </span>
            {ageDays > 0 && (
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                ageDays >= 3 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200'
              }`}>
                Há {ageDays}d
              </span>
            )}
            {isDano && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                Dano
              </span>
            )}
            {fotosCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                <Camera className="w-2.5 h-2.5" /> {fotosCount}
              </span>
            )}
          </div>
          <span className={`px-2 py-0.5 rounded text-[10px] font-medium capitalize border shrink-0 ${urgencyBadge(chamado.urgencia)}`}>
            {chamado.urgencia}
          </span>
        </div>
        <h3 className="font-semibold text-slate-900 text-xs line-clamp-2">
          {chamado.titulo}
        </h3>
      </div>

      {/* Boat info */}
      <div className="py-2 px-3 bg-slate-50 rounded-lg border border-slate-100 space-y-1.5 text-xs">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
            <Ship className="w-3 h-3" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-slate-800 text-xs truncate">{getBoatCode(boat)}</div>
            <span className="text-[10px] text-slate-400 truncate block">
              {boat?.modelo || boat?.tipo}
            </span>
          </div>
        </div>
        <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
          <span>Solicitante:</span>
          <span className="text-slate-700 font-medium truncate max-w-[150px]">
            {chamado.solicitanteNome}
          </span>
        </div>
      </div>

      {/* Description */}
      {Boolean(chamado.descricaoAvaria) && (
        <p className="text-xs text-slate-600 line-clamp-2 bg-slate-50/50 p-2 rounded-lg border border-slate-100">
          "{chamado.descricaoAvaria}"
        </p>
      )}

      {/* Footer */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${st.cls}`}>
          <st.Icon className="w-3 h-3" /> {st.label}
        </span>
        <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-900 flex items-center gap-1 transition-colors">
          Analisar <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );
}

function OSCard({
  os,
  embarcacoes,
  chamados,
  reservations,
  compact = false,
  onClick
}: {
  os: Manutencao;
  embarcacoes: Embarcacao[];
  chamados: Chamado[];
  reservations: Reserva[];
  compact?: boolean;
  onClick: () => void;
}) {
  const boat = embarcacoes.find(b => b.id === os.embarcacaoId);
  const chamado = chamados.find(c => c.id === os.chamadoId);
  const st = statusLabel(os.status);
  const titulo = os.tituloChamado || os.titulo || os.descricaoServico || 'Ordem de Serviço';
  const deadlineInfo = getDeadlineInfo(os.prazoEntrega || os.previsaoTermino, os.status);
  const ageDays = getStageAgeDays(os);
  const blockInfo = getOSBlockDuration(os);
  const followupInfo = getClientFollowupStatus(os);
  const fotosCount = (Array.isArray(os.fotos) ? os.fotos.length : 0) + (Array.isArray(chamado?.fotos) ? chamado.fotos.length : 0);
  const aprovadosCount = Array.isArray(os.aprovacoesCotistas)
    ? os.aprovacoesCotistas.filter(a => a.decisao === 'aprovado').length
    : 0;
  const quorumMeta = os.quorumMinimoAprovacao || 3;
  const isClosed = os.status === 'concluido' || os.status === 'reprovado';
  const conflicts = !isClosed && os.modoBloqueio !== 'nao_bloqueia' && (doesOSBlockBoat(os) || os.modoBloqueio === 'na_execucao')
    ? getConflictingReservations(os.embarcacaoId, reservations, os.prazoEntrega || os.previsaoTermino)
    : [];

  if (compact) {
    const showRevisaoTag = os.origemServico === 'revisao_periodica' || os.categoria === 'revisao_periodica';
    const showAchadoTag = os.origemServico === 'achado_revisao';
    const showDanoTag = os.modalidadeCobranca === 'dano_individual';
    const showSemCustoTag = os.modalidadeCobranca === 'garantia_sem_custo';
    const showSemBloqueioTag = os.modoBloqueio === 'nao_bloqueia';
    const showBlockTag = blockInfo.isBlockingNow;
    const showNoForecastTag = blockInfo.isBlockingNow && !blockInfo.hasForecast;
    const showFollowupTag = followupInfo.needsAttention;
    const showDeadlineTag = deadlineInfo.status !== 'none';
    const showVotesTag = os.status === 'aguardando_aprovacao';
    const showConflictsTag = conflicts.length > 0;
    const hasCompactBadges =
      showRevisaoTag ||
      showAchadoTag ||
      showDanoTag ||
      showSemCustoTag ||
      showSemBloqueioTag ||
      showBlockTag ||
      showNoForecastTag ||
      showFollowupTag ||
      showDeadlineTag ||
      showVotesTag ||
      showConflictsTag;

    const primaryPrice = os.valorRepassado ?? os.custoReal;
    const locationOrOwner =
      os.oficinaNome ||
      os.responsavelInterno ||
      (os.localizacao ? (os.localizacao === 'oficina_externa' ? 'Oficina ext.' : 'Marina') : '');

    const cardBorder =
      deadlineInfo.status === 'overdue'
        ? 'border-rose-300 border-l-2 border-l-rose-500'
        : deadlineInfo.status === 'today' || os.urgencia === 'critica'
        ? 'border-slate-200 border-l-2 border-l-amber-400'
        : 'border-slate-200';

    return (
      <div
        onClick={onClick}
        className={`bg-white rounded-lg p-2.5 border hover:border-slate-400 hover:shadow-xs transition-all cursor-pointer group space-y-1.5 ${cardBorder}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-[11px] text-slate-800 truncate">
              {os.codigoOS}
            </span>
            {!isClosed && ageDays > 0 && (
              <span
                className={`text-[10px] font-semibold px-1 py-0.2 rounded shrink-0 ${
                  ageDays >= 3 ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'text-slate-400'
                }`}
              >
                {ageDays}d
              </span>
            )}
          </div>
          {Boolean(os.urgencia) && (
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium capitalize border shrink-0 ${urgencyBadge(os.urgencia!)}`}>
              {os.urgencia}
            </span>
          )}
        </div>

        <h3 className="font-semibold text-slate-900 text-xs leading-snug line-clamp-2">
          {titulo}
        </h3>

        <div className="flex items-center justify-between gap-1.5 text-[11px] bg-slate-50 px-2 py-1 rounded-md border border-slate-100">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Ship className="w-3 h-3 text-slate-400 shrink-0" />
            <span className="font-semibold text-slate-800 shrink-0">{getBoatCode(boat)}</span>
            {(boat?.modelo || boat?.tipo) && (
              <span className="text-slate-400 truncate flex-1">
                {boat?.modelo || boat?.tipo}
              </span>
            )}
          </div>
          {fotosCount > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-600 shrink-0">
              <Camera className="w-2.5 h-2.5" /> {fotosCount}
            </span>
          )}
        </div>

        {hasCompactBadges && (
          <div className="flex items-center gap-1 flex-wrap">
            {showRevisaoTag && (
              <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                Revisão
              </span>
            )}
            {showAchadoTag && (
              <span className="text-[10px] font-semibold text-violet-700 bg-violet-50 px-1.5 py-0.5 rounded border border-violet-200">
                Achado
              </span>
            )}
            {showDanoTag && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                Dano
              </span>
            )}
            {showSemCustoTag && (
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                Sem Custo
              </span>
            )}
            {showSemBloqueioTag && (
              <span className="text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                Sem bloqueio
              </span>
            )}
            {showBlockTag && (
              <span
                className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  blockInfo.days >= 5 || !blockInfo.hasForecast
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
                title={blockInfo.label}
              >
                <Lock className="w-2.5 h-2.5" /> {blockInfo.shortLabel}
              </span>
            )}
            {showNoForecastTag && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                Sem previsão
              </span>
            )}
            {showFollowupTag && (
              <span
                className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  followupInfo.status === 'overdue'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
                title={followupInfo.label}
              >
                <MessageSquare className="w-2.5 h-2.5" /> {followupInfo.shortLabel}
              </span>
            )}
            {showDeadlineTag && (
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                  deadlineInfo.status === 'overdue'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : deadlineInfo.status === 'today' || deadlineInfo.status === 'soon'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <Calendar className="w-2.5 h-2.5" /> {deadlineInfo.label}
              </span>
            )}
            {showVotesTag && (
              <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                Votos {aprovadosCount}/{quorumMeta}
              </span>
            )}
            {showConflictsTag && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-900 bg-amber-100/80 px-1.5 py-0.5 rounded border border-amber-300"
                title={`Existem ${conflicts.length} reserva(s) agendada(s) no período`}
              >
                <AlertTriangle className="w-2.5 h-2.5 text-amber-700" /> {conflicts.length} res.
              </span>
            )}
          </div>
        )}

        {(Boolean(locationOrOwner) || primaryPrice != null) && (
          <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-1.5 text-[10px] text-slate-500">
            <span className="truncate">{locationOrOwner || '—'}</span>
            {primaryPrice != null && (
              <span className="font-mono font-semibold text-slate-700 shrink-0">
                R$ {Number(primaryPrice).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-xl p-3.5 border transition-all flex flex-col justify-between space-y-2.5 cursor-pointer group ${
        deadlineInfo.status === 'overdue'
          ? 'border-rose-300 hover:border-rose-400'
          : 'border-slate-200 hover:border-slate-300 hover:shadow-xs'
      }`}
    >
      {/* Header */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="font-mono font-semibold text-xs text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
              {os.codigoOS}
            </span>
            {chamado && (
              <span className="font-mono text-[10px] text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                ← {chamado.codigoChamado}
              </span>
            )}
            {(os.origemServico === 'revisao_periodica' || os.categoria === 'revisao_periodica') && (
              <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                Revisão
              </span>
            )}
            {os.origemServico === 'achado_revisao' && (
              <span className="text-[10px] font-semibold text-violet-700 bg-violet-50 px-1.5 py-0.5 rounded border border-violet-200">
                Achado
              </span>
            )}
            {os.modalidadeCobranca === 'dano_individual' && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                Dano Individual
              </span>
            )}
            {os.modalidadeCobranca === 'garantia_sem_custo' && (
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                Sem Custo
              </span>
            )}
            {os.modoBloqueio === 'nao_bloqueia' && (
              <span className="text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                Sem bloqueio
              </span>
            )}
          </div>
          {Boolean(os.urgencia) && (
            <span className={`px-2 py-0.5 rounded text-[10px] font-medium capitalize border shrink-0 ${urgencyBadge(os.urgencia!)}`}>
              {os.urgencia}
            </span>
          )}
        </div>
        <h3 className="font-semibold text-slate-900 text-xs line-clamp-2">
          {titulo}
        </h3>
      </div>

      {/* SLA / Deadline / Conflict Badges Row */}
      {(blockInfo.isBlockingNow || followupInfo.needsAttention || deadlineInfo.status !== 'none' || !isClosed || fotosCount > 0 || conflicts.length > 0) && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {blockInfo.isBlockingNow && (
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
              blockInfo.days >= 5 || !blockInfo.hasForecast
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}>
              <Lock className="w-2.5 h-2.5" /> {blockInfo.label}
            </span>
          )}
          {blockInfo.isBlockingNow && !blockInfo.hasForecast && (
            <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              Sem previsão
            </span>
          )}
          {followupInfo.needsAttention && (
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
              followupInfo.status === 'overdue'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}>
              <MessageSquare className="w-2.5 h-2.5" /> {followupInfo.label}
            </span>
          )}
          {deadlineInfo.status !== 'none' && (
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
              deadlineInfo.status === 'overdue'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : deadlineInfo.status === 'today' || deadlineInfo.status === 'soon'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}>
              <Calendar className="w-2.5 h-2.5" /> {deadlineInfo.label}
            </span>
          )}
          {!isClosed && ageDays > 0 && (
            <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
              ageDays >= 3 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200'
            }`}>
              Há {ageDays}d na etapa
            </span>
          )}
          {os.status === 'aguardando_aprovacao' && (
            <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              Votos: {aprovadosCount}/{quorumMeta}
            </span>
          )}
          {fotosCount > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              <Camera className="w-2.5 h-2.5" /> {fotosCount}
            </span>
          )}
          {conflicts.length > 0 && (
            <span
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-900 bg-amber-100/80 px-1.5 py-0.5 rounded border border-amber-300"
              title={`Existem ${conflicts.length} reserva(s) agendada(s) no período`}
            >
              <AlertTriangle className="w-2.5 h-2.5 text-amber-700" /> {conflicts.length} reserva(s)
            </span>
          )}
        </div>
      )}

      {/* Boat + Oficina info */}
      <div className="py-2 px-3 bg-slate-50 rounded-lg border border-slate-100 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
              <Ship className="w-3 h-3" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-slate-800 text-xs truncate">{getBoatCode(boat)}</div>
              <span className="text-[10px] text-slate-400 truncate block">
                {boat?.modelo || boat?.tipo}
              </span>
            </div>
          </div>
          {Boolean(os.localizacao) && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
              <MapPin className="w-2.5 h-2.5 text-slate-400" />
              {os.localizacao === 'oficina_externa' ? 'Oficina Externa' : 'Marina'}
            </span>
          )}
        </div>
        {Boolean(os.oficinaNome) && (
          <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
            <span>Oficina:</span>
            <span className="text-slate-700 font-medium truncate max-w-[150px]">
              {os.oficinaNome}
            </span>
          </div>
        )}
        {Boolean(os.responsavelInterno) && (
          <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
            <span>Responsável:</span>
            <span className="text-slate-700 font-medium truncate max-w-[150px]">
              {os.responsavelInterno}
            </span>
          </div>
        )}
        {(os.custoReal != null || os.valorRepassado != null) && (
          <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
            <span>Custo / Repasse:</span>
            <span className="font-mono font-medium text-slate-700">
              {os.custoReal != null ? `R$ ${Number(os.custoReal).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
              {' / '}
              {os.valorRepassado != null ? `R$ ${Number(os.valorRepassado).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
            </span>
          </div>
        )}
        {os.pecas && Array.isArray(os.pecas) && os.pecas.length > 0 && (
          <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
            <span>Itens discriminados:</span>
            <span className="font-mono text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded text-[10px] border border-slate-200">
              {os.pecas.length} {os.pecas.length === 1 ? 'item' : 'itens'}
            </span>
          </div>
        )}
        {followupInfo.lastReturnIso && (
          <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="shrink-0">Último retorno ({formatDateBR(followupInfo.lastReturnIso)}):</span>
            <span className="text-slate-700 font-medium truncate">
              {followupInfo.lastReturnSummary || 'Enviado'}
            </span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${st.cls}`}>
          <st.Icon className="w-3 h-3" /> {st.label}
        </span>
        <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-900 flex items-center gap-1 transition-colors">
          Detalhes <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );
}
