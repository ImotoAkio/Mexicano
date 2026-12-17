import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Trash2 } from 'lucide-react';
import { getReservationStage } from '../utils/pierForecastUtils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Badge,
} from '@/components/ui';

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
    <Dialog
      open={isOpen && Boolean(reservation)}
      onOpenChange={(open) => {
        if (!open && !busyAction) onClose();
      }}
    >
      <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 pr-6">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-sm">Remover ou Cancelar da Fila</DialogTitle>
              <DialogDescription className="text-xs truncate">
                {boatTitle} · {clientTitle}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-muted/50 border border-border space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Embarcação</span>
              <span className="font-bold text-foreground">{boatTitle}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Cliente / Comandante</span>
              <span className="font-semibold text-foreground">{clientTitle}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Data e previsão</span>
              <span className="font-mono font-medium text-foreground">
                {formattedDate || 'Hoje'}
                {reservation.previsaoSaida ? ` · ${reservation.previsaoSaida}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Estágio atual</span>
              <Badge variant="secondary" className="text-[11px]">{stageLabel}</Badge>
            </div>
          </div>

          {hasOperationalRecords && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">Atenção: já existem registros operacionais</p>
                <p className="text-[11px] opacity-90">
                  Esta movimentação já possui registro de píer/navegação
                  {Number(reservation.abastecimentoLitros) > 0
                    ? ` ou abastecimento (${reservation.abastecimentoLitros}L)`
                    : ''}
                  .
                </p>
              </div>
            </div>
          )}

          <p className="text-muted-foreground leading-relaxed">
            {reservation.status !== 'cancelado' ? (
              <>
                Escolha <strong className="text-foreground">Cancelar saída</strong> para manter o histórico em Canceladas
                {canPermanentDelete ? (
                  <>
                    {' '}
                    ou <strong className="text-foreground">Excluir definitivamente</strong> para remover completamente da fila e do banco de dados.
                  </>
                ) : (
                  '.'
                )}
              </>
            ) : (
              'Este registro já está cancelado. Você pode excluí-lo definitivamente da fila.'
            )}
          </p>
        </div>

        <DialogFooter className="px-5 py-3.5 border-t border-border bg-muted/40 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={Boolean(busyAction)}
          >
            Voltar
          </Button>

          {reservation.status !== 'cancelado' && (
            <Button
              type="button"
              size="sm"
              onClick={handleCancelClick}
              disabled={Boolean(busyAction)}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>{busyAction === 'cancel' ? 'Cancelando...' : 'Cancelar saída'}</span>
            </Button>
          )}

          {canPermanentDelete && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleDeleteClick}
              disabled={Boolean(busyAction)}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {busyAction === 'delete' ? 'Excluindo...' : 'Excluir definitivamente'}
              </span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
