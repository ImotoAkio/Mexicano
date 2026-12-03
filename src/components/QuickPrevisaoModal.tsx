import React, { useEffect, useState } from 'react';
import { Clock, RotateCcw, Save, X } from 'lucide-react';
import {
  formatDurationCompact,
  getBrasiliaNow,
  normalizeHHMM,
  parseHHMM,
  shiftHHMM
} from '../utils/pierForecastUtils';

interface QuickPrevisaoModalProps {
  reserva: any | null;
  boatTitle: string;
  clientTitle: string;
  selectedDate: string;
  todayStr: string;
  nowMinutes: number;
  onClose: () => void;
  onSave: (
    reserva: any,
    patch: { previsaoSaida: string | null; previsaoChegada: string | null }
  ) => Promise<void>;
}

export default function QuickPrevisaoModal({
  reserva,
  boatTitle,
  clientTitle,
  selectedDate,
  todayStr,
  nowMinutes,
  onClose,
  onSave
}: QuickPrevisaoModalProps) {
  const [saida, setSaida] = useState('');
  const [chegada, setChegada] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!reserva) return;
    setSaida(normalizeHHMM(reserva.previsaoSaida) || '');
    setChegada(normalizeHHMM(reserva.previsaoChegada) || '');
  }, [reserva]);

  useEffect(() => {
    if (!reserva) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [reserva, isSaving, onClose]);

  if (!reserva) return null;

  const posFila = Number(reserva.posicaoFila) || 0;
  const isToday = selectedDate === todayStr;
  const parsedSaidaMin = parseHHMM(saida);

  const previewNotice = (() => {
    if (!saida.trim() || parsedSaidaMin === null) {
      return {
        tone: 'slate' as const,
        text: 'Sem horário definido — o barco ficará no fim das sugestões automáticas.'
      };
    }
    if (!isToday) {
      return {
        tone: 'slate' as const,
        text: `Previsão definida para ${saida}.`
      };
    }
    const diff = parsedSaidaMin - nowMinutes;
    if (diff < 0) {
      return {
        tone: 'rose' as const,
        text: `Atenção: horário já passou há ${formatDurationCompact(Math.abs(diff), { verbose: true })}.`
      };
    }
    if (diff === 0) {
      return {
        tone: 'amber' as const,
        text: 'Janela imediata — saída prevista para agora.'
      };
    }
    if (diff <= 20) {
      return {
        tone: 'amber' as const,
        text: `Janela próxima — falta ${formatDurationCompact(diff, { verbose: true })} para a previsão.`
      };
    }
    return {
      tone: 'emerald' as const,
      text: `Ficará no prazo — falta ${formatDurationCompact(diff, { verbose: true })}.`
    };
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onSave(reserva, {
        previsaoSaida: normalizeHHMM(saida),
        previsaoChegada: normalizeHHMM(chegada)
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const applyShift = (deltaMinutes: number) => {
    const baseMin = parsedSaidaMin !== null ? parsedSaidaMin : isToday ? nowMinutes : 9 * 60;
    setSaida(shiftHHMM(saida, deltaMinutes, baseMin));
  };

  const applyNow = () => {
    const brNow = getBrasiliaNow();
    setSaida(brNow.timeLabel);
  };

  const noticeClass =
    previewNotice.tone === 'rose'
      ? 'bg-rose-50 border-rose-200 text-rose-800'
      : previewNotice.tone === 'amber'
      ? 'bg-amber-50 border-amber-200 text-amber-900'
      : previewNotice.tone === 'emerald'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
      : 'bg-slate-50 border-slate-200 text-slate-600';

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/60"
      onClick={() => !isSaving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-previsao-title"
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {posFila > 0 && (
                <span className="text-xs font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                  #{posFila}
                </span>
              )}
              <h3 id="quick-previsao-title" className="text-base font-semibold text-slate-900 truncate">
                Ajustar previsão
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {boatTitle} · {clientTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => !isSaving && onClose()}
            disabled={isSaving}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="quick-prev-saida" className="block font-medium text-slate-700 mb-1">
                Previsão de saída
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="quick-prev-saida"
                  type="time"
                  value={saida}
                  onChange={(e) => setSaida(e.target.value)}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 font-mono tabular-nums font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="quick-prev-chegada" className="block font-medium text-slate-700 mb-1">
                Previsão de retorno
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="quick-prev-chegada"
                  type="time"
                  value={chegada}
                  onChange={(e) => setChegada(e.target.value)}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 font-mono tabular-nums font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-500">
              Ajuste rápido da saída
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={applyNow}
                className="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-medium transition-colors cursor-pointer"
              >
                Agora
              </button>
              {[
                { label: '-15m', delta: -15 },
                { label: '+15m', delta: 15 },
                { label: '+30m', delta: 30 },
                { label: '+1h', delta: 60 }
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => applyShift(btn.delta)}
                  className="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-mono tabular-nums font-medium transition-colors cursor-pointer"
                >
                  {btn.label}
                </button>
              ))}
              {saida && (
                <button
                  type="button"
                  onClick={() => setSaida('')}
                  className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-700 inline-flex items-center gap-1 transition-colors cursor-pointer ml-auto"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Limpar</span>
                </button>
              )}
            </div>
          </div>

          <div className={`px-3 py-2 rounded-lg border text-xs font-medium ${noticeClass}`}>
            {previewNotice.text}
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="h-9 px-3.5 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Salvando...' : 'Salvar previsão'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
