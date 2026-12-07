import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Ship,
  ClipboardList,
  DollarSign,
  Clock,
  Wrench,
  CheckCircle,
  ChevronRight,
  AlertTriangle,
  FileText,
  Building2,
  User,
  Calendar,
  Printer,
  ArrowRight,
  Ban,
  Lock,
  Unlock,
  Save,
  Plus,
  Edit2,
  Trash2,
  Package,
  Layers,
  Sparkles,
  Calculator,
  MessageSquare,
  MapPin,
  RotateCcw,
  GitBranch,
  Send,
  Copy,
  ThumbsUp,
  ThumbsDown,
  PhoneOff
} from 'lucide-react';
import Select from 'react-select';
import {
  Chamado,
  Embarcacao,
  Cliente,
  Manutencao,
  Mecanico,
  PecaItem,
  Fornecedor,
  ModoBloqueioOS,
  ModalidadeCobrancaOS,
  ManutencaoTimelineItem
} from '../../types';
import { getBoatCode, isAdministradoraClient, doesOSBlockBoat } from '../../utils/boatUtils';
import {
  getDeadlineInfo,
  getConflictingReservations,
  createTimelineEntry,
  formatDateBR,
  getTodayIsoDate
} from '../../utils/maintenanceUtils';
import {
  getEligibleVotersForOS,
  evaluateApprovalQuorum
} from '../../utils/maintenanceApproval';
import {
  getOSBlockDuration,
  getClientFollowupStatus,
  addDaysToIsoDate,
  CLIENT_RETURN_PRESETS,
  buildClientReturnMessage
} from '../../utils/maintenanceFollowup';
import { chamadoDB, boatDB, maintenanceDB, clientDB, getAdminToken, fornecedorDB, reservationDB, syncWithRemote } from '../../db';
import { generateOrcamentoPDF, generateOrdemServicoPDF } from '../../utils/pdfGenerator';
import FornecedoresModal from './FornecedoresModal';
import SearchableFornecedorSelect from './SearchableFornecedorSelect';
import PhotoGalleryUploader from './PhotoGalleryUploader';

// ─── Stepper phase definitions ───
type Phase = 'triagem' | 'orcamento' | 'aprovacao' | 'aguardando_peca' | 'execucao' | 'concluido' | 'reprovado';

const PHASES: { id: Phase; label: string; icon: React.ElementType }[] = [
  { id: 'triagem',         label: 'Triagem',       icon: ClipboardList },
  { id: 'orcamento',       label: 'Orçamento',     icon: DollarSign },
  { id: 'aprovacao',       label: 'Aprovação',     icon: Clock },
  { id: 'aguardando_peca', label: 'Aguard. Peça',  icon: Package },
  { id: 'execucao',        label: 'Execução',      icon: Wrench },
  { id: 'concluido',       label: 'Concluído',     icon: CheckCircle },
];

function getCurrentPhase(chamado: Chamado | null, os: Manutencao | null): Phase {
  if (os) {
    switch (os.status) {
      case 'aguardando_orcamento': return 'orcamento';
      case 'aguardando_aprovacao': return 'aprovacao';
      case 'aguardando_peca': return 'aguardando_peca';
      case 'em_execucao': return 'execucao';
      case 'concluido': return 'concluido';
      case 'reprovado': return 'reprovado';
      default: return 'orcamento';
    }
  }
  return 'triagem';
}

function getPhaseIndex(phase: Phase): number {
  return PHASES.findIndex(p => p.id === phase);
}

