/**
 * Gerenciador híbrido de atualização automática e ciclo de vida do PWA.
 *
 * - Clientes (`/portal`, `/`, rotas públicas) e TV do Píer (`/tv-pier`):
 *   atualizam automaticamente em segundo plano ao detectar nova build,
 *   adiando apenas se o cliente estiver digitando em algum campo.
 * - Equipe interna (`/admin`, `/passeios`, `/simulador-epi`):
 *   exibe banner discreto para atualizar sem perder cadastros/OS abertos
 *   (ou atualiza automaticamente se deslogado ou em erro de chunk).
 * - Preserva 100% do Service Worker de Push (`push-sw.js`) e sessões locais.
 */
import { useSyncExternalStore } from 'react';

export const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';

export type UpdateMode = 'tv' | 'client' | 'staff';
export type UpdateTrigger = 'boot' | 'visibility' | 'interval' | 'socket' | 'sw';

export interface AppUpdateState {
  updateAvailable: boolean;
  latestBuildId: string | null;
  dismissed: boolean;
  isApplying: boolean;
  mode: UpdateMode;
}

interface ReloadGuardRecord {
  lastBuildId?: string;
  lastAt: number;
  recentCount: number;
  windowStart: number;
}

const GUARD_STORAGE_KEY = 'vn_app_update_guard_v1';
const SAME_BUILD_COOLDOWN_MS = 60_000;
const BURST_WINDOW_MS = 120_000;
const MAX_BURST_RELOADS = 2;
const CHECK_THROTTLE_MS = 30_000;
const POLL_INTERVAL_MS = 180_000;
const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk/i;

export function getUpdateMode(pathname: string): UpdateMode {
  if (pathname === '/tv-pier' || pathname.startsWith('/tv-pier')) {
    return 'tv';
  }
  if (
    pathname.startsWith('/admin') ||
    pathname === '/passeios' ||
    pathname.startsWith('/passeios-do-vale') ||
    pathname === '/simulador-epi'
  ) {
    return 'staff';
  }
  return 'client';
}

function getCurrentMode(): UpdateMode {
  if (typeof window === 'undefined') return 'client';
  return getUpdateMode(window.location.pathname);
}

function isUserEditingForm(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function readReloadGuard(): ReloadGuardRecord {
  try {
    const raw = sessionStorage.getItem(GUARD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        lastBuildId: typeof parsed.lastBuildId === 'string' ? parsed.lastBuildId : undefined,
        lastAt: Number(parsed.lastAt) || 0,
        recentCount: Number(parsed.recentCount) || 0,
        windowStart: Number(parsed.windowStart) || 0,
      };
    }
  } catch {}
  return { lastAt: 0, recentCount: 0, windowStart: 0 };
}

function canAutoReload(targetBuildId?: string): boolean {
  const now = Date.now();
  const guard = readReloadGuard();

  if (targetBuildId && guard.lastBuildId === targetBuildId && now - guard.lastAt < SAME_BUILD_COOLDOWN_MS) {
    return false;
  }

  if (guard.windowStart && now - guard.windowStart < BURST_WINDOW_MS && guard.recentCount >= MAX_BURST_RELOADS) {
    return false;
  }

  return true;
}

