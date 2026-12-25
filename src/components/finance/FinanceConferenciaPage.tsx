import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { io } from 'socket.io-client';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Fuel,
  Wallet,
  Building2,
  Search,
  RefreshCw,
  Clock,
  Send,
  AlertTriangle,
  Ship,
  User,
  Calendar,
  Edit3,
  Check,
  X,
  FileText,
  Database,
} from 'lucide-react';
import { STORAGE_KEYS } from '../../utils/constants';
import { clientDB, boatDB } from '../../db';

interface FinanceConferenciaPageProps {
  empresaFiltro?: string;
  privacyMode?: boolean;
  operadorNome?: string;
}

interface ConferenciaItem {
  id: string;
  tipo: 'receita' | 'despesa';
  categoria: string;
  valor: number;
  dataVencimento: string;
  dataPagamento?: string | null;
  status: string;
  descricao: string;
  clienteId?: string | null;
  clienteNome?: string | null;
  clienteCpf?: string | null;
  embarcacaoId?: string | null;
  embarcacaoNome?: string | null;
  embarcacaoTipo?: string | null;
  embarcacaoEmpresa?: string | null;
  empresa: string;
  planoContasId?: string | null;
  planoContasDescricao?: string | null;
  contaBancariaId?: string | null;
  contaBancariaNome?: string | null;
  centroCustoId?: string | null;
  centroCustoNome?: string | null;
  metodoPagamento?: string | null;
  operador?: string | null;
  conferenciaStatus: 'pendente' | 'aprovado' | 'rejeitado';
  conferenciaOrigem: 'MARINA_COMBUSTIVEL' | 'MARINA_CAIXA' | 'MARINA_MANUAL' | 'OUTROS';
  gempConciliacaoStatus?: string | null;
  metadata?: any;
  createdAt: string;
}

const TARGET_COMPANIES = ['Vale Administradora', 'Marina Velho Chico', 'Mexicano'];

function getAdminToken(): string | null {
  return localStorage.getItem('admin_token') || localStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN);
}

function getOrigemLabel(origem: string): { label: string; colorClass: string; icon: React.ElementType } {
  switch (origem) {
    case 'MARINA_COMBUSTIVEL':
      return {
        label: 'Combustível Marina',
        colorClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
        icon: Fuel,
      };
    case 'MARINA_CAIXA':
      return {
        label: 'Caixa Marina',
        colorClass: 'bg-sky-50 text-sky-800 border-sky-200/80',
        icon: Wallet,
      };
    case 'MARINA_MANUAL':
      return {
        label: 'Lançamento Marina',
        colorClass: 'bg-teal-50 text-teal-800 border-teal-200/80',
        icon: FileText,
      };
    default:
      return {
        label: 'Outros Setores',
        colorClass: 'bg-stone-100 text-stone-700 border-stone-200',
        icon: Database,
      };
  }
}

function getCompanyBadgeClass(empresa: string): string {
  if (empresa === 'Vale Administradora') return 'bg-purple-50 text-purple-800 border-purple-200/80';
  if (empresa === 'Marina Velho Chico' || empresa === 'Marina') return 'bg-teal-50 text-teal-800 border-teal-200/80';
  return 'bg-stone-100 text-stone-800 border-stone-200';
}

