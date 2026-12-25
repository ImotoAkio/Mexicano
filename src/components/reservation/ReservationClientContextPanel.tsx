import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  Wallet,
  RefreshCw,
  FileText,
  Receipt,
  AlertTriangle,
  CheckCircle2,
  Smartphone,
  Anchor,
  UserCheck,
  ChevronRight,
} from 'lucide-react';
import { Cliente, Embarcacao, RegrasOperacaoEmbarcacao, Reserva } from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import { getClientWeekendUsageInMonth } from '../../utils/boatRules';
import { getTransactionBaseAmount, normalizeDueDateYMD } from '../../utils/financeOverdue';
import { ClientFinancialSummaryData, formatBRL } from './ClientFinancialReportView';
import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ReservationClientContextPanelProps {
  client: Cliente | null;
  selectedBoat: Embarcacao | null;
  allBoats: Embarcacao[];
  allReservations: Reserva[];
  targetDateForMonth?: string;
  todayStr: string;
  boatRules: RegrasOperacaoEmbarcacao;
  boatBlockInfo?: { blocked?: boolean; motivo?: string } | null;
  financialSummary: ClientFinancialSummaryData;
  financialLoading: boolean;
  financialError: string | null;
  onRefreshFinancial: () => void;
  onExpandFinancialReport: () => void;
  onOpenInvoiceGenerator: () => void;
  isCommercialInternal?: boolean;
}

function formatDateWithWeekday(ymd: string): { dateLabel: string; weekday: string; isWeekend: boolean } {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!m) return { dateLabel: ymd, weekday: '', isWeekend: false };
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  const dow = dt.getDay();
  return {
    dateLabel: `${m[3]}/${m[2]}/${m[1]}`,
    weekday: dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
    isWeekend: dow === 0 || dow === 6,
  };
}

