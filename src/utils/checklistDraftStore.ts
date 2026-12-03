/**
 * Persistência resiliente em tripla camada para rascunhos de checklist:
 *  1. Espelho síncrono imediato em localStorage (0ms — sobrevive a fechamentos abruptos/crash)
 *  2. IndexedDB com armazenamento binário de Blobs das fotos (suporta offline total)
 *  3. Sincronização em servidor MySQL (sobrevive a troca de aparelho ou limpeza de cache)
 */

export const CHECKLIST_DRAFTS_CHANGED_EVENT = 'marina:checklist_drafts_changed';
export const ACTIVE_CHECKLIST_SESSION_KEY = 'marina_active_checklist_session_v1';
export const CHECKLIST_DRAFTS_SYNC_MIRROR_KEY = 'marina_checklist_drafts_mirror_v2';
export const DRAFT_TTL_MS = 72 * 60 * 60 * 1000; // 72 horas
const ACTIVE_SESSION_TTL_MS = 48 * 60 * 60 * 1000; // 48 horas
const RECENT_BOAT_MATCH_WINDOW_MS = 18 * 60 * 60 * 1000; // 18 horas

const DB_NAME = 'marina_operador_checklists_v1';
const DB_VERSION = 1;
const STORE_DRAFTS = 'drafts';
const STORE_BLOBS = 'blobs';
const FALLBACK_DRAFTS_STORAGE_KEY = 'marina_checklist_drafts_fallback_v1';

export type ChecklistTipo = 'descida' | 'subida' | 'saida' | 'retorno' | 'avulso';

export interface ChecklistSafetyItems {
  coletes: boolean;
  extintor: boolean;
  cortaCorrente: boolean;
  ancora: boolean;
  documento: boolean;
  boiaCircular: boolean;
  primeirosSocorros: boolean;
}

export interface DraftExtraItem {
  id: string;
  remoteUrl?: string;
  blobKey?: string;
  status: 'uploaded' | 'uploading' | 'error';
}

export interface ChecklistDraftRecord {
  draftKey: string;
  tipo: ChecklistTipo;
  reservaId?: string | null;
  embarcacaoId?: string | null;
  selectedDate: string;
  boatCode: string;
  boatName: string;
  boatTipo?: string;
  isJetSki: boolean;
  totalRequired: number;
  reservaSnapshot?: any | null;
  embarcacaoSnapshot?: any | null;
  step: number;
  activeAngleIdx: number;
  remoteFotos: Record<string, string>;
  pendingAngleBlobs: Record<string, string>;
  anglePhotoItems?: Record<string, DraftExtraItem[]>;
  extraItems: DraftExtraItem[];
  itensSeguranca: ChecklistSafetyItems | any;
  remoteSafetyFotos?: Record<string, string>;
  pendingSafetyBlobs?: Record<string, string>;
  safetyPhotoItems?: Record<string, DraftExtraItem[]>;
  safetyTimestamps?: Record<string, number>;
  deletedSafetyFotos?: Record<string, number>;
  acessoriosChecks?: Record<string, boolean>;
  observacoes: string;
  angleTimestamps?: Record<string, number>;
  deletedAngles?: Record<string, number>;
  serverSyncedAt?: number;
  updatedAt: number;
}

export interface ChecklistDraftSummary {
  draftKey: string;
  tipo: ChecklistTipo;
  reservaId?: string | null;
  embarcacaoId?: string | null;
  selectedDate: string;
  boatCode: string;
  boatName: string;
  filledCount: number;
  totalRequired: number;
  pendingUploadCount: number;
  updatedAt: number;
}

export interface ActiveChecklistSession {
  draftKey: string;
  tipo: ChecklistTipo;
  reservaId?: string | null;
  embarcacaoId?: string | null;
  selectedDate: string;
  openedAt: number;
}

export interface DraftLookupParams {
  draftKey?: string;
  tipo?: ChecklistTipo;
  reservaId?: string | null;
  embarcacaoId?: string | null;
  selectedDate?: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function dispatchDraftsChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(CHECKLIST_DRAFTS_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  try {
    const storage = navigator.storage;
    if (storage && typeof storage.persist === 'function') {
      return await storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: 'draftKey' });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: 'blobKey' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export function slimSnapshotReserva(reserva: any): any | null {
  if (!reserva || typeof reserva !== 'object') return null;
  return {
    id: reserva.id ?? null,
    embarcacaoId: reserva.embarcacaoId ?? null,
    clienteId: reserva.clienteId ?? null,
    data: reserva.data ?? reserva.date ?? null,
    date: reserva.date ?? reserva.data ?? null,
    previsaoSaida: reserva.previsaoSaida ?? null,
    previsaoChegada: reserva.previsaoChegada ?? null,
    barcoNome: reserva.barcoNome ?? reserva.embarcacaoNome ?? null,
    clienteNome: reserva.clienteNome ?? null,
    nomeAvulso: reserva.nomeAvulso ?? null,
    tipoAvulso: reserva.tipoAvulso ?? null,
    embarcacaoTipo: reserva.embarcacaoTipo ?? null,
    embarcacaoVaga: reserva.embarcacaoVaga ?? null,
    status: reserva.status ?? null,
    statusMarina: reserva.statusMarina ?? null,
    acessoriosSolicitados: reserva.acessoriosSolicitados ?? null,
  };
}

export function slimSnapshotEmbarcacao(boat: any): any | null {
  if (!boat || typeof boat !== 'object') return null;
  const acc = boat.acessorios && typeof boat.acessorios === 'object' ? boat.acessorios : undefined;
  return {
    id: boat.id ?? null,
    nome: boat.nome ?? null,
    numero: boat.numero ?? null,
    tipo: boat.tipo ?? null,
    vaga: boat.vaga ?? null,
    modelo: boat.modelo ?? null,
    tamanho: boat.tamanho ?? null,
    clienteId: boat.clienteId ?? null,
    temSom: boat.temSom ?? undefined,
    acessorios: acc
      ? {
          tenda: acc.tenda,
          mesa: acc.mesa,
          bancosCadeiras: acc.bancosCadeiras,
          churrasqueira: acc.churrasqueira,
          som: acc.som,
          ducha: acc.ducha,
          solario: acc.solario,
          checklistConfig: acc.checklistConfig,
        }
      : undefined,
  };
}

function sanitizeRemoteFotosMap(raw: Record<string, string> | undefined | null): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const [k, url] of Object.entries(raw)) {
    if (typeof url === 'string' && url.trim() && !url.startsWith('blob:')) {
      clean[k] = url;
    }
  }
  return clean;
}

