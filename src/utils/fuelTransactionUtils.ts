/**
 * Helpers puros para normalização de datas, litragem, status e metadados de abastecimentos.
 */
import { isPartnerFuelEntity, type PartnerFuelType } from './constants';

export function getTodayLocalYMD(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const yyyy = parts.find(p => p.type === 'year')?.value;
    const mm = parts.find(p => p.type === 'month')?.value;
    const dd = parts.find(p => p.type === 'day')?.value;
    if (yyyy && mm && dd) return `${yyyy}-${mm}-${dd}`;
  } catch {
    // fallback local
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseYMD(val?: string | Date | null): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return getTodayLocalYMD(val);
  }
  const str = String(val).trim();
  if (!str || str === 'null' || str === 'undefined') return null;

  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  return null;
}

export function formatDateBR(val?: string | null): string {
  const ymd = parseYMD(val);
  if (!ymd) return '-';
  const [yyyy, mm, dd] = ymd.split('-');
  return `${dd}/${mm}/${yyyy}`;
}

export function getCanonicalFuelDate(t: any): string | null {
  if (!t) return null;
  return (
    parseYMD(t.dataEmissao) ||
    parseYMD(t.metadata?.dataAbastecimento) ||
    parseYMD(t.data) ||
    parseYMD(t.dataVencimento) ||
    parseYMD(t.dataPagamento) ||
    parseYMD(t.reservationRef?.data) ||
    parseYMD(t.createdAt)
  );
}

