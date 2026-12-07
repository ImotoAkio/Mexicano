import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Check,
  RefreshCw,
  FileText,
  FileSpreadsheet,
  Upload,
  Eye,
  Trash2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Edit2,
  X,
  Search,
  CheckCircle2,
  AlertCircle,
  Paperclip,
  Landmark,
  Calendar,
} from 'lucide-react';
import {
  generateRepasseFinanceiroPDF,
  generateSingleLotePDF,
  exportRepassesExcel,
  RepasseLoteRecord,
  RepasseInstituicaoResumo,
  RepasseResumoGeral,
} from '../../utils/asaasRepasseReports';

interface RepasseDestino {
  id: string;
  nome: string;
  instituicao: string;
  tipoCobranca: string;
  tagCurta: string;
  chavePix: string;
  tipoChavePix: string;
  contaBancariaId: string | null;
  empresaPadrao: string | null;
  corBadge: string;
  ordem: number;
  ativo: boolean;
}

interface PendenteItem {
  id: string;
  empresa: string;
  categoria: string;
  descricao: string;
  planoContasCodigo: string | null;
  planoContasDescricao: string | null;
  clienteId: string | null;
  clienteNome: string;
  embarcacaoId: string | null;
  embarcacaoNome: string | null;
  contaBancariaId: string | null;
  contaBancariaNome: string | null;
  dataPagamento: string;
  dataVencimento: string;
  metodoPagamento: string;
  asaasPaymentId: string | null;
  asaasPaymentUrl: string | null;
  asaasBatchId: string | null;
  comprovante: string | null;
  destinoId: string;
  destinoNome: string;
  instituicao: string;
  classificacaoManual: boolean;
  valorBruto: number;
  taxaGateway: number;
  valorLiquido: number;
}

interface PendenteBucket {
  destino: RepasseDestino;
  quantidadeItens: number;
  valorBruto: number;
  valorTaxas: number;
  valorLiquido: number;
  itens: PendenteItem[];
}

interface FinanceRepassesAsaasProps {
  operadorNome?: string;
  privacyMode?: boolean;
}

