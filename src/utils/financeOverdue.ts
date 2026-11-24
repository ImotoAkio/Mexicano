export const CLOSED_FINANCIAL_STATUSES = [
  'pago',
  'cancelado',
  'realizado',
  'estornado',
  'negociado',
] as const;

export function getTodayBrasiliaStr(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
  } catch {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

export function normalizeDueDateYMD(raw: any): string {
  if (!raw) return '';
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return '';
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return '';

  const isoPrefix = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) {
    return isoPrefix[1];
  }

  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  return '';
}

export function isTransactionClosed(tx: any): boolean {
  const st = String(tx?.status || '').toLowerCase().trim();
  return (CLOSED_FINANCIAL_STATUSES as readonly string[]).includes(st);
}

export function parseFinancialRate(raw: any, fallback: number): number {
  if (raw === null || raw === undefined) return fallback;
  const trimmed = String(raw).trim().replace(',', '.');
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

export function getTransactionBaseAmount(tx: any): number {
  if (!tx) return 0;
  if (
    tx.valorSaldo !== null &&
    tx.valorSaldo !== undefined &&
    Number(tx.valorSaldo) > 0 &&
    Number(tx.valorPago || 0) > 0
  ) {
    return Number(tx.valorSaldo);
  }
  return Number(tx.valor || 0);
}

export function isTransactionStrictlyOverdue(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  if (dueYmd) {
    return dueYmd < todayStr;
  }

  const st = String(tx.status || '').toLowerCase().trim();
  return st === 'vencido' || st === 'atrasado';
}

export function isTransactionDueToday(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  return Boolean(dueYmd && dueYmd === todayStr);
}

export function isTransactionUpcoming(
  tx: any,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;
  return !isTransactionStrictlyOverdue(tx, todayStr);
}

export function isBlockingReservationTransaction(
  tx: any,
  reservaId?: string | null,
  todayStr: string = getTodayBrasiliaStr()
): boolean {
  if (!tx || !reservaId) return false;
  if (String(tx.reservaId || '') !== String(reservaId)) return false;
  if (tx.tipo && String(tx.tipo).toLowerCase().trim() !== 'receita') return false;
  if (isTransactionClosed(tx)) return false;

  const dueYmd = normalizeDueDateYMD(tx.dataVencimento);
  return !dueYmd || dueYmd <= todayStr;
}
