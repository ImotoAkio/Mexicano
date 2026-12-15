import type { Embarcacao } from '../types';

export const INSURANCE_WARNING_DAYS = 30;

/**
 * Interpreta uma string YYYY-MM-DD no fuso horário local (meia-noite local),
 * evitando o deslocamento de -1 dia causado por `new Date('YYYY-MM-DD')` em UTC.
 */
export function parseLocalYmd(dateStr?: string | null): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

/**
 * Calcula a diferença em dias inteiros entre `refDate` (meia-noite local) e `dateStr`.
 */
export function getDaysUntilDate(dateStr?: string | null, refDate: Date = new Date()): number | null {
  const target = parseLocalYmd(dateStr);
  if (!target) return null;
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

/**
 * Formata YYYY-MM-DD em DD/MM/YYYY ou DD/MM/YY.
 */
export function formatDateBr(dateStr?: string | null, shortYear = false): string {
  if (!dateStr) return '';
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return dateStr;
  const [, yyyy, mm, dd] = match;
  return shortYear ? `${dd}/${mm}/${yyyy.slice(2)}` : `${dd}/${mm}/${yyyy}`;
}

export type InsuranceAlertStatus = 'vencido' | 'proximo' | 'vigente' | 'nao_informado';

export interface BoatInsuranceAlert {
  status: InsuranceAlertStatus;
  daysDiff: number | null;
  validadeSeguro: string | null;
  formattedDate: string | null;
  shortDate: string | null;
}

export interface BoatInsuranceAlertItem {
  boat: Embarcacao;
  alert: BoatInsuranceAlert;
}

export interface FleetInsuranceSummary {
  expired: BoatInsuranceAlertItem[];
  expiringSoon: BoatInsuranceAlertItem[];
  totalAlerts: number;
  byBoatId: Map<string, BoatInsuranceAlert>;
}

/**
 * Avalia o status da apólice/bilhete de seguro de uma embarcação em relação a `refDate`.
 */
export function getBoatInsuranceAlert(
  boat: Embarcacao,
  warningDays = INSURANCE_WARNING_DAYS,
  refDate: Date = new Date()
): BoatInsuranceAlert {
  const rawDate = boat.validadeSeguro || (boat.acessorios as any)?.validadeSeguro || null;
  const validadeSeguro = typeof rawDate === 'string' && rawDate.trim() ? rawDate.trim() : null;
  const daysDiff = getDaysUntilDate(validadeSeguro, refDate);

  if (!validadeSeguro || daysDiff === null) {
    return {
      status: 'nao_informado',
      daysDiff: null,
      validadeSeguro: null,
      formattedDate: null,
      shortDate: null,
    };
  }

  let status: InsuranceAlertStatus = 'vigente';
  if (daysDiff < 0) status = 'vencido';
  else if (daysDiff <= warningDays) status = 'proximo';

  return {
    status,
    daysDiff,
    validadeSeguro,
    formattedDate: formatDateBr(validadeSeguro, false),
    shortDate: formatDateBr(validadeSeguro, true),
  };
}

/**
 * Resume os seguros vencidos e próximos de vencer da frota ativa (exclui embarcações `inativo`).
 */
export function summarizeFleetInsuranceAlerts(
  boats: Embarcacao[],
  warningDays = INSURANCE_WARNING_DAYS,
  refDate: Date = new Date()
): FleetInsuranceSummary {
  const expired: BoatInsuranceAlertItem[] = [];
  const expiringSoon: BoatInsuranceAlertItem[] = [];
  const byBoatId = new Map<string, BoatInsuranceAlert>();

  for (const boat of boats) {
    if (boat.status === 'inativo') continue;
    const alert = getBoatInsuranceAlert(boat, warningDays, refDate);
    byBoatId.set(boat.id, alert);
    if (alert.status === 'vencido') {
      expired.push({ boat, alert });
    } else if (alert.status === 'proximo') {
      expiringSoon.push({ boat, alert });
    }
  }

  const byDaysAsc = (a: BoatInsuranceAlertItem, b: BoatInsuranceAlertItem) =>
    (a.alert.daysDiff ?? 0) - (b.alert.daysDiff ?? 0);

  expired.sort(byDaysAsc);
  expiringSoon.sort(byDaysAsc);

  return {
    expired,
    expiringSoon,
    totalAlerts: expired.length + expiringSoon.length,
    byBoatId,
  };
}