function getAuthHeader(): Record<string, string> {
  const token = localStorage.getItem('admin_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function getTodayYMD(): string {
  const now = new Date();
  const tz = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return tz.toISOString().slice(0, 10);
}

function getFirstDayOfMonthYMD(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function formatDateBR(ymd?: string | null): string {
  if (!ymd) return '-';
  const clean = String(ymd).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getBadgeClasses(cor?: string): { pill: string; border: string; accent: string } {
  switch (cor) {
    case 'orange':
      return {
        pill: 'bg-orange-50 text-orange-700 border-orange-200',
        border: 'border-l-4 border-l-orange-500',
        accent: 'text-orange-700',
      };
    case 'blue':
      return {
        pill: 'bg-blue-50 text-blue-700 border-blue-200',
        border: 'border-l-4 border-l-blue-500',
        accent: 'text-blue-700',
      };
    case 'cyan':
      return {
        pill: 'bg-cyan-50 text-cyan-700 border-cyan-200',
        border: 'border-l-4 border-l-cyan-500',
        accent: 'text-cyan-700',
      };
    case 'violet':
      return {
        pill: 'bg-violet-50 text-violet-700 border-violet-200',
        border: 'border-l-4 border-l-violet-500',
        accent: 'text-violet-700',
      };
    case 'amber':
      return {
        pill: 'bg-amber-50 text-amber-800 border-amber-200',
        border: 'border-l-4 border-l-amber-500',
        accent: 'text-amber-700',
      };
    default:
      return {
        pill: 'bg-stone-100 text-stone-700 border-stone-200',
        border: 'border-l-4 border-l-stone-600',
        accent: 'text-stone-800',
      };
  }
}

export default function FinanceRepassesAsaas({
  operadorNome = 'Financeiro',
  privacyMode = false,
}: FinanceRepassesAsaasProps) {
  const [subTab, setSubTab] = useState<'pendentes' | 'historico' | 'destinos'>('pendentes');
  const [loadingPendentes, setLoadingPendentes] = useState(true);
  const [loadingHistorico, setLoadingHistorico] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Pendentes state
  const [buckets, setBuckets] = useState<PendenteBucket[]>([]);
  const [resumoPendentes, setResumoPendentes] = useState({
    totalItens: 0,
    totalBruto: 0,
    totalTaxas: 0,
    totalLiquido: 0,
  });
  const [pendQuickRange, setPendQuickRange] = useState<'todos' | 'hoje' | '7dias' | 'mes' | 'custom'>('todos');
  const [pendDataInicio, setPendDataInicio] = useState('');
  const [pendDataFim, setPendDataFim] = useState('');
  const [pendBusca, setPendBusca] = useState('');
  const [expandedBuckets, setExpandedBuckets] = useState<Record<string, boolean>>({});
  const [selectedByDestino, setSelectedByDestino] = useState<Record<string, string[]>>({});
  const [reclassifyingId, setReclassifyingId] = useState<string | null>(null);

  // Historico state
  const [histDataInicio, setHistDataInicio] = useState(() => getFirstDayOfMonthYMD());
  const [histDataFim, setHistDataFim] = useState(() => getTodayYMD());
  const [histDestinoId, setHistDestinoId] = useState('todos');
  const [lotes, setLotes] = useState<RepasseLoteRecord[]>([]);
  const [resumoInstituicoes, setResumoInstituicoes] = useState<RepasseInstituicaoResumo[]>([]);
  const [resumoHistorico, setResumoHistorico] = useState<RepasseResumoGeral>({
    qtdLotes: 0,
    qtdItens: 0,
    valorBruto: 0,
    valorTaxas: 0,
    valorLiquido: 0,
    valorTransferido: 0,
  });
  const [expandedLotes, setExpandedLotes] = useState<Record<string, boolean>>({});
  const [uploadingLoteId, setUploadingLoteId] = useState<string | null>(null);

  // Destinos & ContasBancarias
  const [allDestinos, setAllDestinos] = useState<RepasseDestino[]>([]);
  const [contasBancarias, setContasBancarias] = useState<any[]>([]);

  // Feedback & clipboard
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string; lote?: RepasseLoteRecord } | null>(null);

  // Live Asaas balance & sync
  const [saldoAsaas, setSaldoAsaas] = useState<number | null>(null);
  const [saldoAsaasAt, setSaldoAsaasAt] = useState<string | null>(null);
  const [saldoAsaasErro, setSaldoAsaasErro] = useState<string | null>(null);
  const [loadingSaldoAsaas, setLoadingSaldoAsaas] = useState(false);
  const [syncingAsaas, setSyncingAsaas] = useState(false);

  // Modal: Registrar Repasse
  const [repasseModalBucket, setRepasseModalBucket] = useState<PendenteBucket | null>(null);
  const [repasseSelectedIds, setRepasseSelectedIds] = useState<string[]>([]);
  const [repasseData, setRepasseData] = useState(() => getTodayYMD());
  const [repasseTipoValor, setRepasseTipoValor] = useState<'liquido' | 'bruto' | 'custom'>('liquido');
  const [repasseValorCustom, setRepasseValorCustom] = useState('');
  const [repasseCompUrl, setRepasseCompUrl] = useState('');
  const [repasseCompNome, setRepasseCompNome] = useState('');
  const [repasseObs, setRepasseObs] = useState('');
  const [uploadingModalComp, setUploadingModalComp] = useState(false);
  const [submittingLote, setSubmittingLote] = useState(false);

  // Modal: Preview Comprovante
  const [previewComprovante, setPreviewComprovante] = useState<{
    url: string;
    nome?: string | null;
    titulo: string;
  } | null>(null);

  // Modal: Confirm Estorno
  const [confirmEstornoLote, setConfirmEstornoLote] = useState<RepasseLoteRecord | null>(null);
  const [estornando, setEstornando] = useState(false);

  // Modal: Destino Form
  const [destinoModalOpen, setDestinoModalOpen] = useState(false);
  const [destinoForm, setDestinoForm] = useState<Partial<RepasseDestino>>({
    nome: '',
    instituicao: '',
    tipoCobranca: '',
    tagCurta: '',
    chavePix: '',
    tipoChavePix: 'EVP',
    contaBancariaId: '',
    empresaPadrao: '',
    corBadge: 'indigo',
    ordem: 6,
    ativo: true,
  });
  const [savingDestino, setSavingDestino] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', msg: string, lote?: RepasseLoteRecord) => {
    setToast({ type, msg, lote });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const fmtMoney = useCallback(
    (val: number) => {
      if (privacyMode) return 'R$ ••••';
      return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    },
    [privacyMode]
  );

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      showToast('error', 'Não foi possível copiar para a área de transferência.');
    }
  };

  const loadDestinosAndContas = useCallback(async () => {
    try {
      const [resDest, resContas] = await Promise.all([
        fetch('/api/financeiro/asaas-repasses/destinos', { headers: getAuthHeader() }),
        fetch('/api/financeiro/contas-bancarias', { headers: getAuthHeader() }),
      ]);
      if (resDest.ok) {
        const d = await resDest.json();
        if (Array.isArray(d.destinos)) setAllDestinos(d.destinos);
      }
      if (resContas.ok) {
        const c = await resContas.json();
        if (Array.isArray(c)) setContasBancarias(c);
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadPendentes = useCallback(async () => {
    setLoadingPendentes(true);
    try {
      const qs = new URLSearchParams();
      if (pendDataInicio) qs.set('dataInicio', pendDataInicio);
      if (pendDataFim) qs.set('dataFim', pendDataFim);
      if (pendBusca.trim()) qs.set('busca', pendBusca.trim());

      const res = await fetch(`/api/financeiro/asaas-repasses/pendentes?${qs.toString()}`, {
        headers: getAuthHeader(),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao carregar pendentes.');

      const list: PendenteBucket[] = Array.isArray(data.destinos) ? data.destinos : [];
      setBuckets(list);
      setResumoPendentes(
        data.resumoGeral || { totalItens: 0, totalBruto: 0, totalTaxas: 0, totalLiquido: 0 }
      );

      // Default select all items in each bucket and expand buckets with items
      const nextSelected: Record<string, string[]> = {};
      const nextExpanded: Record<string, boolean> = { ...expandedBuckets };
      for (const b of list) {
        nextSelected[b.destino.id] = b.itens.map((it) => it.id);
        if (nextExpanded[b.destino.id] === undefined) {
          nextExpanded[b.destino.id] = b.itens.length > 0;
        }
      }
      setSelectedByDestino(nextSelected);
      setExpandedBuckets(nextExpanded);
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao carregar pendentes do Asaas.');
    } finally {
      setLoadingPendentes(false);
    }
  }, [pendDataInicio, pendDataFim, pendBusca]);

  const loadHistorico = useCallback(async () => {
    setLoadingHistorico(true);
    try {
      const qs = new URLSearchParams();
      if (histDataInicio) qs.set('dataInicio', histDataInicio);
      if (histDataFim) qs.set('dataFim', histDataFim);
      if (histDestinoId && histDestinoId !== 'todos') qs.set('destinoId', histDestinoId);

      const res = await fetch(`/api/financeiro/asaas-repasses/lotes?${qs.toString()}`, {
        headers: getAuthHeader(),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao carregar histórico de repasses.');

      setLotes(Array.isArray(data.lotes) ? data.lotes : []);
      setResumoInstituicoes(Array.isArray(data.resumoPorInstituicao) ? data.resumoPorInstituicao : []);
      setResumoHistorico(
        data.resumoGeral || {
          qtdLotes: 0,
          qtdItens: 0,
          valorBruto: 0,
          valorTaxas: 0,
          valorLiquido: 0,
          valorTransferido: 0,
        }
      );
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao carregar histórico de repasses.');
    } finally {
      setLoadingHistorico(false);
    }
  }, [histDataInicio, histDataFim, histDestinoId]);

  const loadSaldoAsaas = useCallback(async () => {
    setLoadingSaldoAsaas(true);
    setSaldoAsaasErro(null);
    try {
      const res = await fetch('/api/financeiro/asaas-repasses/saldo-asaas', {
        headers: getAuthHeader(),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao consultar saldo no Asaas.');
      setSaldoAsaas(typeof data.saldoAsaas === 'number' ? data.saldoAsaas : Number(data.saldoAsaas || 0));
      setSaldoAsaasAt(data.fetchedAt || new Date().toISOString());
    } catch (err: any) {
      setSaldoAsaasErro(err.message || 'Indisponível');
    } finally {
      setLoadingSaldoAsaas(false);
    }
  }, []);

  const handleSyncAsaas = async () => {
    setSyncingAsaas(true);
    try {
      const res = await fetch('/api/financeiro/asaas-repasses/sincronizar-asaas', {
        method: 'POST',
        headers: getAuthHeader(),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao sincronizar com o Asaas.');

      if (typeof data.saldoAsaas === 'number') {
        setSaldoAsaas(data.saldoAsaas);
        setSaldoAsaasAt(data.fetchedAt || new Date().toISOString());
        setSaldoAsaasErro(null);
      }

      const parts: string[] = [];
      if (data.pagamentosAtualizados > 0) parts.push(`${data.pagamentosAtualizados} pagamento(s) atualizado(s)`);
      if (data.falsosPositivosRemovidos > 0) parts.push(`${data.falsosPositivosRemovidos} falso(s) positivo(s) removido(s)`);
      const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
      showToast('success', `Sincronizado com o Asaas! Saldo atual: ${fmtMoney(data.saldoAsaas)}${detail}.`);

      await Promise.all([loadPendentes(), loadHistorico(), loadSaldoAsaas()]);
      window.dispatchEvent(new CustomEvent('finance_updated'));
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao sincronizar com a API do Asaas.');
    } finally {
      setSyncingAsaas(false);
    }
  };

  useEffect(() => {
    loadDestinosAndContas();
    loadSaldoAsaas();
  }, [loadDestinosAndContas, loadSaldoAsaas]);

  useEffect(() => {
    loadPendentes();
  }, [loadPendentes]);

  useEffect(() => {
    loadHistorico();
  }, [loadHistorico]);

  const applyPendQuickRange = (mode: 'todos' | 'hoje' | '7dias' | 'mes') => {
    setPendQuickRange(mode);
    const today = getTodayYMD();
    if (mode === 'todos') {
      setPendDataInicio('');
      setPendDataFim('');
    } else if (mode === 'hoje') {
      setPendDataInicio(today);
      setPendDataFim(today);
    } else if (mode === '7dias') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      setPendDataInicio(d.toISOString().slice(0, 10));
      setPendDataFim(today);
    } else if (mode === 'mes') {
      setPendDataInicio(getFirstDayOfMonthYMD());
      setPendDataFim(today);
    }
  };

  const toggleItemSelection = (destinoId: string, itemId: string) => {
    setSelectedByDestino((prev) => {
      const curr = prev[destinoId] || [];
      const exists = curr.includes(itemId);
      return {
        ...prev,
        [destinoId]: exists ? curr.filter((x) => x !== itemId) : [...curr, itemId],
      };
    });
  };

  const toggleAllBucket = (bucket: PendenteBucket) => {
    const curr = selectedByDestino[bucket.destino.id] || [];
    const allIds = bucket.itens.map((i) => i.id);
    const allSelected = allIds.length > 0 && curr.length === allIds.length;
    setSelectedByDestino((prev) => ({
      ...prev,
      [bucket.destino.id]: allSelected ? [] : allIds,
    }));
  };

  const handleReclassify = async (itemId: string, newDestinoId: string) => {
    setReclassifyingId(itemId);
    try {
      const res = await fetch(`/api/financeiro/asaas-repasses/transacao/${itemId}/destino`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader(),
        },
        body: JSON.stringify({ destinoId: newDestinoId }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Erro ao reclassificar item.');
      showToast('success', `Cobrança movida para ${data.destino?.instituicao} — ${data.destino?.nome}.`);
      await loadPendentes();
    } catch (err: any) {
      showToast('error', err.message || 'Falha ao reclassificar cobrança.');
    } finally {
      setReclassifyingId(null);
    }
  };

  const openRepasseModal = (bucket: PendenteBucket) => {
    const sel = selectedByDestino[bucket.destino.id] || [];
    if (sel.length === 0) {
      showToast('error', 'Selecione ao menos uma cobrança para registrar o repasse.');
      return;
    }
    setRepasseModalBucket(bucket);
    setRepasseSelectedIds(sel);
    setRepasseData(getTodayYMD());
    setRepasseTipoValor('liquido');
    setRepasseValorCustom('');
    setRepasseCompUrl('');
    setRepasseCompNome('');
    setRepasseObs('');
  };

  const modalTotals = useMemo(() => {
    if (!repasseModalBucket) return { bruto: 0, taxas: 0, liquido: 0, count: 0 };
    const idSet = new Set(repasseSelectedIds);
    const selectedItems = repasseModalBucket.itens.filter((i) => idSet.has(i.id));
    let bruto = 0;
    let taxas = 0;
    let liquido = 0;
    for (const it of selectedItems) {
      bruto = Number((bruto + it.valorBruto).toFixed(2));
      taxas = Number((taxas + it.taxaGateway).toFixed(2));
      liquido = Number((liquido + it.valorLiquido).toFixed(2));
    }
    return { bruto, taxas, liquido, count: selectedItems.length };
  }, [repasseModalBucket, repasseSelectedIds]);

  const modalValorTransferir = useMemo(() => {
    if (repasseTipoValor === 'bruto') return modalTotals.bruto;
    if (repasseTipoValor === 'custom') {
      const parsed = parseFloat(repasseValorCustom.replace(',', '.'));
      return Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : 0;
    }
    return modalTotals.liquido;
  }, [repasseTipoValor, repasseValorCustom, modalTotals]);

  const uploadComprovanteFile = async (file: File): Promise<{ url: string; nome: string }> => {
    const fd = new FormData();
    fd.append('comprovante', file);
    const res = await fetch('/api/upload/comprovante', {
      method: 'POST',
      headers: getAuthHeader(),
      body: fd,
    });
    const data = await res.json();
    if (!res.ok || data.error || !data.url) {
      throw new Error(data.message || 'Falha ao enviar comprovante.');
    }
    return { url: data.url, nome: file.name };
  };

  const handleModalComprovanteUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingModalComp(true);
    try {
      const { url, nome } = await uploadComprovanteFile(file);
      setRepasseCompUrl(url);
      setRepasseCompNome(nome);
    } catch (err: any) {
      showToast('error', err.message || 'Falha no upload do comprovante.');
    } finally {
      setUploadingModalComp(false);
      e.target.value = '';
    }
  };

  const handleConfirmRepasse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repasseModalBucket || repasseSelectedIds.length === 0) return;
    setSubmittingLote(true);
    try {
      const res = await fetch('/api/financeiro/asaas-repasses/registrar-lote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader(),
        },
        body: JSON.stringify({
          destinoId: repasseModalBucket.destino.id,
          transacoesIds: repasseSelectedIds,
          dataRepasse: repasseData,
          tipoValorTransferido: repasseTipoValor,
          valorTransferido: modalValorTransferir,
          comprovanteUrl: repasseCompUrl || null,
          comprovanteNome: repasseCompNome || null,
          observacao: repasseObs || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao registrar repasse.');

      const createdLote = data.lote as RepasseLoteRecord | undefined;
      setRepasseModalBucket(null);
      showToast(
        'success',
        `Repasse para ${repasseModalBucket.destino.instituicao} registrado com sucesso!`,
        createdLote
      );
      await Promise.all([loadPendentes(), loadHistorico(), loadSaldoAsaas()]);
      window.dispatchEvent(new CustomEvent('finance_updated'));
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao registrar lote de repasse.');
    } finally {
      setSubmittingLote(false);
    }
  };

  const handleAttachComprovanteToLote = async (loteId: string, file: File) => {
    setUploadingLoteId(loteId);
    try {
      const { url, nome } = await uploadComprovanteFile(file);
      const res = await fetch(`/api/financeiro/asaas-repasses/lotes/${loteId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader(),
        },
        body: JSON.stringify({ comprovanteUrl: url, comprovanteNome: nome }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao vincular comprovante.');
      showToast('success', 'Comprovante anexado ao repasse!');
      await loadHistorico();
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao anexar comprovante.');
    } finally {
      setUploadingLoteId(null);
    }
  };

  const handleConfirmEstorno = async () => {
    if (!confirmEstornoLote) return;
    setEstornando(true);
    try {
      const res = await fetch(`/api/financeiro/asaas-repasses/lotes/${confirmEstornoLote.id}`, {
        method: 'DELETE',
        headers: getAuthHeader(),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Falha ao estornar repasse.');
      setConfirmEstornoLote(null);
      showToast('success', 'Lote estornado. Os pagamentos voltaram para Pendentes de Repasse.');
      await Promise.all([loadPendentes(), loadHistorico(), loadSaldoAsaas()]);
      window.dispatchEvent(new CustomEvent('finance_updated'));
    } catch (err: any) {
      showToast('error', err.message || 'Erro ao estornar lote.');
    } finally {
      setEstornando(false);
    }
  };

  const handleExportPdfHistorico = async () => {
    if (lotes.length === 0) {
      showToast('error', 'Não há repasses no período selecionado para gerar o relatório.');
      return;
    }
    setExportingPdf(true);
    try {
      const periodoLabel = `${formatDateBR(histDataInicio)} a ${formatDateBR(histDataFim)}`;
      await generateRepasseFinanceiroPDF({
        lotes,
        resumoPorInstituicao: resumoInstituicoes,
        resumoGeral: resumoHistorico,
        periodoLabel,
        operadorNome,
      });
    } catch (err: any) {
      console.error(err);
      showToast('error', 'Falha ao gerar o relatório PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportExcelHistorico = () => {
    if (lotes.length === 0) {
      showToast('error', 'Não há repasses no período selecionado para exportar.');
      return;
    }
    exportRepassesExcel({
      lotes,
      resumoPorInstituicao: resumoInstituicoes,
      periodoLabel: `${formatDateBR(histDataInicio)} a ${formatDateBR(histDataFim)}`,
    });
  };

  const handleSaveDestino = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDestino(true);
    try {
      const res = await fetch('/api/financeiro/asaas-repasses/destinos/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader(),
        },
        body: JSON.stringify(destinoForm),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.message || 'Erro ao salvar destino PIX.');
      setDestinoModalOpen(false);
      showToast('success', 'Destino PIX salvo com sucesso!');
      await Promise.all([loadDestinosAndContas(), loadPendentes()]);
    } catch (err: any) {
      showToast('error', err.message || 'Falha ao salvar destino PIX.');
    } finally {
      setSavingDestino(false);
    }
  };

  const openDestinoEdit = (d?: RepasseDestino) => {
    if (d) {
      setDestinoForm({ ...d });
    } else {
      setDestinoForm({
        nome: '',
        instituicao: '',
        tipoCobranca: '',
        tagCurta: '',
        chavePix: '',
        tipoChavePix: 'EVP',
        contaBancariaId: '',
        empresaPadrao: '',
        corBadge: 'indigo',
        ordem: allDestinos.length + 1,
        ativo: true,
      });
    }
    setDestinoModalOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl border px-4 py-3 shadow-lg flex items-start gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 text-xs font-medium">
            <p>{toast.msg}</p>
            {toast.lote && (
              <button
                type="button"
                onClick={async () => {
                  const full = lotes.find((x) => x.id === toast.lote?.id) || toast.lote!;
                  await generateSingleLotePDF(full, operadorNome);
                }}
                className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold underline cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Baixar Comprovante em PDF
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-stone-400 hover:text-stone-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-mx-ink text-white flex items-center justify-center shadow-xs">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-stone-900 tracking-tight">
                Repasses Asaas & Prestação de Contas
              </h1>
              <p className="text-xs text-stone-500">
                Separação automática por instituição/chave PIX, controle de comprovantes e relatório para o financeiro
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={syncingAsaas}
            onClick={handleSyncAsaas}
            className="h-9 px-2.5 sm:px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-xs font-semibold text-blue-800 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncingAsaas ? 'animate-spin' : ''}`} />
            <span className="truncate">{syncingAsaas ? 'Sincronizando...' : 'Sincronizar Asaas'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              loadPendentes();
              loadHistorico();
              loadSaldoAsaas();
            }}
            className="h-9 px-2.5 sm:px-3 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loadingPendentes || loadingHistorico || loadingSaldoAsaas ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcelHistorico}
            className="h-9 px-2.5 sm:px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={handleExportPdfHistorico}
            className="h-9 px-3 sm:px-3.5 rounded-lg bg-mx-ink hover:bg-mx-ink-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{exportingPdf ? 'Gerando...' : 'Relatório PDF'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {(() => {
        const isUnfiltered = pendQuickRange === 'todos' && !pendDataInicio && !pendDataFim && !pendBusca.trim();
        const diff = saldoAsaas !== null ? Number((resumoPendentes.totalLiquido - saldoAsaas).toFixed(2)) : null;
        const isSynced = diff !== null && Math.abs(diff) <= 0.05;
        return (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3.5">
            <div className="bg-white rounded-xl border border-stone-200/90 p-4 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  Saldo Real no Asaas
                </p>
                {saldoAsaas !== null && isUnfiltered && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      isSynced ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {isSynced ? '100% batido' : 'Divergente'}
                  </span>
                )}
              </div>
              <p className="text-2xl font-bold text-blue-700 tabular-nums mt-1">
                {saldoAsaas !== null ? fmtMoney(saldoAsaas) : loadingSaldoAsaas ? '...' : '-'}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">
                {saldoAsaasErro
                  ? saldoAsaasErro
                  : saldoAsaasAt
                  ? `API Asaas às ${new Date(saldoAsaasAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                  : 'Consultando conta Asaas...'}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-stone-200/90 p-4 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Pendente de Repasse (Líquido)
              </p>
              <p className="text-2xl font-bold text-stone-900 tabular-nums mt-1">
                {fmtMoney(resumoPendentes.totalLiquido)}
              </p>
              <div className="text-[11px] text-stone-500 mt-1 tabular-nums flex items-center justify-between gap-2">
                <span>Bruto: {fmtMoney(resumoPendentes.totalBruto)}</span>
                {saldoAsaas !== null && isUnfiltered && !isSynced && diff !== null && (
                  <button
                    type="button"
                    onClick={handleSyncAsaas}
                    className="text-amber-700 font-bold underline cursor-pointer"
                  >
                    Dif: {fmtMoney(diff)}
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200/90 p-4 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Taxas Asaas (Pendentes)
              </p>
              <p className="text-2xl font-bold text-amber-700 tabular-nums mt-1">
                {fmtMoney(resumoPendentes.totalTaxas)}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">Descontadas pelo gateway</p>
            </div>

            <div className="bg-white rounded-xl border border-stone-200/90 p-4 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Pagamentos Aguardando Repasse
              </p>
              <p className="text-2xl font-bold text-stone-900 tabular-nums mt-1">
                {resumoPendentes.totalItens}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">
                Distribuídos em {buckets.filter((b) => b.quantidadeItens > 0).length} conta(s) ativa(s)
              </p>
            </div>

            <div className="bg-white rounded-xl border border-stone-200/90 p-4 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Repassado no Período
              </p>
              <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                {fmtMoney(resumoHistorico.valorTransferido)}
              </p>
              <p className="text-[11px] text-stone-500 mt-1 tabular-nums">
                {resumoHistorico.qtdLotes} transferência(s) • {resumoHistorico.qtdItens} item(ns)
              </p>
            </div>
          </div>
        );
      })()}

      {/* Sub-tabs */}
      <div className="bg-white rounded-xl border border-stone-200 p-1 flex overflow-x-auto hide-scrollbar gap-1 w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSubTab('pendentes')}
          className={`px-3.5 sm:px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
            subTab === 'pendentes'
              ? 'bg-mx-ink text-white shadow-2xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <span>Pendentes de Repasse</span>
          {resumoPendentes.totalItens > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                subTab === 'pendentes' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {resumoPendentes.totalItens}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('historico')}
          className={`px-3.5 sm:px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
            subTab === 'historico'
              ? 'bg-mx-ink text-white shadow-2xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <span>Histórico & Relatório</span>
          {resumoHistorico.qtdLotes > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                subTab === 'historico' ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
              }`}
            >
              {resumoHistorico.qtdLotes}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('destinos')}
          className={`px-3.5 sm:px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
            subTab === 'destinos'
              ? 'bg-mx-ink text-white shadow-2xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <span>Destinos & PIX ({allDestinos.length})</span>
        </button>
      </div>

      {/* TAB 1: PENDENTES */}
      {subTab === 'pendentes' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white rounded-xl border border-stone-200 p-4 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'todos', label: 'Todos pendentes' },
                  { id: 'hoje', label: 'Hoje' },
                  { id: '7dias', label: 'Últimos 7 dias' },
                  { id: 'mes', label: 'Este mês' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => applyPendQuickRange(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    pendQuickRange === opt.id
                      ? 'bg-mx-ink text-white border-mx-ink'
                      : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs text-stone-500">
                <Calendar className="w-3.5 h-3.5" />
                <input
                  type="date"
                  value={pendDataInicio}
                  onChange={(e) => {
                    setPendQuickRange('custom');
                    setPendDataInicio(e.target.value);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-800 bg-white"
                />
                <span>até</span>
                <input
                  type="date"
                  value={pendDataFim}
                  onChange={(e) => {
                    setPendQuickRange('custom');
                    setPendDataFim(e.target.value);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-800 bg-white"
                />
              </div>
            </div>

            <div className="relative lg:ml-auto w-full lg:w-72">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pendBusca}
                onChange={(e) => setPendBusca(e.target.value)}
                placeholder="Buscar cliente, barco, ID pay_..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-mx-ink/15"
              />
            </div>
          </div>

          {/* 5 Caixinhas */}
          {loadingPendentes ? (
            <div className="bg-white rounded-xl border border-stone-200 p-10 text-center text-xs text-stone-500">
              Carregando cobranças pagas via Asaas...
            </div>
          ) : (
            <div className="space-y-4">
              {buckets.map((bucket) => {
                const badge = getBadgeClasses(bucket.destino.corBadge);
                const selectedIds = selectedByDestino[bucket.destino.id] || [];
                const isExpanded = expandedBuckets[bucket.destino.id] ?? bucket.itens.length > 0;

                const selectedAmounts = bucket.itens
                  .filter((it) => selectedIds.includes(it.id))
                  .reduce(
                    (acc, it) => ({
                      bruto: Number((acc.bruto + it.valorBruto).toFixed(2)),
                      taxas: Number((acc.taxas + it.taxaGateway).toFixed(2)),
                      liquido: Number((acc.liquido + it.valorLiquido).toFixed(2)),
                    }),
                    { bruto: 0, taxas: 0, liquido: 0 }
                  );

                return (
                  <div
                    key={bucket.destino.id}
                    className={`bg-white rounded-xl border border-stone-200/90 shadow-2xs overflow-hidden ${badge.border}`}
                  >
                    {/* Card Header */}
                    <div className="p-4 lg:p-5 flex flex-col xl:flex-row xl:items-center gap-4 justify-between">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.pill}`}>
                            {bucket.destino.instituicao}
                          </span>
                          <h2 className="text-base font-bold text-stone-900">
                            {bucket.destino.nome}
                          </h2>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-stone-100 text-stone-500 border border-stone-200">
                            [{bucket.destino.tagCurta}]
                          </span>
                          <span className="text-xs font-semibold text-stone-500">
                            • {bucket.quantidadeItens} {bucket.quantidadeItens === 1 ? 'pagamento' : 'pagamentos'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
                          <span className="font-semibold text-stone-500">Chave PIX:</span>
                          <code className="px-2 py-0.5 rounded bg-stone-50 border border-stone-200 font-mono text-[11px] text-stone-800 break-all">
                            {bucket.destino.chavePix}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(bucket.destino.chavePix, `pix_${bucket.destino.id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-stone-200 bg-white hover:bg-stone-50 text-[11px] font-semibold text-stone-700 cursor-pointer"
                          >
                            {copiedKey === `pix_${bucket.destino.id}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span className="text-emerald-700">Chave copiada!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copiar Chave</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Totals + Actions */}
                      <div className="flex flex-wrap items-center gap-4 xl:justify-end">
                        <div className="flex items-center gap-5 text-right">
                          <div>
                            <p className="text-[10px] uppercase font-semibold text-stone-400">Bruto</p>
                            <p className="text-sm font-semibold text-stone-700 tabular-nums">
                              {fmtMoney(selectedIds.length > 0 ? selectedAmounts.bruto : bucket.valorBruto)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase font-semibold text-stone-400">Taxas</p>
                            <p className="text-sm font-semibold text-amber-700 tabular-nums">
                              {fmtMoney(selectedIds.length > 0 ? selectedAmounts.taxas : bucket.valorTaxas)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase font-semibold text-stone-400">
                              A Transferir (Líquido)
                            </p>
                            <p className={`text-lg font-bold tabular-nums ${badge.accent}`}>
                              {fmtMoney(selectedIds.length > 0 ? selectedAmounts.liquido : bucket.valorLiquido)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={bucket.quantidadeItens === 0}
                            onClick={() =>
                              handleCopy(
                                (selectedIds.length > 0 ? selectedAmounts.liquido : bucket.valorLiquido)
                                  .toFixed(2)
                                  .replace('.', ','),
                                `val_${bucket.destino.id}`
                              )
                            }
                            className="h-9 px-3 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-40 text-xs font-semibold text-stone-700 flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === `val_${bucket.destino.id}` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">Valor copiado!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copiar Valor</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={selectedIds.length === 0}
                            onClick={() => openRepasseModal(bucket)}
                            className="h-9 px-3.5 rounded-lg bg-mx-ink hover:bg-mx-ink-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Registrar Repasse ({selectedIds.length})</span>
                          </button>

                          {bucket.quantidadeItens > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedBuckets((prev) => ({
                                  ...prev,
                                  [bucket.destino.id]: !isExpanded,
                                }))
                              }
                              className="w-9 h-9 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                              title={isExpanded ? 'Recolher itens' : 'Ver itens'}
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Items Table */}
                    {isExpanded && bucket.itens.length > 0 && (
                      <div className="border-t border-stone-100">
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-stone-50/80 text-[10px] uppercase tracking-wider text-stone-500 border-b border-stone-200/80">
                                <th className="py-2.5 px-3 w-9">
                                  <input
                                    type="checkbox"
                                    checked={
                                      bucket.itens.length > 0 && selectedIds.length === bucket.itens.length
                                    }
                                    onChange={() => toggleAllBucket(bucket)}
                                    className="w-3.5 h-3.5 rounded border-stone-300 cursor-pointer"
                                  />
                                </th>
                                <th className="py-2.5 px-3">Pagto / Asaas</th>
                                <th className="py-2.5 px-3">Cliente / Embarcação</th>
                                <th className="py-2.5 px-3">Descrição / Categoria</th>
                                <th className="py-2.5 px-3 text-right">Valor Líquido</th>
                                <th className="py-2.5 px-3 min-w-[195px]">Mover para</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100 text-xs">
                              {bucket.itens.map((it) => {
                                const checked = selectedIds.includes(it.id);
                                const destinosOptions = (
                                  allDestinos.length > 0 ? allDestinos : buckets.map((b) => b.destino)
                                ).filter((d) => d.ativo !== false);
                                return (
                                  <tr
                                    key={it.id}
                                    className={`hover:bg-stone-50/70 transition-colors ${
                                      checked ? '' : 'opacity-55'
                                    }`}
                                  >
                                    <td className="py-2.5 px-3 align-top pt-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleItemSelection(bucket.destino.id, it.id)}
                                        className="w-3.5 h-3.5 rounded border-stone-300 cursor-pointer"
                                      />
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <p className="text-stone-700 font-medium tabular-nums">
                                        {formatDateBR(it.dataPagamento)}
                                      </p>
                                      <div className="flex items-center gap-1.5 mt-0.5">
                                        <span className="font-mono text-[10px] text-stone-400">
                                          {it.asaasPaymentId ? it.asaasPaymentId.slice(0, 14) : '-'}
                                        </span>
                                        {it.asaasPaymentUrl && (
                                          <a
                                            href={it.asaasPaymentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 hover:text-blue-800"
                                            title="Abrir fatura/comprovante no Asaas"
                                          >
                                            <ExternalLink className="w-3 h-3" />
                                          </a>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <p className="font-semibold text-stone-900 truncate max-w-[175px]" title={it.clienteNome}>
                                        {it.clienteNome}
                                      </p>
                                      {it.embarcacaoNome && (
                                        <p className="text-[11px] text-stone-400 truncate max-w-[175px]">
                                          {it.embarcacaoNome}
                                        </p>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <p className="text-stone-800 font-medium truncate max-w-[220px]" title={it.descricao}>
                                        {it.descricao}
                                      </p>
                                      <p className="text-[10px] text-stone-400 truncate max-w-[220px]">
                                        {it.categoria}
                                        {it.planoContasCodigo ? ` • ${it.planoContasCodigo}` : ''}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      <p className="tabular-nums font-bold text-stone-900">
                                        {fmtMoney(it.valorLiquido)}
                                      </p>
                                      <p className="text-[10px] text-stone-400 tabular-nums">
                                        Bruto {fmtMoney(it.valorBruto)} • Taxa {fmtMoney(it.taxaGateway)}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap min-w-[195px]">
                                      <select
                                        disabled={reclassifyingId === it.id}
                                        value={it.destinoId}
                                        onChange={(e) => handleReclassify(it.id, e.target.value)}
                                        className="w-full min-w-[185px] max-w-[220px] h-8 py-1 pl-2.5 pr-7 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-800 shadow-2xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-mx-ink/20 focus:border-mx-ink"
                                      >
                                        {destinosOptions.map((d) => (
                                          <option key={d.id} value={d.id}>
                                            {d.instituicao} — {d.nome}
                                          </option>
                                        ))}
                                      </select>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Operational Cards */}
                        <div className="md:hidden divide-y divide-stone-100">
                          <div className="px-3.5 py-2 bg-stone-50/80 flex items-center justify-between text-xs">
                            <label className="inline-flex items-center gap-2 font-semibold text-stone-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={bucket.itens.length > 0 && selectedIds.length === bucket.itens.length}
                                onChange={() => toggleAllBucket(bucket)}
                                className="w-4 h-4 rounded border-stone-300 cursor-pointer"
                              />
                              <span>Selecionar todos ({bucket.itens.length})</span>
                            </label>
                          </div>

                          {bucket.itens.map((it) => {
                            const checked = selectedIds.includes(it.id);
                            const destinosOptions = (
                              allDestinos.length > 0 ? allDestinos : buckets.map((b) => b.destino)
                            ).filter((d) => d.ativo !== false);
                            return (
                              <div key={`m-${it.id}`} className={`p-3.5 space-y-2.5 ${checked ? '' : 'opacity-60'}`}>
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleItemSelection(bucket.destino.id, it.id)}
                                      className="mt-1 w-4 h-4 rounded border-stone-300 cursor-pointer shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-bold text-stone-900 truncate">{it.clienteNome}</p>
                                      {it.embarcacaoNome && (
                                        <p className="text-[11px] text-stone-500 truncate">{it.embarcacaoNome}</p>
                                      )}
                                      <p className="text-[11px] text-stone-700 font-medium truncate mt-0.5">{it.descricao}</p>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <p className="text-sm font-bold text-stone-900 tabular-nums">{fmtMoney(it.valorLiquido)}</p>
                                    <p className="text-[10px] text-stone-400 tabular-nums">Bruto {fmtMoney(it.valorBruto)}</p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                                  <div className="flex items-center gap-2 text-[11px] text-stone-500">
                                    <span className="font-semibold text-stone-700 tabular-nums">{formatDateBR(it.dataPagamento)}</span>
                                    {it.asaasPaymentUrl && (
                                      <a
                                        href={it.asaasPaymentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-600 inline-flex items-center gap-0.5 font-semibold"
                                      >
                                        <span>Asaas</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                  <select
                                    disabled={reclassifyingId === it.id}
                                    value={it.destinoId}
                                    onChange={(e) => handleReclassify(it.id, e.target.value)}
                                    className="w-full sm:w-auto h-8 px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-800 cursor-pointer"
                                  >
                                    {destinosOptions.map((d) => (
                                      <option key={d.id} value={d.id}>
                                        Mover: {d.instituicao} — {d.nome}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: HISTORICO & RELATORIO */}
      {subTab === 'historico' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white rounded-xl border border-stone-200 p-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 text-xs text-stone-600">
                <Calendar className="w-3.5 h-3.5 text-stone-400" />
                <input
                  type="date"
                  value={histDataInicio}
                  onChange={(e) => setHistDataInicio(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-800 bg-white"
                />
                <span>até</span>
                <input
                  type="date"
                  value={histDataFim}
                  onChange={(e) => setHistDataFim(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-800 bg-white"
                />
              </div>

              <select
                value={histDestinoId}
                onChange={(e) => setHistDestinoId(e.target.value)}
                className="h-8 px-3 rounded-lg border border-stone-200 text-xs font-medium text-stone-700 bg-white"
              >
                <option value="todos">Todas as Instituições</option>
                {allDestinos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.instituicao} — {d.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcelHistorico}
                className="h-8 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Exportar Excel
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={handleExportPdfHistorico}
                className="h-8 px-3.5 rounded-lg bg-mx-ink hover:bg-mx-ink-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                {exportingPdf ? 'Gerando PDF...' : 'Gerar Relatório PDF (Financeiro)'}
              </button>
            </div>
          </div>

          {/* Summary by Institution */}
          {resumoInstituicoes.length > 0 && (
            <div className="bg-white rounded-xl border border-stone-200/90 shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-stone-100 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Resumo Consolidado por Instituição Paga
                </h3>
                <span className="text-[11px] text-stone-400">
                  {formatDateBR(histDataInicio)} a {formatDateBR(histDataFim)}
                </span>
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-50 text-[10px] uppercase tracking-wider text-stone-500 border-b border-stone-200">
                      <th className="py-2.5 px-4">Instituição</th>
                      <th className="py-2.5 px-4">Tipo de Cobrança</th>
                      <th className="py-2.5 px-4">Chave PIX</th>
                      <th className="py-2.5 px-3 text-center">Lotes</th>
                      <th className="py-2.5 px-3 text-center">Títulos</th>
                      <th className="py-2.5 px-4 text-right">Bruto</th>
                      <th className="py-2.5 px-4 text-right">Taxas</th>
                      <th className="py-2.5 px-4 text-right">Líquido</th>
                      <th className="py-2.5 px-4 text-right">Total Transferido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {resumoInstituicoes.map((r) => (
                      <tr key={r.destinoId} className="hover:bg-stone-50/70">
                        <td className="py-2.5 px-4 font-bold text-stone-900">{r.instituicao}</td>
                        <td className="py-2.5 px-4 text-stone-700">{r.destinoNome}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-stone-500">{r.chavePix}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums">{r.qtdLotes}</td>
                        <td className="py-2.5 px-3 text-center tabular-nums">{r.qtdItens}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-stone-700">{fmtMoney(r.valorBruto)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-amber-700">{fmtMoney(r.valorTaxas)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-stone-800">{fmtMoney(r.valorLiquido)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums font-bold text-emerald-700">
                          {fmtMoney(r.valorTransferido)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Summary Cards */}
              <div className="md:hidden divide-y divide-stone-100">
                {resumoInstituicoes.map((r) => (
                  <div key={`m-${r.destinoId}`} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-stone-900 truncate">{r.instituicao}</p>
                        <p className="text-xs text-stone-600 truncate">{r.destinoNome}</p>
                        <p className="font-mono text-[11px] text-stone-400 truncate">{r.chavePix}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-emerald-700 tabular-nums">{fmtMoney(r.valorTransferido)}</p>
                        <p className="text-[10px] text-stone-500 tabular-nums">{r.qtdLotes} lotes • {r.qtdItens} títulos</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-stone-100 text-[11px]">
                      <div>
                        <span className="text-stone-400 block">Bruto</span>
                        <span className="font-semibold text-stone-700 tabular-nums">{fmtMoney(r.valorBruto)}</span>
                      </div>
                      <div>
                        <span className="text-stone-400 block">Taxas</span>
                        <span className="font-semibold text-amber-700 tabular-nums">{fmtMoney(r.valorTaxas)}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-stone-400 block">Líquido</span>
                        <span className="font-semibold text-stone-800 tabular-nums">{fmtMoney(r.valorLiquido)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Lotes List */}
          {loadingHistorico ? (
            <div className="bg-white rounded-xl border border-stone-200 p-10 text-center text-xs text-stone-500">
              Carregando histórico de repasses...
            </div>
          ) : lotes.length === 0 ? (
            <div className="bg-white rounded-xl border border-stone-200 p-10 text-center text-xs text-stone-500">
              Nenhum repasse registrado no período selecionado.
            </div>
          ) : (
            <div className="space-y-3">
              {lotes.map((lote) => {
                const isOpen = Boolean(expandedLotes[lote.id]);
                const badge = getBadgeClasses((lote as any).destinoCorBadge);
                return (
                  <div
                    key={lote.id}
                    className={`bg-white rounded-xl border border-stone-200/90 shadow-2xs overflow-hidden ${badge.border}`}
                  >
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-stone-800 bg-stone-100 px-2 py-0.5 rounded">
                            {formatDateBR(lote.dataRepasse)}
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.pill}`}>
                            {lote.instituicao}
                          </span>
                          <span className="text-sm font-bold text-stone-900">{lote.destinoNome}</span>
                          <span className="text-xs text-stone-500">
                            • {lote.quantidadeItens} {lote.quantidadeItens === 1 ? 'título' : 'títulos'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-500">
                          <span>
                            Chave PIX: <code className="font-mono text-stone-700">{lote.chavePix}</code>
                          </span>
                          {lote.operador && <span>• Operador: {lote.operador}</span>}
                          {lote.observacao && <span className="italic">• "{lote.observacao}"</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                        <div className="text-right mr-2">
                          <p className="text-[10px] uppercase font-semibold text-stone-400">
                            Transferido ({lote.tipoValorTransferido === 'bruto' ? 'Bruto' : lote.tipoValorTransferido === 'custom' ? 'Personalizado' : 'Líquido'})
                          </p>
                          <p className="text-base font-bold text-emerald-700 tabular-nums">
                            {fmtMoney(lote.valorTransferido)}
                          </p>
                        </div>

                        {/* Comprovante actions */}
                        {lote.comprovanteUrl ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewComprovante({
                                  url: lote.comprovanteUrl!,
                                  nome: lote.comprovanteNome,
                                  titulo: `${lote.instituicao} — ${formatDateBR(lote.dataRepasse)} (${fmtMoney(lote.valorTransferido)})`,
                                })
                              }
                              className="h-8 px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-800 flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Ver Comprovante
                            </button>
                            <label className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-600 flex items-center gap-1 cursor-pointer">
                              <Upload className="w-3 h-3" />
                              {uploadingLoteId === lote.id ? '...' : 'Trocar'}
                              <input
                                type="file"
                                accept="image/*,application/pdf"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleAttachComprovanteToLote(lote.id, f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        ) : (
                          <label className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 flex items-center gap-1.5 cursor-pointer">
                            <Paperclip className="w-3.5 h-3.5" />
                            {uploadingLoteId === lote.id ? 'Enviando...' : 'Anexar Comprovante'}
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleAttachComprovanteToLote(lote.id, f);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}

                        <button
                          type="button"
                          onClick={() => generateSingleLotePDF(lote, operadorNome)}
                          className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1 cursor-pointer"
                          title="Baixar comprovante PDF deste lote"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          PDF
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmEstornoLote(lote)}
                          className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 flex items-center gap-1 cursor-pointer"
                          title="Estornar lote e devolver cobranças para pendentes"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Estornar
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLotes((prev) => ({ ...prev, [lote.id]: !isOpen }))
                          }
                          className="w-8 h-8 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 flex items-center justify-center text-stone-600 cursor-pointer"
                        >
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-stone-100">
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-stone-50/80 text-[10px] uppercase tracking-wider text-stone-500 border-b border-stone-200/80">
                                <th className="py-2 px-4">Pagto</th>
                                <th className="py-2 px-3">Cliente / Embarcação</th>
                                <th className="py-2 px-3">Descrição / Categoria</th>
                                <th className="py-2 px-3">Asaas</th>
                                <th className="py-2 px-3 text-right">Bruto</th>
                                <th className="py-2 px-3 text-right">Taxa</th>
                                <th className="py-2 px-4 text-right">Líquido</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {(lote.itens || []).map((it) => (
                                <tr key={it.id} className="hover:bg-stone-50/70">
                                  <td className="py-2 px-4 whitespace-nowrap text-stone-600 tabular-nums">
                                    {formatDateBR(it.dataPagamento)}
                                  </td>
                                  <td className="py-2 px-3">
                                    <span className="font-semibold text-stone-900">{it.clienteNome}</span>
                                    {it.embarcacaoNome && (
                                      <span className="text-[11px] text-stone-400 ml-1.5">({it.embarcacaoNome})</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-stone-700">{it.descricao}</td>
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono text-[10px] text-stone-500">
                                        {it.asaasPaymentId || '-'}
                                      </span>
                                      {it.asaasPaymentUrl && (
                                        <a
                                          href={it.asaasPaymentUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-blue-600 hover:text-blue-800"
                                          title="Abrir cobrança no Asaas"
                                        >
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums text-stone-700">{fmtMoney(it.valorBruto)}</td>
                                  <td className="py-2 px-3 text-right tabular-nums text-amber-700">{fmtMoney(it.taxaGateway)}</td>
                                  <td className="py-2 px-4 text-right tabular-nums font-bold text-stone-900">{fmtMoney(it.valorLiquido)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Lote Item Cards */}
                        <div className="md:hidden divide-y divide-stone-100">
                          {(lote.itens || []).map((it) => (
                            <div key={`m-${it.id}`} className="p-3.5 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-stone-900 truncate">{it.clienteNome}</p>
                                  {it.embarcacaoNome && (
                                    <p className="text-[11px] text-stone-500 truncate">{it.embarcacaoNome}</p>
                                  )}
                                  <p className="text-[11px] text-stone-700 truncate mt-0.5">{it.descricao}</p>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="text-sm font-bold text-stone-900 tabular-nums">{fmtMoney(it.valorLiquido)}</p>
                                  <p className="text-[10px] text-stone-400 tabular-nums">
                                    Bruto {fmtMoney(it.valorBruto)} • Taxa {fmtMoney(it.taxaGateway)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-stone-500">
                                <span className="tabular-nums font-medium">{formatDateBR(it.dataPagamento)}</span>
                                {it.asaasPaymentUrl && (
                                  <a
                                    href={it.asaasPaymentUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 inline-flex items-center gap-1 font-semibold"
                                  >
                                    <span>Asaas</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DESTINOS & CHAVES PIX */}
      {subTab === 'destinos' && (
        <div className="bg-white rounded-xl border border-stone-200/90 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-stone-900">Contas Destino & Chaves PIX</h3>
              <p className="text-xs text-stone-500">
                Configure as instituições, tags de descrição no Asaas e chaves PIX para cada tipo de cobrança
              </p>
            </div>
            <button
              type="button"
              onClick={() => openDestinoEdit()}
              className="h-8 px-3 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Destino
            </button>
          </div>

          <div className="divide-y divide-stone-100">
            {allDestinos.map((d) => {
              const badge = getBadgeClasses(d.corBadge);
              const contaVinc = contasBancarias.find((c) => c.id === d.contaBancariaId);
              return (
                <div key={d.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.pill}`}>
                        {d.instituicao}
                      </span>
                      <span className="text-sm font-bold text-stone-900">{d.nome}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-stone-100 text-stone-600">
                        [{d.tagCurta}]
                      </span>
                      {!d.ativo && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                          Inativo
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                      <span>
                        Chave PIX ({d.tipoChavePix}): <code className="font-mono text-stone-800">{d.chavePix}</code>
                      </span>
                      {contaVinc && (
                        <span className="inline-flex items-center gap-1">
                          <Landmark className="w-3 h-3" /> {contaVinc.nome} ({contaVinc.empresa})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(d.chavePix, `dest_${d.id}`)}
                      className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === `dest_${d.id}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => openDestinoEdit(d)}
                      className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR REPASSE + COMPROVANTE */}
      {repasseModalBucket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-stone-900">Registrar Repasse PIX</h3>
                <p className="text-xs text-stone-500">
                  {repasseModalBucket.destino.instituicao} — {repasseModalBucket.destino.nome} ({modalTotals.count}{' '}
                  {modalTotals.count === 1 ? 'título' : 'títulos'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRepasseModalBucket(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRepasse} className="p-4 sm:p-5 space-y-4 max-h-[86dvh] overflow-y-auto">
              {/* Chave PIX copy box */}
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-stone-500">
                    Chave PIX Destino ({repasseModalBucket.destino.instituicao})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(repasseModalBucket.destino.chavePix, 'modal_pix')}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-mx-ink hover:underline cursor-pointer"
                  >
                    {copiedKey === 'modal_pix' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === 'modal_pix' ? 'Copiada!' : 'Copiar Chave'}
                  </button>
                </div>
                <p className="font-mono text-xs text-stone-900 break-all">{repasseModalBucket.destino.chavePix}</p>
              </div>

              {/* Valor Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-stone-700">Valor a Transferir</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setRepasseTipoValor('liquido')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      repasseTipoValor === 'liquido'
                        ? 'border-mx-ink bg-mx-ink/5 ring-1 ring-mx-ink'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase text-stone-500">Líquido</p>
                    <p className="text-xs font-bold text-stone-900 tabular-nums mt-0.5">
                      {fmtMoney(modalTotals.liquido)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRepasseTipoValor('bruto')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      repasseTipoValor === 'bruto'
                        ? 'border-mx-ink bg-mx-ink/5 ring-1 ring-mx-ink'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase text-stone-500">Bruto</p>
                    <p className="text-xs font-bold text-stone-900 tabular-nums mt-0.5">
                      {fmtMoney(modalTotals.bruto)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRepasseTipoValor('custom');
                      if (!repasseValorCustom) setRepasseValorCustom(modalTotals.liquido.toFixed(2));
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      repasseTipoValor === 'custom'
                        ? 'border-mx-ink bg-mx-ink/5 ring-1 ring-mx-ink'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase text-stone-500">Outro Valor</p>
                    <p className="text-xs font-semibold text-stone-600 mt-0.5">Informar</p>
                  </button>
                </div>

                {repasseTipoValor === 'custom' && (
                  <input
                    type="text"
                    value={repasseValorCustom}
                    onChange={(e) => setRepasseValorCustom(e.target.value)}
                    placeholder="Ex: 1500.00"
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-sm font-semibold text-stone-900"
                  />
                )}

                <div className="flex items-center justify-between text-xs text-stone-500 pt-1">
                  <span>Taxas Asaas do lote: {fmtMoney(modalTotals.taxas)}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(modalValorTransferir.toFixed(2).replace('.', ','), 'modal_val')}
                    className="inline-flex items-center gap-1 font-bold text-mx-ink hover:underline cursor-pointer"
                  >
                    {copiedKey === 'modal_val' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === 'modal_val' ? 'Valor copiado!' : `Copiar ${fmtMoney(modalValorTransferir)}`}
                  </button>
                </div>
              </div>

              {/* Data Repasse */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Data da Transferência</label>
                <input
                  type="date"
                  required
                  value={repasseData}
                  onChange={(e) => setRepasseData(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs font-medium text-stone-900"
                />
              </div>

              {/* Comprovante Upload */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Comprovante da Transferência PIX (Imagem ou PDF)
                </label>
                {repasseCompUrl ? (
                  <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span className="text-xs font-semibold text-emerald-900 truncate">
                        {repasseCompNome || 'Comprovante anexado'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewComprovante({
                            url: repasseCompUrl,
                            nome: repasseCompNome,
                            titulo: 'Prévia do Comprovante',
                          })
                        }
                        className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                      >
                        Visualizar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepasseCompUrl('');
                          setRepasseCompNome('');
                        }}
                        className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-stone-300 hover:border-mx-ink/50 bg-stone-50/70 cursor-pointer transition-colors">
                    <Upload className="w-5 h-5 text-stone-400 mb-1" />
                    <span className="text-xs font-semibold text-stone-700">
                      {uploadingModalComp ? 'Enviando comprovante...' : 'Clique para anexar o comprovante do PIX'}
                    </span>
                    <span className="text-[11px] text-stone-400 mt-0.5">
                      PNG, JPG, WEBP ou PDF (opcional — também pode anexar depois)
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      disabled={uploadingModalComp}
                      onChange={handleModalComprovanteUpload}
                    />
                  </label>
                )}
              </div>

              {/* Observação */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Observação (Opcional)</label>
                <textarea
                  rows={2}
                  value={repasseObs}
                  onChange={(e) => setRepasseObs(e.target.value)}
                  placeholder="Ex: PIX enviado às 17:30 para conta Inter..."
                  className="w-full p-2.5 rounded-lg border border-stone-300 text-xs text-stone-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setRepasseModalBucket(null)}
                  className="h-9 px-4 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingLote || uploadingModalComp}
                  className="h-9 px-4 rounded-lg bg-mx-ink hover:bg-mx-ink-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {submittingLote ? 'Salvando...' : 'Confirmar Repasse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PREVIEW COMPROVANTE */}
      {previewComprovante && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs">
          <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between">
              <div className="min-w-0 pr-4">
                <h3 className="text-sm font-bold text-stone-900 truncate">{previewComprovante.titulo}</h3>
                {previewComprovante.nome && (
                  <p className="text-[11px] text-stone-400 truncate">{previewComprovante.nome}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewComprovante.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir / Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewComprovante(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-stone-100 flex-1 overflow-auto flex items-center justify-center min-h-[380px]">
              {/\.pdf(\?|$)/i.test(previewComprovante.url) || /\.pdf$/i.test(previewComprovante.nome || '') ? (
                <iframe
                  src={previewComprovante.url}
                  title="Comprovante PDF"
                  className="w-full h-[65vh] rounded-lg border border-stone-200 bg-white"
                />
              ) : (
                <img
                  src={previewComprovante.url}
                  alt="Comprovante PIX"
                  className="max-w-full max-h-[70vh] rounded-lg shadow-sm object-contain bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR ESTORNO */}
      {confirmEstornoLote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-stone-200 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">Estornar Lote de Repasse?</h3>
                <p className="text-xs text-stone-500 mt-1">
                  O registro de transferência para <strong>{confirmEstornoLote.instituicao}</strong> ({fmtMoney(confirmEstornoLote.valorTransferido)}) será removido e os {confirmEstornoLote.quantidadeItens} pagamentos voltarão para a fila de Pendentes.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmEstornoLote(null)}
                className="h-9 px-4 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={estornando}
                onClick={handleConfirmEstorno}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                {estornando ? 'Estornando...' : 'Confirmar Estorno'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DESTINO PIX */}
      {destinoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">
                {destinoForm.id ? 'Editar Destino & Chave PIX' : 'Novo Destino & Chave PIX'}
              </h3>
              <button
                type="button"
                onClick={() => setDestinoModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDestino} className="p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Instituição / Banco</label>
                  <input
                    required
                    type="text"
                    value={destinoForm.instituicao || ''}
                    onChange={(e) => setDestinoForm((p) => ({ ...p, instituicao: e.target.value }))}
                    placeholder="Ex: Inter, Vale Administradora..."
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Tipo de Cobrança</label>
                  <input
                    required
                    type="text"
                    value={destinoForm.nome || ''}
                    onChange={(e) =>
                      setDestinoForm((p) => ({ ...p, nome: e.target.value, tipoCobranca: e.target.value }))
                    }
                    placeholder="Ex: Peças e Serviços"
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Tag no Asaas</label>
                  <input
                    required
                    type="text"
                    value={destinoForm.tagCurta || ''}
                    onChange={(e) => setDestinoForm((p) => ({ ...p, tagCurta: e.target.value.toUpperCase() }))}
                    placeholder="Ex: INTER-SERVICOS"
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Tipo Chave PIX</label>
                  <select
                    value={destinoForm.tipoChavePix || 'EVP'}
                    onChange={(e) => setDestinoForm((p) => ({ ...p, tipoChavePix: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs bg-white"
                  >
                    <option value="EVP">Chave Aleatória (EVP)</option>
                    <option value="CNPJ">CNPJ</option>
                    <option value="CPF">CPF</option>
                    <option value="EMAIL">E-mail</option>
                    <option value="PHONE">Telefone</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Chave PIX</label>
                <input
                  required
                  type="text"
                  value={destinoForm.chavePix || ''}
                  onChange={(e) => setDestinoForm((p) => ({ ...p, chavePix: e.target.value }))}
                  placeholder="Chave PIX completa"
                  className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Conta Bancária no Sistema</label>
                  <select
                    value={destinoForm.contaBancariaId || ''}
                    onChange={(e) => setDestinoForm((p) => ({ ...p, contaBancariaId: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs bg-white"
                  >
                    <option value="">Sem vínculo automático</option>
                    {contasBancarias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome} ({c.empresa})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">Cor do Badge</label>
                  <select
                    value={destinoForm.corBadge || 'indigo'}
                    onChange={(e) => setDestinoForm((p) => ({ ...p, corBadge: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 text-xs bg-white"
                  >
                    <option value="orange">Laranja (Inter)</option>
                    <option value="blue">Azul (Vale Adm)</option>
                    <option value="cyan">Ciano (Marina)</option>
                    <option value="violet">Roxo (Mexicano)</option>
                    <option value="amber">Âmbar (Cappta)</option>
                    <option value="indigo">Padrão</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={destinoForm.ativo !== false}
                  onChange={(e) => setDestinoForm((p) => ({ ...p, ativo: e.target.checked }))}
                  className="w-4 h-4 rounded border-stone-300"
                />
                Destino ativo
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setDestinoModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingDestino}
                  className="h-9 px-4 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingDestino ? 'Salvando...' : 'Salvar Destino'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
