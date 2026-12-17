import React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  formatDueDateBR,
  type ReservationFinancialStatus,
} from '../../utils/marinaFinancialStatus';
import { cn } from '@/lib/utils';

interface FinancialStatusBadgeProps {
  finStatus?: ReservationFinancialStatus | null;
  compact?: boolean;
  className?: string;
}

export const FinancialStatusBadge: React.FC<FinancialStatusBadgeProps> = ({
  finStatus,
  compact = false,
  className = '',
}) => {
  if (!finStatus || finStatus.status === 'nao_aplicavel') return null;

  if (finStatus.status === 'em_dia') {
    return (
      <span
        title={finStatus.detail}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200 font-bold shrink-0',
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
          className
        )}
      >
        <CheckCircle2 className={cn('shrink-0 text-emerald-600', compact ? 'w-3 h-3' : 'w-3.5 h-3.5')} />
        <span>{finStatus.label}</span>
      </span>
    );
  }

  if (finStatus.status === 'inadimplente') {
    return (
      <span
        title={finStatus.detail}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border bg-rose-100 text-rose-800 border-rose-300 font-bold shrink-0',
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
          className
        )}
      >
        <AlertTriangle className={cn('shrink-0 text-rose-600', compact ? 'w-3 h-3' : 'w-3.5 h-3.5')} />
        <span>{finStatus.label}</span>
      </span>
    );
  }

  if (finStatus.status === 'alerta_cliente') {
    return (
      <span
        title={finStatus.detail}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border bg-amber-100 text-amber-800 border-amber-300 font-bold shrink-0',
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
          className
        )}
      >
        <AlertTriangle className={cn('shrink-0 text-amber-600', compact ? 'w-3 h-3' : 'w-3.5 h-3.5')} />
        <span>{finStatus.label}</span>
      </span>
    );
  }

  return (
    <span
      title={finStatus.detail}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border bg-slate-100 text-slate-500 border-slate-200 font-semibold shrink-0',
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
        className
      )}
    >
      <span>{compact ? finStatus.shortLabel : finStatus.label}</span>
    </span>
  );
};

interface FinancialLaunchAlertBoxProps {
  finStatus?: ReservationFinancialStatus | null;
  compact?: boolean;
  onRefreshFinance?: () => void;
  isRefreshing?: boolean;
  className?: string;
}

export const FinancialLaunchAlertBox: React.FC<FinancialLaunchAlertBoxProps> = ({
  finStatus,
  compact = false,
  onRefreshFinance,
  isRefreshing = false,
  className = '',
}) => {
  if (
    !finStatus ||
    (finStatus.status !== 'inadimplente' && finStatus.status !== 'alerta_cliente')
  ) {
    return null;
  }

  if (finStatus.status === 'alerta_cliente') {
    return (
      <div
        className={cn(
          'bg-amber-50 border border-amber-200 text-amber-900 rounded-xl flex items-start gap-2',
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'p-2.5 text-xs',
          className
        )}
      >
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 leading-snug">
          <p className="font-bold text-amber-950">
            Pendência Financeira (outro vínculo)
          </p>
          <p className="text-amber-800 mt-0.5">{finStatus.detail}</p>
        </div>
      </div>
    );
  }

  const blockInfo = finStatus.blockInfo;
  const heading = blockInfo?.isBoatWideBlock
    ? 'Embarcação Bloqueada — Inadimplência'
    : 'Cliente Inadimplente — Conferir antes de descer';
  const oldestDueBR = formatDueDateBR(blockInfo?.oldestDueDate);

  return (
    <div
      className={cn(
        'bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-start justify-between gap-2',
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'p-2.5 text-xs',
        className
      )}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 leading-snug">
          <p className="font-extrabold text-rose-950">{heading}</p>
          <p className="text-rose-800 mt-0.5">
            {finStatus.detail}
            {oldestDueBR ? ` · Venc. mais antigo: ${oldestDueBR}` : ''}
          </p>
        </div>
      </div>
      {onRefreshFinance && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRefreshFinance();
          }}
          disabled={isRefreshing}
          className="px-2 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={cn('w-3 h-3', isRefreshing && 'animate-spin')} />
          <span>Reverificar</span>
        </button>
      )}
    </div>
  );
};
