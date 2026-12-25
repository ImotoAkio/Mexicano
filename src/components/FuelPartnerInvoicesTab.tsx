import React, { useMemo, useState } from 'react';
import {
  FileText,
  Printer,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  Droplets,
  Calendar,
  Building2,
  Anchor,
  Loader2,
  Upload,
  Plus,
  X,
  CreditCard,
  Clock,
  AlertCircle,
  Wrench,
} from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Textarea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Checkbox,
  KpiCard,
  EmptyState,
  useConfirm,
  toast,
} from './ui';
import type { FaturaCombustivel, PasseiosValeEmbarcacao } from '../types';
import {
  PASSEIOS_VALE_CLIENT_NAME,
  MEXICANO_INTERNAL_DISPLAY_NAME,
  PECAS_SERVICOS_CLIENT_NAME,
  type PartnerFuelType,
} from '../utils/constants';
import {
  formatDateBR,
  getCanonicalFuelDate,
  getFuelLiters,
  getFuelObservation,
  getFuelOperator,
  getTodayLocalYMD,
  classifyFuelStatus,
} from '../utils/fuelTransactionUtils';
import { getBoatCode } from '../utils/boatUtils';

interface FuelPartnerInvoicesTabProps {
  partnerTransactions: any[];
  faturas: FaturaCombustivel[];
  boats: any[];
  passeiosValeEmbarcacoes: PasseiosValeEmbarcacao[];
  contasBancarias?: any[];
  operadorNome?: string;
  onRefresh: () => void;
}

const PARTNER_LABEL: Record<PartnerFuelType, string> = {
  passeios_vale: PASSEIOS_VALE_CLIENT_NAME,
  mexicano: MEXICANO_INTERNAL_DISPLAY_NAME,
  pecas_servicos: PECAS_SERVICOS_CLIENT_NAME,
};

const PARTNER_BADGE_CLS: Record<PartnerFuelType, string> = {
  passeios_vale: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30',
  mexicano: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  pecas_servicos: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
};

