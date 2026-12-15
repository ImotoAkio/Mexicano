import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Trash2, X } from 'lucide-react';
import { getReservationStage } from '../utils/pierForecastUtils';

interface RemoverFilaConfirmModalProps {
  isOpen: boolean;
  reservation: any | null;
  boatTitle: string;
  clientTitle: string;
  onClose: () => void;
  onConfirmCancel: (reservation: any) => Promise<void>;
  onConfirmDeletePermanent: (reservation: any) => Promise<void>;
}

const STAGE_LABELS: Record<string, string> = {
  agendados: 'Na fila de descida',
  nopier: 'No píer',
  navegando: 'Navegando',
  retornaram: 'Retornou ao píer',
  guardada: 'Guardada',
  cancelado: 'Cancelada'
};

export default function RemoverFilaConfirmModal({
  isOpen,
  reservation,
  boatTitle,
  clientTitle,
  onClose,
  onConfirmCancel,
  onConfirmDeletePermanent
}: RemoverFilaConfirmModalProps) {
  const [busyAction, setBusyAction] = useState<'cancel' | 'delete' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setBusyAction(null);
      setErrorMsg('');
    }
  }, [isOpen, reservation?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, busyAction, onClose]);

  if (!isOpen || !reservation) return null;

  const userRole = (typeof window !== 'undefined' ? localStorage.getItem('admin_role') || '' : '').toLowerCase().trim();
  const isAdmin = userRole === 'admin';
  const isMarinaOrAvulso =
    reservation.origem === 'marina' ||
    reservation.origem === 'avulso' ||
    String(reservation.id || '').startsWith('res_fila_') ||
    String(reservation.id || '').startsWith('res_marina_');
  const canPermanentDelete = isAdmin || isMarinaOrAvulso;

  const hasOperationalRecords = Boolean(
    reservation.horaDescida ||
      reservation.horaSaida ||
      reservation.horaChegada ||
      reservation.horaSubida ||
      Number(reservation.abastecimentoLitros) > 0
  );

  const stageKey = getReservationStage(reservation);
  const stageLabel = STAGE_LABELS[stageKey] || 'Na fila';
  const formattedDate =
    typeof reservation.data === 'string' && reservation.data.includes('-')
      ? reservation.data.split('-').reverse().join('/')
      : reservation.data || '';

  const handleCancelClick = async () => {
    setErrorMsg('');
    setBusyAction('cancel');
    try {
      await onConfirmCancel(reservation);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível cancelar a saída.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteClick = async () => {
    setErrorMsg('');
    setBusyAction('delete');
    try {
      await onConfirmDeletePermanent(reservation);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível excluir o registro.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => !busyAction && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="remover-fila-title"
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="remover-fila-title" className="text-sm font-bold text-slate-900">
                Remover ou Cancelar da Fila
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {boatTitle} · {clientTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !busyAction && onClose()}
            disabled={Boolean(busyAction)}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Embarcação</span>
              <span className="font-bold text-slate-900">{boatTitle}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Cliente / Comandante</span>
              <span className="font-semibold text-slate-800">{clientTitle}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Data e previsão</span>
              <span className="font-mono font-medium text-slate-700">
                {formattedDate || 'Hoje'}
                {reservation.previsaoSaida ? ` · ${reservation.previsaoSaida}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Estágio atual</span>
              <span className="font-semibold text-slate-700">{stageLabel}</span>
            </div>
          </div>

          {hasOperationalRecords && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">Atenção: já existem registros operacionais</p>
                <p className="text-[11px] text-amber-800">
                  Esta movimentação já possui registro de píer/navegação
                  {Number(reservation.abastecimentoLitros) > 0
                    ? ` ou abastecimento (${reservation.abastecimentoLitros}L)`
                    : ''}
                  .
                </p>
              </div>
            </div>
          )}

          <p className="text-slate-600 leading-relaxed">
            {reservation.status !== 'cancelado' ? (
              <>
                Escolha <b>Cancelar saída</b> para manter o histórico em Canceladas
                {canPermanentDelete ? (
                  <>
                    {' '}
                    ou <b>Excluir definitivamente</b> para remover completamente da fila e do banco de dados.
                  </>
                ) : (
                  '.'
                )}
              </>
            ) : (
              'Este registro já está cancelado. Você pode excluí-lo definitivamente da fila.'
            )}
          </p>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(busyAction)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Voltar
            </button>

            {reservation.status !== 'cancelado' && (
              <button
                type="button"
                onClick={handleCancelClick}
                disabled={Boolean(busyAction)}
                className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{busyAction === 'cancel' ? 'Cancelando...' : 'Cancelar saída'}</span>
              </button>
            )}

            {canPermanentDelete && (
              <button
                type="button"
                onClick={handleDeleteClick}
                disabled={Boolean(busyAction)}
                className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {busyAction === 'delete' ? 'Excluindo...' : 'Excluir definitivamente'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
