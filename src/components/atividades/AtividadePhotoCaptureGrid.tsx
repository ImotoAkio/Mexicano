import React, { useRef, useState } from 'react';
import { Camera, Eye, Loader2, Plus, Trash2 } from 'lucide-react';
import { FotoAtividadeItem } from '../../types';
import { uploadPhotoToStorage } from '../../utils/checklistStorage';
import { formatShortTime } from '../../utils/atividadesUtils';
import { toast } from '@/components/ui';

interface AtividadePhotoCaptureGridProps {
  phase: 'antes' | 'depois';
  title: string;
  required?: boolean;
  photos: FotoAtividadeItem[];
  actorName: string;
  maxPhotos?: number;
  captureCamera?: boolean;
  disabled?: boolean;
  onChange: (nextPhotos: FotoAtividadeItem[]) => void;
  onZoom?: (url: string, label: string) => void;
}

export const AtividadePhotoCaptureGrid: React.FC<AtividadePhotoCaptureGridProps> = ({
  phase,
  title,
  required = false,
  photos,
  actorName,
  maxPhotos = 4,
  captureCamera = false,
  disabled = false,
  onChange,
  onZoom,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const isAntes = phase === 'antes';

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remaining = Math.max(0, maxPhotos - photos.length);
    const toUpload = files.slice(0, remaining);
    if (toUpload.length === 0) {
      toast.info(`Limite máximo de ${maxPhotos} fotos atingido nesta etapa.`);
      return;
    }

    setIsUploading(true);
    try {
      const uploadedItems: FotoAtividadeItem[] = [];
      for (const file of toUpload) {
        const url = await uploadPhotoToStorage(file);
        uploadedItems.push({
          id: `foto_${phase}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          url,
          capturadaEm: new Date().toISOString(),
          capturadaPor: actorName || null,
        });
      }
      onChange([...photos, ...uploadedItems]);
      toast.success(
        uploadedItems.length > 1
          ? `${uploadedItems.length} fotos de ${isAntes ? 'ANTES' : 'DEPOIS'} anexadas!`
          : `Foto de ${isAntes ? 'ANTES' : 'DEPOIS'} anexada!`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao enviar foto para o servidor.');
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = (id: string) => {
    onChange(photos.filter((p) => p.id !== id));
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isAntes ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
          />
          <span className="text-xs font-extrabold text-slate-900 dark:text-zinc-100">{title}</span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
            ({photos.length}/{maxPhotos})
          </span>
        </div>
        <span
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
            required
              ? photos.length > 0
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
              : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700'
          }`}
        >
          {required ? (photos.length > 0 ? 'Anexada' : 'Obrigatória') : 'Opcional'}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        {...(captureCamera ? { capture: 'environment' as const } : {})}
        onChange={handleFilesSelected}
        className="hidden"
      />

      {photos.length === 0 ? (
        <button
          type="button"
          disabled={disabled || isUploading}
          onClick={() => inputRef.current?.click()}
          className={`w-full py-5 px-4 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
            required
              ? isAntes
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                : 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-900 dark:text-rose-200'
              : 'border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950/40 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300'
          }`}
        >
          {isUploading ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin text-[#186b77]" />
              <span className="text-xs font-bold">Comprimindo e enviando...</span>
            </>
          ) : (
            <>
              <Camera className="w-5 h-5 text-[#186b77] dark:text-teal-400" />
              <span className="text-xs font-bold">
                {captureCamera ? 'Tirar ou Anexar Foto' : 'Anexar Imagem'} ({isAntes ? 'Antes' : 'Depois'})
              </span>
              <span className="text-[11px] opacity-80">Até {maxPhotos} fotos por etapa</span>
            </>
          )}
        </button>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {photos.map((foto, idx) => (
            <div
              key={foto.id || idx}
              className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-700 bg-slate-950 aspect-square group"
            >
              <img
                src={foto.url}
                alt={`${isAntes ? 'Antes' : 'Depois'} ${idx + 1}`}
                onClick={() => onZoom?.(foto.url, `${title} #${idx + 1}`)}
                className="w-full h-full object-cover cursor-pointer"
              />
              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-white text-[10px] font-mono tabular-nums">
                {formatShortTime(foto.capturadaEm)}
              </span>
              <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                {onZoom && (
                  <button
                    type="button"
                    aria-label="Ampliar foto"
                    onClick={() => onZoom(foto.url, `${title} #${idx + 1}`)}
                    className="p-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-950 text-white cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                )}
                {!disabled && (
                  <button
                    type="button"
                    aria-label="Remover foto"
                    onClick={() => handleRemove(foto.id)}
                    className="p-1.5 rounded-lg bg-red-600/90 hover:bg-red-600 text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {!disabled && photos.length < maxPhotos && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => inputRef.current?.click()}
              className="aspect-square rounded-xl border-2 border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950/40 hover:bg-slate-100 dark:hover:bg-zinc-800 flex flex-col items-center justify-center gap-1 text-slate-600 dark:text-zinc-300 cursor-pointer disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#186b77]" />
              ) : (
                <>
                  <Plus className="w-5 h-5" />
                  <span className="text-[11px] font-bold">Adicionar</span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
