import React, { useEffect, useState } from 'react';
import { Clock, RotateCcw, Save } from 'lucide-react';
import {
  formatDurationCompact,
  getBrasiliaNow,
  normalizeHHMM,
  parseHHMM,
  shiftHHMM
} from '../utils/pierForecastUtils';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label
} from './ui';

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
      ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800/60 dark:text-rose-200'
      : previewNotice.tone === 'amber'
      ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800/60 dark:text-amber-200'
      : previewNotice.tone === 'emerald'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800/60 dark:text-emerald-200'
      : 'bg-muted/60 border-border text-muted-foreground';

  return (
    <Dialog
      open={Boolean(reserva)}
      onOpenChange={(open) => {
        if (!open && !isSaving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden bg-card border-border">
        <DialogHeader className="px-5 py-4 border-b border-border space-y-1">
          <div className="flex items-center gap-2 pr-6">
            {posFila > 0 && (
              <Badge variant="secondary" className="font-mono tabular-nums px-1.5 py-0 text-xs">
                #{posFila}
              </Badge>
            )}
            <DialogTitle className="text-base font-semibold text-foreground truncate">
              Ajustar previsão
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground truncate">
            {boatTitle} · {clientTitle}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="quick-prev-saida" className="text-xs font-medium text-foreground">
                Previsão de saída
              </Label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <Input
                  id="quick-prev-saida"
                  type="time"
                  value={saida}
                  onChange={(e) => setSaida(e.target.value)}
                  className="h-9 pl-8 pr-2.5 font-mono tabular-nums font-medium"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="quick-prev-chegada" className="text-xs font-medium text-foreground">
                Previsão de retorno
              </Label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <Input
                  id="quick-prev-chegada"
                  type="time"
                  value={chegada}
                  onChange={(e) => setChegada(e.target.value)}
                  className="h-9 pl-8 pr-2.5 font-mono tabular-nums font-medium"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-muted-foreground">
              Ajuste rápido da saída
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={applyNow}
              >
                Agora
              </Button>
              {[
                { label: '-15m', delta: -15 },
                { label: '+15m', delta: 15 },
                { label: '+30m', delta: 30 },
                { label: '+1h', delta: 60 }
              ].map((btn) => (
                <Button
                  key={btn.label}
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => applyShift(btn.delta)}
                  className="font-mono tabular-nums"
                >
                  {btn.label}
                </Button>
              ))}
              {saida && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setSaida('')}
                  className="ml-auto gap-1 text-muted-foreground"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Limpar</span>
                </Button>
              )}
            </div>
          </div>

          <div className={`px-3 py-2 rounded-lg border text-xs font-medium ${noticeClass}`}>
            {previewNotice.text}
          </div>

          <DialogFooter className="pt-3 border-t border-border flex flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSaving}
              className="gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Salvando...' : 'Salvar previsão'}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