function formatDateBR(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return String(dateStr);
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function FinanceConferenciaPage({
  empresaFiltro = 'Todos',
  privacyMode = false,
  operadorNome,
}: FinanceConferenciaPageProps) {
  const [activeTab, setActiveTab] = useState<'pendente' | 'aprovado' | 'rejeitado'>('pendente');
  const [origemFiltro, setOrigemFiltro] = useState<string>('TODAS');
  const [destinoFiltro, setDestinoFiltro] = useState<string>(empresaFiltro || 'Todos');
  const [searchTerm, setSearchTerm] = useState('');

  const [items, setItems] = useState<ConferenciaItem[]>([]);
  const [counts, setCounts] = useState<{ pendente: number; aprovado: number; rejeitado: number }>({
    pendente: 0,
    aprovado: 0,
    rejeitado: 0,
  });
  const [totalPendenteValor, setTotalPendenteValor] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Auxiliary catalogs for review modal
  const [clientes, setClientes] = useState<any[]>(() => clientDB.getAll() || []);
  const [embarcacoes, setEmbarcacoes] = useState<any[]>(() => boatDB.getAll() || []);
  const [planosContas, setPlanosContas] = useState<any[]>([]);
  const [contasBancarias, setContasBancarias] = useState<any[]>([]);
  const [centrosCusto, setCentrosCusto] = useState<any[]>([]);

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  // Review / Edit Modal state
  const [reviewItem, setReviewItem] = useState<ConferenciaItem | null>(null);
  const [formEmpresa, setFormEmpresa] = useState<string>('Vale Administradora');
  const [formDescricao, setFormDescricao] = useState<string>('');
  const [formValor, setFormValor] = useState<string>('0');
  const [formVencimento, setFormVencimento] = useState<string>('');
  const [formClienteId, setFormClienteId] = useState<string>('');
  const [formEmbarcacaoId, setFormEmbarcacaoId] = useState<string>('');
  const [formPlanoContasId, setFormPlanoContasId] = useState<string>('');
  const [formContaBancariaId, setFormContaBancariaId] = useState<string>('');
  const [formCentroCustoId, setFormCentroCustoId] = useState<string>('');
  const [formObservacao, setFormObservacao] = useState<string>('');
  const [formEnviarGemp, setFormEnviarGemp] = useState<boolean>(true);
  const [formMarcarPago, setFormMarcarPago] = useState<boolean>(false);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  // Reject prompt modal
  const [rejectTarget, setRejectTarget] = useState<ConferenciaItem | null>(null);
  const [rejectMotivo, setRejectMotivo] = useState<string>('');

  useEffect(() => {
    if (empresaFiltro && empresaFiltro !== 'Todos') {
      setDestinoFiltro(empresaFiltro);
    }
  }, [empresaFiltro]);

  const formatMoney = (value: number) => {
    if (privacyMode) return 'R$ ••••';
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
  };

  const showBanner = (type: 'success' | 'warning' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback(prev => (prev?.message === message ? null : prev));
    }, 6500);
  };

  const fetchCatalogos = useCallback(async () => {
    const token = getAdminToken();
    if (!token) return;
    try {
      const res = await fetch('/api/financeiro/cadastros-basicos', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.clientes) && data.clientes.length > 0) setClientes(data.clientes);
        if (Array.isArray(data?.embarcacoes) && data.embarcacoes.length > 0) setEmbarcacoes(data.embarcacoes);
        setPlanosContas(data?.planosContas || []);
        setContasBancarias(data?.contasBancarias || []);
        setCentrosCusto(data?.centrosCusto || []);
      }
    } catch {
      // silent background fallback
    }
  }, []);

  const fetchQueue = useCallback(
    async (silent = false) => {
      const token = getAdminToken();
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        if (!silent) setLoading(true);
        setRefreshing(true);
        const params = new URLSearchParams();
        params.set('status', activeTab);
        if (origemFiltro !== 'TODAS') params.set('origem', origemFiltro);
        const res = await fetch(`/api/financeiro/conferencia/pendentes?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setItems(data?.items || []);
          if (data?.counts) setCounts(data.counts);
          if (typeof data?.totalPendenteValor === 'number') setTotalPendenteValor(data.totalPendenteValor);
        }
      } catch (err) {
        console.error('Erro ao carregar fila de conferência:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeTab, origemFiltro]
  );

  useEffect(() => {
    fetchCatalogos();
  }, [fetchCatalogos]);

  useEffect(() => {
    setSelectedIds([]);
    fetchQueue(false);
  }, [fetchQueue]);

  useEffect(() => {
    const handleUpdate = () => {
      fetchQueue(true);
    };
    window.addEventListener('finance_updated', handleUpdate);

    const token = getAdminToken();
    const socket = io('/', {
      auth: { token },
      path: '/socket.io',
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 5,
    });
    socket.on('finance_conferencia_updated', handleUpdate);
    socket.on('finance_updated', handleUpdate);

    return () => {
      window.removeEventListener('finance_updated', handleUpdate);
      socket.disconnect();
    };
  }, [fetchQueue]);

  const filteredItems = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return items.filter(item => {
      if (destinoFiltro !== 'Todos' && item.empresa !== destinoFiltro) return false;
      if (!term) return true;
      return (
        String(item.descricao || '').toLowerCase().includes(term) ||
        String(item.clienteNome || '').toLowerCase().includes(term) ||
        String(item.embarcacaoNome || '').toLowerCase().includes(term) ||
        String(item.operador || '').toLowerCase().includes(term) ||
        String(item.metadata?.conferencia?.solicitadoPor || '').toLowerCase().includes(term)
      );
    });
  }, [items, destinoFiltro, searchTerm]);

  const combustivelPendenteCount = useMemo(
    () => items.filter(i => i.conferenciaStatus === 'pendente' && i.conferenciaOrigem === 'MARINA_COMBUSTIVEL').length,
    [items]
  );

  const openReviewModal = (item: ConferenciaItem) => {
    const conf = item.metadata?.conferencia || {};
    setReviewItem(item);
    setFormEmpresa(item.empresa === 'Marina' ? 'Marina Velho Chico' : (item.empresa || conf.empresaDestinoSugerida || 'Vale Administradora'));
    setFormDescricao(item.descricao || '');
    setFormValor(String(Number(item.valor || 0).toFixed(2)));
    setFormVencimento(String(item.dataVencimento || '').slice(0, 10));
    setFormClienteId(item.clienteId || '');
    setFormEmbarcacaoId(item.embarcacaoId || '');
    setFormPlanoContasId(item.planoContasId || '');
    setFormContaBancariaId(item.contaBancariaId || '');
    setFormCentroCustoId(item.centroCustoId || '');
    setFormObservacao(conf.observacaoConferencia || '');
    setFormEnviarGemp(conf.enviarAoGempAposAprovacao !== false);
    setFormMarcarPago(false);
  };

  // Dynamic filtering of catalogs by chosen destination company
  const filteredPlanos = useMemo(() => {
    return planosContas.filter(p => !p.empresa || p.empresa === formEmpresa);
  }, [planosContas, formEmpresa]);

  const filteredContas = useMemo(() => {
    return contasBancarias.filter(c => !c.empresa || c.empresa === formEmpresa);
  }, [contasBancarias, formEmpresa]);

  const filteredCentros = useMemo(() => {
    return centrosCusto.filter(c => !c.empresa || c.empresa === formEmpresa);
  }, [centrosCusto, formEmpresa]);

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewItem) return;

    const valorNum = parseFloat(String(formValor).replace(',', '.'));
    if (!Number.isFinite(valorNum) || valorNum < 0) {
      alert('Informe um valor válido.');
      return;
    }

    const token = getAdminToken();
    if (!token) return;

    setModalSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/conferencia/${encodeURIComponent(reviewItem.id)}/aprovar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          empresa: formEmpresa,
          descricao: formDescricao.trim(),
          valor: valorNum,
          dataVencimento: formVencimento,
          clienteId: formClienteId || null,
          embarcacaoId: formEmbarcacaoId || null,
          planoContasId: formPlanoContasId || null,
          contaBancariaId: formContaBancariaId || null,
          centroCustoId: formCentroCustoId || null,
          observacao: formObservacao.trim() || null,
          enviarParaGemp: formEnviarGemp,
          marcarComoPago: formMarcarPago,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || 'Erro ao aprovar lançamento.');
      }

      setReviewItem(null);
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await fetchQueue(true);

      if (formEnviarGemp) {
        const gempResult = data?.gempSync?.results?.[0];
        if (data?.gempSync?.sent > 0) {
          showBanner('success', `Lançamento aprovado em ${formEmpresa} e enviado ao GEMP (ID ${gempResult?.gempId || 'OK'})!`);
        } else {
          showBanner(
            'warning',
            `Lançamento aprovado no sistema (${formEmpresa}), mas o envio automático ao GEMP retornou aviso: ${gempResult?.message || 'verifique os cadastros e reenvie na tela de Lançamentos'}.`
          );
        }
      } else {
        showBanner('success', `Lançamento conferido e aprovado em ${formEmpresa} (sem envio automático ao GEMP).`);
      }
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao aprovar conferência.');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleQuickApprove = async (item: ConferenciaItem, pushGemp: boolean) => {
    const targetEmp = item.empresa === 'Marina' ? 'Marina Velho Chico' : (item.empresa || 'Vale Administradora');
    const msg = pushGemp
      ? `Conferir e APROVAR "${item.descricao}" (${formatMoney(item.valor)}) para ${targetEmp} e enviar ao ERP GEMP?`
      : `Conferir e APROVAR "${item.descricao}" (${formatMoney(item.valor)}) para ${targetEmp} apenas no sistema local?`;
    if (!window.confirm(msg)) return;

    const token = getAdminToken();
    if (!token) return;
    setBatchSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/conferencia/${encodeURIComponent(item.id)}/aprovar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enviarParaGemp: pushGemp }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Falha ao aprovar.');

      window.dispatchEvent(new CustomEvent('finance_updated'));
      await fetchQueue(true);
      if (pushGemp && data?.gempSync?.sent === 0) {
        const reason = data?.gempSync?.results?.[0]?.message || 'Verifique o vínculo do cliente/empresa no GEMP.';
        showBanner('warning', `Aprovado no sistema, porém não enviado ao GEMP: ${reason}`);
      } else {
        showBanner('success', pushGemp ? 'Lançamento aprovado e enviado ao GEMP!' : 'Lançamento aprovado no sistema!');
      }
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao aprovar lançamento.');
    } finally {
      setBatchSubmitting(false);
    }
  };

  const handleBatchApprove = async (pushGemp: boolean) => {
    if (selectedIds.length === 0) return;
    const msg = pushGemp
      ? `Aprovar ${selectedIds.length} lançamento(s) selecionado(s) e enviar automaticamente para o ERP GEMP?`
      : `Aprovar ${selectedIds.length} lançamento(s) selecionado(s) sem enviar ao GEMP?`;
    if (!window.confirm(msg)) return;

    const token = getAdminToken();
    if (!token) return;
    setBatchSubmitting(true);
    try {
      const res = await fetch('/api/financeiro/conferencia/aprovar-lote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ids: selectedIds,
          enviarParaGemp: pushGemp,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Erro ao aprovar em lote.');

      setSelectedIds([]);
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await fetchQueue(true);

      if (pushGemp && data?.gempSync) {
        const sent = data.gempSync.sent || 0;
        const failed = data.gempSync.failed || 0;
        if (failed > 0) {
          showBanner('warning', `${data.approvedCount} aprovado(s). GEMP: ${sent} enviado(s), ${failed} com aviso/erro.`);
        } else {
          showBanner('success', `${data.approvedCount} lançamento(s) aprovado(s) e ${sent} enviado(s) ao GEMP!`);
        }
      } else {
        showBanner('success', `${data.approvedCount} lançamento(s) aprovado(s) com sucesso!`);
      }
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro na aprovação em lote.');
    } finally {
      setBatchSubmitting(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const token = getAdminToken();
    if (!token) return;
    setModalSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/conferencia/${encodeURIComponent(rejectTarget.id)}/rejeitar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          motivo: rejectMotivo.trim() || 'Rejeitado na conferência administrativa',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Falha ao rejeitar.');

      setRejectTarget(null);
      setRejectMotivo('');
      if (reviewItem?.id === rejectTarget.id) setReviewItem(null);
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await fetchQueue(true);
      showBanner('success', 'Lançamento rejeitado e mantido fora do ERP GEMP.');
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao rejeitar lançamento.');
    } finally {
      setModalSubmitting(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredItems.length && filteredItems.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredItems.map(i => i.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-800">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900">
              Conferência & Aprovações GEMP
            </h1>
          </div>
          <p className="text-xs text-stone-500 mt-1">
            Revise abastecimentos e lançamentos vindos da Marina antes de aprovar a cobrança e gravar no ERP GEMP.
            {operadorNome ? ` • Conferente: ${operadorNome}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchQueue(false)}
          disabled={refreshing}
          className="h-9 px-3.5 rounded-lg bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Atualizar Fila</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-amber-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Aguardando Conferência</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900 tabular-nums">{counts.pendente}</span>
            <span className="text-xs font-semibold text-amber-700 tabular-nums">{formatMoney(totalPendenteValor)}</span>
          </div>
          <p className="text-[11px] text-stone-400 mt-1">Ainda não enviados ao GEMP</p>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Combustível Marina</span>
            <Fuel className="w-4 h-4 text-purple-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-stone-900 tabular-nums">
            {activeTab === 'pendente' ? combustivelPendenteCount : counts.pendente}
          </div>
          <p className="text-[11px] text-stone-400 mt-1">Faturados p/ conferência Admin</p>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Conferidos & Aprovados</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">{counts.aprovado}</div>
          <p className="text-[11px] text-stone-400 mt-1">Liberados no sistema/GEMP</p>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Rejeitados</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-stone-700 tabular-nums">{counts.rejeitado}</div>
          <p className="text-[11px] text-stone-400 mt-1">Barrados antes do GEMP</p>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white rounded-xl border border-stone-200/80 p-3.5 space-y-3 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg self-start">
            {(
              [
                { id: 'pendente', label: `Pendentes (${counts.pendente})` },
                { id: 'aprovado', label: `Aprovados (${counts.aprovado})` },
                { id: 'rejeitado', label: `Rejeitados (${counts.rejeitado})` },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white text-stone-900 shadow-2xs font-bold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={origemFiltro}
              onChange={e => setOrigemFiltro(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-700 focus:outline-none focus:border-stone-400"
            >
              <option value="TODAS">Todas as Origens</option>
              <option value="MARINA_COMBUSTIVEL">Combustível Marina</option>
              <option value="MARINA_CAIXA">Caixa Marina</option>
              <option value="MARINA_MANUAL">Lançamento Marina</option>
              <option value="OUTROS">Outros</option>
            </select>

            <select
              value={destinoFiltro}
              onChange={e => setDestinoFiltro(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-700 focus:outline-none focus:border-stone-400"
            >
              <option value="Todos">Todas Empresas Destino</option>
              {TARGET_COMPANIES.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente, barco, operador..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:bg-white focus:border-stone-400"
              />
            </div>
          </div>
        </div>

        {/* Batch Action Bar */}
        {activeTab === 'pendente' && selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200">
            <span className="text-xs font-bold text-amber-950">
              {selectedIds.length} lançamento(s) selecionado(s)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={batchSubmitting}
                onClick={() => handleBatchApprove(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-stone-300 text-stone-800 hover:bg-stone-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Aprovar Selecionados (Sem GEMP)</span>
              </button>
              <button
                type="button"
                disabled={batchSubmitting}
                onClick={() => handleBatchApprove(true)}
                className="px-3 py-1.5 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Aprovar e Enviar ao GEMP ({selectedIds.length})</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Queue List */}
      <div className="bg-white rounded-xl border border-stone-200/80 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-stone-400">
            <div className="w-7 h-7 border-3 border-mx-ink border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-medium">Carregando fila de conferência...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ShieldCheck className="w-10 h-10 text-stone-300 mx-auto" />
            <p className="text-sm font-semibold text-stone-700">
              {activeTab === 'pendente'
                ? 'Nenhum lançamento aguardando conferência no momento.'
                : 'Nenhum registro encontrado nesta aba.'}
            </p>
            <p className="text-xs text-stone-400">
              Lançamentos de combustível faturado ou enviados pela Marina aparecerão aqui antes de irem para o GEMP.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {/* Desktop table header */}
            <div className="hidden lg:grid lg:grid-cols-[32px_1.5fr_2fr_1.4fr_1fr_1.6fr] gap-3 px-4 py-2.5 bg-stone-50 border-b border-stone-200/80 text-[11px] font-bold uppercase tracking-wider text-stone-500 items-center">
              <div>
                {activeTab === 'pendente' && (
                  <input
                    type="checkbox"
                    checked={selectedIds.length > 0 && selectedIds.length === filteredItems.length}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded border-stone-300 cursor-pointer"
                  />
                )}
              </div>
              <div>Origem / Solicitante</div>
              <div>Cliente, Embarcação & Descrição</div>
              <div>Empresa Destino / GEMP</div>
              <div>Valor & Venc.</div>
              <div className="text-right">Ações</div>
            </div>

            {filteredItems.map(item => {
              const origemMeta = getOrigemLabel(item.conferenciaOrigem);
              const OrigemIcon = origemMeta.icon;
              const conf = item.metadata?.conferencia || {};
              const litros = conf.litros || item.metadata?.litros;
              const isSelected = selectedIds.includes(item.id);
              const hasGempId = Boolean(item.metadata?.gempId);

              return (
                <div
                  key={item.id}
                  className={`p-4 lg:px-4 lg:py-3.5 grid grid-cols-1 lg:grid-cols-[32px_1.5fr_2fr_1.4fr_1fr_1.6fr] gap-3 items-center transition-colors ${
                    isSelected ? 'bg-amber-50/40' : 'hover:bg-stone-50/70'
                  }`}
                >
                  {/* Checkbox */}
                  <div className="flex items-center justify-between lg:justify-start">
                    {activeTab === 'pendente' && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(item.id)}
                        className="w-4 h-4 rounded border-stone-300 cursor-pointer"
                      />
                    )}
                    <span className="lg:hidden text-xs font-bold text-stone-900 tabular-nums">
                      {formatMoney(item.valor)}
                    </span>
                  </div>

                  {/* Origem & Solicitante */}
                  <div className="space-y-1 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${origemMeta.colorClass}`}
                    >
                      <OrigemIcon className="w-3 h-3 shrink-0" />
                      <span>{origemMeta.label}</span>
                      {litros ? <span className="font-bold">• {Number(litros).toFixed(1)}L</span> : null}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-stone-500 truncate">
                      <User className="w-3 h-3 shrink-0 text-stone-400" />
                      <span className="truncate">{conf.solicitadoPor || item.operador || 'Marina'}</span>
                      <span>•</span>
                      <span>{formatDateBR(conf.solicitadoEm || item.createdAt)}</span>
                    </div>
                  </div>

                  {/* Cliente, Embarcacao & Descricao */}
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-stone-900 truncate" title={item.descricao}>
                      {item.descricao}
                    </div>
                    {(item.metadata?.observacao || (item as any).observacao) && (
                      <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/70 rounded px-2 py-0.5 truncate" title={item.metadata?.observacao || (item as any).observacao}>
                        Obs: {item.metadata?.observacao || (item as any).observacao}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                      <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                        <User className="w-3 h-3 text-stone-400 shrink-0" />
                        {item.clienteNome || 'Cliente não vinculado'}
                      </span>
                      {item.embarcacaoNome && (
                        <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                          <Ship className="w-3 h-3 shrink-0" />
                          {item.embarcacaoNome}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Empresa Destino & GEMP Status */}
                  <div className="space-y-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getCompanyBadgeClass(
                        item.empresa
                      )}`}
                    >
                      <Building2 className="w-3 h-3 shrink-0" />
                      <span>{item.empresa}</span>
                    </span>
                    <div className="text-[11px]">
                      {hasGempId ? (
                        <span className="text-emerald-700 font-semibold">GEMP #{item.metadata.gempId}</span>
                      ) : item.conferenciaStatus === 'aprovado' ? (
                        <span className="text-stone-500">
                          Aprovado por {conf.aprovadoPor || 'Admin'} •{' '}
                          <span className="text-amber-700 font-medium">Sem GEMP</span>
                        </span>
                      ) : item.conferenciaStatus === 'rejeitado' ? (
                        <span className="text-rose-600 font-medium truncate block" title={conf.motivoRejeicao}>
                          Rejeitado: {conf.motivoRejeicao || 'Cancelado'}
                        </span>
                      ) : (
                        <span className="text-amber-700 font-medium">Não enviado ao GEMP</span>
                      )}
                    </div>
                  </div>

                  {/* Valor & Vencimento */}
                  <div className="hidden lg:block space-y-0.5">
                    <div className="text-sm font-bold text-stone-900 tabular-nums">{formatMoney(item.valor)}</div>
                    <div className="text-[11px] text-stone-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-stone-400" />
                      <span>Venc. {formatDateBR(item.dataVencimento)}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center lg:justify-end gap-1.5">
                    {item.conferenciaStatus === 'pendente' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openReviewModal(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Conferir & Aprovar</span>
                        </button>
                        <button
                          type="button"
                          disabled={batchSubmitting}
                          onClick={() => handleQuickApprove(item, true)}
                          title="Aprovar direto e enviar ao GEMP"
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3 h-3" />
                          <span>GEMP</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectMotivo('');
                          }}
                          className="px-2 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                          title="Rejeitar lançamento"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openReviewModal(item)}
                        className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer"
                      >
                        Detalhes / Reenviar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Review & Approve Modal */}
      {reviewItem && (
        <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-stone-900">Conferência de Lançamento</h2>
                  <p className="text-[11px] text-stone-500">
                    Confira os dados e defina a empresa destino antes da gravação no ERP GEMP.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewItem(null)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmApprove} className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Origin alert */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Origem: </span>
                  {getOrigemLabel(reviewItem.conferenciaOrigem).label} — solicitado por{' '}
                  <strong>{reviewItem.metadata?.conferencia?.solicitadoPor || reviewItem.operador || 'Marina'}</strong> em{' '}
                  {formatDateBR(reviewItem.metadata?.conferencia?.solicitadoEm || reviewItem.createdAt)}.
                  {reviewItem.metadata?.gempId ? (
                    <span className="block text-emerald-700 font-semibold mt-0.5">
                      Já possui registro no GEMP (ID #{reviewItem.metadata.gempId}).
                    </span>
                  ) : (
                    <span className="block text-amber-800 mt-0.5">
                      Este título ainda NÃO foi enviado para o banco do ERP GEMP.
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Empresa Destino (Base ERP GEMP) *
                  </label>
                  <select
                    value={formEmpresa}
                    onChange={e => setFormEmpresa(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-900 focus:outline-none focus:border-mx-ink"
                  >
                    {TARGET_COMPANIES.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Data de Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={formVencimento}
                    onChange={e => setFormVencimento(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-900 focus:outline-none focus:border-mx-ink"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Descrição do Título *</label>
                  <input
                    type="text"
                    required
                    value={formDescricao}
                    onChange={e => setFormDescricao(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-900 focus:outline-none focus:border-mx-ink"
                  />
                </div>

                {reviewItem.metadata?.observacao && (
                  <div className="sm:col-span-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-950">
                    <span className="font-bold">Observação do Abastecimento: </span>
                    {reviewItem.metadata.observacao}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Valor (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formValor}
                    onChange={e => setFormValor(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs font-bold text-stone-900 focus:outline-none focus:border-mx-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Cliente</label>
                  <select
                    value={formClienteId}
                    onChange={e => setFormClienteId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:border-mx-ink"
                  >
                    <option value="">-- Nenhum / Avulso --</option>
                    {clientes.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Embarcação</label>
                  <select
                    value={formEmbarcacaoId}
                    onChange={e => setFormEmbarcacaoId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:border-mx-ink"
                  >
                    <option value="">-- Nenhuma --</option>
                    {embarcacoes.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.numero ? `${b.nome} (${b.numero})` : b.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Plano de Contas</label>
                  <select
                    value={formPlanoContasId}
                    onChange={e => setFormPlanoContasId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:border-mx-ink"
                  >
                    <option value="">-- Automático / Padrão --</option>
                    {filteredPlanos.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.codigo ? `${p.codigo} - ${p.descricao}` : p.descricao}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Conta Bancária</label>
                  <select
                    value={formContaBancariaId}
                    onChange={e => setFormContaBancariaId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:border-mx-ink"
                  >
                    <option value="">-- Automático / Padrão --</option>
                    {filteredContas.map(cb => (
                      <option key={cb.id} value={cb.id}>
                        {cb.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Centro de Custo</label>
                  <select
                    value={formCentroCustoId}
                    onChange={e => setFormCentroCustoId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 focus:outline-none focus:border-mx-ink"
                  >
                    <option value="">-- Nenhum --</option>
                    {filteredCentros.map(cc => (
                      <option key={cc.id} value={cc.id}>
                        {cc.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Observação da Conferência</label>
                  <input
                    type="text"
                    value={formObservacao}
                    onChange={e => setFormObservacao(e.target.value)}
                    placeholder="Ex: Conferido cupom/litros com o operador da Marina..."
                    className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-900 focus:outline-none focus:border-mx-ink"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 space-y-2">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formEnviarGemp}
                    onChange={e => setFormEnviarGemp(e.target.checked)}
                    className="w-4 h-4 rounded border-stone-300 text-mx-ink cursor-pointer"
                  />
                  <span>Enviar automaticamente ao ERP GEMP ({formEmpresa}) ao aprovar</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs font-medium text-stone-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formMarcarPago}
                    onChange={e => setFormMarcarPago(e.target.checked)}
                    className="w-4 h-4 rounded border-stone-300 text-emerald-600 cursor-pointer"
                  />
                  <span>Marcar título como já liquidado (pago) na aprovação</span>
                </label>
              </div>

              <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(reviewItem);
                    setRejectMotivo('');
                  }}
                  disabled={modalSubmitting}
                  className="px-3.5 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Rejeitar Lançamento
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewItem(null)}
                    disabled={modalSubmitting}
                    className="px-3.5 py-2 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={modalSubmitting}
                    className="px-4 py-2 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {formEnviarGemp ? <Send className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>
                      {modalSubmitting
                        ? 'Processando...'
                        : formEnviarGemp
                        ? 'Aprovar e Enviar ao GEMP'
                        : 'Aprovar Lançamento'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[60] bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center gap-2.5 text-rose-700">
              <XCircle className="w-5 h-5" />
              <h3 className="text-sm font-bold">Rejeitar Lançamento</h3>
            </div>
            <p className="text-xs text-stone-600">
              O lançamento <strong>{rejectTarget.descricao}</strong> ({formatMoney(rejectTarget.valor)}) será marcado como
              rejeitado/cancelado e <strong>não</strong> será enviado ao ERP GEMP.
            </p>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Motivo da rejeição</label>
              <textarea
                rows={3}
                value={rejectMotivo}
                onChange={e => setRejectMotivo(e.target.value)}
                placeholder="Informe o motivo (ex.: duplicado, cliente incorreto, valor divergente)..."
                className="w-full px-3 py-2 rounded-lg border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-rose-400"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={modalSubmitting}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {modalSubmitting ? 'Rejeitando...' : 'Confirmar Rejeição'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
