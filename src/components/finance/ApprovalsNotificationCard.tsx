import React, { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { BellRing, ShieldCheck, ArrowRight, Fuel, Wallet, FileText, CheckCircle2 } from 'lucide-react';
import { STORAGE_KEYS } from '../../utils/constants';

interface ApprovalsNotificationCardProps {
  onOpenConferencia?: () => void;
  variant?: 'admin' | 'finance';
  privacyMode?: boolean;
}

interface ResumoConferencia {
  pendentesCount: number;
  totalValorPendente: number;
  porOrigem: {
    combustivelMarina: number;
    caixaMarina: number;
    outros: number;
  };
  recentes: Array<{
    id: string;
    origem: string;
    valor: number;
    descricao: string;
    empresaDestinoSugerida: string;
    litros?: number | null;
    clienteNome?: string | null;
    embarcacaoNome?: string | null;
    solicitadoPor?: string | null;
    solicitadoEm?: string | null;
  }>;
}

function getToken(): string | null {
  return localStorage.getItem('admin_token') || localStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN);
}

export default function ApprovalsNotificationCard({
  onOpenConferencia,
  variant = 'admin',
  privacyMode = false,
}: ApprovalsNotificationCardProps) {
  const [resumo, setResumo] = useState<ResumoConferencia | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchResumo = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/financeiro/conferencia/resumo', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setResumo({
          pendentesCount: Number(data?.pendentesCount || 0),
          totalValorPendente: Number(data?.totalValorPendente || 0),
          porOrigem: data?.porOrigem || { combustivelMarina: 0, caixaMarina: 0, outros: 0 },
          recentes: Array.isArray(data?.recentes) ? data.recentes : [],
        });
      }
    } catch {
      // silent background fetch
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchResumo();

    const handleUpdate = () => {
      fetchResumo();
    };
    window.addEventListener('finance_updated', handleUpdate);
    window.addEventListener('db_synced', handleUpdate);

    const token = getToken();
    const socket = io('/', {
      auth: { token },
      path: '/socket.io',
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 5,
    });
    socket.on('finance_conferencia_updated', handleUpdate);
    socket.on('finance_updated', handleUpdate);

    return () => {
      window.removeEventListener('finance_updated', handleUpdate);
      window.removeEventListener('db_synced', handleUpdate);
      socket.disconnect();
    };
  }, [fetchResumo]);

  const formatMoney = (val: number) => {
    if (privacyMode) return 'R$ ••••';
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val || 0));
  };

  if (loading && !resumo) {
    return (
      <div className="bg-white border border-stone-200/80 rounded-2xl px-4 py-3 flex items-center justify-between animate-pulse">
        <div className="h-4 w-56 bg-stone-100 rounded" />
        <div className="h-7 w-28 bg-stone-100 rounded-lg" />
      </div>
    );
  }

  const pendentesCount = resumo?.pendentesCount || 0;

  if (pendentesCount === 0) {
    return (
      <div className="bg-white border border-stone-200/80 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-stone-800 truncate">
              Conferência & Aprovações GEMP
            </div>
            <div className="text-[11px] text-stone-500 truncate">
              Nenhuma pendência aguardando conferência antes do envio ao GEMP.
            </div>
          </div>
        </div>
        {onOpenConferencia && (
          <button
            type="button"
            onClick={onOpenConferencia}
            className="px-3 py-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto cursor-pointer shrink-0"
          >
            <span>Ver histórico</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  const wrapperClass =
    variant === 'admin'
      ? 'bg-gradient-to-r from-amber-50 via-white to-indigo-50/60 border border-amber-300/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3'
      : 'bg-gradient-to-r from-amber-50/90 via-white to-stone-50 border border-amber-300/80 rounded-xl p-4 shadow-xs space-y-3';

  return (
    <div className={wrapperClass}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="relative w-10 h-10 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-800 shrink-0">
            <BellRing className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white tabular-nums">
              {pendentesCount > 99 ? '99' : pendentesCount}
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-stone-900 leading-tight">
                Aprovações & Conferência Pendente
              </h4>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold tabular-nums">
                {pendentesCount} {pendentesCount === 1 ? 'lançamento' : 'lançamentos'} •{' '}
                {formatMoney(resumo?.totalValorPendente || 0)}
              </span>
            </div>

            <p className="text-xs text-stone-600 mt-0.5">
              Lançamentos da Marina aguardando sua conferência antes da gravação definitiva no ERP GEMP.
            </p>

            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {(resumo?.porOrigem?.combustivelMarina || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[11px] font-semibold text-amber-900">
                  <Fuel className="w-3 h-3 text-amber-600" />
                  {resumo?.porOrigem.combustivelMarina} Combustível Marina
                </span>
              )}
              {(resumo?.porOrigem?.caixaMarina || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-sky-200 text-[11px] font-semibold text-sky-900">
                  <Wallet className="w-3 h-3 text-sky-600" />
                  {resumo?.porOrigem.caixaMarina} Caixa Marina
                </span>
              )}
              {(resumo?.porOrigem?.outros || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-stone-200 text-[11px] font-semibold text-stone-700">
                  <FileText className="w-3 h-3 text-stone-500" />
                  {resumo?.porOrigem.outros} Outros
                </span>
              )}
            </div>
          </div>
        </div>

        {onOpenConferencia && (
          <button
            type="button"
            onClick={onOpenConferencia}
            className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 self-start sm:self-center"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Abrir Conferência</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Preview of latest 3 pending items */}
      {resumo && resumo.recentes.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-2 border-t border-amber-200/60">
          {resumo.recentes.slice(0, 3).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={onOpenConferencia}
              className="text-left bg-white/95 hover:bg-white border border-amber-200/70 rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-stone-900 truncate">
                  {item.litros ? `Combustível ${Number(item.litros).toFixed(1)}L` : item.descricao}
                  {item.embarcacaoNome ? ` • ${item.embarcacaoNome}` : ''}
                </div>
                <div className="text-[11px] text-stone-500 truncate">
                  {item.clienteNome || item.solicitadoPor || 'Marina'} →{' '}
                  <span className="font-semibold text-purple-800">{item.empresaDestinoSugerida}</span>
                </div>
              </div>
              <span className="text-xs font-bold text-stone-900 tabular-nums shrink-0">
                {formatMoney(item.valor)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