const money = (val: number) =>
  Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function printPartnerFuelInvoice(
  fatura: FaturaCombustivel,
  resolveBoatName: (id?: string | null, fallback?: string) => string,
  operadorNome?: string
) {
  const win = window.open('', '_blank', 'width=960,height=720');
  if (!win) {
    toast.error('Permita pop-ups no navegador para gerar o PDF da fatura.');
    return;
  }

  const partnerName = PARTNER_LABEL[fatura.parceiro] || fatura.parceiro;
  const rows = (fatura.transacoes || []).map((tx: any) => {
    const dt = formatDateBR(getCanonicalFuelDate(tx));
    const barco = resolveBoatName(tx.embarcacaoId, tx.descricao);
    const litros = getFuelLiters(tx);
    const valor = Number(tx.valor || 0);
    const unit = litros > 0 ? valor / litros : Number(tx.metadata?.precoPorLitro || 0);
    const obs = getFuelObservation(tx);
    const op = getFuelOperator(tx);
    return `
      <tr>
        <td>${dt}</td>
        <td><strong>${barco}</strong></td>
        <td>${obs || '-'}</td>
        <td style="text-align:center;">${op || '-'}</td>
        <td style="text-align:right; font-family:monospace;">${litros.toFixed(1)} L</td>
        <td style="text-align:right; font-family:monospace;">${money(unit)}</td>
        <td style="text-align:right; font-family:monospace; font-weight:700;">${money(valor)}</td>
      </tr>
    `;
  }).join('');

  const statusBadge =
    fatura.status === 'paga'
      ? '<span style="background:#dcfce7;color:#166534;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;">PAGA</span>'
      : fatura.status === 'cancelada'
        ? '<span style="background:#f1f5f9;color:#475569;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;">CANCELADA</span>'
        : '<span style="background:#fef3c7;color:#92400e;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;">EM ABERTO</span>';

  win.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Fatura ${fatura.numero} - ${partnerName}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 32px; color: #0f172a; background: #fff; }
  .toolbar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:20px; }
  @media print { .toolbar { display:none !important; } body { padding: 16px; } }
  .header { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f172a; padding-bottom:16px; margin-bottom:20px; }
  .brand h1 { margin:0; font-size:22px; letter-spacing:-0.02em; }
  .brand p { margin:4px 0 0; font-size:12px; color:#475569; }
  .meta { text-align:right; font-size:12px; line-height:1.6; }
  .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:20px; }
  .kpi { border:1px solid #e2e8f0; border-radius:10px; padding:12px; background:#f8fafc; }
  .kpi .lbl { font-size:10px; text-transform:uppercase; color:#64748b; font-weight:700; letter-spacing:0.04em; }
  .kpi .val { font-size:16px; font-weight:800; margin-top:4px; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th { background:#0f172a; color:#fff; padding:9px 8px; text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:0.03em; }
  td { border-bottom:1px solid #e2e8f0; padding:8px; vertical-align:top; }
  tr:nth-child(even) td { background:#f8fafc; }
  .total-row td { background:#eff6ff !important; font-weight:800; border-top:2px solid #1e3a8a; font-size:13px; }
  .obs-box { margin-top:16px; padding:12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; font-size:12px; }
  .footer { margin-top:28px; padding-top:12px; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between; font-size:11px; color:#64748b; }
</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()" style="background:#0f172a;color:#fff;border:none;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;">Imprimir / Salvar PDF</button>
    <button onclick="window.close()" style="background:#e2e8f0;color:#0f172a;border:none;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;">Fechar</button>
  </div>
  <div class="header">
    <div class="brand">
      <h1>Marina Velho Chico — Fatura de Combustível</h1>
      <p>Demonstrativo consolidado de abastecimentos · Empresa Parceira: <strong>${partnerName}</strong></p>
    </div>
    <div class="meta">
      <div><strong>Fatura:</strong> ${fatura.numero} ${statusBadge}</div>
      <div><strong>Emissão:</strong> ${formatDateBR(fatura.dataEmissao)}</div>
      <div><strong>Vencimento:</strong> ${formatDateBR(fatura.dataVencimento)}</div>
      ${fatura.dataPagamento ? `<div><strong>Pago em:</strong> ${formatDateBR(fatura.dataPagamento)}</div>` : ''}
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Período</div><div class="val" style="font-size:13px;">${formatDateBR(fatura.periodoInicio)} a ${formatDateBR(fatura.periodoFim)}</div></div>
    <div class="kpi"><div class="lbl">Abastecimentos</div><div class="val">${fatura.qtdAbastecimentos}</div></div>
    <div class="kpi"><div class="lbl">Volume Total</div><div class="val">${Number(fatura.totalLitros).toFixed(1)} L</div></div>
    <div class="kpi"><div class="lbl">Valor Total</div><div class="val" style="color:#0f766e;">${money(fatura.valorTotal)}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Data</th>
        <th>Embarcação</th>
        <th>Observação</th>
        <th style="text-align:center;">Operador</th>
        <th style="text-align:right;">Litros</th>
        <th style="text-align:right;">R$/L</th>
        <th style="text-align:right;">Subtotal</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
      <tr class="total-row">
        <td colspan="4" style="text-align:right;">TOTAL DA FATURA:</td>
        <td style="text-align:right; font-family:monospace;">${Number(fatura.totalLitros).toFixed(1)} L</td>
        <td></td>
        <td style="text-align:right; font-family:monospace;">${money(fatura.valorTotal)}</td>
      </tr>
    </tbody>
  </table>
  ${fatura.observacao ? `<div class="obs-box"><strong>Observações:</strong> ${fatura.observacao}</div>` : ''}
  <div class="footer">
    <div>Emitido por: ${fatura.criadoPor || operadorNome || 'Marina Velho Chico'}</div>
    <div>Marina Velho Chico · Controle de Combustível</div>
  </div>
</body>
</html>`);
  win.document.close();
}

export default function FuelPartnerInvoicesTab({
  partnerTransactions,
  faturas,
  boats,
  passeiosValeEmbarcacoes,
  contasBancarias = [],
  operadorNome,
  onRefresh,
}: FuelPartnerInvoicesTabProps) {
  const [parceiroFilter, setParceiroFilter] = useState<'todos' | PartnerFuelType>('todos');
  const [faturaStatusFilter, setFaturaStatusFilter] = useState<'todos' | 'aberta' | 'paga' | 'cancelada'>('todos');
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [expandedFaturaId, setExpandedFaturaId] = useState<string | null>(null);

  // Modal Gerar Fatura
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [fatEmissao, setFatEmissao] = useState<string>(getTodayLocalYMD());
  const [fatVencimento, setFatVencimento] = useState<string>(getTodayLocalYMD());
  const [fatObs, setFatObs] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Modal Dar Baixa (fatura ou transação individual)
  const [baixaTarget, setBaixaTarget] = useState<{ kind: 'fatura'; item: FaturaCombustivel } | { kind: 'tx'; item: any } | null>(null);
  const [baixaData, setBaixaData] = useState<string>(getTodayLocalYMD());
  const [baixaMetodo, setBaixaMetodo] = useState<string>('pix');
  const [baixaContaId, setBaixaContaId] = useState<string>('');
  const [baixaComprovanteUrl, setBaixaComprovanteUrl] = useState<string | null>(null);
  const [baixaObs, setBaixaObs] = useState('');
  const [isUploadingBaixa, setIsUploadingBaixa] = useState(false);
  const { confirm, ConfirmDialogElement } = useConfirm();

  const getAuthToken = () => localStorage.getItem('admin_token') || localStorage.getItem('marina_token') || '';

  const resolveBoatName = (boatId?: string | null, fallback?: string): string => {
    if (boatId) {
      const pv = passeiosValeEmbarcacoes.find((b) => b.id === boatId);
      if (pv) return pv.nome;
      const b = boats.find((x) => x.id === boatId);
      if (b) return getBoatCode(b);
    }
    const fb = String(fallback || '');
    const match = fb.match(/\(([^)]+)\)/);
    if (match?.[1]) return match[1];
    if (!boatId && (/peças\s*e\s*serviços/i.test(fb) || /pecas\s*e\s*servicos/i.test(fb) || /oficina/i.test(fb))) {
      return 'Peças e Serviços (Oficina)';
    }
    return 'Embarcação';
  };

  // Abastecimentos de parceiros que ainda não estão em nenhuma fatura aberta/paga e não foram pagos
  const unbilledTransactions = useMemo(() => {
    return partnerTransactions
      .filter((t) => {
        if (t.isFromReservation) return false;
        const st = classifyFuelStatus(t);
        if (!st.isFaturaParceiro || st.isPaidOrApproved) return false;
        if (t.metadata?.faturaId && t.metadata?.faturaStatus !== 'cancelada') return false;
        if (parceiroFilter !== 'todos' && st.partnerType !== parceiroFilter) return false;
        return true;
      })
      .sort((a, b) => String(getCanonicalFuelDate(b) || '').localeCompare(String(getCanonicalFuelDate(a) || '')));
  }, [partnerTransactions, parceiroFilter]);

  const filteredFaturas = useMemo(() => {
    return faturas.filter((f) => {
      if (parceiroFilter !== 'todos' && f.parceiro !== parceiroFilter) return false;
      if (faturaStatusFilter !== 'todos' && f.status !== faturaStatusFilter) return false;
      return true;
    });
  }, [faturas, parceiroFilter, faturaStatusFilter]);

  const kpis = useMemo(() => {
    let aFaturarValor = 0;
    let aFaturarLitros = 0;
    let faturasAbertasValor = 0;
    let faturasAbertasCount = 0;
    let recebidoValor = 0;
    let recebidoLitros = 0;

    for (const t of partnerTransactions) {
      if (t.isFromReservation) continue;
      const st = classifyFuelStatus(t);
      if (!st.isFaturaParceiro) continue;
      if (parceiroFilter !== 'todos' && st.partnerType !== parceiroFilter) continue;
      const val = Number(t.valor || 0);
      const lit = getFuelLiters(t);
      if (st.isPaidOrApproved) {
        recebidoValor += val;
        recebidoLitros += lit;
      } else if (!t.metadata?.faturaId || t.metadata?.faturaStatus === 'cancelada') {
        aFaturarValor += val;
        aFaturarLitros += lit;
      }
    }

    for (const f of faturas) {
      if (parceiroFilter !== 'todos' && f.parceiro !== parceiroFilter) continue;
      if (f.status === 'aberta') {
        faturasAbertasValor += Number(f.valorTotal || 0);
        faturasAbertasCount += 1;
      }
    }

    return { aFaturarValor, aFaturarLitros, faturasAbertasValor, faturasAbertasCount, recebidoValor, recebidoLitros };
  }, [partnerTransactions, faturas, parceiroFilter]);

  const selectedPartnerType = useMemo<PartnerFuelType | null>(() => {
    if (selectedTxIds.length === 0) return null;
    const first = unbilledTransactions.find((t) => t.id === selectedTxIds[0]);
    return first ? classifyFuelStatus(first).partnerType : null;
  }, [selectedTxIds, unbilledTransactions]);

  const selectedSummary = useMemo(() => {
    const items = unbilledTransactions.filter((t) => selectedTxIds.includes(t.id));
    return {
      count: items.length,
      litros: items.reduce((s, t) => s + getFuelLiters(t), 0),
      valor: items.reduce((s, t) => s + Number(t.valor || 0), 0),
    };
  }, [unbilledTransactions, selectedTxIds]);

  const toggleSelectTx = (tx: any) => {
    const pType = classifyFuelStatus(tx).partnerType;
    if (!pType) return;
    if (selectedTxIds.includes(tx.id)) {
      setSelectedTxIds((prev) => prev.filter((id) => id !== tx.id));
      return;
    }
    if (selectedPartnerType && selectedPartnerType !== pType) {
      toast.warning(`Selecione apenas abastecimentos da mesma empresa (${PARTNER_LABEL[selectedPartnerType]}) para gerar a fatura.`);
      return;
    }
    setSelectedTxIds((prev) => [...prev, tx.id]);
  };

  const handleSelectAllPartner = (pType: PartnerFuelType) => {
    const matching = unbilledTransactions.filter((t) => classifyFuelStatus(t).partnerType === pType).map((t) => t.id);
    if (matching.length === 0) return;
    setSelectedTxIds(matching);
  };

  const handleCreateFatura = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartnerType || selectedTxIds.length === 0) return;
    setIsSaving(true);
    try {
      const res = await fetch('/api/fuel/faturas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({
          parceiro: selectedPartnerType,
          transacaoIds: selectedTxIds,
          dataEmissao: fatEmissao,
          dataVencimento: fatVencimento || fatEmissao,
          observacao: fatObs.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao gerar fatura.');
      toast.success(`Fatura ${json?.fatura?.numero || ''} gerada com sucesso!`);
      setSelectedTxIds([]);
      setFatObs('');
      setCreateModalOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao gerar fatura.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadBaixaComprovante = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingBaixa(true);
    try {
      const formData = new FormData();
      formData.append('comprovante', file);
      const res = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: formData,
      });
      if (!res.ok) throw new Error('Falha no upload');
      const json = await res.json();
      const url = json.url || json.imageUrl;
      if (url) {
        setBaixaComprovanteUrl(url);
        toast.success('Comprovante anexado!');
      }
    } catch {
      toast.error('Erro ao enviar comprovante.');
    } finally {
      setIsUploadingBaixa(false);
    }
  };

  const handleConfirmBaixa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baixaTarget) return;
    setIsSaving(true);
    try {
      const url =
        baixaTarget.kind === 'fatura'
          ? `/api/fuel/faturas/${encodeURIComponent(baixaTarget.item.id)}/baixar`
          : `/api/fuel/transacoes/${encodeURIComponent(baixaTarget.item.id)}/baixar`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({
          dataPagamento: baixaData,
          metodoPagamentoBaixa: baixaMetodo,
          contaBancariaId: baixaContaId || null,
          comprovanteBaixaUrl: baixaComprovanteUrl,
          comprovanteUrl: baixaComprovanteUrl,
          observacao: baixaObs.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao dar baixa.');
      toast.success(baixaTarget.kind === 'fatura' ? 'Fatura baixada como paga!' : 'Abastecimento baixado como pago!');
      setBaixaTarget(null);
      setBaixaComprovanteUrl(null);
      setBaixaObs('');
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao registrar baixa.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelFatura = async (fatura: FaturaCombustivel) => {
    const confirmed = await confirm({
      title: `Cancelar a fatura ${fatura.numero}?`,
      description: 'Os abastecimentos voltarão a ficar disponíveis para novo faturamento.',
      confirmLabel: 'Cancelar fatura',
      variant: 'destructive',
    });
    if (!confirmed) {
      return;
    }
    try {
      const res = await fetch(`/api/fuel/faturas/${encodeURIComponent(fatura.id)}/cancelar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao cancelar fatura.');
      toast.success(`Fatura ${fatura.numero} cancelada.`);
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao cancelar fatura.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Filtro de Parceiro */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-muted p-1 rounded-xl border border-border/60">
          {[
            { id: 'todos', label: 'Todos Parceiros' },
            { id: 'passeios_vale', label: 'Passeios do Vale' },
            { id: 'mexicano', label: 'El Mexicano' },
            { id: 'pecas_servicos', label: 'Peças e Serviços' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setParceiroFilter(opt.id as any);
                setSelectedTxIds([]);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                parceiroFilter === opt.id
                  ? 'bg-card text-foreground shadow-2xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleSelectAllPartner('passeios_vale')}
            className="bg-teal-50 hover:bg-teal-100 border-teal-200 text-teal-800 dark:bg-teal-500/15 dark:hover:bg-teal-500/25 dark:border-teal-500/30 dark:text-teal-300"
          >
            Selecionar Passeios do Vale
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleSelectAllPartner('mexicano')}
            className="bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:border-rose-500/30 dark:text-rose-300"
          >
            Selecionar El Mexicano
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleSelectAllPartner('pecas_servicos')}
            className="bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:border-amber-500/30 dark:text-amber-300"
          >
            Selecionar Peças e Serviços
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          label="A Faturar (Em Aberto)"
          value={money(kpis.aFaturarValor)}
          icon={<Clock />}
          iconTone="warning"
          sublabel={`${kpis.aFaturarLitros.toFixed(1)} L sem fatura gerada`}
        />
        <KpiCard
          label="Faturas Aguard. Pagamento"
          value={money(kpis.faturasAbertasValor)}
          icon={<FileText />}
          iconTone="info"
          sublabel={`${kpis.faturasAbertasCount} fatura(s) em aberto`}
        />
        <KpiCard
          label="Recebido / Baixado"
          value={money(kpis.recebidoValor)}
          icon={<CheckCircle2 />}
          iconTone="success"
          sublabel={`${kpis.recebidoLitros.toFixed(1)} L quitados`}
        />
      </div>

      {/* Bloco 1: Abastecimentos a Faturar */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="px-5 py-4 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Abastecimentos em Aberto (A Faturar)</h3>
            <p className="text-xs text-muted-foreground">Selecione os abastecimentos de um parceiro para consolidar em uma fatura ou dê baixa individual.</p>
          </div>
          {selectedTxIds.length > 0 && selectedPartnerType && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                const today = getTodayLocalYMD();
                setFatEmissao(today);
                setFatVencimento(today);
                setFatObs('');
                setCreateModalOpen(true);
              }}
            >
              <Plus className="size-4" />
              <span>
                Gerar Fatura ({selectedSummary.count} • {selectedSummary.litros.toFixed(1)}L • {money(selectedSummary.valor)})
              </span>
            </Button>
          )}
        </div>

        {unbilledTransactions.length === 0 ? (
          <EmptyState
            icon={<Droplets />}
            title="Nenhum abastecimento pendente"
            description="Nenhum abastecimento pendente de faturamento para o filtro atual."
            className="border-0 rounded-none py-10"
          />
        ) : (
          <div className="divide-y divide-border/70">
            {unbilledTransactions.map((tx) => {
              const st = classifyFuelStatus(tx);
              const pType = st.partnerType || 'passeios_vale';
              const isChecked = selectedTxIds.includes(tx.id);
              const obs = getFuelObservation(tx);
              return (
                <div
                  key={tx.id}
                  className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors ${
                    isChecked ? 'bg-sky-50/60 dark:bg-sky-500/10' : 'hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => toggleSelectTx(tx)}
                      className="mt-0.5 sm:mt-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${PARTNER_BADGE_CLS[pType]}`}>
                          {pType === 'passeios_vale' ? (
                            <Anchor className="w-3 h-3 inline mr-1" />
                          ) : pType === 'pecas_servicos' ? (
                            <Wrench className="w-3 h-3 inline mr-1" />
                          ) : (
                            <Building2 className="w-3 h-3 inline mr-1" />
                          )}
                          {PARTNER_LABEL[pType]}
                        </span>
                        <span className="text-xs font-bold text-foreground truncate">
                          {resolveBoatName(tx.embarcacaoId, tx.descricao)}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {formatDateBR(getCanonicalFuelDate(tx))}
                        </span>
                      </div>
                      {obs && (
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate" title={obs}>
                          Obs: {obs}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <div className="text-right">
                      <div className="text-xs font-black text-foreground font-mono tabular-nums">{money(tx.valor)}</div>
                      <div className="text-[11px] text-muted-foreground font-mono tabular-nums">{getFuelLiters(tx).toFixed(1)} L</div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="success"
                      onClick={() => {
                        setBaixaTarget({ kind: 'tx', item: tx });
                        setBaixaData(getTodayLocalYMD());
                        setBaixaMetodo('pix');
                        setBaixaContaId('');
                        setBaixaComprovanteUrl(null);
                        setBaixaObs('');
                      }}
                    >
                      Dar Baixa
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bloco 2: Faturas Emitidas */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="px-5 py-4 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Faturas Emitidas</h3>
            <p className="text-xs text-muted-foreground">Envie o PDF consolidado ao parceiro e registre a baixa ao receber o pagamento.</p>
          </div>
          <Select
            value={faturaStatusFilter}
            onValueChange={(val) => setFaturaStatusFilter(val as any)}
          >
            <SelectTrigger className="w-[170px] h-8 bg-card text-xs">
              <SelectValue placeholder="Filtrar status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Status</SelectItem>
              <SelectItem value="aberta">Abertas</SelectItem>
              <SelectItem value="paga">Pagas</SelectItem>
              <SelectItem value="cancelada">Canceladas</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {filteredFaturas.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title="Nenhuma fatura emitida"
            description="Nenhuma fatura emitida até o momento para o filtro selecionado."
            className="border-0 rounded-none py-10"
          />
        ) : (
          <div className="divide-y divide-border/70">
            {filteredFaturas.map((f) => {
              const isExpanded = expandedFaturaId === f.id;
              return (
                <div key={f.id} className="p-4 sm:px-5 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black text-foreground">{f.numero}</span>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${PARTNER_BADGE_CLS[f.parceiro]}`}>
                          {PARTNER_LABEL[f.parceiro]}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            f.status === 'paga'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : f.status === 'cancelada'
                                ? 'bg-muted text-muted-foreground border-border'
                                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                          }`}
                        >
                          {f.status === 'paga' ? 'PAGA' : f.status === 'cancelada' ? 'CANCELADA' : 'EM ABERTO'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Período: {formatDateBR(f.periodoInicio)} a {formatDateBR(f.periodoFim)}
                        </span>
                        <span>Venc.: <strong className="text-foreground">{formatDateBR(f.dataVencimento)}</strong></span>
                        {f.dataPagamento && (
                          <span className="text-emerald-700 dark:text-emerald-400">Pago em: <strong>{formatDateBR(f.dataPagamento)}</strong></span>
                        )}
                        <span>{f.qtdAbastecimentos} abastec.</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="text-right mr-2">
                        <div className="text-sm font-black text-foreground font-mono tabular-nums">{money(f.valorTotal)}</div>
                        <div className="text-[11px] text-muted-foreground font-mono tabular-nums">{Number(f.totalLitros).toFixed(1)} L</div>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => printPartnerFuelInvoice(f, resolveBoatName, operadorNome)}
                      >
                        <Printer className="size-3.5" />
                        <span>PDF</span>
                      </Button>

                      {f.status === 'aberta' && (
                        <>
                          <Button
                            type="button"
                            variant="success"
                            size="sm"
                            onClick={() => {
                              setBaixaTarget({ kind: 'fatura', item: f });
                              setBaixaData(getTodayLocalYMD());
                              setBaixaMetodo('pix');
                              setBaixaContaId('');
                              setBaixaComprovanteUrl(null);
                              setBaixaObs('');
                            }}
                          >
                            <CheckCircle2 className="size-3.5" />
                            <span>Dar Baixa</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() => handleCancelFatura(f)}
                            className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/15"
                            title="Cancelar fatura"
                          >
                            <XCircle className="size-4" />
                          </Button>
                        </>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setExpandedFaturaId(isExpanded ? null : f.id)}
                        title="Ver itens da fatura"
                      >
                        {isExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-muted/30 rounded-xl border border-border overflow-hidden">
                      <Table className="text-xs">
                        <TableHeader>
                          <TableRow className="bg-muted/70 hover:bg-muted/70 border-border">
                            <TableHead className="h-9 px-3 text-[10px] uppercase tracking-wider text-muted-foreground">Data</TableHead>
                            <TableHead className="h-9 px-3 text-[10px] uppercase tracking-wider text-muted-foreground">Embarcação</TableHead>
                            <TableHead className="h-9 px-3 text-[10px] uppercase tracking-wider text-muted-foreground">Observação</TableHead>
                            <TableHead className="h-9 px-3 text-right text-[10px] uppercase tracking-wider text-muted-foreground">Litros</TableHead>
                            <TableHead className="h-9 px-3 text-right text-[10px] uppercase tracking-wider text-muted-foreground">Valor</TableHead>
                            <TableHead className="h-9 px-3 text-center text-[10px] uppercase tracking-wider text-muted-foreground">Status</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-border/60">
                          {(f.transacoes || []).map((tx: any) => (
                            <TableRow key={tx.id} className="border-border/60">
                              <TableCell className="px-3 py-2 font-mono">{formatDateBR(getCanonicalFuelDate(tx))}</TableCell>
                              <TableCell className="px-3 py-2 font-semibold text-foreground">{resolveBoatName(tx.embarcacaoId, tx.descricao)}</TableCell>
                              <TableCell className="px-3 py-2 text-muted-foreground">{getFuelObservation(tx) || '-'}</TableCell>
                              <TableCell className="px-3 py-2 text-right font-mono tabular-nums">{getFuelLiters(tx).toFixed(1)} L</TableCell>
                              <TableCell className="px-3 py-2 text-right font-mono font-bold tabular-nums">{money(tx.valor)}</TableCell>
                              <TableCell className="px-3 py-2 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    String(tx.status).toLowerCase() === 'pago'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                  }`}
                                >
                                  {String(tx.status).toLowerCase() === 'pago' ? 'Pago' : 'Aberto'}
                                </span>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      {f.observacao && (
                        <div className="px-3 py-2 border-t border-border text-[11px] text-muted-foreground bg-card">
                          <strong className="text-foreground">Obs. Fatura:</strong> {f.observacao}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Gerar Fatura */}
      <Dialog
        open={createModalOpen && Boolean(selectedPartnerType)}
        onOpenChange={(open) => {
          if (!open) setCreateModalOpen(false);
        }}
      >
        <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
          {selectedPartnerType && (
            <>
              <DialogHeader className="px-5 py-4 border-b border-border pr-12">
                <DialogTitle className="text-sm font-bold">
                  Gerar Fatura — {PARTNER_LABEL[selectedPartnerType]}
                </DialogTitle>
                <DialogDescription>
                  {selectedSummary.count} abastecimento(s) · {selectedSummary.litros.toFixed(1)} L · {money(selectedSummary.valor)}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateFatura} className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="fat-emissao">Data Emissão *</Label>
                    <Input
                      id="fat-emissao"
                      type="date"
                      required
                      value={fatEmissao}
                      onChange={(e) => setFatEmissao(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fat-vencimento">Data Vencimento *</Label>
                    <Input
                      id="fat-vencimento"
                      type="date"
                      required
                      value={fatVencimento}
                      onChange={(e) => setFatVencimento(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fat-obs">Observação da Fatura (Opcional)</Label>
                  <Textarea
                    id="fat-obs"
                    rows={3}
                    value={fatObs}
                    onChange={(e) => setFatObs(e.target.value)}
                    placeholder="Ex: Referente aos passeios da quinzena..."
                    className="resize-none"
                  />
                </div>
                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreateModalOpen(false)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isSaving} isLoading={isSaving}>
                    {!isSaving && <FileText className="size-3.5" />}
                    <span>Confirmar Fatura</span>
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Dar Baixa */}
      <Dialog
        open={Boolean(baixaTarget)}
        onOpenChange={(open) => {
          if (!open) setBaixaTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
          {baixaTarget && (
            <>
              <DialogHeader className="px-5 py-4 border-b border-border pr-12">
                <DialogTitle className="text-sm font-bold">
                  {baixaTarget.kind === 'fatura'
                    ? `Dar Baixa — Fatura ${baixaTarget.item.numero}`
                    : 'Dar Baixa — Abastecimento'}
                </DialogTitle>
                <DialogDescription>
                  Valor:{' '}
                  <strong className="text-foreground">
                    {money(baixaTarget.kind === 'fatura' ? baixaTarget.item.valorTotal : baixaTarget.item.valor)}
                  </strong>
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleConfirmBaixa} className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="baixa-data">Data do Pagamento *</Label>
                    <Input
                      id="baixa-data"
                      type="date"
                      required
                      value={baixaData}
                      onChange={(e) => setBaixaData(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Forma de Recebimento</Label>
                    <Select value={baixaMetodo} onValueChange={setBaixaMetodo}>
                      <SelectTrigger className="w-full h-9 text-xs">
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pix">PIX</SelectItem>
                        <SelectItem value="transferencia">Transferência / TED</SelectItem>
                        <SelectItem value="dinheiro">Dinheiro</SelectItem>
                        <SelectItem value="cartao_debito">Cartão Débito</SelectItem>
                        <SelectItem value="cartao_credito">Cartão Crédito</SelectItem>
                        <SelectItem value="compensacao">Compensação Interna</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {contasBancarias.length > 0 && (
                  <div className="space-y-1.5">
                    <Label>Conta Bancária (Opcional)</Label>
                    <Select
                      value={baixaContaId || '__none__'}
                      onValueChange={(val) => setBaixaContaId(val === '__none__' ? '' : val)}
                    >
                      <SelectTrigger className="w-full h-9 text-xs">
                        <SelectValue placeholder="Não informar conta" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Não informar conta</SelectItem>
                        {contasBancarias.map((c: any) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.nome} {c.empresa ? `(${c.empresa})` : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Comprovante (Opcional)</Label>
                  <label className="flex items-center justify-center gap-2 py-3 border-2 border-dashed border-border rounded-xl bg-muted/40 hover:bg-muted/70 cursor-pointer transition-colors">
                    {isUploadingBaixa ? (
                      <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                    ) : baixaComprovanteUrl ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" /> Comprovante anexado
                      </span>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 text-muted-foreground" />
                        <span className="text-muted-foreground font-medium">Anexar comprovante</span>
                      </>
                    )}
                    <input type="file" accept="image/*,.pdf" className="hidden" onChange={handleUploadBaixaComprovante} />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="baixa-obs">Observação (Opcional)</Label>
                  <Textarea
                    id="baixa-obs"
                    rows={2}
                    value={baixaObs}
                    onChange={(e) => setBaixaObs(e.target.value)}
                    placeholder="Ex: Quitado via PIX Itaú..."
                    className="resize-none"
                  />
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setBaixaTarget(null)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    variant="success"
                    disabled={isSaving}
                    isLoading={isSaving}
                  >
                    {!isSaving && <CheckCircle2 className="size-3.5" />}
                    <span>Confirmar Baixa</span>
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {ConfirmDialogElement}
    </div>
  );
}