function sanitizePhotoItemsRecord(
  raw: Record<string, DraftExtraItem[]> | undefined | null
): Record<string, DraftExtraItem[]> {
  const clean: Record<string, DraftExtraItem[]> = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const [k, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const valid = list
      .filter((item) => item && typeof item === 'object' && item.id)
      .map((item) => {
        const remoteUrl =
          item.remoteUrl && !item.remoteUrl.startsWith('blob:') ? item.remoteUrl : undefined;
        return {
          id: String(item.id),
          remoteUrl,
          blobKey: remoteUrl ? undefined : item.blobKey,
          status: (remoteUrl ? 'uploaded' : item.status === 'error' ? 'error' : 'uploading') as DraftExtraItem['status'],
        };
      })
      .filter((item) => Boolean(item.remoteUrl || item.blobKey));
    if (valid.length > 0) clean[k] = valid;
  }
  return clean;
}

function sanitizeDraftForMirror(draft: ChecklistDraftRecord): ChecklistDraftRecord {
  return {
    ...draft,
    remoteFotos: sanitizeRemoteFotosMap(draft.remoteFotos),
    pendingAngleBlobs: { ...(draft.pendingAngleBlobs || {}) },
    anglePhotoItems: sanitizePhotoItemsRecord(draft.anglePhotoItems),
    remoteSafetyFotos: sanitizeRemoteFotosMap(draft.remoteSafetyFotos),
    pendingSafetyBlobs: { ...(draft.pendingSafetyBlobs || {}) },
    safetyPhotoItems: sanitizePhotoItemsRecord(draft.safetyPhotoItems),
    safetyTimestamps: { ...(draft.safetyTimestamps || {}) },
    deletedSafetyFotos: { ...(draft.deletedSafetyFotos || {}) },
    acessoriosChecks: { ...(draft.acessoriosChecks || {}) },
    extraItems: Array.isArray(draft.extraItems)
      ? draft.extraItems.map((item) => ({
          id: item.id,
          remoteUrl: item.remoteUrl && !item.remoteUrl.startsWith('blob:') ? item.remoteUrl : undefined,
          blobKey: item.blobKey,
          status: item.remoteUrl && !item.remoteUrl.startsWith('blob:') ? 'uploaded' : item.status,
        }))
      : [],
    angleTimestamps: { ...(draft.angleTimestamps || {}) },
    deletedAngles: { ...(draft.deletedAngles || {}) },
    reservaSnapshot: slimSnapshotReserva(draft.reservaSnapshot),
    embarcacaoSnapshot: slimSnapshotEmbarcacao(draft.embarcacaoSnapshot),
    updatedAt: draft.updatedAt || Date.now(),
  };
}

function readMirrorMap(): Record<string, ChecklistDraftRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw =
      localStorage.getItem(CHECKLIST_DRAFTS_SYNC_MIRROR_KEY) ||
      localStorage.getItem(FALLBACK_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMirrorMap(map: Record<string, ChecklistDraftRecord>): void {
  if (typeof localStorage === 'undefined') return;
  const now = Date.now();
  const pruned: Record<string, ChecklistDraftRecord> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v && v.draftKey && now - (v.updatedAt || 0) <= DRAFT_TTL_MS) {
      pruned[k] = v;
    }
  }

  const keys = Object.keys(pruned);
  try {
    if (keys.length === 0) {
      localStorage.removeItem(CHECKLIST_DRAFTS_SYNC_MIRROR_KEY);
      localStorage.removeItem(FALLBACK_DRAFTS_STORAGE_KEY);
    } else {
      localStorage.setItem(CHECKLIST_DRAFTS_SYNC_MIRROR_KEY, JSON.stringify(pruned));
    }
  } catch {
    // Em caso de cota cheia no localStorage, remove os mais antigos e tenta novamente
    try {
      const sorted = Object.values(pruned).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const trimmed: Record<string, ChecklistDraftRecord> = {};
      sorted.slice(0, 6).forEach((d) => {
        trimmed[d.draftKey] = d;
      });
      localStorage.setItem(CHECKLIST_DRAFTS_SYNC_MIRROR_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore
    }
  }
}

export function isDraftNonEmpty(draft?: ChecklistDraftRecord | null): boolean {
  if (!draft) return false;
  const hasRemote = Object.values(draft.remoteFotos || {}).some((u) => Boolean(u && !u.startsWith('blob:')));
  const hasPending = Object.values(draft.pendingAngleBlobs || {}).some(Boolean);
  const hasAngleItems = Object.values(draft.anglePhotoItems || {}).some(
    (list) => Array.isArray(list) && list.length > 0
  );
  const hasRemoteSafety = Object.values(draft.remoteSafetyFotos || {}).some((u) => Boolean(u && !u.startsWith('blob:')));
  const hasPendingSafety = Object.values(draft.pendingSafetyBlobs || {}).some(Boolean);
  const hasSafetyItems = Object.values(draft.safetyPhotoItems || {}).some(
    (list) => Array.isArray(list) && list.length > 0
  );
  const hasAccChecks = Boolean(draft.acessoriosChecks && Object.keys(draft.acessoriosChecks).length > 0);
  const hasExtra = Array.isArray(draft.extraItems) && draft.extraItems.length > 0;
  const hasObs = Boolean(draft.observacoes && draft.observacoes.trim().length > 0);
  const hasSafety = Boolean(
    draft.itensSeguranca && Object.values(draft.itensSeguranca).some(Boolean)
  );
  return (
    hasRemote ||
    hasPending ||
    hasAngleItems ||
    hasRemoteSafety ||
    hasPendingSafety ||
    hasSafetyItems ||
    hasAccChecks ||
    hasExtra ||
    hasObs ||
    hasSafety
  );
}

