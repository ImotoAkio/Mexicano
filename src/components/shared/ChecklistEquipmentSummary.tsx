import React, { useState } from 'react';
import { Shield, Package, Camera, Check, X } from 'lucide-react';
import {
  ChecklistStageEquipmentData,
  ChecklistSafetyResultItem,
  ChecklistAccessoryResultItem,
  LEGACY_SAFETY_LABELS,
} from '../../utils/checklistConfig';

interface ChecklistEquipmentSummaryProps {
  checklistEquipamentos: any;
  theme?: 'light' | 'dark';
  onPhotoClick?: (url: string, label: string) => void;
}

export default function ChecklistEquipmentSummary({
  checklistEquipamentos,
  theme = 'light',
  onPhotoClick,
}: ChecklistEquipmentSummaryProps) {
  const isDark = theme === 'dark';
  const eq = checklistEquipamentos;
  const porEtapa =
    eq && typeof eq === 'object' && eq.porEtapa && typeof eq.porEtapa === 'object'
      ? eq.porEtapa
      : null;
  const hasDescida = Boolean(porEtapa?.descida);
  const hasSubida = Boolean(porEtapa?.subida);

  const [selectedStage, setSelectedStage] = useState<'descida' | 'subida'>(
    hasSubida ? 'subida' : 'descida'
  );

  if (!eq || typeof eq !== 'object') return null;

  const isV2 =
    eq.version === 2 || Array.isArray(eq.segurancaItens) || Array.isArray(eq.acessoriosItens);

  if (!isV2) {
    const entries = Object.entries(LEGACY_SAFETY_LABELS).filter(([k]) => k in eq);
    if (entries.length === 0) return null;
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-bold">
          {entries.map(([key, label]) => {
            const isOk = eq[key] !== false;
            return (
              <div
                key={key}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                  isDark
                    ? isOk
                      ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-950/40 text-rose-300 border-rose-500/30'
                    : isOk
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-rose-50 text-rose-900 border-rose-200'
                }`}
              >
                <span className="truncate">{label}</span>
                <span className="shrink-0">{isOk ? '✓ OK' : '⚠️'}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const stageData: ChecklistStageEquipmentData =
    hasDescida && hasSubida
      ? porEtapa[selectedStage]
      : porEtapa?.subida || porEtapa?.descida || porEtapa?.avulso || eq;

  const safetyItems: ChecklistSafetyResultItem[] = Array.isArray(stageData?.segurancaItens)
    ? stageData.segurancaItens
    : [];
  const accessoryItems: ChecklistAccessoryResultItem[] = Array.isArray(stageData?.acessoriosItens)
    ? stageData.acessoriosItens
    : [];

  if (safetyItems.length === 0 && accessoryItems.length === 0) return null;

  const getItemPhotoList = (item: { photoUrl?: string; photoUrls?: string[] }): string[] => {
    if (Array.isArray(item.photoUrls) && item.photoUrls.length > 0) {
      return item.photoUrls.filter((u) => typeof u === 'string' && u.length > 0);
    }
    return item.photoUrl ? [item.photoUrl] : [];
  };

  const renderPhotoImg = (url: string, alt: string, className: string) => (
    <img
      src={url}
      alt={alt}
      onError={(e) => {
        const target = e.currentTarget;
        if (url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
          target.dataset.fallbackApplied = 'true';
          target.src = `https://mexicano.echo.dev.br${url}`;
        }
      }}
      className={className}
    />
  );

  const renderSafetyCard = (item: ChecklistSafetyResultItem) => {
    const photoMode = item.photoMode || 'required';
    const urls = getItemPhotoList(item);
    const hasPhoto = urls.length > 0;
    const primaryUrl = urls[0];
    const isAbsent =
      Boolean(item.absent) || (photoMode === 'required' && !hasPhoto && item.checked === false);

    let statusText = '';
    let tone: 'ok' | 'fail' | 'neutral' = 'ok';

    if (isAbsent && photoMode === 'required') {
      statusText = '✗ Ausente (não está na embarcação)';
      tone = 'fail';
    } else if (photoMode === 'none' || photoMode === 'optional') {
      if (item.checked === true) {
        statusText = hasPhoto ? `✓ OK (${urls.length} foto${urls.length > 1 ? 's' : ''})` : '✓ OK';
        tone = 'ok';
      } else if (item.checked === false || item.absent) {
        statusText = hasPhoto ? `✗ Ausente / Falta (${urls.length} foto${urls.length > 1 ? 's' : ''})` : '✗ Ausente / Falta';
        tone = 'fail';
      } else {
        statusText = hasPhoto ? `${urls.length} foto${urls.length > 1 ? 's' : ''} anexada${urls.length > 1 ? 's' : ''}` : 'Não conferido';
        tone = hasPhoto ? 'ok' : 'neutral';
      }
    } else {
      if (hasPhoto) {
        statusText = urls.length > 1 ? `✓ Validado com ${urls.length} fotos` : '✓ Validado com foto';
        tone = 'ok';
      } else if (item.required === false) {
        statusText = 'Opcional — sem foto';
        tone = 'neutral';
      } else {
        statusText = 'Sem foto';
        tone = 'fail';
      }
    }

    const boxClass = isDark
      ? tone === 'ok'
        ? 'bg-emerald-950/30 border-emerald-500/30 text-white'
        : tone === 'fail'
        ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
        : 'bg-white/5 border-white/10 text-white/75'
      : tone === 'ok'
      ? 'bg-emerald-50/70 border-emerald-200 text-slate-800'
      : tone === 'fail'
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : 'bg-slate-50 border-slate-200 text-slate-600';

    const textClass =
      tone === 'ok'
        ? isDark
          ? 'text-emerald-400'
          : 'text-emerald-700'
        : tone === 'fail'
        ? isDark
          ? 'text-rose-400'
          : 'text-rose-600'
        : isDark
        ? 'text-white/50'
        : 'text-slate-500';

    return (
      <div
        key={item.id}
        className={`p-2.5 rounded-xl border space-y-2 ${boxClass}`}
      >
        <div
          onClick={() => {
            if (primaryUrl && onPhotoClick) {
              onPhotoClick(primaryUrl, urls.length > 1 ? `${item.label} (1/${urls.length})` : item.label);
            }
          }}
          className={`flex items-center gap-3 ${
            primaryUrl && onPhotoClick ? 'cursor-pointer hover:opacity-90' : ''
          }`}
        >
          {primaryUrl ? (
            <div className="relative shrink-0">
              {renderPhotoImg(
                primaryUrl,
                item.label,
                'w-11 h-11 rounded-lg object-cover border border-black/10 bg-slate-200'
              )}
              {urls.length > 1 && (
                <span className="absolute -top-1 -right-1 px-1 rounded-full bg-slate-900 text-white text-[9px] font-black shadow">
                  {urls.length}
                </span>
              )}
            </div>
          ) : (
            <div
              className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${
                tone === 'ok'
                  ? isDark
                    ? 'bg-emerald-900/40 text-emerald-300'
                    : 'bg-emerald-100 text-emerald-700'
                  : tone === 'fail'
                  ? isDark
                    ? 'bg-rose-900/40 text-rose-300'
                    : 'bg-rose-100 text-rose-600'
                  : isDark
                  ? 'bg-white/10 text-white/50'
                  : 'bg-slate-200/70 text-slate-500'
              }`}
            >
              {isAbsent || tone === 'fail' ? (
                <X className="w-4 h-4" />
              ) : photoMode === 'required' ? (
                <Camera className="w-4 h-4" />
              ) : tone === 'ok' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Shield className="w-4 h-4" />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <span className="text-xs font-bold block truncate">{item.label}</span>
            <span className={`text-[10px] font-semibold ${textClass}`}>{statusText}</span>
          </div>
        </div>

        {urls.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {urls.map((u, idx) => (
              <button
                key={`${item.id}_p_${idx}`}
                type="button"
                onClick={() => onPhotoClick?.(u, `${item.label} (${idx + 1}/${urls.length})`)}
                className="w-10 h-10 rounded-lg overflow-hidden border border-black/15 shrink-0 cursor-pointer hover:opacity-90"
                title={`Ver foto ${idx + 1}`}
              >
                {renderPhotoImg(u, `${item.label} ${idx + 1}`, 'w-full h-full object-cover bg-slate-200')}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const photoOrAnsweredAccessoryCards = accessoryItems.filter(
    (item) => getItemPhotoList(item).length > 0 || item.photoMode === 'required'
  );
  const pillAccessories = accessoryItems.filter(
    (item) => getItemPhotoList(item).length === 0 && item.photoMode !== 'required'
  );

  return (
    <div className="space-y-4">
      {hasDescida && hasSubida && (
        <div className="flex items-center gap-1.5">
          {(['descida', 'subida'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setSelectedStage(st)}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                selectedStage === st
                  ? isDark
                    ? 'bg-[#B69D74] text-black'
                    : 'bg-slate-900 text-white'
                  : isDark
                  ? 'bg-white/5 text-white/60 hover:text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'descida' ? 'Descida' : 'Subida'}
            </button>
          ))}
        </div>
      )}

      {safetyItems.length > 0 && (
        <div className="space-y-2">
          <h5
            className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
              isDark ? 'text-white/75' : 'text-slate-700'
            }`}
          >
            <Shield className={`w-3.5 h-3.5 ${isDark ? 'text-[#B69D74]' : 'text-emerald-600'}`} />
            <span>Itens de Segurança</span>
          </h5>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {safetyItems.map(renderSafetyCard)}
          </div>
        </div>
      )}

      {accessoryItems.length > 0 && (
        <div className="space-y-2">
          <h5
            className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
              isDark ? 'text-white/75' : 'text-slate-700'
            }`}
          >
            <Package className={`w-3.5 h-3.5 ${isDark ? 'text-[#B69D74]' : 'text-blue-600'}`} />
            <span>Acessórios Conferidos</span>
          </h5>

          {photoOrAnsweredAccessoryCards.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {photoOrAnsweredAccessoryCards.map((item) => {
                const urls = getItemPhotoList(item);
                const hasPhoto = urls.length > 0;
                const primaryUrl = urls[0];
                const isReq = item.required === true;
                const isAbsent =
                  Boolean(item.absent) ||
                  (item.photoMode === 'required' && item.answered === true && !hasPhoto && !item.checked);
                const isOk = !isAbsent && (hasPhoto || item.checked);
                return (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-xl border space-y-2 ${
                      isDark
                        ? isOk
                          ? 'bg-blue-950/30 border-blue-500/30 text-white'
                          : isAbsent || isReq
                          ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                          : 'bg-white/5 border-white/10 text-white/75'
                        : isOk
                        ? 'bg-blue-50/70 border-blue-200 text-slate-800'
                        : isAbsent || isReq
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <div
                      onClick={() => {
                        if (primaryUrl && onPhotoClick) {
                          onPhotoClick(primaryUrl, urls.length > 1 ? `${item.label} (1/${urls.length})` : item.label);
                        }
                      }}
                      className={`flex items-center gap-3 ${
                        primaryUrl && onPhotoClick ? 'cursor-pointer hover:opacity-90' : ''
                      }`}
                    >
                      {primaryUrl ? (
                        <div className="relative shrink-0">
                          {renderPhotoImg(
                            primaryUrl,
                            item.label,
                            'w-11 h-11 rounded-lg object-cover border border-black/10 bg-slate-200'
                          )}
                          {urls.length > 1 && (
                            <span className="absolute -top-1 -right-1 px-1 rounded-full bg-slate-900 text-white text-[9px] font-black shadow">
                              {urls.length}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-rose-900/40 text-rose-300' : 'bg-rose-100 text-rose-600'
                          }`}
                        >
                          {isAbsent ? <X className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-bold block truncate">{item.label}</span>
                        <span
                          className={`text-[10px] font-semibold ${
                            isAbsent
                              ? isDark
                                ? 'text-rose-400'
                                : 'text-rose-600'
                              : hasPhoto
                              ? isDark
                                ? 'text-blue-300'
                                : 'text-blue-700'
                              : isReq
                              ? isDark
                                ? 'text-rose-400'
                                : 'text-rose-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {isAbsent
                            ? '✗ Ausente (não está na embarcação)'
                            : hasPhoto
                            ? item.answered && !item.checked
                              ? `✗ Ausente / Falta (${urls.length} foto${urls.length > 1 ? 's' : ''})`
                              : urls.length > 1
                              ? `✓ Validado com ${urls.length} fotos`
                              : '✓ Validado com foto'
                            : isReq
                            ? 'Sem foto'
                            : 'Opcional — sem foto'}
                        </span>
                      </div>
                    </div>

                    {urls.length > 1 && (
                      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                        {urls.map((u, idx) => (
                          <button
                            key={`${item.id}_ap_${idx}`}
                            type="button"
                            onClick={() => onPhotoClick?.(u, `${item.label} (${idx + 1}/${urls.length})`)}
                            className="w-10 h-10 rounded-lg overflow-hidden border border-black/15 shrink-0 cursor-pointer hover:opacity-90"
                            title={`Ver foto ${idx + 1}`}
                          >
                            {renderPhotoImg(u, `${item.label} ${idx + 1}`, 'w-full h-full object-cover bg-slate-200')}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {pillAccessories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {pillAccessories.map((item) => {
                const isAnswered = item.answered !== false;
                const isOk = item.checked;
                const isFail = isAnswered && !isOk;
                return (
                  <span
                    key={item.id}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                      isDark
                        ? isOk
                          ? 'bg-blue-950/40 border-blue-500/30 text-blue-200'
                          : isFail
                          ? 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                          : 'bg-white/5 border-white/10 text-white/50'
                        : isOk
                        ? 'bg-blue-50 border-blue-200 text-blue-800'
                        : isFail
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-slate-100 border-slate-200 text-slate-500'
                    }`}
                  >
                    {isOk ? (
                      <Check className="w-3 h-3" />
                    ) : isFail ? (
                      <X className="w-3 h-3" />
                    ) : (
                      <span>—</span>
                    )}
                    <span>
                      {item.label}
                      {isOk ? '' : isFail ? ' (Ausente)' : ' (Não conferido)'}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
