import React, { useState, useRef } from 'react';
import { Columns2, Eye, MoveHorizontal, ImageOff, Clock } from 'lucide-react';
import { FotoAtividadeItem } from '../../types';
import { formatShortTime } from '../../utils/atividadesUtils';
import { ZoomableImage } from '../ZoomableImage';
import { Button, Dialog, DialogContent, DialogTitle } from '../ui';

interface BeforeAfterCompareProps {
  fotosAntes: FotoAtividadeItem[];
  fotosDepois: FotoAtividadeItem[];
  compact?: boolean;
  onZoomImage?: (url: string, label?: string) => void;
}

export const BeforeAfterCompare: React.FC<BeforeAfterCompareProps> = ({
  fotosAntes,
  fotosDepois,
  compact = false,
  onZoomImage,
}) => {
  const hasAntes = fotosAntes.length > 0;
  const hasDepois = fotosDepois.length > 0;
  const canCompare = hasAntes && hasDepois;

  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const [antesIdx, setAntesIdx] = useState(0);
  const [depoisIdx, setDepoisIdx] = useState(0);
  const [sliderPos, setSliderPos] = useState(50);
  const [internalZoom, setInternalZoom] = useState<{ url: string; label: string } | null>(null);
  const sliderContainerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  const safeAntesIdx = Math.min(antesIdx, Math.max(0, fotosAntes.length - 1));
  const safeDepoisIdx = Math.min(depoisIdx, Math.max(0, fotosDepois.length - 1));
  const activeAntes = fotosAntes[safeAntesIdx] || null;
  const activeDepois = fotosDepois[safeDepoisIdx] || null;

  const triggerZoom = (url: string, label: string) => {
    if (onZoomImage) onZoomImage(url, label);
    else setInternalZoom({ url, label });
  };

  const updateSliderFromClientX = (clientX: number) => {
    const rect = sliderContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.max(5, Math.min(95, Math.round(pct))));
  };

  if (!hasAntes && !hasDepois) {
    return (
      <div className="rounded-xl border border-border bg-muted/50 p-5 text-center space-y-1.5">
        <ImageOff className="w-6 h-6 text-muted-foreground mx-auto" />
        <p className="text-xs font-semibold text-foreground">
          Nenhuma evidência fotográfica registrada ainda
        </p>
        <p className="text-[11px] text-muted-foreground">
          As fotos de Antes e Depois aparecerão aqui conforme o processo for executado.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-foreground">
          Comparativo Antes &amp; Depois
        </span>

        {canCompare && (
          <div className="inline-flex p-0.5 rounded-lg bg-muted border border-border">
            <button
              type="button"
              onClick={() => setMode('side')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                mode === 'side'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              Lado a Lado
            </button>
            <button
              type="button"
              onClick={() => setMode('slider')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                mode === 'slider'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
              Comparador
            </button>
          </div>
        )}
      </div>

      {/* MODO LADO A LADO */}
      {mode === 'side' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Bloco ANTES */}
          <div className="rounded-xl border border-border bg-muted/40 overflow-hidden flex flex-col">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between bg-card">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Antes ({fotosAntes.length})
              </span>
              {activeAntes?.capturadaEm && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-muted-foreground">
                  <Clock className="w-3 h-3" />
                  {formatShortTime(activeAntes.capturadaEm)}
                </span>
              )}
            </div>

            {activeAntes ? (
              <div className="relative bg-slate-950 group">
                <img
                  src={activeAntes.url}
                  alt="Registro Antes"
                  onClick={() => triggerZoom(activeAntes.url, 'Antes da execução')}
                  className={`w-full object-cover cursor-pointer ${compact ? 'h-40' : 'h-52'}`}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => triggerZoom(activeAntes.url, 'Antes da execução')}
                  className="absolute bottom-2 right-2 bg-slate-950/80 hover:bg-slate-950 text-white border-0 text-[11px] font-bold"
                >
                  <Eye className="w-3 h-3" />
                  Ampliar
                </Button>
              </div>
            ) : (
              <div className={`flex flex-col items-center justify-center p-4 text-center ${compact ? 'h-40' : 'h-52'}`}>
                <ImageOff className="w-5 h-5 text-muted-foreground mb-1" />
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Sem foto de Antes
                </span>
              </div>
            )}

            {fotosAntes.length > 1 && (
              <div className="p-2 flex items-center gap-1.5 overflow-x-auto bg-card border-t border-border">
                {fotosAntes.map((f, idx) => (
                  <button
                    key={f.id || idx}
                    type="button"
                    onClick={() => setAntesIdx(idx)}
                    className={`w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                      idx === safeAntesIdx
                        ? 'border-amber-500'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={f.url} alt={`Antes ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bloco DEPOIS */}
          <div className="rounded-xl border border-border bg-muted/40 overflow-hidden flex flex-col">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between bg-card">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Depois ({fotosDepois.length})
              </span>
              {activeDepois?.capturadaEm && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-muted-foreground">
                  <Clock className="w-3 h-3" />
                  {formatShortTime(activeDepois.capturadaEm)}
                </span>
              )}
            </div>

            {activeDepois ? (
              <div className="relative bg-slate-950 group">
                <img
                  src={activeDepois.url}
                  alt="Registro Depois"
                  onClick={() => triggerZoom(activeDepois.url, 'Depois da execução')}
                  className={`w-full object-cover cursor-pointer ${compact ? 'h-40' : 'h-52'}`}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => triggerZoom(activeDepois.url, 'Depois da execução')}
                  className="absolute bottom-2 right-2 bg-slate-950/80 hover:bg-slate-950 text-white border-0 text-[11px] font-bold"
                >
                  <Eye className="w-3 h-3" />
                  Ampliar
                </Button>
              </div>
            ) : (
              <div className={`flex flex-col items-center justify-center p-4 text-center ${compact ? 'h-40' : 'h-52'}`}>
                <ImageOff className="w-5 h-5 text-muted-foreground mb-1" />
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Sem foto de Depois
                </span>
              </div>
            )}

            {fotosDepois.length > 1 && (
              <div className="p-2 flex items-center gap-1.5 overflow-x-auto bg-card border-t border-border">
                {fotosDepois.map((f, idx) => (
                  <button
                    key={f.id || idx}
                    type="button"
                    onClick={() => setDepoisIdx(idx)}
                    className={`w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                      idx === safeDepoisIdx
                        ? 'border-emerald-500'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={f.url} alt={`Depois ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODO COMPARADOR CORTINA (SLIDER) */}
      {mode === 'slider' && activeAntes && activeDepois && (
        <div className="space-y-2">
          <div
            ref={sliderContainerRef}
            onPointerDown={(e) => {
              isDraggingRef.current = true;
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              updateSliderFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!isDraggingRef.current) return;
              updateSliderFromClientX(e.clientX);
            }}
            onPointerUp={() => {
              isDraggingRef.current = false;
            }}
            onPointerCancel={() => {
              isDraggingRef.current = false;
            }}
            className="relative w-full h-64 sm:h-72 rounded-xl overflow-hidden border border-border bg-slate-950 select-none touch-none cursor-ew-resize"
          >
            {/* Imagem DEPOIS (fundo total) */}
            <img
              src={activeDepois.url}
              alt="Depois"
              draggable={false}
              className="absolute inset-0 w-full h-full object-cover"
            />
            {/* Imagem ANTES (recortada à esquerda pelo sliderPos) */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
            >
              <img
                src={activeAntes.url}
                alt="Antes"
                draggable={false}
                className="w-full h-full object-cover"
              />
            </div>

            {/* Linha divisória + pegador */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white shadow-md pointer-events-none"
              style={{ left: `${sliderPos}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white text-slate-900 shadow-lg flex items-center justify-center border border-slate-200">
                <MoveHorizontal className="w-4 h-4" />
              </div>
            </div>

            {/* Rótulos de orientação */}
            <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-slate-950/80 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider pointer-events-none">
              Antes · {formatShortTime(activeAntes.capturadaEm)}
            </span>
            <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-950/80 text-emerald-300 text-[10px] font-extrabold uppercase tracking-wider pointer-events-none">
              Depois · {formatShortTime(activeDepois.capturadaEm)}
            </span>
          </div>

          <div className="flex items-center gap-3 px-1">
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Antes</span>
            <input
              type="range"
              min={5}
              max={95}
              value={sliderPos}
              aria-label="Deslizar comparação entre antes e depois"
              onChange={(e) => setSliderPos(Number(e.target.value))}
              className="flex-1 accent-primary cursor-pointer"
            />
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Depois</span>
          </div>
        </div>
      )}

      {/* Zoom interno caso o pai não forneça handler */}
      <Dialog open={Boolean(internalZoom)} onOpenChange={(open) => { if (!open) setInternalZoom(null); }}>
        <DialogContent className="max-w-4xl w-[calc(100%-2rem)] h-[85vh] bg-zinc-950 border-zinc-800 text-white p-4 flex flex-col gap-3 [&>button[data-slot=dialog-close]]:text-zinc-300 [&>button[data-slot=dialog-close]]:hover:bg-white/10 [&>button[data-slot=dialog-close]]:hover:text-white">
          <DialogTitle className="text-xs font-bold text-white pr-10">
            {internalZoom?.label || 'Evidência Fotográfica'}
          </DialogTitle>
          {internalZoom && (
            <div className="flex-1 min-h-0 flex items-center justify-center">
              <ZoomableImage src={internalZoom.url} alt={internalZoom.label} className="max-h-full max-w-full rounded-xl" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