export function buildChecklistDraftKey(
  tipo: ChecklistTipo,
  reservaId?: string | null,
  embarcacaoId?: string | null,
  selectedDate?: string
): string {
  if (reservaId) {
    return `res::${tipo}::${reservaId}`;
  }
  return `avulso::${tipo}::${selectedDate || 'today'}::${embarcacaoId || 'unknown'}`;
}

export function buildAngleBlobKey(draftKey: string, angleKey: string): string {
  return `${draftKey}::angle::${angleKey}`;
}

export function buildAnglePhotoBlobKey(draftKey: string, angleKey: string, photoId: string): string {
  return `${draftKey}::angle::${angleKey}::${photoId}`;
}

export function buildSafetyBlobKey(draftKey: string, safetyId: string): string {
  return `${draftKey}::safety::${safetyId}`;
}

export function buildSafetyPhotoBlobKey(draftKey: string, safetyId: string, photoId: string): string {
  return `${draftKey}::safety::${safetyId}::${photoId}`;
}

export function buildExtraBlobKey(draftKey: string, extraId: string): string {
  return `${draftKey}::extra::${extraId}`;
}

/**
 * Mescla dois rascunhos usando LWW (Last-Write-Wins) por ângulo,
 * impedindo ressurreição de fotos removidas e preservando fotos já enviadas.
 */
