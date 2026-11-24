import { Chamado, Manutencao, ManutencaoTimelineItem, Reserva } from '../types';
import { getAdminToken } from '../db';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    return new Date(Number(y), Number(m) - 1, Number(d));
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

export function formatDateBR(iso?: string | null): string {
  if (!iso || typeof iso !== 'string') return '—';
  const ymdMatch = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
  }
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('pt-BR');
}

export interface StageAgeInput {
  status?: string;
  dataEnvioOrcamento?: string;
  dataInicioServico?: string;
  dataAprovacao?: string;
  dataAbertura?: string;
  dataChamado?: string;
  dataSaida?: string;
  createdAt?: string;
}

export function getStageAgeDays(item: StageAgeInput): number {
  let refDateStr: string | undefined;
  if (item.status === 'aguardando_aprovacao') {
    refDateStr = item.dataEnvioOrcamento || item.createdAt;
  } else if (item.status === 'aguardando_peca' || item.status === 'em_execucao') {
    refDateStr = item.dataInicioServico || item.dataAprovacao || item.createdAt;
  } else {
    refDateStr = item.createdAt || item.dataAbertura || item.dataChamado || item.dataSaida;
  }
  const ref = parseLocalDate(refDateStr);
  if (!ref) return 0;
  const today = parseLocalDate(getTodayIsoDate())!;
  const diff = Math.floor((today.getTime() - ref.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export interface DeadlineInfo {
  status: 'overdue' | 'today' | 'soon' | 'ok' | 'none';
  diffDays: number;
  label: string;
}

export function getDeadlineInfo(prazoEntrega?: string | null, status?: string): DeadlineInfo {
  if (!prazoEntrega || !String(prazoEntrega).trim()) {
    return { status: 'none', diffDays: 0, label: '' };
  }
  const st = String(status || '').toLowerCase();
  if (st === 'concluido' || st === 'concluida' || st === 'reprovado' || st === 'cancelado' || st === 'cancelada') {
    return { status: 'none', diffDays: 0, label: '' };
  }
  const target = parseLocalDate(prazoEntrega);
  const today = parseLocalDate(getTodayIsoDate());
  if (!target || !today) {
    return { status: 'none', diffDays: 0, label: '' };
  }
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { status: 'overdue', diffDays, label: `Atrasado ${Math.abs(diffDays)}d` };
  }
  if (diffDays === 0) {
    return { status: 'today', diffDays: 0, label: 'Vence hoje' };
  }
  if (diffDays <= 2) {
    return { status: 'soon', diffDays, label: `Entrega em ${diffDays}d` };
  }
  const ddMm = `${String(target.getDate()).padStart(2, '0')}/${String(target.getMonth() + 1).padStart(2, '0')}`;
  return { status: 'ok', diffDays, label: `Prazo ${ddMm}` };
}

export function getConflictingReservations(
  boatId: string,
  reservations: Reserva[],
  prazoEntrega?: string | null
): Reserva[] {
  if (!boatId || !Array.isArray(reservations) || reservations.length === 0) return [];
  const todayStr = getTodayIsoDate();
  let endStr: string;
  if (prazoEntrega && /^\d{4}-\d{2}-\d{2}/.test(prazoEntrega.trim())) {
    const cleanPrazo = prazoEntrega.trim().slice(0, 10);
    if (cleanPrazo >= todayStr) {
      endStr = cleanPrazo;
    } else {
      const plus7 = new Date();
      plus7.setDate(plus7.getDate() + 7);
      endStr = `${plus7.getFullYear()}-${String(plus7.getMonth() + 1).padStart(2, '0')}-${String(plus7.getDate()).padStart(2, '0')}`;
    }
  } else {
    const plus7 = new Date();
    plus7.setDate(plus7.getDate() + 7);
    endStr = `${plus7.getFullYear()}-${String(plus7.getMonth() + 1).padStart(2, '0')}-${String(plus7.getDate()).padStart(2, '0')}`;
  }

  return reservations
    .filter(r => {
      if (r.embarcacaoId !== boatId) return false;
      const st = String(r.status || '').toLowerCase();
      if (st === 'cancelado' || st === 'cancelada' || st === 'cancelled') return false;
      const d = String(r.data || '').slice(0, 10);
      return d >= todayStr && d <= endStr;
    })
    .sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')));
}

export function createTimelineEntry(
  tipo: ManutencaoTimelineItem['tipo'],
  mensagem: string,
  autor: string,
  visivelCliente: boolean = false
): ManutencaoTimelineItem {
  return {
    id: `tl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo,
    mensagem,
    autor: autor || 'Peças & Serviços',
    visivelCliente,
    data: new Date().toISOString(),
  };
}

export async function uploadMaintenancePhotos(files: FileList | File[], isClient: boolean = false): Promise<string[]> {
  const fileArr = Array.from(files || []).slice(0, 5);
  if (fileArr.length === 0) return [];

  const formData = new FormData();
  for (const f of fileArr) {
    formData.append('images', f);
  }

  const token = isClient
    ? ((typeof window !== 'undefined' && (window as any).__CLIENT_TOKEN__) || localStorage.getItem('client_token'))
    : getAdminToken();

  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch('/api/upload/maintenance-media', {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || `Falha ao enviar fotos (HTTP ${res.status}).`);
  }
  return Array.isArray(data.urls) ? data.urls : [];
}
