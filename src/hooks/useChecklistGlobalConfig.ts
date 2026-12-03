import { useState, useEffect, useCallback } from 'react';
import {
  GlobalChecklistConfig,
  getDefaultGlobalChecklistConfig,
  normalizeGlobalChecklistConfig,
} from '../utils/checklistConfig';
import { getAdminToken } from '../db';

const CACHE_KEY = 'checklist_global_config_cache_v2';
const CACHE_TTL_MS = 60 * 1000;

let cachedConfig: GlobalChecklistConfig = loadInitialFromStorage();
let hasLoadedFromServer = false;
let hasCustomGlobalFlag = Boolean(cachedConfig.updatedAt);
let lastFetchTimestamp = 0;
let inflightFetch: Promise<GlobalChecklistConfig> | null = null;
const listeners = new Set<
  (config: GlobalChecklistConfig, loaded: boolean, hasCustom: boolean) => void
>();

function loadInitialFromStorage(): GlobalChecklistConfig {
  if (typeof window === 'undefined') return getDefaultGlobalChecklistConfig();
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return getDefaultGlobalChecklistConfig();
    return normalizeGlobalChecklistConfig(raw);
  } catch {
    return getDefaultGlobalChecklistConfig();
  }
}

function notifySubscribers() {
  listeners.forEach((fn) => {
    try {
      fn(cachedConfig, hasLoadedFromServer, hasCustomGlobalFlag);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function setCachedChecklistGlobalConfig(raw: unknown): GlobalChecklistConfig {
  const hasPayload = Boolean(raw && typeof raw === 'string' ? raw.trim() : raw);
  const normalized = normalizeGlobalChecklistConfig(raw);
  cachedConfig = normalized;
  hasLoadedFromServer = true;
  hasCustomGlobalFlag = hasPayload || Boolean(normalized.updatedAt);
  lastFetchTimestamp = Date.now();

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent('checklist_global_config_updated', { detail: normalized })
      );
    } catch {
      // ignore event errors
    }
  }

  notifySubscribers();
  return normalized;
}

export async function fetchChecklistGlobalConfig(
  force = false
): Promise<GlobalChecklistConfig> {
  const now = Date.now();
  if (!force && hasLoadedFromServer && now - lastFetchTimestamp < CACHE_TTL_MS) {
    return cachedConfig;
  }
  if (!force && inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = (async () => {
    try {
      const res = await fetch('/api/config/public?chaves=checklist_global_config');
      if (!res.ok) {
        hasLoadedFromServer = true;
        notifySubscribers();
        return cachedConfig;
      }
      const data = await res.json();
      const raw = data?.configs?.checklist_global_config;
      const hasServerValue = Boolean(raw && (typeof raw !== 'string' || raw.trim().length > 0));
      const normalized = hasServerValue
        ? normalizeGlobalChecklistConfig(raw)
        : getDefaultGlobalChecklistConfig();
      cachedConfig = normalized;
      hasLoadedFromServer = true;
      hasCustomGlobalFlag = hasServerValue || Boolean(normalized.updatedAt);
      lastFetchTimestamp = Date.now();

      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(CACHE_KEY, JSON.stringify(normalized));
        } catch {
          // ignore storage errors
        }
      }
      notifySubscribers();
      return normalized;
    } catch {
      hasLoadedFromServer = true;
      notifySubscribers();
      return cachedConfig;
    } finally {
      inflightFetch = null;
    }
  })();

  return inflightFetch;
}

export async function saveChecklistGlobalConfig(
  next: GlobalChecklistConfig
): Promise<GlobalChecklistConfig> {
  const token = getAdminToken() || localStorage.getItem('admin_token');
  const normalizedInput = normalizeGlobalChecklistConfig(next);

  const res = await fetch('/api/config/checklist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ config: normalizedInput }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.message || 'Erro ao salvar configuração global do checklist.');
  }

  const saved = setCachedChecklistGlobalConfig(data?.config || normalizedInput);
  return saved;
}

export function useChecklistGlobalConfig() {
  const [config, setConfig] = useState<GlobalChecklistConfig>(() => cachedConfig);
  const [isLoaded, setIsLoaded] = useState<boolean>(() => hasLoadedFromServer);
  const [hasCustomGlobal, setHasCustomGlobal] = useState<boolean>(() => hasCustomGlobalFlag);

  useEffect(() => {
    const subscriber = (
      nextConfig: GlobalChecklistConfig,
      loaded: boolean,
      hasCustom: boolean
    ) => {
      setConfig(nextConfig);
      setIsLoaded(loaded);
      setHasCustomGlobal(hasCustom);
    };
    listeners.add(subscriber);

    const handleWindowUpdate = (ev: Event) => {
      const customEv = ev as CustomEvent<GlobalChecklistConfig>;
      if (customEv.detail && typeof customEv.detail === 'object') {
        setConfig(customEv.detail);
        setIsLoaded(true);
        setHasCustomGlobal(true);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('checklist_global_config_updated', handleWindowUpdate);
    }

    void fetchChecklistGlobalConfig(false).then((nextConfig) => {
      setConfig(nextConfig);
      setIsLoaded(hasLoadedFromServer);
      setHasCustomGlobal(hasCustomGlobalFlag);
    });

    return () => {
      listeners.delete(subscriber);
      if (typeof window !== 'undefined') {
        window.removeEventListener('checklist_global_config_updated', handleWindowUpdate);
      }
    };
  }, []);

  const refresh = useCallback(() => fetchChecklistGlobalConfig(true), []);

  return {
    config,
    isLoaded,
    hasCustomGlobal,
    refresh,
    saveGlobalConfig: saveChecklistGlobalConfig,
  };
}
