import React, { useState, useEffect, useMemo } from 'react';
import { 
  Ship, Gauge, Plus, RefreshCw, Search, 
  MapPin, CheckCircle2, User, Phone, 
  LayoutGrid, List, Lock, X, Eye, Edit2, 
  Users, Shield, FileText, Flame,
  Building2
} from 'lucide-react';
import {
  Button, Input, Badge, KpiCard, EmptyState, toast,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell
} from '@/components/ui';
import { boatDB, clientDB, syncWithRemote, onDbUpdate, isDbLoaded } from '../db';
import { Embarcacao, Cliente } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano } from '../utils/constants';
import MarinaBoatModal from './MarinaBoatModal';
import InsuranceAlertsBanner from './shared/InsuranceAlertsBanner';
import { getDaysUntilDate, getBoatInsuranceAlert, formatDateBr } from '../utils/insuranceAlerts';

import defaultJetImg from '../assets/images/jet.webp';
import defaultLanchaImg from '../assets/images/lancha.webp';

interface MarinaEmbarcacoesPageProps {
  operadorNome?: string;
  showToast?: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export default function MarinaEmbarcacoesPage({
  operadorNome,
  showToast: propShowToast
}: MarinaEmbarcacoesPageProps = {}) {
  // Dados de barcos e clientes
  const [boats, setBoats] = useState<Embarcacao[]>(() => boatDB.getAll() || []);
  const [clients, setClients] = useState<Cliente[]>(() => clientDB.getAll() || []);
  const [isLoading, setIsLoading] = useState(() => !isDbLoaded && boatDB.getAll().length === 0);
  const [isSyncing, setIsSyncing] = useState(false);

  // Navegação Principal de Frota: Marina vs Vale vs Todas
  // Padrão: 'MARINA' (gestão completa da frota da Marina)
  const [fleetTab, setFleetTab] = useState<'MARINA' | 'VALE' | 'ALL'>('MARINA');

  // Filtros rápidos adicionais
  const [search, setSearch] = useState('');
  const [filterTipo, setFilterTipo] = useState<'all' | 'lancha' | 'jet'>('all');
  const [filterDoc, setFilterDoc] = useState<'all' | 'com_seguro' | 'com_tie' | 'com_extintor' | 'vencidos' | 'seguro_vencido' | 'seguro_proximo'>('all');
  const [onlyBlockedFinance, setOnlyBlockedFinance] = useState(false);
  const [boatBlocks, setBoatBlocks] = useState<{ byBoatId: Record<string, any>; byBoatClient: Record<string, any> }>({
    byBoatId: {},
    byBoatClient: {},
  });
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modais de Criação e Edição
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedBoat, setSelectedBoat] = useState<Embarcacao | null>(null);

  const notify = (message: string, type: 'success' | 'error' = 'success') => {
    if (propShowToast) {
      propShowToast(message, type);
    } else if (type === 'error') {
      toast.error(message);
    } else {
      toast.success(message);
    }
  };

  const fetchBoatBlocks = async () => {
    try {
      const token = localStorage.getItem('admin_token');
      if (!token) return;
      const res = await fetch('/api/marina/bloqueios-financeiros', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const d = await res.json();
        setBoatBlocks({ byBoatId: d.byBoatId || {}, byBoatClient: d.byBoatClient || {} });
      }
    } catch {}
  };

  // Carregamento de dados
  const loadData = () => {
    const bt = boatDB.getAll() || [];
    const cl = clientDB.getAll() || [];
    setBoats([...bt]);
    setClients([...cl]);
    if (bt.length > 0 || isDbLoaded) {
      setIsLoading(false);
    }
    fetchBoatBlocks();
  };