export function mergeChecklistDrafts(
  a?: ChecklistDraftRecord | null,
  b?: ChecklistDraftRecord | null
): ChecklistDraftRecord {
  if (!a) return b!;
  if (!b) return a;

  const updatedA = Number(a.updatedAt || 0);
  const updatedB = Number(b.updatedAt || 0);
  const newer = updatedB >= updatedA ? b : a;
  const older = newer === b ? a : b;

  const remoteA = sanitizeRemoteFotosMap(a.remoteFotos);
  const remoteB = sanitizeRemoteFotosMap(b.remoteFotos);
  const pendA = a.pendingAngleBlobs || {};
  const pendB = b.pendingAngleBlobs || {};
  const tsMapA = a.angleTimestamps || {};
  const tsMapB = b.angleTimestamps || {};
  const delMapA = a.deletedAngles || {};
  const delMapB = b.deletedAngles || {};

  const allAngleKeys = new Set<string>([
    ...Object.keys(remoteA),
    ...Object.keys(remoteB),
    ...Object.keys(pendA),
    ...Object.keys(pendB),
    ...Object.keys(tsMapA),
    ...Object.keys(tsMapB),
    ...Object.keys(delMapA),
    ...Object.keys(delMapB),
  ]);

  const mergedRemoteFotos: Record<string, string> = {};
  const mergedPendingBlobs: Record<string, string> = {};
  const mergedTimestamps: Record<string, number> = {};
  const mergedDeleted: Record<string, number> = {};

  for (const k of allAngleKeys) {
    const delA = Number(delMapA[k] || 0);
    const delB = Number(delMapB[k] || 0);
    const maxDel = Math.max(delA, delB);

    const hasA = Boolean(remoteA[k] || pendA[k]);
    const hasB = Boolean(remoteB[k] || pendB[k]);
    const tsA = hasA ? Number(tsMapA[k] || updatedA) : 0;
    const tsB = hasB ? Number(tsMapB[k] || updatedB) : 0;
    const maxPhotoTs = Math.max(tsA, tsB);

    if (maxDel > 0) mergedDeleted[k] = maxDel;

    if (maxDel > maxPhotoTs) {
      // Ângulo foi excluído depois da última captura
      continue;
    }

    if (hasA && hasB) {
      if (tsB > tsA) {
        if (remoteB[k]) mergedRemoteFotos[k] = remoteB[k];
        else if (pendB[k]) mergedPendingBlobs[k] = pendB[k];
      } else if (tsA > tsB) {
        if (remoteA[k]) mergedRemoteFotos[k] = remoteA[k];
        else if (pendA[k]) mergedPendingBlobs[k] = pendA[k];
      } else {
        // Empate de timestamp: prioriza foto já enviada para o servidor/R2
        if (remoteB[k]) mergedRemoteFotos[k] = remoteB[k];
        else if (remoteA[k]) mergedRemoteFotos[k] = remoteA[k];
        else if (pendB[k]) mergedPendingBlobs[k] = pendB[k];
        else if (pendA[k]) mergedPendingBlobs[k] = pendA[k];
      }
      mergedTimestamps[k] = maxPhotoTs;
    } else if (hasB) {
      if (remoteB[k]) mergedRemoteFotos[k] = remoteB[k];
      else if (pendB[k]) mergedPendingBlobs[k] = pendB[k];
      mergedTimestamps[k] = tsB;
    } else if (hasA) {
      if (remoteA[k]) mergedRemoteFotos[k] = remoteA[k];
      else if (pendA[k]) mergedPendingBlobs[k] = pendA[k];
      mergedTimestamps[k] = tsA;
    }
  }

  // Mescla extraItems preservando uploads remotos e blobs locais ainda em fila
  const newerExtras = Array.isArray(newer.extraItems) ? newer.extraItems : [];
  const olderExtras = Array.isArray(older.extraItems) ? older.extraItems : [];
  const olderExtraById = new Map<string, DraftExtraItem>();
  for (const item of olderExtras) {
    if (item?.id) olderExtraById.set(item.id, item);
  }

  const mergedExtras: DraftExtraItem[] = [];
  const seenExtraIds = new Set<string>();

  for (const item of newerExtras) {
    if (!item?.id) continue;
    seenExtraIds.add(item.id);
    const olderMatch = olderExtraById.get(item.id);
    const remoteUrl =
      (item.remoteUrl && !item.remoteUrl.startsWith('blob:') && item.remoteUrl) ||
      (olderMatch?.remoteUrl && !olderMatch.remoteUrl.startsWith('blob:') && olderMatch.remoteUrl) ||
      undefined;
    const blobKey = !remoteUrl ? item.blobKey || olderMatch?.blobKey : undefined;
    if (remoteUrl) {
      mergedExtras.push({ id: item.id, remoteUrl, status: 'uploaded' });
    } else if (blobKey) {
      mergedExtras.push({
        id: item.id,
        blobKey,
        status: item.status === 'error' ? 'error' : 'uploading',
      });
    }
  }

  for (const item of olderExtras) {
    if (!item?.id || seenExtraIds.has(item.id)) continue;
    const closeInTime = Math.abs(updatedA - updatedB) < 15000;
    if (item.blobKey && !item.remoteUrl) {
      mergedExtras.push(item);
    } else if (item.remoteUrl && !item.remoteUrl.startsWith('blob:') && closeInTime) {
      mergedExtras.push({ id: item.id, remoteUrl: item.remoteUrl, status: 'uploaded' });
    }
  }

  const obsNewer = typeof newer.observacoes === 'string' ? newer.observacoes : '';
  const obsOlder = typeof older.observacoes === 'string' ? older.observacoes : '';
  const mergedObs =
    obsNewer.trim().length > 0
      ? obsNewer
      : Math.abs(updatedA - updatedB) < 2000 && obsOlder.trim().length > 0
      ? obsOlder
      : obsNewer;

  // Mescla fotos de segurança (LWW por item, idêntico aos ângulos)
  const safeRemoteA = sanitizeRemoteFotosMap(a.remoteSafetyFotos);
  const safeRemoteB = sanitizeRemoteFotosMap(b.remoteSafetyFotos);
  const safePendA = a.pendingSafetyBlobs || {};
  const safePendB = b.pendingSafetyBlobs || {};
  const safeTsA = a.safetyTimestamps || {};
  const safeTsB = b.safetyTimestamps || {};
  const safeDelA = a.deletedSafetyFotos || {};
  const safeDelB = b.deletedSafetyFotos || {};

  const allSafetyKeys = new Set<string>([
    ...Object.keys(safeRemoteA),
    ...Object.keys(safeRemoteB),
    ...Object.keys(safePendA),
    ...Object.keys(safePendB),
    ...Object.keys(safeTsA),
    ...Object.keys(safeTsB),
    ...Object.keys(safeDelA),
    ...Object.keys(safeDelB),
  ]);

  const mergedRemoteSafetyFotos: Record<string, string> = {};
  const mergedPendingSafetyBlobs: Record<string, string> = {};
  const mergedSafetyTimestamps: Record<string, number> = {};
  const mergedDeletedSafety: Record<string, number> = {};

  for (const k of allSafetyKeys) {
    const delA = Number(safeDelA[k] || 0);
    const delB = Number(safeDelB[k] || 0);
    const maxDel = Math.max(delA, delB);

    const hasA = Boolean(safeRemoteA[k] || safePendA[k]);
    const hasB = Boolean(safeRemoteB[k] || safePendB[k]);
    const tsA = hasA ? Number(safeTsA[k] || updatedA) : 0;
    const tsB = hasB ? Number(safeTsB[k] || updatedB) : 0;
    const maxPhotoTs = Math.max(tsA, tsB);

    if (maxDel > 0) mergedDeletedSafety[k] = maxDel;
    if (maxDel > maxPhotoTs) continue;

    if (hasA && hasB) {
      if (tsB > tsA) {
        if (safeRemoteB[k]) mergedRemoteSafetyFotos[k] = safeRemoteB[k];
        else if (safePendB[k]) mergedPendingSafetyBlobs[k] = safePendB[k];
      } else if (tsA > tsB) {
        if (safeRemoteA[k]) mergedRemoteSafetyFotos[k] = safeRemoteA[k];
        else if (safePendA[k]) mergedPendingSafetyBlobs[k] = safePendA[k];
      } else {
        if (safeRemoteB[k]) mergedRemoteSafetyFotos[k] = safeRemoteB[k];
        else if (safeRemoteA[k]) mergedRemoteSafetyFotos[k] = safeRemoteA[k];
        else if (safePendB[k]) mergedPendingSafetyBlobs[k] = safePendB[k];
        else if (safePendA[k]) mergedPendingSafetyBlobs[k] = safePendA[k];
      }
      mergedSafetyTimestamps[k] = maxPhotoTs;
    } else if (hasB) {
      if (safeRemoteB[k]) mergedRemoteSafetyFotos[k] = safeRemoteB[k];
      else if (safePendB[k]) mergedPendingSafetyBlobs[k] = safePendB[k];
      mergedSafetyTimestamps[k] = tsB;
    } else if (hasA) {
      if (safeRemoteA[k]) mergedRemoteSafetyFotos[k] = safeRemoteA[k];
      else if (safePendA[k]) mergedPendingSafetyBlobs[k] = safePendA[k];
      mergedSafetyTimestamps[k] = tsA;
    }
  }

  const angleItemsNewer = sanitizePhotoItemsRecord(newer.anglePhotoItems);
  const angleItemsOlder = sanitizePhotoItemsRecord(older.anglePhotoItems);
  const mergedAnglePhotoItems: Record<string, DraftExtraItem[]> = {};
  const allMultiAngleKeys = new Set<string>([
    ...Object.keys(angleItemsNewer),
    ...Object.keys(angleItemsOlder),
  ]);

  for (const k of allMultiAngleKeys) {
    const maxDel = Math.max(Number(delMapA[k] || 0), Number(delMapB[k] || 0));
    const hasNew = Boolean(angleItemsNewer[k]?.length);
    const hasOld = Boolean(angleItemsOlder[k]?.length);
    const tsNew = hasNew ? Number((newer.angleTimestamps || {})[k] || newer.updatedAt || 0) : 0;
    const tsOld = hasOld ? Number((older.angleTimestamps || {})[k] || older.updatedAt || 0) : 0;
    const maxTs = Math.max(tsNew, tsOld);
    if (maxDel > maxTs) continue;
    const primary = tsNew >= tsOld ? (angleItemsNewer[k] || []) : (angleItemsOlder[k] || []);
    const secondary = tsNew >= tsOld ? (angleItemsOlder[k] || []) : (angleItemsNewer[k] || []);
    const secById = new Map(secondary.map((x) => [x.id, x]));
    const combined: DraftExtraItem[] = primary.map((item) => {
      const alt = secById.get(item.id);
      const remoteUrl = item.remoteUrl || alt?.remoteUrl;
      const blobKey = !remoteUrl ? item.blobKey || alt?.blobKey : undefined;
      return remoteUrl
        ? { id: item.id, remoteUrl, status: 'uploaded' }
        : { id: item.id, blobKey, status: item.status === 'error' ? 'error' : 'uploading' };
    });
    if (combined.length > 0) mergedAnglePhotoItems[k] = combined;
  }

  const safetyItemsNewer = sanitizePhotoItemsRecord(newer.safetyPhotoItems);
  const safetyItemsOlder = sanitizePhotoItemsRecord(older.safetyPhotoItems);
  const mergedSafetyPhotoItems: Record<string, DraftExtraItem[]> = {};
  const allMultiSafetyKeys = new Set<string>([
    ...Object.keys(safetyItemsNewer),
    ...Object.keys(safetyItemsOlder),
  ]);

  for (const k of allMultiSafetyKeys) {
    const maxDel = Math.max(Number(safeDelA[k] || 0), Number(safeDelB[k] || 0));
    const hasNew = Boolean(safetyItemsNewer[k]?.length);
    const hasOld = Boolean(safetyItemsOlder[k]?.length);
    const tsNew = hasNew ? Number((newer.safetyTimestamps || {})[k] || newer.updatedAt || 0) : 0;
    const tsOld = hasOld ? Number((older.safetyTimestamps || {})[k] || older.updatedAt || 0) : 0;
    const maxTs = Math.max(tsNew, tsOld);
    if (maxDel > maxTs) continue;
    const primary = tsNew >= tsOld ? (safetyItemsNewer[k] || []) : (safetyItemsOlder[k] || []);
    const secondary = tsNew >= tsOld ? (safetyItemsOlder[k] || []) : (safetyItemsNewer[k] || []);
    const secById = new Map(secondary.map((x) => [x.id, x]));
    const combined: DraftExtraItem[] = primary.map((item) => {
      const alt = secById.get(item.id);
      const remoteUrl = item.remoteUrl || alt?.remoteUrl;
      const blobKey = !remoteUrl ? item.blobKey || alt?.blobKey : undefined;
      return remoteUrl
        ? { id: item.id, remoteUrl, status: 'uploaded' }
        : { id: item.id, blobKey, status: item.status === 'error' ? 'error' : 'uploading' };
    });
    if (combined.length > 0) mergedSafetyPhotoItems[k] = combined;
  }

  return {
    draftKey: newer.draftKey || older.draftKey,
    tipo: newer.tipo || older.tipo,
    reservaId: newer.reservaId || older.reservaId || null,
    embarcacaoId: newer.embarcacaoId || older.embarcacaoId || null,
    selectedDate: newer.selectedDate || older.selectedDate || '',
    boatCode: newer.boatCode && newer.boatCode !== 'M--' ? newer.boatCode : older.boatCode || 'M--',
    boatName: newer.boatName || older.boatName || 'Embarcação',
    boatTipo: newer.boatTipo || older.boatTipo,
    isJetSki: Boolean(newer.isJetSki ?? older.isJetSki),
    totalRequired: Math.max(Number(newer.totalRequired || 0), Number(older.totalRequired || 0)),
    reservaSnapshot: newer.reservaSnapshot || older.reservaSnapshot || null,
    embarcacaoSnapshot: newer.embarcacaoSnapshot || older.embarcacaoSnapshot || null,
    step: typeof newer.step === 'number' ? newer.step : Number(older.step || 0),
    activeAngleIdx:
      typeof newer.activeAngleIdx === 'number'
        ? newer.activeAngleIdx
        : Number(older.activeAngleIdx || 0),
    remoteFotos: mergedRemoteFotos,
    pendingAngleBlobs: mergedPendingBlobs,
    anglePhotoItems: mergedAnglePhotoItems,
    extraItems: mergedExtras,
    itensSeguranca: newer.itensSeguranca || older.itensSeguranca,
    remoteSafetyFotos: mergedRemoteSafetyFotos,
    pendingSafetyBlobs: mergedPendingSafetyBlobs,
    safetyPhotoItems: mergedSafetyPhotoItems,
    safetyTimestamps: mergedSafetyTimestamps,
    deletedSafetyFotos: mergedDeletedSafety,
    acessoriosChecks: newer.acessoriosChecks || older.acessoriosChecks,
    observacoes: mergedObs,
    angleTimestamps: mergedTimestamps,
    deletedAngles: mergedDeleted,
    serverSyncedAt: Math.max(Number(a.serverSyncedAt || 0), Number(b.serverSyncedAt || 0)) || undefined,
    updatedAt: Math.max(updatedA, updatedB),
  };
}