const formatMoney = (value: number | string | null | undefined): string =>
  (Number(value) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ─── Props ───
interface ServicoDetalhesModalProps {
  chamado: Chamado | null;
  os: Manutencao | null;
  embarcacoes: Embarcacao[];
  clientes: Cliente[];
  chamados: Chamado[];
  manutencoes: Manutencao[];
  mecanicos: Mecanico[];
  fornecedores?: Fornecedor[];
  initialFocusSection?: 'retorno' | null;
  onClose: () => void;
  onRefresh: () => void;
}

export default function ServicoDetalhesModal({
  chamado,
  os,
  embarcacoes,
  clientes,
  chamados,
  manutencoes,
  mecanicos,
  fornecedores,
  initialFocusSection = null,
  onClose,
  onRefresh,
}: ServicoDetalhesModalProps) {
  const liveOS = (os?.id ? manutencoes.find(m => m.id === os.id) || os : os) || (chamado ? manutencoes.find(m => m.chamadoId === chamado.id) || null : null);
  const liveChamado = (chamado?.id ? chamados.find(c => c.id === chamado.id) || chamado : chamado) || (liveOS?.chamadoId ? chamados.find(c => c.id === liveOS.chamadoId) || null : null);
  const currentPhase = getCurrentPhase(liveChamado, liveOS);
  const currentPhaseIdx = getPhaseIndex(currentPhase);

  // Fornecedores state
  const [fornecedoresList, setFornecedoresList] = useState<Fornecedor[]>(() => {
    if (fornecedores && fornecedores.length > 0) return fornecedores;
    return fornecedorDB.getAll();
  });
  const [fornecedorId, setFornecedorId] = useState<string>(os?.fornecedorId || '');
  const [showFornecedoresModal, setShowFornecedoresModal] = useState(false);
  const [modalInitialEditId, setModalInitialEditId] = useState<string | undefined>(undefined);

  // Form state for stepper actions
  const [analiseNotes, setAnaliseNotes] = useState(chamado?.observacoesAnalise || '');
  const [oficinaNome, setOficinaNome] = useState(os?.oficinaNome || '');
  const [custoReal, setCustoReal] = useState(os?.custoReal?.toString() || '');
  const [valorRepassado, setValorRepassado] = useState(os?.valorRepassado?.toString() || '');
  const [descricaoServico, setDescricaoServico] = useState(os?.descricaoServico || '');
  const [saving, setSaving] = useState(false);

  // Itens discriminados do orçamento (peças, materiais, serviços/mão de obra)
  const [itensOrcamento, setItensOrcamento] = useState<PecaItem[]>(() => {
    if (os?.pecas && Array.isArray(os.pecas) && os.pecas.length > 0) {
      return os.pecas.map((p, idx) => ({
        id: p.id || `item_${idx}_${Date.now()}`,
        nome: p.nome || '',
        quantidade: p.quantidade !== undefined ? Number(p.quantidade) : 1,
        valorUnitario: p.valorUnitario !== undefined ? Number(p.valorUnitario) : 0,
        custoUnitario: p.custoUnitario !== undefined ? Number(p.custoUnitario) : undefined,
        tipo: p.tipo || 'peca'
      }));
    }
    return [];
  });

  // Atualizar itens caso a OS mude
  useEffect(() => {
    if (os?.pecas && Array.isArray(os.pecas) && os.pecas.length > 0) {
      setItensOrcamento(os.pecas.map((p, idx) => ({
        id: p.id || `item_${idx}_${Date.now()}`,
        nome: p.nome || '',
        quantidade: p.quantidade !== undefined ? Number(p.quantidade) : 1,
        valorUnitario: p.valorUnitario !== undefined ? Number(p.valorUnitario) : 0,
        custoUnitario: p.custoUnitario !== undefined ? Number(p.custoUnitario) : undefined,
        tipo: p.tipo || 'peca'
      })));
    }
  }, [os?.id]);

  // Soma automática dos subtotais dos itens (Custo Final do Cliente)
  const subtotalItensCliente = useMemo(() => {
    return itensOrcamento.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.valorUnitario) || 0)), 0);
  }, [itensOrcamento]);

  // Soma automática dos custos da oficina se informados
  const subtotalItensOficina = useMemo(() => {
    return itensOrcamento.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.custoUnitario) || 0)), 0);
  }, [itensOrcamento]);

  // Adicionar novo item
  const handleAddItem = (nomePreset: string = '', tipoPreset: 'peca' | 'servico' | 'material' = 'peca', valorUnitarioPreset: number = 0) => {
    const newItem: PecaItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      nome: nomePreset,
      quantidade: 1,
      valorUnitario: valorUnitarioPreset,
      custoUnitario: undefined,
      tipo: tipoPreset
    };
    setItensOrcamento(prev => {
      const updated = [...prev, newItem];
      if (valorUnitarioPreset > 0) {
        const total = updated.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.valorUnitario) || 0)), 0);
        setValorRepassado(total.toFixed(2));
      }
      return updated;
    });
  };

  // Atualizar campo de um item
  const handleUpdateItem = (id: string, field: keyof PecaItem, val: any) => {
    setItensOrcamento(prev => {
      const updated = prev.map(item => {
        if (item.id === id) {
          return { ...item, [field]: val };
        }
        return item;
      });

      // Recalcular automaticamente o custo final do cliente (valor repassado)
      const novoTotalCliente = updated.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.valorUnitario) || 0)), 0);
      if (novoTotalCliente > 0 || updated.length > 0) {
        setValorRepassado(novoTotalCliente.toFixed(2));
      }

      // Se houver algum custo unitário de oficina preenchido, recalcular custoReal
      const temCustoOficina = updated.some(it => it.custoUnitario !== undefined && it.custoUnitario !== null && Number(it.custoUnitario) > 0);
      if (temCustoOficina) {
        const novoTotalOficina = updated.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.custoUnitario) || 0)), 0);
        setCustoReal(novoTotalOficina.toFixed(2));
      }

      return updated;
    });
  };

  // Remover item
  const handleRemoveItem = (id: string) => {
    setItensOrcamento(prev => {
      const hadCustoOficina = prev.some(it => it.custoUnitario !== undefined && it.custoUnitario !== null && Number(it.custoUnitario) > 0);
      const updated = prev.filter(item => item.id !== id);
      const novoTotalCliente = updated.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.valorUnitario) || 0)), 0);
      if (updated.length > 0) {
        setValorRepassado(novoTotalCliente.toFixed(2));
      } else {
        setValorRepassado('0.00');
      }

      const temCustoOficina = updated.some(it => it.custoUnitario !== undefined && it.custoUnitario !== null && Number(it.custoUnitario) > 0);
      if (temCustoOficina) {
        const novoTotalOficina = updated.reduce((acc, it) => acc + ((Number(it.quantidade) || 0) * (Number(it.custoUnitario) || 0)), 0);
        setCustoReal(novoTotalOficina.toFixed(2));
      } else if (hadCustoOficina) {
        setCustoReal('0.00');
      }

      return updated;
    });
  };

  // Converter valor já digitado anteriormente em item único
  const handleConvertValorEmItem = () => {
    const val = parseFloat(valorRepassado) || 0;
    if (val > 0) {
      handleAddItem('Serviço / Manutenção Geral', 'servico', val);
    } else {
      handleAddItem('', 'peca', 0);
    }
  };

  // Carregar fornecedores atualizados da API caso necessário
  const fetchFornecedores = useCallback(async () => {
    try {
      const token = getAdminToken();
      const res = await fetch('/api/financeiro/fornecedores', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setFornecedoresList(data);
        }
      }
    } catch (err) {
      console.warn('Erro ao carregar lista de fornecedores da API:', err);
    }
  }, []);

  useEffect(() => {
    fetchFornecedores();
  }, [fetchFornecedores]);

  // Sincronizar fornecedorId e oficinaNome apenas quando a OS muda ou na carga inicial da lista
  const fornecedorSyncedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (fornecedoresList.length === 0) return;
    const osKey = os?.id || '__none__';
    if (fornecedorSyncedKeyRef.current === osKey) return;
    fornecedorSyncedKeyRef.current = osKey;

    if (os?.fornecedorId) {
      setFornecedorId(os.fornecedorId);
      const match = fornecedoresList.find(f => f.id === os.fornecedorId);
      if (match) {
        setOficinaNome(match.nomeFantasia || match.razaoSocial || '');
      }
    } else if (os?.oficinaNome && !fornecedorId) {
      const match = fornecedoresList.find(f =>
        (f.nomeFantasia && f.nomeFantasia.toLowerCase() === os.oficinaNome?.toLowerCase()) ||
        (f.razaoSocial && f.razaoSocial.toLowerCase() === os.oficinaNome?.toLowerCase())
      );
      if (match) {
        setFornecedorId(match.id);
      }
    }
  }, [fornecedoresList, os?.id]);

  const handleFornecedorChange = (newId: string) => {
    setFornecedorId(newId);
    const selected = fornecedoresList.find(f => f.id === newId);
    if (selected) {
      setOficinaNome(selected.nomeFantasia || selected.razaoSocial || '');
    } else {
      setOficinaNome('');
    }
  };

  const handlePromoteFornecedor = async (forn: Fornecedor) => {
    try {
      await fornecedorDB.update(forn.id, { categoria: 'pecas_servicos' });
      await fetchFornecedores();
      if (onRefresh) onRefresh();
    } catch (err) {
      console.error('Erro ao promover fornecedor:', err);
      alert('Erro ao atualizar fornecedor.');
    }
  };

  const boat = embarcacoes.find(b => b.id === (liveOS?.embarcacaoId || liveChamado?.embarcacaoId));
  const linkedChamado = liveChamado;
  const linkedOS = liveOS;

  const donos = useMemo(() => {
    if (!boat) return [];
    return (boat.donos || []).map(id => clientes.find(c => c.id === id)).filter(Boolean) as Cliente[];
  }, [boat, clientes]);

  const cotistasClientes = useMemo(
    () => donos.filter(d => !isAdministradoraClient(d)),
    [donos]
  );

  const cotistaAdministradora = useMemo(
    () => donos.find(d => isAdministradoraClient(d)) || clientes.find(c => isAdministradoraClient(c)) || null,
    [donos, clientes]
  );

  const boatHasAdmQuota = useMemo(
    () => donos.some(d => isAdministradoraClient(d)),
    [donos]
  );

  // Regras operacionais do fluxo (Bloqueio, Modalidade, Cota Adm, Aprovação Condicional)
  const [modoBloqueio, setModoBloqueio] = useState<ModoBloqueioOS>(() => {
    if (os?.modoBloqueio) return os.modoBloqueio;
    if (chamado) {
      return chamado.urgencia === 'critica' || chamado.urgencia === 'alta' ? 'imediato' : 'na_execucao';
    }
    return 'imediato';
  });

  const [modalidadeCobranca, setModalidadeCobranca] = useState<ModalidadeCobrancaOS>(() => {
    if (os?.modalidadeCobranca) return os.modalidadeCobranca;
    if (chamado?.possivelDanoCliente) return 'dano_individual';
    return 'rateio_cotistas';
  });

  const [clienteResponsavelDanoId, setClienteResponsavelDanoId] = useState<string>(
    () => os?.clienteResponsavelDanoId || chamado?.clienteCausadorId || ''
  );

  const [incluirCotaAdministradora, setIncluirCotaAdministradora] = useState<boolean>(() => {
    if (os?.incluirCotaAdministradora !== undefined) return Boolean(os.incluirCotaAdministradora);
    if (Array.isArray(os?.cotistasSelecionados)) {
      return os.cotistasSelecionados.some(id => isAdministradoraClient(id));
    }
    return false;
  });

  const [requerAprovacao, setRequerAprovacao] = useState<boolean>(() => {
    if (os?.requerAprovacao !== undefined) return os.requerAprovacao;
    if (os && (os.origemServico === 'revisao_periodica' || os.categoria === 'revisao_periodica')) {
      return false;
    }
    return true;
  });

  const [quorumMinimoAprovacao, setQuorumMinimoAprovacao] = useState<number>(() => {
    if (os?.quorumMinimoAprovacao !== undefined && os.quorumMinimoAprovacao > 0) {
      return os.quorumMinimoAprovacao;
    }
    return Math.min(3, Math.max(donos.filter(d => !isAdministradoraClient(d)).length, 1));
  });

  // Acompanhamento de prazo, localização, responsável, fotos e Diário de Bordo
  const [dataEntradaOficina, setDataEntradaOficina] = useState<string>(() => os?.dataEntradaOficina || '');
  const [prazoEntrega, setPrazoEntrega] = useState<string>(() => os?.prazoEntrega || os?.previsaoTermino || '');
  const [localizacao, setLocalizacao] = useState<'marina' | 'oficina_externa'>(() => os?.localizacao || 'marina');
  const [responsavelInterno, setResponsavelInterno] = useState<string>(
    () => os?.responsavelInterno || localStorage.getItem('admin_name') || ''
  );
  const [osFotos, setOsFotos] = useState<string[]>(() => (Array.isArray(os?.fotos) ? os.fotos : []));
  const [timelineNote, setTimelineNote] = useState<string>('');
  const [timelineVisibleToClient, setTimelineVisibleToClient] = useState<boolean>(false);
  const [savingNote, setSavingNote] = useState<boolean>(false);

  // Formulário de Achado / Serviço Adicional vinculado à OS
  const [showAchadoForm, setShowAchadoForm] = useState<boolean>(false);
  const [achadoTitulo, setAchadoTitulo] = useState<string>('');
  const [achadoDescricao, setAchadoDescricao] = useState<string>('');
  const [achadoUrgencia, setAchadoUrgencia] = useState<'baixa' | 'media' | 'alta' | 'critica'>('media');
  const [achadoModoBloqueio, setAchadoModoBloqueio] = useState<ModoBloqueioOS>('na_execucao');
  const [achadoRequerAprovacao, setAchadoRequerAprovacao] = useState<boolean>(true);
  const [creatingAchado, setCreatingAchado] = useState<boolean>(false);

  // Fase 3: Aprovação privada via WhatsApp & Registro individual de votos
  const [sendingApproval, setSendingApproval] = useState<boolean>(false);
  const [dispatchSummary, setDispatchSummary] = useState<{
    sentCount: number;
    failedCount: number;
    skippedNoPhone: number;
    results: Array<{
      clienteId: string;
      clienteNome: string;
      telefone: string | null;
      status: string;
      magicLink: string;
      error?: string;
    }>;
  } | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [manualVotingClientId, setManualVotingClientId] = useState<string | null>(null);

  // Controle de retorno aos clientes & previsão de liberação
  const retornoSectionRef = useRef<HTMLDivElement | null>(null);
  const [showRetornoForm, setShowRetornoForm] = useState<boolean>(() => initialFocusSection === 'retorno');
  const [retornoMsg, setRetornoMsg] = useState<string>('');
  const [retornoPrazo, setRetornoPrazo] = useState<string>(() => os?.prazoEntrega || os?.previsaoTermino || '');
  const [proximoRetorno, setProximoRetorno] = useState<string>(() => {
    if (os?.proximoRetornoClienteEm) return os.proximoRetornoClienteEm;
    if (os && doesOSBlockBoat(os)) return addDaysToIsoDate(getTodayIsoDate(), 2);
    return '';
  });
  const [sendingRetorno, setSendingRetorno] = useState<boolean>(false);
  const [retornoFeedback, setRetornoFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const rulesSyncedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const syncKey = `${os?.id || ''}:${chamado?.id || ''}:${donos.length}`;
    if (rulesSyncedKeyRef.current === syncKey) return;
    rulesSyncedKeyRef.current = syncKey;

    if (os) {
      setModoBloqueio(os.modoBloqueio || 'imediato');
      setModalidadeCobranca(os.modalidadeCobranca || (chamado?.possivelDanoCliente ? 'dano_individual' : 'rateio_cotistas'));
      setClienteResponsavelDanoId(os.clienteResponsavelDanoId || chamado?.clienteCausadorId || '');
      const hasAdmInList = Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.some(id => isAdministradoraClient(id));
      setIncluirCotaAdministradora(os.incluirCotaAdministradora !== undefined ? Boolean(os.incluirCotaAdministradora) : hasAdmInList);
      setRequerAprovacao(
        os.requerAprovacao !== undefined
          ? os.requerAprovacao
          : (os.origemServico !== 'revisao_periodica' && os.categoria !== 'revisao_periodica')
      );
      setQuorumMinimoAprovacao(
        os.quorumMinimoAprovacao && os.quorumMinimoAprovacao > 0
          ? os.quorumMinimoAprovacao
          : Math.min(3, Math.max(cotistasClientes.length, 1))
      );
      setDataEntradaOficina(os.dataEntradaOficina || '');
      setPrazoEntrega(os.prazoEntrega || os.previsaoTermino || '');
      setRetornoPrazo(os.prazoEntrega || os.previsaoTermino || '');
      setProximoRetorno(
        os.proximoRetornoClienteEm ||
        (doesOSBlockBoat(os) ? addDaysToIsoDate(getTodayIsoDate(), 2) : '')
      );
      setRetornoMsg('');
      setRetornoFeedback(null);
      setShowRetornoForm(
        initialFocusSection === 'retorno' || getClientFollowupStatus(os).needsAttention
      );
      setLocalizacao(os.localizacao || 'marina');
      setResponsavelInterno(os.responsavelInterno || localStorage.getItem('admin_name') || '');
      setOsFotos(Array.isArray(os.fotos) ? os.fotos : []);
      setShowAchadoForm(false);
    } else if (chamado) {
      setModoBloqueio(chamado.urgencia === 'critica' || chamado.urgencia === 'alta' ? 'imediato' : 'na_execucao');
      setModalidadeCobranca(chamado.possivelDanoCliente ? 'dano_individual' : 'rateio_cotistas');
      setClienteResponsavelDanoId(chamado.clienteCausadorId || '');
      setIncluirCotaAdministradora(false);
      setRequerAprovacao(true);
      setQuorumMinimoAprovacao(Math.min(3, Math.max(cotistasClientes.length, 1)));
      setDataEntradaOficina('');
      setPrazoEntrega('');
      setRetornoPrazo('');
      setProximoRetorno('');
      setRetornoMsg('');
      setRetornoFeedback(null);
      setShowRetornoForm(false);
      setLocalizacao('marina');
      setResponsavelInterno(localStorage.getItem('admin_name') || '');
      setOsFotos([]);
      setShowAchadoForm(false);
    }
  }, [os, chamado, donos.length, cotistasClientes.length, initialFocusSection]);

  useEffect(() => {
    if (initialFocusSection === 'retorno' && linkedOS) {
      setShowRetornoForm(true);
      const timer = setTimeout(() => {
        retornoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [initialFocusSection, linkedOS?.id]);

  const authorName = useMemo(() => {
    try {
      return localStorage.getItem('admin_name') || localStorage.getItem('admin_username') || 'Peças & Serviços';
    } catch {
      return 'Peças & Serviços';
    }
  }, []);

  const appendTimeline = useCallback(
    (
      current: ManutencaoTimelineItem[] | undefined,
      tipo: ManutencaoTimelineItem['tipo'],
      mensagem: string,
      visivelCliente: boolean = false
    ): ManutencaoTimelineItem[] => {
      const base = Array.isArray(current) ? current : [];
      return [...base, createTimelineEntry(tipo, mensagem, authorName, visivelCliente)];
    },
    [authorName]
  );

  const parentOS = useMemo(
    () => (linkedOS?.osOrigemId ? manutencoes.find(m => m.id === linkedOS.osOrigemId) || null : null),
    [linkedOS?.osOrigemId, manutencoes]
  );

  const childOSs = useMemo(
    () => (linkedOS ? manutencoes.filter(m => m.osOrigemId === linkedOS.id) : []),
    [linkedOS, manutencoes]
  );

  const conflictingReservations = useMemo(() => {
    if (!boat || !linkedOS) return [];
    if (linkedOS.status === 'concluido' || linkedOS.status === 'reprovado') return [];
    const activeMode = currentPhase === 'orcamento' ? modoBloqueio : (linkedOS.modoBloqueio || 'imediato');
    if (activeMode === 'nao_bloqueia') return [];
    const targetPrazo = currentPhase === 'orcamento' ? prazoEntrega : (linkedOS.prazoEntrega || linkedOS.previsaoTermino || prazoEntrega);
    return getConflictingReservations(boat.id, reservationDB.getAll(), targetPrazo);
  }, [boat, linkedOS, currentPhase, modoBloqueio, prazoEntrega]);

  // Cotistas selecionados para o rateio/financeiro
  const [cotistasSelecionadosIds, setCotistasSelecionadosIds] = useState<string[]>(() => {
    if (os?.cotistasSelecionados && Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.length > 0) {
      return os.cotistasSelecionados;
    }
    return [];
  });

  // Inicializar com cotistas clientes uma única vez por OS (evita sobrescrever ação manual no polling de 5s)
  const cotistasInitializedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const initKey = `${os?.id || '__none__'}:${donos.map(d => d.id).join(',')}`;
    if (cotistasInitializedKeyRef.current === initKey) return;
    if (donos.length === 0 && !(os?.cotistasSelecionados && os.cotistasSelecionados.length > 0)) return;
    cotistasInitializedKeyRef.current = initKey;

    if (os?.cotistasSelecionados && Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.length > 0) {
      setCotistasSelecionadosIds(os.cotistasSelecionados);
    } else if (cotistasClientes.length > 0) {
      setCotistasSelecionadosIds(cotistasClientes.map(d => d.id));
    } else if (donos.length > 0 && os?.incluirCotaAdministradora) {
      setCotistasSelecionadosIds(donos.map(d => d.id));
    }
  }, [os?.id, os?.cotistasSelecionados, os?.incluirCotaAdministradora, donos, cotistasClientes]);

  const cotistasParaRateioVisiveis = useMemo(() => {
    const list = [...cotistasClientes];
    if (
      cotistaAdministradora &&
      (incluirCotaAdministradora || boatHasAdmQuota || cotistasSelecionadosIds.includes(cotistaAdministradora.id))
    ) {
      if (!list.some(c => c.id === cotistaAdministradora.id)) {
        list.push(cotistaAdministradora);
      }
    }
    return list;
  }, [cotistasClientes, cotistaAdministradora, incluirCotaAdministradora, boatHasAdmQuota, cotistasSelecionadosIds]);

  const handleToggleCotista = (donoId: string) => {
    setCotistasSelecionadosIds(prev => {
      const next = prev.includes(donoId) ? prev.filter(id => id !== donoId) : [...prev, donoId];
      if (cotistaAdministradora && donoId === cotistaAdministradora.id) {
        setIncluirCotaAdministradora(next.includes(donoId));
      }
      return next;
    });
  };

  const handleToggleAdministradora = (checked: boolean) => {
    setIncluirCotaAdministradora(checked);
    if (!cotistaAdministradora) return;
    setCotistasSelecionadosIds(prev => {
      if (checked) {
        return prev.includes(cotistaAdministradora.id) ? prev : [...prev, cotistaAdministradora.id];
      }
      return prev.filter(id => id !== cotistaAdministradora.id);
    });
  };

  const handleSelectAllCotistas = () => {
    const base = cotistasClientes.map(d => d.id);
    if (incluirCotaAdministradora && cotistaAdministradora && !base.includes(cotistaAdministradora.id)) {
      base.push(cotistaAdministradora.id);
    }
    setCotistasSelecionadosIds(base);
  };

  const handleDeselectAllCotistas = () => {
    setCotistasSelecionadosIds([]);
    setIncluirCotaAdministradora(false);
  };

  const handleModalidadeChange = (novaModalidade: ModalidadeCobrancaOS) => {
    setModalidadeCobranca(novaModalidade);
    if (novaModalidade === 'dano_individual') {
      const targetResp = clienteResponsavelDanoId || cotistasClientes[0]?.id || '';
      if (targetResp && !clienteResponsavelDanoId) {
        setClienteResponsavelDanoId(targetResp);
      }
      if (targetResp) {
        setCotistasSelecionadosIds([targetResp]);
      }
      setQuorumMinimoAprovacao(1);
      setRequerAprovacao(true);
    } else if (novaModalidade === 'garantia_sem_custo') {
      setRequerAprovacao(false);
    } else {
      setQuorumMinimoAprovacao(Math.min(3, Math.max(cotistasClientes.length, 1)));
      if (cotistasSelecionadosIds.length <= 1 && cotistasClientes.length > 1) {
        const base = cotistasClientes.map(d => d.id);
        if (incluirCotaAdministradora && cotistaAdministradora) base.push(cotistaAdministradora.id);
        setCotistasSelecionadosIds(base);
      }
    }
  };

  const donosSelecionados = useMemo(() => {
    if (modalidadeCobranca === 'garantia_sem_custo') return [];
    if (modalidadeCobranca === 'dano_individual') {
      const resp = clientes.find(c => c.id === clienteResponsavelDanoId);
      return resp ? [resp] : [];
    }
    return cotistasParaRateioVisiveis.filter(d => cotistasSelecionadosIds.includes(d.id));
  }, [modalidadeCobranca, clientes, clienteResponsavelDanoId, cotistasParaRateioVisiveis, cotistasSelecionadosIds]);

  const outrosClientesDisponiveis = useMemo(() => {
    const donoIds = new Set(cotistasClientes.map(d => d.id));
    return clientes.filter(c => !isAdministradoraClient(c) && !donoIds.has(c.id));
  }, [clientes, cotistasClientes]);

  const titulo = linkedOS?.tituloChamado || linkedOS?.titulo || linkedChamado?.titulo || 'Serviço';
  const codigo = linkedOS?.codigoOS || linkedChamado?.codigoChamado || '—';

  // ─── Computed margin ───
  const margem = useMemo(() => {
    const c = parseFloat(custoReal) || 0;
    const v = parseFloat(valorRepassado) || 0;
    if (c === 0 && v === 0) return null;
    return v - c;
  }, [custoReal, valorRepassado]);

  // ─── Validation for advancing ───
  const canAdvanceFromTriagem = Boolean(linkedChamado && boat);

  const hasFornecedorFilled = Boolean(fornecedorId || oficinaNome.trim());
  const custoRealNum = (parseFloat(custoReal) || 0) || subtotalItensOficina;
  const valorRepassadoNum = (parseFloat(valorRepassado) || 0) || subtotalItensCliente;

  const canAdvanceFromOrcamento = Boolean(
    hasFornecedorFilled && (
      modalidadeCobranca === 'garantia_sem_custo' ||
      (modalidadeCobranca === 'dano_individual' && Boolean(clienteResponsavelDanoId) && valorRepassadoNum > 0) ||
      (modalidadeCobranca === 'rateio_cotistas' && custoRealNum > 0 && valorRepassadoNum > 0)
    )
  );

  const canAdvanceFromAprovacao = true; // Manual confirmation only

  const canAdvanceFromExecucao = true; // Manual confirmation only

  // Sincronização inteligente de bloqueio na embarcação considerando outras OSs
  const syncBoatBlockAfterSave = (
    targetOSId: string | null,
    candidateStatus: Manutencao['status'],
    candidateModo: ModoBloqueioOS,
    motivo: string,
    extraPatch?: Partial<Omit<Embarcacao, 'id'>>
  ) => {
    if (!boat) return;
    const nowIso = new Date().toISOString();
    const shouldThisBlock = doesOSBlockBoat({ status: candidateStatus, modoBloqueio: candidateModo });
    const hasOtherBlockingOS = manutencoes.some(m =>
      m.embarcacaoId === boat.id &&
      m.id !== targetOSId &&
      doesOSBlockBoat(m)
    );
    const willBlock = shouldThisBlock || hasOtherBlockingOS;
    const wasBlocked = Boolean(boat.emManutencao || boat.statusOperacional === 'em_manutencao');
    const effectiveStatusSince = wasBlocked && boat.dataAlteracaoStatus ? boat.dataAlteracaoStatus : nowIso;
    const effectiveForecast = prazoEntrega
      ? prazoEntrega
      : (extraPatch?.previsaoLiberacao ?? (willBlock ? boat.previsaoLiberacao : undefined));

    if (willBlock) {
      boatDB.update(boat.id, {
        statusOperacional: 'em_manutencao',
        motivoStatus: motivo,
        dataAlteracaoStatus: effectiveStatusSince,
        emManutencao: true,
        ...(effectiveForecast ? { previsaoLiberacao: effectiveForecast } : {}),
        ...(extraPatch || {}),
      });
    } else {
      boatDB.update(boat.id, {
        statusOperacional: 'disponivel',
        motivoStatus: undefined,
        dataAlteracaoStatus: nowIso,
        previsaoLiberacao: undefined,
        emManutencao: false,
        ...(extraPatch || {}),
      });
    }
  };

  // ─── Actions ───
  const handleGerarOS = async () => {
    if (!linkedChamado || !boat) return;
    setSaving(true);

    try {
      const nowIso = new Date().toISOString();
      const effectiveModalidade: ModalidadeCobrancaOS = linkedChamado.possivelDanoCliente ? 'dano_individual' : modalidadeCobranca;
      const initialTimeline = appendTimeline(
        undefined,
        'status',
        `OS gerada a partir do chamado ${linkedChamado.codigoChamado}.`,
        true
      );
      const newOS = await maintenanceDB.createAsync({
        embarcacaoId: linkedChamado.embarcacaoId,
        tituloChamado: `[${linkedChamado.codigoChamado}] ${linkedChamado.titulo}`,
        descricaoServico: `Chamado: ${linkedChamado.codigoChamado}\nSolicitante: ${linkedChamado.solicitanteNome}\n\nDescrição da Avaria:\n${linkedChamado.descricaoAvaria}${analiseNotes ? `\n\nObservações da Análise:\n${analiseNotes}` : ''}`,
        chamadoId: linkedChamado.id,
        origemServico: 'chamado',
        status: 'aguardando_orcamento',
        urgencia: linkedChamado.urgencia,
        modoBloqueio,
        modalidadeCobranca: effectiveModalidade,
        clienteResponsavelDanoId: effectiveModalidade === 'dano_individual' ? (clienteResponsavelDanoId || linkedChamado.clienteCausadorId || undefined) : undefined,
        reservaOrigemId: linkedChamado.reservaRelacionadaId,
        incluirCotaAdministradora: false,
        requerAprovacao: effectiveModalidade === 'garantia_sem_custo' ? false : requerAprovacao,
        quorumMinimoAprovacao: effectiveModalidade === 'dano_individual' ? 1 : Math.min(3, Math.max(cotistasClientes.length, 1)),
        fotos: Array.isArray(linkedChamado.fotos) && linkedChamado.fotos.length > 0 ? linkedChamado.fotos : undefined,
        timeline: initialTimeline,
        responsavelInterno: authorName,
        gerarFinanceiro: false,
        dataSaida: nowIso.split('T')[0],
        horasMotorAtual: boat.horasMotor || 0,
        createdAt: nowIso,
      });

      const updatedOsIds = Array.from(new Set([...(linkedChamado.osIds || []), newOS.id]));
      const blockedNow = doesOSBlockBoat({ status: 'aguardando_orcamento', modoBloqueio });

      // Update chamado status
      await chamadoDB.updateAsync(linkedChamado.id, {
        status: 'os_gerada',
        observacoesAnalise: analiseNotes || linkedChamado.observacoesAnalise,
        osId: newOS.id,
        osIds: updatedOsIds,
        bloqueouEmbarcacao: blockedNow,
        dataBloqueio: blockedNow ? nowIso : undefined,
      });

      syncBoatBlockAfterSave(
        newOS.id,
        'aguardando_orcamento',
        modoBloqueio,
        `Manutenção OS ${newOS.codigoOS} — ${linkedChamado.titulo}`
      );

      alert(
        `✅ OS ${newOS.codigoOS} gerada com sucesso!\n\n` +
        `${blockedNow ? `Embarcação ${getBoatCode(boat)} bloqueada na agenda.` : `Embarcação ${getBoatCode(boat)} mantida disponível na agenda (${modoBloqueio === 'nao_bloqueia' ? 'serviço sem bloqueio' : 'bloqueará apenas ao iniciar execução'}).`}\n` +
        `Avance para a aba "Orçamento" para registrar os valores.`
      );
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao gerar OS:', err);
      alert(err?.message || 'Erro ao gerar Ordem de Serviço.');
    } finally {
      setSaving(false);
    }
  };

  const resolveEffectiveCotistasForSave = (): string[] => {
    if (modalidadeCobranca === 'garantia_sem_custo') return [];
    if (modalidadeCobranca === 'dano_individual') {
      return clienteResponsavelDanoId ? [clienteResponsavelDanoId] : [];
    }
    return cotistasSelecionadosIds;
  };

  const handleSalvarOrcamento = async () => {
    if (!linkedOS) return;
    setSaving(true);

    const validPecas = itensOrcamento
      .filter(it => it.nome && it.nome.trim().length > 0)
      .map(it => ({
        ...it,
        nome: it.nome.trim(),
        quantidade: Number(it.quantidade) || 1,
        valorUnitario: Number(it.valorUnitario) || 0,
        custoUnitario: it.custoUnitario !== undefined ? Number(it.custoUnitario) : undefined
      }));

    const isSemCusto = modalidadeCobranca === 'garantia_sem_custo';
    const finalValorRepassado = isSemCusto ? 0 : (parseFloat(valorRepassado) || subtotalItensCliente || 0);
    const finalCustoReal = parseFloat(custoReal) || (subtotalItensOficina > 0 ? subtotalItensOficina : 0);
    const matchedFornecedor = fornecedoresList.find(f => f.id === fornecedorId);
    const effectiveCotistas = resolveEffectiveCotistasForSave();
    const effectiveRequerAprovacao = isSemCusto ? false : requerAprovacao;

    const prazoAlterado = (prazoEntrega || '') !== (linkedOS.prazoEntrega || linkedOS.previsaoTermino || '');
    const nextTimeline = prazoAlterado && prazoEntrega
      ? appendTimeline(linkedOS.timeline, 'prazo', `Previsão de entrega definida para ${formatDateBR(prazoEntrega)}.`, true)
      : linkedOS.timeline;

    try {
      await maintenanceDB.updateAsync(linkedOS.id, {
        fornecedorId,
        oficinaNome,
        oficinaCnpj: matchedFornecedor?.cnpjCpf || linkedOS.oficinaCnpj,
        custoReal: finalCustoReal,
        valorRepassado: finalValorRepassado,
        orcamento: finalValorRepassado,
        margemLucro: finalValorRepassado - finalCustoReal,
        descricaoServico: descricaoServico || linkedOS.descricaoServico,
        pecas: validPecas,
        cotistasSelecionados: effectiveCotistas,
        modoBloqueio,
        modalidadeCobranca,
        clienteResponsavelDanoId: modalidadeCobranca === 'dano_individual' ? (clienteResponsavelDanoId || undefined) : undefined,
        incluirCotaAdministradora: modalidadeCobranca === 'rateio_cotistas' ? incluirCotaAdministradora : false,
        requerAprovacao: effectiveRequerAprovacao,
        quorumMinimoAprovacao: modalidadeCobranca === 'dano_individual' ? 1 : Math.max(1, Number(quorumMinimoAprovacao) || 1),
        dataEntradaOficina: dataEntradaOficina || undefined,
        prazoEntrega: prazoEntrega || undefined,
        previsaoTermino: prazoEntrega || undefined,
        localizacao,
        responsavelInterno: responsavelInterno.trim() || undefined,
        fotos: osFotos,
        timeline: nextTimeline,
        gerarFinanceiro: false,
      });

      syncBoatBlockAfterSave(
        linkedOS.id,
        linkedOS.status,
        modoBloqueio,
        `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
      );

      alert('💾 Rascunho do orçamento, prazos, regras e cobrança salvos com sucesso!');
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao salvar orçamento:', err);
      alert(err?.message || 'Erro ao salvar orçamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvancarDeOrcamento = async (directStage: 'em_execucao' | 'aguardando_peca' = 'em_execucao') => {
    if (!linkedOS || !canAdvanceFromOrcamento) return;
    setSaving(true);

    const nowIso = new Date().toISOString();
    const validPecas = itensOrcamento
      .filter(it => it.nome && it.nome.trim().length > 0)
      .map(it => ({
        ...it,
        nome: it.nome.trim(),
        quantidade: Number(it.quantidade) || 1,
        valorUnitario: Number(it.valorUnitario) || 0,
        custoUnitario: it.custoUnitario !== undefined ? Number(it.custoUnitario) : undefined
      }));

    const isSemCusto = modalidadeCobranca === 'garantia_sem_custo';
    const finalValorRepassado = isSemCusto ? 0 : (parseFloat(valorRepassado) || subtotalItensCliente || 0);
    const finalCustoReal = parseFloat(custoReal) || (subtotalItensOficina > 0 ? subtotalItensOficina : 0);
    const effectiveCotistas = resolveEffectiveCotistasForSave();
    const effectiveRequerAprovacao = isSemCusto ? false : requerAprovacao;
    const matchedFornecedor = fornecedoresList.find(f => f.id === fornecedorId);

    try {
      if (effectiveRequerAprovacao) {
        const numCobrados = effectiveCotistas.length > 0 ? effectiveCotistas.length : Math.max(cotistasClientes.length, 1);
        const nextTimeline = appendTimeline(
          linkedOS.timeline,
          'status',
          `Orçamento de R$ ${formatMoney(finalValorRepassado)} enviado para aprovação${prazoEntrega ? ` (Previsão: ${formatDateBR(prazoEntrega)})` : ''}.`,
          true
        );

        await maintenanceDB.updateAsync(linkedOS.id, {
          status: 'aguardando_aprovacao',
          fornecedorId,
          oficinaNome,
          oficinaCnpj: matchedFornecedor?.cnpjCpf || linkedOS.oficinaCnpj,
          custoReal: finalCustoReal,
          valorRepassado: finalValorRepassado,
          orcamento: finalValorRepassado,
          margemLucro: finalValorRepassado - finalCustoReal,
          dataEnvioOrcamento: nowIso,
          descricaoServico: descricaoServico || linkedOS.descricaoServico,
          orcamentoStatus: 'enviado',
          pecas: validPecas,
          cotistasSelecionados: effectiveCotistas,
          modoBloqueio,
          modalidadeCobranca,
          clienteResponsavelDanoId: modalidadeCobranca === 'dano_individual' ? (clienteResponsavelDanoId || undefined) : undefined,
          incluirCotaAdministradora: modalidadeCobranca === 'rateio_cotistas' ? incluirCotaAdministradora : false,
          requerAprovacao: true,
          quorumMinimoAprovacao: modalidadeCobranca === 'dano_individual' ? 1 : Math.max(1, Number(quorumMinimoAprovacao) || 1),
          dataEntradaOficina: dataEntradaOficina || undefined,
          prazoEntrega: prazoEntrega || undefined,
          previsaoTermino: prazoEntrega || undefined,
          localizacao,
          responsavelInterno: responsavelInterno.trim() || undefined,
          fotos: osFotos,
          timeline: nextTimeline,
          gerarFinanceiro: false,
        });

        syncBoatBlockAfterSave(
          linkedOS.id,
          'aguardando_aprovacao',
          modoBloqueio,
          `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
        );

        alert(
          `✅ Orçamento enviado para a etapa de aprovação!\n\n` +
          `• Valor Total: R$ ${formatMoney(finalValorRepassado)}\n` +
          (modalidadeCobranca === 'dano_individual'
            ? `• Ressarcimento Individual (100%): ${donosSelecionados[0]?.nome || 'Cliente selecionado'}\n\n`
            : `• Quórum mínimo: ${Math.max(1, Number(quorumMinimoAprovacao) || 1)} sócio(s)\n• Cotas selecionadas (${numCobrados}): R$ ${formatMoney(finalValorRepassado / numCobrados)} cada\n\n`) +
          `Agora você já pode disparar o pedido de aprovação no WhatsApp privado dos cotistas.`
        );
        onRefresh();
      } else {
        const nextStatus = directStage === 'aguardando_peca' ? 'aguardando_peca' : 'em_execucao';
        const nextTimeline = appendTimeline(
          linkedOS.timeline,
          'status',
          nextStatus === 'aguardando_peca'
            ? `Orçamento salvo sem necessidade de aprovação; OS movida para Aguardando Peça / Agendamento.`
            : `Serviço encaminhado direto para Execução (aprovação dispensada)${prazoEntrega ? ` — Previsão: ${formatDateBR(prazoEntrega)}` : ''}.`,
          true
        );

        await maintenanceDB.updateAsync(linkedOS.id, {
          status: nextStatus,
          fornecedorId,
          oficinaNome,
          oficinaCnpj: matchedFornecedor?.cnpjCpf || linkedOS.oficinaCnpj,
          custoReal: finalCustoReal,
          valorRepassado: finalValorRepassado,
          orcamento: finalValorRepassado,
          margemLucro: finalValorRepassado - finalCustoReal,
          dataAprovacao: nowIso,
          dataInicioServico: nextStatus === 'em_execucao' ? nowIso : undefined,
          dataEntradaOficina: dataEntradaOficina || (nextStatus === 'em_execucao' ? getTodayIsoDate() : undefined),
          prazoEntrega: prazoEntrega || undefined,
          previsaoTermino: prazoEntrega || undefined,
          localizacao,
          responsavelInterno: responsavelInterno.trim() || undefined,
          fotos: osFotos,
          timeline: nextTimeline,
          aprovadoPor: isSemCusto ? 'Garantia / Sem Custo' : 'Dispensada (Revisão / Administradora)',
          descricaoServico: descricaoServico || linkedOS.descricaoServico,
          orcamentoStatus: 'aprovado',
          orcamentoAprovado: true,
          pecas: validPecas,
          cotistasSelecionados: effectiveCotistas,
          modoBloqueio,
          modalidadeCobranca,
          clienteResponsavelDanoId: modalidadeCobranca === 'dano_individual' ? (clienteResponsavelDanoId || undefined) : undefined,
          incluirCotaAdministradora: modalidadeCobranca === 'rateio_cotistas' ? incluirCotaAdministradora : false,
          requerAprovacao: false,
          quorumMinimoAprovacao: 1,
          gerarFinanceiro: false,
        });

        syncBoatBlockAfterSave(
          linkedOS.id,
          nextStatus,
          modoBloqueio,
          `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
        );

        alert(
          nextStatus === 'aguardando_peca'
            ? `✅ OS movida para "Aguardando Peça / Agendamento".`
            : `✅ Serviço encaminhado direto para Execução!\n\n${doesOSBlockBoat({ status: 'em_execucao', modoBloqueio }) ? `Embarcação ${getBoatCode(boat)} bloqueada durante a execução.` : `Embarcação ${getBoatCode(boat)} mantida disponível na agenda.`}`
        );
        onRefresh();
        onClose();
      }
    } catch (err: any) {
      console.error('Erro ao avançar orçamento:', err);
      alert(err?.message || 'Erro ao avançar orçamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnviarAprovacaoPrivada = async (onlyPending: boolean = false) => {
    if (!linkedOS) return;
    setSendingApproval(true);
    try {
      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/manutencoes/${encodeURIComponent(linkedOS.id)}/enviar-aprovacao`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          onlyPending,
          instance: 'pecas_servicos',
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || `Erro ao disparar aprovação privada (HTTP ${res.status}).`);
      }

      setDispatchSummary({
        sentCount: Number(json.sentCount) || 0,
        failedCount: Number(json.failedCount) || 0,
        skippedNoPhone: Number(json.skippedNoPhone) || 0,
        results: Array.isArray(json.results) ? json.results : [],
      });

      await syncWithRemote(true).catch(() => {});
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao enviar aprovação privada:', err);
      alert(err?.message || 'Erro ao disparar mensagens privadas de aprovação.');
    } finally {
      setSendingApproval(false);
    }
  };

  const handleRegistrarVotoManual = async (clienteId: string, decisao: 'aprovado' | 'reprovado') => {
    if (!linkedOS) return;
    const cliName = clientes.find(c => c.id === clienteId)?.nome || 'Cotista';
    const comentario = window.prompt(
      `Registrar voto manual de "${cliName}" (${decisao === 'aprovado' ? 'APROVAR' : 'REPROVAR'}).\n\nObservação / justificativa opcional:`,
      ''
    );
    if (comentario === null) return;

    setManualVotingClientId(clienteId);
    try {
      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/manutencoes/${encodeURIComponent(linkedOS.id)}/registrar-voto-manual`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          clienteId,
          decisao,
          comentario: comentario.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || `Erro ao registrar voto (HTTP ${res.status}).`);
      }

      await syncWithRemote(true).catch(() => {});
      onRefresh();

      if (json.autoApproved) {
        alert(
          `✅ Quórum mínimo atingido (${json.quorum?.approvedCount}/${json.quorum?.quorumRequired})!\n\n` +
          `O orçamento foi aprovado automaticamente e a OS avançou para Execução.`
        );
      }
    } catch (err: any) {
      console.error('Erro ao registrar voto manual:', err);
      alert(err?.message || 'Erro ao registrar voto manual.');
    } finally {
      setManualVotingClientId(null);
    }
  };

  const handleCopyMagicLink = async (clienteId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkId(clienteId);
      setTimeout(() => setCopiedLinkId(prev => (prev === clienteId ? null : prev)), 2500);
    } catch {
      window.prompt('Copie o link exclusivo de aprovação:', url);
    }
  };

  const handleAprovar = async (targetStage: 'em_execucao' | 'aguardando_peca' = 'em_execucao') => {
    if (!linkedOS) return;
    const msgConfirm = targetStage === 'aguardando_peca'
      ? 'Confirma aprovação do orçamento e encaminhamento para "Aguardando Peça / Agendamento"?'
      : 'Confirma que os sócios aprovaram o orçamento?\n\nA oficina será autorizada a iniciar o serviço.';
    if (!window.confirm(msgConfirm)) return;
    setSaving(true);

    try {
      const nowIso = new Date().toISOString();
      const effectiveMode = linkedOS.modoBloqueio || modoBloqueio;
      const nextStatus = targetStage === 'aguardando_peca' ? 'aguardando_peca' : 'em_execucao';
      const nextTimeline = appendTimeline(
        linkedOS.timeline,
        'aprovacao',
        nextStatus === 'aguardando_peca'
          ? 'Orçamento aprovado; aguardando chegada de peças / agendamento.'
          : 'Orçamento aprovado; serviço iniciado na oficina.',
        true
      );

      await maintenanceDB.updateAsync(linkedOS.id, {
        status: nextStatus,
        dataAprovacao: nowIso,
        dataInicioServico: nextStatus === 'em_execucao' ? nowIso : linkedOS.dataInicioServico,
        dataEntradaOficina: dataEntradaOficina || linkedOS.dataEntradaOficina || (nextStatus === 'em_execucao' ? getTodayIsoDate() : undefined),
        prazoEntrega: prazoEntrega || linkedOS.prazoEntrega || undefined,
        previsaoTermino: prazoEntrega || linkedOS.previsaoTermino || undefined,
        localizacao,
        responsavelInterno: responsavelInterno.trim() || linkedOS.responsavelInterno,
        timeline: nextTimeline,
        orcamentoStatus: 'aprovado',
        orcamentoAprovado: true,
        aprovadoPor: authorName,
        cotistasSelecionados: resolveEffectiveCotistasForSave(),
        gerarFinanceiro: false,
      });

      syncBoatBlockAfterSave(
        linkedOS.id,
        nextStatus,
        effectiveMode,
        `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
      );

      alert(
        nextStatus === 'aguardando_peca'
          ? '✅ Orçamento aprovado! OS movida para "Aguardando Peça".'
          : `✅ Orçamento aprovado! Serviço autorizado.\n\n${doesOSBlockBoat({ status: 'em_execucao', modoBloqueio: effectiveMode }) ? 'A embarcação permanece/fica bloqueada até a conclusão.' : 'A embarcação segue disponível na agenda conforme regra configurada.'}`
      );
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao aprovar orçamento:', err);
      alert(err?.message || 'Erro ao aprovar orçamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleIniciarExecucaoFromPeca = async () => {
    if (!linkedOS) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const effectiveMode = linkedOS.modoBloqueio || modoBloqueio;
      const nextTimeline = appendTimeline(
        linkedOS.timeline,
        'status',
        `Peças recebidas / agendamento confirmado — Serviço iniciado${prazoEntrega ? ` (Previsão: ${formatDateBR(prazoEntrega)})` : ''}.`,
        true
      );

      await maintenanceDB.updateAsync(linkedOS.id, {
        status: 'em_execucao',
        dataInicioServico: linkedOS.dataInicioServico || nowIso,
        dataEntradaOficina: dataEntradaOficina || linkedOS.dataEntradaOficina || getTodayIsoDate(),
        prazoEntrega: prazoEntrega || undefined,
        previsaoTermino: prazoEntrega || undefined,
        localizacao,
        responsavelInterno: responsavelInterno.trim() || undefined,
        timeline: nextTimeline,
        gerarFinanceiro: false,
      });

      syncBoatBlockAfterSave(
        linkedOS.id,
        'em_execucao',
        effectiveMode,
        `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
      );

      alert(
        `✅ Serviço movido para Execução!\n\n${doesOSBlockBoat({ status: 'em_execucao', modoBloqueio: effectiveMode }) ? `Embarcação ${getBoatCode(boat)} bloqueada durante a execução.` : `Embarcação ${getBoatCode(boat)} mantida disponível na agenda.`}`
      );
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao iniciar execução:', err);
      alert(err?.message || 'Erro ao iniciar execução.');
    } finally {
      setSaving(false);
    }
  };

  const handleReprovar = async () => {
    if (!linkedOS) return;
    if (!window.confirm('Reprovar o orçamento? A embarcação será liberada (caso não haja outra OS bloqueando) e a OS será encerrada.')) return;
    setSaving(true);

    try {
      const nextTimeline = appendTimeline(linkedOS.timeline, 'status', 'Orçamento reprovado e OS encerrada.', true);
      await maintenanceDB.updateAsync(linkedOS.id, {
        status: 'reprovado',
        orcamentoStatus: 'reprovado',
        orcamentoAprovado: false,
        timeline: nextTimeline,
        gerarFinanceiro: false,
      });

      syncBoatBlockAfterSave(
        linkedOS.id,
        'reprovado',
        linkedOS.modoBloqueio || 'imediato',
        ''
      );

      alert('❌ Orçamento reprovado. OS encerrada.');
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao reprovar:', err);
      alert(err?.message || 'Erro ao reprovar.');
    } finally {
      setSaving(false);
    }
  };

  const handleReabrirOS = async () => {
    if (!linkedOS) return;
    if (!window.confirm(`Reabrir a OS ${linkedOS.codigoOS} para refazer o orçamento?`)) return;
    setSaving(true);
    try {
      const nextTimeline = appendTimeline(linkedOS.timeline, 'status', 'OS reaberta para novo orçamento.', true);
      await maintenanceDB.updateAsync(linkedOS.id, {
        status: 'aguardando_orcamento',
        orcamentoStatus: 'pendente',
        orcamentoAprovado: false,
        timeline: nextTimeline,
        gerarFinanceiro: false,
      });

      syncBoatBlockAfterSave(
        linkedOS.id,
        'aguardando_orcamento',
        linkedOS.modoBloqueio || 'imediato',
        `Manutenção OS ${linkedOS.codigoOS} — ${titulo}`
      );

      alert(`✅ OS ${linkedOS.codigoOS} reaberta em "Orçamento".`);
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao reabrir OS:', err);
      alert(err?.message || 'Erro ao reabrir OS.');
    } finally {
      setSaving(false);
    }
  };

  const handleSalvarAcompanhamento = async () => {
    if (!linkedOS) return;
    setSaving(true);
    try {
      const prevPrazo = linkedOS.prazoEntrega || linkedOS.previsaoTermino || '';
      const nextTimeline = prazoEntrega !== prevPrazo && prazoEntrega
        ? appendTimeline(linkedOS.timeline, 'prazo', `Prazo atualizado para ${formatDateBR(prazoEntrega)}.`, true)
        : appendTimeline(linkedOS.timeline, 'nota', `Acompanhamento atualizado (${localizacao === 'oficina_externa' ? 'Oficina Externa' : 'Marina'}${responsavelInterno ? ` • Resp.: ${responsavelInterno}` : ''}).`, false);

      await maintenanceDB.updateAsync(linkedOS.id, {
        dataEntradaOficina: dataEntradaOficina || undefined,
        prazoEntrega: prazoEntrega || undefined,
        previsaoTermino: prazoEntrega || undefined,
        localizacao,
        responsavelInterno: responsavelInterno.trim() || undefined,
        timeline: nextTimeline,
        gerarFinanceiro: linkedOS.status === 'concluido' ? linkedOS.gerarFinanceiro : false,
      });
      setRetornoPrazo(prazoEntrega || '');
      if (boat && (doesOSBlockBoat({ status: linkedOS.status, modoBloqueio: linkedOS.modoBloqueio }) || boat.emManutencao)) {
        boatDB.update(boat.id, {
          previsaoLiberacao: prazoEntrega || undefined,
        });
      }
      alert('✅ Prazo, localização e responsável salvos!');
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao salvar acompanhamento:', err);
      alert(err?.message || 'Erro ao salvar acompanhamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleRegistrarRetorno = async (enviarWhatsApp: boolean) => {
    if (!linkedOS) return;
    if (!retornoMsg.trim()) {
      alert('Escreva a mensagem de retorno para o cliente antes de enviar/registrar.');
      return;
    }
    setSendingRetorno(true);
    setRetornoFeedback(null);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/manutencoes/${encodeURIComponent(linkedOS.id)}/registrar-retorno`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mensagem: retornoMsg.trim(),
          prazoEntrega: retornoPrazo || null,
          proximoRetornoClienteEm: proximoRetorno || null,
          enviarWhatsApp,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Falha ao registrar retorno (HTTP ${res.status}).`);
      }

      const savedPrazo = data?.manutencao?.prazoEntrega || retornoPrazo || '';
      setPrazoEntrega(savedPrazo);
      setRetornoPrazo(savedPrazo);
      setRetornoMsg('');

      if (enviarWhatsApp && data?.dispatch) {
        const sent = Number(data.dispatch.sentCount || 0);
        const skipped = Number(data.dispatch.skippedNoPhone || 0);
        const failed = Number(data.dispatch.failedCount || 0);
        setRetornoFeedback({
          ok: sent > 0 || failed === 0,
          text: `Retorno registrado no Portal e enviado no WhatsApp privado para ${sent} cotista(s)${skipped > 0 ? ` • ${skipped} sem telefone` : ''}${failed > 0 ? ` • ${failed} falha(s)` : ''}.`,
        });
      } else {
        setRetornoFeedback({
          ok: true,
          text: 'Retorno registrado com sucesso e visível aos cotistas no Portal do Cliente.',
        });
      }

      await syncWithRemote(true);
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao registrar retorno:', err);
      setRetornoFeedback({
        ok: false,
        text: err?.message || 'Erro ao registrar retorno aos clientes.',
      });
    } finally {
      setSendingRetorno(false);
    }
  };

  const handlePhotosChange = async (nextUrls: string[]) => {
    setOsFotos(nextUrls);
    if (!linkedOS) return;
    try {
      await maintenanceDB.updateAsync(linkedOS.id, {
        fotos: nextUrls,
        gerarFinanceiro: linkedOS.status === 'concluido' ? linkedOS.gerarFinanceiro : false,
      });
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar fotos da OS:', err);
    }
  };

  const handleAddTimelineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedOS || !timelineNote.trim()) return;
    setSavingNote(true);
    try {
      const nextTimeline = appendTimeline(linkedOS.timeline, 'nota', timelineNote.trim(), timelineVisibleToClient);
      await maintenanceDB.updateAsync(linkedOS.id, {
        timeline: nextTimeline,
        gerarFinanceiro: linkedOS.status === 'concluido' ? linkedOS.gerarFinanceiro : false,
      });
      setTimelineNote('');
      setTimelineVisibleToClient(false);
      onRefresh();
    } catch (err: any) {
      alert(err?.message || 'Erro ao registrar anotação.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateAchadoOS = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedOS || !boat) return;
    if (!achadoTitulo.trim()) {
      alert('Informe o título do achado / serviço adicional.');
      return;
    }
    setCreatingAchado(true);
    try {
      const nowIso = new Date().toISOString();
      const tituloFinal = `[Achado ${linkedOS.codigoOS}] ${achadoTitulo.trim()}`;
      const childOS = await maintenanceDB.createAsync({
        embarcacaoId: boat.id,
        chamadoId: linkedOS.chamadoId,
        osOrigemId: linkedOS.id,
        origemServico: 'achado_revisao',
        categoria: 'corretiva',
        titulo: tituloFinal,
        tituloChamado: tituloFinal,
        descricaoServico: achadoDescricao.trim() || `Serviço adicional identificado durante a OS ${linkedOS.codigoOS}.`,
        status: 'aguardando_orcamento',
        urgencia: achadoUrgencia,
        modoBloqueio: achadoModoBloqueio,
        modalidadeCobranca: 'rateio_cotistas',
        incluirCotaAdministradora: false,
        requerAprovacao: achadoRequerAprovacao,
        quorumMinimoAprovacao: Math.min(3, Math.max(cotistasClientes.length, 1)),
        horasMotorAtual: boat.horasMotor || 0,
        responsavelInterno: authorName,
        timeline: appendTimeline(undefined, 'status', `Achado registrado a partir da OS ${linkedOS.codigoOS}.`, true),
        dataSaida: nowIso.split('T')[0],
        gerarFinanceiro: false,
      });

      const updatedParentTimeline = appendTimeline(
        linkedOS.timeline,
        'nota',
        `Achado registrado: ${childOS.codigoOS} — ${achadoTitulo.trim()}.`,
        true
      );
      await maintenanceDB.updateAsync(linkedOS.id, {
        timeline: updatedParentTimeline,
        gerarFinanceiro: linkedOS.status === 'concluido' ? linkedOS.gerarFinanceiro : false,
      });

      if (doesOSBlockBoat({ status: 'aguardando_orcamento', modoBloqueio: achadoModoBloqueio })) {
        syncBoatBlockAfterSave(
          childOS.id,
          'aguardando_orcamento',
          achadoModoBloqueio,
          `Achado OS ${childOS.codigoOS} — ${achadoTitulo.trim()}`
        );
      }

      setShowAchadoForm(false);
      setAchadoTitulo('');
      setAchadoDescricao('');
      alert(`✅ Nova OS de achado ${childOS.codigoOS} criada na coluna "Orçamento"!`);
      onRefresh();
    } catch (err: any) {
      console.error('Erro ao registrar achado:', err);
      alert(err?.message || 'Erro ao criar OS de achado.');
    } finally {
      setCreatingAchado(false);
    }
  };

  const handleConcluirServico = async () => {
    if (!linkedOS || !boat) return;

    const effectiveModalidade: ModalidadeCobrancaOS = linkedOS.modalidadeCobranca || modalidadeCobranca || 'rateio_cotistas';
    const effectiveRespDano = linkedOS.clienteResponsavelDanoId || clienteResponsavelDanoId;
    const effectiveIncluiAdm = linkedOS.incluirCotaAdministradora ?? incluirCotaAdministradora;

    let cotistasFinais: string[] = [];
    if (effectiveModalidade === 'dano_individual') {
      if (!effectiveRespDano) {
        alert('⚠️ Selecione o cliente responsável pelo dano antes de concluir esta Ordem de Serviço.');
        return;
      }
      cotistasFinais = [effectiveRespDano];
    } else if (effectiveModalidade === 'rateio_cotistas') {
      cotistasFinais = cotistasSelecionadosIds.length > 0
        ? cotistasSelecionadosIds
        : (Array.isArray(linkedOS.cotistasSelecionados) ? linkedOS.cotistasSelecionados : []);
      if (donos.length > 0 && cotistasFinais.length === 0) {
        alert('⚠️ Por favor, selecione pelo menos um cotista para receber a cobrança financeira desta Ordem de Serviço.');
        return;
      }
    }

    const valorTotal = effectiveModalidade === 'garantia_sem_custo'
      ? 0
      : (Number(linkedOS.valorRepassado ?? (parseFloat(valorRepassado) || 0)) || 0);
    const shouldGenerateFin = effectiveModalidade !== 'garantia_sem_custo' && cotistasFinais.length > 0 && valorTotal > 0;
    const valorPorCota = cotistasFinais.length > 0 ? valorTotal / cotistasFinais.length : valorTotal;

    let financeiroResumo = '• Garantia / Sem custo aos clientes (nenhum lançamento de receita será gerado).';
    if (effectiveModalidade === 'dano_individual') {
      const respCli = clientes.find(c => c.id === cotistasFinais[0]);
      financeiroResumo = `• Gerar 1 lançamento de Ressarcimento Individual (100%):\n  → ${respCli?.nome || cotistasFinais[0]}: R$ ${formatMoney(valorTotal)}`;
    } else if (effectiveModalidade === 'rateio_cotistas') {
      if (cotistasFinais.length > 0) {
        const nomesLista = cotistasFinais.map(cid => clientes.find(c => c.id === cid)?.nome || cid);
        financeiroResumo = `• Gerar ${cotistasFinais.length} lançamento(s) financeiro(s):\n  ${nomesLista.map(n => `→ ${n}`).join('\n')}\n\n• Valor por cota: R$ ${formatMoney(valorPorCota)} (Total: R$ ${formatMoney(valorTotal)})`;
      } else {
        financeiroResumo = '• Embarcação sem cotistas vinculados (nenhum lançamento de rateio será gerado).';
      }
    }

    if (!window.confirm(
      `Confirma a conclusão do serviço ${linkedOS.codigoOS}?\n\n` +
      `Isso vai:\n` +
      `• Atualizar a disponibilidade da embarcação ${getBoatCode(boat)}\n` +
      `${financeiroResumo}`
    )) return;
    setSaving(true);

    try {
      const nowIso = new Date().toISOString();
      const finalCustoReal = Number(linkedOS.custoReal ?? (parseFloat(custoReal) || 0)) || 0;
      const isRevisao =
        linkedOS.categoria === 'revisao_periodica' ||
        linkedOS.origemServico === 'revisao_periodica' ||
        linkedOS.categoria === 'preventiva';
      const horasRevisionConclusao = Number(linkedOS.horasMotorAtual ?? boat.horasMotor ?? 0) || 0;
      const nextTimeline = appendTimeline(linkedOS.timeline, 'status', `Serviço ${linkedOS.codigoOS} concluído.`, true);

      const { transacoesGeradas } = await maintenanceDB.updateAsync(linkedOS.id, {
        status: 'concluido',
        dataConclusao: nowIso,
        concluidoEm: nowIso,
        dataTermino: nowIso.split('T')[0],
        concluidoPor: authorName,
        modalidadeCobranca: effectiveModalidade,
        clienteResponsavelDanoId: effectiveModalidade === 'dano_individual' ? effectiveRespDano : undefined,
        incluirCotaAdministradora: effectiveModalidade === 'rateio_cotistas' ? effectiveIncluiAdm : false,
        gerarFinanceiro: shouldGenerateFin,
        custoReal: finalCustoReal > 0 ? finalCustoReal : undefined,
        valorRepassado: valorTotal > 0 ? valorTotal : 0,
        margemLucro: valorTotal - finalCustoReal,
        cotistasSelecionados: cotistasFinais,
        horasMotorAtual: horasRevisionConclusao > 0 ? horasRevisionConclusao : linkedOS.horasMotorAtual,
        dataEntradaOficina: dataEntradaOficina || linkedOS.dataEntradaOficina || undefined,
        prazoEntrega: prazoEntrega || linkedOS.prazoEntrega || undefined,
        previsaoTermino: prazoEntrega || linkedOS.previsaoTermino || undefined,
        localizacao,
        responsavelInterno: responsavelInterno.trim() || linkedOS.responsavelInterno,
        fotos: osFotos,
        timeline: nextTimeline,
      });

      // Update linked chamado only if no other open OS exists for it
      if (linkedChamado) {
        const hasOtherOpenOSForChamado = manutencoes.some(m =>
          m.id !== linkedOS.id &&
          (m.chamadoId === linkedChamado.id || (linkedChamado.osIds || []).includes(m.id)) &&
          m.status !== 'concluido' &&
          m.status !== 'reprovado'
        );
        if (!hasOtherOpenOSForChamado) {
          await chamadoDB.updateAsync(linkedChamado.id, {
            status: 'concluido',
            dataResolucao: nowIso,
          });
        }
      }

      syncBoatBlockAfterSave(
        linkedOS.id,
        'concluido',
        linkedOS.modoBloqueio || 'imediato',
        `Manutenção OS ${linkedOS.codigoOS}`,
        {
          observacaoStatus: `Liberada após conclusão da OS ${linkedOS.codigoOS}`,
          ...(isRevisao && horasRevisionConclusao > 0
            ? { horasUltimaManutencao: Math.max(boat.horasUltimaManutencao || 0, horasRevisionConclusao) }
            : {}),
        }
      );

      alert(
        `✅ Serviço ${linkedOS.codigoOS} concluído!\n\n` +
        `${transacoesGeradas.length > 0
          ? `${transacoesGeradas.length} lançamento(s) financeiro(s) gerado(s).`
          : 'Nenhum lançamento financeiro de cobrança gerado para esta OS.'}`
      );
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao concluir serviço:', err);
      alert(err?.message || 'Erro ao concluir o serviço.');
    } finally {
      setSaving(false);
    }
  };

  const handleDescartarChamado = async () => {
    if (!linkedChamado) return;
    if (!window.confirm(`Descartar o chamado ${linkedChamado.codigoChamado}?\n\nIsto indica que a avaria não requer intervenção.`)) return;
    setSaving(true);
    try {
      await chamadoDB.updateAsync(linkedChamado.id, { status: 'descartado' });
      onRefresh();
      onClose();
    } catch (err: any) {
      console.error('Erro ao descartar chamado:', err);
      alert(err?.message || 'Erro ao descartar chamado.');
    } finally {
      setSaving(false);
    }
  };

  // ─── Render ───
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92dvh]">

        {/* ── Header ── */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 flex items-center justify-between gap-2 border-b border-slate-200/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-sm text-slate-900 truncate">{titulo}</h3>
                <span className="font-mono text-xs font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 shrink-0">
                  {codigo}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-normal mt-0.5 flex items-center gap-1.5">
                <Ship className="w-3 h-3" /> {getBoatCode(boat)}
                {boat?.modelo && <span className="text-slate-400">• {boat.modelo}</span>}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── Stepper ── */}
        <div className="px-4 sm:px-6 py-3 sm:py-3.5 border-b border-slate-100 shrink-0 bg-white overflow-x-auto hide-scrollbar">
          <div className="flex items-center justify-between min-w-[460px]">
            {PHASES.map((phase, idx) => {
              const PhaseIcon = phase.icon;
              const isCompleted = currentPhase !== 'reprovado' && idx < currentPhaseIdx;
              const isCurrent = currentPhase !== 'reprovado' && idx === currentPhaseIdx;

              return (
                <React.Fragment key={phase.id}>
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-colors ${
                      isCompleted ? 'bg-slate-900 border-slate-900 text-white' :
                      isCurrent ? 'bg-slate-900 border-slate-900 text-white ring-2 ring-slate-900/20' :
                      'bg-slate-100 border-slate-200 text-slate-400'
                    }`}>
                      {isCompleted ? <CheckCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <PhaseIcon className="w-3.5 h-3.5" />}
                    </div>
                    <span className={`text-[10px] sm:text-[11px] font-medium text-center leading-tight ${
                      isCompleted ? 'text-slate-700' :
                      isCurrent ? 'text-slate-900 font-semibold' :
                      'text-slate-400'
                    }`}>
                      {phase.label}
                    </span>
                  </div>
                  {idx < PHASES.length - 1 && (
                    <div className={`flex-1 h-0.5 mx-1 sm:mx-2 rounded-full transition-colors ${
                      isCompleted ? 'bg-slate-900' : 'bg-slate-200'
                    }`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
          {currentPhase === 'reprovado' && (
            <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium flex items-center gap-1.5">
              <Ban className="w-3.5 h-3.5 shrink-0" />
              Orçamento reprovado — você pode reabrir esta OS para revisar e enviar um novo orçamento.
            </div>
          )}
        </div>

        {/* ── Body (scrollable) ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">

          {/* ── Summary Box ── */}
          <div className="p-3.5 bg-slate-50/70 rounded-lg border border-slate-200 space-y-2 text-xs">
            {(linkedOS?.origemServico || linkedChamado?.solicitanteTipo) && (
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-500">Origem</span>
                <span className={`font-medium text-[11px] px-2 py-0.5 rounded border ${
                  linkedOS?.origemServico === 'revisao_periodica'
                    ? 'text-indigo-700 bg-indigo-50 border-indigo-200/70'
                    : linkedOS?.origemServico === 'achado_revisao'
                    ? 'text-amber-700 bg-amber-50 border-amber-200/70'
                    : 'text-slate-700 bg-white border-slate-200'
                }`}>
                  {linkedOS?.origemServico === 'revisao_periodica'
                    ? 'Revisão periódica'
                    : linkedOS?.origemServico === 'achado_revisao'
                    ? 'Achado / serviço extra'
                    : `Chamado (${linkedChamado?.reservaRelacionadaId ? 'checklist' : linkedChamado?.solicitanteTipo || 'marina'})`}
                </span>
              </div>
            )}
            {linkedChamado && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500">Chamado</span>
                  <span className="font-mono font-semibold text-slate-900">{linkedChamado.codigoChamado}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500">Solicitante</span>
                  <span className="font-medium text-slate-900">{linkedChamado.solicitanteNome}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500">Urgência</span>
                  <span className="font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded text-[11px]">
                    {linkedChamado.urgencia}
                  </span>
                </div>
              </>
            )}
            {linkedOS && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500">Código OS</span>
                  <span className="font-mono font-semibold text-slate-900">{linkedOS.codigoOS}</span>
                </div>
                {parentOS && (
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-500 flex items-center gap-1">
                      <GitBranch className="w-3 h-3" /> OS Origem
                    </span>
                    <span className="font-mono font-medium text-amber-800 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded text-[11px]">
                      ← {parentOS.codigoOS}
                    </span>
                  </div>
                )}
                {childOSs.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-500 flex items-center gap-1 shrink-0">
                      <GitBranch className="w-3 h-3" /> Desdobramentos
                    </span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {childOSs.map(child => (
                        <span
                          key={child.id}
                          className="font-mono text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/70"
                        >
                          {child.codigoOS}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {(linkedOS.oficinaNome || linkedOS.fornecedorId) && (
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-500">Fornecedor / oficina</span>
                    <span className="font-medium text-slate-900">
                      {linkedOS.oficinaNome || fornecedoresList.find(f => f.id === linkedOS.fornecedorId)?.nomeFantasia || '—'}
                    </span>
                  </div>
                )}
                {(linkedOS.prazoEntrega || linkedOS.previsaoTermino) && (() => {
                  const dl = getDeadlineInfo(linkedOS.prazoEntrega || linkedOS.previsaoTermino, linkedOS.status);
                  return (
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-500">Prazo de entrega</span>
                      <span className={`font-medium text-[11px] px-2 py-0.5 rounded border ${
                        dl.status === 'overdue'
                          ? 'text-rose-700 bg-rose-50 border-rose-200'
                          : dl.status === 'today' || dl.status === 'soon'
                          ? 'text-amber-700 bg-amber-50 border-amber-200'
                          : 'text-slate-700 bg-white border-slate-200'
                      }`}>
                        {formatDateBR(linkedOS.prazoEntrega || linkedOS.previsaoTermino)} • {dl.label}
                      </span>
                    </div>
                  );
                })()}
              </>
            )}
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-500">Cotistas</span>
              <span className="font-medium text-slate-900 text-right">
                {donos.length > 0 ? donos.map(d => d.nome).join(', ') : 'Nenhum cotista vinculado'}
              </span>
            </div>
            {boat && (() => {
              const modalBlockInfo = linkedOS ? getOSBlockDuration(linkedOS) : null;
              const isBoatBlockedNow = Boolean(boat.emManutencao || boat.statusOperacional === 'em_manutencao' || modalBlockInfo?.isBlockingNow);
              const blockLabelSuffix = modalBlockInfo?.isBlockingNow && modalBlockInfo.label
                ? ` • ${modalBlockInfo.label}`
                : '';

              return (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-500">Status da embarcação</span>
                  <span className={`font-medium text-[11px] px-2 py-0.5 rounded border ${
                    isBoatBlockedNow ? 'text-rose-700 bg-rose-50 border-rose-200/60' :
                    boat.statusOperacional === 'pendencia' ? 'text-amber-700 bg-amber-50 border-amber-200/60' :
                    'text-emerald-700 bg-emerald-50 border-emerald-200/60'
                  }`}>
                    {isBoatBlockedNow ? `Bloqueada${blockLabelSuffix}` :
                     boat.statusOperacional === 'pendencia' ? 'Pendência' :
                     'Disponível'}
                  </span>
                </div>
              );
            })()}
            {linkedOS && (() => {
              const modalFollowupInfo = getClientFollowupStatus(linkedOS);
              if (!modalFollowupInfo.label && !modalFollowupInfo.lastReturnIso) return null;
              return (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-500">Retorno ao cliente</span>
                  <span className={`font-medium text-[11px] px-2 py-0.5 rounded border ${
                    modalFollowupInfo.status === 'overdue'
                      ? 'text-rose-700 bg-rose-50 border-rose-200'
                      : modalFollowupInfo.status === 'today'
                      ? 'text-amber-800 bg-amber-50 border-amber-200'
                      : modalFollowupInfo.status === 'ok'
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : 'text-slate-600 bg-white border-slate-200'
                  }`}>
                    {modalFollowupInfo.label || `Último: ${formatDateBR(modalFollowupInfo.lastReturnIso)}`}
                  </span>
                </div>
              );
            })()}
          </div>

          {/* ── Reservation Conflict Alert Banner ── */}
          {conflictingReservations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5 text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                Atenção: {conflictingReservations.length} reserva(s) agendada(s) para esta embarcação no período
              </div>
              <div className="space-y-1 pl-5 text-[11px] text-amber-800">
                {conflictingReservations.slice(0, 3).map((res) => {
                  const resClient = clientes.find(c => c.id === res.clienteId);
                  return (
                    <div key={res.id} className="flex items-center justify-between gap-2">
                      <span>
                        • <strong>{formatDateBR(res.data)}</strong> ({res.periodo === 'dia_inteiro' ? 'Dia todo' : res.periodo === 'manha' ? 'Manhã' : res.periodo === 'tarde' ? 'Tarde' : res.periodo}) — {resClient?.nome || 'Cliente'}
                      </span>
                      <span className="font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-white/80 border border-amber-200/80">
                        {res.status}
                      </span>
                    </div>
                  );
                })}
                {conflictingReservations.length > 3 && (
                  <p className="text-[11px] font-medium">... e mais {conflictingReservations.length - 3} reserva(s).</p>
                )}
              </div>
            </div>
          )}

          {/* ── Description ── */}
          {(linkedChamado?.descricaoAvaria || linkedOS?.descricaoServico) && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-500 block">Descrição</span>
              <div className="p-3 bg-white rounded-lg border border-slate-200 text-xs text-slate-700 font-normal whitespace-pre-wrap">
                {linkedOS?.descricaoServico || linkedChamado?.descricaoAvaria}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════ */}
          {/* ── Phase-specific content ── */}
          {/* ══════════════════════════════════════════════════════════ */}

          {/* ── TRIAGEM Phase ── */}
          {currentPhase === 'triagem' && linkedChamado && (
            <div className="space-y-4 p-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <h4 className="font-semibold text-xs text-slate-900 flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-slate-600" />
                Análise técnica
              </h4>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Observações da análise
                </label>
                <textarea
                  rows={3}
                  value={analiseNotes}
                  onChange={(e) => setAnaliseNotes(e.target.value)}
                  placeholder="Registre aqui suas observações técnicas, diagnóstico inicial..."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-normal text-slate-900 outline-none resize-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Impacto na agenda da embarcação
                  </label>
                  <select
                    value={modoBloqueio}
                    onChange={(e) => setModoBloqueio(e.target.value as ModoBloqueioOS)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="nao_bloqueia">Não bloqueia reservas (estético/superficial)</option>
                    <option value="na_execucao">Bloquear apenas quando entrar em execução</option>
                    <option value="imediato">Bloqueio imediato (indisponível desde já)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Modalidade de cobrança
                  </label>
                  <select
                    value={modalidadeCobranca}
                    onChange={(e) => handleModalidadeChange(e.target.value as ModalidadeCobrancaOS)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="rateio_cotistas">Rateio entre cotistas</option>
                    <option value="dano_individual">Dano causado por cliente (100%)</option>
                    <option value="garantia_sem_custo">Garantia / Sem custo aos clientes</option>
                  </select>
                </div>
              </div>

              {modalidadeCobranca === 'dano_individual' && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Cliente responsável pelo dano
                  </label>
                  <select
                    value={clienteResponsavelDanoId}
                    onChange={(e) => {
                      setClienteResponsavelDanoId(e.target.value);
                      if (e.target.value) setCotistasSelecionadosIds([e.target.value]);
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="">Selecione o cliente causador...</option>
                    {cotistasClientes.length > 0 && (
                      <optgroup label="Cotistas desta embarcação">
                        {cotistasClientes.map(c => (
                          <option key={c.id} value={c.id}>{c.nome}{c.cota ? ` (Cota ${c.cota})` : ''}</option>
                        ))}
                      </optgroup>
                    )}
                    {outrosClientesDisponiveis.length > 0 && (
                      <optgroup label="Demais clientes cadastrados">
                        {outrosClientesDisponiveis.map(c => (
                          <option key={c.id} value={c.id}>{c.nome}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              )}

              {modalidadeCobranca !== 'garantia_sem_custo' && (
                <label className="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-slate-200 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={requerAprovacao}
                    onChange={(e) => setRequerAprovacao(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span className="font-medium text-slate-700">
                    Exigir aprovação dos clientes após orçamento (pode ser ajustado na próxima etapa)
                  </span>
                </label>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={handleGerarOS}
                  disabled={saving || !canAdvanceFromTriagem}
                  className="flex-1 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {modoBloqueio === 'imediato' ? 'Gerar OS e bloquear embarcação' : 'Gerar OS (sem bloqueio imediato)'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={handleDescartarChamado}
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 hover:text-rose-700 font-semibold text-xs rounded-lg transition-colors cursor-pointer border border-slate-200 hover:border-rose-200 shadow-xs"
                >
                  Descartar
                </button>
              </div>
              <p className="text-[11px] text-slate-500 font-normal flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-slate-400" />{' '}
                {modoBloqueio === 'imediato'
                  ? 'Ao gerar a OS, a embarcação será bloqueada imediatamente para novas reservas.'
                  : modoBloqueio === 'na_execucao'
                  ? 'A embarcação segue disponível na agenda durante a cotação e só será bloqueada ao iniciar o serviço.'
                  : 'Esta OS não bloqueará a embarcação na agenda.'}
              </p>
            </div>
          )}

          {/* ── ORÇAMENTO Phase ── */}
          {currentPhase === 'orcamento' && linkedOS && (
            <div className="space-y-4 p-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <h4 className="font-semibold text-xs text-slate-900 flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-slate-600" />
                Dados do orçamento e regras do serviço
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-white rounded-lg border border-slate-200">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Impacto na agenda (Bloqueio)
                  </label>
                  <select
                    value={modoBloqueio}
                    onChange={(e) => setModoBloqueio(e.target.value as ModoBloqueioOS)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="nao_bloqueia">Não bloqueia reservas</option>
                    <option value="na_execucao">Bloquear só na execução</option>
                    <option value="imediato">Bloqueio imediato</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Modalidade de cobrança
                  </label>
                  <select
                    value={modalidadeCobranca}
                    onChange={(e) => handleModalidadeChange(e.target.value as ModalidadeCobrancaOS)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="rateio_cotistas">Rateio entre cotistas</option>
                    <option value="dano_individual">Dano causado por cliente (100%)</option>
                    <option value="garantia_sem_custo">Garantia / Sem custo aos clientes</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-700">
                    Fornecedor / oficina *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setModalInitialEditId(undefined);
                      setShowFornecedoresModal(true);
                    }}
                    className="text-xs font-semibold text-slate-900 hover:underline flex items-center gap-1 cursor-pointer transition-colors"
                    title="Cadastrar novo fornecedor ou oficina"
                  >
                    <Plus className="w-3 h-3" /> Novo fornecedor
                  </button>
                </div>

                <SearchableFornecedorSelect
                  value={fornecedorId}
                  onChange={(newId) => handleFornecedorChange(newId)}
                  fornecedores={fornecedoresList}
                  fallbackNome={oficinaNome}
                  onAddNew={() => {
                    setModalInitialEditId(undefined);
                    setShowFornecedoresModal(true);
                  }}
                  onEdit={(id) => {
                    setModalInitialEditId(id);
                    setShowFornecedoresModal(true);
                  }}
                  onDelete={async (id) => {
                    const f = fornecedoresList.find(item => item.id === id);
                    const nome = f?.nomeFantasia || oficinaNome || 'este fornecedor';
                    if (window.confirm(`Deseja realmente remover o fornecedor "${nome}"?`)) {
                      await fornecedorDB.delete(id);
                      handleFornecedorChange('');
                      await fetchFornecedores();
                      if (onRefresh) onRefresh();
                    }
                  }}
                  onPromoteToPecas={handlePromoteFornecedor}
                />

                {fornecedoresList.length === 0 && (
                  <p className="text-[11px] text-amber-600 font-normal pl-1">
                    Nenhum fornecedor cadastrado. Clique em &ldquo;+ Novo fornecedor&rdquo; para cadastrar a oficina.
                  </p>
                )}
              </div>

              {/* DETALHAMENTO DE ITENS, PEÇAS E SERVIÇOS DO ORÇAMENTO */}
              <div className="space-y-3 pt-3 border-t border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-slate-600" />
                      Itens e serviços do orçamento ({itensOrcamento.length})
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Descreva cada peça e serviço. O custo final do cliente e o rateio por cotista são calculados automaticamente.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddItem()}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar item
                  </button>
                </div>

                {/* Sugestões Rápidas (Chips) */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs subtle-scrollbar">
                  <span className="text-xs font-medium text-slate-400 shrink-0 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-slate-400" /> Atalhos:
                  </span>
                  {[
                    { label: 'Óleo 4T Náutico', tipo: 'peca' as const, valor: 95 },
                    { label: 'Filtro de Óleo', tipo: 'peca' as const, valor: 140 },
                    { label: 'Filtro Combustível', tipo: 'peca' as const, valor: 180 },
                    { label: 'Velas de Ignição', tipo: 'peca' as const, valor: 85 },
                    { label: 'Mão de Obra de Revisão', tipo: 'servico' as const, valor: 450 },
                    { label: 'Revisão de Turbina / Cinta', tipo: 'servico' as const, valor: 650 },
                    { label: 'Reparo Elétrico / Chicote', tipo: 'servico' as const, valor: 350 },
                  ].map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAddItem(preset.label, preset.tipo, preset.valor)}
                      className="px-2 py-1 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded text-[11px] shrink-0 font-medium transition-colors cursor-pointer"
                      title={`Adicionar ${preset.label}`}
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>

                {/* Tabela ou Empty State */}
                {itensOrcamento.length === 0 ? (
                  <div className="p-5 bg-white rounded-xl border border-dashed border-slate-200 text-center space-y-2">
                    <Package className="w-7 h-7 text-slate-300 mx-auto" />
                    <p className="text-xs text-slate-600 font-medium">
                      Nenhum item discriminado ainda no orçamento.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddItem()}
                        className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs"
                      >
                        + Adicionar primeiro item
                      </button>
                      {parseFloat(valorRepassado) > 0 && (
                        <button
                          type="button"
                          onClick={handleConvertValorEmItem}
                          className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs"
                        >
                          Converter valor atual (R$ {formatMoney(parseFloat(valorRepassado))})
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white subtle-scrollbar">
                      <table className="w-full text-left text-xs min-w-[760px]">
                        <thead className="bg-slate-50 text-[11px] font-medium text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 min-w-[340px]">Descrição da peça ou serviço</th>
                            <th className="py-2.5 px-2 w-24 text-center">Tipo</th>
                            <th className="py-2.5 px-2 w-16 text-center">Qtd</th>
                            <th className="py-2.5 px-2 w-32 text-right">Val. unitário (R$)</th>
                            <th className="py-2.5 px-2 w-28 text-right text-slate-400 font-normal">Custo ofic. (R$)</th>
                            <th className="py-2.5 px-3 w-32 text-right font-semibold text-slate-900">Subtotal cliente</th>
                            <th className="py-2.5 px-2 w-10 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {itensOrcamento.map((item, idx) => {
                            const subtotal = (Number(item.quantidade) || 0) * (Number(item.valorUnitario) || 0);
                            return (
                              <tr key={item.id || idx} className="hover:bg-slate-50/60 transition-colors">
                                <td className="py-2 px-3 min-w-[340px]">
                                  <input
                                    type="text"
                                    value={item.nome}
                                    onChange={(e) => handleUpdateItem(item.id || String(idx), 'nome', e.target.value)}
                                    placeholder="Nome da peça ou serviço (ex: Troca de Óleo Yamalube 4T 20W-50)..."
                                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900 placeholder:text-slate-400 placeholder:font-normal"
                                  />
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <select
                                    value={item.tipo || 'peca'}
                                    onChange={(e) => handleUpdateItem(item.id || String(idx), 'tipo', e.target.value as any)}
                                    className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none cursor-pointer"
                                  >
                                    <option value="peca">Peça</option>
                                    <option value="servico">Serviço</option>
                                    <option value="material">Material</option>
                                  </select>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={item.quantidade}
                                    onChange={(e) => handleUpdateItem(item.id || String(idx), 'quantidade', parseFloat(e.target.value) || 1)}
                                    className="w-16 px-2 py-1.5 text-center bg-white border border-slate-200 rounded-lg text-xs font-mono font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                                  />
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={item.valorUnitario}
                                    onChange={(e) => handleUpdateItem(item.id || String(idx), 'valorUnitario', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-28 px-2.5 py-1.5 text-right bg-white border border-slate-200 rounded-lg text-xs font-mono font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                                  />
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={item.custoUnitario !== undefined ? item.custoUnitario : ''}
                                    onChange={(e) => handleUpdateItem(item.id || String(idx), 'custoUnitario', e.target.value === '' ? undefined : parseFloat(e.target.value) || 0)}
                                    placeholder="Opcional"
                                    className="w-24 px-2 py-1.5 text-right bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-600 outline-none focus:ring-1 focus:ring-slate-900"
                                    title="Custo unitário cobrado pela oficina (opcional)"
                                  />
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 text-xs">
                                  {subtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveItem(item.id || String(idx))}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                                    title="Remover item"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {itensOrcamento.length > 0 && (
                          <tfoot className="bg-slate-50 font-semibold text-xs border-t border-slate-200">
                            <tr>
                              <td colSpan={5} className="py-2.5 px-3 text-right text-xs text-slate-500 font-medium">
                                Soma total dos itens:
                              </td>
                              <td className="py-2.5 px-3 text-right text-xs font-mono tabular-nums font-semibold text-slate-900">
                                {subtotalItensCliente.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </td>
                              <td></td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleAddItem()}
                        className="text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3 h-3" /> Adicionar outro item
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* RESUMO DE VALORES E CUSTO FINAL DO CLIENTE */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 flex items-center justify-between">
                    <span>Custo real (oficina) *</span>
                    <span className="text-[11px] text-slate-400">Total pago ao fornecedor</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 font-mono">R$</span>
                    <input
                      type="number"
                      step="0.01"
                      value={custoReal}
                      onChange={(e) => setCustoReal(e.target.value)}
                      placeholder="0,00"
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 flex items-center justify-between">
                    <span>Custo final do cliente *</span>
                    {itensOrcamento.length > 0 && (
                      <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60 flex items-center gap-1">
                        <CheckCircle className="w-3 h-3 text-emerald-600" /> Calculado dos itens
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 font-mono">R$</span>
                    <input
                      type="number"
                      step="0.01"
                      value={valorRepassado}
                      onChange={(e) => setValorRepassado(e.target.value)}
                      placeholder="0,00"
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* MODALIDADE DE COBRANÇA, COTA DA ADMINISTRADORA & COTISTAS */}
              {modalidadeCobranca === 'garantia_sem_custo' ? (
                <div className="p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-200/80 text-xs text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Serviço em Garantia / Sem Custo aos Clientes</p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      Nenhum lançamento de receita será gerado aos cotistas na conclusão. O custo interno da oficina (se informado) segue apenas para histórico técnico da embarcação.
                    </p>
                  </div>
                </div>
              ) : modalidadeCobranca === 'dano_individual' ? (
                <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-3 shadow-xs">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-amber-600" />
                      Ressarcimento Individual — Cliente Responsável pelo Dano (100%)
                    </label>
                    <span className="text-[11px] text-slate-500">
                      O valor total repassado será cobrado integralmente do cliente selecionado, sem rateio entre os demais sócios.
                    </span>
                  </div>

                  <select
                    value={clienteResponsavelDanoId}
                    onChange={(e) => {
                      setClienteResponsavelDanoId(e.target.value);
                      if (e.target.value) setCotistasSelecionadosIds([e.target.value]);
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="">Selecione o cliente responsável...</option>
                    {cotistasClientes.length > 0 && (
                      <optgroup label="Cotistas desta embarcação">
                        {cotistasClientes.map(c => (
                          <option key={c.id} value={c.id}>{c.nome}{c.cota ? ` (Cota ${c.cota})` : ''}</option>
                        ))}
                      </optgroup>
                    )}
                    {outrosClientesDisponiveis.length > 0 && (
                      <optgroup label="Demais clientes cadastrados">
                        {outrosClientesDisponiveis.map(c => (
                          <option key={c.id} value={c.id}>{c.nome}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <div className="text-xs p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/80 flex items-center justify-between text-amber-900">
                    {clienteResponsavelDanoId ? (
                      <>
                        <span>
                          <strong>Cobrança individual (100%):</strong> {donosSelecionados[0]?.nome || 'Cliente selecionado'}
                        </span>
                        <span className="font-mono tabular-nums font-semibold">
                          R$ {formatMoney(parseFloat(valorRepassado) || subtotalItensCliente || 0)}
                        </span>
                      </>
                    ) : (
                      <span className="text-rose-700 font-medium flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> Selecione o cliente responsável pelo dano para avançar.
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                (cotistasParaRateioVisiveis.length > 0 || cotistaAdministradora) && (
                  <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-3 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                          <User className="w-4 h-4 text-slate-500" />
                          Cotistas responsáveis pelo pagamento ({donosSelecionados.length} de {cotistasParaRateioVisiveis.length})
                        </label>
                        <span className="text-[11px] text-slate-500">
                          Marque quais cotas participam do rateio e defina se a cota da administradora entra nesta OS.
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={handleSelectAllCotistas}
                          className="px-2.5 py-1 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-medium transition-colors cursor-pointer shadow-xs"
                        >
                          Marcar todos
                        </button>
                        <button
                          type="button"
                          onClick={handleDeselectAllCotistas}
                          className="px-2.5 py-1 bg-white hover:bg-slate-50 border border-slate-200 text-slate-500 hover:text-slate-700 rounded-lg text-xs font-medium transition-colors cursor-pointer shadow-xs"
                        >
                          Limpar
                        </button>
                      </div>
                    </div>

                    {/* Toggle explícito para cota da Administradora (Mexicano) */}
                    {cotistaAdministradora && (
                      <label className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-xs cursor-pointer select-none">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={incluirCotaAdministradora}
                            onChange={(e) => handleToggleAdministradora(e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                          />
                          <div>
                            <span className="font-semibold text-slate-800">Incluir cota da Administradora (Mexicano) no rateio</span>
                            <span className="block text-[11px] text-slate-500">
                              {boatHasAdmQuota
                                ? 'Embarcação possui cota em estoque; decida se a administradora divide esta manutenção.'
                                : 'Opcional caso a administradora assuma parte do rateio desta OS (nunca entra em votações/WhatsApp).'}
                            </span>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                          incluirCotaAdministradora ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-200'
                        }`}>
                          {incluirCotaAdministradora ? 'Incluída' : 'Excluída'}
                        </span>
                      </label>
                    )}

                    {/* Cards / Toggles de Cotistas */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {cotistasParaRateioVisiveis.map(dono => {
                        const isSelected = cotistasSelecionadosIds.includes(dono.id);
                        const isAdm = isAdministradoraClient(dono);
                        const cotaValor = donosSelecionados.length > 0
                          ? (parseFloat(valorRepassado) || subtotalItensCliente || 0) / donosSelecionados.length
                          : 0;

                        return (
                          <div
                            key={dono.id}
                            onClick={() => handleToggleCotista(dono.id)}
                            className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2.5 transition-colors cursor-pointer select-none ${
                              isSelected
                                ? 'bg-slate-50 border-slate-900 text-slate-900 font-medium shadow-xs'
                                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-semibold text-slate-900">{dono.nome}</span>
                                  {isAdm && (
                                    <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 shrink-0">
                                      Adm
                                    </span>
                                  )}
                                </div>
                                {dono.cota && <span className="text-[11px] text-slate-400 font-mono">Cota: {dono.cota}</span>}
                              </div>
                            </div>
                            {isSelected && (
                              <div className="text-right shrink-0">
                                <span className="text-[10px] text-slate-500 block">Cota:</span>
                                <span className="font-mono tabular-nums font-semibold text-slate-900">
                                  {cotaValor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Informativo de Rateio Seletivo */}
                    <div className="text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-slate-700">
                      {donosSelecionados.length === 0 ? (
                        <span className="text-rose-600 font-medium flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Nenhum cotista selecionado! O financeiro não poderá ser gerado.
                        </span>
                      ) : donosSelecionados.length === 1 ? (
                        <span>
                          <strong>Cobrança exclusiva:</strong> 100% cobrado apenas de <strong>{donosSelecionados[0].nome}</strong>.
                        </span>
                      ) : (
                        <span>
                          <strong>Rateio ({donosSelecionados.length} cotas selecionadas):</strong> Dividido igualmente entre os participantes marcados.
                        </span>
                      )}

                      {donosSelecionados.length > 0 && valorRepassado && parseFloat(valorRepassado) > 0 && (
                        <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0 sm:ml-2">
                          R$ {formatMoney((parseFloat(valorRepassado) || 0) / donosSelecionados.length)} / cota
                        </span>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* CARDS DE MARGEM E RATEIO POR COTISTA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Margem */}
                {margem !== null && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-white text-xs flex items-center justify-between shadow-xs">
                    <div className="flex flex-col">
                      <span className="text-xs text-slate-500 font-medium">Margem da empresa</span>
                      <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(margem)}</span>
                    </div>
                    <span className="text-xs font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {custoReal && parseFloat(custoReal) > 0 ? `${((margem / parseFloat(custoReal)) * 100).toFixed(1)}%` : '—'}
                    </span>
                  </div>
                )}

                {/* Valor por Cotista Selecionado */}
                {modalidadeCobranca !== 'garantia_sem_custo' && donosSelecionados.length > 0 && valorRepassado && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-white text-xs shadow-xs flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-xs text-slate-500 font-medium">
                        {modalidadeCobranca === 'dano_individual'
                          ? 'Valor integral (cliente responsável)'
                          : `Valor por cota (${donosSelecionados.length} selecionada(s))`}
                      </span>
                      <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                        R$ {formatMoney((parseFloat(valorRepassado) || 0) / Math.max(donosSelecionados.length, 1))}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                      {`${(100 / Math.max(donosSelecionados.length, 1)).toFixed(0)}% / cota`}
                    </span>
                  </div>
                )}
              </div>

              {/* REGRA DE APROVAÇÃO CONDICIONAL */}
              <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2.5 shadow-xs">
                <label className="flex items-center justify-between gap-3 text-xs cursor-pointer select-none">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={modalidadeCobranca === 'garantia_sem_custo' ? false : requerAprovacao}
                      disabled={modalidadeCobranca === 'garantia_sem_custo'}
                      onChange={(e) => setRequerAprovacao(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer disabled:opacity-50"
                    />
                    <div>
                      <span className="font-semibold text-slate-800">Exigir aprovação dos clientes antes de iniciar o serviço</span>
                      <span className="block text-[11px] text-slate-500">
                        {modalidadeCobranca === 'garantia_sem_custo'
                          ? 'Dispensada automaticamente para serviços em garantia / sem custo.'
                          : requerAprovacao
                          ? 'A OS passará pela etapa "Aprovação" até atingir o quórum mínimo definido.'
                          : 'Dispensada (ex.: revisão periódica): avança direto do orçamento para Execução.'}
                      </span>
                    </div>
                  </div>
                </label>

                {modalidadeCobranca !== 'garantia_sem_custo' && requerAprovacao && (
                  <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600">
                      Quórum mínimo de aprovação:{' '}
                      <span className="text-[11px] text-slate-400">
                        {modalidadeCobranca === 'dano_individual'
                          ? '(1 cliente responsável)'
                          : '(padrão recomendado: 3 sócios, excluindo administradora)'}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={modalidadeCobranca === 'dano_individual' ? 1 : Math.max(cotistasClientes.length, 1)}
                        value={quorumMinimoAprovacao}
                        onChange={(e) => {
                          const maxVal = modalidadeCobranca === 'dano_individual' ? 1 : Math.max(cotistasClientes.length, 1);
                          const val = Math.max(1, Math.min(maxVal, parseInt(e.target.value, 10) || 1));
                          setQuorumMinimoAprovacao(val);
                        }}
                        className="w-20 px-2.5 py-1 text-center bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                      />
                      <span className="text-[11px] text-slate-500">sócio(s)</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Descrição do serviço ou observações
                </label>
                <textarea
                  rows={2}
                  value={descricaoServico}
                  onChange={(e) => setDescricaoServico(e.target.value)}
                  placeholder="Detalhes adicionais sobre o serviço a realizar..."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-normal text-slate-900 outline-none resize-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={handleSalvarOrcamento}
                  disabled={saving}
                  className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" /> Salvar rascunho
                </button>
                {(!requerAprovacao || modalidadeCobranca === 'garantia_sem_custo') && (
                  <button
                    onClick={() => handleAvancarDeOrcamento('aguardando_peca')}
                    disabled={saving || !canAdvanceFromOrcamento}
                    className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Package className="w-3.5 h-3.5" />
                    Aguardar Peça / Agendar
                  </button>
                )}
                <button
                  onClick={() => handleAvancarDeOrcamento('em_execucao')}
                  disabled={saving || !canAdvanceFromOrcamento}
                  className="flex-1 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {modalidadeCobranca !== 'garantia_sem_custo' && requerAprovacao
                    ? 'Enviar para aprovação dos sócios'
                    : 'Salvar orçamento e iniciar execução'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {!canAdvanceFromOrcamento && (
                <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3" />{' '}
                  {!hasFornecedorFilled
                    ? 'Selecione ou informe o fornecedor/oficina para avançar.'
                    : modalidadeCobranca === 'dano_individual' && !clienteResponsavelDanoId
                    ? 'Selecione o cliente responsável pelo dano e informe o valor repassado.'
                    : 'Preencha o custo real e o valor repassado ao cliente para avançar.'}
                </p>
              )}
            </div>
          )}

          {/* ── APROVAÇÃO Phase ── */}
          {currentPhase === 'aprovacao' && linkedOS && (
            <div className="space-y-4 p-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <h4 className="font-semibold text-xs text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-600" />
                Aguardando aprovação dos clientes
              </h4>

              <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Fornecedor / oficina:</span>
                  <span className="font-semibold text-slate-900">
                    {linkedOS.oficinaNome || fornecedoresList.find(f => f.id === linkedOS.fornecedorId)?.nomeFantasia || '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Modalidade:</span>
                  <span className="font-semibold text-slate-900">
                    {(linkedOS.modalidadeCobranca || modalidadeCobranca) === 'dano_individual'
                      ? 'Dano Individual (100%)'
                      : (linkedOS.modalidadeCobranca || modalidadeCobranca) === 'garantia_sem_custo'
                      ? 'Garantia / Sem custo'
                      : `Rateio entre cotistas${linkedOS.incluirCotaAdministradora ? ' (c/ Adm.)' : ''}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Impacto na agenda:</span>
                  <span className="font-medium text-slate-800">
                    {(linkedOS.modoBloqueio || modoBloqueio) === 'nao_bloqueia'
                      ? 'Não bloqueia reservas'
                      : (linkedOS.modoBloqueio || modoBloqueio) === 'na_execucao'
                      ? 'Bloqueará só na execução'
                      : 'Bloqueio imediato'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Quórum mínimo configurado:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {linkedOS.quorumMinimoAprovacao || quorumMinimoAprovacao || 3} sócio(s)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Custo real:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.custoReal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Valor repasse:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.valorRepassado)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">
                    {(linkedOS.modalidadeCobranca || modalidadeCobranca) === 'dano_individual' ? 'Valor integral (cliente):' : 'Valor por cota:'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    R$ {formatMoney((Number(linkedOS.valorRepassado) || 0) / Math.max(donosSelecionados.length > 0 ? donosSelecionados.length : donos.length, 1))}
                    {donosSelecionados.length > 1 && ` (${donosSelecionados.length} cotas)`}
                  </span>
                </div>
              </div>

              {/* Cotistas Selecionados para esta Aprovação */}
              {donosSelecionados.length > 0 && (
                <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1.5 text-xs">
                  <span className="font-medium text-slate-500 text-xs block">
                    {(linkedOS.modalidadeCobranca || modalidadeCobranca) === 'dano_individual'
                      ? 'Cliente responsável pelo pagamento:'
                      : `Cotas participantes do rateio (${donosSelecionados.length}):`}
                  </span>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {donosSelecionados.map(d => (
                      <span
                        key={d.id}
                        className="px-2 py-0.5 rounded text-xs border bg-slate-100 border-slate-300 text-slate-900 font-medium"
                      >
                        {d.nome} ✓
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Itens detalhados do orçamento */}
              {linkedOS.pecas && linkedOS.pecas.length > 0 && (
                <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                  <span className="font-medium text-slate-500 text-xs block">
                    Itens orçados ({linkedOS.pecas.length})
                  </span>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto subtle-scrollbar">
                    {linkedOS.pecas.map((it: any, pIdx: number) => {
                      const itemSubtotal = (Number(it.quantidade) || 1) * (Number(it.valorUnitario) || 0);
                      return (
                        <div key={pIdx} className="py-1.5 flex items-center justify-between text-xs">
                          <span className="text-slate-700 truncate pr-2">
                            <span className="font-semibold text-slate-900">{it.quantidade}x</span> {it.nome}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {itemSubtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Painel de Aprovação Privada & Quórum */}
              {(() => {
                const eligibleVoterIds = getEligibleVotersForOS(linkedOS, boat?.donos || []);
                const quorum = evaluateApprovalQuorum(linkedOS, eligibleVoterIds);
                const progressPct = quorum.quorumRequired > 0
                  ? Math.min(100, Math.round((quorum.approvedCount / quorum.quorumRequired) * 100))
                  : 0;
                const dispatchMap = new Map(
                  (dispatchSummary?.results || []).map(r => [r.clienteId, r])
                );

                return (
                  <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900 block">
                          Quórum de aprovação dos cotistas ({quorum.approvedCount}/{quorum.quorumRequired})
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {quorum.rejectedCount > 0
                            ? `${quorum.rejectedCount} reprovação(ões) registrada(s) • `
                            : ''}
                          {quorum.remainingToApprove > 0
                            ? `Falta(m) ${quorum.remainingToApprove} aprovação(ões) para liberar automaticamente.`
                            : 'Quórum mínimo atingido!'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEnviarAprovacaoPrivada(false)}
                          disabled={sendingApproval || eligibleVoterIds.length === 0}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3 h-3" />
                          {sendingApproval ? 'Disparando...' : 'Enviar no WhatsApp Privado'}
                        </button>
                        {quorum.totalVotes > 0 && quorum.totalVotes < eligibleVoterIds.length && (
                          <button
                            type="button"
                            onClick={() => handleEnviarAprovacaoPrivada(true)}
                            disabled={sendingApproval}
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold text-[11px] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            Cobrar pendentes
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Barra de progresso do quórum */}
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          quorum.reachedApprovalQuorum
                            ? 'bg-emerald-600'
                            : quorum.impossibleToReachQuorum
                            ? 'bg-rose-500'
                            : 'bg-slate-900'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    {quorum.impossibleToReachQuorum && (
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        Com {quorum.rejectedCount} recusa(s) entre {quorum.eligibleCount} cotistas elegíveis, não é mais possível atingir o quórum de {quorum.quorumRequired}. Considere reprovar ou revisar o orçamento.
                      </div>
                    )}

                    {dispatchSummary && (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1">
                        <div className="font-semibold text-slate-900">
                          Resultado do último disparo privado: {dispatchSummary.sentCount} enviado(s) • {dispatchSummary.failedCount} erro(s) • {dispatchSummary.skippedNoPhone} sem telefone
                        </div>
                        {dispatchSummary.results.some(r => r.error) && (
                          <div className="text-rose-700">
                            {dispatchSummary.results
                              .filter(r => r.error)
                              .slice(0, 2)
                              .map(r => `${r.clienteNome}: ${r.error}`)
                              .join(' | ')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Lista individual de votos */}
                    {eligibleVoterIds.length === 0 ? (
                      <p className="text-[11px] text-slate-500 italic">Nenhum cotista elegível vinculado à cobrança desta OS.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                        {eligibleVoterIds.map((voterId) => {
                          const voter = clientes.find(c => c.id === voterId);
                          const voterName = voter?.nome || voterId;
                          const vote = quorum.votes.find(v => v.clienteId === voterId);
                          const dispatchInfo = dispatchMap.get(voterId);
                          const isBusy = manualVotingClientId === voterId;

                          return (
                            <div key={voterId} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-slate-900 truncate">{voterName}</span>
                                  {voter?.telefone ? (
                                    <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                      {voter.telefone}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                                      <PhoneOff className="w-2.5 h-2.5" /> Sem telefone
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                                  {vote ? (
                                    <>
                                      <span className={`font-semibold px-1.5 py-0.5 rounded border text-[10px] ${
                                        vote.decisao === 'aprovado'
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-rose-50 text-rose-700 border-rose-200'
                                      }`}>
                                        {vote.decisao === 'aprovado' ? '✓ Aprovou' : '✕ Reprovou'}
                                      </span>
                                      <span className="text-slate-400">
                                        via {vote.canal === 'portal' ? 'Portal' : 'Manual'} • {new Date(vote.data).toLocaleDateString('pt-BR')}
                                      </span>
                                      {vote.comentario && (
                                        <span className="text-slate-600 italic">&ldquo;{vote.comentario}&rdquo;</span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="text-amber-700 bg-amber-50/70 border border-amber-200/70 px-1.5 py-0.5 rounded text-[10px] font-medium">
                                      ⏳ Aguardando resposta
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {dispatchInfo?.magicLink && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyMagicLink(voterId, dispatchInfo.magicLink)}
                                    title="Copiar link privado de aprovação"
                                    className="px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Copy className="w-3 h-3" />
                                    {copiedLinkId === voterId ? 'Copiado!' : 'Link'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy || saving}
                                  onClick={() => handleRegistrarVotoManual(voterId, 'aprovado')}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <ThumbsUp className="w-3 h-3" />
                                  Aprovar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || saving}
                                  onClick={() => handleRegistrarVotoManual(voterId, 'reprovado')}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <ThumbsDown className="w-3 h-3" />
                                  Reprovar
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="pt-1 border-t border-slate-200/70 space-y-2">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Finalização direta pela equipe (sobrepõe votação individual):
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleAprovar('em_execucao')}
                    disabled={saving}
                    className="flex-1 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    Sócios aprovaram (Executar)
                  </button>
                  <button
                    onClick={() => handleAprovar('aguardando_peca')}
                    disabled={saving}
                    className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer border border-indigo-200 disabled:opacity-50 shadow-xs"
                  >
                    <Package className="w-3.5 h-3.5" />
                    Aprovar → Aguard. Peça
                  </button>
                  <button
                    onClick={handleReprovar}
                    disabled={saving}
                    className="px-4 py-2 bg-white hover:bg-rose-50 text-rose-700 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer border border-rose-200 disabled:opacity-50 shadow-xs"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Reprovar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── AGUARDANDO PEÇA / AGENDAMENTO Phase ── */}
          {currentPhase === 'aguardando_peca' && linkedOS && (
            <div className="space-y-4 p-4 bg-indigo-50/40 rounded-xl border border-indigo-200/80">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="font-semibold text-xs text-indigo-950 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-indigo-600" />
                  Aguardando peça / agendamento na oficina
                </h4>
                <button
                  type="button"
                  onClick={() => setShowAchadoForm(v => !v)}
                  className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <GitBranch className="w-3 h-3" />
                  {showAchadoForm ? 'Fechar Achado' : '+ Registrar Achado / Serviço Extra'}
                </button>
              </div>

              <div className="p-3 bg-white rounded-lg border border-indigo-100 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Fornecedor / oficina:</span>
                  <span className="font-semibold text-slate-900">
                    {linkedOS.oficinaNome || fornecedoresList.find(f => f.id === linkedOS.fornecedorId)?.nomeFantasia || '—'}
                  </span>
                </div>
                {linkedOS.dataAprovacao && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Aprovado em:</span>
                    <span className="font-medium text-slate-800">{new Date(linkedOS.dataAprovacao).toLocaleDateString('pt-BR')}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Valor repassado aos sócios:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.valorRepassado)}</span>
                </div>
              </div>

              {linkedOS.pecas && linkedOS.pecas.length > 0 && (
                <div className="p-3 bg-white rounded-lg border border-indigo-100 space-y-2 text-xs">
                  <span className="font-medium text-slate-500 text-xs block">
                    Peças & serviços previstos ({linkedOS.pecas.length})
                  </span>
                  <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto subtle-scrollbar">
                    {linkedOS.pecas.map((it: any, pIdx: number) => {
                      const itemSubtotal = (Number(it.quantidade) || 1) * (Number(it.valorUnitario) || 0);
                      return (
                        <div key={pIdx} className="py-1.5 flex items-center justify-between text-xs">
                          <span className="text-slate-700 truncate pr-2">
                            <span className="font-semibold text-slate-900">{it.quantidade}x</span> {it.nome}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {itemSubtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                onClick={handleIniciarExecucaoFromPeca}
                disabled={saving}
                className="w-full px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Wrench className="w-4 h-4" />
                Peças recebidas — Iniciar Execução
              </button>
            </div>
          )}

          {/* ── EXECUÇÃO Phase ── */}
          {currentPhase === 'execucao' && linkedOS && (
            <div className="space-y-4 p-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="font-semibold text-xs text-slate-900 flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-slate-600" />
                  Serviço em andamento
                </h4>
                <button
                  type="button"
                  onClick={() => setShowAchadoForm(v => !v)}
                  className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-800 border border-amber-200 font-semibold text-[11px] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <GitBranch className="w-3 h-3" />
                  {showAchadoForm ? 'Fechar Achado' : '+ Registrar Achado / Serviço Extra'}
                </button>
              </div>

              <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Fornecedor / oficina:</span>
                  <span className="font-semibold text-slate-900">
                    {linkedOS.oficinaNome || fornecedoresList.find(f => f.id === linkedOS.fornecedorId)?.nomeFantasia || '—'}
                  </span>
                </div>
                {linkedOS.dataAprovacao && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Aprovado em:</span>
                    <span className="font-medium text-slate-800">{new Date(linkedOS.dataAprovacao).toLocaleDateString('pt-BR')}</span>
                  </div>
                )}
                {linkedOS.dataInicioServico && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Início do serviço:</span>
                    <span className="font-medium text-slate-800">{new Date(linkedOS.dataInicioServico).toLocaleDateString('pt-BR')}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Valor repassado aos sócios:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.valorRepassado)}</span>
                </div>
              </div>

              {/* Itens detalhados do serviço */}
              {linkedOS.pecas && linkedOS.pecas.length > 0 && (
                <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                  <span className="font-medium text-slate-500 text-xs block">
                    Peças & serviços em execução ({linkedOS.pecas.length})
                  </span>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto subtle-scrollbar">
                    {linkedOS.pecas.map((it: any, pIdx: number) => {
                      const itemSubtotal = (Number(it.quantidade) || 1) * (Number(it.valorUnitario) || 0);
                      return (
                        <div key={pIdx} className="py-1.5 flex items-center justify-between text-xs">
                          <span className="text-slate-700 truncate pr-2">
                            <span className="font-semibold text-slate-900">{it.quantidade}x</span> {it.nome}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {itemSubtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                onClick={handleConcluirServico}
                disabled={saving}
                className="w-full px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle className="w-4 h-4" />
                Concluir serviço e liberar embarcação
              </button>
              <p className="text-[11px] text-slate-500 font-normal flex items-center gap-1.5">
                <Unlock className="w-3 h-3 text-slate-400" />{' '}
                {(linkedOS.modalidadeCobranca || modalidadeCobranca) === 'garantia_sem_custo'
                  ? 'Ao concluir, a embarcação será liberada sem gerar cobrança aos cotistas (Garantia / Sem Custo).'
                  : (linkedOS.modalidadeCobranca || modalidadeCobranca) === 'dano_individual'
                  ? 'Ao concluir, a embarcação será liberada e o ressarcimento integral será lançado apenas ao cliente responsável.'
                  : 'Ao concluir, a embarcação será liberada e os lançamentos financeiros serão gerados conforme o rateio selecionado.'}
              </p>
            </div>
          )}

          {/* ── Formulário compartilhado de Achado / Serviço Extra (Aguard. Peça ou Execução) ── */}
          {linkedOS && showAchadoForm && (currentPhase === 'aguardando_peca' || currentPhase === 'execucao') && (
            <form
              onSubmit={handleCreateAchadoOS}
              className="space-y-3 p-4 bg-amber-50/60 rounded-xl border border-amber-200 text-xs"
            >
              <div className="flex items-center justify-between">
                <h5 className="font-semibold text-amber-950 flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-amber-700" />
                  Registrar Achado / Serviço Extra vinculado à OS {linkedOS.codigoOS}
                </h5>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Título do achado / avaria *</label>
                  <input
                    type="text"
                    required
                    value={achadoTitulo}
                    onChange={(e) => setAchadoTitulo(e.target.value)}
                    placeholder="Ex.: Retentor da rabeta com vazamento identificado na revisão"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Descrição técnica</label>
                  <textarea
                    rows={2}
                    value={achadoDescricao}
                    onChange={(e) => setAchadoDescricao(e.target.value)}
                    placeholder="Detalhe o problema constatado durante o serviço ou revisão..."
                    className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Urgência</label>
                    <select
                      value={achadoUrgencia}
                      onChange={(e) => setAchadoUrgencia(e.target.value as 'baixa' | 'media' | 'alta' | 'critica')}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    >
                      <option value="baixa">Baixa</option>
                      <option value="media">Média</option>
                      <option value="alta">Alta</option>
                      <option value="critica">Crítica</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Bloqueio na agenda</label>
                    <select
                      value={achadoModoBloqueio}
                      onChange={(e) => setAchadoModoBloqueio(e.target.value as ModoBloqueioOS)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    >
                      <option value="imediato">Bloqueio imediato</option>
                      <option value="na_execucao">Bloquear só na execução</option>
                      <option value="nao_bloqueia">Não bloqueia reservas</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={achadoRequerAprovacao}
                    onChange={(e) => setAchadoRequerAprovacao(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span className="font-medium text-slate-700">Exigir aprovação dos cotistas para este achado</span>
                </label>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAchadoForm(false)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingAchado}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {creatingAchado ? 'Criando OS...' : 'Criar OS Vinculada'}
                </button>
              </div>
            </form>
          )}

          {/* ── REPROVADO Phase ── */}
          {currentPhase === 'reprovado' && linkedOS && (
            <div className="space-y-4 p-4 bg-rose-50/50 rounded-xl border border-rose-200">
              <h4 className="font-semibold text-xs text-rose-900 flex items-center gap-1.5">
                <Ban className="w-4 h-4 text-rose-600" />
                Orçamento reprovado
              </h4>
              <p className="text-xs text-rose-800">
                Esta Ordem de Serviço foi marcada como reprovada. Caso precise ajustar peças, fornecedor ou valores e submeter um novo orçamento, reabra a OS abaixo.
              </p>
              <button
                type="button"
                onClick={handleReabrirOS}
                disabled={saving}
                className="w-full px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reabrir para Novo Orçamento
              </button>
            </div>
          )}

          {/* ── CONCLUÍDO Phase ── */}
          {currentPhase === 'concluido' && linkedOS && (
            <div className="space-y-4 p-4 bg-slate-50/70 rounded-xl border border-slate-200">
              <h4 className="font-semibold text-xs text-slate-900 flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-emerald-600" />
                Serviço concluído
              </h4>

              <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                {linkedOS.dataConclusao && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Concluído em:</span>
                    <span className="font-medium text-slate-800">{new Date(linkedOS.dataConclusao).toLocaleDateString('pt-BR')}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Modalidade:</span>
                  <span className="font-medium text-slate-800">
                    {linkedOS.modalidadeCobranca === 'dano_individual'
                      ? 'Dano Individual (100%)'
                      : linkedOS.modalidadeCobranca === 'garantia_sem_custo'
                      ? 'Garantia / Sem custo'
                      : `Rateio entre cotistas${linkedOS.incluirCotaAdministradora ? ' (c/ Adm.)' : ''}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Custo real:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.custoReal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Valor repassado:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">R$ {formatMoney(linkedOS.valorRepassado)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Margem:</span>
                  <span className={`font-mono tabular-nums font-semibold ${(Number(linkedOS.margemLucro) || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    R$ {formatMoney(linkedOS.margemLucro)}
                  </span>
                </div>
                {linkedOS.transacoesGeradas && linkedOS.transacoesGeradas.length > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Lançamentos gerados:</span>
                    <span className="font-medium text-emerald-700">{linkedOS.transacoesGeradas.length} transação(ões)</span>
                  </div>
                )}
              </div>

              {/* Itens concluídos do serviço */}
              {linkedOS.pecas && linkedOS.pecas.length > 0 && (
                <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                  <span className="font-medium text-slate-500 text-xs block">
                    Detalhamento dos itens finalizados ({linkedOS.pecas.length})
                  </span>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto subtle-scrollbar">
                    {linkedOS.pecas.map((it: any, pIdx: number) => {
                      const itemSubtotal = (Number(it.quantidade) || 1) * (Number(it.valorUnitario) || 0);
                      return (
                        <div key={pIdx} className="py-1.5 flex items-center justify-between text-xs">
                          <span className="text-slate-700 truncate pr-2">
                            <span className="font-semibold text-slate-900">{it.quantidade}x</span> {it.nome}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {itemSubtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Controle de Bloqueio, Previsão & Retorno aos Clientes ── */}
          {linkedOS && ['orcamento', 'aprovacao', 'aguardando_peca', 'execucao'].includes(currentPhase) && (() => {
            const blockInfo = getOSBlockDuration(linkedOS);
            const followupInfo = getClientFollowupStatus(linkedOS);
            const effectiveForecast = retornoPrazo || prazoEntrega || linkedOS.prazoEntrega || linkedOS.previsaoTermino || '';
            const todayIso = getTodayIsoDate();

            return (
              <div
                ref={retornoSectionRef}
                className="p-4 bg-white rounded-xl border border-slate-200 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-slate-600" />
                    Controle de Bloqueio, Previsão & Retorno aos Clientes
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowRetornoForm(v => !v)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                      showRetornoForm
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                        : 'bg-slate-900 text-white hover:bg-slate-800 shadow-xs'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    {showRetornoForm ? 'Recolher retorno' : 'Dar retorno agora'}
                  </button>
                </div>

                {/* 3-Column Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Tempo Bloqueada
                    </span>
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      {blockInfo.isBlockingNow ? (
                        <>
                          <Lock className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>{blockInfo.label}</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-slate-600">Não bloqueia agora</span>
                        </>
                      )}
                    </div>
                    {blockInfo.startIso && (
                      <span className="text-[10px] text-slate-500 block font-mono">
                        Desde {formatDateBR(blockInfo.startIso)}
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Previsão de Retorno
                    </span>
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      {effectiveForecast ? (
                        <span>{formatDateBR(effectiveForecast)}</span>
                      ) : (
                        <span className="text-amber-700">Não definida</span>
                      )}
                      {blockInfo.isBlockingNow && !effectiveForecast && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200">
                          Definir prazo
                        </span>
                      )}
                    </div>
                    {conflictingReservations.length > 0 && (
                      <span className="text-[10px] text-amber-700 font-medium block">
                        ⚠ {conflictingReservations.length} reserva(s) impactada(s)
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Retorno ao Cliente
                    </span>
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <span className="font-semibold text-slate-800">
                        {followupInfo.lastReturnIso ? `Último: ${formatDateBR(followupInfo.lastReturnIso)}` : 'Sem retorno ainda'}
                      </span>
                      {followupInfo.nextReturnIso && (
                        <span className="text-[10px] font-mono text-slate-500">
                          Próx.: {formatDateBR(followupInfo.nextReturnIso)}
                        </span>
                      )}
                    </div>
                    {followupInfo.lastReturnSummary && (
                      <p className="text-[11px] text-slate-600 line-clamp-1">
                        {followupInfo.lastReturnSummary}
                      </p>
                    )}
                  </div>
                </div>

                {/* Inline Client Return Composer */}
                {showRetornoForm && (
                  <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        Modelos rápidos de retorno:
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {CLIENT_RETURN_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setRetornoMsg(
                                buildClientReturnMessage(preset.id, {
                                  boatCode: getBoatCode(boat),
                                  osCode: linkedOS.codigoOS || linkedOS.id.slice(0, 8),
                                  titulo,
                                  previsaoIso: retornoPrazo || prazoEntrega || null,
                                  blockedDays: blockInfo.days,
                                })
                              )
                            }
                            className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium cursor-pointer transition-colors"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="block font-medium text-slate-600">
                          Previsão de retorno / liberação
                        </label>
                        <input
                          type="date"
                          value={retornoPrazo}
                          onChange={(e) => setRetornoPrazo(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                        />
                        <div className="flex items-center gap-1.5 pt-0.5">
                          {[2, 5, 7].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => setRetornoPrazo(addDaysToIsoDate(todayIso, days))}
                              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 cursor-pointer"
                            >
                              +{days}d
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block font-medium text-slate-600">
                          Agendar próximo retorno
                        </label>
                        <input
                          type="date"
                          value={proximoRetorno}
                          onChange={(e) => setProximoRetorno(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                        />
                        <div className="flex items-center gap-1.5 pt-0.5">
                          {[2, 3, 5].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => setProximoRetorno(addDaysToIsoDate(todayIso, days))}
                              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 cursor-pointer"
                            >
                              +{days}d
                            </button>
                          ))}
                          {proximoRetorno && (
                            <button
                              type="button"
                              onClick={() => setProximoRetorno('')}
                              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-500 cursor-pointer"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block font-medium text-slate-600">
                        Mensagem oficial para os cotistas *
                      </label>
                      <textarea
                        rows={3}
                        value={retornoMsg}
                        onChange={(e) => setRetornoMsg(e.target.value)}
                        placeholder="Informe o andamento real da oficina, motivo do aguardo e previsão atualizada de liberação..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-y focus:ring-1 focus:ring-slate-900"
                      />
                    </div>

                    {retornoFeedback && (
                      <div
                        className={`p-2.5 rounded-lg border text-[11px] font-medium ${
                          retornoFeedback.ok
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                        }`}
                      >
                        {retornoFeedback.text}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={sendingRetorno || !retornoMsg.trim()}
                        onClick={() => handleRegistrarRetorno(false)}
                        className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-semibold text-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {sendingRetorno ? 'Salvando...' : 'Registrar só no Portal'}
                      </button>
                      <button
                        type="button"
                        disabled={sendingRetorno || !retornoMsg.trim()}
                        onClick={() => handleRegistrarRetorno(true)}
                        className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shadow-xs"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {sendingRetorno ? 'Enviando...' : 'Enviar WhatsApp Privado + Portal'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── Acompanhamento Operacional (Prazo, Localização & Responsável) ── */}
          {linkedOS && ['orcamento', 'aprovacao', 'aguardando_peca', 'execucao'].includes(currentPhase) && (() => {
            const liveDl = getDeadlineInfo(prazoEntrega, linkedOS.status);
            return (
              <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-slate-600" />
                    Acompanhamento operacional, prazos e localização
                  </h4>
                  {prazoEntrega && (
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                      liveDl.status === 'overdue'
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : liveDl.status === 'today' || liveDl.status === 'soon'
                        ? 'text-amber-700 bg-amber-50 border-amber-200'
                        : 'text-slate-700 bg-slate-50 border-slate-200'
                    }`}>
                      {liveDl.label}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Data de entrada na oficina</label>
                    <input
                      type="date"
                      value={dataEntradaOficina}
                      onChange={(e) => setDataEntradaOficina(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Prazo de entrega / previsão</label>
                    <input
                      type="date"
                      value={prazoEntrega}
                      onChange={(e) => setPrazoEntrega(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Localização da embarcação / serviço</label>
                    <select
                      value={localizacao}
                      onChange={(e) => setLocalizacao(e.target.value as 'marina' | 'oficina_externa')}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    >
                      <option value="marina">Na Marina (Local)</option>
                      <option value="oficina_externa">Oficina Externa / Terceiro</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Responsável interno</label>
                    <input
                      type="text"
                      value={responsavelInterno}
                      onChange={(e) => setResponsavelInterno(e.target.value)}
                      placeholder="Ex.: Nome do analista / técnico"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSalvarAcompanhamento}
                    disabled={saving}
                    className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar prazo e localização
                  </button>
                </div>
              </div>
            );
          })()}

          {/* ── Fotos (Chamado em Triagem + Galeria da OS) ── */}
          {linkedChamado?.fotos && linkedChamado.fotos.length > 0 && (!linkedOS || linkedChamado.fotos.some(f => !osFotos.includes(f))) && (
            <div className="p-4 bg-white rounded-xl border border-slate-200">
              <PhotoGalleryUploader
                photos={linkedChamado.fotos}
                readOnly
                label="Fotos enviadas na abertura do Chamado"
              />
            </div>
          )}

          {linkedOS && (
            <div className="p-4 bg-white rounded-xl border border-slate-200">
              <PhotoGalleryUploader
                photos={osFotos}
                onChange={currentPhase !== 'concluido' ? handlePhotosChange : undefined}
                readOnly={currentPhase === 'concluido'}
                label="Fotos da Ordem de Serviço / Evidências"
              />
            </div>
          )}

          {/* ── Diário de Bordo / Histórico de Acompanhamento ── */}
          {linkedOS && (
            <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3 text-xs">
              <h4 className="font-semibold text-slate-900 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-slate-600" />
                Diário de Bordo & Histórico ({(linkedOS.timeline || []).length})
              </h4>

              <form onSubmit={handleAddTimelineNote} className="space-y-2 p-3 bg-slate-50/70 rounded-lg border border-slate-200">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={timelineNote}
                    onChange={(e) => setTimelineNote(e.target.value)}
                    placeholder="Registrar atualização, contato com oficina ou observação..."
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={savingNote || !timelineNote.trim()}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {savingNote ? 'Salvando...' : 'Registrar'}
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={timelineVisibleToClient}
                    onChange={(e) => setTimelineVisibleToClient(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  Tornar esta atualização visível para os cotistas no Portal do Cliente
                </label>
              </form>

              {(linkedOS.timeline && linkedOS.timeline.length > 0) ? (
                <div className="space-y-2 max-h-56 overflow-y-auto subtle-scrollbar pr-1">
                  {[...linkedOS.timeline].reverse().map((item) => (
                    <div key={item.id} className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/50 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-800">{item.autor || 'Equipe'}</span>
                          {item.tipo === 'retorno' && (
                            <span className="px-1.5 py-0.5 rounded font-semibold border text-[10px] bg-sky-50 text-sky-700 border-sky-200">
                              Retorno ao Cliente
                            </span>
                          )}
                          <span className={`px-1.5 py-0.5 rounded font-medium border text-[10px] ${
                            item.visivelCliente
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {item.visivelCliente ? 'Cliente vê' : 'Interno'}
                          </span>
                        </div>
                        <span className="text-slate-400 font-mono">
                          {new Date(item.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                        </span>
                      </div>
                      <p className="text-slate-700 whitespace-pre-wrap">{item.mensagem}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 italic">Nenhum evento registrado no Diário de Bordo ainda.</p>
              )}
            </div>
          )}

          {/* ── PDF Buttons (always visible when OS exists) ── */}
          {linkedOS && (() => {
            const draftPecas = itensOrcamento.filter(it => it.nome && it.nome.trim().length > 0);
            const effectiveMod = currentPhase === 'orcamento' ? modalidadeCobranca : (linkedOS.modalidadeCobranca || modalidadeCobranca);
            const pdfOSData: Manutencao = currentPhase === 'orcamento'
              ? {
                  ...linkedOS,
                  fornecedorId: fornecedorId || linkedOS.fornecedorId,
                  oficinaNome: oficinaNome || linkedOS.oficinaNome,
                  descricaoServico: descricaoServico || linkedOS.descricaoServico,
                  custoReal: parseFloat(custoReal) || linkedOS.custoReal,
                  valorRepassado: effectiveMod === 'garantia_sem_custo' ? 0 : (parseFloat(valorRepassado) || subtotalItensCliente || linkedOS.valorRepassado),
                  orcamento: effectiveMod === 'garantia_sem_custo' ? 0 : (parseFloat(valorRepassado) || subtotalItensCliente || linkedOS.orcamento),
                  pecas: draftPecas.length > 0 ? draftPecas : linkedOS.pecas,
                  cotistasSelecionados: resolveEffectiveCotistasForSave(),
                  modoBloqueio,
                  modalidadeCobranca: effectiveMod,
                  clienteResponsavelDanoId: effectiveMod === 'dano_individual' ? clienteResponsavelDanoId : undefined,
                  incluirCotaAdministradora: effectiveMod === 'rateio_cotistas' ? incluirCotaAdministradora : false,
                  requerAprovacao: effectiveMod === 'garantia_sem_custo' ? false : requerAprovacao,
                  quorumMinimoAprovacao,
                }
              : linkedOS;

            const pdfDonos = effectiveMod === 'garantia_sem_custo'
              ? []
              : (donosSelecionados.length > 0 ? donosSelecionados : cotistasClientes);

            return (
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => generateOrcamentoPDF(pdfOSData, boat, pdfDonos)}
                  className="flex-1 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200 shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF orçamento
                </button>
                <button
                  onClick={() => generateOrdemServicoPDF(pdfOSData, boat)}
                  className="flex-1 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200 shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF ordem de serviço
                </button>
              </div>
            );
          })()}
        </div>

        {/* ── Footer ── */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold rounded-lg text-xs transition-colors cursor-pointer shadow-xs"
          >
            Fechar
          </button>
        </div>
      </div>

      {/* ── Modal de Gestão de Fornecedores ── */}
      {showFornecedoresModal && (
        <FornecedoresModal
          selectedId={fornecedorId}
          initialEditFornecedorId={modalInitialEditId}
          onClose={() => {
            setShowFornecedoresModal(false);
            setModalInitialEditId(undefined);
          }}
          onSelect={(forn) => {
            handleFornecedorChange(forn.id);
            fetchFornecedores();
          }}
          onRefresh={() => {
            fetchFornecedores();
            if (onRefresh) onRefresh();
          }}
        />
      )}
    </div>
  );
}
