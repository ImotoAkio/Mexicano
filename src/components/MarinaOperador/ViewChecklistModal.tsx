import React, { useState } from 'react';
import {
  X,
  Shield,
  Activity,
  FileText,
  Pocket,
  Anchor,
  LifeBuoy,
  Flame,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

import {
  ChecklistDraftSummary,
  matchDraftSummaryForBoat,
} from '../../utils/checklistDraftStore';
import ChecklistEquipmentSummary from '../shared/ChecklistEquipmentSummary';
import { useChecklistGlobalConfig } from '../../hooks/useChecklistGlobalConfig';
import {
  parseChecklistPhotosWithLabels,
} from '../../utils/checklistConfig';

export interface ViewChecklistModalProps {
  reserva: any;
  getEmbarcacao: (id: string) => any;
  getCliente: (id: string) => any;
  onClose: () => void;
  onOpenChecklistForDescida: (reserva: any) => void;
  onOpenChecklistForSubida: (reserva: any) => void;
  draftSummaries?: ChecklistDraftSummary[];
  selectedDate?: string;
}

const renderSafetyItem = (reserva: any, key: string, label: string, IconClass: any) => {
  const status = reserva.checklistEquipamentos?.[key];
  const isOk = status !== false; // Considera undefined como OK por padrão no legado
  return (
    <div className={`p-2.5 rounded-xl border flex items-center justify-between ${
      isOk ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
    }`}>
      <span className="flex items-center gap-1 truncate"><IconClass className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{label}</span></span>
      <span className="shrink-0 ml-1">{isOk ? '✓ OK' : '⚠️ Avaria'}</span>
    </div>
  );
};

export const ViewChecklistModal: React.FC<ViewChecklistModalProps> = ({
  reserva,
  getEmbarcacao,
  getCliente,
  onClose,
  onOpenChecklistForDescida,
  onOpenChecklistForSubida,
  draftSummaries,
  selectedDate,
}) => {
  const [zoomState, setZoomState] = useState<{
    stage: string;
    photos: { label: string; url: string }[];
    index: number;
  } | null>(null);
  const { config: globalChecklistConfig } = useChecklistGlobalConfig();

  if (!reserva) return null;

  const effectiveDate = selectedDate || reserva.data || reserva.date;
  const descidaDraft = matchDraftSummaryForBoat(draftSummaries, {
    tipo: 'descida',
    reservaId: reserva.id,
    embarcacaoId: reserva.embarcacaoId,
    selectedDate: effectiveDate,
  });
  const subidaDraft = matchDraftSummaryForBoat(draftSummaries, {
    tipo: 'subida',
    reservaId: reserva.id,
    embarcacaoId: reserva.embarcacaoId,
    selectedDate: effectiveDate,
  });

  const parseFotos = (fotos: any, extras: any = []) =>
    parseChecklistPhotosWithLabels(fotos, extras, globalChecklistConfig);

  const fotosDescida = parseFotos(reserva.fotosChecklistDescida, reserva.fotosExtrasDescida);
  const fotosSubida = parseFotos(reserva.fotosChecklistSubida, reserva.fotosExtrasSubida);
  const currentZoomPhoto = zoomState ? zoomState.photos[zoomState.index] : null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
        <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
          {/* Header */}
          <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-slate-900 text-base uppercase">
                  {reserva.barcoNome || getEmbarcacao(reserva.embarcacaoId)?.nome || 'Embarcação'}
                </h3>
                <span className="bg-slate-900 text-white font-mono text-xs px-2 py-0.5 rounded font-bold">
                  #{getEmbarcacao(reserva.embarcacaoId)?.numero || '58'}
                </span>
              </div>
              <p className="text-xs text-blue-600 font-bold uppercase mt-0.5">
                {getCliente(reserva.clienteId)?.nome || reserva.clienteNome || 'Cliente'}
              </p>
            </div>
            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer transition">
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body: Photos and Details */}
          <div className="p-4 overflow-y-auto space-y-4 flex-1 subtle-scrollbar text-xs">
            {/* Horários e Operadores */}
            <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-100 font-mono text-[11px]">
              <div>
                <span className="text-[9px] text-slate-400 font-extrabold uppercase block">Hora Descida</span>
                <span className="font-bold text-slate-800">{reserva.horaDescida || '--:--'}</span>
                {reserva.operadorDescida && (
                  <span className="text-[10px] text-slate-500 font-sans font-semibold block truncate mt-0.5">
                    Por: {reserva.operadorDescida}
                  </span>
                )}
              </div>
              <div>
                <span className="text-[9px] text-slate-400 font-extrabold uppercase block">Hora Subida</span>
                <span className="font-bold text-slate-800">{reserva.horaSubida || '--:--'}</span>
                {reserva.operadorSubida && (
                  <span className="text-[10px] text-slate-500 font-sans font-semibold block truncate mt-0.5">
                    Por: {reserva.operadorSubida}
                  </span>
                )}
              </div>
            </div>

            {/* Fotos de Descida */}
            <div className="space-y-2">
              <h4 className="font-black text-slate-800 uppercase tracking-wider text-[11px] flex items-center justify-between">
                <span>Fotos Checklist Descida</span>
                <span className="text-slate-400 font-mono font-bold">
                  {fotosDescida.length} foto(s)
                </span>
              </h4>
              {fotosDescida.length === 0 ? (
                <p className="text-slate-400 italic text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-100">
                  Nenhuma foto gravada na descida.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {fotosDescida.map((foto, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group cursor-pointer"
                      onClick={() => setZoomState({ stage: 'Checklist Descida', photos: fotosDescida, index: idx })}
                    >
                      <img
                        src={foto.url}
                        alt={`Descida ${idx + 1} - ${foto.label}`}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (foto.url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
                            target.dataset.fallbackApplied = 'true';
                            target.src = `https://mexicano.echo.dev.br${foto.url}`;
                          }
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] p-1 truncate text-center backdrop-blur-sm">
                        {foto.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fotos de Subida */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h4 className="font-black text-slate-800 uppercase tracking-wider text-[11px] flex items-center justify-between">
                <span>Fotos Checklist Subida</span>
                <span className="text-slate-400 font-mono font-bold">
                  {fotosSubida.length} foto(s)
                </span>
              </h4>
              {fotosSubida.length === 0 ? (
                <p className="text-slate-400 italic text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-100">
                  Nenhuma foto gravada na subida.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {fotosSubida.map((foto, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group cursor-pointer"
                      onClick={() => setZoomState({ stage: 'Checklist Subida', photos: fotosSubida, index: idx })}
                    >
                      <img
                        src={foto.url}
                        alt={`Subida ${idx + 1} - ${foto.label}`}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (foto.url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
                            target.dataset.fallbackApplied = 'true';
                            target.src = `https://mexicano.echo.dev.br${foto.url}`;
                          }
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] p-1 truncate text-center backdrop-blur-sm">
                        {foto.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Equipamentos & Segurança da Lancha (Apenas para Lanchas) + Observações */}
            {(() => {
              const viewBoat = reserva ? getEmbarcacao(reserva.embarcacaoId) : null;
              const viewIsJet = viewBoat
                ? (viewBoat.tipo === 'jet' || (viewBoat.nome || '').toLowerCase().includes('jet'))
                : (reserva?.embarcacaoTipo === 'jet' || (reserva?.barcoNome || '').toLowerCase().includes('jet'));

              const hasObsDescida = Boolean(reserva.checklistObservacoes);
              const hasObsSubida = Boolean(reserva.observacoesSubida);

              const hasEquipment = Boolean(reserva.checklistEquipamentos && typeof reserva.checklistEquipamentos === 'object' && Object.keys(reserva.checklistEquipamentos).length > 0);

              if (viewIsJet && !hasEquipment) {
                return (hasObsDescida || hasObsSubida) ? (
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    {hasObsDescida && (
                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 text-[11px] text-slate-700 font-medium">
                        <span className="font-bold text-slate-900 block text-[10px] uppercase">Observações da Descida:</span>
                        <p className="mt-0.5">{reserva.checklistObservacoes}</p>
                      </div>
                    )}
                    {hasObsSubida && (
                      <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/80 text-[11px] text-slate-700 font-medium">
                        <span className="font-bold text-emerald-900 block text-[10px] uppercase">Observações da Subida:</span>
                        <p className="mt-0.5">{reserva.observacoesSubida}</p>
                      </div>
                    )}
                  </div>
                ) : null;
              }

              return (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <h4 className="font-black text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-amber-600" />
                    <span>Segurança & Equipamentos da Embarcação</span>
                  </h4>
                  <ChecklistEquipmentSummary
                    checklistEquipamentos={reserva.checklistEquipamentos}
                    onPhotoClick={(url, label) =>
                      setZoomState({
                        stage: 'Segurança',
                        photos: [{ label, url }],
                        index: 0,
                      })
                    }
                  />
                  {hasObsDescida && (
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 text-[11px] text-slate-700 font-medium mt-1">
                      <span className="font-bold text-slate-900 block text-[10px] uppercase">Observações da Descida:</span>
                      <p className="mt-0.5">{reserva.checklistObservacoes}</p>
                    </div>
                  )}
                  {hasObsSubida && (
                    <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/80 text-[11px] text-slate-700 font-medium mt-1">
                      <span className="font-bold text-emerald-900 block text-[10px] uppercase">Observações da Subida:</span>
                      <p className="mt-0.5">{reserva.observacoesSubida}</p>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Footer Actions */}
          <div className="p-3.5 border-t border-slate-100 bg-slate-50 flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                onClose();
                onOpenChecklistForDescida(reserva);
              }}
              className={`flex-1 py-3.5 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer text-center active:scale-95 shadow-sm ${
                descidaDraft
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {descidaDraft
                ? `Continuar Descida (${descidaDraft.filledCount}/${descidaDraft.totalRequired})`
                : 'Checklist Descida'}
            </button>
            <button
              onClick={() => {
                onClose();
                onOpenChecklistForSubida(reserva);
              }}
              className={`flex-1 py-3.5 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer text-center active:scale-95 shadow-sm ${
                subidaDraft
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {subidaDraft
                ? `Continuar Subida (${subidaDraft.filledCount}/${subidaDraft.totalRequired})`
                : 'Checklist Subida'}
            </button>
          </div>
        </div>
      </div>

      {/* Lightbox com navegação entre ângulos */}
      {zoomState && currentZoomPhoto && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-2 sm:p-4"
          onClick={() => setZoomState(null)}
        >
          {/* Top info & Close */}
          <div
            className="w-full max-w-2xl flex items-center justify-between px-2 py-2 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-white/60 block">
                {zoomState.stage} · {zoomState.index + 1} / {zoomState.photos.length}
              </span>
              <span className="text-sm font-bold text-white truncate block">
                {currentZoomPhoto.label}
              </span>
            </div>
            <button
              className="bg-white/10 text-white p-2 rounded-full backdrop-blur hover:bg-white/20 transition-colors cursor-pointer shrink-0"
              onClick={() => setZoomState(null)}
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* Image + Prev/Next controls */}
          <div
            className="relative flex-1 w-full max-w-3xl flex items-center justify-center min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {zoomState.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setZoomState((prev) =>
                    prev
                      ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length }
                      : null
                  )
                }
                className="absolute left-2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 backdrop-blur active:scale-95 transition cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <img
              src={currentZoomPhoto.url}
              alt={currentZoomPhoto.label}
              onError={(e) => {
                const target = e.currentTarget;
                if (currentZoomPhoto.url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
                  target.dataset.fallbackApplied = 'true';
                  target.src = `https://mexicano.echo.dev.br${currentZoomPhoto.url}`;
                }
              }}
              className="max-w-full max-h-[78vh] object-contain rounded-lg"
            />

            {zoomState.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setZoomState((prev) =>
                    prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
                  )
                }
                className="absolute right-2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 backdrop-blur active:scale-95 transition cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
