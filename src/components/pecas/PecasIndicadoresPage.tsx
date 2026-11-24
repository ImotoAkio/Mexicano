import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  TrendingUp,
  RefreshCw,
  FileDown,
  FileSpreadsheet,
  Clock,
  CheckCircle,
  AlertTriangle,
  Wrench,
  DollarSign,
  Ship,
  Building2,
  Filter,
  ArrowUpDown,
  ChevronRight,
  ShieldCheck,
  Calendar,
  FileText,
  Printer,
  RotateCcw,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Chamado,
  Embarcacao,
  Fornecedor,
  Manutencao,
  ModalidadeCobrancaOS,
  OrigemServicoOS,
} from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import { getDeadlineInfo, getStageAgeDays, formatDateBR } from '../../utils/maintenanceUtils';
import {
  buildBoatConsolidatedDossier,
  buildBoatRanking,
  buildMonthlyTrend,
  buildOriginBreakdown,
  buildSupplierPerformance,
  computeMaintenanceKPIs,
  filterMaintenanceRecords,
  getTodayLocalIso,
  resolveSupplierIdentity,
} from '../../utils/maintenanceAnalytics';
import {
  exportMaintenanceExcel,
  generateBoatDossierPDF,
  generateMaintenanceExecutivePDF,
} from '../../utils/maintenanceReports';
import {
  boatDB,
  chamadoDB,
  fornecedorDB,
  getAdminToken,
  maintenanceDB,
  syncWithRemote,
} from '../../db';
import UserAvatarMenu from '../header/UserAvatarMenu';

type SubTabId = 'visao_geral' | 'fornecedores' | 'frota_historico';
type PeriodPreset = 'all' | '30d' | '90d' | 'year' | 'custom';
type SupplierSortKey = 'totalOS' | 'custoReal' | 'avgExecDays' | 'onTimeRate';

interface PecasIndicadoresPageProps {
  onNavigateToOS?: (osId?: string) => void;
}

