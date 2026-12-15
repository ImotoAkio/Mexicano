import React, { useMemo, useState } from 'react';
import { ShieldAlert, Clock, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { Embarcacao } from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import {
  INSURANCE_WARNING_DAYS,
  summarizeFleetInsuranceAlerts,
  type BoatInsuranceAlertItem,
} from '../../utils/insuranceAlerts';

interface InsuranceAlertsBannerProps {
  boats: Embarcacao[];
  variant?: 'dashboard' | 'boats';
  warningDays?: number;
  activeFilter?: string;
  onFilterClick?: (mode: 'seguro_vencido' | 'seguro_proximo' | 'seguro_alerta') => void;
  onSelectBoat?: (boat: Embarcacao) => void;
  onNavigateToBoats?: () => void;
}

const MAX_CHIPS_COLLAPSED = 8;

export default function InsuranceAlertsBanner({
  boats,
  variant = 'boats',
  warningDays = INSURANCE_WARNING_DAYS,
  activeFilter,
  onFilterClick,
  onSelectBoat,
  onNavigateToBoats,
}: InsuranceAlertsBannerProps) {
  const [expanded, setExpanded] = useState(false);

  const summary = useMemo(
    () => summarizeFleetInsuranceAlerts(boats, warningDays),
    [boats, warningDays]
  );

  if (summary.totalAlerts === 0) return null;

  const hasExpired = summary.expired.length > 0;
  const hasExpiring = summary.expiringSoon.length > 0;

  const headlineParts: string[] = [];
  if (hasExpired) {
    headlineParts.push(
      `${summary.expired.length} ${summary.expired.length === 1 ? 'seguro vencido' : 'seguros vencidos'}`
    );
  }
  if (hasExpiring) {
    headlineParts.push(
      `${summary.expiringSoon.length} ${
        summary.expiringSoon.length === 1 ? 'próximo de vencer' : 'próximos de vencer'
      } (≤ ${warningDays}d)`
    );
  }

  const allItems: BoatInsuranceAlertItem[] = [...summary.expired, ...summary.expiringSoon];
  const visibleItems = expanded ? allItems : allItems.slice(0, MAX_CHIPS_COLLAPSED);
  const hiddenCount = allItems.length - visibleItems.length;

  const formatChipTiming = (daysDiff: number | null) => {
    if (daysDiff === null) return '';
    if (daysDiff < 0) return `vencido há ${Math.abs(daysDiff)}d`;
    if (daysDiff === 0) return 'vence hoje';
    return `vence em ${daysDiff}d`;
  };

  return (
    <div
      className={`p-3.5 rounded-xl border flex flex-col gap-3 text-xs ${
        hasExpired
          ? 'bg-rose-50 border-rose-200 text-rose-950'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          {hasExpired ? (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          ) : (
            <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          )}
          <div>
            <span className="font-bold block">
              Alerta de Seguro DPEM / Náutico: {headlineParts.join(' e ')}
            </span>
            <span className="text-[11px] opacity-90">
              {onSelectBoat
                ? 'Clique em uma embarcação abaixo para atualizar a apólice e a data de vencimento.'
                : 'Acesse Cadastro de Embarcações para anexar os bilhetes renovados e atualizar as validades.'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {variant === 'boats' && onFilterClick && (
            <>
              {hasExpired && (
                <button
                  type="button"
                  onClick={() => onFilterClick('seguro_vencido')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    activeFilter === 'seguro_vencido'
                      ? 'bg-rose-700 text-white border-rose-700'
                      : 'bg-white text-rose-800 border-rose-200 hover:bg-rose-100/70'
                  }`}
                >
                  {activeFilter === 'seguro_vencido'
                    ? 'Mostrar todas'
                    : `Vencidos (${summary.expired.length})`}
                </button>
              )}
              {hasExpiring && (
                <button
                  type="button"
                  onClick={() => onFilterClick('seguro_proximo')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    activeFilter === 'seguro_proximo'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100/70'
                  }`}
                >
                  {activeFilter === 'seguro_proximo'
                    ? 'Mostrar todas'
                    : `Próx. ${warningDays}d (${summary.expiringSoon.length})`}
                </button>
              )}
            </>
          )}

          {variant === 'dashboard' && onNavigateToBoats && (
            <button
              type="button"
              onClick={onNavigateToBoats}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <span>Ver Embarcações</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Chips compactos das embarcações com seguro vencido ou próximo de vencer */}
      <div className="flex items-center flex-wrap gap-1.5">
        {visibleItems.map(({ boat, alert }) => {
          const isExp = alert.status === 'vencido';
          const code = getBoatCode(boat);
          const showName = boat.nome && boat.nome.toUpperCase() !== code.toUpperCase();
          return (
            <button
              key={boat.id}
              type="button"
              onClick={() => (onSelectBoat ? onSelectBoat(boat) : onNavigateToBoats?.())}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors cursor-pointer ${
                isExp
                  ? 'bg-white/90 border-rose-200 text-rose-900 hover:bg-white'
                  : 'bg-white/90 border-amber-200 text-amber-900 hover:bg-white'
              }`}
              title={`${code}${showName ? ` (${boat.nome})` : ''} — Validade: ${alert.formattedDate}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isExp ? 'bg-rose-600' : 'bg-amber-500'
                }`}
              />
              <span className="font-bold">{code}</span>
              {showName && (
                <span className="truncate max-w-[110px] opacity-80">{boat.nome}</span>
              )}
              <span className="opacity-75">
                • {formatChipTiming(alert.daysDiff)} ({alert.shortDate})
              </span>
            </button>
          );
        })}

        {allItems.length > MAX_CHIPS_COLLAPSED && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/70 hover:bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3 h-3" />
                <span>Recolher</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3 h-3" />
                <span>Mostrar todas (+{hiddenCount})</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
