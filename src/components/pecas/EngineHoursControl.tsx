import React, { useState, useEffect, useRef, useMemo } from 'react';
import Select from 'react-select';
import { 
  Search, 
  Ship, 
  Clock, 
  AlertTriangle, 
  CheckCircle, 
  History, 
  Filter, 
  Sliders, 
  Wifi, 
  Wrench, 
  Plus, 
  MoreVertical, 
  RefreshCw, 
  Download, 
  User, 
  Bell, 
  Calendar,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Check,
  Pencil,
  Zap,
  Save,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal
} from 'lucide-react';
import { Embarcacao, Manutencao, ConfiguracaoHorimetro } from '../../types';
import { boatDB, maintenanceDB } from '../../db';
import UserAvatarMenu from '../header/UserAvatarMenu';
import { getHorimetroSettings, calcularStatusRevisao, saveHorimetroSettings, StatusRevisaoInfo } from '../../utils/horimetroUtils';
import { getBoatCode } from '../../utils/boatUtils';
import HistoricoHorasModal from './HistoricoHorasModal';

interface EngineHoursControlProps {
  embarcacoes: Embarcacao[];
  manutencoes: Manutencao[];
  onRefresh: () => void;
  onNavigateToOS?: (osId?: string) => void;
}

export default function EngineHoursControl({ embarcacoes, manutencoes, onRefresh, onNavigateToOS }: EngineHoursControlProps) {
  // Search, Filter and Sorting States
  const [searchTerm, setSearchTerm] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'todos' | 'lancha' | 'jet'>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'vencido' | 'proximo' | 'ok'>('todos');
  const [sortBy, setSortBy] = useState<'horas' | 'nome' | 'numero'>('horas');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [selectedBoatIds, setSelectedBoatIds] = useState<string[]>([]);
  
  // Filter Panel Expandable State
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const filterPanelRef = useRef<HTMLDivElement | null>(null);
  
  // Modals & Menu States
  const [selectedBoatForHistory, setSelectedBoatForHistory] = useState<Embarcacao | null>(null);
  const [selectedBoatForUpdate, setSelectedBoatForUpdate] = useState<Embarcacao | null>(null);
  const [activeKebabId, setActiveKebabId] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [editingIntervalBoat, setEditingIntervalBoat] = useState<Embarcacao | null>(null);
  const [intervalInput, setIntervalInput] = useState<string>('');
  const [savingInterval, setSavingInterval] = useState(false);
  const [openingRevisionBoatId, setOpeningRevisionBoatId] = useState<string | null>(null);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Update Form State
  const [novasHorasInput, setNovasHorasInput] = useState<number | ''>('');
  const [dataRegistroInput, setDataRegistroInput] = useState<string>(() => new Date().toISOString().slice(0, 16));
  const [observacaoInput, setObservacaoInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Inline Edit State (edição rápida direta na célula da tabela)
  const [inlineEditingBoatId, setInlineEditingBoatId] = useState<string | null>(null);
  const [inlineHorasValue, setInlineHorasValue] = useState<number | ''>('');

  // Batch Mode State (lançamento veloz em lote para múltiplos motores)
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [batchHoras, setBatchHoras] = useState<Record<string, number | ''>>({});
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  // Settings State
  const [settings, setSettings] = useState<ConfiguracaoHorimetro>(() => getHorimetroSettings());

  const kebabRef = useRef<HTMLDivElement | null>(null);

  // Opções formatadas para o Select pesquisável de embarcações
  const boatOptions = useMemo(() => {
    return embarcacoes.map(b => ({
      value: b.id,
      label: `${getBoatCode(b)} (${b.modelo || (b.tipo === 'jet' ? 'Jet Ski' : 'Lancha')}) • Atual: ${b.horasMotor || 0}h`,
      boat: b
    }));
  }, [embarcacoes]);

  useEffect(() => {
    const handleSettingsUpdate = () => {
      setSettings(getHorimetroSettings());
    };
    window.addEventListener('horimetro_settings_updated', handleSettingsUpdate);
    window.addEventListener('storage', handleSettingsUpdate);

    const handleClickOutside = (e: MouseEvent) => {
      if (kebabRef.current && !kebabRef.current.contains(e.target as Node)) {
        setActiveKebabId(null);
      }
      if (filterPanelRef.current && !filterPanelRef.current.contains(e.target as Node)) {
        setShowFilterPanel(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      window.removeEventListener('horimetro_settings_updated', handleSettingsUpdate);
      window.removeEventListener('storage', handleSettingsUpdate);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filter & Sort boats
  const filteredBoats = useMemo(() => {
    return embarcacoes
      .filter(boat => {
        const matchesType = tipoFilter === 'todos' || boat.tipo === tipoFilter;
        const matchesSearch = 
          boat.nome.toLowerCase().includes(searchTerm.toLowerCase()) || 
          (boat.numero && boat.numero.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (boat.fabricante && boat.fabricante.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (boat.modelo && boat.modelo.toLowerCase().includes(searchTerm.toLowerCase()));
        
        if (!matchesType || !matchesSearch) return false;

        if (statusFilter !== 'todos') {
          const info = calcularStatusRevisao(boat, manutencoes, settings);
          if (info.status !== statusFilter) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'horas') {
          const ha = a.horasMotor || 0;
          const hb = b.horasMotor || 0;
          return sortOrder === 'desc' ? hb - ha : ha - hb;
        }
        if (sortBy === 'nome') {
          const na = (a.nome || '').toLowerCase();
          const nb = (b.nome || '').toLowerCase();
          return sortOrder === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na);
        }
        if (sortBy === 'numero') {
          const numA = parseInt(a.numero || '0', 10) || 0;
          const numB = parseInt(b.numero || '0', 10) || 0;
          return sortOrder === 'asc' ? numA - numB : numB - numA;
        }
        return 0;
      });
  }, [embarcacoes, tipoFilter, searchTerm, statusFilter, manutencoes, settings, sortBy, sortOrder]);

  // Pagination logic
  const totalItems = filteredBoats.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const paginatedBoats = filteredBoats.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  // Select all checkbox logic
  const isAllSelected = paginatedBoats.length > 0 && paginatedBoats.every(b => selectedBoatIds.includes(b.id));
  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedBoatIds(prev => prev.filter(id => !paginatedBoats.some(b => b.id === id)));
    } else {
      const newIds = Array.from(new Set([...selectedBoatIds, ...paginatedBoats.map(b => b.id)]));
      setSelectedBoatIds(newIds);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedBoatIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  // Quick launch update modal
  const openUpdateModal = (boat?: Embarcacao) => {
    const targetBoat = boat || (embarcacoes.length > 0 ? embarcacoes[0] : null);
    setSelectedBoatForUpdate(targetBoat);
    if (targetBoat) {
      setNovasHorasInput(targetBoat.horasMotor || 0);
    } else {
      setNovasHorasInput('');
    }
    setDataRegistroInput(new Date().toISOString().slice(0, 16));
    setObservacaoInput('');
    setActiveKebabId(null);
  };

  const openIntervalModal = (boat: Embarcacao) => {
    setEditingIntervalBoat(boat);
    setIntervalInput(boat.intervaloRevisaoHoras && Number(boat.intervaloRevisaoHoras) > 0 ? String(boat.intervaloRevisaoHoras) : '');
    setActiveKebabId(null);
  };

  const handleSaveInterval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIntervalBoat) return;
    setSavingInterval(true);
    try {
      const trimmed = intervalInput.trim();
      const parsed = trimmed === '' ? undefined : Number(trimmed);
      if (parsed !== undefined && (Number.isNaN(parsed) || parsed <= 0)) {
        alert('Informe um intervalo em horas maior que zero ou deixe em branco para usar o padrão.');
        return;
      }
      boatDB.update(editingIntervalBoat.id, { intervaloRevisaoHoras: parsed });
      setEditingIntervalBoat(null);
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar intervalo da embarcação:', err);
      alert('Erro ao salvar intervalo de revisão.');
    } finally {
      setSavingInterval(false);
    }
  };

  const handleOpenRevisionOS = async (boat: Embarcacao, info: StatusRevisaoInfo) => {
    setActiveKebabId(null);
    const existing = manutencoes.find(m =>
      m.embarcacaoId === boat.id &&
      m.status !== 'concluido' &&
      m.status !== 'reprovado' &&
      (m.categoria === 'revisao_periodica' || m.origemServico === 'revisao_periodica')
    );

    if (existing) {
      if (onNavigateToOS) {
        if (window.confirm(`Já existe uma OS de revisão em aberto para ${getBoatCode(boat)} (${existing.codigoOS || existing.id}).\n\nDeseja abri-la agora no Painel de Manutenções?`)) {
          onNavigateToOS(existing.id);
        }
      } else {
        alert(`Já existe uma OS de revisão em aberto para ${getBoatCode(boat)}: ${existing.codigoOS || existing.id}`);
      }
      return;
    }

    setOpeningRevisionBoatId(boat.id);
    try {
      const nowIso = new Date().toISOString();
      const newOS = await maintenanceDB.createAsync({
        embarcacaoId: boat.id,
        origemServico: 'revisao_periodica',
        categoria: 'revisao_periodica',
        titulo: `Revisão Periódica (${info.proximaRevisaoHoras}h)`,
        tituloChamado: `Revisão Periódica (${info.proximaRevisaoHoras}h) — ${getBoatCode(boat)}`,
        descricaoServico: `Revisão periódica programada por horímetro.\nHorímetro atual: ${boat.horasMotor || 0}h | Intervalo configurado: ${info.intervalo}h | Meta: ${info.proximaRevisaoHoras}h.`,
        status: 'aguardando_orcamento',
        urgencia: info.status === 'vencido' ? 'alta' : 'media',
        modoBloqueio: 'na_execucao',
        modalidadeCobranca: 'rateio_cotistas',
        incluirCotaAdministradora: false,
        requerAprovacao: false,
        quorumMinimoAprovacao: 3,
        horasMotorAtual: boat.horasMotor || 0,
        proximaRevisaoHoras: (boat.horasMotor || 0) + info.intervalo,
        dataSaida: nowIso.split('T')[0],
        gerarFinanceiro: false,
        createdAt: nowIso,
      });

      onRefresh();
      if (onNavigateToOS) {
        onNavigateToOS(newOS.id);
      } else {
        alert(`✅ OS de Revisão ${newOS.codigoOS} criada com sucesso!`);
      }
    } catch (err: any) {
      console.error('Erro ao abrir OS de revisão:', err);
      alert(err?.message || 'Erro ao criar OS de revisão.');
    } finally {
      setOpeningRevisionBoatId(null);
    }
  };

  // Inline edit handlers
  const startInlineEdit = (boat: Embarcacao) => {
    setInlineEditingBoatId(boat.id);
    setInlineHorasValue(boat.horasMotor || 0);
  };

  const handleSaveInline = async (boat: Embarcacao) => {
    if (inlineHorasValue === '' || inlineHorasValue < 0) return;
    try {
      (boatDB as any).registrarHoras(
        boat.id,
        Number(inlineHorasValue),
        'Atualização rápida na tabela',
        new Date().toISOString()
      );
      setInlineEditingBoatId(null);
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar horímetro inline:', err);
      alert('Erro ao salvar horímetro.');
    }
  };

  // Batch edit handlers
  const toggleBatchMode = () => {
    if (!isBatchMode) {
      const initial: Record<string, number | ''> = {};
      embarcacoes.forEach(b => {
        initial[b.id] = b.horasMotor || 0;
      });
      setBatchHoras(initial);
      setIsBatchMode(true);
    } else {
      setIsBatchMode(false);
      setBatchHoras({});
    }
  };

  const handleSaveBatch = async () => {
    const changedBoats = embarcacoes.filter(b => {
      const val = batchHoras[b.id];
      return val !== undefined && val !== '' && Number(val) !== (b.horasMotor || 0);
    });

    if (changedBoats.length === 0) {
      setIsBatchMode(false);
      return;
    }

    setIsSavingBatch(true);
    try {
      const nowIso = new Date().toISOString();
      changedBoats.forEach(b => {
        const val = Number(batchHoras[b.id]);
        (boatDB as any).registrarHoras(
          b.id,
          val,
          'Lançamento em lote rápido',
          nowIso
        );
      });
      setIsBatchMode(false);
      setBatchHoras({});
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar lançamentos em lote:', err);
      alert('Erro ao salvar lançamentos em lote.');
    } finally {
      setIsSavingBatch(false);
    }
  };

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBoatForUpdate || novasHorasInput === '' || novasHorasInput < 0) return;

    setIsSaving(true);
    try {
      const timestamp = new Date(dataRegistroInput).toISOString();
      (boatDB as any).registrarHoras(
        selectedBoatForUpdate.id,
        Number(novasHorasInput),
        observacaoInput || 'Atualização de controle semanal',
        timestamp
      );
      setSelectedBoatForUpdate(null);
      onRefresh();
    } catch (err) {
      console.error('Erro ao salvar horímetro:', err);
      alert('Erro ao salvar horímetro.');
    } finally {
      setIsSaving(false);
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
      return 'N/A';
    }
  };

  // KPI Metrics Calculation
  const metrics = embarcacoes.reduce((acc, boat) => {
    const info = calcularStatusRevisao(boat, manutencoes, settings);
    if (boat.emManutencao) acc.emManutencao++;
    if (info.status === 'vencido') acc.vencidos++;
    else if (info.status === 'proximo') acc.proximos++;
    else acc.emDia++;

    if (!boat.historicoHoras || boat.historicoHoras.length === 0) acc.semHistorico++;
    return acc;
  }, { total: embarcacoes.length, emDia: 0, proximos: 0, vencidos: 0, emManutencao: 0, semHistorico: 0 });

  return (
    <div className="w-full min-h-full bg-slate-50 p-3 sm:p-6 space-y-5 sm:space-y-6 font-sans text-slate-800">
      
      {/* 1. Header (Cabeçalho Monocromático) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <nav className="text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
            <span>Peças & Serviços</span>
            <span>/</span>
            <span className="text-slate-800 font-semibold">Controle de Horímetros</span>
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
            Controle de Horímetros & Manutenção Preventiva
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitoramento de horas de motor e intervalos de revisão da frota.
          </p>
        </div>

        {/* Right Utility Buttons */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button 
            onClick={() => setShowSettingsModal(true)}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer flex items-center gap-1.5"
            title="Configurações de Intervalos de Revisão"
          >
            <Sliders className="w-3.5 h-3.5 text-slate-500" />
            <span>Configurar Revisões</span>
          </button>

          <button 
            onClick={onRefresh}
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Atualizar Dados"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <UserAvatarMenu />
        </div>
      </div>

      {/* 2. Cartões de Resumo (KPIs - Estilo Sóbrio e Preciso) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        
        {/* Card 1: Total de Motores */}
        <button 
          onClick={() => { setStatusFilter('todos'); setCurrentPage(1); }}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'todos' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
          title="Ver todos os motores"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Total de Motores</span>
            <Ship className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.total}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Frota monitorada</p>
          </div>
        </button>

        {/* Card 2: Dentro da Revisão */}
        <button 
          onClick={() => { setStatusFilter(statusFilter === 'ok' ? 'todos' : 'ok'); setCurrentPage(1); }}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'ok' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
          title="Filtrar embarcações dentro da revisão"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Dentro da Revisão</span>
            <CheckCircle className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.emDia}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Revisões em dia</p>
          </div>
        </button>

        {/* Card 3: Próxima da Revisão */}
        <button 
          onClick={() => { setStatusFilter(statusFilter === 'proximo' ? 'todos' : 'proximo'); setCurrentPage(1); }}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'proximo' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
          title="Filtrar embarcações próximas da revisão"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Próximas da Revisão</span>
            <Clock className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.proximos}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Faltam ≤ 10h</p>
          </div>
        </button>

        {/* Card 4: Precisa ir p/ Revisão */}
        <button 
          onClick={() => { setStatusFilter(statusFilter === 'vencido' ? 'todos' : 'vencido'); setCurrentPage(1); }}
          className={`bg-white rounded-xl p-3.5 border transition-all text-left cursor-pointer flex flex-col justify-between h-24 ${
            statusFilter === 'vencido' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
          }`}
          title="Filtrar embarcações que precisam ir para revisão"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Revisão Necessária</span>
            <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.vencidos}</span>
            <p className="text-[11px] text-red-600 font-medium mt-0.5">Alerta ativo</p>
          </div>
        </button>

        {/* Card 5: Em Manutenção */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 flex flex-col justify-between h-24">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Na Oficina</span>
            <Wrench className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.emManutencao}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Em manutenção</p>
          </div>
        </div>

        {/* Card 6: Sem Histórico */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200 flex flex-col justify-between h-24">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold">Sem Histórico</span>
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div>
            <span className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.semHistorico}</span>
            <p className="text-[11px] text-slate-400 mt-0.5">Sem leituras</p>
          </div>
        </div>

      </div>

      {/* 3. Controles & Tabela (Container Branco Elevado) */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 flex flex-col">
        
        {/* Toolbar Superior Despoluída */}
        <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-white">
          
          {/* Left Actions: Search & Filter Pills */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            
            {/* Search Input Flat Design */}
            <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:max-w-xs flex-1">
              <input
                type="text"
                placeholder="Pesquisar embarcação, código..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-lg text-xs font-medium focus:ring-1 focus:ring-slate-900 outline-none transition-all"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            </div>

            {/* Filter Toggle Buttons */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                onClick={() => { setTipoFilter('todos'); setCurrentPage(1); }}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  tipoFilter === 'todos' ? 'bg-slate-900 text-white font-semibold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todas
              </button>
              <button
                onClick={() => { setTipoFilter('lancha'); setCurrentPage(1); }}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  tipoFilter === 'lancha' ? 'bg-slate-900 text-white font-semibold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lanchas
              </button>
              <button
                onClick={() => { setTipoFilter('jet'); setCurrentPage(1); }}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  tipoFilter === 'jet' ? 'bg-slate-900 text-white font-semibold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Jet Skis
              </button>
            </div>

            {/* Expandable Filter & Sorting Popover */}
            <div className="relative" ref={filterPanelRef}>
              <button
                onClick={() => setShowFilterPanel(prev => !prev)}
                className={`px-3 py-1.5 border rounded-lg text-xs font-medium flex items-center gap-2 transition-all cursor-pointer ${
                  showFilterPanel || (statusFilter !== 'todos' || sortBy !== 'horas' || sortOrder !== 'desc')
                    ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold' 
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Filter className="w-3.5 h-3.5 text-slate-600" />
                <span>
                  {statusFilter === 'todos' ? 'Filtros & Ordenação' : 
                   statusFilter === 'ok' ? 'Dentro da Revisão' :
                   statusFilter === 'proximo' ? 'Próxima da Revisão' : 'Revisão Necessária'}
                </span>
                {(statusFilter !== 'todos' || tipoFilter !== 'todos' || sortBy !== 'horas' || sortOrder !== 'desc') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-900" />
                )}
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showFilterPanel ? 'rotate-180' : ''}`} />
              </button>

              {/* Expandable Dropdown Popover */}
              {showFilterPanel && (
                <div className="absolute left-0 mt-2 w-[calc(100vw-2.5rem)] sm:w-96 max-w-sm rounded-xl bg-white border border-slate-200 shadow-xl ring-1 ring-black/5 z-40 p-4 space-y-4 font-sans animate-in fade-in slide-in-from-top-2 duration-150">
                  
                  {/* Painel Header */}
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2 text-slate-900 font-semibold text-xs">
                      <Sliders className="w-3.5 h-3.5 text-slate-600" />
                      <span>Filtros e ordenação</span>
                    </div>
                    {(statusFilter !== 'todos' || tipoFilter !== 'todos' || searchTerm !== '' || sortBy !== 'horas' || sortOrder !== 'desc') && (
                      <button
                        onClick={() => {
                          setStatusFilter('todos');
                          setTipoFilter('todos');
                          setSearchTerm('');
                          setSortBy('horas');
                          setSortOrder('desc');
                          setCurrentPage(1);
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    )}
                  </div>

                  {/* Seção 1: ORDENAÇÃO */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-medium text-slate-500 block">
                      Ordenar por
                    </label>
                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setSortBy('horas'); setSortOrder('desc'); setCurrentPage(1); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all cursor-pointer ${
                          sortBy === 'horas' && sortOrder === 'desc'
                            ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          <span>Quantidade de horas (Maior → Menor)</span>
                        </span>
                        {sortBy === 'horas' && sortOrder === 'desc' && <Check className="w-3.5 h-3.5 text-slate-900" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => { setSortBy('horas'); setSortOrder('asc'); setCurrentPage(1); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all cursor-pointer ${
                          sortBy === 'horas' && sortOrder === 'asc'
                            ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          <span>Quantidade de horas (Menor → Maior)</span>
                        </span>
                        {sortBy === 'horas' && sortOrder === 'asc' && <Check className="w-3.5 h-3.5 text-slate-900" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => { setSortBy('nome'); setSortOrder('asc'); setCurrentPage(1); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all cursor-pointer ${
                          sortBy === 'nome' && sortOrder === 'asc'
                            ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">A-Z</span>
                          <span>Ordem alfabética (Nome A → Z)</span>
                        </span>
                        {sortBy === 'nome' && sortOrder === 'asc' && <Check className="w-3.5 h-3.5 text-slate-900" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => { setSortBy('nome'); setSortOrder('desc'); setCurrentPage(1); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all cursor-pointer ${
                          sortBy === 'nome' && sortOrder === 'desc'
                            ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">Z-A</span>
                          <span>Ordem alfabética (Nome Z → A)</span>
                        </span>
                        {sortBy === 'nome' && sortOrder === 'desc' && <Check className="w-3.5 h-3.5 text-slate-900" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => { setSortBy('numero'); setSortOrder('asc'); setCurrentPage(1); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all cursor-pointer ${
                          sortBy === 'numero' && sortOrder === 'asc'
                            ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">M01</span>
                          <span>Código de identificação (M01 → M99)</span>
                        </span>
                        {sortBy === 'numero' && sortOrder === 'asc' && <Check className="w-3.5 h-3.5 text-slate-900" />}
                      </button>
                    </div>
                  </div>

                  {/* Seção 2: FILTRO STATUS */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-medium text-slate-500 block">
                      Status da revisão
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setStatusFilter('todos'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                          statusFilter === 'todos' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => { setStatusFilter('ok'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          statusFilter === 'ok' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <CheckCircle className="w-3 h-3 text-emerald-600" />
                        <span>Em dia</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setStatusFilter('proximo'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          statusFilter === 'proximo' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Clock className="w-3 h-3 text-amber-500" />
                        <span>Próxima</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setStatusFilter('vencido'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          statusFilter === 'vencido' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 text-red-500" />
                        <span>Vencido</span>
                      </button>
                    </div>
                  </div>

                  {/* Rodapé com botão Fechar */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {filteredBoats.length} embarcação(ões)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFilterPanel(false)}
                      className="px-3.5 py-1.5 bg-slate-900 text-white font-medium text-xs rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Aplicar
                    </button>
                  </div>

                </div>
              )}
            </div>

            {(searchTerm || tipoFilter !== 'todos' || statusFilter !== 'todos' || sortBy !== 'horas' || sortOrder !== 'desc') && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setTipoFilter('todos');
                  setStatusFilter('todos');
                  setSortBy('horas');
                  setSortOrder('desc');
                  setCurrentPage(1);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 cursor-pointer hover:underline"
              >
                Limpar filtros
              </button>
            )}

          </div>

          {/* Right Actions: Batch Mode Toggle + Modal Action */}
          <div className="flex items-center gap-2">
            <button
              onClick={onRefresh}
              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              title="Atualizar dados"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            <button
              onClick={toggleBatchMode}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer border ${
                isBatchMode 
                  ? 'bg-slate-900 border-slate-900 text-white shadow-xs' 
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Ativar preenchimento veloz em lote para a frota"
            >
              <Zap className={`w-3.5 h-3.5 ${isBatchMode ? 'text-amber-400 fill-amber-400' : 'text-slate-400'}`} />
              <span>{isBatchMode ? 'Sair do Modo Lote' : 'Lançamento em Lote'}</span>
            </button>

            <button
              onClick={() => openUpdateModal()}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Lançamento</span>
            </button>
          </div>

        </div>

        {/* Selected row bar (if any rows selected) */}
        {selectedBoatIds.length > 0 && (
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-4 text-xs font-medium text-slate-700">
            <span className="text-slate-900 font-semibold">{selectedBoatIds.length} item(ns) selecionado(s)</span>
            <button 
              onClick={() => setSelectedBoatIds([])} 
              className="text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
            >
              Desmarcar todos
            </button>
          </div>
        )}

        {/* 4. Estilização da Tabela de Dados (Desktop) e Lista de Cards (Mobile) */}
        
        {/* Visualização de Cards para Dispositivos Móveis (Zero Scroll Lateral) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {paginatedBoats.map((boat) => {
            const info = calcularStatusRevisao(boat, manutencoes, settings);
            const isSelected = selectedBoatIds.includes(boat.id);

            return (
              <div 
                key={boat.id} 
                className={`p-4 space-y-3 transition-colors ${isSelected ? 'bg-slate-50' : ''}`}
              >
                {/* Header do Card Mobile: Checkbox + Identificação + Ações */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectRow(boat.id)}
                      className="mt-1 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                    />
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-slate-200 bg-slate-50 text-slate-700">
                      <Ship className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 flex-wrap">
                        <span>{getBoatCode(boat)}</span>
                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1 rounded">
                          {boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {boat.modelo || 'Modelo N/A'} {boat.fabricante ? `• ${boat.fabricante}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Kebab Dropdown Menu Mobile */}
                  <div className="relative">
                    <button
                      onClick={() => setActiveKebabId(activeKebabId === boat.id ? null : boat.id)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                      title="Mais opções"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {activeKebabId === boat.id && (
                      <div 
                        ref={kebabRef}
                        className="origin-top-right absolute right-0 mt-1 w-44 rounded-xl shadow-lg bg-white border border-slate-200 ring-1 ring-black/5 z-30 divide-y divide-slate-100 text-xs py-1"
                      >
                        <button
                          onClick={() => openUpdateModal(boat)}
                          className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5 text-slate-500" />
                          <span>Atualizar Horas</span>
                        </button>
                        <button
                          onClick={() => {
                            setSelectedBoatForHistory(boat);
                            setActiveKebabId(null);
                          }}
                          className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-[#186b77] flex items-center gap-2 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5 text-slate-500" />
                          <span>Ver Histórico</span>
                        </button>
                        <button
                          onClick={() => openIntervalModal(boat)}
                          className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                          <span>Intervalo ({info.intervalo}h)</span>
                        </button>
                        <button
                          onClick={() => handleOpenRevisionOS(boat, info)}
                          disabled={openingRevisionBoatId === boat.id}
                          className="w-full text-left px-4 py-2 font-semibold text-slate-900 hover:bg-slate-50 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Wrench className="w-3.5 h-3.5 text-slate-700" />
                          <span>{openingRevisionBoatId === boat.id ? 'Abrindo...' : 'Abrir OS de Revisão'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Badge de Status da Revisão */}
                <div>
                  {info.status === 'vencido' && (
                    <div className="inline-flex items-center gap-1.5 text-red-700 bg-red-50 border border-red-200/80 px-2.5 py-1 rounded-xl text-xs font-bold">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-500" />
                      <span>Precisa ir p/ Revisão ({info.horasRodadas}/{info.intervalo}h)</span>
                    </div>
                  )}

                  {info.status === 'proximo' && (
                    <div className="inline-flex items-center gap-1.5 text-amber-700 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded-xl text-xs font-semibold">
                      <Clock className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                      <span>Próxima da Revisão ({info.horasRestantes}h restantes)</span>
                    </div>
                  )}

                  {info.status === 'ok' && (
                    <div className="inline-flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-xl text-xs font-semibold">
                      <CheckCircle className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                      <span>Dentro da Revisão</span>
                    </div>
                  )}
                </div>

                {/* Dados Chave: Horas Atuais & Próxima Revisão */}
                <div className="grid grid-cols-2 gap-3 bg-slate-50/70 p-3 rounded-xl border border-slate-100 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Horas Atuais</span>
                    {isBatchMode ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={batchHoras[boat.id] ?? (boat.horasMotor || 0)}
                          onChange={(e) => {
                            const val = e.target.value === '' ? '' : parseFloat(e.target.value);
                            setBatchHoras(prev => ({ ...prev, [boat.id]: val }));
                          }}
                          className={`w-full px-2 py-1 rounded-lg font-mono font-bold border outline-none ${
                            batchHoras[boat.id] !== undefined && batchHoras[boat.id] !== '' && Number(batchHoras[boat.id]) !== (boat.horasMotor || 0)
                              ? 'bg-amber-50 border-amber-400 text-amber-900 ring-1 ring-amber-300'
                              : 'bg-white border-slate-300'
                          }`}
                        />
                      </div>
                    ) : inlineEditingBoatId === boat.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          autoFocus
                          value={inlineHorasValue}
                          onChange={(e) => setInlineHorasValue(e.target.value === '' ? '' : parseFloat(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInline(boat);
                            if (e.key === 'Escape') setInlineEditingBoatId(null);
                          }}
                          className="w-20 px-1.5 py-0.5 bg-white border border-[#186b77] rounded font-mono font-bold outline-none"
                        />
                        <button onClick={() => handleSaveInline(boat)} className="p-1 bg-emerald-600 text-white rounded cursor-pointer"><Check className="w-3 h-3"/></button>
                        <button onClick={() => setInlineEditingBoatId(null)} className="p-1 bg-slate-200 text-slate-700 rounded cursor-pointer"><X className="w-3 h-3"/></button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-base font-extrabold text-slate-900">{boat.horasMotor || 0} h</span>
                        <button
                          onClick={() => startInlineEdit(boat)}
                          className="p-1 text-slate-400 hover:text-[#186b77] hover:bg-white rounded transition-colors cursor-pointer"
                          title="Editar horas"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Próx. Revisão</span>
                    <span className={`font-mono text-sm font-bold ${info.status === 'vencido' ? 'text-red-600' : info.status === 'proximo' ? 'text-amber-700' : 'text-slate-700'}`}>
                      {info.proximaRevisaoHoras} h
                    </span>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      Atu: {formatDate(boat.ultimaAtualizacaoHoras || boat.historicoHoras?.[0]?.data)}
                    </div>
                  </div>
                </div>

                {/* Ações Rápidas Mobile */}
                <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
                  <button
                    onClick={() => handleOpenRevisionOS(boat, info)}
                    disabled={openingRevisionBoatId === boat.id}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-50 ${
                      info.status === 'vencido'
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : info.status === 'proximo'
                        ? 'bg-amber-500 hover:bg-amber-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{openingRevisionBoatId === boat.id ? 'Abrindo...' : 'Abrir Revisão'}</span>
                  </button>
                  <button
                    onClick={() => setSelectedBoatForHistory(boat)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    Ver histórico
                  </button>
                  <button
                    onClick={() => openUpdateModal(boat)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Lançar horas</span>
                  </button>
                </div>

              </div>
            );
          })}

          {paginatedBoats.length === 0 && (
            <div className="p-8 text-center text-slate-500">
              <Ship className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">Nenhuma embarcação encontrada.</p>
              <p className="text-xs text-slate-400 mt-1">Tente ajustar a busca ou filtros.</p>
            </div>
          )}
        </div>

        {/* Tabela de Dados (Desktop `hidden md:block`) */}
        <div className="hidden md:block overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse">
            
            {/* Cabeçalho Pequeno Semibold em Cinza */}
            <thead className="bg-slate-50/60 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-slate-500">Status</th>
                <th 
                  onClick={() => {
                    if (sortBy === 'nome') {
                      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                    } else {
                      setSortBy('nome');
                      setSortOrder('asc');
                    }
                    setCurrentPage(1);
                  }}
                  className="py-3 px-4 text-xs font-semibold text-slate-500 cursor-pointer hover:text-slate-900 transition-colors select-none group"
                  title="Ordenar por Nome (Ordem Alfabética)"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Embarcação</span>
                    {sortBy === 'nome' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-slate-900" /> : <ArrowDown className="w-3.5 h-3.5 text-slate-900" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-slate-500">Modelo / Tipo</th>
                <th 
                  onClick={() => {
                    if (sortBy === 'horas') {
                      setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc');
                    } else {
                      setSortBy('horas');
                      setSortOrder('desc');
                    }
                    setCurrentPage(1);
                  }}
                  className="py-3 px-4 text-xs font-semibold text-slate-500 cursor-pointer hover:text-slate-900 transition-colors select-none group"
                  title="Ordenar por Quantidade de Horas"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Horas atuais</span>
                    {sortBy === 'horas' ? (
                      sortOrder === 'desc' ? <ArrowDown className="w-3.5 h-3.5 text-slate-900" /> : <ArrowUp className="w-3.5 h-3.5 text-slate-900" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-slate-500">Próxima revisão</th>
                <th className="py-3 px-4 text-xs font-semibold text-slate-500">Última atualização</th>
                <th className="py-3 px-4 text-xs font-semibold text-slate-500 text-right">Ações</th>
              </tr>
            </thead>

            {/* Registros sem divisórias verticais */}
            <tbody className="divide-y divide-slate-100 text-xs">
              {paginatedBoats.map((boat) => {
                const info = calcularStatusRevisao(boat, manutencoes, settings);
                const isSelected = selectedBoatIds.includes(boat.id);

                return (
                  <tr 
                    key={boat.id} 
                    className={`hover:bg-slate-50/80 transition-colors ${isSelected ? 'bg-slate-50' : ''}`}
                  >
                    
                    {/* Checkbox Selection */}
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(boat.id)}
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                      />
                    </td>

                    {/* Indicador de Status Minimalista (Sem Badges Pesados) */}
                    <td className="py-3.5 px-4 font-medium whitespace-nowrap">
                      {info.status === 'vencido' && (
                        <div className="flex items-center gap-1.5 text-red-600 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-500" />
                          <span>Revisão necessária ({info.horasRodadas}/{info.intervalo}h)</span>
                        </div>
                      )}

                      {info.status === 'proximo' && (
                        <div className="flex items-center gap-1.5 text-amber-600 font-medium">
                          <Clock className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                          <span>Próxima ({info.horasRestantes}h restantes)</span>
                        </div>
                      )}

                      {info.status === 'ok' && (
                        <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                          <CheckCircle className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                          <span>Em dia</span>
                        </div>
                      )}
                    </td>

                    {/* Embarcação Info */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-slate-200 bg-slate-50 text-slate-700">
                          <Ship className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{getBoatCode(boat)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {boat.fabricante} {boat.ano ? `• ${boat.ano}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Modelo / Tipo */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800">{boat.modelo || 'N/A'}</div>
                      <button
                        type="button"
                        onClick={() => openIntervalModal(boat)}
                        className="text-[11px] text-slate-400 hover:text-slate-900 capitalize flex items-center gap-1 cursor-pointer transition-colors"
                        title="Configurar intervalo de revisão exclusivo desta embarcação"
                      >
                        <span>
                          {boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'} • Regra: {info.intervalo}h
                          {info.intervaloPersonalizado ? ' (personalizada)' : ''}
                        </span>
                        <Pencil className="w-2.5 h-2.5 opacity-60" />
                      </button>
                    </td>

                    {/* Horas Atuais (Suporta Modo Normal + Edição Inline + Modo em Lote) */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {isBatchMode ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={batchHoras[boat.id] ?? (boat.horasMotor || 0)}
                            onChange={(e) => {
                              const val = e.target.value === '' ? '' : parseFloat(e.target.value);
                              setBatchHoras(prev => ({ ...prev, [boat.id]: val }));
                            }}
                            className={`w-28 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border outline-none transition-all ${
                              batchHoras[boat.id] !== undefined && batchHoras[boat.id] !== '' && Number(batchHoras[boat.id]) !== (boat.horasMotor || 0)
                                ? 'bg-amber-50 border-amber-400 text-amber-900 ring-1 ring-amber-300'
                                : 'bg-white border-slate-300 focus:border-slate-900 focus:ring-1 focus:ring-slate-900'
                            }`}
                            placeholder={`${boat.horasMotor || 0}`}
                          />
                          {batchHoras[boat.id] !== undefined && batchHoras[boat.id] !== '' && Number(batchHoras[boat.id]) !== (boat.horasMotor || 0) && (
                            <span className="text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300">
                              {Number(batchHoras[boat.id]) - (boat.horasMotor || 0) > 0 
                                ? `+${(Number(batchHoras[boat.id]) - (boat.horasMotor || 0)).toFixed(1)}h` 
                                : `${(Number(batchHoras[boat.id]) - (boat.horasMotor || 0)).toFixed(1)}h`
                              }
                            </span>
                          )}
                        </div>
                      ) : inlineEditingBoatId === boat.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            autoFocus
                            value={inlineHorasValue}
                            onChange={(e) => setInlineHorasValue(e.target.value === '' ? '' : parseFloat(e.target.value))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveInline(boat);
                              if (e.key === 'Escape') setInlineEditingBoatId(null);
                            }}
                            className="w-24 px-2 py-1 bg-white border border-slate-900 rounded-lg text-xs font-mono font-bold focus:outline-none shadow-xs"
                          />
                          <button
                            onClick={() => handleSaveInline(boat)}
                            className="p-1 bg-slate-900 hover:bg-slate-800 text-white rounded-md transition-colors cursor-pointer"
                            title="Salvar horas"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setInlineEditingBoatId(null)}
                            className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors cursor-pointer"
                            title="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 group">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            {boat.horasMotor || 0} h
                          </span>
                          <button
                            onClick={() => startInlineEdit(boat)}
                            className="p-1 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
                            title="Editar horas diretamente nesta linha"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Próxima Revisão */}
                    <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs">
                      <span className={info.status === 'vencido' ? 'text-red-600 font-bold' : info.status === 'proximo' ? 'text-amber-700 font-semibold' : 'text-slate-600'}>
                        {info.proximaRevisaoHoras} h
                      </span>
                    </td>

                    {/* Última Atualização */}
                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-500 font-medium">
                      {formatDate(boat.ultimaAtualizacaoHoras || boat.historicoHoras?.[0]?.data)}
                    </td>

                    {/* Ações Discretas / Kebab Menu */}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2.5">
                        {(info.status === 'vencido' || info.status === 'proximo') && (
                          <button
                            onClick={() => handleOpenRevisionOS(boat, info)}
                            disabled={openingRevisionBoatId === boat.id}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-50 ${
                              info.status === 'vencido'
                                ? 'bg-red-600 hover:bg-red-700 text-white'
                                : 'bg-amber-500 hover:bg-amber-600 text-white'
                            }`}
                            title="Abrir Ordem de Serviço de Revisão Periódica"
                          >
                            <Wrench className="w-3 h-3" />
                            <span>{openingRevisionBoatId === boat.id ? 'Abrindo...' : 'Abrir Revisão'}</span>
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedBoatForHistory(boat)}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline transition-colors cursor-pointer"
                        >
                          Histórico
                        </button>

                        <div className="relative inline-block text-left">
                          <button
                            onClick={() => setActiveKebabId(activeKebabId === boat.id ? null : boat.id)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Mais opções"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {/* Kebab Dropdown Menu */}
                          {activeKebabId === boat.id && (
                            <div 
                              ref={kebabRef}
                              className="origin-top-right absolute right-0 mt-1 w-48 rounded-xl shadow-lg bg-white border border-slate-200 ring-1 ring-black/5 z-30 divide-y divide-slate-100 text-xs py-1"
                            >
                              <button
                                onClick={() => openUpdateModal(boat)}
                                className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5 text-slate-500" />
                                <span>Atualizar horas</span>
                              </button>
                              <button
                                onClick={() => openIntervalModal(boat)}
                                className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                                <span>Configurar intervalo ({info.intervalo}h)</span>
                              </button>
                              <button
                                onClick={() => handleOpenRevisionOS(boat, info)}
                                disabled={openingRevisionBoatId === boat.id}
                                className="w-full text-left px-4 py-2 font-semibold text-slate-900 hover:bg-slate-50 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                <Wrench className="w-3.5 h-3.5 text-slate-700" />
                                <span>Abrir OS de Revisão</span>
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedBoatForHistory(boat);
                                  setActiveKebabId(null);
                                }}
                                className="w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5 text-slate-500" />
                                <span>Ver histórico</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                  </tr>
                );
              })}

              {paginatedBoats.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <Ship className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-700">Nenhuma embarcação encontrada.</p>
                    <p className="text-xs text-slate-400 mt-1">Tente ajustar o termo de busca ou filtros.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer / Paginação */}
        <div className="p-4 bg-white border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          
          <div className="flex items-center gap-2">
            <span>Linhas por página</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-semibold text-slate-700 outline-none"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 font-medium cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).slice(0, 5).map(page => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`w-7 h-7 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  currentPage === page 
                    ? 'bg-slate-100 border border-slate-300 text-slate-900' 
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                {page}
              </button>
            ))}

            {totalPages > 5 && <span className="px-1 text-slate-400">...</span>}

            <button
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 font-medium cursor-pointer"
            >
              Próximo <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            Exibindo {paginatedBoats.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}-{Math.min(currentPage * itemsPerPage, totalItems)} de {totalItems}
          </div>

        </div>

      </div>

      {/* Floating Action Bar for Batch Mode (Tema Claro & Responsivo) */}
      {isBatchMode && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 bg-white text-slate-900 p-4 sm:px-6 sm:py-3.5 rounded-2xl shadow-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-6 font-sans text-xs animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 fill-amber-500 text-amber-600" />
            </div>
            <div>
              <div className="font-extrabold text-sm text-slate-900 flex items-center gap-2 flex-wrap">
                <span>Modo Lançamento em Lote</span>
                <span className="px-2 py-0.5 bg-amber-100 text-amber-800 font-bold text-[11px] rounded-full border border-amber-200/80">
                  {Object.keys(batchHoras).filter(id => batchHoras[id] !== undefined && batchHoras[id] !== '' && Number(batchHoras[id]) !== (embarcacoes.find(b => b.id === id)?.horasMotor || 0)).length} motor(es) alterado(s)
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-medium">Preencha os valores na tabela e confirme as alterações</div>
            </div>
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              onClick={toggleBatchMode}
              className="flex-1 sm:flex-none px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg transition-colors cursor-pointer text-center"
            >
              Cancelar
            </button>
            <button
              onClick={handleSaveBatch}
              disabled={isSavingBatch}
              className="flex-1 sm:flex-none px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingBatch ? 'Salvando...' : 'Salvar'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Launch Update Modal com Tema Claro */}
      {selectedBoatForUpdate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden font-sans">
            
            {/* Header Monocromático */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50/50 text-slate-900 flex items-center justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Lançar Horas do Motor
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Atualize a medição de horímetro para o plano de manutenção</p>
                </div>
              </div>
              <button 
                onClick={() => setSelectedBoatForUpdate(null)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUpdate} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              
              {/* Seletor de Embarcação Pesquisável */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 flex items-center justify-between">
                  <span>Embarcação</span>
                  <span className="text-[11px] text-slate-400">Total: {embarcacoes.length}</span>
                </label>
                <Select
                  options={boatOptions}
                  value={boatOptions.find(o => o.value === selectedBoatForUpdate.id) || null}
                  onChange={(option) => {
                    if (option?.boat) {
                      setSelectedBoatForUpdate(option.boat);
                      setNovasHorasInput(option.boat.horasMotor || 0);
                    }
                  }}
                  placeholder="Pesquisar por código (M01), nome ou modelo..."
                  isSearchable={true}
                  className="text-xs font-medium"
                  classNamePrefix="react-select"
                  noOptionsMessage={() => "Nenhuma embarcação encontrada"}
                  menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
                  styles={{
                    menuPortal: base => ({ ...base, zIndex: 99999 }),
                    control: (base, state) => ({
                      ...base,
                      borderRadius: '0.5rem',
                      borderColor: state.isFocused ? '#0f172a' : '#cbd5e1',
                      boxShadow: 'none',
                      backgroundColor: '#ffffff',
                      fontSize: '0.75rem',
                      fontWeight: '500',
                    }),
                    option: (base, state) => ({
                      ...base,
                      fontSize: '0.75rem',
                      fontWeight: state.isSelected ? '600' : '400',
                      color: state.isSelected ? '#ffffff' : '#1e293b',
                      backgroundColor: state.isSelected ? '#0f172a' : state.isFocused ? '#f1f5f9' : 'white',
                      cursor: 'pointer',
                    }),
                    singleValue: (base) => ({
                      ...base,
                      color: '#0f172a',
                      fontWeight: '600',
                    })
                  }}
                />
              </div>

              {/* Card de Resumo da Embarcação Selecionada */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                      <Ship className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 text-xs flex items-center gap-1.5">
                        <span>{selectedBoatForUpdate.nome}</span>
                        <span className="text-[10px] font-mono text-slate-700 bg-white px-1.5 py-0.2 rounded border border-slate-200">
                          M{selectedBoatForUpdate.numero}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {selectedBoatForUpdate.modelo || 'Modelo N/A'} • {selectedBoatForUpdate.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 block">Horímetro Atual</span>
                    <div className="font-mono text-base font-bold text-slate-900">
                      {selectedBoatForUpdate.horasMotor || 0} h
                    </div>
                  </div>
                </div>

                {/* Cálculo Dinâmico de Revisão */}
                {(() => {
                  const info = calcularStatusRevisao(selectedBoatForUpdate, manutencoes, settings);
                  return (
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                      <span>Intervalo: <strong className="text-slate-800 font-mono">{info.intervalo}h</strong></span>
                      <span>
                        Próxima revisão: <strong className="text-slate-900 font-mono font-bold">{info.proximaRevisaoHoras}h</strong>
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Entrada das Novas Horas */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Novas Horas do Motor (h)
                  </label>
                  {novasHorasInput !== '' && Number(novasHorasInput) !== (selectedBoatForUpdate.horasMotor || 0) && (
                    <span className="text-xs font-mono font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      {Number(novasHorasInput) - (selectedBoatForUpdate.horasMotor || 0) >= 0 
                        ? `+${(Number(novasHorasInput) - (selectedBoatForUpdate.horasMotor || 0)).toFixed(1)} h navegadas`
                        : `${(Number(novasHorasInput) - (selectedBoatForUpdate.horasMotor || 0)).toFixed(1)} h`
                      }
                    </span>
                  )}
                </div>

                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={novasHorasInput}
                    onChange={(e) => setNovasHorasInput(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full pl-3.5 pr-14 py-2 bg-white border border-slate-200 rounded-lg text-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    placeholder="Ex: 150.5"
                    autoFocus
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                    HORAS
                  </span>
                </div>
              </div>

              {/* Data e Hora + Observação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Data e Hora
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={dataRegistroInput}
                    onChange={(e) => setDataRegistroInput(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Observação
                  </label>
                  <input
                    type="text"
                    value={observacaoInput}
                    onChange={(e) => setObservacaoInput(e.target.value)}
                    placeholder="Ex: Leitura pós-passeio"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              </div>

              {/* Rodapé com Ações */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedBoatForUpdate(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Salvando...' : 'Salvar Lançamento'}</span>
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* History Timeline Modal */}
      {selectedBoatForHistory && (
        <HistoricoHorasModal
          boat={selectedBoatForHistory}
          isOpen={!!selectedBoatForHistory}
          onClose={() => setSelectedBoatForHistory(null)}
          onRefresh={() => {
            onRefresh();
            const updated = boatDB.getById(selectedBoatForHistory.id);
            if (updated) setSelectedBoatForHistory(updated);
          }}
        />
      )}

      {/* Revision Settings Quick Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden font-sans">
            
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-700" />
                <h3 className="font-semibold text-sm text-slate-900">Regras de revisão programada</h3>
              </div>
              <button 
                onClick={() => setShowSettingsModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 text-xs overflow-y-auto flex-1">
              <div className="p-3 bg-slate-50 border border-slate-200 text-slate-700 rounded-lg">
                Os alertas visuais de revisão são acionados automaticamente quando o horímetro atingir o limite estipulado desde a última manutenção.
              </div>

              <div className="space-y-3">
                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="font-medium text-slate-700">Intervalo lanchas:</span>
                  <span className="font-mono font-semibold text-sm text-slate-900">{settings.intervaloPadraoLancha}h</span>
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="font-medium text-slate-700">Intervalo geral jet skis:</span>
                  <span className="font-mono font-semibold text-sm text-slate-900">{settings.intervaloPadraoJet}h</span>
                </div>

                <div className="space-y-1">
                  <span className="font-medium text-slate-700">Modelos com regra própria:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {Object.entries(settings.intervalosPorModeloJet || {}).map(([mod, h]) => (
                      <div key={mod} className="p-2 bg-slate-50 border border-slate-200 rounded-lg flex justify-between items-center">
                        <span className="font-medium text-slate-800">{mod}</span>
                        <span className="font-mono font-semibold text-slate-900">{String(h)}h</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                Você pode alterar essas regras a qualquer momento em <strong>Configurações do Sistema</strong>.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal: Configurar Intervalo de Revisão por Embarcação */}
      {editingIntervalBoat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden font-sans">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-700" />
                <h3 className="font-semibold text-sm text-slate-900">
                  Intervalo de Revisão — {getBoatCode(editingIntervalBoat)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingIntervalBoat(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveInterval} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <p className="text-slate-600 leading-relaxed">
                Defina o intervalo de revisão específico em horas para <strong>{editingIntervalBoat.nome}</strong>. Deixe vazio para usar o padrão geral ({editingIntervalBoat.tipo === 'jet' ? `${settings.intervaloPadraoJet}h / modelo` : `${settings.intervaloPadraoLancha}h`}).
              </p>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-700">Intervalo personalizado (horas de motor)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={intervalInput}
                  onChange={(e) => setIntervalInput(e.target.value)}
                  placeholder="Ex: 50 (ou vazio para padrão)"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-mono font-semibold text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  autoFocus
                />
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                {intervalInput !== '' ? (
                  <button
                    type="button"
                    onClick={() => setIntervalInput('')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Restaurar padrão
                  </button>
                ) : <span />}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingIntervalBoat(null)}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingInterval}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {savingInterval ? 'Salvando...' : 'Salvar regra'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
