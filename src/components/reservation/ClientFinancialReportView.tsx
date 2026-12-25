import React, { useMemo, useState, useEffect } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Copy,
  CheckCheck,
  ExternalLink,
  QrCode,
  Receipt,
  CreditCard,
  FileText,
  Smartphone,
  Search,
  X,
  Wallet,
  Banknote,
} from 'lucide-react';
import { Cliente, TransacaoFinanceira } from '../../types';
import {
  getTodayBrasiliaStr,
  isTransactionClosed,
  isTransactionStrictlyOverdue,
  isTransactionBlockingClient,
  isTransactionDueToday,
  getTransactionBaseAmount,
  normalizeDueDateYMD,
} from '../../utils/financeOverdue';
import { Badge, Button, Checkbox, Input } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ClientFinancialSummaryData {
  transactions: TransacaoFinanceira[];
  receivables: TransacaoFinanceira[];
  openReceivables: TransacaoFinanceira[];
  overdueReceivables: TransacaoFinanceira[];
  blockingReceivables: TransacaoFinanceira[];
  paidReceivables: TransacaoFinanceira[];
  totalVencido: number;
  totalEmAberto: number;
  totalPago: number;
  hasBlockingDebt: boolean;
}

export const EMPTY_CLIENT_FINANCIAL_SUMMARY: ClientFinancialSummaryData = {
  transactions: [],
  receivables: [],
  openReceivables: [],
  overdueReceivables: [],
  blockingReceivables: [],
  paidReceivables: [],
  totalVencido: 0,
  totalEmAberto: 0,
  totalPago: 0,
  hasBlockingDebt: false,
};

export function computeClientFinancialSummary(
  transactions: TransacaoFinanceira[],
  todayStr: string = getTodayBrasiliaStr()
): ClientFinancialSummaryData {
  const list = Array.isArray(transactions) ? transactions : [];
  const receivables = list.filter(
    (t) => !t.tipo || String(t.tipo).toLowerCase().trim() === 'receita'
  );

  const sortByDueAsc = (a: TransacaoFinanceira, b: TransacaoFinanceira) => {
    const da = normalizeDueDateYMD(a.dataVencimento) || '9999-99-99';
    const db = normalizeDueDateYMD(b.dataVencimento) || '9999-99-99';
    return da.localeCompare(db);
  };

  const openReceivables: TransacaoFinanceira[] = [];
  const overdueReceivables: TransacaoFinanceira[] = [];
  const blockingReceivables: TransacaoFinanceira[] = [];
  const paidReceivables: TransacaoFinanceira[] = [];

  let totalVencido = 0;
  let totalEmAberto = 0;
  let totalPago = 0;

  for (const tx of receivables) {
    const st = String(tx.status || '').toLowerCase().trim();
    if (st === 'pago' || st === 'realizado') {
      paidReceivables.push(tx);
      totalPago += Number(tx.valorPago || tx.valor || 0);
      continue;
    }
    if (isTransactionClosed(tx)) {
      continue;
    }

    const baseVal = getTransactionBaseAmount(tx);
    openReceivables.push(tx);
    totalEmAberto += baseVal;

    if (isTransactionStrictlyOverdue(tx, todayStr)) {
      overdueReceivables.push(tx);
      totalVencido += baseVal;
    }
    if (isTransactionBlockingClient(tx, todayStr)) {
      blockingReceivables.push(tx);
    }
  }

  openReceivables.sort(sortByDueAsc);
  overdueReceivables.sort(sortByDueAsc);
  blockingReceivables.sort(sortByDueAsc);
  paidReceivables.sort((a, b) => sortByDueAsc(b, a));

  return {
    transactions: list,
    receivables,
    openReceivables,
    overdueReceivables,
    blockingReceivables,
    paidReceivables,
    totalVencido,
    totalEmAberto,
    totalPago,
    hasBlockingDebt: blockingReceivables.length > 0,
  };
}