function formatShortDueBR(raw?: string | null): string {
  const ymd = normalizeDueDateYMD(raw);
  if (!ymd) return 'N/A';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export default function ReservationClientContextPanel({
  client,
  selectedBoat,
  allBoats,
  allReservations,
  targetDateForMonth,
  todayStr,
  boatRules,
  boatBlockInfo,
  financialSummary,
  financialLoading,
  financialError,
  onRefreshFinancial,
  onExpandFinancialReport,
  onOpenInvoiceGenerator,
  isCommercialInternal = false,
}: ReservationClientContextPanelProps) {
  const [reservationScope, setReservationScope] = useState<'boat' | 'all'>('boat');

  const boatMap = useMemo(() => {
    const map = new Map<string, Embarcacao>();
    allBoats.forEach((b) => map.set(b.id, b));
    return map;
  }, [allBoats]);

  const activeAllBoats = useMemo(() => {
    if (!client) return [];
    return allReservations
      .filter(
        (r) =>
          r.clienteId === client.id &&
          String(r.status || '').toLowerCase() !== 'cancelado' &&
          r.data >= todayStr
      )
      .sort((a, b) => a.data.localeCompare(b.data));
  }, [allReservations, client, todayStr]);

  const activeOnBoat = useMemo(() => {
    if (!selectedBoat) return activeAllBoats;
    return activeAllBoats.filter((r) => r.embarcacaoId === selectedBoat.id);
  }, [activeAllBoats, selectedBoat]);

  const hasOtherBoatReservations = activeAllBoats.length > activeOnBoat.length;
  const visibleReservations =
    reservationScope === 'all' && hasOtherBoatReservations ? activeAllBoats : activeOnBoat;

  const weekendUsage = useMemo(() => {
    if (!client || !selectedBoat) return null;
    const refStr = targetDateForMonth || todayStr;
    const m = /^(\d{4})-(\d{2})/.exec(refStr);
    const refDate = m
      ? new Date(Number(m[1]), Number(m[2]) - 1, 15, 12, 0, 0)
      : new Date();
    const usage = getClientWeekendUsageInMonth(
      client.id,
      selectedBoat.id,
      refDate.getMonth(),
      refDate.getFullYear(),
      allReservations
    );
    const monthLabel = refDate.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    return {
      monthLabel,
      saturdays: usage.saturdaysAll.length,
      sundays: usage.sundaysAll.length,
    };
  }, [client, selectedBoat, targetDateForMonth, todayStr, allReservations]);

  if (!client) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center space-y-2.5 my-4">
        <div className="size-11 rounded-xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
          <UserCheck className="size-5" />
        </div>
        <h4 className="text-sm font-bold text-foreground">Visão do Cliente</h4>
        <p className="text-xs text-muted-foreground leading-relaxed max-w-[260px] mx-auto">
          Ao selecionar uma embarcação e um cotista, você verá aqui as reservas ativas, a situação financeira e poderá expandir o relatório ou gerar fatura.
        </p>
      </div>
    );
  }

  if (isCommercialInternal) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="size-10 rounded-xl bg-amber-500/20 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Anchor className="size-5" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-foreground truncate">{client.nome}</h4>
              <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                Uso Comercial / Estoque Interno
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Este agendamento utiliza uma fração em estoque da El Mexicano. Não há análise financeira pessoal ou cobrança de fatura vinculada.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-primary" />
              Reservas Comerciais Ativas
            </span>
            <Badge variant="secondary" className="tabular-nums text-xs">
              {activeOnBoat.length}
            </Badge>
          </div>
          {activeOnBoat.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma reserva comercial futura nesta embarcação.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto subtle-scrollbar">
              {activeOnBoat.map((r) => {
                const { dateLabel, weekday } = formatDateWithWeekday(r.data);
                return (
                  <div
                    key={r.id}
                    className="rounded-lg border border-border bg-muted/40 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-foreground tabular-nums">
                      {dateLabel} <span className="text-muted-foreground capitalize">({weekday})</span>
                    </span>
                    <Badge variant="warning" className="text-[10px]">
                      {r.status || 'agendado'}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const maxActive = Math.max(1, boatRules.maxReservasAtivas || 2);
  const progressPct = Math.min(100, Math.round((activeOnBoat.length / maxActive) * 100));
  const isOverLimit = activeOnBoat.length > maxActive;
  const isAtLimit = activeOnBoat.length === maxActive;

  const cleanPhone = String(client.telefone || '').replace(/\D/g, '');
  const phoneWaHref =
    cleanPhone.length >= 10
      ? `https://wa.me/${cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`}`
      : null;

  const clientBoatEntry =
    selectedBoat && Array.isArray(client.embarcacoes)
      ? client.embarcacoes.find((eb) => eb?.embarcacaoId === selectedBoat.id)
      : null;
  const displayCota = clientBoatEntry?.cota || client.cota;

  const isFinancialBlocked =
    Boolean(boatBlockInfo?.blocked) || financialSummary.hasBlockingDebt;
  const isInadimplente =
    isFinancialBlocked ||
    financialSummary.overdueReceivables.length > 0 ||
    client.statusFinanceiro === 'inadimplente';

  const urgentItems =
    financialSummary.overdueReceivables.length > 0
      ? financialSummary.overdueReceivables.slice(0, 2)
      : financialSummary.openReceivables.slice(0, 2);

  return (
    <div className="space-y-3.5">
      {/* Card 1: Client Header */}
      <div className="rounded-2xl border border-border bg-card p-3.5 flex items-center gap-3">
        <div className="size-11 rounded-xl bg-primary text-primary-foreground font-black text-base flex items-center justify-center shrink-0">
          {(client.nome || 'C').trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-bold text-foreground truncate" title={client.nome}>
            {client.nome}
          </h4>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
            <span>{displayCota ? `Cota ${displayCota}` : 'Sem cota'}</span>
            {client.status === 'inativo' && (
              <Badge variant="secondary" className="text-[9px] py-0 px-1.5">
                Inativo
              </Badge>
            )}
          </div>
        </div>
        {phoneWaHref && (
          <a
            href={phoneWaHref}
            target="_blank"
            rel="noreferrer"
            title={`WhatsApp: ${client.telefone}`}
            className="min-w-[40px] min-h-[40px] rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20 inline-flex items-center justify-center transition-colors touch-manipulation shrink-0"
          >
            <Smartphone className="size-4" />
          </a>
        )}
      </div>

      {/* Card 2: Active Reservations Viewer */}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-primary" />
              Reservas Ativas
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span
                className={cn(
                  'text-2xl font-black tabular-nums leading-none',
                  isOverLimit
                    ? 'text-rose-600 dark:text-rose-400'
                    : isAtLimit
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-foreground'
                )}
              >
                {activeOnBoat.length}
              </span>
              <span className="text-sm font-bold text-muted-foreground tabular-nums">
                / {maxActive}
              </span>
              <span className="text-[11px] text-muted-foreground ml-1">
                {selectedBoat ? `em ${getBoatCode(selectedBoat)}` : 'futuras'}
              </span>
            </div>
          </div>

          <Badge
            variant={isOverLimit ? 'destructive' : isAtLimit ? 'warning' : 'success'}
            className="text-[10px] shrink-0"
          >
            {isOverLimit ? 'Limite excedido' : isAtLimit ? 'No limite' : 'Disponível'}
          </Badge>
        </div>

        {/* Progress bar */}
        <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              isOverLimit
                ? 'bg-rose-500'
                : isAtLimit
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
            )}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Weekend usage summary */}
        {weekendUsage && (
          <div className="flex items-center justify-between text-[11px] text-muted-foreground bg-muted/40 rounded-lg px-2.5 py-1.5 border border-border/60">
            <span className="capitalize">FDS em {weekendUsage.monthLabel}:</span>
            <span className="font-bold text-foreground tabular-nums">
              {weekendUsage.saturdays} Sáb • {weekendUsage.sundays} Dom
            </span>
          </div>
        )}

        {/* Scope toggle when client has reservations on other boats */}
        {hasOtherBoatReservations && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setReservationScope('boat')}
              className={cn(
                'min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition-all touch-manipulation cursor-pointer tabular-nums',
                reservationScope === 'boat'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted/40 text-foreground border-border hover:bg-muted'
              )}
            >
              Nesta embarcação ({activeOnBoat.length})
            </button>
            <button
              type="button"
              onClick={() => setReservationScope('all')}
              className={cn(
                'min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition-all touch-manipulation cursor-pointer tabular-nums',
                reservationScope === 'all'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted/40 text-foreground border-border hover:bg-muted'
              )}
            >
              Todas ({activeAllBoats.length})
            </button>
          </div>
        )}

        {/* Reservations list */}
        {visibleReservations.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2 text-center bg-muted/25 rounded-lg border border-dashed border-border">
            Nenhuma reserva ativa futura.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto subtle-scrollbar pr-0.5">
            {visibleReservations.map((r) => {
              const { dateLabel, weekday, isWeekend } = formatDateWithWeekday(r.data);
              const boat = boatMap.get(r.embarcacaoId);
              const showBoatCode = reservationScope === 'all' || !selectedBoat;
              return (
                <div
                  key={r.id}
                  className={cn(
                    'rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-xs',
                    isWeekend
                      ? 'bg-amber-500/5 border-amber-500/25'
                      : 'bg-muted/35 border-border/70'
                  )}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <Calendar
                      className={cn(
                        'size-3.5 shrink-0',
                        isWeekend ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
                      )}
                    />
                    <div className="min-w-0">
                      <span className="font-bold text-foreground tabular-nums">
                        {dateLabel}
                      </span>
                      <span className="text-[11px] text-muted-foreground capitalize ml-1.5">
                        {weekday}
                      </span>
                      {showBoatCode && boat && (
                        <span className="text-[10px] font-bold text-primary block">
                          {getBoatCode(boat)} — {boat.nome}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {r.tipoReserva === 'extra' && (
                      <Badge variant="warning" className="text-[9px] py-0 px-1.5">
                        EXTRA
                      </Badge>
                    )}
                    <Badge
                      variant={r.status === 'confirmado' ? 'success' : 'secondary'}
                      className="text-[10px] py-0 px-1.5 capitalize"
                    >
                      {r.status || 'agendado'}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Card 3: Financial Summary & Actions */}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Wallet className="size-3.5 text-primary" />
              Situação Financeira
            </span>
            {!financialLoading && !financialError && (
              <Badge
                variant={
                  isFinancialBlocked
                    ? 'destructive'
                    : isInadimplente
                      ? 'destructive'
                      : financialSummary.openReceivables.length > 0
                        ? 'warning'
                        : 'success'
                }
                className="text-[10px] py-0 px-1.5 shrink-0"
              >
                {isFinancialBlocked
                  ? 'Bloqueado'
                  : isInadimplente
                    ? 'Inadimplente'
                    : financialSummary.openReceivables.length > 0
                      ? 'Em Aberto'
                      : 'Em Dia'}
              </Badge>
            )}
          </div>

          <button
            type="button"
            onClick={onRefreshFinancial}
            disabled={financialLoading}
            className="min-w-[40px] min-h-[40px] rounded-xl border border-border bg-muted/40 hover:bg-muted inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation shrink-0"
            aria-label="Atualizar dados financeiros"
          >
            <RefreshCw className={cn('size-4', financialLoading && 'animate-spin')} />
          </button>
        </div>

        {financialLoading ? (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-muted/60 animate-pulse" />
              ))}
            </div>
            <div className="h-10 rounded-xl bg-muted/40 animate-pulse" />
          </div>
        ) : financialError ? (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span className="leading-snug">{financialError}</span>
          </div>
        ) : (
          <>
            {/* 3 KPI boxes */}
            <div className="grid grid-cols-3 gap-2">
              <div
                className={cn(
                  'rounded-xl border p-2.5 min-w-0',
                  financialSummary.totalVencido > 0
                    ? 'bg-rose-500/10 border-rose-500/30'
                    : 'bg-muted/35 border-border/70'
                )}
              >
                <span className="text-[10px] font-bold uppercase text-muted-foreground block truncate">
                  Vencido
                </span>
                <span
                  className={cn(
                    'text-xs font-black tabular-nums block mt-0.5 truncate',
                    financialSummary.totalVencido > 0
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-foreground'
                  )}
                  title={formatBRL(financialSummary.totalVencido)}
                >
                  {formatBRL(financialSummary.totalVencido)}
                </span>
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {financialSummary.overdueReceivables.length} tít.
                </span>
              </div>

              <div className="rounded-xl border border-border/70 bg-muted/35 p-2.5 min-w-0">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block truncate">
                  Em Aberto
                </span>
                <span
                  className="text-xs font-black text-foreground tabular-nums block mt-0.5 truncate"
                  title={formatBRL(financialSummary.totalEmAberto)}
                >
                  {formatBRL(financialSummary.totalEmAberto)}
                </span>
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {financialSummary.openReceivables.length} tít.
                </span>
              </div>

              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-2.5 min-w-0">
                <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 block truncate">
                  Pago
                </span>
                <span
                  className="text-xs font-black text-emerald-700 dark:text-emerald-300 tabular-nums block mt-0.5 truncate"
                  title={formatBRL(financialSummary.totalPago)}
                >
                  {formatBRL(financialSummary.totalPago)}
                </span>
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {financialSummary.paidReceivables.length} tít.
                </span>
              </div>
            </div>

            {/* Priority preview */}
            {urgentItems.length > 0 ? (
              <div className="space-y-1.5">
                {urgentItems.map((tx) => {
                  const isOver = financialSummary.overdueReceivables.some((o) => o.id === tx.id);
                  return (
                    <div
                      key={tx.id}
                      className={cn(
                        'rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-xs',
                        isOver
                          ? 'bg-rose-500/5 border-rose-500/25'
                          : 'bg-muted/30 border-border/70'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground truncate">
                          {tx.descricao || tx.categoria || 'Cobrança'}
                        </p>
                        <p className="text-[10px] text-muted-foreground tabular-nums">
                          Venc: {formatShortDueBR(tx.dataVencimento)}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'font-bold tabular-nums shrink-0',
                          isOver ? 'text-rose-700 dark:text-rose-300' : 'text-foreground'
                        )}
                      >
                        {formatBRL(getTransactionBaseAmount(tx))}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>Sem títulos pendentes para este cliente.</span>
              </div>
            )}

            {client.observacoesFinanceiras && (
              <p className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-2 leading-snug">
                {client.observacoesFinanceiras}
              </p>
            )}

            {/* Quick action buttons */}
            <div className="grid grid-cols-1 gap-2 pt-0.5">
              <Button
                type="button"
                variant="outline"
                onClick={onExpandFinancialReport}
                className="w-full min-h-[44px] rounded-xl text-xs font-bold justify-between touch-manipulation"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="size-4" />
                  <span>Expandir Relatório Financeiro</span>
                </span>
                <ChevronRight className="size-4 opacity-70" />
              </Button>

              <Button
                type="button"
                variant={financialSummary.overdueReceivables.length > 0 ? 'destructive' : 'default'}
                disabled={financialSummary.openReceivables.length === 0}
                onClick={onOpenInvoiceGenerator}
                className="w-full min-h-[44px] rounded-xl text-xs font-bold touch-manipulation"
              >
                <Receipt className="size-4" />
                <span>
                  {financialSummary.openReceivables.length === 0
                    ? 'Sem títulos em aberto para fatura'
                    : financialSummary.overdueReceivables.length > 0
                      ? `Gerar Fatura (${financialSummary.overdueReceivables.length} venc.)`
                      : `Gerar Fatura (${financialSummary.openReceivables.length} em aberto)`}
                </span>
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