  useEffect(() => {
    let isMounted = true;
    loadData();

    const unsubscribe = onDbUpdate(() => {
      if (isMounted) loadData();
    });

    if (!isDbLoaded || boatDB.getAll().length === 0) {
      setIsLoading(true);
      syncWithRemote()
        .then(() => {
          if (isMounted) loadData();
        })
        .catch(err => console.error('[MarinaEmbarcacoes] Falha ao sincronizar:', err))
        .finally(() => {
          if (isMounted) setIsLoading(false);
        });
    }

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await syncWithRemote();
      loadData();
      notify('Frota da marina sincronizada com sucesso.');
    } catch (err: any) {
      notify(err.message || 'Erro ao sincronizar frota.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Mapeamento completo de cotistas e proprietários por embarcação (com identificação de cota)
  const boatOwnersMap = useMemo(() => {
    const map = new Map<string, Array<{ client: Cliente; cota?: string }>>();
    const clientMap = new Map<string, Cliente>();
    clients.forEach(c => clientMap.set(c.id, c));

    boats.forEach(b => {
      const list: Array<{ client: Cliente; cota?: string }> = [];

      const isVale = (b.empresas && b.empresas.length > 0 ? b.empresas : ['VALE']).includes('VALE');

      // 1. Donos listados no array do barco
      if (Array.isArray(b.donos) && b.donos.length > 0) {
        b.donos.forEach(id => {
          if (!isVale && isInternalMexicano(id)) return;
          const c = clientMap.get(id);
          if (c && !list.some(x => x.client.id === c.id)) {
            if (!isVale && (isInternalMexicano(c.id) || isInternalMexicano(c.nome))) return;
            let cota = c.cota;
            if (c.embarcacoes && c.embarcacoes.length > 0) {
              const eb = c.embarcacoes.find(x => x.embarcacaoId === b.id);
              if (eb?.cota) cota = eb.cota;
            }
            list.push({ client: c, cota });
          }
        });
      }

      // 2. Clientes com vínculo direto
      clients.forEach(c => {
        if (!isVale && (isInternalMexicano(c.id) || isInternalMexicano(c.nome))) return;
        const isPrimary = c.embarcacaoId === b.id;
        const matchingEb = Array.isArray(c.embarcacoes) ? c.embarcacoes.find(eb => eb.embarcacaoId === b.id) : null;
        if ((isPrimary || matchingEb) && !list.some(x => x.client.id === c.id)) {
          const cota = matchingEb?.cota || c.cota;
          list.push({ client: c, cota });
        }
      });

      // Ordenar por cota (C1, C2...) ou nome
      list.sort((a, b) => {
        if (a.cota && b.cota) {
          return a.cota.localeCompare(b.cota, undefined, { numeric: true });
        }
        return (a.client.nome || '').localeCompare(b.client.nome || '');
      });

      map.set(b.id, list);
    });

    return map;
  }, [boats, clients]);

  // Identificação do Vínculo: Marina vs Vale
  const isBoatMarina = (b: Embarcacao): boolean => {
    const emp = b.empresas && b.empresas.length > 0 ? b.empresas : ['VALE'];
    return emp.includes('MARINA');
  };

  const isBoatVale = (b: Embarcacao): boolean => {
    const emp = b.empresas && b.empresas.length > 0 ? b.empresas : ['VALE'];
    return emp.includes('VALE') || emp.length === 0;
  };

  // Contagem para as abas (apenas embarcações ativas)
  const activeBoatsList = useMemo(() => boats.filter(b => b.status !== 'inativo'), [boats]);
  const countMarina = useMemo(() => activeBoatsList.filter(b => isBoatMarina(b)).length, [activeBoatsList]);
  const countVale = useMemo(() => activeBoatsList.filter(b => isBoatVale(b)).length, [activeBoatsList]);
  const fleetTabBoats = useMemo(() => {
    return activeBoatsList.filter(b => {
      if (fleetTab === 'MARINA' && !isBoatMarina(b)) return false;
      if (fleetTab === 'VALE' && !isBoatVale(b)) return false;
      return true;
    });
  }, [activeBoatsList, fleetTab]);
  const countBlockedInFleet = useMemo(() => {
    return fleetTabBoats.filter(b => Boolean(boatBlocks.byBoatId[b.id]?.blocked)).length;
  }, [fleetTabBoats, boatBlocks]);

  // Embarcações Filtradas
  const filteredBoats = useMemo(() => {
    const term = search.toLowerCase().trim();

    return fleetTabBoats.filter(b => {
      if (onlyBlockedFinance && !boatBlocks.byBoatId[b.id]?.blocked) return false;

      // 2. Tipo
      if (filterTipo !== 'all' && b.tipo !== filterTipo) return false;

      // 3. Documentação / Regularidade
      if (filterDoc === 'com_tie' && (!b.inscricao || !b.inscricao.trim()) && (!b.validadeDocumento || !b.validadeDocumento.trim())) return false;
      if (filterDoc === 'com_extintor' && (!b.validadeExtintor || !b.validadeExtintor.trim())) return false;
      if (filterDoc === 'vencidos') {
        const isExpired = (d?: string) => {
          const diff = getDaysUntilDate(d);
          return diff !== null && diff < 0;
        };
        if (!isExpired(b.validadeSeguro) && !isExpired(b.validadeDocumento) && !isExpired(b.validadeExtintor)) return false;
      }
      if (filterDoc === 'seguro_vencido') {
        if (getBoatInsuranceAlert(b).status !== 'vencido') return false;
      }
      if (filterDoc === 'seguro_proximo') {
        if (getBoatInsuranceAlert(b).status !== 'proximo') return false;
      }
      if (filterDoc === 'com_seguro' && (!b.validadeSeguro || !b.validadeSeguro.trim())) return false;

      // 4. Busca Textual
      if (term) {
        const matchName = (b.nome || '').toLowerCase().includes(term);
        const matchCode = getBoatCode(b).toLowerCase().includes(term);
        const matchNumero = (b.numero || '').toLowerCase().includes(term);
        const matchModelo = (b.modelo || '').toLowerCase().includes(term);
        const matchFabricante = (b.fabricante || '').toLowerCase().includes(term);
        const matchVaga = (b.vaga || '').toLowerCase().includes(term);
        const matchInscricao = (b.inscricao || '').toLowerCase().includes(term);

        const owners = boatOwnersMap.get(b.id) || [];
        const matchOwner = owners.some(o => 
          (o.client.nome || '').toLowerCase().includes(term) ||
          (o.client.telefone || '').includes(term) ||
          (o.client.cpf || '').includes(term) ||
          (o.cota || '').toLowerCase().includes(term)
        );

        return matchName || matchCode || matchNumero || matchModelo || matchFabricante || matchVaga || matchInscricao || matchOwner;
      }

      return true;
    }).sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  }, [fleetTabBoats, filterTipo, filterDoc, onlyBlockedFinance, boatBlocks, search, boatOwnersMap]);

  // Estatísticas Dinâmicas baseadas na Frota Ativa
  const activeFleetStats = useMemo(() => {
    const baseList = fleetTabBoats;

    const total = baseList.length;
    const lanchas = baseList.filter(b => b.tipo === 'lancha').length;
    const jets = baseList.filter(b => b.tipo === 'jet').length;
    const comInscricao = baseList.filter(b => b.inscricao && b.inscricao.trim() !== '').length;
    const comSeguro = baseList.filter(b => b.validadeSeguro && b.validadeSeguro.trim() !== '').length;
    const comExtintor = baseList.filter(b => b.validadeExtintor && b.validadeExtintor.trim() !== '').length;

    return { total, lanchas, jets, comInscricao, comSeguro, comExtintor };
  }, [fleetTabBoats]);

  const handleOpenCreate = () => {
    setSelectedBoat(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (boat: Embarcacao) => {
    setSelectedBoat(boat);
    setIsModalOpen(true);
  };

  const clearFilters = () => {
    setSearch('');
    setFilterTipo('all');
    setFilterDoc('all');
    setOnlyBlockedFinance(false);
  };

  const hasActiveFilters = search !== '' || filterTipo !== 'all' || filterDoc !== 'all' || onlyBlockedFinance;

  const formatWhatsAppUrl = (phone?: string) => {
    if (!phone) return null;
    const clean = phone.replace(/\D/g, '');
    if (clean.length < 10) return null;
    const withCountry = clean.startsWith('55') ? clean : `55${clean}`;
    return `https://wa.me/${withCountry}`;
  };

  // Helper para renderizar badges de documentação e seguro
  const renderDocumentBadges = (boat: Embarcacao) => {
    const badges: React.ReactNode[] = [];

    if (boat.inscricao) {
      badges.push(
        <span 
          key="tie" 
          className="px-2 py-0.5 rounded-md bg-muted text-foreground text-[10px] font-bold border border-border truncate max-w-[160px]"
          title={`Inscrição na Marinha: ${boat.inscricao}`}
        >
          ⚓ {boat.inscricao}
        </span>
      );
    }

    if (boat.validadeSeguro) {
      const diff = getDaysUntilDate(boat.validadeSeguro);
      const formatted = formatDateBr(boat.validadeSeguro, true);
      const isExpired = diff !== null && diff < 0;
      const isExpiring = diff !== null && diff >= 0 && diff <= 30;

      badges.push(
        <span 
          key="seguro" 
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
            isExpired 
              ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' 
              : isExpiring 
              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' 
              : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
          }`}
          title={`Seguro Náutico válido até ${formatDateBr(boat.validadeSeguro)}`}
        >
          <Shield className="w-2.5 h-2.5 shrink-0" />
          <span>Seguro: {formatted}</span>
        </span>
      );
    }

    if (boat.validadeDocumento) {
      const diff = getDaysUntilDate(boat.validadeDocumento);
      const formatted = formatDateBr(boat.validadeDocumento, true);
      const isExpired = diff !== null && diff < 0;
      const isExpiring = diff !== null && diff >= 0 && diff <= 30;

      badges.push(
        <span 
          key="doc" 
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
            isExpired 
              ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' 
              : isExpiring 
              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' 
              : 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
          }`}
          title={`Documento da Marinha (TIE) válido até ${formatDateBr(boat.validadeDocumento)}`}
        >
          <FileText className="w-2.5 h-2.5 shrink-0" />
          <span>TIE: {formatted}</span>
        </span>
      );
    }

    if (boat.validadeExtintor) {
      const diff = getDaysUntilDate(boat.validadeExtintor);
      const formatted = formatDateBr(boat.validadeExtintor, true);
      const isExpired = diff !== null && diff < 0;
      const isExpiring = diff !== null && diff >= 0 && diff <= 30;

      badges.push(
        <span 
          key="extintor" 
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
            isExpired 
              ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' 
              : isExpiring 
              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' 
              : 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30'
          }`}
          title={`Extintor de Incêndio válido até ${formatDateBr(boat.validadeExtintor)}`}
        >
          <Flame className="w-2.5 h-2.5 shrink-0 text-orange-600 dark:text-orange-400" />
          <span>Extintor: {formatted}</span>
        </span>
      );
    }

    return badges;
  };

  return (
    <div className="space-y-6 pb-12 font-sans">

      {/* ─── 1. HEADER DO GERENTE DA MARINA ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <Badge variant="outline" className="text-[10px] font-bold bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
              Operações Marina Club
            </Badge>
            <span className="text-xs text-muted-foreground">•</span>
            <span className="text-xs font-semibold text-muted-foreground">Gestão Náutica & Regularidade</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Ship className="w-6 h-6 text-primary" />
            Controle de Embarcações
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5 font-medium">
            Gerencie a documentação, inscrições na Marinha do Brasil, seguros náuticos e cotistas/clientes vinculados.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSync}
            disabled={isSyncing}
            title="Sincronizar com o servidor"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-primary' : 'text-muted-foreground'}`} />
            <span>{isSyncing ? 'Atualizando...' : 'Sincronizar'}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleOpenCreate}
          >
            <Plus className="w-4 h-4" />
            <span>Nova Embarcação</span>
          </Button>
        </div>
      </div>

      {/* ─── 2. DUAS ABAS PRINCIPAIS: MARINA vs VALE ADMINISTRADORA ─── */}
      <div className="bg-card rounded-2xl border border-border p-2 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
        <div className="inline-flex flex-wrap p-1 bg-muted rounded-xl text-xs font-bold w-full sm:w-auto gap-1">
          {/* Aba 1: Marina Club (Gestão Completa) */}
          <Button
            type="button"
            size="sm"
            variant={fleetTab === 'MARINA' ? 'default' : 'ghost'}
            onClick={() => setFleetTab('MARINA')}
            className="flex-1 sm:flex-initial"
          >
            <Ship className="w-4 h-4" />
            <span>Frota Marina Club</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
              fleetTab === 'MARINA' ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-background text-foreground'
            }`}>
              {countMarina}
            </span>
          </Button>

          {/* Aba 2: Vale Administradora (Consulta Operacional) */}
          <Button
            type="button"
            size="sm"
            variant={fleetTab === 'VALE' ? 'secondary' : 'ghost'}
            onClick={() => setFleetTab('VALE')}
            className={`flex-1 sm:flex-initial ${fleetTab === 'VALE' ? 'bg-card text-foreground shadow-xs border-border' : ''}`}
          >
            <Building2 className="w-4 h-4" />
            <span>Vale Administradora</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums bg-muted text-foreground">
              {countVale}
            </span>
          </Button>

          {/* Aba 3: Todas as Embarcações */}
          <Button
            type="button"
            size="sm"
            variant={fleetTab === 'ALL' ? 'secondary' : 'ghost'}
            onClick={() => setFleetTab('ALL')}
            className={`flex-1 sm:flex-initial ${fleetTab === 'ALL' ? 'bg-card text-foreground shadow-xs border-border' : ''}`}
          >
            <span>Todas as Frotas</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums bg-muted text-foreground">
              {activeBoatsList.length}
            </span>
          </Button>
        </div>

        {/* Badge Informativo da Aba Selecionada */}
        <div className="px-3 py-1.5 rounded-xl text-xs flex items-center gap-2 self-start sm:self-center">
          {fleetTab === 'MARINA' ? (
            <span className="inline-flex items-center gap-1.5 text-sky-800 dark:text-sky-300 font-bold text-[11px] bg-sky-50 dark:bg-sky-500/15 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-500/30">
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Gestão Plena: Permissão para cadastrar, vincular clientes e gerenciar documentações.
            </span>
          ) : fleetTab === 'VALE' ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground font-bold text-[11px] bg-muted px-2.5 py-1 rounded-lg border border-border">
              <Lock className="w-3.5 h-3.5" />
              Consulta Operacional: Visualização de todos os cotistas e especificações da Vale Administradora.
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground font-bold text-[11px] bg-muted px-2.5 py-1 rounded-lg border border-border">
              Visão Consolidada de todas as embarcações cadastradas.
            </span>
          )}
        </div>
      </div>

      {/* ─── 3. CARDS DE KPIS CONTEXTUAIS ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <KpiCard
          label={fleetTab === 'MARINA' ? 'Frota Marina' : fleetTab === 'VALE' ? 'Vale Administradora' : 'Total Geral'}
          value={activeFleetStats.total}
          sublabel="veículos"
          icon={<Ship />}
          iconTone="neutral"
        />
        <KpiCard
          label="Lanchas"
          value={activeFleetStats.lanchas}
          sublabel="embarcações"
          icon={<Ship />}
          iconTone="info"
        />
        <KpiCard
          label="Jet Skis"
          value={activeFleetStats.jets}
          sublabel="motonáutica"
          icon={<Gauge />}
          iconTone="mx"
        />
        <KpiCard
          label="Inscrição Marinha"
          value={activeFleetStats.comInscricao}
          sublabel="com registro"
          icon={<FileText />}
          iconTone="warning"
        />
        <KpiCard
          label="Seguro Náutico"
          value={activeFleetStats.comSeguro}
          sublabel="segurados"
          icon={<Shield />}
          iconTone="success"
        />
      </div>

      {/* ─── 4. TOOLBAR DE BUSCA E FILTROS ─── */}
      <div className="bg-card rounded-2xl border border-border p-3 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Campo de Busca Rápida */}
          <div className="relative flex-1 min-w-[260px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar por nome do barco, modelo, inscrição Marinha ou cotista..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 pr-8 text-xs font-medium bg-muted/40 focus-visible:bg-card"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filtros em linha */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {/* Filtro de Tipo */}
            <Select value={filterTipo} onValueChange={(v) => setFilterTipo(v as any)}>
              <SelectTrigger className="w-44 bg-muted/40">
                <SelectValue placeholder="Todos os tipos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os tipos</SelectItem>
                <SelectItem value="lancha">Somente Lanchas</SelectItem>
                <SelectItem value="jet">Somente Jet Skis</SelectItem>
              </SelectContent>
            </Select>

            {/* Filtro de Documentação */}
            <Select value={filterDoc} onValueChange={(v) => setFilterDoc(v as any)}>
              <SelectTrigger className="w-56 bg-muted/40">
                <SelectValue placeholder="Toda regularidade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toda regularidade</SelectItem>
                <SelectItem value="com_tie">Com Inscrição Marinha</SelectItem>
                <SelectItem value="com_seguro">Com Seguro Náutico</SelectItem>
                <SelectItem value="com_extintor">Com Extintor</SelectItem>
                <SelectItem value="seguro_vencido">Seguro Vencido</SelectItem>
                <SelectItem value="seguro_proximo">Seguro Próximo (≤ 30d)</SelectItem>
                <SelectItem value="vencidos">Documentos Vencidos</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              size="sm"
              variant={onlyBlockedFinance ? 'destructive' : 'outline'}
              onClick={() => setOnlyBlockedFinance(prev => !prev)}
              className={
                !onlyBlockedFinance && countBlockedInFleet > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 dark:hover:bg-rose-500/25'
                  : ''
              }
              title="Filtrar embarcações com cliente bloqueado"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Cliente bloqueado ({countBlockedInFleet})</span>
            </Button>

            {/* Alternador Cards vs Tabela */}
            <div className="inline-flex rounded-xl border border-border p-0.5 bg-muted text-muted-foreground">
              <Button
                type="button"
                size="icon-sm"
                variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                onClick={() => setViewMode('grid')}
                className={viewMode === 'grid' ? 'bg-card text-foreground shadow-2xs' : ''}
                title="Visualização em cards"
              >
                <LayoutGrid className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant={viewMode === 'table' ? 'secondary' : 'ghost'}
                onClick={() => setViewMode('table')}
                className={viewMode === 'table' ? 'bg-card text-foreground shadow-2xs' : ''}
                title="Visualização em tabela"
              >
                <List className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Chips de Filtros Ativos */}
        {hasActiveFilters && (
          <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px]">Filtros:</span>
              {search && (
                <Badge variant="secondary" className="text-[11px]">
                  "{search}"
                </Badge>
              )}
              {filterTipo !== 'all' && (
                <Badge variant="secondary" className="text-[11px]">
                  Tipo: {filterTipo === 'lancha' ? 'Lancha' : 'Jet Ski'}
                </Badge>
              )}
              {filterDoc !== 'all' && (
                <Badge variant="secondary" className="text-[11px]">
                  {filterDoc === 'com_tie'
                    ? 'Com Inscrição / TIE'
                    : filterDoc === 'com_seguro'
                    ? 'Com Seguro'
                    : filterDoc === 'com_extintor'
                    ? 'Com Extintor'
                    : filterDoc === 'seguro_vencido'
                    ? 'Seguro Vencido'
                    : filterDoc === 'seguro_proximo'
                    ? 'Seguro Próximo de Vencer'
                    : 'Doc. Vencidos'}
                </Badge>
              )}
            </div>

            <button
              type="button"
              onClick={clearFilters}
              className="text-[11px] font-bold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        )}
      </div>

      {/* Banner de Seguros Vencidos e Próximos de Vencer */}
      <InsuranceAlertsBanner
        boats={fleetTabBoats}
        variant="boats"
        activeFilter={filterDoc}
        onFilterClick={(mode) => {
          if (mode === 'seguro_vencido' || mode === 'seguro_proximo') {
            setFilterDoc(filterDoc === mode ? 'all' : mode);
          }
        }}
        onSelectBoat={handleOpenEdit}
      />

      {/* ─── 5. LISTAGEM DE EMBARCAÇÕES ─── */}
      {isLoading ? (
        <div className="bg-card rounded-2xl border border-border p-16 text-center shadow-xs">
          <div className="w-12 h-12 rounded-full bg-muted mx-auto flex items-center justify-center text-primary mb-3">
            <RefreshCw className="w-6 h-6 animate-spin" />
          </div>
          <h3 className="text-sm font-bold text-foreground">Carregando embarcações...</h3>
        </div>
      ) : filteredBoats.length === 0 ? (
        <EmptyState
          icon={<Ship />}
          title="Nenhuma embarcação encontrada"
          description={
            fleetTab === 'MARINA'
              ? 'Ainda não há embarcações cadastradas na frota da Marina Club. Clique no botão abaixo para cadastrar a primeira.'
              : 'Nenhuma embarcação corresponde aos filtros aplicados.'
          }
          action={
            fleetTab === 'MARINA' ? (
              <Button type="button" size="sm" onClick={handleOpenCreate}>
                <Plus className="w-4 h-4" />
                <span>Cadastrar Embarcação da Marina</span>
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        /* ─── GRADE DE CARDS ─── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBoats.map(boat => {
            const isMarina = isBoatMarina(boat);
            const ownersList = boatOwnersMap.get(boat.id) || [];
            const defaultImg = boat.tipo === 'jet' ? defaultJetImg : defaultLanchaImg;
            const imgSrc = boat.imagemUrl?.trim() || defaultImg;
            const docBadges = renderDocumentBadges(boat);

            return (
              <div
                key={boat.id}
                className="bg-card rounded-2xl border border-border shadow-xs hover:shadow-md transition-all flex flex-col overflow-hidden group"
              >
                {/* Imagem + Badges do Topo */}
                <div className="relative h-44 bg-muted overflow-hidden">
                  <img
                    src={imgSrc}
                    alt={boat.nome}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = defaultImg;
                    }}
                  />

                  {/* Gradiente sutil para leitura dos badges */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/20" />

                  {/* Badge de Empresa (Marina Club vs Vale Administradora) & Tipo */}
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold tracking-wide uppercase shadow-xs ${
                      isMarina 
                        ? 'bg-primary text-primary-foreground' 
                        : 'bg-stone-900/90 text-stone-100 backdrop-blur-xs'
                    }`}>
                      {isMarina ? 'Marina Club' : 'Vale Administradora'}
                    </span>

                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white/90 text-stone-900 backdrop-blur-xs shadow-xs">
                      {boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'}
                    </span>

                    {boatBlocks.byBoatId[boat.id]?.blocked && (
                      <span
                        className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white shadow-xs flex items-center gap-1"
                        title="Cliente com bloqueio financeiro"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Cliente bloqueado</span>
                      </span>
                    )}
                  </div>

                  {/* Horímetro Discreto no Canto Inferior */}
                  {boat.horasMotor !== undefined && (
                    <div className="absolute bottom-2.5 right-3 flex items-center gap-1 bg-black/60 backdrop-blur-xs px-2 py-0.5 rounded-lg border border-white/20 text-[11px] font-bold text-white">
                      <Gauge className="w-3 h-3 text-sky-300" />
                      <span>{boat.horasMotor}h</span>
                    </div>
                  )}
                </div>

                {/* Conteúdo do Card */}
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                          {boat.nome}
                        </h3>
                        <p className="text-[11px] text-muted-foreground font-medium">
                          {boat.modelo || 'Modelo não especificado'} {boat.ano ? `• Ano ${boat.ano}` : ''}
                        </p>
                      </div>

                      {boat.numero && (
                        <span className="px-1.5 py-0.5 rounded bg-muted text-foreground text-[10px] font-bold border border-border">
                          {getBoatCode(boat)}
                        </span>
                      )}
                    </div>

                    {/* Especificações Técnicas */}
                    <div className="mt-2.5 pt-2 border-t border-border grid grid-cols-2 gap-2 text-[11px] text-foreground">
                      {boat.potencia && (
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Motorização:</span>
                          <span className="font-semibold">{boat.potencia}</span>
                        </div>
                      )}
                      {boat.capacidadePassageiros && (
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Lotação:</span>
                          <span className="font-semibold">{boat.capacidadePassageiros} pessoas</span>
                        </div>
                      )}
                      {boat.tamanho && (
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Comprimento:</span>
                          <span className="font-semibold">{boat.tamanho}</span>
                        </div>
                      )}
                      {boat.vaga && (
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Vaga:</span>
                          <span className="font-semibold">{boat.vaga}</span>
                        </div>
                      )}
                    </div>

                    {/* ─── BADGES DE REGULARIDADE ─── */}
                    {docBadges.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-border flex items-center gap-1.5 flex-wrap">
                        {docBadges}
                      </div>
                    )}

                    {/* ─── CAMPO DE COTISTAS / PROPRIETÁRIOS ─── */}
                    <div className="mt-3 pt-2.5 border-t border-border">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                          <Users className="w-3 h-3 text-primary" />
                          {isMarina ? 'Proprietários Vinculados' : 'Cotistas da Vale Administradora'}
                        </span>
                        <Badge variant="outline" className="text-[10px] font-bold bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                          {ownersList.length} {ownersList.length === 1 ? 'cotista' : 'cotistas'}
                        </Badge>
                      </div>

                      {ownersList.length > 0 ? (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto subtle-scrollbar pr-0.5">
                          {ownersList.map(({ client: c, cota }) => {
                            const whatsappUrl = formatWhatsAppUrl(c.telefone);

                            return (
                              <div
                                key={c.id}
                                className="px-2.5 py-1.5 rounded-lg bg-muted/40 hover:bg-muted border border-border flex items-center justify-between gap-2 text-xs transition-colors"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {cota ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/30 shrink-0">
                                      {cota}
                                    </span>
                                  ) : (
                                    <div className="w-4 h-4 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-[9px] shrink-0">
                                      <User className="w-2.5 h-2.5" />
                                    </div>
                                  )}

                                  <span className="font-semibold text-foreground truncate" title={c.nome}>
                                    {c.nome}
                                  </span>
                                </div>

                                {whatsappUrl && (
                                  <a
                                    href={whatsappUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 transition-colors shrink-0"
                                    title={`Conversar com ${c.nome} no WhatsApp (${c.telefone})`}
                                  >
                                    <Phone className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-muted/40 border border-dashed border-border text-center text-[11px] text-muted-foreground italic">
                          Nenhum cotista ou proprietário vinculado
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Ações do Card */}
                  <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                    {isMarina ? (
                      <>
                        <span className="text-[10px] text-sky-700 dark:text-sky-400 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Frota Marina
                        </span>

                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => handleOpenEdit(boat)}
                          className="bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 dark:hover:bg-sky-500/25"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Editar</span>
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className="text-[10px] text-muted-foreground font-bold flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Modo Consulta
                        </span>

                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => handleOpenEdit(boat)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Ver Detalhes</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ─── TABELA / LISTA ─── */
        <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50 border-border text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Embarcação</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Empresa / Frota</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Inscrição & Regularidade</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Horímetro</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Vaga</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Cotistas / Proprietários</TableHead>
                  <TableHead className="py-3 px-4 h-auto text-[11px] font-bold text-muted-foreground uppercase tracking-wider text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-medium text-foreground">
                {filteredBoats.map(boat => {
                  const isMarina = isBoatMarina(boat);
                  const ownersList = boatOwnersMap.get(boat.id) || [];
                  const docBadges = renderDocumentBadges(boat);

                  return (
                    <TableRow key={boat.id} className="hover:bg-muted/40 border-border/70">
                      <TableCell className="py-3 px-4 font-bold text-foreground">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                            {boat.tipo === 'jet' ? <Gauge className="w-3.5 h-3.5" /> : <Ship className="w-3.5 h-3.5" />}
                          </div>
                          <div>
                            <span className="block font-bold text-foreground">{boat.nome}</span>
                            <span className="text-[10px] text-muted-foreground font-normal">{boat.modelo || 'Sem modelo'}</span>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            isMarina 
                              ? 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30' 
                              : 'bg-muted text-foreground border-border'
                          }`}>
                            {isMarina ? 'Marina Club' : 'Vale Administradora'}
                          </span>
                          {boatBlocks.byBoatId[boat.id]?.blocked && (
                            <span
                              className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30 inline-flex items-center gap-1"
                              title="Cliente com bloqueio financeiro"
                            >
                              <Lock className="w-3 h-3" />
                              Cliente bloqueado
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="py-3 px-4">
                        {docBadges.length > 0 ? (
                          <div className="flex items-center gap-1 flex-wrap">
                            {docBadges}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">-</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3 px-4 tabular-nums font-bold">
                        {boat.horasMotor !== undefined ? `${boat.horasMotor}h` : '-'}
                      </TableCell>

                      <TableCell className="py-3 px-4">
                        {boat.vaga ? (
                          <span className="font-semibold text-foreground flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-muted-foreground" />
                            {boat.vaga}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-[11px] italic">-</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3 px-4">
                        {ownersList.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap max-w-xs">
                            {ownersList.map(({ client: c, cota }) => {
                              const whatsappUrl = formatWhatsAppUrl(c.telefone);
                              return (
                                <span 
                                  key={c.id} 
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-foreground text-[11px] border border-border"
                                >
                                  {cota && (
                                    <strong className="text-sky-700 dark:text-sky-400 text-[10px]">{cota}:</strong>
                                  )}
                                  <span>{c.nome.split(' ')[0]}</span>
                                  {whatsappUrl && (
                                    <a
                                      href={whatsappUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-emerald-600 dark:text-emerald-400 hover:opacity-80"
                                    >
                                      <Phone className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">-</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3 px-4 text-right">
                        {isMarina ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => handleOpenEdit(boat)}
                            className="bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 dark:hover:bg-sky-500/25"
                          >
                            Editar
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            onClick={() => handleOpenEdit(boat)}
                          >
                            Ver
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ─── MODAL DE CADASTRO / EDIÇÃO / CONSULTA ─── */}
      <MarinaBoatModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        editingBoat={selectedBoat}
        clients={clients}
        onSave={(saved) => {
          loadData();
          notify(`Embarcação "${saved.nome}" salva com sucesso.`);
        }}
        onDelete={(id, name) => {
          loadData();
          notify(`Embarcação "${name}" excluída.`);
        }}
      />

    </div>
  );
}
