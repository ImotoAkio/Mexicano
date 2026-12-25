import { useCallback, useEffect, useRef, useState } from 'react';
import { getTodayBrasiliaStr } from '../../utils/financeOverdue';
import {
  ClientFinancialSummaryData,
  EMPTY_CLIENT_FINANCIAL_SUMMARY,
  computeClientFinancialSummary,
} from './ClientFinancialReportView';

export function useClientFinancialData(
  clientId: string | null | undefined,
  options?: { skip?: boolean }
) {
  const skip = Boolean(options?.skip);
  const [summary, setSummary] = useState<ClientFinancialSummaryData>(
    EMPTY_CLIENT_FINANCIAL_SUMMARY
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!clientId || skip) {
      setSummary(EMPTY_CLIENT_FINANCIAL_SUMMARY);
      setLoading(false);
      setError(null);
      return;
    }

    const token =
      localStorage.getItem('admin_token') || localStorage.getItem('marina_token');
    if (!token || token === 'null' || token === 'undefined') {
      setSummary(EMPTY_CLIENT_FINANCIAL_SUMMARY);
      setLoading(false);
      setError('Sessão expirada ou sem permissão financeira.');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(`/api/financeiro/transacoes?clienteId=${encodeURIComponent(clientId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          const json = await res.json().catch(() => null);
          throw new Error(
            json?.message ||
              (res.status === 401 || res.status === 403
                ? 'Sem permissão para consultar o financeiro deste cliente.'
                : `Erro HTTP ${res.status} ao carregar financeiro.`)
          );
        }
        return res.json();
      })
      .then((data) => {
        if (!mountedRef.current || controller.signal.aborted) return;
        const rows = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
            ? data.items
            : Array.isArray(data?.data)
              ? data.data
              : [];
        setSummary(computeClientFinancialSummary(rows, getTodayBrasiliaStr()));
      })
      .catch((err: any) => {
        if (!mountedRef.current || controller.signal.aborted || err?.name === 'AbortError') {
          return;
        }
        setError(err?.message || 'Não foi possível carregar o relatório financeiro.');
        setSummary(EMPTY_CLIENT_FINANCIAL_SUMMARY);
      })
      .finally(() => {
        if (mountedRef.current && !controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [clientId, skip, reloadTick]);

  const refresh = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  return { summary, loading, error, refresh };
}
