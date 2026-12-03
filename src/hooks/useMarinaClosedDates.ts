import { useState, useEffect, useMemo, useCallback } from 'react';

export interface MarinaClosedDate {
  data: string; // YYYY-MM-DD
  motivo: string;
}

const CACHE_KEY = 'marina_datas_fechadas_cache';
const CACHE_TTL_MS = 60 * 1000;

let cachedDates: MarinaClosedDate[] = loadInitialFromStorage();
let hasLoadedFromServer = false;
let lastFetchTimestamp = 0;
let inflightFetch: Promise<MarinaClosedDate[]> | null = null;
const listeners = new Set<(dates: MarinaClosedDate[], loaded: boolean) => void>();

function loadInitialFromStorage(): MarinaClosedDate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    return normalizeMarinaClosedDates(raw);
  } catch {
    return [];
  }
}

export function normalizeMarinaClosedDates(raw: unknown): MarinaClosedDate[] {
  let list: any[] = [];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  } else if (Array.isArray(raw)) {
    list = raw;
  } else {
    return [];
  }

  const dedup = new Map<string, MarinaClosedDate>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rawDate = String((item as any).data || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
    const motivo = String((item as any).motivo || '').trim();
    dedup.set(rawDate, { data: rawDate, motivo });
  }

  return Array.from(dedup.values()).sort((a, b) => a.data.localeCompare(b.data));
}

export function toLocalDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatClosedDateShortBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}`;
}

export function formatClosedDateBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function getClosedDatesForMonth(
  closedDates: MarinaClosedDate[],
  year: number,
  monthZeroBased: number
): MarinaClosedDate[] {
  const prefix = `${year}-${String(monthZeroBased + 1).padStart(2, '0')}`;
  return (closedDates || []).filter(item => item.data.startsWith(prefix));
}

function notifySubscribers() {
  listeners.forEach(fn => {
    try {
      fn(cachedDates, hasLoadedFromServer);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function setCachedMarinaClosedDates(list: unknown): MarinaClosedDate[] {
  const normalized = normalizeMarinaClosedDates(list);
  cachedDates = normalized;
  hasLoadedFromServer = true;
  lastFetchTimestamp = Date.now();

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
    try {
      window.dispatchEvent(new CustomEvent('marina_closed_dates_updated', { detail: normalized }));
    } catch {
      // ignore event errors
    }
  }

  notifySubscribers();
  return normalized;
}

export async function fetchMarinaClosedDates(force = false): Promise<MarinaClosedDate[]> {
  const now = Date.now();
  if (!force && hasLoadedFromServer && now - lastFetchTimestamp < CACHE_TTL_MS) {
    return cachedDates;
  }
  if (!force && inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = (async () => {
    try {
      const res = await fetch('/api/config/public?chaves=marina_datas_fechadas');
      if (!res.ok) {
        hasLoadedFromServer = true;
        notifySubscribers();
        return cachedDates;
      }
      const data = await res.json();
      const raw = data?.configs?.marina_datas_fechadas;
      const normalized = normalizeMarinaClosedDates(raw);
      cachedDates = normalized;
      hasLoadedFromServer = true;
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
      return cachedDates;
    } finally {
      inflightFetch = null;
    }
  })();

  return inflightFetch;
}

export function useMarinaClosedDates(initialProp?: MarinaClosedDate[]) {
  const normalizedProp = useMemo(
    () => (Array.isArray(initialProp) ? normalizeMarinaClosedDates(initialProp) : []),
    [initialProp]
  );

  const [closedDates, setClosedDates] = useState<MarinaClosedDate[]>(() => {
    if (!hasLoadedFromServer && normalizedProp.length > 0) {
      return normalizedProp;
    }
    return cachedDates;
  });
  const [isLoaded, setIsLoaded] = useState<boolean>(() => hasLoadedFromServer);

  useEffect(() => {
    if (!hasLoadedFromServer && normalizedProp.length > 0 && cachedDates.length === 0) {
      cachedDates = normalizedProp;
      setClosedDates(normalizedProp);
    }
  }, [normalizedProp]);

  useEffect(() => {
    const subscriber = (dates: MarinaClosedDate[], loaded: boolean) => {
      setClosedDates(dates);
      setIsLoaded(loaded);
    };
    listeners.add(subscriber);

    const handleWindowUpdate = (ev: Event) => {
      const customEv = ev as CustomEvent<MarinaClosedDate[]>;
      if (Array.isArray(customEv.detail)) {
        setClosedDates(customEv.detail);
        setIsLoaded(true);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('marina_closed_dates_updated', handleWindowUpdate);
    }

    fetchMarinaClosedDates(false).then(dates => {
      setClosedDates(dates);
      setIsLoaded(hasLoadedFromServer);
    });

    return () => {
      listeners.delete(subscriber);
      if (typeof window !== 'undefined') {
        window.removeEventListener('marina_closed_dates_updated', handleWindowUpdate);
      }
    };
  }, []);

  const refresh = useCallback(() => fetchMarinaClosedDates(true), []);

  const closedDatesMap = useMemo(() => {
    const map = new Map<string, MarinaClosedDate>();
    for (const item of closedDates) {
      map.set(item.data, item);
    }
    return map;
  }, [closedDates]);

  const getClosedDate = useCallback(
    (isoDate: string): MarinaClosedDate | undefined => {
      if (!isoDate) return undefined;
      return closedDatesMap.get(isoDate.slice(0, 10));
    },
    [closedDatesMap]
  );

  return {
    closedDates,
    closedDatesMap,
    isLoaded,
    refresh,
    getClosedDate,
  };
}