export function formatBRL(value: number): string {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatDateBR(raw?: string | null): string {
  const ymd = normalizeDueDateYMD(raw);
  if (!ymd) return 'Sem data';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function getDaysOverdue(raw: string | undefined, todayStr: string): number {
  const ymd = normalizeDueDateYMD(raw);
  if (!ymd || ymd >= todayStr) return 0;
  const [y1, m1, d1] = ymd.split('-').map(Number);
  const [y2, m2, d2] = todayStr.split('-').map(Number);
  const t1 = new Date(y1, m1 - 1, d1, 12, 0, 0).getTime();
  const t2 = new Date(y2, m2 - 1, d2, 12, 0, 0).getTime();
  return Math.max(0, Math.round((t2 - t1) / (1000 * 60 * 60 * 24)));
}

type ReportFilterTab = 'overdue' | 'open' | 'paid' | 'all';
type BillingTypeOption = 'PIX' | 'BOLETO' | 'CREDIT_CARD' | 'UNDEFINED';

interface AsaasInvoiceResult {
  asaasPaymentId?: string;
  asaasPaymentUrl: string;
  finalValue: number;
  reused?: boolean;
  qrCode?: {
    encodedImage?: string;
    payload?: string;
  } | null;
}

export interface ClientFinancialReportViewProps {
  client: Cliente;
  summary: ClientFinancialSummaryData;
  loading: boolean;
  error: string | null;
  initialMode: 'report' | 'invoice';
  onBack: () => void;
  onRefresh: () => void;
  onInvoiceGenerated: () => void;
  blockReason?: string | null;
}

export default function ClientFinancialReportView({
  client,
  summary,
  loading,
  error,
  initialMode,
  onBack,
  onRefresh,
  onInvoiceGenerated,
  blockReason,
}: ClientFinancialReportViewProps) {
  const todayStr = useMemo(() => getTodayBrasiliaStr(), []);

  const [viewMode, setViewMode] = useState<'report' | 'invoice'>(initialMode);
  const [filterTab, setFilterTab] = useState<ReportFilterTab>(() =>
    summary.overdueReceivables.length > 0 ? 'overdue' : 'open'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (summary.overdueReceivables.length > 0) {
      return summary.overdueReceivables.map((t) => t.id);
    }
    return summary.openReceivables.map((t) => t.id);
  });

  // Keep default selection fresh when summary arrives after opening
  useEffect(() => {
    if (selectedIds.length === 0 && summary.openReceivables.length > 0) {
      if (summary.overdueReceivables.length > 0) {
        setSelectedIds(summary.overdueReceivables.map((t) => t.id));
        setFilterTab('overdue');
      } else {
        setSelectedIds(summary.openReceivables.map((t) => t.id));
        setFilterTab('open');
      }
    }
  }, [summary.openReceivables.length, summary.overdueReceivables.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Invoice generation state
  const [billingType, setBillingType] = useState<BillingTypeOption>('PIX');
  const [forceNew, setForceNew] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [asaasResult, setAsaasResult] = useState<AsaasInvoiceResult | null>(null);

  // Copy states
  const [copiedTxId, setCopiedTxId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);

  const openIdSet = useMemo(
    () => new Set(summary.openReceivables.map((t) => t.id)),
    [summary.openReceivables]
  );

  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => openIdSet.has(id)),
    [selectedIds, openIdSet]
  );

  const selectedTotalBase = useMemo(() => {
    const idSet = new Set(effectiveSelectedIds);
    return summary.openReceivables
      .filter((t) => idSet.has(t.id))
      .reduce((acc, t) => acc + getTransactionBaseAmount(t), 0);
  }, [effectiveSelectedIds, summary.openReceivables]);

  const filteredList = useMemo(() => {
    const base =
      filterTab === 'overdue'
        ? summary.overdueReceivables
        : filterTab === 'open'
          ? summary.openReceivables
          : filterTab === 'paid'
            ? summary.paidReceivables
            : summary.receivables;

    const q = searchQuery
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (!q) return base;
    return base.filter((t) => {
      const hay = `${t.descricao || ''} ${t.categoria || ''} ${t.empresa || ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [filterTab, searchQuery, summary]);

  const toggleSelectTx = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopyText = async (text: string, onDone: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone();
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        onDone();
      } catch {}
      document.body.removeChild(el);
    }
  };

  const handleOpenInvoiceForSingle = (txId: string) => {
    setSelectedIds([txId]);
    setGenerateError(null);
    setAsaasResult(null);
    setViewMode('invoice');
  };

  const handleGenerateInvoice = async () => {
    if (effectiveSelectedIds.length === 0) {
      setGenerateError('Selecione ao menos um título em aberto para gerar a fatura.');
      return;
    }

    setGenerateError(null);
    setIsGenerating(true);

    try {
      const token =
        localStorage.getItem('admin_token') || localStorage.getItem('marina_token');
      const res = await fetch('/api/financeiro/transacoes/gerar-asaas-lote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          clienteId: client.id,
          transacoesIds: effectiveSelectedIds,
          billingType,
          forceNew,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setGenerateError(
          data?.message || `Erro ao gerar cobrança (HTTP ${res.status}). Verifique CPF/cadastro do cliente.`
        );
        return;
      }

      setAsaasResult({
        asaasPaymentId: data.asaasPaymentId,
        asaasPaymentUrl: data.asaasPaymentUrl,
        finalValue: Number(data.finalValue || selectedTotalBase),
        reused: Boolean(data.reused),
        qrCode: data.qrCode || null,
      });

      if (data.asaasPaymentUrl) {
        handleCopyText(data.asaasPaymentUrl, () => {
          setCopiedLink(true);
          setTimeout(() => setCopiedLink(false), 2500);
        });
      }

      onInvoiceGenerated();
    } catch (err: any) {
      setGenerateError(err?.message || 'Erro de conexão ao gerar fatura no Asaas.');
    } finally {
      setIsGenerating(false);
    }
  };

  const cleanPhone = String(client.telefone || '').replace(/\D/g, '');
  const whatsappUrl = useMemo(() => {
    if (!asaasResult?.asaasPaymentUrl || cleanPhone.length < 10) return null;
    const phoneWithCountry = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    const msg = [
      `Olá, ${client.nome}!`,
      `Segue o link da sua fatura consolidada no valor de ${formatBRL(asaasResult.finalValue)}:`,
      asaasResult.asaasPaymentUrl,
      asaasResult.qrCode?.payload ? `\nPIX Copia e Cola:\n${asaasResult.qrCode.payload}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(msg)}`;
  }, [asaasResult, cleanPhone, client.nome]);

  const isInadimplente =
    summary.hasBlockingDebt ||
    summary.overdueReceivables.length > 0 ||
    client.statusFinanceiro === 'inadimplente';

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-background">
      {/* Sub-header */}
      <div className="px-4 sm:px-6 py-3 border-b border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            className="min-h-[44px] px-3.5 rounded-xl font-semibold touch-manipulation shrink-0"
          >
            <ArrowLeft className="size-4" />
            <span>Voltar para a Reserva</span>
          </Button>

          <div className="min-w-0 hidden sm:block">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground truncate">{client.nome}</h3>
              {isInadimplente ? (
                <Badge variant="destructive" className="text-[10px]">
                  Inadimplente
                </Badge>
              ) : summary.openReceivables.length > 0 ? (
                <Badge variant="warning" className="text-[10px]">
                  Em Aberto
                </Badge>
              ) : (
                <Badge variant="success" className="text-[10px]">
                  Em Dia
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              CPF: {client.cpf || 'Não informado'}
              {client.telefone ? ` • ${client.telefone}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'invoice' && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setViewMode('report')}
              className="min-h-[44px] px-3 rounded-xl text-xs font-semibold touch-manipulation"
            >
              <FileText className="size-4" />
              <span>Ver Relatório</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onRefresh}
            disabled={loading}
            className="min-w-[44px] min-h-[44px] rounded-xl touch-manipulation"
            aria-label="Atualizar financeiro"
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4 subtle-scrollbar">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <span className="font-bold block">Falha ao consultar lançamentos</span>
              <span className="opacity-90">{error}</span>
            </div>
          </div>
        )}

        {(blockReason || client.observacoesFinanceiras) && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              {blockReason && <p className="font-bold">{blockReason}</p>}
              {client.observacoesFinanceiras && (
                <p className="opacity-90">{client.observacoesFinanceiras}</p>
              )}
            </div>
          </div>
        )}

        {/* Mode 1: FULL REPORT */}
        {viewMode === 'report' && (
          <>
            {/* 4 KPI cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5">
                <span className="text-[10px] uppercase font-bold text-rose-700 dark:text-rose-300 tracking-wider block">
                  Total Vencido
                </span>
                <p className="text-base sm:text-lg font-black text-rose-700 dark:text-rose-300 tabular-nums mt-0.5">
                  {formatBRL(summary.totalVencido)}
                </p>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {summary.overdueReceivables.length}{' '}
                  {summary.overdueReceivables.length === 1 ? 'título' : 'títulos'}
                </span>
              </div>

              <div className="rounded-xl border border-border bg-card p-3.5">
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                  Total em Aberto
                </span>
                <p className="text-base sm:text-lg font-black text-foreground tabular-nums mt-0.5">
                  {formatBRL(summary.totalEmAberto)}
                </p>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {summary.openReceivables.length}{' '}
                  {summary.openReceivables.length === 1 ? 'título' : 'títulos'}
                </span>
              </div>

              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
                <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300 tracking-wider block">
                  Total Liquidado
                </span>
                <p className="text-base sm:text-lg font-black text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                  {formatBRL(summary.totalPago)}
                </p>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {summary.paidReceivables.length}{' '}
                  {summary.paidReceivables.length === 1 ? 'pago' : 'pagos'}
                </span>
              </div>

              <div className="rounded-xl border border-border bg-card p-3.5">
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                  Lançamentos
                </span>
                <p className="text-base sm:text-lg font-black text-foreground tabular-nums mt-0.5">
                  {summary.receivables.length}
                </p>
                <span className="text-[11px] text-muted-foreground">Receitas do cliente</span>
              </div>
            </div>

            {/* Filter Tabs + Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'overdue', label: 'Vencidos', count: summary.overdueReceivables.length },
                    { id: 'open', label: 'Em Aberto', count: summary.openReceivables.length },
                    { id: 'paid', label: 'Pagos', count: summary.paidReceivables.length },
                    { id: 'all', label: 'Todos', count: summary.receivables.length },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={cn(
                      'min-h-[40px] px-3 rounded-xl text-xs font-bold border transition-all touch-manipulation cursor-pointer inline-flex items-center gap-1.5 tabular-nums',
                      filterTab === tab.id
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        'px-1.5 py-0.5 rounded-md text-[10px]',
                        filterTab === tab.id ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar descrição, categoria..."
                  className="h-10 pl-9 pr-8 text-xs rounded-xl"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 size-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Limpar busca"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Quick selection actions */}
            {summary.openReceivables.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground font-medium">Seleção rápida:</span>
                {summary.overdueReceivables.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(summary.overdueReceivables.map((t) => t.id))}
                    className="min-h-[36px] px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-500/15 cursor-pointer touch-manipulation"
                  >
                    Selecionar Vencidos ({summary.overdueReceivables.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIds(summary.openReceivables.map((t) => t.id))}
                  className="min-h-[36px] px-2.5 rounded-lg border border-border bg-card text-foreground font-semibold hover:bg-muted cursor-pointer touch-manipulation"
                >
                  Selecionar Em Aberto ({summary.openReceivables.length})
                </button>
                {effectiveSelectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="min-h-[36px] px-2.5 rounded-lg text-muted-foreground hover:text-foreground font-semibold cursor-pointer touch-manipulation"
                  >
                    Limpar seleção
                  </button>
                )}
              </div>
            )}

            {/* Transaction list */}
            {loading && summary.receivables.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-16 rounded-xl border border-border bg-muted/50 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-8 text-center space-y-1">
                <Wallet className="size-6 text-muted-foreground mx-auto opacity-60" />
                <p className="text-sm font-semibold text-foreground">
                  Nenhum lançamento encontrado
                </p>
                <p className="text-xs text-muted-foreground">
                  Altere o filtro acima ou atualize os dados financeiros.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
                {filteredList.map((tx) => {
                  const st = String(tx.status || '').toLowerCase().trim();
                  const isPaid = st === 'pago' || st === 'realizado';
                  const isClosed = isTransactionClosed(tx);
                  const isOverdue = !isClosed && isTransactionStrictlyOverdue(tx, todayStr);
                  const isDueToday = !isClosed && isTransactionDueToday(tx, todayStr);
                  const daysLate = isOverdue ? getDaysOverdue(tx.dataVencimento, todayStr) : 0;
                  const val = isPaid
                    ? Number(tx.valorPago || tx.valor || 0)
                    : getTransactionBaseAmount(tx);
                  const isSelected = effectiveSelectedIds.includes(tx.id);

                  return (
                    <div
                      key={tx.id}
                      className={cn(
                        'min-h-[64px] p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors',
                        isSelected && 'bg-primary/5',
                        !isSelected && isOverdue && 'bg-rose-500/[0.03]'
                      )}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {!isClosed ? (
                          <label className="pt-0.5 flex items-center justify-center min-w-[28px] min-h-[28px] cursor-pointer touch-manipulation">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleSelectTx(tx.id)}
                              aria-label={`Selecionar ${tx.descricao}`}
                            />
                          </label>
                        ) : (
                          <span className="size-7 flex items-center justify-center shrink-0 pt-0.5">
                            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                          </span>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs sm:text-sm font-bold text-foreground leading-snug break-words">
                            {tx.descricao || tx.categoria || 'Lançamento'}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                            <span className="tabular-nums font-medium">
                              Venc: {formatDateBR(tx.dataVencimento)}
                            </span>
                            {tx.categoria && <span>• {tx.categoria}</span>}
                            {tx.empresa && <span>• {tx.empresa}</span>}
                            {isPaid ? (
                              <Badge variant="success" className="text-[10px] py-0 px-1.5">
                                Pago
                              </Badge>
                            ) : isOverdue ? (
                              <Badge variant="destructive" className="text-[10px] py-0 px-1.5 tabular-nums">
                                Vencido há {daysLate}d
                              </Badge>
                            ) : isDueToday ? (
                              <Badge variant="warning" className="text-[10px] py-0 px-1.5">
                                Vence hoje
                              </Badge>
                            ) : !isClosed ? (
                              <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                                A vencer
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 pl-10 sm:pl-0 shrink-0">
                        <span
                          className={cn(
                            'text-sm font-black tabular-nums',
                            isPaid
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isOverdue
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-foreground'
                          )}
                        >
                          {formatBRL(val)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {tx.asaasPaymentUrl && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="min-w-[38px] min-h-[38px] rounded-lg touch-manipulation"
                                title="Copiar link da fatura"
                                onClick={() =>
                                  handleCopyText(tx.asaasPaymentUrl!, () => {
                                    setCopiedTxId(tx.id);
                                    setTimeout(() => setCopiedTxId(null), 2000);
                                  })
                                }
                              >
                                {copiedTxId === tx.id ? (
                                  <CheckCheck className="size-4 text-emerald-600" />
                                ) : (
                                  <Copy className="size-4" />
                                )}
                              </Button>
                              <a
                                href={tx.asaasPaymentUrl}
                                target="_blank"
                                rel="noreferrer"
                                title="Abrir fatura"
                                className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-muted text-foreground transition-colors touch-manipulation"
                              >
                                <ExternalLink className="size-4" />
                              </a>
                            </>
                          )}

                          {!isClosed && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenInvoiceForSingle(tx.id)}
                              className="min-h-[38px] px-2.5 rounded-lg text-xs font-semibold touch-manipulation"
                            >
                              <Receipt className="size-3.5" />
                              <span>Fatura</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Mode 2: INVOICE GENERATOR */}
        {viewMode === 'invoice' && (
          <div className="max-w-2xl mx-auto space-y-4">
            {!asaasResult ? (
              <>
                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-foreground">
                        Títulos incluídos na fatura
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Marque os títulos em aberto que serão consolidados em uma cobrança Asaas.
                      </p>
                    </div>
                    <Badge variant="secondary" className="text-xs tabular-nums shrink-0">
                      {effectiveSelectedIds.length} sel.
                    </Badge>
                  </div>

                  {summary.openReceivables.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      Este cliente não possui títulos em aberto para cobrança.
                    </div>
                  ) : (
                    <div className="rounded-lg border border-border divide-y divide-border max-h-56 overflow-y-auto subtle-scrollbar">
                      {summary.openReceivables.map((tx) => {
                        const checked = effectiveSelectedIds.includes(tx.id);
                        const isOverdue = isTransactionStrictlyOverdue(tx, todayStr);
                        return (
                          <label
                            key={tx.id}
                            className={cn(
                              'min-h-[52px] px-3 py-2 flex items-center gap-3 cursor-pointer touch-manipulation transition-colors',
                              checked ? 'bg-primary/5' : 'hover:bg-muted/50'
                            )}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleSelectTx(tx.id)}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-foreground truncate">
                                {tx.descricao || tx.categoria || 'Cobrança'}
                              </p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                Venc: {formatDateBR(tx.dataVencimento)}
                                {isOverdue && (
                                  <span className="text-rose-600 dark:text-rose-400 font-semibold ml-1.5">
                                    • Vencido
                                  </span>
                                )}
                              </p>
                            </div>
                            <span className="text-xs font-black tabular-nums text-foreground shrink-0">
                              {formatBRL(getTransactionBaseAmount(tx))}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-border text-sm">
                    <span className="font-semibold text-muted-foreground">Total base selecionado</span>
                    <span className="font-black text-foreground tabular-nums">
                      {formatBRL(selectedTotalBase)}
                    </span>
                  </div>
                </div>

                {/* Payment Method cards */}
                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <h4 className="text-sm font-bold text-foreground">Forma de pagamento (Asaas)</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'PIX',
                          label: 'PIX',
                          desc: 'Baixa instantânea + QR Code',
                          icon: QrCode,
                        },
                        {
                          id: 'BOLETO',
                          label: 'Boleto Bancário',
                          desc: 'Registro bancário tradicional',
                          icon: Banknote,
                        },
                        {
                          id: 'CREDIT_CARD',
                          label: 'Cartão de Crédito',
                          desc: 'Link para pagamento no cartão',
                          icon: CreditCard,
                        },
                        {
                          id: 'UNDEFINED',
                          label: 'Cliente Escolhe',
                          desc: 'Opção aberta na página da fatura',
                          icon: Receipt,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = billingType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBillingType(opt.id)}
                          className={cn(
                            'min-h-[56px] p-3 rounded-xl border text-left flex items-center gap-3 transition-all touch-manipulation cursor-pointer',
                            active
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-card hover:bg-muted/50'
                          )}
                        >
                          <div
                            className={cn(
                              'size-10 rounded-lg flex items-center justify-center shrink-0',
                              active
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground'
                            )}
                          >
                            <Icon className="size-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground">{opt.label}</p>
                            <p className="text-[11px] text-muted-foreground leading-tight">
                              {opt.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <label className="flex items-center gap-2.5 pt-2 min-h-[40px] cursor-pointer touch-manipulation">
                    <Checkbox
                      checked={forceNew}
                      onCheckedChange={(v) => setForceNew(v === true)}
                    />
                    <span className="text-xs text-muted-foreground font-medium">
                      Forçar geração de nova cobrança (gerar novo link no Asaas)
                    </span>
                  </label>
                </div>

                {generateError && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <span>{generateError}</span>
                  </div>
                )}

                <Button
                  type="button"
                  onClick={handleGenerateInvoice}
                  disabled={isGenerating || effectiveSelectedIds.length === 0}
                  className="w-full h-12 rounded-xl text-sm font-bold touch-manipulation"
                >
                  {isGenerating ? (
                    <>
                      <RefreshCw className="size-4 animate-spin" />
                      <span>Emitindo fatura no Asaas...</span>
                    </>
                  ) : (
                    <>
                      <Receipt className="size-4" />
                      <span>
                        Emitir Fatura no Asaas ({effectiveSelectedIds.length}{' '}
                        {effectiveSelectedIds.length === 1 ? 'título' : 'títulos'})
                      </span>
                    </>
                  )}
                </Button>
              </>
            ) : (
              /* Success Result Card */
              <div className="rounded-2xl border border-emerald-500/30 bg-card p-5 space-y-5 shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="size-11 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="size-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-base font-bold text-foreground">
                      Fatura Gerada com Sucesso!
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {asaasResult.reused
                        ? 'Cobrança ativa reutilizada para evitar duplicidade.'
                        : 'Nova cobrança emitida no gateway Asaas e vinculada aos títulos.'}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-muted/50 border border-border p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      Cliente
                    </span>
                    <span className="text-sm font-bold text-foreground">{client.nome}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      Valor Consolidado
                    </span>
                    <span className="text-lg font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatBRL(asaasResult.finalValue)}
                    </span>
                  </div>
                </div>

                {/* Payment link */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground block">
                    Link de Pagamento / Fatura
                  </span>
                  <Input
                    type="text"
                    readOnly
                    value={asaasResult.asaasPaymentUrl}
                    className="h-11 font-mono text-xs select-all rounded-xl"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Button
                      type="button"
                      onClick={() =>
                        handleCopyText(asaasResult.asaasPaymentUrl, () => {
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2500);
                        })
                      }
                      className="min-h-[44px] rounded-xl font-bold touch-manipulation"
                    >
                      {copiedLink ? (
                        <CheckCheck className="size-4 text-emerald-300" />
                      ) : (
                        <Copy className="size-4" />
                      )}
                      <span>{copiedLink ? 'Link Copiado!' : 'Copiar Link'}</span>
                    </Button>

                    <a
                      href={asaasResult.asaasPaymentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[44px] rounded-xl border border-border bg-card hover:bg-muted text-foreground text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors touch-manipulation"
                    >
                      <ExternalLink className="size-4" />
                      <span>Abrir Fatura</span>
                    </a>
                  </div>
                </div>

                {/* PIX QR Code */}
                {(asaasResult.qrCode?.encodedImage || asaasResult.qrCode?.payload) && (
                  <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-sky-800 dark:text-sky-300">
                      <QrCode className="size-4" />
                      <span>PIX Instantâneo — Escaneie ou copie o código</span>
                    </div>

                    {asaasResult.qrCode?.encodedImage && (
                      <div className="flex flex-col items-center bg-white rounded-xl p-3 border border-border w-fit mx-auto">
                        <img
                          src={`data:image/png;base64,${asaasResult.qrCode.encodedImage}`}
                          alt="QR Code PIX"
                          className="size-48 rounded-lg"
                        />
                        <span className="text-[11px] font-medium text-stone-600 mt-1.5">
                          Aponte a câmera do app do banco
                        </span>
                      </div>
                    )}

                    {asaasResult.qrCode?.payload && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <Input
                          type="text"
                          readOnly
                          value={asaasResult.qrCode.payload}
                          className="h-11 font-mono text-[11px] flex-1 select-all rounded-xl bg-card"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            handleCopyText(asaasResult.qrCode!.payload!, () => {
                              setCopiedPix(true);
                              setTimeout(() => setCopiedPix(false), 2500);
                            })
                          }
                          className="min-h-[44px] rounded-xl font-bold shrink-0 touch-manipulation"
                        >
                          {copiedPix ? (
                            <CheckCheck className="size-4 text-emerald-600" />
                          ) : (
                            <Copy className="size-4" />
                          )}
                          <span>{copiedPix ? 'PIX Copiado!' : 'Copiar PIX'}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* WhatsApp action */}
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors touch-manipulation"
                  >
                    <Smartphone className="size-4" />
                    <span>Enviar Fatura por WhatsApp</span>
                  </a>
                )}

                <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setAsaasResult(null);
                      setGenerateError(null);
                    }}
                    className="flex-1 min-h-[44px] rounded-xl font-semibold touch-manipulation"
                  >
                    Gerar Outra Fatura
                  </Button>
                  <Button
                    type="button"
                    onClick={onBack}
                    className="flex-1 min-h-[44px] rounded-xl font-bold touch-manipulation"
                  >
                    Voltar para a Reserva
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Footer for report mode */}
      {viewMode === 'report' && (
        <div className="px-4 sm:px-6 py-3 border-t border-border bg-muted/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="text-xs">
            <span className="font-bold text-foreground tabular-nums">
              {effectiveSelectedIds.length}{' '}
              {effectiveSelectedIds.length === 1 ? 'título selecionado' : 'títulos selecionados'}
            </span>
            <span className="text-muted-foreground mx-1.5">•</span>
            <span className="text-muted-foreground">Total base: </span>
            <span className="font-black text-foreground tabular-nums">
              {formatBRL(selectedTotalBase)}
            </span>
          </div>

          <Button
            type="button"
            disabled={effectiveSelectedIds.length === 0}
            onClick={() => {
              setGenerateError(null);
              setAsaasResult(null);
              setViewMode('invoice');
            }}
            className="h-12 px-5 rounded-xl text-sm font-bold touch-manipulation shrink-0"
          >
            <Receipt className="size-4" />
            <span>Gerar Fatura (Asaas)</span>
          </Button>
        </div>
      )}
    </div>
  );
}
