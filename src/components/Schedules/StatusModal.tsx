import React, { useState, useEffect } from 'react';
import { Reserva } from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import { boatDB, clientDB, reservationDB } from '../../db';
import { updateGoogleCalendarEvent } from '../../googleCalendar';
import { generateAvisoSaidaPDF } from '../../utils/pdfGenerator';
import { ClipboardList, RefreshCw, Volume2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Textarea,
  Label,
  Checkbox,
  Badge,
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface StatusModalProps {
  isOpen: boolean;
  reserva: Reserva | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onUpdateCompleted: () => void;
}

const getLocalDateStr = (d: Date = new Date()) => {
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
};

export default function StatusModal({
  isOpen,
  reserva,
  onClose,
  onSuccess,
  onError,
  onUpdateCompleted
}: StatusModalProps) {
  const [statusVal, setStatusVal] = useState<'Agendado' | 'Confirmado' | 'Cancelado'>('Agendado');
  const [destino, setDestino] = useState('Iate Club - Rodeadouro');
  const [horaSaida, setHoraSaida] = useState('11:30');
  const [horaChegada, setHoraChegada] = useState('17:28');
  const [pessoasABordo, setPessoasABordo] = useState('02');
  const [numObs, setNumObs] = useState('');

  const [somTesteSaida, setSomTesteSaida] = useState<'ok' | 'defeito' | 'nao_realizado'>('nao_realizado');
  const [somTesteRetorno, setSomTesteRetorno] = useState<'ok' | 'defeito' | 'nao_realizado'>('nao_realizado');
  const [somRetirado, setSomRetirado] = useState<boolean>(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  useEffect(() => {
    if (reserva && isOpen) {
      const cleanStatus = reserva.status === 'confirmado' ? 'Confirmado' : reserva.status === 'cancelado' ? 'Cancelado' : 'Agendado';
      setStatusVal(cleanStatus);

      setDestino(reserva.destino || 'Iate Club - Rodeadouro');
      setHoraSaida(reserva.previsaoSaida || '11:30');
      setHoraChegada(reserva.previsaoChegada || '17:28');
      setPessoasABordo(String(reserva.pessoasABordo || '02'));

      setNumObs(reserva.observações || '');
      setSomRetirado(!!reserva.somRetirado);
      setSomTesteSaida((reserva.somTesteSaida as any) || 'nao_realizado');
      setSomTesteRetorno((reserva.somTesteRetorno as any) || 'nao_realizado');
    }
  }, [reserva, isOpen]);

  if (!isOpen || !reserva) return null;

  const boatObj = boatDB.getById(reserva.embarcacaoId);

  const handleUpdateEventStatus = async () => {
    if (statusVal === 'Confirmado') {
      if (!destino || !horaSaida || !horaChegada || !pessoasABordo) {
        onError('Para confirmar a reserva, preencha todos os dados de saída obrigatórios.');
        return;
      }
    }

    setIsUpdatingStatus(true);
    try {
      const boat = boatDB.getById(reserva.embarcacaoId);
      const client = clientDB.getById(reserva.clienteId);
      const boatCode = boat ? (boat.numero ? `M${boat.numero}` : boat.nome.split(' ')[0]) : 'M00';
      let ownerName = client ? client.nome : 'Desconhecido';
      if (!client && reserva.observações?.includes('[NOME_RECUPERADO:')) {
        const match = reserva.observações.match(/\[NOME_RECUPERADO:(.*?)\]/);
        if (match) ownerName = match[1].trim();
      }

      const baseTitle = `${boatCode} - ${ownerName}`;
      const finalTitle = statusVal === 'Cancelado' ? `${baseTitle} (CANCELADO)` : baseTitle;

      const lines: string[] = [];
      lines.push('Reservado via Reservas Náuticas');
      lines.push(`Status: ${statusVal}`);

      if (statusVal === 'Confirmado') {
        lines.push(`Destino: ${destino}`);
        lines.push(`Previsão de Saída: ${horaSaida}`);
        lines.push(`Previsão de Chegada: ${horaChegada}`);
        lines.push(`Pessoas a bordo: ${pessoasABordo}`);
      }

      if (boat) lines.push(`Embarcação: ${getBoatCode(boat)}`);
      if (client) lines.push(`Proprietário: ${client.nome}`);
      if (client?.telefone) lines.push(`Contato: ${client.telefone}`);
      lines.push(`Período: ${reserva.periodo === 'dia_inteiro' ? 'Dia Inteiro' : reserva.periodo === 'manha' ? 'Manhã' : 'Tarde'}`);

      const finalObs = numObs.trim() || reserva.observações || 'Nenhuma';
      lines.push(`Obs: ${finalObs}`);

      const finalDescription = lines.join('\n');

      const mappedStatus = statusVal === 'Cancelado' ? 'cancelado' : statusVal === 'Confirmado' ? 'confirmado' : 'agendado';
      reservationDB.update(reserva.id, {
        status: mappedStatus,
        observações: finalObs,
        somRetirado,
        somTesteSaida,
        somTesteRetorno,
        previsaoSaida: horaSaida || reserva.previsaoSaida,
        previsaoChegada: horaChegada || reserva.previsaoChegada,
        destino: destino || reserva.destino,
        pessoasABordo: pessoasABordo || reserva.pessoasABordo,
        statusMarina: statusVal === 'Confirmado' ? 'agendado' : (reserva.statusMarina || 'agendado')
      });

      let success = true;
      if (reserva.googleEventId && !reserva.googleEventId.startsWith('g_sim_')) {
        success = await updateGoogleCalendarEvent(reserva.googleEventId, boatCode, {
          summary: finalTitle,
          description: finalDescription
        });
      }

      if (success) {
        if (boat?.temSom) {
          try {
            const dataToSave = {
              id: `som_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
              reservaId: reserva.id,
              embarcacaoId: boatCode,
              clienteId: client?.id || 'N/A',
              data: getLocalDateStr(),
              somRetirado,
              somTesteSaida,
              somTesteRetorno,
              observacoes: finalObs,
              createdAt: new Date().toISOString()
            };
            const { fetchWithAuth } = await import('../../utils/apiAuth');

            await fetchWithAuth('/api/db/save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ type: 'controles_som', action: 'upsert', data: dataToSave })
            });
          } catch (e) { console.error('Failed to save to ControlesSom db', e); }
        }

        onSuccess(`Status atualizado para "${statusVal}" com sucesso!`);
      } else {
        onError('Atualizado localmente, mas não foi possível sincronizar a alteração no Google Calendar.');
      }

      if (statusVal === 'Confirmado') {
        try {
          const boatType = boat ? (boat.tipo === 'jet' ? 'Jetski' : 'Lancha') : 'Lancha';
          let finalDate = reserva.data;
          if (finalDate.includes('-')) {
            const p = finalDate.split('-');
            finalDate = `${p[2]} / ${p[1]} / ${p[0]}`;
          }

          await generateAvisoSaidaPDF({
            data: finalDate,
            nome: ownerName,
            tipo: boatType,
            nomeEmbarcacao: boatCode,
            pessoasABordo: pessoasABordo || '02',
            destino: destino || 'Iate Club - Rodeadouro',
            previsaoSaida: horaSaida || '11:30',
            previsaoChegada: horaChegada || '17:28',
            observacao: numObs.trim() || 'Nenhuma'
          });

          try {
            const textToCopy = `CONFIRMADO - ${boatCode} - ${ownerName.toUpperCase()}    |  Saída: ${horaSaida || '11:30'}`;
            await navigator.clipboard.writeText(textToCopy);
          } catch (err) {
            console.error('Erro ao copiar para clipboard:', err);
          }

          onSuccess('Documento "Aviso de Saída" gerado e pronto para impressão!');
        } catch (pdfErr) {
          console.error('Erro ao gerar PDF ao confirmar:', pdfErr);
        }
      }

      onUpdateCompleted();
      onClose();
    } catch (err: any) {
      console.error(err);
      onError(err.message || 'Erro ao atualizar status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <Dialog open={isOpen && Boolean(reserva)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[92dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="bg-amber-500/10 px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <ClipboardList className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Atualizar Status</span>
          </DialogTitle>
          <DialogDescription className="text-xs truncate">
            Edite as condições e o fluxo do agendamento atual.
          </DialogDescription>
        </DialogHeader>

        {/* Form Body content scrollable */}
        <div className="p-5 overflow-y-auto subtle-scrollbar space-y-5 flex-1 min-h-0">
          {/* Status buttons selector */}
          <div className="space-y-2">
            <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
              Status da Reserva
            </Label>
            <div className="grid grid-cols-3 gap-2">
              {(['Agendado', 'Confirmado', 'Cancelado'] as const).map((st) => {
                const isSelected = statusVal === st;
                return (
                  <Button
                    key={st}
                    type="button"
                    variant="outline"
                    onClick={() => setStatusVal(st)}
                    className={cn(
                      'h-auto py-2 px-2 flex flex-col items-center justify-center gap-1 text-xs font-semibold',
                      isSelected && st === 'Confirmado' &&
                        'border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500 hover:bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300',
                      isSelected && st === 'Cancelado' &&
                        'border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-500 hover:bg-rose-50 dark:bg-rose-500/15 dark:text-rose-300',
                      isSelected && st === 'Agendado' &&
                        'border-primary bg-primary text-primary-foreground ring-1 ring-primary hover:bg-primary/90'
                    )}
                  >
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        !isSelected && 'bg-transparent',
                        isSelected && st === 'Confirmado' && 'bg-emerald-500',
                        isSelected && st === 'Cancelado' && 'bg-rose-500',
                        isSelected && st === 'Agendado' && 'bg-primary-foreground'
                      )}
                    />
                    <span>{st}</span>
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Confirmed Specific Information */}
          {statusVal === 'Confirmado' && (
            <div className="bg-amber-500/5 rounded-xl border border-amber-500/25 p-3.5 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex flex-wrap items-center gap-1.5 pb-1.5 border-b border-amber-500/20">
                <Badge variant="warning" className="text-[9px] uppercase tracking-widest font-mono">
                  Dados de Saída
                </Badge>
                <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                  Requeridos para a Marinha e Seguradora
                </span>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
                  Destino (Plano de Navegação)
                </Label>
                <Input
                  type="text"
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                  className="h-8 text-xs"
                  placeholder="Ex: Iate Club - Rodeadouro"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
                    Hora Saída
                  </Label>
                  <Input
                    type="time"
                    value={horaSaida}
                    onChange={(e) => setHoraSaida(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
                    Hora Chegada
                  </Label>
                  <Input
                    type="time"
                    value={horaChegada}
                    onChange={(e) => setHoraChegada(e.target.value)}
                    className="h-8 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
                    A Bordo
                  </Label>
                  <Input
                    type="text"
                    value={pessoasABordo}
                    onChange={(e) => setPessoasABordo(e.target.value)}
                    className="h-8 text-xs"
                    placeholder="Ex: 02"
                    required
                  />
                </div>
              </div>
            </div>
          )}

          {boatObj?.temSom && (
            <div className="bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 rounded-xl p-3.5 space-y-3 animate-in fade-in duration-150">
              <div className="flex items-start gap-2.5 shrink-0">
                <div className="p-1.5 bg-amber-100 dark:bg-amber-500/20 rounded-lg text-amber-800 dark:text-amber-300">
                  <Volume2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">Controle de Som Mandatório</h4>
                  <p className="text-[10px] text-amber-700 dark:text-amber-300/90 font-medium mt-0.5">
                    Controlar acoplamento e testes antes de ir (saída) e no retorno.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <Label className="flex items-center gap-2.5 bg-card/80 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer">
                  <Checkbox
                    checked={somTesteSaida === 'ok'}
                    onCheckedChange={(checked) => setSomTesteSaida(checked === true ? 'ok' : 'nao_realizado')}
                  />
                  <span className="text-[11px] font-bold text-foreground leading-tight">
                    Som verificado e está OK na Saída
                  </span>
                </Label>

                <Label className="flex items-center gap-2.5 bg-card/80 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer">
                  <Checkbox
                    checked={somTesteRetorno === 'ok'}
                    onCheckedChange={(checked) => setSomTesteRetorno(checked === true ? 'ok' : 'nao_realizado')}
                  />
                  <span className="text-[11px] font-bold text-foreground leading-tight">
                    Som verificado e está OK no Retorno
                  </span>
                </Label>

                <Label
                  htmlFor="somRetiradoCheckModal"
                  className="flex items-center gap-2.5 bg-card/80 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer"
                >
                  <Checkbox
                    id="somRetiradoCheckModal"
                    checked={somRetirado}
                    onCheckedChange={(checked) => setSomRetirado(checked === true)}
                  />
                  <span className="text-[11px] font-semibold text-foreground leading-tight">
                    Confirmar acoplamento de som (Equipamento liberado e testado pelo marinheiro)
                  </span>
                </Label>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
              Observação / Notas
            </Label>
            <Textarea
              value={numObs}
              onChange={(e) => setNumObs(e.target.value)}
              className="text-xs min-h-[56px]"
              placeholder="Ex: Nenhuma ou observações sobre manutenção, convidados etc."
            />
          </div>
        </div>

        <DialogFooter className="bg-muted/40 px-5 py-3 border-t border-border flex flex-row gap-2 shrink-0 sm:justify-between">
          <Button type="button" variant="outline" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={isUpdatingStatus}
            onClick={handleUpdateEventStatus}
            className="flex-1 bg-amber-600 hover:bg-amber-700 text-white"
          >
            {isUpdatingStatus ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Salvando...</span>
              </>
            ) : (
              <span>Salvar Status</span>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