function recordAutoReload(targetBuildId?: string) {
  const now = Date.now();
  const guard = readReloadGuard();
  const withinWindow = Boolean(guard.windowStart && now - guard.windowStart < BURST_WINDOW_MS);

  const next: ReloadGuardRecord = {
    lastBuildId: targetBuildId || guard.lastBuildId,
    lastAt: now,
    windowStart: withinWindow ? guard.windowStart : now,
    recentCount: withinWindow ? guard.recentCount + 1 : 1,
  };

  try {
    sessionStorage.setItem(GUARD_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

let state: AppUpdateState = {
  updateAvailable: false,
  latestBuildId: null,
  dismissed: false,
  isApplying: false,
  mode: getCurrentMode(),
};

const listeners = new Set<() => void>();
let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let lastCheckAt = 0;
let inFlightCheck: Promise<void> | null = null;
let lastDismissedBuildId: string | null = null;
let pendingClientAutoReload = false;
let focusOutTimer: number | null = null;

function setState(patch: Partial<AppUpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function scheduleClientReloadOnBlur() {
  if (typeof document === 'undefined' || pendingClientAutoReload) return;
  pendingClientAutoReload = true;

  const onFocusOut = () => {
    if (focusOutTimer !== null) window.clearTimeout(focusOutTimer);
    focusOutTimer = window.setTimeout(() => {
      if (!pendingClientAutoReload) return;
      if (getCurrentMode() !== 'client') {
        pendingClientAutoReload = false;
        document.removeEventListener('focusout', onFocusOut);
        return;
      }
      if (!isUserEditingForm()) {
        pendingClientAutoReload = false;
        document.removeEventListener('focusout', onFocusOut);
        void applyAppUpdate({ manual: false, targetBuildId: state.latestBuildId || undefined });
      }
    }, 450);
  };

  document.addEventListener('focusout', onFocusOut);
}

async function clearNavigationCachesOnly(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('pages-cache') || k.startsWith('workbox-precache'))
        .map((k) => caches.delete(k)),
    );
  } catch {}
}

async function refreshSwRegistrationWithTimeout(timeoutMs = 1500): Promise<void> {
  if (!swRegistration) return;
  try {
    await Promise.race([
      swRegistration.update(),
      new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
  } catch {}
}

/**
 * Aplica a atualização limpando apenas caches de página/precache do Cache Storage
 * (mantendo sessões em localStorage e Push SW intactos) e recarrega a aplicação.
 */
export async function applyAppUpdate(options?: {
  manual?: boolean;
  targetBuildId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || state.isApplying) return;

  const manual = Boolean(options?.manual);
  const targetBuildId = options?.targetBuildId || state.latestBuildId || undefined;

  if (!manual && !canAutoReload(targetBuildId)) {
    setState({
      updateAvailable: true,
      latestBuildId: targetBuildId || state.latestBuildId,
      dismissed: false,
      mode: getCurrentMode(),
    });
    return;
  }

  setState({ isApplying: true });

  if (!manual) {
    recordAutoReload(targetBuildId);
  }

  await Promise.all([clearNavigationCachesOnly(), refreshSwRegistrationWithTimeout(1500)]);

  window.location.reload();
}

export function dismissAppUpdate() {
  lastDismissedBuildId = state.latestBuildId;
  setState({ dismissed: true });
}

function handleNewVersionDetected(newBuildId: string, trigger: UpdateTrigger) {
  if (!newBuildId || newBuildId === 'dev' || newBuildId === CURRENT_BUILD_ID) return;

  const mode = getCurrentMode();
  const shouldUndismiss = newBuildId !== lastDismissedBuildId;

  setState({
    updateAvailable: true,
    latestBuildId: newBuildId,
    dismissed: shouldUndismiss ? false : state.dismissed,
    mode,
  });

  void swRegistration?.update().catch(() => {});

  if (mode === 'tv') {
    void applyAppUpdate({ manual: false, targetBuildId: newBuildId });
    return;
  }

  if (mode === 'client') {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    const isFeedback = pathname === '/feedback' || pathname.startsWith('/feedback');
    const editing = isUserEditingForm();

    if (isFeedback && trigger !== 'boot' && editing) {
      scheduleClientReloadOnBlur();
      return;
    }

    if (trigger === 'visibility' || trigger === 'boot' || !editing) {
      void applyAppUpdate({ manual: false, targetBuildId: newBuildId });
    } else {
      scheduleClientReloadOnBlur();
    }
    return;
  }

  // Modo 'staff': só recarrega automaticamente se estiver na tela de login sem digitar
  const hasAdminSession = (() => {
    try {
      return Boolean(localStorage.getItem('admin_token'));
    } catch {
      return false;
    }
  })();

  if (!hasAdminSession && !isUserEditingForm()) {
    void applyAppUpdate({ manual: false, targetBuildId: newBuildId });
  }
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
  trigger?: UpdateTrigger;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!import.meta.env.PROD || CURRENT_BUILD_ID === 'dev') return;

  const force = Boolean(options?.force);
  const trigger: UpdateTrigger = options?.trigger || 'interval';
  const now = Date.now();

  if (!force && now - lastCheckAt < CHECK_THROTTLE_MS) return;
  if (inFlightCheck) return inFlightCheck;

  lastCheckAt = now;

  inFlightCheck = (async () => {
    try {
      void swRegistration?.update().catch(() => {});

      const res = await window.fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;

      const data = (await res.json()) as { buildId?: unknown };
      const remoteBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';

      if (remoteBuildId && remoteBuildId !== 'dev' && remoteBuildId !== CURRENT_BUILD_ID) {
        handleNewVersionDetected(remoteBuildId, trigger);
      }
    } catch {
      // Rede offline ou instável: tenta novamente no próximo ciclo
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function notifyServerBuildId(buildId?: string | null) {
  if (!import.meta.env.PROD || !buildId || buildId === 'dev' || buildId === CURRENT_BUILD_ID) return;
  handleNewVersionDetected(buildId, 'socket');
}

export function recoverFromChunkError(error: unknown): boolean {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return false;
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as any)?.message || error || '');

  if (!CHUNK_ERROR_RE.test(message)) return false;
  if (!canAutoReload('chunk-error')) return false;

  void applyAppUpdate({ manual: false, targetBuildId: 'chunk-error' });
  return true;
}

export function initAppUpdater() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (!import.meta.env.PROD) return;

  // Recuperação imediata de erros de carregamento de módulo/chunk após deploy
  window.addEventListener('vite:preloadError', (event: Event) => {
    event.preventDefault();
    const payload = (event as CustomEvent).detail || (event as any).payload;
    recoverFromChunkError(payload || new Error('Failed to fetch dynamically imported module'));
  });

  // Registro manual do Service Worker com updateViaCache: 'none' (preserva Push SW)
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      const mode = getCurrentMode();
      if (mode === 'tv' || (mode === 'client' && !isUserEditingForm())) {
        void applyAppUpdate({ manual: false, targetBuildId: state.latestBuildId || 'sw-controller' });
      } else {
        void checkForAppUpdate({ force: true, trigger: 'sw' });
      }
    });

    const registerSw = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          swRegistration = reg;
        })
        .catch(() => {});
    };

    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }
  }

  window.setTimeout(() => {
    void checkForAppUpdate({ force: true, trigger: 'boot' });
  }, 2500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (pendingClientAutoReload && getCurrentMode() === 'client' && !isUserEditingForm()) {
      pendingClientAutoReload = false;
      void applyAppUpdate({ manual: false, targetBuildId: state.latestBuildId || undefined });
      return;
    }
    void checkForAppUpdate({ trigger: 'visibility' });
  });

  window.addEventListener('focus', () => {
    void checkForAppUpdate({ trigger: 'visibility' });
  });

  window.addEventListener('online', () => {
    void checkForAppUpdate({ force: true, trigger: 'visibility' });
  });

  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ trigger: 'interval' });
    }
  }, POLL_INTERVAL_MS);
}

export function useAppUpdateState() {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
  return {
    ...snapshot,
    applyUpdate: () => applyAppUpdate({ manual: true }),
    dismiss: dismissAppUpdate,
  };
}
