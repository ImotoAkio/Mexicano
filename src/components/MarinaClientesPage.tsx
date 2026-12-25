import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Search,
  Plus,
  RefreshCw,
  Phone,
  Mail,
  Ship,
  Eye,
  Edit2,
  LayoutGrid,
  List,
  MessageCircle,
  Anchor,
  UserCheck,
  X,
  MapPin,
  Building2,
  ShieldCheck,
  Sparkles,
  Lock
} from 'lucide-react';
import {
  Button, Input, Badge, KpiCard, EmptyState, toast,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell
} from '@/components/ui';
import { clientDB, boatDB, syncWithRemote, onDbUpdate, isDbLoaded } from '../db';
import { Cliente, Embarcacao } from '../types';
import { getBoatCode, matchClientBoat } from '../utils/boatUtils';
import { formatBoatName, isInternalMexicano } from '../utils/constants';
import ClientProfileModal from './ClientProfileModal';
import ClientModal from './ClientModal';

interface MarinaClientesPageProps {
  operadorNome?: string;
  showToast?: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const MARINA_DEFAULT_EMPRESAS = ['MARINA'];

export default function MarinaClientesPage({
  operadorNome,
  showToast: propShowToast
}: MarinaClientesPageProps = {}) {
  const [clients, setClients] = useState<Cliente[]>(() => clientDB.getAll() || []);
  const [boats, setBoats] = useState<Embarcacao[]>(() => boatDB.getAll() || []);
  const [isLoading, setIsLoading] = useState(() => !isDbLoaded && clientDB.getAll().length === 0);
  const [isSyncing, setIsSyncing] = useState(false);

  // ─── ABA PRINCIPAL: Separação Marina Club vs Só Marina vs Ambas vs Vale Administradora vs Todas ───
  // Padrão: 'MARINA' (foco nos clientes da Marina)
  const [companyTab, setCompanyTab] = useState<'MARINA' | 'SO_MARINA' | 'AMBAS' | 'VALE' | 'ALL'>('MARINA');
  const [boatBlocks, setBoatBlocks] = useState<{ byBoatId: Record<string, any>; byBoatClient: Record<string, any> }>({
    byBoatId: {},
    byBoatClient: {},
  });

  // Filtros rápidos
  const [search, setSearch] = useState('');
  const [filterBoatType, setFilterBoatType] = useState<'all' | 'lancha' | 'jet' | 'sem_barco'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'ativo' | 'inativo'>('all');
  const [filterFinanceiro, setFilterFinanceiro] = useState<'all' | 'em_dia' | 'pendente_inadimplente'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modais
  const [selectedClientForProfile, setSelectedClientForProfile] = useState<Cliente | null>(null);
  const [selectedClientForEdit, setSelectedClientForEdit] = useState<Cliente | null>(null);
  const [isNewClientOpen, setIsNewClientOpen] = useState(false);

  const notify = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (propShowToast) {
      propShowToast(message, type);
    } else if (type === 'error') {
      toast.error(message);
    } else if (type === 'info') {
      toast.info(message);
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

  // Carregar dados locais
  const loadData = () => {
    const cl = clientDB.getAll() || [];
    const bt = boatDB.getAll() || [];
    setClients([...cl]);
    setBoats([...bt]);
    if (cl.length > 0 || isDbLoaded) {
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

    if (!isDbLoaded || clientDB.getAll().length === 0) {
      setIsLoading(true);
      syncWithRemote()
        .then(() => {
          if (isMounted) loadData();
        })
        .catch(err => console.error('[MarinaClientes] Falha ao sincronizar:', err))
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
      notify('Lista de clientes sincronizada com sucesso.');
    } catch (err: any) {
      notify(err.message || 'Erro ao sincronizar clientes.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // ─── MAPEAMENTO DE EMBARCAÇÕES POR CLIENTE ───
  const clientBoatsMap = useMemo(() => {
    const map = new Map<string, Array<{ boat: Embarcacao; cota: string; plano?: string }>>();

    clients.forEach(c => {
      const list: Array<{ boat: Embarcacao; cota: string; plano?: string }> = [];

      // 1. Array de embarcações do cliente
      if (Array.isArray(c.embarcacoes) && c.embarcacoes.length > 0) {
        c.embarcacoes.forEach(eb => {
          const b = boats.find(boat => boat.id === eb.embarcacaoId || matchClientBoat(eb.embarcacaoId, boat));
          if (b && !list.some(x => x.boat.id === b.id)) {
            list.push({ boat: b, cota: eb.cota || c.cota || 'Cota', plano: eb.plano || c.plano });
          }
        });
      }

      // 2. Embarcação primária
      if (c.embarcacaoId) {
        const b = boats.find(boat => boat.id === c.embarcacaoId || matchClientBoat(c.embarcacaoId, boat));
        if (b && !list.some(x => x.boat.id === b.id)) {
          list.push({ boat: b, cota: c.cota || 'Cota', plano: c.plano });
        }
      }

      // 3. Barcos onde boat.donos inclui o cliente
      boats.forEach(b => {
        if (Array.isArray(b.donos) && b.donos.includes(c.id)) {
          if (!list.some(x => x.boat.id === b.id)) {
            list.push({ boat: b, cota: c.cota || 'Cotista', plano: c.plano });
          }
        }
      });

      map.set(c.id, list);
    });

    return map;
  }, [clients, boats]);

  // ─── CLASSIFICAÇÃO DA EMPRESA DO CLIENTE: MARINA vs VALE ───
  const getClientEmpresas = (c: Cliente, linkedBoats: Array<{ boat: Embarcacao; cota: string }>): Set<string> => {
    const set = new Set<string>();

    // 1. Empresas declaradas explicitamente no cliente (Vínculo prioritário)
    if (Array.isArray(c.empresas) && c.empresas.length > 0) {
      c.empresas.forEach(emp => {
        if (emp) set.add(emp.toUpperCase().trim());
      });
      return set;
    }

    // 2. Fallback: Se o cliente ainda não tiver empresas definidas, herda das embarcações associadas
    linkedBoats.forEach(item => {
      const bEmps = item.boat.empresas;
      if (Array.isArray(bEmps) && bEmps.length > 0) {
        bEmps.forEach(emp => {
          if (emp) set.add(emp.toUpperCase().trim());
        });
      }
    });

    // 3. Se nenhuma empresa foi identificada, o padrão histórico é VALE
    if (set.size === 0) {
      set.add('VALE');
    }

    return set;
  };

  const isClientMarina = (c: Cliente): boolean => {
    const linked = clientBoatsMap.get(c.id) || [];
    const emps = getClientEmpresas(c, linked);
    return emps.has('MARINA');
  };

  const isClientVale = (c: Cliente): boolean => {
    const linked = clientBoatsMap.get(c.id) || [];
    const emps = getClientEmpresas(c, linked);
    return emps.has('VALE');
  };

  const isClientSoMarina = (c: Cliente): boolean => isClientMarina(c) && !isClientVale(c);
  const isClientAmbas = (c: Cliente): boolean => isClientMarina(c) && isClientVale(c);

  // Contagens para as abas (ignorando a entidade interna El Mexicano)
  const realClients = useMemo(
    () => clients.filter(c => !isInternalMexicano(c.id) && !isInternalMexicano(c.nome)),
    [clients]
  );
  const countMarina = useMemo(() => realClients.filter(isClientMarina).length, [realClients, clientBoatsMap]);
  const countSoMarina = useMemo(() => realClients.filter(isClientSoMarina).length, [realClients, clientBoatsMap]);
  const countAmbas = useMemo(() => realClients.filter(isClientAmbas).length, [realClients, clientBoatsMap]);
  const countVale = useMemo(() => realClients.filter(c => isClientVale(c) && !isClientMarina(c)).length, [realClients, clientBoatsMap]);

  // ─── FILTRAGEM DE CLIENTES ───
  const filteredClients = useMemo(() => {
    const term = search.toLowerCase().trim();

    return clients.filter(c => {
      if (isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return false;
      const linked = clientBoatsMap.get(c.id) || [];

      // 1. Aba de Empresa: Marina vs Só Marina vs Ambas vs Vale vs Todas
      if (companyTab === 'MARINA' && !isClientMarina(c)) return false;
      if (companyTab === 'SO_MARINA' && !isClientSoMarina(c)) return false;
      if (companyTab === 'AMBAS' && !isClientAmbas(c)) return false;
      if (companyTab === 'VALE' && !(isClientVale(c) && !isClientMarina(c))) return false;

      // 2. Filtro por Tipo de Embarcação
      if (filterBoatType === 'lancha') {
        if (!linked.some(x => x.boat.tipo === 'lancha')) return false;
      } else if (filterBoatType === 'jet') {
        if (!linked.some(x => x.boat.tipo === 'jet')) return false;
      } else if (filterBoatType === 'sem_barco') {
        if (linked.length > 0) return false;
      }

      // 3. Filtro por Status Cadastral
      if (filterStatus === 'ativo' && c.status === 'inativo') return false;
      if (filterStatus === 'inativo' && c.status !== 'inativo') return false;

      // 4. Filtro Financeiro
      if (filterFinanceiro === 'em_dia' && c.statusFinanceiro !== 'em_dia') return false;
      if (filterFinanceiro === 'pendente_inadimplente') {
        if (c.statusFinanceiro === 'em_dia') return false;
      }

      // 5. Busca Textual Universal
      if (term) {
        const matchName = (c.nome || '').toLowerCase().includes(term);
        const matchPhone = (c.telefone || '').toLowerCase().includes(term);
        const matchCpf = (c.cpf || '').toLowerCase().includes(term);
        const matchEmail = (c.email || '').toLowerCase().includes(term);
        const matchCota = (c.cota || '').toLowerCase().includes(term);
        const matchCidade = (c.cidade || '').toLowerCase().includes(term);

        // Busca também pelas embarcações e vagas vinculadas
        const matchBoat = linked.some(item => {
          const code = getBoatCode(item.boat).toLowerCase();
          const bName = (item.boat.nome || '').toLowerCase();
          const bNumero = String(item.boat.numero || '').toLowerCase();
          const bVaga = (item.boat.vaga || '').toLowerCase();
          const bCota = (item.cota || '').toLowerCase();

          return (
            code.includes(term) ||
            bName.includes(term) ||
            bNumero.includes(term) ||
            bVaga.includes(term) ||
            bCota.includes(term)
          );
        });

        if (!matchName && !matchPhone && !matchCpf && !matchEmail && !matchCota && !matchCidade && !matchBoat) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  }, [clients, clientBoatsMap, companyTab, filterBoatType, filterStatus, filterFinanceiro, search]);

  // Estatísticas da categoria ativa
  const stats = useMemo(() => {
    const base = realClients.filter(c => {
      if (companyTab === 'MARINA') return isClientMarina(c);
      if (companyTab === 'SO_MARINA') return isClientSoMarina(c);
      if (companyTab === 'AMBAS') return isClientAmbas(c);
      if (companyTab === 'VALE') return isClientVale(c) && !isClientMarina(c);
      return true;
    });

    const total = base.length;
    const ativos = base.filter(c => c.status !== 'inativo').length;
    const inativos = total - ativos;
    const emDia = base.filter(c => c.statusFinanceiro === 'em_dia').length;

    let lanchasCount = 0;
    let jetsCount = 0;
    base.forEach(c => {
      const linked = clientBoatsMap.get(c.id) || [];
      if (linked.some(x => x.boat.tipo === 'lancha')) lanchasCount++;
      if (linked.some(x => x.boat.tipo === 'jet')) jetsCount++;
    });

    return { total, ativos, inativos, emDia, lanchasCount, jetsCount };
  }, [clients, clientBoatsMap, companyTab]);

  const clearFilters = () => {
    setSearch('');
    setFilterBoatType('all');
    setFilterStatus('all');
    setFilterFinanceiro('all');
  };

  const hasActiveFilters = search !== '' || filterBoatType !== 'all' || filterStatus !== 'all' || filterFinanceiro !== 'all';

  const formatWhatsAppUrl = (phone?: string) => {
    if (!phone) return null;
    const clean = phone.replace(/\D/g, '');
    if (clean.length < 10) return null;
    const ddi = clean.startsWith('55') ? clean : `55${clean}`;
    return `https://wa.me/${ddi}?text=${encodeURIComponent('Olá! Entramos em contato da Marina Club.')}`;
  };

  const handleSaveClient = (savedClient: Cliente) => {
    try {
      notify(`Cliente "${savedClient.nome}" salvo com sucesso.`);
      loadData();
      setIsNewClientOpen(false);
      setSelectedClientForEdit(null);
    } catch (err: any) {
      notify(err.message || 'Erro ao salvar cliente.', 'error');
    }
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
            <span className="text-xs font-semibold text-muted-foreground">Consulta de Clientes & Cotistas</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" />
            Consulta de Clientes & Cotistas
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5 font-medium">
            Consulte cadastros, contatos rápidos, cotas e a localização das vagas no pátio dos clientes da Marina e da Vale Administradora.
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
            onClick={() => {
              setSelectedClientForEdit(null);
              setIsNewClientOpen(true);
            }}
          >
            <Plus className="w-4 h-4" />
            <span>Novo Cliente</span>
          </Button>
        </div>
      </div>

      {/* ─── 2. SEPARAÇÃO PRINCIPAL ─── */}
      <div className="bg-card rounded-2xl border border-border p-2 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
        <div className="inline-flex flex-wrap p-1 bg-muted rounded-xl text-xs font-bold w-full sm:w-auto gap-1">
          <Button
            type="button"
            size="xs"
            variant={companyTab === 'MARINA' ? 'default' : 'ghost'}
            onClick={() => setCompanyTab('MARINA')}
            className="flex-1 sm:flex-initial"
          >
            <Ship className="w-3.5 h-3.5" />
            <span>Marina Club</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
              companyTab === 'MARINA' ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-background text-foreground'
            }`}>
              {countMarina}
            </span>
          </Button>

          <Button
            type="button"
            size="xs"
            variant={companyTab === 'SO_MARINA' ? 'default' : 'ghost'}
            onClick={() => setCompanyTab('SO_MARINA')}
            className={`flex-1 sm:flex-initial ${companyTab === 'SO_MARINA' ? 'bg-teal-700 hover:bg-teal-800 text-white' : ''}`}
          >
            <Anchor className="w-3.5 h-3.5" />
            <span>Só Marina</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
              companyTab === 'SO_MARINA' ? 'bg-white/20 text-white' : 'bg-background text-foreground'
            }`}>
              {countSoMarina}
            </span>
          </Button>

          <Button
            type="button"
            size="xs"
            variant={companyTab === 'AMBAS' ? 'default' : 'ghost'}
            onClick={() => setCompanyTab('AMBAS')}
            className={`flex-1 sm:flex-initial ${companyTab === 'AMBAS' ? 'bg-sky-700 hover:bg-sky-800 text-white' : ''}`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ambas</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
              companyTab === 'AMBAS' ? 'bg-white/20 text-white' : 'bg-background text-foreground'
            }`}>
              {countAmbas}
            </span>
          </Button>

          <Button
            type="button"
            size="xs"
            variant={companyTab === 'VALE' ? 'secondary' : 'ghost'}
            onClick={() => setCompanyTab('VALE')}
            className={`flex-1 sm:flex-initial ${companyTab === 'VALE' ? 'bg-card text-foreground shadow-xs border-border' : ''}`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Só Administradora</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums bg-muted text-foreground">
              {countVale}
            </span>
          </Button>

          <Button
            type="button"
            size="xs"
            variant={companyTab === 'ALL' ? 'secondary' : 'ghost'}
            onClick={() => setCompanyTab('ALL')}
            className={`flex-1 sm:flex-initial ${companyTab === 'ALL' ? 'bg-card text-foreground shadow-xs border-border' : ''}`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Todos</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums bg-muted text-foreground">
              {realClients.length}
            </span>
          </Button>
        </div>

        {/* Alternância de Visualização: Cards vs Tabela */}
        <div className="flex items-center gap-1 self-end sm:self-center bg-muted p-1 rounded-xl border border-border">
          <Button
            type="button"
            size="xs"
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            onClick={() => setViewMode('grid')}
            className={viewMode === 'grid' ? 'bg-card text-foreground shadow-xs' : ''}
            title="Visualização em grade de cards"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Cards</span>
          </Button>

          <Button
            type="button"
            size="xs"
            variant={viewMode === 'table' ? 'secondary' : 'ghost'}
            onClick={() => setViewMode('table')}
            className={viewMode === 'table' ? 'bg-card text-foreground shadow-xs' : ''}
            title="Visualização em tabela/lista"
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Tabela</span>
          </Button>
        </div>
      </div>

      {/* ─── 3. RESUMO E ESTATÍSTICAS DA ABA SELECIONADA ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard
          label="Total de Clientes"
          value={stats.total}
          sublabel={companyTab === 'MARINA' ? 'Marina Club' : companyTab === 'VALE' ? 'Vale Administradora' : 'Geral'}
          icon={<Users />}
          iconTone="info"
        />
        <KpiCard
          label="Ativos"
          value={stats.ativos}
          sublabel={`${stats.inativos} inativo(s)`}
          icon={<UserCheck />}
          iconTone="success"
        />
        <KpiCard
          label="Embarcações Vinculadas"
          value={stats.lanchasCount + stats.jetsCount}
          sublabel={`${stats.lanchasCount} lancha(s) • ${stats.jetsCount} jet(s)`}
          icon={<Ship />}
          iconTone="mx"
        />
        <KpiCard
          label="Financeiro em Dia"
          value={stats.emDia}
          sublabel="Sem pendências"
          icon={<ShieldCheck />}
          iconTone="success"
        />
      </div>

      {/* ─── 4. BARRA DE BUSCA E FILTROS RÁPIDOS ─── */}
      <div className="bg-card p-3.5 rounded-2xl border border-border shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          {/* Campo de Busca Universal */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por cliente, CPF, telefone, código do barco (ex: M16), cota ou vaga..."
              className="pl-9 pr-8 text-xs font-medium bg-muted/40 focus-visible:bg-card"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filtro por Tipo de Embarcação */}
          <Select value={filterBoatType} onValueChange={(v) => setFilterBoatType(v as any)}>
            <SelectTrigger className="md:w-48 bg-muted/40">
              <SelectValue placeholder="Todas Embarcações" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas Embarcações</SelectItem>
              <SelectItem value="lancha">Apenas Lanchas</SelectItem>
              <SelectItem value="jet">Apenas Jet Ski</SelectItem>
              <SelectItem value="sem_barco">Sem Embarcação</SelectItem>
            </SelectContent>
          </Select>

          {/* Filtro por Status Cadastral */}
          <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as any)}>
            <SelectTrigger className="md:w-44 bg-muted/40">
              <SelectValue placeholder="Todos Cadastros" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos Cadastros</SelectItem>
              <SelectItem value="ativo">Apenas Ativos</SelectItem>
              <SelectItem value="inativo">Inativos</SelectItem>
            </SelectContent>
          </Select>

          {/* Filtro Financeiro */}
          <Select value={filterFinanceiro} onValueChange={(v) => setFilterFinanceiro(v as any)}>
            <SelectTrigger className="md:w-52 bg-muted/40">
              <SelectValue placeholder="Todos Financeiros" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos Financeiros</SelectItem>
              <SelectItem value="em_dia">Em Dia</SelectItem>
              <SelectItem value="pendente_inadimplente">Pendente / Inadimplente</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearFilters}
              className="bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 dark:hover:bg-rose-500/25"
              title="Limpar todos os filtros"
            >
              <X className="w-3.5 h-3.5" />
              <span>Limpar</span>
            </Button>
          )}
        </div>
      </div>

      {/* ─── 5. LISTAGEM DE CLIENTES: CARDS OU TABELA ─── */}
      {isLoading ? (
        <div className="bg-card rounded-2xl border border-border p-12 text-center shadow-xs">
          <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-bold text-muted-foreground">Carregando lista de clientes da marina...</p>
        </div>
      ) : filteredClients.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="Nenhum cliente encontrado"
          description={
            hasActiveFilters
              ? 'Nenhum cliente corresponde aos filtros selecionados. Tente ajustar a busca.'
              : companyTab === 'MARINA'
              ? 'Não há clientes cadastrados vinculados à Marina Club no momento.'
              : companyTab === 'VALE'
              ? 'Não há clientes cadastrados vinculados à Vale Administradora no momento.'
              : 'Nenhum cliente cadastrado no sistema.'
          }
          action={
            hasActiveFilters ? (
              <Button type="button" variant="secondary" size="sm" onClick={clearFilters}>
                Limpar Filtros
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        /* ─── VISÃO 1: GRADE DE CARDS ─── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredClients.map(client => {
            const linked = clientBoatsMap.get(client.id) || [];
            const waUrl = formatWhatsAppUrl(client.telefone);
            const isMarina = isClientMarina(client);
            const isVale = isClientVale(client);

            return (
              <div
                key={client.id}
                className="bg-card rounded-2xl border border-border shadow-xs hover:shadow-md transition-all p-5 flex flex-col justify-between group space-y-4"
              >
                {/* Topo do Card: Avatar, Nome e Badges */}
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 font-black text-sm flex items-center justify-center shrink-0 border border-sky-200/70 dark:border-sky-500/30 shadow-xs">
                        {(client.nome || 'CL').substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-sm text-foreground truncate leading-snug group-hover:text-primary transition-colors">
                          {client.nome}
                        </h3>
                        {client.cpf && (
                          <span className="text-[11px] text-muted-foreground font-medium block">
                            CPF: {client.cpf}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Status Ativo/Inativo */}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 border ${
                        client.status === 'inativo'
                          ? 'bg-muted text-muted-foreground border-border'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      }`}
                    >
                      {client.status === 'inativo' ? 'Inativo' : 'Ativo'}
                    </span>
                  </div>

                  {/* Badges de Empresa (Marina vs Vale) */}
                  <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                    {isMarina && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 flex items-center gap-1">
                        <Ship className="w-3 h-3" />
                        Marina Club
                      </span>
                    )}

                    {isVale && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 flex items-center gap-1">
                        <Building2 className="w-3 h-3" />
                        Vale Administradora
                      </span>
                    )}

                    {client.statusFinanceiro && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                          client.statusFinanceiro === 'em_dia'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : client.statusFinanceiro === 'inadimplente'
                            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        }`}
                      >
                        {client.statusFinanceiro === 'em_dia'
                          ? 'Financeiro Em Dia'
                          : client.statusFinanceiro === 'inadimplente'
                          ? 'Inadimplente'
                          : 'Pendente'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Embarcações & Vagas Vinculadas */}
                <div className="bg-muted/40 rounded-xl p-3 border border-border space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">
                    <span className="flex items-center gap-1">
                      <Anchor className="w-3 h-3" />
                      Embarcações & Vagas ({linked.length})
                    </span>
                  </div>

                  {linked.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground italic">Nenhuma embarcação vinculada.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5 custom-scrollbar">
                      {linked.map((item, idx) => {
                        const code = getBoatCode(item.boat);
                        const isJet = item.boat.tipo === 'jet';
                        const bEmps = Array.isArray(item.boat.empresas) && item.boat.empresas.length > 0 ? item.boat.empresas : ['VALE'];
                        const isBoatMarinaOnly = bEmps.includes('MARINA') && !bEmps.includes('VALE');
                        const blockInfo =
                          boatBlocks.byBoatClient[`${item.boat.id}::${client.id}`] ||
                          (isBoatMarinaOnly ? boatBlocks.byBoatId[item.boat.id] : null) ||
                          (boatBlocks.byBoatId[item.boat.id]?.isBoatWideBlock ? boatBlocks.byBoatId[item.boat.id] : null);

                        return (
                          <div
                            key={idx}
                            className={`p-2 rounded-lg border flex items-center justify-between gap-2 shadow-2xs ${
                              blockInfo?.blocked
                                ? 'bg-rose-50/70 border-rose-200 dark:bg-rose-500/15 dark:border-rose-500/30'
                                : 'bg-card border-border'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 bg-primary text-primary-foreground rounded text-[10px] font-black shrink-0">
                                {code}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-foreground truncate">
                                    {formatBoatName(item.boat.nome)}
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 border ${
                                    isBoatMarinaOnly
                                      ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30'
                                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                  }`}>
                                    {isBoatMarinaOnly ? 'Particular • Marina' : 'Cota • Vale'}
                                  </span>
                                </div>
                                <span className="text-[10px] text-muted-foreground font-medium block">
                                  {item.cota ? `Cota: ${item.cota}` : (isJet ? 'Jet Ski' : 'Lancha')}
                                  {blockInfo?.blocked && (
                                    <span className="text-rose-600 dark:text-rose-400 font-bold ml-1.5">
                                      • Cliente bloqueado
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>

                            {/* Vaga da Marina */}
                            <div className="text-right shrink-0">
                              <span className="text-[9px] font-bold text-muted-foreground uppercase block">Vaga</span>
                              <span className={`text-[11px] font-extrabold flex items-center gap-1 ${
                                item.boat.vaga ? 'text-sky-700 dark:text-sky-400' : 'text-muted-foreground italic'
                              }`}>
                                <MapPin className="w-3 h-3 shrink-0" />
                                {item.boat.vaga || 'S/ vaga'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Contatos Rápidos e Localização */}
                <div className="space-y-1 text-xs">
                  {client.telefone && (
                    <div className="flex items-center justify-between gap-2 py-0.5">
                      <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5" />
                        {client.telefone}
                      </span>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 font-bold text-[10px] inline-flex items-center gap-1 transition-colors"
                          title="Conversar no WhatsApp"
                        >
                          <MessageCircle className="w-3 h-3" />
                          WhatsApp
                        </a>
                      )}
                    </div>
                  )}

                  {client.email && (
                    <div className="text-muted-foreground font-medium flex items-center gap-1.5 truncate py-0.5">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <a href={`mailto:${client.email}`} className="truncate hover:text-primary transition-colors">
                        {client.email}
                      </a>
                    </div>
                  )}

                  {client.cidade && (
                    <div className="text-muted-foreground text-[11px] font-medium flex items-center gap-1.5 py-0.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{client.cidade}{client.estado ? ` - ${client.estado}` : ''}</span>
                    </div>
                  )}
                </div>

                {/* Botões de Ação na Base */}
                <div className="pt-2 border-t border-border flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setSelectedClientForProfile(client)}
                    className="flex-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver Ficha</span>
                  </Button>

                  {isClientMarina(client) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedClientForEdit(client);
                        setIsNewClientOpen(true);
                      }}
                      title="Editar dados cadastrais"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </Button>
                  ) : (
                    <div
                      className="h-8 px-2.5 rounded-lg bg-muted border border-border text-muted-foreground text-[11px] font-medium flex items-center justify-center gap-1 cursor-not-allowed"
                      title="Clientes exclusivos da Vale Administradora não podem ser alterados na Marina"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Vale</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ─── VISÃO 2: TABELA COMPACTA ─── */
        <div className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <Table className="text-xs font-sans">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50 border-border text-muted-foreground font-bold uppercase text-[10px] tracking-wider">
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Cliente / Cotista</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Empresa</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Embarcações & Vagas</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Contatos</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Cidade / UF</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Situação</TableHead>
                  <TableHead className="py-3.5 px-4 h-auto text-[10px] font-bold text-muted-foreground uppercase tracking-wider text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-medium">
                {filteredClients.map(client => {
                  const linked = clientBoatsMap.get(client.id) || [];
                  const waUrl = formatWhatsAppUrl(client.telefone);
                  const isMarina = isClientMarina(client);
                  const isVale = isClientVale(client);

                  return (
                    <TableRow key={client.id} className="hover:bg-muted/40 border-border/70">
                      {/* Cliente */}
                      <TableCell className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 font-black flex items-center justify-center shrink-0 border border-sky-200/60 dark:border-sky-500/30">
                            {(client.nome || 'CL').substring(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-extrabold text-foreground block">{client.nome}</span>
                            {client.cpf && (
                              <span className="text-[10px] text-muted-foreground font-medium block">
                                CPF: {client.cpf}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Empresa */}
                      <TableCell className="py-3 px-4">
                        <div className="flex flex-col gap-1">
                          {isMarina && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 flex items-center gap-1 w-fit">
                              <Ship className="w-3 h-3" />
                              Marina Club
                            </span>
                          )}
                          {isVale && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 flex items-center gap-1 w-fit">
                              <Building2 className="w-3 h-3" />
                              Vale Adm.
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Embarcações & Vagas */}
                      <TableCell className="py-3 px-4">
                        <div className="flex flex-wrap gap-1.5 max-w-sm">
                          {linked.length === 0 ? (
                            <span className="text-muted-foreground italic text-[11px]">Nenhuma embarcação</span>
                          ) : (
                            linked.map((item, idx) => {
                              const code = getBoatCode(item.boat);
                              return (
                                <span
                                  key={idx}
                                  className="px-2 py-1 bg-muted border border-border text-foreground rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
                                  title={`${item.boat.nome} - Vaga: ${item.boat.vaga || 'Não informada'}`}
                                >
                                  <span className="px-1 py-0.5 bg-primary text-primary-foreground rounded text-[9px] font-black">
                                    {code}
                                  </span>
                                  {item.cota && <span>{item.cota}</span>}
                                  {item.boat.vaga && (
                                    <span className="text-sky-700 dark:text-sky-400 font-extrabold flex items-center gap-0.5">
                                      <MapPin className="w-2.5 h-2.5" />
                                      {item.boat.vaga}
                                    </span>
                                  )}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </TableCell>

                      {/* Contatos */}
                      <TableCell className="py-3 px-4">
                        <div className="space-y-1">
                          {client.telefone ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-foreground">{client.telefone}</span>
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 rounded bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                                  title="WhatsApp"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground italic">Sem telefone</span>
                          )}
                          {client.email && (
                            <span className="text-[11px] text-muted-foreground block truncate max-w-[180px]">
                              {client.email}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Cidade / UF */}
                      <TableCell className="py-3 px-4 text-muted-foreground">
                        {client.cidade ? `${client.cidade}${client.estado ? `/${client.estado}` : ''}` : '--'}
                      </TableCell>

                      {/* Situação */}
                      <TableCell className="py-3 px-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold w-fit border ${
                              client.status === 'inativo'
                                ? 'bg-muted text-muted-foreground border-border'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            }`}
                          >
                            {client.status === 'inativo' ? 'Inativo' : 'Ativo'}
                          </span>

                          {client.statusFinanceiro && (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold w-fit border ${
                                client.statusFinanceiro === 'em_dia'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
                                  : client.statusFinanceiro === 'inadimplente'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                  : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                              }`}
                            >
                              {client.statusFinanceiro === 'em_dia'
                                ? 'Em Dia'
                                : client.statusFinanceiro === 'inadimplente'
                                ? 'Inadimplente'
                                : 'Pendente'}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Ações */}
                      <TableCell className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            onClick={() => setSelectedClientForProfile(client)}
                            title="Visualizar ficha completa do cotista"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Ficha</span>
                          </Button>

                          {isClientMarina(client) ? (
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => {
                                setSelectedClientForEdit(client);
                                setIsNewClientOpen(true);
                              }}
                              title="Editar cadastro"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                          ) : (
                            <span
                              className="p-1.5 text-muted-foreground inline-flex items-center justify-center cursor-not-allowed"
                              title="Clientes exclusivos da Vale Administradora não podem ser alterados na Marina"
                            >
                              <Lock className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ─── MODAL 1: FICHA COMPLETA DO CLIENTE (PERFIL, VEÍCULOS, DOCUMENTOS) ─── */}
      {selectedClientForProfile && (
        <ClientProfileModal
          client={selectedClientForProfile}
          boats={boats}
          onClose={() => setSelectedClientForProfile(null)}
        />
      )}

      {/* ─── MODAL 2: CADASTRO / EDIÇÃO DE CLIENTE (RESTRITO À MARINA) ─── */}
      {isNewClientOpen && (
        <ClientModal
          isOpen={isNewClientOpen}
          onClose={() => {
            setIsNewClientOpen(false);
            setSelectedClientForEdit(null);
          }}
          onSave={handleSaveClient}
          editingClient={selectedClientForEdit}
          boats={boats}
          lockEmpresa="MARINA"
          userRole="marina_gerente"
          defaultEmpresas={MARINA_DEFAULT_EMPRESAS}
        />
      )}

    </div>
  );
}
