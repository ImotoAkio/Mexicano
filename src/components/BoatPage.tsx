import React, { useState, useMemo } from 'react';
import { boatDB, clientDB, isDbLoaded, getAdminToken } from '../db';
import { Embarcacao, Cliente } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { getBoatCotaDiagnostics, getClientCotasForBoat, BoatCotaDiagnostic } from '../utils/cotaUtils';
import { 
  Ship, Plus, Search, Trash2, Edit2, Check, X, 
  Anchor, Wrench, RefreshCw, MessageSquare, LayoutGrid, 
  List, AlertCircle, AlertTriangle, ShieldAlert, Clock, Filter
} from 'lucide-react';
import BoatModal from './BoatModal';
import InsuranceAlertsBanner from './shared/InsuranceAlertsBanner';
import { summarizeFleetInsuranceAlerts } from '../utils/insuranceAlerts';
import { fetchWhatsAppGroups, getCachedWhatsAppGroups, findWhatsAppGroup, WhatsAppGroup } from '../utils/whatsappGroups';

import defaultJetImg from '../assets/images/jet.webp';
import defaultLanchaImg from '../assets/images/lancha.webp';

interface BoatPageProps {
  showWhatsAppMapping?: boolean;
}

export default function BoatPage({ showWhatsAppMapping = true }: BoatPageProps) {
  const [boats, setBoats] = useState<Embarcacao[]>(() => boatDB.getAll());
  const [clients, setClients] = useState<Cliente[]>(() => clientDB.getAll());
  const [isLoading, setIsLoading] = useState(true);

  React.useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    let timeout: ReturnType<typeof setTimeout>;

    const syncState = () => {
      const dbBoats = boatDB.getAll();
      const dbClients = clientDB.getAll();

      if (dbBoats.length > 0) {
        setBoats([...dbBoats]);
      }
      if (dbClients.length > 0) {
        setClients([...dbClients]);
      }

      if (isDbLoaded || dbBoats.length > 0) {
        setIsLoading(false);
        if (isDbLoaded) {
          clearInterval(interval);
          clearTimeout(timeout);
        }
      }
    };

    const handleDbSync = () => {
      setBoats([...boatDB.getAll()]);
      setClients([...clientDB.getAll()]);
    };
    window.addEventListener('db_updated', handleDbSync);
    window.addEventListener('db_synced', handleDbSync);

    if (isDbLoaded || boatDB.getAll().length > 0) {
      setIsLoading(false);
      syncState();
    } else {
      interval = setInterval(syncState, 150);
      timeout = setTimeout(() => {
        setIsLoading(false);
        clearInterval(interval);
      }, 8000);
    }

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
      window.removeEventListener('db_updated', handleDbSync);
      window.removeEventListener('db_synced', handleDbSync);
    };
  }, []);

  const [search, setSearch] = useState('');
  const [filterTipo, setFilterTipo] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('grid');

  // Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'view' | 'edit'>('view');
  const [viewingOwners, setViewingOwners] = useState<{ boatName: string; boat?: Embarcacao; owners: Cliente[] } | null>(null);

  // Custom Confirm & Mapping States
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ id: string; name: string } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);
  const [isFetchingGroups, setIsFetchingGroups] = useState(false);
  const [isSavingMapping, setIsSavingMapping] = useState(false);
  const [availableGroups, setAvailableGroups] = useState<WhatsAppGroup[]>(() => getCachedWhatsAppGroups());
  const [mappingState, setMappingState] = useState<Record<string, string>>({});

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const handleRefresh = () => {
    setBoats(boatDB.getAll());
    setClients(clientDB.getAll());
  };

  const handleOpenCreateModal = () => {
    setEditingId(null);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  const handleOpenViewModal = (boat: Embarcacao) => {
    setEditingId(boat.id);
    setModalMode('view');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (boat: Embarcacao) => {
    setEditingId(boat.id);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  const initiateDelete = (id: string, name: string) => {
    setDeleteConfirmation({ id, name });
  };

  const executeDelete = () => {
    if (!deleteConfirmation) return;
    try {
      boatDB.delete(deleteConfirmation.id);
      showToast('Embarcação excluída com sucesso.');
      setDeleteConfirmation(null);
      setIsModalOpen(false);
      setEditingId(null);
      handleRefresh();
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover embarcação', 'error');
    }
  };

  // WhatsApp Sync Mapping
  const handleOpenMappingModal = async () => {
    setIsMappingModalOpen(true);
    const cached = getCachedWhatsAppGroups();
    if (cached && cached.length > 0) {
      setAvailableGroups(cached);
    }
    setIsFetchingGroups(true);
    try {
      const groups = await fetchWhatsAppGroups(cached.length === 0);
      setAvailableGroups(groups);

      const newMapping: Record<string, string> = {};
      const currentBoats = boatDB.getAll();
      let suggestionsCount = 0;

      for (const b of currentBoats) {
        if (b.whatsappGroupId) {
          newMapping[b.id] = b.whatsappGroupId;
          continue;
        }

        const paddedNum = b.numero ? b.numero.padStart(2, '0') : '';
        const standardName = `VILA NÁUTICA ${paddedNum}`;
        const group = groups.find((g: any) => {
          const subject = (g.subject || g.name || '').toUpperCase();
          if (paddedNum && subject.includes(standardName.toUpperCase())) return true;
          if (b.nome && subject.includes(b.nome.toUpperCase())) return true;
          return false;
        });

        if (group) {
          newMapping[b.id] = group.id;
          suggestionsCount++;
        }
      }

      setMappingState(newMapping);
      showToast(`Carregados ${groups.length} grupos.`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao mapear grupos da API', 'error');
    } finally {
      setIsFetchingGroups(false);
    }
  };

  const handleSaveMapping = async () => {
    setIsSavingMapping(true);
    try {
      const currentBoats = boatDB.getAll();
      let count = 0;
      const updatedBoats: Embarcacao[] = [];

      for (const b of currentBoats) {
        const newGroupId = (mappingState[b.id] || '').trim();
        const oldGroupId = (b.whatsappGroupId || '').trim();
        if (newGroupId !== oldGroupId) {
          const updated = boatDB.update(b.id, { whatsappGroupId: newGroupId || undefined });
          updatedBoats.push(updated);
          count++;
        }
      }

      const token = getAdminToken();
      for (const boat of updatedBoats) {
        try {
          await fetch('/api/db/save', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ type: 'boats', action: 'upsert', data: boat })
          });
        } catch (syncErr) {
          console.warn('Erro ao sincronizar barco no servidor:', boat.id, syncErr);
        }
      }

      handleRefresh();
      setIsMappingModalOpen(false);
      showToast(`Mapeamento salvo com sucesso. ${count} embarcação(ões) atualizada(s).`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar mapeamento', 'error');
    } finally {
      setIsSavingMapping(false);
    }
  };

  const handleMappingChange = (boatId: string, groupId: string) => {
    setMappingState(prev => ({ ...prev, [boatId]: groupId }));
  };

  const boatDiagnosticsMap = useMemo(() => {
    const map = new Map<string, BoatCotaDiagnostic>();
    boats.forEach(b => {
      map.set(b.id, getBoatCotaDiagnostics(b.id, clients, b));
    });
    return map;
  }, [boats, clients]);

  const alertBoatsCount = useMemo(() => {
    let count = 0;
    boatDiagnosticsMap.forEach(diag => {
      if (diag.hasDisconnection) count++;
    });
    return count;
  }, [boatDiagnosticsMap]);

  const overCapacityBoatsCount = useMemo(() => {
    let count = 0;
    boatDiagnosticsMap.forEach(diag => {
      if (diag.isOverCapacity) count++;
    });
    return count;
  }, [boatDiagnosticsMap]);

  const insuranceSummary = useMemo(
    () => summarizeFleetInsuranceAlerts(boats),
    [boats]
  );

  const filteredBoats = boats.filter(b => {
    const isInactive = b.status === 'inativo';
    if (filterStatus === 'inativa') {
      if (!isInactive) return false;
    } else if (isInactive) {
      return false;
    }

    let matchesTipo = true;
    if (filterTipo !== 'all') {
      matchesTipo = b.tipo === filterTipo;
    }

    let matchesStatus = true;
    if (filterStatus !== 'all' && filterStatus !== 'inativa') {
      if (filterStatus === 'pronta') {
        matchesStatus = !b.emManutencao;
      } else if (filterStatus === 'manutencao') {
        matchesStatus = !!b.emManutencao;
      } else if (filterStatus === 'alerta_cotas') {
        matchesStatus = Boolean(boatDiagnosticsMap.get(b.id)?.hasDisconnection);
      } else if (filterStatus === 'seguro_vencido') {
        matchesStatus = insuranceSummary.byBoatId.get(b.id)?.status === 'vencido';
      } else if (filterStatus === 'seguro_proximo') {
        matchesStatus = insuranceSummary.byBoatId.get(b.id)?.status === 'proximo';
      } else if (filterStatus === 'seguro_alerta') {
        const st = insuranceSummary.byBoatId.get(b.id)?.status;
        matchesStatus = st === 'vencido' || st === 'proximo';
      }
    }

    const term = search.toLowerCase().trim();
    const matchesSearch = !term || (
      (b.nome || '').toLowerCase().includes(term) ||
      (b.numero || '').includes(term) ||
      (b.modelo || '').toLowerCase().includes(term) ||
      (b.fabricante || '').toLowerCase().includes(term)
    );

    return matchesSearch && matchesTipo && matchesStatus;
  });

  const counts = useMemo(() => {
    const activeBoats = boats.filter(b => b.status !== 'inativo');
    const total = activeBoats.length;
    const lanchas = activeBoats.filter(b => b.tipo === 'lancha').length;
    const jets = activeBoats.filter(b => b.tipo === 'jet').length;
    const manutencao = activeBoats.filter(b => b.emManutencao).length;
    const operacionais = activeBoats.filter(b => !b.emManutencao).length;
    const inativas = boats.length - activeBoats.length;
    return { total, lanchas, jets, manutencao, operacionais, inativas };
  }, [boats]);

  const clearFilters = () => {
    setSearch('');
    setFilterTipo('all');
    setFilterStatus('all');
  };

  const activeFilterCount = (filterTipo !== 'all' ? 1 : 0) + (filterStatus !== 'all' ? 1 : 0) + (search ? 1 : 0);

  return (
    <div id="boats-list-section" className="flex flex-col w-full h-full space-y-6 animate-in fade-in duration-150 font-sans">

      {/* Toast Notificação Monocromática */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[9999] px-4 py-3 rounded-xl shadow-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold animate-in slide-in-from-bottom-3 duration-200">
          {toast.message}
        </div>
      )}

      {/* Cabeçalho da Página */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
              <span>Gestão</span>
              <span>/</span>
              <span className="text-slate-700 font-semibold">Cadastro de Embarcações</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
              Embarcações & Frotas
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Gerenciamento dos veículos náuticos, dados técnicos e cotistas vinculados.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {showWhatsAppMapping && (
              <button
                type="button"
                onClick={handleOpenMappingModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                title="Configurar vínculos dos grupos do WhatsApp"
              >
                <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                <span>Grupos WhatsApp</span>
              </button>
            )}

            <button
              type="button"
              id="btn-new-boat"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-all shadow-xs cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Embarcação</span>
            </button>
          </div>
        </div>

        {/* Barra de Busca e Alternância de Visualização */}
        <div className="bg-white rounded-xl p-3 border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
          {/* Busca por texto */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              id="search-boats"
              type="text"
              placeholder="Pesquisar por nome, prefixo (M01), modelo ou fabricante..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white transition-all font-medium"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Segmented Control de Visualização (Cards vs Lista) */}
          <div className="flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'grid' 
                  ? 'bg-white text-slate-900 shadow-xs font-bold' 
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Visualização em Cards"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'table' 
                  ? 'bg-white text-slate-900 shadow-xs font-bold' 
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Visualização em Lista"
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
          </div>
        </div>

        {/* Linha Dedicada de Filtros (Fácil de Encontrar & Navegação Rápida) */}
        <div className="bg-white rounded-xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Rótulo de Filtros */}
            <div className="flex items-center gap-1.5 text-slate-700 text-xs font-bold uppercase tracking-wider pr-1">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <span>Filtros:</span>
            </div>

            {/* Separador vertical */}
            <div className="h-4 w-px bg-slate-200 hidden sm:block"></div>

            {/* Filtro de Categoria em Pills */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setFilterTipo('all')}
                className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                  filterTipo === 'all'
                    ? 'bg-slate-900 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span>Todas</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  filterTipo === 'all' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-600'
                }`}>
                  {counts.total}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipo('lancha')}
                className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                  filterTipo === 'lancha'
                    ? 'bg-slate-900 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span>Lanchas</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  filterTipo === 'lancha' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-600'
                }`}>
                  {counts.lanchas}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipo('jet')}
                className={`px-2.5 py-1 text-xs rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                  filterTipo === 'jet'
                    ? 'bg-slate-900 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span>Jet Skis</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  filterTipo === 'jet' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-600'
                }`}>
                  {counts.jets}
                </span>
              </button>
            </div>

            {/* Separador vertical */}
            <div className="h-4 w-px bg-slate-200 hidden sm:block"></div>

            {/* Filtro de Status em Dropdown / Seletor */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-medium hidden md:inline">Status:</span>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-semibold focus:outline-none focus:ring-1 focus:ring-slate-900 cursor-pointer"
              >
                <option value="all">Todos os Status ({counts.total})</option>
                <option value="pronta">Operacionais / Liberadas ({counts.operacionais})</option>
                <option value="manutencao">Em Manutenção ({counts.manutencao})</option>
                {alertBoatsCount > 0 && (
                  <option value="alerta_cotas">Com Alerta / Excesso de Cotas ({alertBoatsCount})</option>
                )}
                {insuranceSummary.expired.length > 0 && (
                  <option value="seguro_vencido">Seguro Vencido ({insuranceSummary.expired.length})</option>
                )}
                {insuranceSummary.expiringSoon.length > 0 && (
                  <option value="seguro_proximo">Seguro Próximo de Vencer ({insuranceSummary.expiringSoon.length})</option>
                )}
                {insuranceSummary.totalAlerts > 0 && (
                  <option value="seguro_alerta">Todos os Alertas de Seguro ({insuranceSummary.totalAlerts})</option>
                )}
                {counts.inativas > 0 && (
                  <option value="inativa">Inativas ({counts.inativas})</option>
                )}
              </select>
            </div>

            {/* Botão Limpar Filtros Ativos */}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer ml-1"
                title="Limpar todos os filtros ativos"
              >
                <X className="w-3.5 h-3.5 text-slate-500" />
                <span>Limpar filtros</span>
                <span className="text-[10px] font-bold bg-slate-200 px-1 rounded-full text-slate-700">
                  {activeFilterCount}
                </span>
              </button>
            )}
          </div>

          {/* Contador de Resultados Encontrados */}
          <div className="text-xs text-slate-500 font-medium">
            Exibindo <span className="font-bold text-slate-900">{filteredBoats.length}</span> de <span className="font-bold text-slate-900">{filterStatus === 'inativa' ? counts.inativas : counts.total}</span> embarcações
          </div>

        </div>
      </header>

      {/* Banner Sério de Alerta de Desconexão / Excesso de Cotistas */}
      {alertBoatsCount > 0 && (
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            overCapacityBoatsCount > 0
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                overCapacityBoatsCount > 0 ? 'text-rose-600' : 'text-amber-600'
              }`}
            />
            <div>
              <span className="font-bold block">
                {alertBoatsCount} {alertBoatsCount === 1 ? 'embarcação com alerta de cotas' : 'embarcações com alerta de cotas'}
                {overCapacityBoatsCount > 0
                  ? ` (${overCapacityBoatsCount} acima do limite de cotistas)`
                  : ''}
              </span>
              <span className="text-[11px] opacity-90">
                Abra a embarcação para corrigir o limite, remover excedentes ou reorganizar as cotas C1–CN.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFilterStatus(filterStatus === 'alerta_cotas' ? 'all' : 'alerta_cotas')}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
          >
            {filterStatus === 'alerta_cotas' ? 'Mostrar todas' : `Filtrar alertas (${alertBoatsCount})`}
          </button>
        </div>
      )}

      {/* Banner de Seguros Vencidos e Próximos de Vencer */}
      <InsuranceAlertsBanner
        boats={boats}
        variant="boats"
        activeFilter={filterStatus}
        onFilterClick={(mode) => setFilterStatus(filterStatus === mode ? 'all' : mode)}
        onSelectBoat={handleOpenEditModal}
      />

      {/* Área Principal de Conteúdo */}
      <main className="flex-1 w-full relative">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center p-12 bg-white border border-slate-200 rounded-xl text-center">
            <RefreshCw className="w-6 h-6 text-slate-700 animate-spin mb-3" />
            <p className="text-sm font-semibold text-slate-800">Carregando frota...</p>
            <p className="text-xs text-slate-400 mt-0.5">Sincronizando as embarcações com o sistema.</p>
          </div>
        ) : filteredBoats.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-white border border-slate-200 rounded-xl text-center">
            <Ship className="w-8 h-8 text-slate-300 mb-3" />
            <p className="text-sm font-bold text-slate-800">Nenhuma embarcação encontrada</p>
            <p className="text-xs text-slate-500 mt-0.5 mb-4 max-w-sm">
              Não foram encontrados resultados com os filtros atuais.
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : viewMode === 'table' ? (

          /* VISÃO LISTA / TABELA (LIMPA E REFINADA) */
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead className="bg-slate-50 text-slate-500 font-semibold text-[11px] uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Embarcação</th>
                    <th className="py-3 px-4">Vaga</th>
                    <th className="py-3 px-4">Ficha Técnica</th>
                    <th className="py-3 px-4">Cotistas</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-medium bg-white">
                  {filteredBoats.map((boat) => {
                    const diag = boatDiagnosticsMap.get(boat.id);
                    const insAlert = insuranceSummary.byBoatId.get(boat.id);
                    const ownerNames = (diag ? diag.uniqueRealClientIds : boat.donos)
                      .map(id => clientDB.getById(id))
                      .filter((c): c is Cliente => !!c);

                    return (
                      <tr 
                        id={`boat-row-${boat.id}`} 
                        key={boat.id} 
                        onClick={() => handleOpenViewModal(boat)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer group"
                      >
                        {/* 1. Imagem e Identificação */}
                        <td className="py-3 px-4">
                          <div className="flex items-center space-x-3">
                            <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-slate-200 bg-slate-100">
                              <img 
                                src={boat.imagemUrl || (boat.tipo === 'jet' ? defaultJetImg : defaultLanchaImg)} 
                                alt={boat.nome} 
                                className="w-full h-full object-cover" 
                              />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 text-xs">{getBoatCode(boat)}</span>
                                <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                                  {boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-400 block mt-0.5">
                                {boat.nome}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 2. Vaga */}
                        <td className="py-3 px-4 text-slate-700">
                          {boat.vaga || '-'}
                        </td>

                        {/* 3. Specs */}
                        <td className="py-3 px-4">
                          <span className="font-medium text-slate-800 block">{boat.modelo || 'Sem modelo'}</span>
                          <span className="text-[10px] text-slate-400 block">
                            {boat.fabricante ? `${boat.fabricante} • ` : ''}{boat.ano || '-'}
                          </span>
                        </td>

                        {/* 4. Cotistas */}
                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-1">
                            {ownerNames.length === 0 ? (
                              <span className="text-[11px] text-slate-400 italic">Sem cotistas reais</span>
                            ) : (
                              <div 
                                className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-900 cursor-pointer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViewingOwners({ boatName: getBoatCode(boat), boat, owners: ownerNames });
                                }}
                              >
                                <span className="font-medium">
                                  {diag ? `${diag.realOccupiedCount}/${diag.configuredTotalCotas} cotas` : `${ownerNames.length} cotistas`}
                                </span>
                              </div>
                            )}
                            {diag?.isOverCapacity ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 w-fit">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Excedente ({diag.realOccupiedCount}/{diag.configuredTotalCotas})
                              </span>
                            ) : diag?.hasDisconnection ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 w-fit">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Desalinhada
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* 5. Status */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex flex-col items-center gap-1">
                            {boat.emManutencao ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200">
                                <Wrench className="w-3 h-3 text-red-500" />
                                Manutenção
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium text-slate-700 bg-slate-100 border border-slate-200">
                                Operacional
                              </span>
                            )}
                            {insAlert?.status === 'vencido' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200">
                                <ShieldAlert className="w-3 h-3 text-rose-600" />
                                Seguro vencido • {insAlert.shortDate}
                              </span>
                            )}
                            {insAlert?.status === 'proximo' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200">
                                <Clock className="w-3 h-3 text-amber-600" />
                                {insAlert.daysDiff === 0 ? 'Seguro vence hoje' : `Seguro vence em ${insAlert.daysDiff}d`}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 6. Ações */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end space-x-1 opacity-70 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEditModal(boat);
                              }}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                              title="Editar Detalhes"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                initiateDelete(boat.id, boat.nome);
                              }}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              title="Excluir Registro"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (

          /* VISÃO CARDS (TOTALMENTE REDESENHADA - LIMPA & ELEGANTE) */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredBoats.map(boat => {
              const diag = boatDiagnosticsMap.get(boat.id);
              const ownerNames = (diag ? diag.uniqueRealClientIds : boat.donos)
                .map(id => clientDB.getById(id))
                .filter((c): c is Cliente => !!c);

              return (
                <div 
                  id={`boat-card-${boat.id}`} 
                  key={boat.id} 
                  onClick={() => handleOpenViewModal(boat)}
                  className="bg-white border border-slate-200 rounded-xl p-4.5 hover:border-slate-300 hover:shadow-sm transition-all flex flex-col justify-between cursor-pointer group"
                >
                  {/* Topo do Card */}
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200 bg-slate-100">
                          <img 
                            src={boat.imagemUrl || (boat.tipo === 'jet' ? defaultJetImg : defaultLanchaImg)} 
                            alt={boat.nome} 
                            className="w-full h-full object-cover" 
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h4 className="font-bold text-slate-900 text-sm truncate">
                              {getBoatCode(boat)}
                            </h4>
                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200 shrink-0">
                              {boat.tipo === 'jet' ? 'Jet' : 'Lancha'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 truncate mt-0.5 font-medium">
                            {boat.modelo || 'Sem modelo'} {boat.ano ? `• ${boat.ano}` : ''}
                          </p>
                        </div>
                      </div>

                      {/* Botão rápido de edição no hover */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEditModal(boat);
                        }}
                        className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-all cursor-pointer"
                        title="Editar embarcação"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Especificações em linha limpa (sem caixas cinzas aninhadas) */}
                    <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-slate-100 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-medium">Vaga</span>
                        <span className="font-semibold text-slate-700 truncate block">{boat.vaga || '-'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block font-medium">Horas</span>
                        <span className="font-semibold text-slate-700 font-mono block">
                          {boat.horasMotor !== undefined && boat.horasMotor !== null && String(boat.horasMotor) !== '' ? `${boat.horasMotor}h` : '0h'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block font-medium">Porte</span>
                        <span className="font-semibold text-slate-700 truncate block">
                          {boat.tamanho ? `${boat.tamanho}p` : '-'}
                        </span>
                      </div>
                    </div>

                    {/* Status Único & Discreto */}
                    <div className="flex items-center gap-1.5 pt-2.5 flex-wrap">
                      {boat.emManutencao ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                          <Wrench className="w-2.5 h-2.5 text-red-500" />
                          Em Manutenção
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                          Operacional
                        </span>
                      )}

                      {boat.temSom && (
                        <span className="text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                          Com Som
                        </span>
                      )}

                      {boat.whatsappGroupId && (
                        <span className="text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded flex items-center gap-1">
                          <MessageSquare className="w-2.5 h-2.5 text-slate-500" />
                          WhatsApp
                        </span>
                      )}

                      {diag?.isOverCapacity ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                          <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                          Excedente {diag.realOccupiedCount}/{diag.configuredTotalCotas}
                        </span>
                      ) : diag?.hasDisconnection ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                          <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                          Cotas desalinhadas
                        </span>
                      ) : null}

                      {(() => {
                        const cardIns = insuranceSummary.byBoatId.get(boat.id);
                        if (cardIns?.status === 'vencido') {
                          return (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                              <ShieldAlert className="w-2.5 h-2.5 text-rose-600" />
                              Seguro vencido • {cardIns.shortDate}
                            </span>
                          );
                        }
                        if (cardIns?.status === 'proximo') {
                          return (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                              <Clock className="w-2.5 h-2.5 text-amber-600" />
                              {cardIns.daysDiff === 0 ? 'Seguro vence hoje' : `Seguro vence em ${cardIns.daysDiff}d`}
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>

                  {/* Rodapé do Card: Cotistas */}
                  <div 
                    className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-xs"
                    onClick={(e) => {
                      if (ownerNames.length > 0) {
                        e.stopPropagation();
                        setViewingOwners({ boatName: getBoatCode(boat), boat, owners: ownerNames });
                      }
                    }}
                  >
                    <span className="text-slate-400 font-medium">Cotistas:</span>
                    {ownerNames.length === 0 ? (
                      <span className="text-slate-400 italic">Sem cotistas reais</span>
                    ) : (
                      <span className={`font-semibold transition-colors ${diag?.isOverCapacity ? 'text-rose-700' : 'text-slate-700 group-hover:text-slate-900'}`}>
                        {diag ? `${diag.realOccupiedCount}/${diag.configuredTotalCotas} cotas` : `${ownerNames.length} cotistas`}
                      </span>
                    )}
                  </div>

                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal: Visualização / Edição de Embarcação */}
      <BoatModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={() => handleRefresh()}
        onDelete={(id, name) => initiateDelete(id, name)}
        editingBoat={editingId ? boats.find(b => b.id === editingId) : null}
        clients={clients}
        showWhatsAppMapping={showWhatsAppMapping}
        initialMode={modalMode}
      />

      {/* Modal: Visualizar Cotistas */}
      {viewingOwners && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150 flex flex-col max-h-[90dvh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Cotistas Associados</h3>
                <p className="text-xs text-slate-400">{viewingOwners.boatName}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingOwners(null)}
                className="p-1 hover:bg-slate-200/50 rounded-lg text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 subtle-scrollbar space-y-2">
              {viewingOwners.owners.map(owner => {
                const cotas = viewingOwners.boat
                  ? getClientCotasForBoat(owner, viewingOwners.boat.id, clients, viewingOwners.boat)
                  : [];
                return (
                  <div key={owner.id} className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0">
                        {owner.nome.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{owner.nome}</p>
                        <p className="text-[10px] text-slate-400 font-mono">{owner.telefone || 'Sem telefone'}</p>
                      </div>
                    </div>
                    {cotas.length > 0 && (
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">
                        {cotas.join(', ')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setViewingOwners(null)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmação de Exclusão */}
      {deleteConfirmation && (
        <div id="delete-confirm-modal" className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150">
            <div className="p-5 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600 mb-3 border border-red-100">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">Remover Embarcação</h3>
              <p className="mt-1 text-xs text-slate-500">
                Tem certeza que deseja excluir permanentemente <span className="font-semibold text-slate-800">"{deleteConfirmation.name}"</span>?
              </p>
              <div className="mt-3 p-2.5 bg-slate-50 rounded-lg text-slate-500 text-[11px] text-left border border-slate-200">
                Esta ação é irreversível e removerá as vinculações e históricos associados.
              </div>
            </div>

            <div className="bg-slate-50 px-5 py-3 flex gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDeleteConfirmation(null)}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeDelete}
                className="flex-1 rounded-lg bg-red-600 hover:bg-red-700 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mapeamento WhatsApp */}
      {showWhatsAppMapping && isMappingModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150 flex flex-col max-h-[90dvh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Mapeamento de Grupos WhatsApp</h3>
                <p className="text-xs text-slate-500">Vincule embarcações aos grupos do WhatsApp (Evolution API).</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMappingModalOpen(false)}
                className="p-1 hover:bg-slate-200/50 rounded-lg text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 subtle-scrollbar">
              {isFetchingGroups ? (
                <div className="flex flex-col items-center justify-center py-8">
                  <RefreshCw className="w-6 h-6 text-slate-700 animate-spin mb-2" />
                  <p className="text-xs font-semibold text-slate-700">Carregando grupos da Evolution API...</p>
                </div>
              ) : availableGroups.length === 0 ? (
                <div className="text-center py-8 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-xs font-semibold text-slate-700">Nenhum grupo encontrado</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Verifique a conexão da API nas Configurações.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {boats.map(boat => (
                    <div key={boat.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-800">{boat.nome}</p>
                          <span className="px-1.5 py-0.2 text-[9px] font-mono font-semibold rounded border border-slate-200 bg-white text-slate-700">
                            M{(boat.numero || '').padStart(2,'0')}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">{boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}</p>
                      </div>
                      <div className="w-full sm:w-[50%]">
                        <select
                          value={mappingState[boat.id] || ''}
                          onChange={(e) => handleMappingChange(boat.id, e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800 cursor-pointer"
                        >
                          <option value="">-- Sem Grupo Associado --</option>
                          {mappingState[boat.id] && !availableGroups.some(g => (g.id || g.jid) === mappingState[boat.id]) && (
                            <option value={mappingState[boat.id]}>
                              [Grupo Atual: {mappingState[boat.id]}]
                            </option>
                          )}
                          {availableGroups.map((g, idx) => {
                            const gid = g.id || g.jid;
                            return (
                              <option key={gid ? `grp-${gid}-${idx}` : `grp-${idx}`} value={gid}>
                                {g.subject || g.name || gid}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-slate-50 px-5 py-3 flex gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsMappingModalOpen(false)}
                disabled={isSavingMapping}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveMapping}
                disabled={isFetchingGroups || isSavingMapping}
                className="flex-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isSavingMapping && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSavingMapping ? 'Salvando...' : 'Salvar Associações'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
