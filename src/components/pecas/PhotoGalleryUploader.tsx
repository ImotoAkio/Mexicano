import React, { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, ExternalLink, Image as ImageIcon } from 'lucide-react';
import { uploadMaintenancePhotos } from '../../utils/maintenanceUtils';

interface PhotoGalleryUploaderProps {
  photos: string[];
  onChange?: (urls: string[]) => void;
  readOnly?: boolean;
  maxPhotos?: number;
  theme?: 'light' | 'dark';
  isClient?: boolean;
  label?: string;
}

export default function PhotoGalleryUploader({
  photos = [],
  onChange,
  readOnly = false,
  maxPhotos = 8,
  theme = 'light',
  isClient = false,
  label = 'Fotos da Avaria / Serviço',
}: PhotoGalleryUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isDark = theme === 'dark';
  const safePhotos = Array.isArray(photos) ? photos.filter(Boolean) : [];
  const canUpload = !readOnly && safePhotos.length < maxPhotos && Boolean(onChange);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !onChange) return;

    setErrorMsg(null);
    setUploading(true);
    try {
      const remaining = Math.max(1, maxPhotos - safePhotos.length);
      const selected = Array.from(files).slice(0, remaining);
      const uploadedUrls = await uploadMaintenancePhotos(selected, isClient);
      if (uploadedUrls.length > 0) {
        onChange([...safePhotos, ...uploadedUrls].slice(0, maxPhotos));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao enviar imagens.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = (idx: number) => {
    if (!onChange || readOnly) return;
    onChange(safePhotos.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-medium flex items-center gap-1.5 ${isDark ? 'text-white/70' : 'text-slate-700'}`}>
          <ImageIcon className={`w-3.5 h-3.5 ${isDark ? 'text-[#B69D74]' : 'text-slate-500'}`} />
          <span>{label} ({safePhotos.length}/{maxPhotos})</span>
        </span>
        {canUpload && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                isDark
                  ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                  : 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 shadow-xs'
              }`}
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              <span>{uploading ? 'Enviando...' : 'Adicionar fotos'}</span>
            </button>
          </>
        )}
      </div>

      {errorMsg && (
        <p className={`text-[11px] font-medium ${isDark ? 'text-rose-400' : 'text-rose-600'}`}>
          {errorMsg}
        </p>
      )}

      {safePhotos.length === 0 ? (
        <div
          className={`p-3 rounded-lg border border-dashed text-[11px] text-center ${
            isDark
              ? 'bg-white/[0.02] border-white/10 text-white/40'
              : 'bg-slate-50/70 border-slate-200 text-slate-400'
          }`}
        >
          Nenhuma foto anexada.
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {safePhotos.map((url, idx) => (
            <div
              key={`${url}_${idx}`}
              className={`relative aspect-square rounded-lg overflow-hidden border group ${
                isDark ? 'bg-black/40 border-white/10' : 'bg-slate-100 border-slate-200'
              }`}
            >
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full h-full"
                title="Abrir imagem em nova aba"
              >
                <img
                  src={url}
                  alt={`Anexo ${idx + 1}`}
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
                      target.dataset.fallbackApplied = 'true';
                      target.src = `https://mexicano.echo.dev.br${url}`;
                    }
                  }}
                  className="w-full h-full object-cover"
                />
              </a>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-1 left-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                title="Ampliar"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
              {!readOnly && onChange && (
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  className="absolute top-1 right-1 p-1 rounded bg-rose-600/90 hover:bg-rose-600 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                  title="Remover foto"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