export async function saveDraftBlob(blobKey: string, blob: Blob): Promise<void> {
  try {
    const db = await openDraftDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readwrite');
        const store = tx.objectStore(STORE_BLOBS);
        store.put({ blobKey, blob, updatedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // ignore
  }
}

export async function getDraftBlob(blobKey: string): Promise<Blob | null> {
  try {
    const db = await openDraftDb();
    if (!db) return null;
    return await new Promise<Blob | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readonly');
        const store = tx.objectStore(STORE_BLOBS);
        const req = store.get(blobKey);
        req.onsuccess = () => {
          const record = req.result;
          if (record && record.blob instanceof Blob) {
            resolve(record.blob);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

export async function deleteDraftBlob(blobKey: string): Promise<void> {
  try {
    const db = await openDraftDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readwrite');
        const store = tx.objectStore(STORE_BLOBS);
        store.delete(blobKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // ignore
  }
}

/**
 * Grava imediatamente de forma síncrona (0ms) no espelho de localStorage.
 */
export function saveChecklistDraftSync(draft: ChecklistDraftRecord): void {
  if (!draft || !draft.draftKey) return;
  try {
    const sanitized = sanitizeDraftForMirror(draft);
    const map = readMirrorMap();
    const existing = map[sanitized.draftKey];
    map[sanitized.draftKey] = existing ? mergeChecklistDrafts(existing, sanitized) : sanitized;
    writeMirrorMap(map);
    dispatchDraftsChanged();
  } catch {
    // ignore
  }
}

function findMatchingDraftsFromList(
  allDrafts: ChecklistDraftRecord[],
  params: DraftLookupParams
): ChecklistDraftRecord[] {
  const now = Date.now();
  const valid = allDrafts.filter((d) => d && d.draftKey && now - (d.updatedAt || 0) <= DRAFT_TTL_MS);
  const matches: ChecklistDraftRecord[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (d: ChecklistDraftRecord) => {
    if (!seenKeys.has(d.draftKey)) {
      seenKeys.add(d.draftKey);
      matches.push(d);
    }
  };

  if (params.draftKey) {
    valid.filter((d) => d.draftKey === params.draftKey).forEach(pushUnique);
  }
  if (params.reservaId && params.tipo) {
    valid
      .filter((d) => d.reservaId === params.reservaId && d.tipo === params.tipo)
      .forEach(pushUnique);
  }
  if (params.embarcacaoId && params.tipo && params.selectedDate) {
    valid
      .filter(
        (d) =>
          d.embarcacaoId === params.embarcacaoId &&
          d.tipo === params.tipo &&
          d.selectedDate === params.selectedDate
      )
      .forEach(pushUnique);
  }
  if (matches.length === 0 && params.embarcacaoId && params.tipo) {
    valid
      .filter(
        (d) =>
          d.embarcacaoId === params.embarcacaoId &&
          d.tipo === params.tipo &&
          now - (d.updatedAt || 0) <= RECENT_BOAT_MATCH_WINDOW_MS
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 1)
      .forEach(pushUnique);
  }

  return matches;
}

export function loadChecklistDraftSync(params: DraftLookupParams): ChecklistDraftRecord | null {
  try {
    const map = readMirrorMap();
    const matches = findMatchingDraftsFromList(Object.values(map), params);
    if (matches.length === 0) return null;
    return matches.reduce((acc, item) => mergeChecklistDrafts(acc, item));
  } catch {
    return null;
  }
}

export async function saveChecklistDraft(draft: ChecklistDraftRecord): Promise<void> {
  if (!draft || !draft.draftKey) return;
  const sanitized = sanitizeDraftForMirror(draft);
  saveChecklistDraftSync(sanitized);

  try {
    const db = await openDraftDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_DRAFTS, 'readwrite');
          const store = tx.objectStore(STORE_DRAFTS);
          store.put(sanitized);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  } catch {
    // ignore
  }
}

async function readAllIndexedDbDrafts(): Promise<ChecklistDraftRecord[]> {
  const db = await openDraftDb();
  if (!db) return [];
  return new Promise<ChecklistDraftRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const store = tx.objectStore(STORE_DRAFTS);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function findChecklistDraftLocal(
  params: DraftLookupParams
): Promise<ChecklistDraftRecord | null> {
  try {
    const mirrorList = Object.values(readMirrorMap());
    const idbList = await readAllIndexedDbDrafts();
    const combined = [...mirrorList, ...idbList];
    const matches = findMatchingDraftsFromList(combined, params);
    if (matches.length === 0) return null;
    const merged = matches.reduce((acc, item) => mergeChecklistDrafts(acc, item));
    return isDraftNonEmpty(merged) ? merged : null;
  } catch {
    return loadChecklistDraftSync(params);
  }
}

export async function loadChecklistDraft(draftKey: string): Promise<ChecklistDraftRecord | null> {
  return findChecklistDraftLocal({ draftKey });
}

export async function syncChecklistDraftToServer(
  draft: ChecklistDraftRecord,
  options?: { keepalive?: boolean }
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

  const token = localStorage.getItem('admin_token');
  if (!token || token === 'null' || token === 'undefined') return false;

  const payloadDraft = sanitizeDraftForMirror(draft);
  const controller = !options?.keepalive && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 4500) : null;

  try {
    const res = await fetch('/api/db/checklist-drafts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ draft: payloadDraft }),
      keepalive: Boolean(options?.keepalive),
      signal: controller ? controller.signal : undefined,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function fetchChecklistDraftFromServer(
  params: DraftLookupParams
): Promise<ChecklistDraftRecord | null> {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const token = localStorage.getItem('admin_token');
  if (!token || token === 'null' || token === 'undefined') return null;

  const qs = new URLSearchParams();
  if (params.draftKey) qs.set('draftKey', params.draftKey);
  if (params.tipo) qs.set('tipo', params.tipo);
  if (params.reservaId) qs.set('reservaId', params.reservaId);
  if (params.embarcacaoId) qs.set('embarcacaoId', params.embarcacaoId);
  if (params.selectedDate) qs.set('selectedDate', params.selectedDate);

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;

  try {
    const res = await fetch(`/api/db/checklist-drafts/find?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!json?.success || !json?.draft) return null;
    return {
      ...json.draft,
      pendingAngleBlobs: {},
      serverSyncedAt: Date.now(),
    } as ChecklistDraftRecord;
  } catch {
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function fetchAllServerChecklistDrafts(): Promise<ChecklistDraftRecord[]> {
  if (typeof window === 'undefined') return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];

  const token = localStorage.getItem('admin_token');
  if (!token || token === 'null' || token === 'undefined') return [];

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 5000) : null;

  try {
    const res = await fetch('/api/db/checklist-drafts', {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    if (!json?.success || !Array.isArray(json.drafts)) return [];
    return json.drafts.map((d: any) => ({
      ...d,
      pendingAngleBlobs: {},
      serverSyncedAt: Date.now(),
    }));
  } catch {
    return [];
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function deleteChecklistDraftFromServer(params: DraftLookupParams): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const token = localStorage.getItem('admin_token');
  if (!token || token === 'null' || token === 'undefined') return;

  try {
    await fetch('/api/db/checklist-drafts/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        draftKey: params.draftKey,
        tipo: params.tipo,
        reservaId: params.reservaId || undefined,
        embarcacaoId: params.embarcacaoId || undefined,
        selectedDate: params.selectedDate || undefined,
      }),
      keepalive: true,
    });
  } catch {
    // ignore
  }
}

export async function findChecklistDraftWithServer(
  params: DraftLookupParams
): Promise<ChecklistDraftRecord | null> {
  const [localDraft, serverDraft] = await Promise.all([
    findChecklistDraftLocal(params),
    fetchChecklistDraftFromServer(params),
  ]);

  if (!localDraft && !serverDraft) return null;
  const merged = mergeChecklistDrafts(localDraft, serverDraft);
  if (!isDraftNonEmpty(merged)) return null;

  // Atualiza cache local se o servidor trouxe dados adicionais
  if (serverDraft) {
    await saveChecklistDraft(merged);
  }
  return merged;
}

export async function deleteChecklistDraft(draftKey: string): Promise<void> {
  await deleteChecklistDraftEverywhere({ draftKey });
}

export async function deleteChecklistDraftEverywhere(params: DraftLookupParams): Promise<void> {
  try {
    const mirrorMap = readMirrorMap();
    const idbList = await readAllIndexedDbDrafts();
    const keysToDelete = new Set<string>();
    if (params.draftKey) keysToDelete.add(params.draftKey);

    const allKnown = [...Object.values(mirrorMap), ...idbList];
    for (const d of allKnown) {
      if (!d?.draftKey) continue;
      if (params.draftKey && d.draftKey === params.draftKey) {
        keysToDelete.add(d.draftKey);
      } else if (
        params.reservaId &&
        params.tipo &&
        d.reservaId === params.reservaId &&
        d.tipo === params.tipo
      ) {
        keysToDelete.add(d.draftKey);
      } else if (
        params.embarcacaoId &&
        params.tipo &&
        params.selectedDate &&
        d.embarcacaoId === params.embarcacaoId &&
        d.tipo === params.tipo &&
        d.selectedDate === params.selectedDate
      ) {
        keysToDelete.add(d.draftKey);
      }
    }

    // 1. Limpa espelho síncrono de localStorage
    let mirrorChanged = false;
    for (const key of keysToDelete) {
      if (mirrorMap[key]) {
        delete mirrorMap[key];
        mirrorChanged = true;
      }
    }
    if (mirrorChanged) {
      writeMirrorMap(mirrorMap);
    }

    // 2. Limpa IndexedDB (drafts e todos os blobs associados)
    const db = await openDraftDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction([STORE_DRAFTS, STORE_BLOBS], 'readwrite');
          const draftsStore = tx.objectStore(STORE_DRAFTS);
          const blobsStore = tx.objectStore(STORE_BLOBS);

          for (const key of keysToDelete) {
            draftsStore.delete(key);
            const prefix = `${key}::`;
            const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
            blobsStore.delete(range);
          }

          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    }

    // 3. Limpa sessão ativa se coincidir
    const active = getActiveChecklistSession();
    if (active && keysToDelete.has(active.draftKey)) {
      setActiveChecklistSession(null);
    }

    dispatchDraftsChanged();

    // 4. Limpa no servidor (keepalive)
    void deleteChecklistDraftFromServer(params);
  } catch {
    // ignore
  }
}

export async function listChecklistDraftSummaries(options?: {
  includeServer?: boolean;
}): Promise<ChecklistDraftSummary[]> {
  try {
    const mirrorList = Object.values(readMirrorMap());
    const idbList = await readAllIndexedDbDrafts();
    const serverList = options?.includeServer ? await fetchAllServerChecklistDrafts() : [];

    // Sincroniza rascunhos vindos do servidor para o cache local se não existirem localmente
    if (serverList.length > 0) {
      const mirrorMap = readMirrorMap();
      let mirrorUpdated = false;
      for (const sd of serverList) {
        if (!sd?.draftKey || !isDraftNonEmpty(sd)) continue;
        const local = mirrorMap[sd.draftKey];
        const merged = local ? mergeChecklistDrafts(local, sd) : sanitizeDraftForMirror(sd);
        if (!local || merged.updatedAt > (local.updatedAt || 0) || Object.keys(merged.remoteFotos || {}).length > Object.keys(local.remoteFotos || {}).length) {
          mirrorMap[merged.draftKey] = merged;
          mirrorUpdated = true;
        }
      }
      if (mirrorUpdated) {
        writeMirrorMap(mirrorMap);
      }
    }

    const now = Date.now();
    const allDrafts = [...mirrorList, ...idbList, ...serverList];
    const dedupMap = new Map<string, ChecklistDraftRecord>();

    for (const draft of allDrafts) {
      if (!draft || !draft.draftKey) continue;
      if (now - (draft.updatedAt || 0) > DRAFT_TTL_MS) {
        void deleteChecklistDraftEverywhere({ draftKey: draft.draftKey });
        continue;
      }
      if (!isDraftNonEmpty(draft)) continue;

      const canonicalId = draft.reservaId
        ? `res::${draft.tipo}::${draft.reservaId}`
        : draft.embarcacaoId
        ? `boat::${draft.tipo}::${draft.selectedDate || ''}::${draft.embarcacaoId}`
        : draft.draftKey;

      const existing = dedupMap.get(canonicalId);
      dedupMap.set(canonicalId, existing ? mergeChecklistDrafts(existing, draft) : draft);
    }

    const summaries: ChecklistDraftSummary[] = [];
    for (const draft of dedupMap.values()) {
      if (!isDraftNonEmpty(draft)) continue;

      const remoteKeys = Object.entries(draft.remoteFotos || {})
        .filter(([, url]) => Boolean(url && !url.startsWith('blob:')))
        .map(([k]) => k);
      const pendingKeys = Object.entries(draft.pendingAngleBlobs || {})
        .filter(([, blobKey]) => Boolean(blobKey))
        .map(([k]) => k);
      const multiAngleKeys = Object.entries(draft.anglePhotoItems || {})
        .filter(([, list]) => Array.isArray(list) && list.length > 0)
        .map(([k]) => k);

      const filledAngleSet = new Set<string>([...remoteKeys, ...pendingKeys, ...multiAngleKeys]);
      const pendingAngleCount = pendingKeys.filter((k) => !draft.remoteFotos?.[k]).length;
      const pendingMultiAngleCount = Object.values(draft.anglePhotoItems || {}).reduce(
        (acc, list) =>
          acc + (Array.isArray(list) ? list.filter((it) => !it.remoteUrl && Boolean(it.blobKey)).length : 0),
        0
      );
      const pendingSafetyCount = Object.entries(draft.pendingSafetyBlobs || {})
        .filter(([k, blobKey]) => Boolean(blobKey) && !draft.remoteSafetyFotos?.[k])
        .length;
      const pendingMultiSafetyCount = Object.values(draft.safetyPhotoItems || {}).reduce(
        (acc, list) =>
          acc + (Array.isArray(list) ? list.filter((it) => !it.remoteUrl && Boolean(it.blobKey)).length : 0),
        0
      );
      const pendingExtraCount = (draft.extraItems || []).filter(
        (item) => !item.remoteUrl && Boolean(item.blobKey)
      ).length;

      summaries.push({
        draftKey: draft.draftKey,
        tipo: draft.tipo,
        reservaId: draft.reservaId ?? null,
        embarcacaoId: draft.embarcacaoId ?? null,
        selectedDate: draft.selectedDate,
        boatCode: draft.boatCode || 'M--',
        boatName: draft.boatName || 'Embarcação',
        filledCount: filledAngleSet.size,
        totalRequired: draft.totalRequired || 0,
        pendingUploadCount:
          pendingAngleCount +
          pendingMultiAngleCount +
          pendingSafetyCount +
          pendingMultiSafetyCount +
          pendingExtraCount,
        updatedAt: draft.updatedAt || now,
      });
    }

    summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    return summaries;
  } catch {
    return [];
  }
}

export function matchDraftSummaryForBoat(
  summaries: ChecklistDraftSummary[] | undefined,
  params: {
    tipo?: ChecklistTipo;
    reservaId?: string | null;
    embarcacaoId?: string | null;
    selectedDate?: string;
  }
): ChecklistDraftSummary | undefined {
  if (!summaries || summaries.length === 0) return undefined;

  if (params.reservaId) {
    const byRes = summaries.find(
      (d) =>
        d.reservaId === params.reservaId &&
        (!params.tipo || d.tipo === params.tipo)
    );
    if (byRes) return byRes;
  }

  if (params.embarcacaoId && params.selectedDate) {
    const byBoatDate = summaries.find(
      (d) =>
        d.embarcacaoId === params.embarcacaoId &&
        d.selectedDate === params.selectedDate &&
        (!params.tipo || d.tipo === params.tipo)
    );
    if (byBoatDate) return byBoatDate;
  }

  if (params.embarcacaoId) {
    const cutoff = Date.now() - RECENT_BOAT_MATCH_WINDOW_MS;
    const byRecentBoat = summaries.find(
      (d) =>
        d.embarcacaoId === params.embarcacaoId &&
        (!params.tipo || d.tipo === params.tipo) &&
        d.updatedAt >= cutoff
    );
    if (byRecentBoat) return byRecentBoat;
  }

  return undefined;
}

export function setActiveChecklistSession(session: ActiveChecklistSession | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(ACTIVE_CHECKLIST_SESSION_KEY);
    } else {
      localStorage.setItem(ACTIVE_CHECKLIST_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore
  }
}

export function getActiveChecklistSession(): ActiveChecklistSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_CHECKLIST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveChecklistSession;
    if (!parsed || !parsed.draftKey || !parsed.tipo) {
      localStorage.removeItem(ACTIVE_CHECKLIST_SESSION_KEY);
      return null;
    }
    if (Date.now() - (parsed.openedAt || 0) > ACTIVE_SESSION_TTL_MS) {
      localStorage.removeItem(ACTIVE_CHECKLIST_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