const formatBRL = (value: number | null | undefined): string =>
  (Number(value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatDays = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : `${value.toFixed(1)}d`;

const formatPct = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : `${value.toFixed(1)}%`;

function addDaysYmd(baseYmd: string, delta: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function getStatusBadgeInfo(status: string): { label: string; cls: string } {
  const map: Record<string, { label: string; cls: string }> = {
    pendente: { label: 'Pendente', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    em_analise: { label: 'Em Análise', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    aguardando_orcamento: { label: 'Aguard. Orç.', cls: 'bg-slate-100 text-slate-800 border-slate-200' },
    aguardando_aprovacao: { label: 'Aguard. Aprov.', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    aguardando_peca: { label: 'Aguard. Peça', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    em_execucao: { label: 'Em Execução', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    concluido: { label: 'Concluído', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    reprovado: { label: 'Reprovado', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  };
  return map[status] || { label: status.replace('_', ' '), cls: 'bg-slate-100 text-slate-700 border-slate-200' };
}

export default function PecasIndicadoresPage({ onNavigateToOS }: PecasIndicadoresPageProps) {
  const [manutencoes, setManutencoes] = useState<Manutencao[]>([]);
  const [chamados, setChamados] = useState<Chamado[]>([]);
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [subTab, setSubTab] = useState<SubTabId>('visao_geral');
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [embarcacaoId, setEmbarcacaoId] = useState<string>('todas');
  const [fornecedorKey, setFornecedorKey] = useState<string>('todos');
  const [origem, setOrigem] = useState<'todas' | OrigemServicoOS>('todas');
  const [modalidade, setModalidade] = useState<'todas' | ModalidadeCobrancaOS>('todas');

  const [supplierSortKey, setSupplierSortKey] = useState<SupplierSortKey>('totalOS');
  const [supplierSortDesc, setSupplierSortDesc] = useState<boolean>(true);
  const [selectedBoatId, setSelectedBoatId] = useState<string>('');

  const loadData = useCallback(() => {
    setManutencoes(maintenanceDB.getAll());
    setChamados(chamadoDB.getAll());
    setEmbarcacoes(boatDB.getAll());
    setFornecedores(fornecedorDB.getAll());
  }, []);

  const fetchFornecedoresApi = useCallback(async () => {
    try {
      const token = getAdminToken();
      const res = await fetch('/api/financeiro/fornecedores', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          setFornecedores(list);
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadData();
    fetchFornecedoresApi();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData, fetchFornecedoresApi]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await syncWithRemote(true);
      await fetchFornecedoresApi();
      loadData();
    } finally {
      setIsSyncing(false);
    }
  };

  const applyPeriodPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    const today = getTodayLocalIso();
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === '30d') {
      setStartDate(addDaysYmd(today, -30));
      setEndDate(today);
    } else if (preset === '90d') {
      setStartDate(addDaysYmd(today, -90));
      setEndDate(today);
    } else if (preset === 'year') {
      setStartDate(`${today.slice(0, 4)}-01-01`);
      setEndDate(today);
    }
  };

  const handleResetFilters = () => {
    applyPeriodPreset('all');
    setEmbarcacaoId('todas');
    setFornecedorKey('todos');
    setOrigem('todas');
    setModalidade('todas');
  };

  const hasActiveFilters =
    periodPreset !== 'all' ||
    embarcacaoId !== 'todas' ||
    fornecedorKey !== 'todos' ||
    origem !== 'todas' ||
    modalidade !== 'todas';

  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of fornecedores) {
      map.set(f.id, f.nomeFantasia || f.razaoSocial || f.id);
    }
    const fornMap = new Map(fornecedores.map(f => [f.id, f]));
    for (const os of manutencoes) {
      const sup = resolveSupplierIdentity(os, fornMap);
      if (sup.key !== '__sem_oficina__' && !map.has(sup.key)) {
        map.set(sup.key, sup.nome);
      }
    }
    return Array.from(map.entries())
      .map(([key, nome]) => ({ key, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [fornecedores, manutencoes]);

  const sortedBoats = useMemo(
    () => [...embarcacoes].sort((a, b) => getBoatCode(a).localeCompare(getBoatCode(b), 'pt-BR')),
    [embarcacoes]
  );

  const filtered = useMemo(
    () =>
      filterMaintenanceRecords(manutencoes, chamados, {
        startDate,
        endDate,
        embarcacaoId,
        fornecedorKey,
        origem,
        modalidade,
      }),
    [manutencoes, chamados, startDate, endDate, embarcacaoId, fornecedorKey, origem, modalidade]
  );

  const kpis = useMemo(
    () => computeMaintenanceKPIs(filtered.manutencoes, filtered.chamados),
    [filtered.manutencoes, filtered.chamados]
  );

  const monthlyTrend = useMemo(
    () => buildMonthlyTrend(filtered.manutencoes, 12),
    [filtered.manutencoes]
  );

  const originBreakdown = useMemo(
    () => buildOriginBreakdown(filtered.manutencoes),
    [filtered.manutencoes]
  );

  const boatRanking = useMemo(
    () => buildBoatRanking(filtered.manutencoes, filtered.chamados, embarcacoes),
    [filtered.manutencoes, filtered.chamados, embarcacoes]
  );

  const suppliers = useMemo(() => {
    const base = buildSupplierPerformance(filtered.manutencoes, fornecedores);
    return [...base].sort((a, b) => {
      const valA = a[supplierSortKey] ?? (supplierSortDesc ? -1 : Number.MAX_SAFE_INTEGER);
      const valB = b[supplierSortKey] ?? (supplierSortDesc ? -1 : Number.MAX_SAFE_INTEGER);
      if (valA === valB) return a.nome.localeCompare(b.nome, 'pt-BR');
      return supplierSortDesc ? Number(valB) - Number(valA) : Number(valA) - Number(valB);
    });
  }, [filtered.manutencoes, fornecedores, supplierSortKey, supplierSortDesc]);

  const attentionQueue = useMemo(() => {
    const open = filtered.manutencoes.filter(
      m => m.status !== 'concluido' && m.status !== 'reprovado'
    );
    const weight: Record<string, number> = {
      overdue: 0,
      today: 1,
      soon: 2,
      ok: 3,
      none: 4,
    };
    return [...open]
      .sort((a, b) => {
        const dlA = getDeadlineInfo(a.prazoEntrega || a.previsaoTermino, a.status);
        const dlB = getDeadlineInfo(b.prazoEntrega || b.previsaoTermino, b.status);
        if (weight[dlA.status] !== weight[dlB.status]) {
          return weight[dlA.status] - weight[dlB.status];
        }
        return getStageAgeDays(b) - getStageAgeDays(a);
      })
      .slice(0, 12);
  }, [filtered.manutencoes]);

  const effectiveSelectedBoatId = useMemo(() => {
    if (selectedBoatId && embarcacoes.some(b => b.id === selectedBoatId)) {
      return selectedBoatId;
    }
    return boatRanking[0]?.embarcacaoId || sortedBoats[0]?.id || '';
  }, [selectedBoatId, embarcacoes, boatRanking, sortedBoats]);

  const boatDossier = useMemo(() => {
    if (!effectiveSelectedBoatId) return null;
    return buildBoatConsolidatedDossier(
      effectiveSelectedBoatId,
      filtered.manutencoes,
      filtered.chamados,
      embarcacoes,
      fornecedores
    );
  }, [effectiveSelectedBoatId, filtered.manutencoes, filtered.chamados, embarcacoes, fornecedores]);

  const periodLabel = useMemo(() => {
    if (!startDate && !endDate) return 'Todo o histórico';
    return `${startDate ? formatDateBR(startDate) : 'Início'} até ${endDate ? formatDateBR(endDate) : 'Hoje'}`;
  }, [startDate, endDate]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (embarcacaoId !== 'todas') {
      const b = embarcacoes.find(item => item.id === embarcacaoId);
      parts.push(`Barco: ${b ? getBoatCode(b) : embarcacaoId}`);
    }
    if (fornecedorKey !== 'todos') {
      const opt = supplierOptions.find(o => o.key === fornecedorKey);
      parts.push(`Oficina: ${opt?.nome || fornecedorKey}`);
    }
    if (origem !== 'todas') parts.push(`Origem: ${origem}`);
    if (modalidade !== 'todas') parts.push(`Modalidade: ${modalidade}`);
    return parts.length > 0 ? parts.join(' • ') : 'Toda a frota e oficinas';
  }, [embarcacaoId, embarcacoes, fornecedorKey, supplierOptions, origem, modalidade]);

  const handleToggleSupplierSort = (key: SupplierSortKey) => {
    if (supplierSortKey === key) {
      setSupplierSortDesc(prev => !prev);
    } else {
      setSupplierSortKey(key);
      setSupplierSortDesc(key !== 'avgExecDays');
    }
  };

  const fornMap = useMemo(() => new Map(fornecedores.map(f => [f.id, f])), [fornecedores]);

  return (
    <div className="min-h-full bg-slate-50/70 pb-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* ── Header ── */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <nav className="text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
              <span>Peças & Serviços</span>
              <span>/</span>
              <span className="text-slate-800 font-semibold">Indicadores & Relatórios</span>
            </nav>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-slate-700" />
              Indicadores, SLA & Histórico da Frota
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Prazos médios por etapa, margem operacional, desempenho de oficinas e dossiê consolidado por embarcação.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() =>
                generateMaintenanceExecutivePDF({
                  periodLabel,
                  filterSummary,
                  kpis,
                  boatRanking,
                  suppliers,
                  manutencoes: filtered.manutencoes,
                  embarcacoes,
                  fornecedores,
                })
              }
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF Gerencial</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportMaintenanceExcel({
                  manutencoes: filtered.manutencoes,
                  chamados: filtered.chamados,
                  boatRanking,
                  suppliers,
                  embarcacoes,
                  fornecedores,
                })
              }
              className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleSync}
              disabled={isSyncing}
              className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Sincronizar com o banco"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>

            <UserAvatarMenu />
          </div>
        </header>

        {/* ── Filter Bar ── */}
        <section className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mr-1">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                Período:
              </span>
              {([
                { id: '30d', label: '30 dias' },
                { id: '90d', label: '90 dias' },
                { id: 'year', label: 'Este ano' },
                { id: 'all', label: 'Tudo' },
                { id: 'custom', label: 'Personalizado' },
              ] as { id: PeriodPreset; label: string }[]).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPeriodPreset(p.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    periodPreset === p.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Limpar filtros
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Data inicial</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPeriodPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Data final</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPeriodPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Embarcação</label>
              <select
                value={embarcacaoId}
                onChange={(e) => setEmbarcacaoId(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="todas">Todas as embarcações</option>
                {sortedBoats.map(b => (
                  <option key={b.id} value={b.id}>
                    {getBoatCode(b)} — {b.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Oficina / Fornecedor</label>
              <select
                value={fornecedorKey}
                onChange={(e) => setFornecedorKey(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="todos">Todas as oficinas</option>
                {supplierOptions.map(o => (
                  <option key={o.key} value={o.key}>{o.nome}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Origem</label>
              <select
                value={origem}
                onChange={(e) => setOrigem(e.target.value as any)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="todas">Todas as origens</option>
                <option value="chamado">Chamados</option>
                <option value="revisao_periodica">Revisão periódica</option>
                <option value="achado_revisao">Achado / serviço extra</option>
                <option value="avulso">OS direta / avulsa</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Modalidade de cobrança</label>
              <select
                value={modalidade}
                onChange={(e) => setModalidade(e.target.value as any)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value="todas">Todas as modalidades</option>
                <option value="rateio_cotistas">Rateio entre cotistas</option>
                <option value="dano_individual">Dano individual</option>
                <option value="garantia_sem_custo">Garantia / sem custo</option>
              </select>
            </div>
          </div>
        </section>

        {/* ── Sub-Tab Selector ── */}
        <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto subtle-scrollbar">
          {([
            { id: 'visao_geral', label: 'Visão Geral & SLA', icon: TrendingUp },
            { id: 'fornecedores', label: `Oficinas & Fornecedores (${suppliers.length})`, icon: Building2 },
            { id: 'frota_historico', label: `Frota & Dossiê Consolidado (${boatRanking.length})`, icon: Ship },
          ] as { id: SubTabId; label: string; icon: React.ElementType }[]).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-slate-900 text-slate-900 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* SUB-TAB 1: VISÃO GERAL & SLA                                          */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {subTab === 'visao_geral' && (
          <div className="space-y-6">
            {/* 6 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">O.S. no Período</span>
                  <Wrench className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900">{kpis.totalOS}</div>
                <p className="text-[11px] text-slate-500">
                  {kpis.concludedOS} concl. • {kpis.openOS} abertas •{' '}
                  <span className={kpis.overdueOS > 0 ? 'text-rose-600 font-semibold' : ''}>
                    {kpis.overdueOS} atraso
                  </span>
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">SLA Orçam. & Aprov.</span>
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900">
                  {formatDays(kpis.avgDaysOrcamento)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Aprovação média: <span className="font-semibold text-slate-700">{formatDays(kpis.avgDaysAprovacao)}</span>
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">SLA Execução</span>
                  <CheckCircle className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900">
                  {formatDays(kpis.avgDaysExecucao)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Pontualidade: <span className="font-semibold text-slate-700">{formatPct(kpis.onTimeRate)}</span>
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">Custo Real (Concl.)</span>
                  <DollarSign className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-xl font-bold font-mono text-slate-900 truncate">
                  {formatBRL(kpis.custoRealConcluido)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Ciclo médio total: <span className="font-semibold text-slate-700">{formatDays(kpis.avgDaysTotal)}</span>
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">Repasse aos Sócios</span>
                  <DollarSign className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="text-xl font-bold font-mono text-slate-900 truncate">
                  {formatBRL(kpis.valorRepassadoConcluido)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Em aberto: <span className="font-semibold text-slate-700">{formatBRL(kpis.valorEmAberto)}</span>
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium">Margem do Setor</span>
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                </div>
                <div className={`text-xl font-bold font-mono truncate ${kpis.margemConcluida >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {formatBRL(kpis.margemConcluida)}
                </div>
                <p className="text-[11px] text-slate-500">
                  Markup médio: <span className="font-semibold text-slate-700">{kpis.margemPercentual.toFixed(1)}%</span>
                </p>
              </div>
            </div>

            {/* Chart + Governance Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Evolução Mensal: Custo Real vs. Repasse vs. Margem
                    </h3>
                    <p className="text-xs text-slate-500">
                      Ordens de serviço não reprovadas agrupadas por mês de referência.
                    </p>
                  </div>
                </div>

                {monthlyTrend.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-slate-400">
                    Nenhuma O.S. encontrada para montar o gráfico mensal neste filtro.
                  </div>
                ) : (
                  <div className="w-full h-72 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                        <RechartsTooltip
                          formatter={(val: any) => formatBRL(Number(val))}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="custoReal" name="Custo Real" fill="#64748b" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="valorRepassado" name="Repassado" fill="#0f172a" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="margem" name="Margem" fill="#10b981" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Origem & Governança</h3>
                  <p className="text-xs text-slate-500">Distribuição por origem, aprovação e bloqueio da frota.</p>
                </div>

                <div className="space-y-3">
                  {originBreakdown.map((item) => (
                    <div key={item.origem} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 truncate pr-2">{item.label}</span>
                        <span className="font-mono text-slate-900 font-semibold whitespace-nowrap">
                          {item.count} ({item.percentage}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full"
                          style={{ width: `${Math.min(100, item.percentage)}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-slate-400 text-right font-mono">
                        {formatBRL(item.valorRepassado)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="text-[10px] text-slate-500 block">Taxa de aprovação</span>
                    <span className="font-mono font-bold text-slate-900 text-sm">
                      {formatPct(kpis.taxaAprovacao)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="text-[10px] text-slate-500 block">Frota bloqueada</span>
                    <span className="font-mono font-bold text-slate-900 text-sm">
                      {kpis.totalBoatDowntimeDays}d
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="text-[10px] text-slate-500 block">Danos individuais</span>
                    <span className="font-mono font-bold text-slate-900 text-xs">
                      {kpis.danoIndividualCount} O.S. • {formatBRL(kpis.valorDanoIndividual)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="text-[10px] text-slate-500 block">Chamados em aberto</span>
                    <span className="font-mono font-bold text-slate-900 text-sm">
                      {kpis.openChamados} / {kpis.totalChamados}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Attention Queue */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Fila de Atenção Operacional (Atrasadas / Mais Antigas em Aberto)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Clique em uma Ordem de Serviço para abri-la diretamente no Painel de Manutenções.
                  </p>
                </div>
              </div>

              {attentionQueue.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Nenhuma O.S. em aberto neste recorte.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
                  {attentionQueue.map((os) => {
                    const boat = embarcacoes.find(b => b.id === os.embarcacaoId);
                    const dl = getDeadlineInfo(os.prazoEntrega || os.previsaoTermino, os.status);
                    const ageDays = getStageAgeDays(os);
                    const stBadge = getStatusBadgeInfo(os.status);
                    const sup = resolveSupplierIdentity(os, fornMap);

                    return (
                      <button
                        key={os.id}
                        type="button"
                        onClick={() => onNavigateToOS && onNavigateToOS(os.id)}
                        className="w-full text-left p-3 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap text-xs">
                            <span className="font-mono font-semibold text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                              {boat ? getBoatCode(boat) : os.embarcacaoId}
                            </span>
                            <span className="font-mono text-slate-500 text-[11px]">
                              {os.codigoOS || os.id.slice(0, 8)}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">
                              {os.tituloChamado || os.titulo || 'Serviço de Manutenção'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                            <span>Oficina: {sup.nome}</span>
                            <span>•</span>
                            <span>{ageDays}d em aberto</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {dl.status !== 'none' && (
                            <span className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                              dl.status === 'overdue'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : dl.status === 'today' || dl.status === 'soon'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}>
                              {dl.label}
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded text-[11px] font-medium border ${stBadge.cls}`}>
                            {stBadge.label}
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* SUB-TAB 2: OFICINAS & FORNECEDORES                                    */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {subTab === 'fornecedores' && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Desempenho por Oficina / Fornecedor</h3>
                <p className="text-xs text-slate-500">
                  Volume de O.S., pontualidade no prazo combinado, tempo médio de execução e custos.
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                <span className="text-slate-500 font-medium mr-1 flex items-center gap-1">
                  <Filter className="w-3 h-3" /> Ordenar:
                </span>
                {([
                  { key: 'totalOS', label: 'Volume O.S.' },
                  { key: 'custoReal', label: 'Custo Real' },
                  { key: 'avgExecDays', label: 'Prazo Médio' },
                  { key: 'onTimeRate', label: 'Pontualidade' },
                ] as { key: SupplierSortKey; label: string }[]).map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => handleToggleSupplierSort(col.key)}
                    className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 cursor-pointer border text-[11px] ${
                      supplierSortKey === col.key
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {col.label}
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                ))}
              </div>
            </div>

            {suppliers.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-400">
                Nenhum dado de fornecedor encontrado nos filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Fornecedor / Oficina</th>
                      <th className="px-3 py-2.5 text-center">O.S. (Tot / Ab / Conc)</th>
                      <th className="px-3 py-2.5 text-center">Em Atraso</th>
                      <th className="px-3 py-2.5 text-center">Prazo Médio</th>
                      <th className="px-3 py-2.5 text-center">Pontualidade</th>
                      <th className="px-3 py-2.5 text-right">Custo Real</th>
                      <th className="px-3 py-2.5 text-right">Repassado</th>
                      <th className="px-4 py-2.5 text-right">Margem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suppliers.map((sup) => (
                      <tr key={sup.key} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3 font-semibold text-slate-900">{sup.nome}</td>
                        <td className="px-3 py-3 text-center font-mono">
                          {sup.totalOS} ({sup.openOS} / {sup.concludedOS})
                        </td>
                        <td className="px-3 py-3 text-center">
                          {sup.overdueOpenCount > 0 ? (
                            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-mono font-semibold">
                              {sup.overdueOpenCount}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono">0</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center font-mono text-slate-700">
                          {formatDays(sup.avgExecDays)}
                        </td>
                        <td className="px-3 py-3 text-center font-mono">
                          <span className={
                            sup.onTimeRate !== null && sup.onTimeRate >= 80
                              ? 'text-emerald-700 font-semibold'
                              : sup.onTimeRate !== null && sup.onTimeRate < 60
                              ? 'text-rose-700 font-semibold'
                              : 'text-slate-700'
                          }>
                            {formatPct(sup.onTimeRate)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-700">{formatBRL(sup.custoReal)}</td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900">{formatBRL(sup.valorRepassado)}</td>
                        <td className={`px-4 py-3 text-right font-mono font-semibold ${sup.margem >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatBRL(sup.margem)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* SUB-TAB 3: FROTA & DOSSIÊ CONSOLIDADO                                 */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {subTab === 'frota_historico' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Boat Ranking */}
            <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Ranking de Embarcações</h3>
                <p className="text-xs text-slate-500">
                  Selecione uma embarcação para visualizar e exportar o histórico consolidado.
                </p>
              </div>

              {boatRanking.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Nenhuma embarcação possui O.S. ou chamados neste filtro.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-[600px] overflow-y-auto subtle-scrollbar">
                  {boatRanking.map((b) => {
                    const selected = b.embarcacaoId === effectiveSelectedBoatId;
                    return (
                      <button
                        key={b.embarcacaoId}
                        type="button"
                        onClick={() => setSelectedBoatId(b.embarcacaoId)}
                        className={`w-full text-left p-3 transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          selected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                              selected ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-900'
                            }`}>
                              {b.boatCode}
                            </span>
                            <span className="text-xs font-semibold truncate">{b.boatName}</span>
                          </div>
                          <div className={`text-[11px] flex items-center gap-2 ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                            <span>{b.totalOS} O.S. ({b.concludedOS} concl. / {b.openOS} ab.)</span>
                            <span>•</span>
                            <span>{b.downtimeDays}d bloq.</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-xs font-bold">{formatBRL(b.valorRepassado)}</div>
                          <div className={`text-[10px] font-mono ${selected ? 'text-emerald-300' : 'text-slate-400'}`}>
                            Margem {formatBRL(b.margem)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Boat Dossier */}
            <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
              {!boatDossier ? (
                <div className="py-16 text-center text-xs text-slate-400">
                  Selecione uma embarcação à esquerda para visualizar seu dossiê consolidado.
                </div>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                          {boatDossier.boatCode}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">{boatDossier.summary.boatName}</h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {boatDossier.summary.modelo} • Horímetro atual: {boatDossier.summary.horasMotor}h •{' '}
                        {boatDossier.entries.length} registro(s) no histórico
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => generateBoatDossierPDF(boatDossier, { modoCotista: false })}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Dossiê PDF (Interno)
                      </button>
                      <button
                        type="button"
                        onClick={() => generateBoatDossierPDF(boatDossier, { modoCotista: true })}
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        title="Oculta custos internos, margens e oficinas para envio transparente aos cotistas"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Dossiê PDF (Cotistas)
                      </button>
                    </div>
                  </div>

                  {/* Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Custo Real Total</span>
                      <span className="font-mono font-bold text-slate-900">{formatBRL(boatDossier.summary.custoReal)}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Repassado aos Sócios</span>
                      <span className="font-mono font-bold text-slate-900">{formatBRL(boatDossier.summary.valorRepassado)}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Margem</span>
                      <span className={`font-mono font-bold ${boatDossier.summary.margem >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {formatBRL(boatDossier.summary.margem)}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Dias Bloqueada</span>
                      <span className="font-mono font-bold text-slate-900">{boatDossier.summary.downtimeDays}d</span>
                    </div>
                  </div>

                  {/* Chronological Dossier Table */}
                  {boatDossier.entries.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      Sem histórico de O.S. ou chamados para esta embarcação.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[460px] overflow-y-auto subtle-scrollbar">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 sticky top-0">
                          <tr>
                            <th className="px-3 py-2">Data</th>
                            <th className="px-3 py-2">Código</th>
                            <th className="px-3 py-2">Serviço / Origem</th>
                            <th className="px-3 py-2">Oficina</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2 text-right">Custo</th>
                            <th className="px-3 py-2 text-right">Repasse</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {boatDossier.entries.map((entry) => {
                            const stBadge = getStatusBadgeInfo(entry.status);
                            const isClickable = entry.kind === 'os' && Boolean(onNavigateToOS);
                            return (
                              <tr
                                key={`${entry.kind}-${entry.id}`}
                                onClick={() => isClickable && onNavigateToOS && onNavigateToOS(entry.id)}
                                className={isClickable ? 'hover:bg-slate-50 cursor-pointer transition-colors' : ''}
                              >
                                <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                  {formatDateBR(entry.data)}
                                </td>
                                <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                  {entry.codigo}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="font-medium text-slate-900 flex items-center gap-1.5">
                                    <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span className="truncate max-w-[200px]">{entry.titulo}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {entry.origemLabel} • {entry.modalidadeLabel}
                                    {entry.osOrigemCodigo ? ` • Ref: ${entry.osOrigemCodigo}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 truncate max-w-[130px]">
                                  {entry.fornecedorNome}
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${stBadge.cls}`}>
                                    {stBadge.label}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap">
                                  {entry.kind === 'os' ? formatBRL(entry.custoReal) : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                                  {entry.kind === 'os' ? formatBRL(entry.valorRepassado) : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