export function parseFuelLitersValue(val: any): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : 0;
  const parsed = parseFloat(String(val).trim().replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

const FUEL_REVENUE_CATEGORIES = new Set([
  'combustivel',
  'combustível',
  'abastecimento marina',
  'abastecimento',
  'recebimento combustivel',
  'recebimento combustível',
]);

export function isRevenueFuelTransaction(t: any): boolean {
  if (!t) return false;
  const tipoLower = String(t.tipo || 'receita').toLowerCase().trim();
  if (tipoLower === 'despesa') return false;
  const statusLower = String(t.status || '').toLowerCase().trim();
  if (statusLower === 'cancelado' || statusLower === 'estornado') return false;

  const catLower = String(t.categoria || '').toLowerCase().trim();
  if (FUEL_REVENUE_CATEGORIES.has(catLower)) return true;

  const descLower = String(t.descricao || '').toLowerCase();
  return descLower.includes('abastecimento') || descLower.includes('litros');
}

export function getFuelLiters(t: any): number {
  if (!t) return 0;
  const metaLitros = parseFuelLitersValue(t.metadata?.litros ?? t.metadata?.conferencia?.litros);
  if (metaLitros > 0) return metaLitros;

  const resLitros = parseFuelLitersValue(t.reservationRef?.abastecimentoLitros);
  if (resLitros > 0) return resLitros;

  const desc = String(t.descricao || '');
  if (desc) {
    const match =
      desc.match(/:\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:litros?|lts?|l)\b/i) ||
      desc.match(/\b([0-9]+(?:[.,][0-9]+)?)\s*(?:litros?|lts?|l)\b/i);
    if (match) {
      const parsed = parseFloat(match[1].replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

export interface DedupDirectFuelLike {
  id?: string | number | null;
  reservaId?: string | null;
  embarcacaoId?: string | null;
  data?: string | null;
  litrosParsed?: number | null;
}

export interface DedupReservationFuelLike {
  reservaId?: string | null;
  reservationRef?: { id?: string | null } | null;
  embarcacaoId?: string | null;
  data?: string | null;
  litrosParsed?: number | null;
}

export function deduplicateReservationFuelTransactions<
  TDirect extends DedupDirectFuelLike,
  TRes extends DedupReservationFuelLike,
>(directTransactionsAll: TDirect[], reservationFuelAll: TRes[]): TRes[] {
  const linkedReservaIds = new Set<string>();
  const unlinkedByBoatDate = new Map<string, Array<{ key: string; liters: number }>>();

  directTransactionsAll.forEach((dt, idx) => {
    const rId = dt?.reservaId ? String(dt.reservaId).trim() : '';
    if (rId) {
      linkedReservaIds.add(rId);
      return;
    }
    const boatId = dt?.embarcacaoId ? String(dt.embarcacaoId).trim() : '';
    const dateKey = dt?.data ? String(dt.data).trim() : '';
    if (!boatId || !dateKey) return;
    const mapKey = `${boatId}__${dateKey}`;
    const list = unlinkedByBoatDate.get(mapKey) || [];
    const txKey = dt?.id !== undefined && dt?.id !== null && String(dt.id).trim() !== ''
      ? String(dt.id)
      : `__unlinked_${idx}`;
    list.push({ key: txKey, liters: Number(dt?.litrosParsed || 0) });
    unlinkedByBoatDate.set(mapKey, list);
  });

  const consumedUnlinkedIds = new Set<string>();

  return reservationFuelAll.filter((rf) => {
    const rfResId = String(rf?.reservaId || rf?.reservationRef?.id || '').trim();
    if (rfResId && linkedReservaIds.has(rfResId)) {
      return false;
    }

    const boatId = rf?.embarcacaoId ? String(rf.embarcacaoId).trim() : '';
    const dateKey = rf?.data ? String(rf.data).trim() : '';
    const rfLiters = Number(rf?.litrosParsed || 0);
    if (!boatId || !dateKey) {
      return true;
    }

    const candidates = (unlinkedByBoatDate.get(`${boatId}__${dateKey}`) || []).filter(
      (c) => !consumedUnlinkedIds.has(c.key)
    );
    if (candidates.length === 0) {
      return true;
    }

    const singleMatch = candidates.find((c) => Math.abs(c.liters - rfLiters) <= 0.5);
    if (singleMatch) {
      consumedUnlinkedIds.add(singleMatch.key);
      return false;
    }

    if (candidates.length >= 2) {
      const sumLiters = candidates.reduce((sum, c) => sum + c.liters, 0);
      if (Math.abs(sumLiters - rfLiters) <= 0.5) {
        candidates.forEach((c) => consumedUnlinkedIds.add(c.key));
        return false;
      }
    }

    return true;
  });
}

export function getFuelReceiptUrl(t: any): string | null {
  if (!t) return null;
  return t.comprovanteUrl || t.comprovante || t.reservationRef?.abastecimentoComprovanteUrl || null;
}

export function getFuelOperator(t: any): string {
  if (!t) return '';
  return (
    t.operador ||
    t.operadorMarina ||
    t.operadorAbastecimento ||
    t.reservationRef?.abastecimentoOperador ||
    t.reservationRef?.operadorChegada ||
    ''
  );
}

export function getFuelObservation(t: any): string {
  if (!t) return '';
  return String(
    t.observacao ||
      t.abastecimentoObservacao ||
      t.metadata?.observacao ||
      t.reservationRef?.abastecimentoObservacao ||
      ''
  ).trim();
}

export function getFuelPartnerType(t: any): PartnerFuelType | null {
  if (!t) return null;
  return isPartnerFuelEntity({
    clienteId: t.clienteId || t.reservationRef?.clienteId,
    embarcacaoId: t.embarcacaoId || t.reservationRef?.embarcacaoId,
    origem: t.origem || t.reservationRef?.origem,
    metodoPagamento: t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento,
    metadata: t.metadata,
  });
}

export function isAvulsoFuel(t: any): boolean {
  if (!t) return false;
  if (getFuelPartnerType(t) !== null) return false;
  return Boolean(
    t.isAvulso ||
      t.metadata?.isAvulso ||
      !t.embarcacaoId ||
      t.embarcacaoId === 'embarcacao_avulsa' ||
      String(t.descricao || '').toLowerCase().includes('avulso')
  );
}

export interface FuelStatusClassification {
  isAwaitingConference: boolean;
  isPaidOrApproved: boolean;
  isVencido: boolean;
  isSemCobranca: boolean;
  isFaturado: boolean;
  isFaturaParceiro: boolean;
  partnerType: PartnerFuelType | null;
  label: string;
  badgeVariant: 'conference' | 'approved' | 'paid' | 'overdue' | 'pending' | 'no_charge';
}

export function classifyFuelStatus(t: any): FuelStatusClassification {
  const stLower = String(t?.status || '').toLowerCase().trim();
  const resStLower = String(t?.reservationRef?.abastecimentoStatusCobranca || '').toLowerCase().trim();
  const pmLower = String(t?.metodoPagamento || t?.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase().trim();
  const descLower = String(t?.descricao || '').toLowerCase();

  const partnerType = getFuelPartnerType(t);
  const isFaturaParceiro =
    pmLower === 'fatura_passeios_vale' ||
    pmLower === 'fatura_mexicano' ||
    pmLower === 'fatura_pecas_servicos' ||
    Boolean(t?.metadata?.faturaParceiro);

  const isFaturado =
    !isFaturaParceiro &&
    (pmLower === 'faturado' ||
      descLower.includes('faturado') ||
      descLower.includes('administradora'));

  const isAwaitingConference =
    !isFaturaParceiro &&
    (t?.conferenciaStatus === 'pendente' ||
      stLower === 'aguardando_aprovacao' ||
      t?.metadata?.conferencia?.status === 'pendente');

  const isVencido = stLower === 'vencido' && !isAwaitingConference;

  if (isFaturaParceiro) {
    const isPaidPartner = ['pago', 'realizado'].includes(stLower) || (t?.isFromReservation && resStLower === 'pago');
    if (isPaidPartner) {
      return {
        isAwaitingConference: false,
        isPaidOrApproved: true,
        isVencido: false,
        isSemCobranca: false,
        isFaturado: false,
        isFaturaParceiro: true,
        partnerType,
        label: 'Fatura Paga',
        badgeVariant: 'paid',
      };
    }
    if (isVencido) {
      return {
        isAwaitingConference: false,
        isPaidOrApproved: false,
        isVencido: true,
        isSemCobranca: false,
        isFaturado: false,
        isFaturaParceiro: true,
        partnerType,
        label: 'Fatura Vencida',
        badgeVariant: 'overdue',
      };
    }
    return {
      isAwaitingConference: false,
      isPaidOrApproved: false,
      isVencido: false,
      isSemCobranca: false,
      isFaturado: false,
      isFaturaParceiro: true,
      partnerType,
      label: t?.metadata?.faturaNumero ? 'Fatura Em Aberto' : 'A Faturar',
      badgeVariant: 'pending',
    };
  }

  const isSemCobrancaFlag = pmLower === 'sem_cobranca' || Boolean(t?.isSemCobranca);
  const isExplicitlyPaid =
    ['pago', 'cobrado', 'realizado'].includes(stLower) ||
    ['pago', 'cobrado'].includes(resStLower);
  const isApprovedFaturado =
    isFaturado && !isAwaitingConference && stLower === 'lancado';

  const isPaidOrApproved =
    !isAwaitingConference &&
    !isVencido &&
    !isSemCobrancaFlag &&
    (isExplicitlyPaid || isApprovedFaturado);

  const isSemCobranca =
    !isAwaitingConference &&
    !isPaidOrApproved &&
    isSemCobrancaFlag;

  if (isAwaitingConference) {
    return {
      isAwaitingConference,
      isPaidOrApproved: false,
      isVencido: false,
      isSemCobranca: false,
      isFaturado,
      isFaturaParceiro: false,
      partnerType,
      label: 'Em Conferência Admin',
      badgeVariant: 'conference',
    };
  }
  if (isVencido) {
    return {
      isAwaitingConference: false,
      isPaidOrApproved: false,
      isVencido: true,
      isSemCobranca: false,
      isFaturado,
      isFaturaParceiro: false,
      partnerType,
      label: 'Vencido',
      badgeVariant: 'overdue',
    };
  }
  if (isPaidOrApproved) {
    return {
      isAwaitingConference: false,
      isPaidOrApproved: true,
      isVencido: false,
      isSemCobranca: false,
      isFaturado,
      isFaturaParceiro: false,
      partnerType,
      label: isFaturado ? 'Faturado (Aprovado)' : 'Pago',
      badgeVariant: isFaturado ? 'approved' : 'paid',
    };
  }
  if (isSemCobranca) {
    return {
      isAwaitingConference: false,
      isPaidOrApproved: false,
      isVencido: false,
      isSemCobranca: true,
      isFaturado,
      isFaturaParceiro: false,
      partnerType,
      label: 'Aguard. Conferência',
      badgeVariant: 'no_charge',
    };
  }
  return {
    isAwaitingConference: false,
    isPaidOrApproved: false,
    isVencido: false,
    isSemCobranca: false,
    isFaturado,
    isFaturaParceiro: false,
    partnerType,
    label: 'Pendente',
    badgeVariant: 'pending',
  };
}
