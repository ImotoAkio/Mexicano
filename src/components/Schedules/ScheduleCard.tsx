import React from 'react';
import { Reserva } from '../../types';
import { boatDB, clientDB } from '../../db';
import {
  Anchor, Wrench, AlertTriangle, RefreshCw, ClipboardList, Trash2,
  Wallet, Calendar, AlertCircle, ExternalLink, Navigation, Tent, Flame, Armchair, Table2, Printer,
  Volume2, Pin
} from 'lucide-react';
import { JetSkiIcon } from '../icons/JetSkiIcon';
import {
  Card,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  EmptyState,
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface ScheduleCardProps {
  res: Reserva;
  gcalConnected: boolean;
  onSync: (resId: string) => void;
  onGeneratePDF: (res: Reserva) => void;
  onOpenStatus: (res: Reserva) => void;
  onDelete: (res: Reserva) => void;
}

export default function ScheduleCard({
  res,
  gcalConnected,
  onSync,
  onGeneratePDF,
  onOpenStatus,
  onDelete
}: ScheduleCardProps) {
  const boat = boatDB.getById(res.embarcacaoId);
  const client = clientDB.getById(res.clienteId);

  const [showFinanceModal, setShowFinanceModal] = React.useState(false);
  const [showNavPlanModal, setShowNavPlanModal] = React.useState(false);
  const [transactions, setTransactions] = React.useState<any[]>([]);
  const [loadingTransactions, setLoadingTransactions] = React.useState(false);
  const [financeError, setFinanceError] = React.useState<string | null>(null);

  const loadTransactions = async () => {
    if (!client) return;
    setLoadingTransactions(true);
    setFinanceError(null);
    try {
      const { fetchWithAuth } = await import('../../utils/apiAuth');
      const response = await fetchWithAuth(`/api/financeiro/transacoes?clienteId=${client.id}`);
      if (!response.ok) {
        throw new Error('Não foi possível carregar os lançamentos financeiros.');
      }
      const data = await response.json();
      const clientTx = data
        .sort((a: any, b: any) => {
          const statusOrder: Record<string, number> = { 'atrasado': 1, 'pendente': 2, 'pago': 3 };
          const orderA = statusOrder[a.status] || 99;
          const orderB = statusOrder[b.status] || 99;
          if (orderA !== orderB) return orderA - orderB;
          return new Date(b.dataVencimento).getTime() - new Date(a.dataVencimento).getTime();
        });
      setTransactions(clientTx);
    } catch (err: any) {
      setFinanceError(err.message || 'Erro ao buscar transações.');
    } finally {
      setLoadingTransactions(false);
    }
  };

  const boatCode = boat ? (boat.numero ? `M${boat.numero}` : boat.nome.split(' ')[0]) : 'M00';
  const boatType = boat ? (boat.tipo === 'jet' ? 'Jetski' : 'Lancha') : 'Lancha';
  const isJet = boatType === 'Jetski';

  let ownerName = client ? client.nome : 'Desconhecido';
  if (!client && res.observações?.includes('[NOME_RECUPERADO:')) {
    const match = res.observações.match(/\[NOME_RECUPERADO:(.*?)\]/);
    if (match) ownerName = match[1].trim();
  }
  const clientPhone = client?.telefone || '';

  const isClosed = false;
  const isCanceled = res.status === 'cancelado';
  const isConfirmed = res.status === 'confirmado';

  let currentStatus = isConfirmed ? 'Confirmado' : isCanceled ? 'Cancelado' : 'Agendado';
  let statusVariant: 'secondary' | 'destructive' | 'success' | 'warning' | 'info' = 'secondary';
  let dotClasses = 'bg-muted-foreground';

  const isGuardado = res.statusMarina === 'guardada' || res.statusOperacional === 'guardado' || !!res.horaSubida;
  const isChegada = res.statusMarina === 'chegada' || res.statusOperacional === 'retornou' || (!!res.horaChegada && !isGuardado);
  const isNavegando = res.statusMarina === 'saida' || res.statusOperacional === 'navegando' || (!!res.horaSaida && !isChegada && !isGuardado);
  const isNaAgua = (res.statusMarina as string) === 'pronta' || res.statusMarina === 'descida' || res.statusMarina === 'pier' || res.statusOperacional === 'pronto_na_agua' || (!!res.horaDescida && !isNavegando && !isChegada && !isGuardado);

  if (isCanceled) {
    currentStatus = 'Cancelado';
    statusVariant = 'destructive';
    dotClasses = 'bg-rose-500';
  } else if (isGuardado) {
    currentStatus = 'Guardada';
    statusVariant = 'success';
    dotClasses = 'bg-emerald-600';
  } else if (isChegada) {
    currentStatus = 'Chegou Píer';
    statusVariant = 'info';
    dotClasses = 'bg-teal-500';
  } else if (isNavegando) {
    currentStatus = 'Navegando';
    statusVariant = 'warning';
    dotClasses = 'bg-amber-500';
  } else if (isNaAgua) {
    currentStatus = 'Na Água';
    statusVariant = 'info';
    dotClasses = 'bg-cyan-500';
  } else if (isConfirmed || (res.statusMarina as string) === 'confirmada') {
    currentStatus = 'Confirmado';
    statusVariant = 'success';
    dotClasses = 'bg-emerald-500';
  }

  const summary = `${boatCode} - ${ownerName}`;

  return (
    <Card
      className={cn(
        'p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors hover:bg-muted/30',
        (isClosed || isCanceled) && 'bg-rose-500/5 opacity-85'
      )}
    >
      <div className="flex items-start space-x-4 flex-1 min-w-0">
        <div
          className={cn(
            'mt-0.5 w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border select-none',
            isClosed || isCanceled
              ? 'bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-400'
              : isConfirmed
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 font-semibold dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-400'
                : isJet
                  ? 'bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-400'
                  : 'bg-sky-50 border-sky-200 text-sky-600 dark:bg-sky-500/15 dark:border-sky-500/30 dark:text-sky-400'
          )}
        >
          {boatCode ? (
            <div className="flex flex-col items-center justify-center leading-none">
              {isJet ? (
                <JetSkiIcon className="w-4 h-4 opacity-75 mb-0.5" />
              ) : (
                <Anchor className="w-3 h-3 opacity-75 mb-0.5" />
              )}
              <span className="text-[11px] font-black font-mono tracking-tighter leading-none">
                {boatCode}
              </span>
            </div>
          ) : (
            isJet ? <JetSkiIcon className="w-5 h-5" /> : <Anchor className="w-4.5 h-4.5" />
          )}
        </div>

        <div className="space-y-1 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('font-mono text-xs font-bold uppercase tracking-wide truncate', isCanceled ? 'line-through text-muted-foreground' : 'text-foreground')}>
              {summary}
            </span>

            <Badge variant={statusVariant} className="uppercase text-[10px] gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${dotClasses}`} />
              {currentStatus}
            </Badge>

            {boat?.emManutencao && (
              <Badge variant="destructive" className="text-[9px] uppercase shrink-0 gap-1">
                <Wrench className="w-2.5 h-2.5" />
                Manutenção
              </Badge>
            )}

            {client?.statusFinanceiro === 'inadimplente' ? (
              <Button
                type="button"
                variant="destructive"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowFinanceModal(true);
                  loadTransactions();
                }}
                className="text-[10px] font-extrabold uppercase animate-pulse"
                title="Cliente em atraso. Clique para ver o extrato financeiro"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Em Atraso (Inadimplente)</span>
              </Button>
            ) : (client?.temValoresEmAberto || client?.statusFinanceiro === 'pendente') ? (
              <Button
                type="button"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowFinanceModal(true);
                  loadTransactions();
                }}
                className="text-[10px] font-extrabold uppercase bg-amber-500 hover:bg-amber-600 text-white"
                title="Cliente possui valores em aberto. Clique para ver o resumo financeiro"
              >
                <Wallet className="w-3 h-3" />
                <span>Possui Lançamentos em Aberto</span>
              </Button>
            ) : client?.temLancamentos ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowFinanceModal(true);
                  loadTransactions();
                }}
                className="text-[10px] font-bold uppercase"
                title="Cliente possui lançamentos no sistema. Clique para ver o histórico"
              >
                <Wallet className="w-3 h-3 text-muted-foreground" />
                <span>Com Lançamentos</span>
              </Button>
            ) : null}
          </div>

          {isConfirmed && (
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={(e) => { e.stopPropagation(); setShowNavPlanModal(true); }}
                className="text-sky-700 border-sky-200 bg-sky-50 hover:bg-sky-100 dark:text-sky-300 dark:border-sky-500/30 dark:bg-sky-500/15"
                title="Ver Plano de Navegação"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Plano de Navegação</span>
              </Button>

              {res.acessoriosSolicitados && (
                <div className="flex items-center gap-1.5 bg-muted/60 border border-border px-2.5 py-1 rounded-lg">
                  {res.acessoriosSolicitados.tenda && (
                    <div className="flex items-center gap-1 text-muted-foreground" title="Tenda">
                      <Tent className="w-3.5 h-3.5" />
                    </div>
                  )}
                  {res.acessoriosSolicitados.mesa && (
                    <div className="flex items-center gap-1 text-muted-foreground ml-1" title="Mesa">
                      <Table2 className="w-3.5 h-3.5" />
                    </div>
                  )}
                  {res.acessoriosSolicitados.churrasqueira && (
                    <div className="flex items-center gap-1 text-muted-foreground ml-1" title="Churrasqueira">
                      <Flame className="w-3.5 h-3.5 text-orange-500" />
                    </div>
                  )}
                  {(res.acessoriosSolicitados.bancos ?? 0) > 0 && (
                    <div className="flex items-center gap-1 text-muted-foreground ml-1" title={`${res.acessoriosSolicitados.bancos} Bancos/Cadeiras`}>
                      <Armchair className="w-3.5 h-3.5" />
                      <Badge variant="secondary" className="text-[10px] px-1 h-4">
                        {res.acessoriosSolicitados.bancos}
                      </Badge>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {res.observações && (
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/30 p-2 rounded-lg italic mt-2 inline-flex items-center gap-1.5">
              <Pin className="w-3 h-3 shrink-0" />
              <span>{res.observações}</span>
            </p>
          )}

          {boat && boat.temSom && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 bg-amber-50/50 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/25 p-2 rounded-xl text-[10px] leading-none">
              <span className="font-bold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1">
                <Volume2 className="w-3 h-3" />
                CHEQUE DE SOM:
              </span>
              <Badge variant={res.somRetirado ? 'success' : 'warning'} className="text-[9px] uppercase">
                {res.somRetirado ? 'Acoplado' : 'Retirado'}
              </Badge>
              <span className="text-muted-foreground">•</span>
              <span className="font-medium text-muted-foreground">Saída:</span>
              <span
                className={cn(
                  'font-semibold',
                  res.somTesteSaida === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : res.somTesteSaida === 'defeito'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                )}
              >
                {res.somTesteSaida === 'ok' ? 'OK' : res.somTesteSaida === 'defeito' ? 'Defeito' : 'Pendente'}
              </span>
              <span className="text-muted-foreground">•</span>
              <span className="font-medium text-muted-foreground">Retorno:</span>
              <span
                className={cn(
                  'font-semibold',
                  res.somTesteRetorno === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : res.somTesteRetorno === 'defeito'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                )}
              >
                {res.somTesteRetorno === 'ok' ? 'OK' : res.somTesteRetorno === 'defeito' ? 'Defeito' : 'Pendente'}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center w-full sm:w-auto justify-end border-t border-border pt-3 sm:border-t-0 sm:pt-0">
        {res.status === 'confirmado' && !res.googleEventId && gcalConnected && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSync(res.id)}
            className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/35 text-xs font-bold animate-pulse"
            title="Sincronizar com o Google Calendar agora"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sincronizar Google</span>
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenStatus(res)}
          title="Alterar Status do Agendamento"
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span>Status</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={() => onDelete(res)}
          className="text-muted-foreground hover:text-destructive hover:border-destructive/40"
          title="Excluir Reserva"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      {showFinanceModal && (
        <FinanceSummaryModal
          clientName={ownerName}
          observacoesFinanceiras={client?.observacoesFinanceiras}
          transactions={transactions}
          isLoading={loadingTransactions}
          error={financeError}
          onClose={() => setShowFinanceModal(false)}
        />
      )}

      {showNavPlanModal && (
        <NavigationPlanModal
          res={res}
          ownerName={ownerName}
          clientPhone={clientPhone}
          onClose={() => setShowNavPlanModal(false)}
          onGeneratePDF={() => onGeneratePDF(res)}
        />
      )}
    </Card>
  );
}

export function NavigationPlanModal({
  res,
  ownerName,
  clientPhone,
  onClose,
  onGeneratePDF
}: {
  res: Reserva;
  ownerName: string;
  clientPhone: string;
  onClose: () => void;
  onGeneratePDF: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border bg-muted/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-sky-50 dark:bg-sky-500/15 rounded-xl flex items-center justify-center text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-500/30 shrink-0">
              <Navigation className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base">Plano de Navegação</DialogTitle>
              <DialogDescription className="text-xs font-semibold">{ownerName}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm min-h-0">
          <div className="grid grid-cols-2 gap-4 bg-muted/40 p-4 rounded-xl border border-border">
            <div>
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Contato</span>
              <span className="font-semibold text-foreground">{clientPhone || 'N/A'}</span>
            </div>
            <div>
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Saída (Previsão)</span>
              <span className="font-semibold text-foreground">{res.previsaoSaida || '08:00'}</span>
            </div>
            <div>
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Retorno (Previsão)</span>
              <span className="font-semibold text-foreground">{res.previsaoChegada || '18:00'}</span>
            </div>
            <div className="col-span-2">
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Destino</span>
              <span className="font-semibold text-foreground">{res.destino || 'Não informado'}</span>
            </div>
            <div className="col-span-2">
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Pessoas a Bordo</span>
              <span className="font-semibold text-foreground">{res.pessoasABordo || 'Não informado'}</span>
            </div>
          </div>

          {res.acessoriosSolicitados && (
            <div className="mt-4">
              <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-2">Acessórios Solicitados</span>
              <div className="flex flex-wrap items-center gap-2">
                {res.acessoriosSolicitados.tenda && (
                  <Badge variant="secondary" className="gap-1.5 py-1 px-2.5">
                    <Tent className="w-3.5 h-3.5" /> Tenda
                  </Badge>
                )}
                {res.acessoriosSolicitados.mesa && (
                  <Badge variant="secondary" className="gap-1.5 py-1 px-2.5">
                    <Table2 className="w-3.5 h-3.5" /> Mesa
                  </Badge>
                )}
                {res.acessoriosSolicitados.churrasqueira && (
                  <Badge variant="secondary" className="gap-1.5 py-1 px-2.5">
                    <Flame className="w-3.5 h-3.5 text-orange-500" /> Churrasqueira
                  </Badge>
                )}
                {(res.acessoriosSolicitados.bancos ?? 0) > 0 && (
                  <Badge variant="secondary" className="gap-1.5 py-1 px-2.5">
                    <Armchair className="w-3.5 h-3.5" /> {res.acessoriosSolicitados.bancos} Bancos/Cadeiras
                  </Badge>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/40 flex flex-row flex-wrap sm:justify-between gap-2 shrink-0">
          <Button
            type="button"
            onClick={() => {
              onGeneratePDF();
              onClose();
            }}
            size="sm"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir PDF (NORMAM)</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const cleanDescription = (desc: string) => {
  if (!desc) return '';
  let cleaned = desc.replace(/^Serviço realizado:\s*/i, '');
  cleaned = cleaned.replace(/\s*-\s*Cliente Ref:.*$/i, '');
  cleaned = cleaned.replace(/^Cliente Ref:.*$/i, '');
  return cleaned.trim();
};

export function FinanceSummaryModal({
  clientName,
  observacoesFinanceiras,
  transactions,
  isLoading,
  error,
  onClose
}: {
  clientName: string;
  observacoesFinanceiras?: string;
  transactions: any[];
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const formatCurrency = (val: number | string) => {
    return Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return 'N/A';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  };

  const getLocalDateStr = (d: Date = new Date()) => {
    const tzOffset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
  };
  const todayStr = getLocalDateStr(new Date());

  const totalAtrasado = transactions
    .filter(t => t.status === 'atrasado' || t.status === 'vencido' || (t.status === 'lancado' && t.dataVencimento < todayStr))
    .reduce((sum, t) => sum + Number(t.valor), 0);

  const totalPendente = transactions
    .filter(t => t.status === 'pendente' || (t.status === 'lancado' && t.dataVencimento >= todayStr))
    .reduce((sum, t) => sum + Number(t.valor), 0);

  const totalPago = transactions
    .filter(t => t.status === 'pago')
    .reduce((sum, t) => sum + Number(t.valor), 0);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border bg-muted/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-rose-50 dark:bg-rose-500/15 rounded-xl flex items-center justify-center text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base">Extrato Financeiro</DialogTitle>
              <DialogDescription className="text-xs font-semibold">{clientName}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5 subtle-scrollbar">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 space-y-3">
              <RefreshCw className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs text-muted-foreground font-semibold">Buscando lançamentos...</p>
            </div>
          ) : error ? (
            <EmptyState
              icon={<AlertCircle className="text-destructive" />}
              title="Erro ao carregar dados"
              description={error}
            />
          ) : (
            <>
              {/* Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl p-4 flex flex-col">
                  <span className="text-[10px] text-rose-700 dark:text-rose-300 font-bold uppercase tracking-wider">Atrasado</span>
                  <span className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono mt-1">{formatCurrency(totalAtrasado)}</span>
                </div>
                <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex flex-col">
                  <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold uppercase tracking-wider">Pendente</span>
                  <span className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono mt-1">{formatCurrency(totalPendente)}</span>
                </div>
                <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-4 flex flex-col">
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold uppercase tracking-wider">Pago Recente</span>
                  <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono mt-1">{formatCurrency(totalPago)}</span>
                </div>
              </div>

              {/* Financial Observations */}
              {observacoesFinanceiras && (
                <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/30 rounded-xl p-3">
                  <span className="text-[10px] text-amber-800 dark:text-amber-300 font-extrabold uppercase tracking-wider flex items-center gap-1 mb-1">
                    <Pin className="w-3 h-3" />
                    Observações Financeiras:
                  </span>
                  <p className="text-xs text-amber-900 dark:text-amber-200 font-medium italic leading-relaxed">
                    {observacoesFinanceiras}
                  </p>
                </div>
              )}

              {/* Transactions List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Histórico de Lançamentos</h4>
                {transactions.length === 0 ? (
                  <EmptyState
                    icon={<Wallet />}
                    title="Nenhum lançamento"
                    description="Nenhum lançamento encontrado para este cliente."
                  />
                ) : (
                  <div className="border border-border rounded-xl overflow-hidden divide-y divide-border">
                    {transactions.map((tx) => (
                      <div key={tx.id} className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 hover:bg-muted/40 transition-colors">
                        <div className="flex flex-col min-w-0 pr-2">
                          <span className="text-xs font-bold text-foreground truncate">
                            {cleanDescription(tx.descricao) || tx.categoria}
                          </span>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge variant="secondary" className="text-[9px] gap-1 font-semibold">
                              <Calendar className="w-2.5 h-2.5" />
                              Venc: {formatDate(tx.dataVencimento)}
                            </Badge>
                            {tx.dataPagamento && (
                              <Badge variant="success" className="text-[9px] font-semibold">
                                Pago: {formatDate(tx.dataPagamento)}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs font-extrabold font-mono text-foreground">
                            {formatCurrency(tx.valor)}
                          </span>
                          <Badge
                            variant={tx.status === 'pago' ? 'success' : tx.status === 'atrasado' ? 'destructive' : 'warning'}
                            className="text-[9px] uppercase font-bold"
                          >
                            {tx.status}
                          </Badge>
                          {tx.comprovante && (
                            <Button variant="ghost" size="icon-sm" asChild title="Ver Comprovante">
                              <a href={tx.comprovante} target="_blank" rel="noreferrer">
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/40 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
