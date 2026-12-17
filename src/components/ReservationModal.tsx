import React, { useState, useEffect, useMemo } from 'react';
import { clientDB, boatDB, reservationDB, syncWithRemote } from '../db';
import { createGoogleCalendarEvent, CalendarSyncResult } from '../googleCalendar';
import { Embarcacao, Cliente, Reserva } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import {
  getBoatOperationRules,
  evaluateAdminReservationWarnings,
  formatBoatRulesSummaryBadges
} from '../utils/boatRules';
import {
  X, Calendar, CalendarOff, Check, CheckCircle2, Wrench, AlertTriangle, ShieldAlert, Volume2
} from 'lucide-react';
import MonthlyCalendarGenerator from './MonthlyCalendarGenerator';
import { useMarinaClosedDates, MarinaClosedDate, formatClosedDateBR } from '../hooks/useMarinaClosedDates';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Badge,
  Input,
  Textarea,
  Label,
  Checkbox,
  Combobox,
  type ComboboxOption,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface ReservationModalProps {
  onClose: () => void;
  onSuccess: (message: string) => void;
}

function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

async function persistReservationCreate(
  payload: Omit<Reserva, 'id' | 'createdAt'>,
  options?: { bypassFinancialBlock?: boolean }
): Promise<Reserva> {
  if (typeof (reservationDB as any).createAsync === 'function') {
    return await reservationDB.createAsync(payload, options);
  }
  const newReservation: Reserva = {
    ...payload,
    statusMarina: payload.statusMarina || 'agendado',
    id: `res_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString()
  };
  const token = localStorage.getItem('admin_token') || localStorage.getItem('client_token');
  const res = await fetch('/api/db/save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({
      type: 'reservations',
      action: 'create',
      data: newReservation,
      ...(options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : {})
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Erro HTTP ${res.status} ao salvar reserva.`);
  }
  await syncWithRemote(true).catch(() => {});
  return (json?.reservation as Reserva) || newReservation;
}

async function persistReservationUpdate(
  id: string,
  updatedFields: Partial<Omit<Reserva, 'id' | 'createdAt'>>,
  options?: { bypassFinancialBlock?: boolean }
): Promise<Reserva> {
  if (typeof (reservationDB as any).updateAsync === 'function') {
    return await reservationDB.updateAsync(id, updatedFields, options);
  }
  const existing = reservationDB.getById(id);
  if (!existing) throw new Error('Reserva não encontrada.');
  const updated: Reserva = { ...existing, ...updatedFields };
  const token = localStorage.getItem('admin_token') || localStorage.getItem('client_token');
  const res = await fetch('/api/db/save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({
      type: 'reservations',
      action: 'update',
      data: updated,
      ...(options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : {})
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Erro HTTP ${res.status} ao atualizar reserva.`);
  }
  await syncWithRemote(true).catch(() => {});
  return (json?.reservation as Reserva) || updated;
}

export default function ReservationModal({ onClose, onSuccess }: ReservationModalProps) {
  const [boats] = useState<Embarcacao[]>(() => [...boatDB.getAll()].sort((a, b) => a.nome.localeCompare(b.nome)));
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [availableOwners, setAvailableOwners] = useState<Cliente[]>([]);
  const [selectedClientId, setSelectedClientId] = useState('');

  const [bookingType, setBookingType] = useState<'single' | 'distinct'>('single');
  const [distinctDates, setDistinctDates] = useState<string[]>([]);
  const [distinctInput, setDistinctInput] = useState(() => new Date().toISOString().split('T')[0]);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [data, setData] = useState(() => new Date().toISOString().split('T')[0]);
  const [observações, setObservações] = useState('');
  const [somTesteSaida, setSomTesteSaida] = useState<'ok' | 'nao_realizado'>('nao_realizado');
  const [somTesteRetorno, setSomTesteRetorno] = useState<'ok' | 'nao_realizado'>('nao_realizado');
  const [somRetirado, setSomRetirado] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmAdminException, setConfirmAdminException] = useState(false);
  const [showExceptionConfirmPrompt, setShowExceptionConfirmPrompt] = useState(false);

  const [whatsappStatus, setWhatsappStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  const getDatesInRange = (startStr: string, endStr: string): string[] => {
    const dates = [];
    const start = new Date(startStr + 'T12:00:00');
    const end = new Date(endStr + 'T12:00:00');

    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return [];

    const current = new Date(start);
    while (current <= end) {
      dates.push(current.toISOString().split('T')[0]);
      current.setDate(current.getDate() + 1);
    }
    return dates;
  };

  const [isSuccessState, setIsSuccessState] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [syncResult, setSyncResult] = useState<CalendarSyncResult | null>(null);

  useEffect(() => {
    if (selectedBoatId) {
      const boat = boats.find(b => b.id === selectedBoatId);
      if (boat) {
        const owners = boat.donos
          .map(id => clientDB.getById(id))
          .filter((c): c is Cliente => c !== undefined && c !== null)
          .sort((a, b) => a.nome.localeCompare(b.nome));
        setAvailableOwners(owners);
        setSelectedClientId('');
      } else {
        setAvailableOwners([]);
      }
    } else {
      setAvailableOwners([]);
    }
  }, [selectedBoatId, boats]);

  const boatOptions: ComboboxOption[] = useMemo(
    () =>
      boats.map(b => ({
        value: b.id,
        label: `${getBoatCode(b)} (${b.tipo === 'jet' ? 'Jet Ski' : 'Lancha'})`,
        sublabel: b.nome,
        keywords: `${b.nome} ${getBoatCode(b)} ${b.tipo === 'jet' ? 'jet ski' : 'lancha'}`,
        badge: b.emManutencao ? (
          <Badge variant="destructive" className="text-[9px] uppercase gap-0.5">
            <Wrench className="w-2.5 h-2.5" />
            Manutenção
          </Badge>
        ) : undefined,
      })),
    [boats]
  );

  const todayStrBrasilia = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  }, []);

  const selectedBoatObj = useMemo(
    () => boats.find(b => b.id === selectedBoatId) || null,
    [boats, selectedBoatId]
  );
  const boatRules = useMemo(() => getBoatOperationRules(selectedBoatObj), [selectedBoatObj]);
  const boatRuleBadges = useMemo(() => formatBoatRulesSummaryBadges(selectedBoatObj), [selectedBoatObj]);

  const targetDates = useMemo(() => {
    const raw =
      (bookingType as string) === 'range'
        ? getDatesInRange(startDate, endDate)
        : bookingType === 'distinct'
          ? distinctDates
          : [data];
    return raw.filter(d => d && !isNaN(new Date(d + 'T12:00:00').getTime()));
  }, [bookingType, startDate, endDate, distinctDates, data]);

  const { closedDates: marinaDatasFechadas, getClosedDate } = useMarinaClosedDates();

  const selectedClosedDates = useMemo(
    () => targetDates.map(d => getClosedDate(d)).filter((x): x is MarinaClosedDate => Boolean(x)),
    [targetDates, getClosedDate]
  );

  const activeBookings = (() => {
    if (!selectedClientId) return [];
    return reservationDB.getAll().filter(
      r => r.clienteId === selectedClientId &&
        r.embarcacaoId === selectedBoatId &&
        r.status !== 'cancelado' &&
        r.data >= todayStrBrasilia
    );
  })();

  const adminRuleEvaluation = useMemo(() => {
    if (!selectedBoatId || !selectedClientId || !selectedBoatObj) {
      return { hasWarnings: false, warnings: [], rulesSummary: '', rules: boatRules };
    }
    return evaluateAdminReservationWarnings({
      clientId: selectedClientId,
      embarcacaoId: selectedBoatId,
      datesToBook: targetDates,
      reservations: reservationDB.getAll(),
      boat: selectedBoatObj,
      todayStr: todayStrBrasilia
    });
  }, [selectedBoatId, selectedClientId, selectedBoatObj, targetDates, todayStrBrasilia, boatRules]);

  const hasAnyAdminWarning = adminRuleEvaluation.hasWarnings || selectedClosedDates.length > 0;

  useEffect(() => {
    setConfirmAdminException(false);
    setShowExceptionConfirmPrompt(false);
  }, [selectedBoatId, selectedClientId, bookingType, data, startDate, endDate, distinctDates]);

  const executeReservationSave = async (bypassExceptionCheck = false) => {
    setErrorMsg(null);

    if (!selectedBoatId) {
      setErrorMsg('Por favor, selecione uma embarcação.');
      return;
    }
    if (!selectedClientId) {
      setErrorMsg('Por favor, selecione um coproprietário.');
      return;
    }

    const boat = boats.find(b => b.id === selectedBoatId);
    const client = availableOwners.find(c => c.id === selectedClientId);

    if (!boat) {
      setErrorMsg('Embarcação inválida.');
      return;
    }
    if (!client) {
      setErrorMsg('Coproprietário inválido.');
      return;
    }

    if (client.status === 'inativo') {
      setErrorMsg('Não é possível criar reservas para um cliente com cadastro inativo. Reative o cadastro do cliente na tela de Clientes antes de prosseguir.');
      return;
    }

    const datesToBook = targetDates;

    if (datesToBook.length === 0) {
      setErrorMsg('Data ou período de datas inválido. Certifique-se de que a data final seja igual ou posterior à data inicial.');
      return;
    }

    const existingReservations = reservationDB.getAll();
    const overlappedDates: string[] = [];

    datesToBook.forEach(d => {
      const overlap = existingReservations.some(
        r => r.embarcacaoId === selectedBoatId &&
          r.data === d &&
          r.status?.toLowerCase() !== 'cancelado'
      );
      if (overlap) {
        const pDate = new Date(d + 'T12:00:00');
        const formatted = isNaN(pDate.getTime()) ? d : pDate.toLocaleDateString('pt-BR');
        overlappedDates.push(formatted);
      }
    });

    if (overlappedDates.length > 0) {
      setErrorMsg(`A embarcação "${boat.nome}" já possui agendamentos confirmados nas seguintes datas do período: ${overlappedDates.join(', ')}.`);
      return;
    }

    if (hasAnyAdminWarning && !confirmAdminException && !bypassExceptionCheck) {
      setShowExceptionConfirmPrompt(true);
      return;
    }

    const shortName = getFirstTwoNames(client.nome).toUpperCase();
    const computedTitle = `${getBoatCode(boat)} - ${shortName}`;

    setIsSubmitting(true);
    try {
      const createdList: Array<{ date: string; eventId: string; boatSynced: boolean; marinaSynced: boolean; isSimulated: boolean; boatCalId: string; marinaCalId: string }> = [];

      for (const d of datesToBook) {
        const isMarinaOnlyBoat = boat.empresas?.includes('MARINA') && !boat.empresas?.includes('VALE');
        const saved = await persistReservationCreate(
          {
            embarcacaoId: selectedBoatId,
            clienteId: selectedClientId,
            data: d,
            periodo: 'dia_inteiro',
            observações,
            status: 'agendado',
            statusMarina: 'agendado',
            origem: isMarinaOnlyBoat ? 'marina' : 'cota',
            somRetirado: false,
            somTesteSaida: 'nao_realizado',
            somTesteRetorno: 'nao_realizado'
          },
          { bypassFinancialBlock: true }
        );

        const result = await createGoogleCalendarEvent(boat, {
          ...client,
          nome: shortName
        }, {
          embarcacaoId: selectedBoatId,
          clienteId: selectedClientId,
          data: d,
          periodo: 'dia_inteiro',
          observações,
          status: 'agendado'
        });

        if (result.eventId) {
          await persistReservationUpdate(saved.id, { googleEventId: result.eventId }).catch((gUpdErr) => {
            console.warn('Google Calendar eventId link warning:', gUpdErr);
          });
        }

        createdList.push({
          date: d,
          eventId: result.eventId,
          boatSynced: result.boatCalendarSynced,
          marinaSynced: result.marinaCalendarSynced,
          isSimulated: result.isSimulated,
          boatCalId: result.boatCalendarId,
          marinaCalId: result.marinaCalendarId
        });
      }

      if (createdList.length > 0) {
        const first = createdList[0];
        const allBoatSynced = createdList.every(c => c.boatSynced);
        const allMarinaSynced = createdList.every(c => c.marinaSynced);
        setSyncResult({
          eventId: first.eventId,
          boatCalendarSynced: allBoatSynced,
          marinaCalendarSynced: allMarinaSynced,
          isSimulated: first.isSimulated,
          boatCalendarId: first.boatCalId,
          marinaCalendarId: first.marinaCalId
        });
      }

      const formattedDates = datesToBook.map(d => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR')).join(', ');
      setSuccessMsg(`Reserva efetuada e gravada com sucesso!\nDatas agendadas: ${formattedDates}\nIdentificação: ${computedTitle}`);
      setIsSuccessState(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao realizar o agendamento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeReservationSave(false);
  };

  const handleFinish = () => {
    onSuccess(successMsg);
    onClose();
  };

  const handleWhatsAppExport = async (base64: string, boat: Embarcacao) => {
    setWhatsappStatus('sending');
    try {
      const c = availableOwners.find(owner => owner.id === selectedClientId);
      const clientName = c ? getFirstTwoNames(c.nome) : 'Cliente Desconhecido';

      const datesToBook = (
        (bookingType as string) === 'range' ? getDatesInRange(startDate, endDate) :
          bookingType === 'distinct' ? distinctDates :
            [data]
      ).filter(d => d && !isNaN(new Date(d + 'T12:00:00').getTime()));
      const datesFormatted = datesToBook.length > 0
        ? datesToBook.map(d => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR')).join(', ')
        : 'Data Desconhecida';

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const portalUrl = (!origin || origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('tunnelmole'))
        ? 'https://mexicano.echo.dev.br/portal'
        : `${origin.replace(/\/$/, '')}/portal`;

      const res = await fetch('/api/whatsapp/send-calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Image: base64,
          groupId: boat.whatsappGroupId,
          boatName: boat.nome,
          clientName: clientName,
          dates: datesFormatted,
          portalUrl
        })
      });
      if (res.ok) {
        setWhatsappStatus('sent');
      } else {
        const errText = await res.text();
        console.error('WhatsApp export failed:', res.status, errText);
        setWhatsappStatus('error');
      }
    } catch (err) {
      console.error('WhatsApp export exception:', err);
      setWhatsappStatus('error');
    }
  };

  if (isSuccessState) {
    const b = boats.find(b => b.id === selectedBoatId);
    const c = availableOwners.find(owner => owner.id === selectedClientId);
    const modalClientName = c ? getFirstTwoNames(c.nome) : undefined;
    const modalDatesToBook = (
      (bookingType as string) === 'range' ? getDatesInRange(startDate, endDate) :
        bookingType === 'distinct' ? distinctDates :
          [data]
    ).filter(d => d && !isNaN(new Date(d + 'T12:00:00').getTime()));
    const modalDatesFormatted = modalDatesToBook.length > 0
      ? modalDatesToBook.map(d => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR')).join(', ')
      : undefined;

    return (
      <Dialog open onOpenChange={(open) => { if (!open) handleFinish(); }}>
        <DialogContent id="new-reservation-success-overlay" className="max-w-4xl max-h-[90dvh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b border-border bg-muted/40 shrink-0">
            <DialogTitle className="flex items-center gap-2.5 text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>Agendamento Realizado</span>
            </DialogTitle>
            <DialogDescription className="sr-only">
              Resumo da reserva criada e envio para calendário e WhatsApp.
            </DialogDescription>
          </DialogHeader>

          {/* Scrollable Content */}
          <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0 subtle-scrollbar">
            <div className="p-4 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 rounded-xl border border-emerald-500/25 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-foreground text-xs block">Gravado com Sucesso!</span>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-normal whitespace-pre-line">{successMsg}</p>
              </div>
            </div>

            {syncResult && (
              <div className="p-4 rounded-xl border border-border text-xs space-y-2.5 bg-muted/40">
                <span className="font-bold text-foreground block text-[10px] uppercase tracking-wider">
                  Sincronização com Google Agenda:
                </span>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div
                    className={cn(
                      'p-3 rounded-lg border flex items-center justify-between gap-2',
                      syncResult.isSimulated || syncResult.boatCalendarSynced
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                    )}
                  >
                    <div>
                      <p className="font-semibold text-xs text-foreground">
                        Agenda da Embarcação {b ? `(${getBoatCode(b)})` : ''}
                      </p>
                      <p className="text-[10px] opacity-80 font-mono mt-0.5">ID: {syncResult.boatCalendarId || 'MXX'}</p>
                    </div>
                    <Badge
                      variant={syncResult.isSimulated || syncResult.boatCalendarSynced ? 'success' : 'destructive'}
                      className="text-[10px] uppercase shrink-0"
                    >
                      {syncResult.isSimulated || syncResult.boatCalendarSynced ? 'Sincronizado' : 'RESERVA LOCAL'}
                    </Badge>
                  </div>

                  <div
                    className={cn(
                      'p-3 rounded-lg border flex items-center justify-between gap-2',
                      syncResult.isSimulated || syncResult.marinaCalendarSynced
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                    )}
                  >
                    <div>
                      <p className="font-semibold text-xs text-foreground">Agenda Geral da Marina</p>
                      <p className="text-[10px] opacity-80 font-mono mt-0.5">ID: {syncResult.marinaCalendarId || 'marina'}</p>
                    </div>
                    <Badge
                      variant={syncResult.isSimulated || syncResult.marinaCalendarSynced ? 'success' : 'destructive'}
                      className="text-[10px] uppercase shrink-0"
                    >
                      {syncResult.isSimulated || syncResult.marinaCalendarSynced ? 'Sincronizado' : 'RESERVA LOCAL'}
                    </Badge>
                  </div>
                </div>

                {(!syncResult.boatCalendarSynced || !syncResult.marinaCalendarSynced) && !syncResult.isSimulated && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-900 dark:text-rose-200 text-[11px] leading-relaxed">
                    <span className="font-bold block">Por que não foi para a agenda principal?</span>
                    <p className="mt-1">
                      Dificuldade de autenticação real. Seu evento foi salvo localmente no banco para sua segurança.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* WhatsApp Integration status */}
            <div
              className={cn(
                'p-4 rounded-xl border text-sm flex flex-col md:flex-row items-center justify-between gap-4',
                !b?.whatsappGroupId
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                  : whatsappStatus === 'sent'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : whatsappStatus === 'error'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                      : 'bg-sky-500/10 border-sky-500/30 text-sky-800 dark:text-sky-300'
              )}
            >
              <div className="flex items-center gap-3">
                <Calendar className="w-5 h-5 shrink-0" />
                <span className="font-medium text-xs sm:text-sm">
                  {!b?.whatsappGroupId
                    ? 'Grupo de WhatsApp não configurado para esta embarcação.'
                    : whatsappStatus === 'idle'
                      ? 'Pronto para enviar o calendário atualizado para o grupo.'
                      : whatsappStatus === 'sending'
                        ? 'Enviando calendário para o grupo de WhatsApp...'
                        : whatsappStatus === 'sent'
                          ? 'Calendário mensal enviado com sucesso ao grupo!'
                          : 'Falha ao enviar o calendário. Tente novamente.'}
                </span>
              </div>

              {b?.whatsappGroupId && (
                <Button
                  type="button"
                  onClick={() => {
                    const canvas = document.querySelector('#reservation-success-calendar-container canvas') as HTMLCanvasElement;
                    if (canvas && b) {
                      setWhatsappStatus('idle');
                      handleWhatsAppExport(canvas.toDataURL('image/png'), b);
                    }
                  }}
                  disabled={whatsappStatus === 'sending'}
                  className={cn(
                    'text-xs uppercase tracking-wider font-bold shrink-0',
                    whatsappStatus === 'sent'
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-sky-600 hover:bg-sky-700 text-white'
                  )}
                >
                  {whatsappStatus === 'sending' ? 'Enviando...' : whatsappStatus === 'sent' ? 'Enviar Novamente' : 'Enviar para WhatsApp'}
                  {whatsappStatus === 'sent' && <CheckCircle2 className="w-4 h-4" />}
                </Button>
              )}
            </div>

            <div id="reservation-success-calendar-container" className="p-1 border border-border rounded-xl bg-muted/30">
              <MonthlyCalendarGenerator
                initialBoatId={selectedBoatId}
                initialDate={data}
                autoExport={false}
                marinaDatasFechadas={marinaDatasFechadas}
                clientName={modalClientName}
                reservationDates={modalDatesFormatted}
              />
            </div>
          </div>

          <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/40 shrink-0">
            <Button type="button" onClick={handleFinish}>
              Concluir e Voltar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent id="new-reservation-modal" className="max-w-md max-h-[90dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
          <DialogTitle className="text-lg">Agendar Nova Reserva</DialogTitle>
          <DialogDescription className="sr-only">
            Formulário para criar um novo agendamento de embarcação.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0 subtle-scrollbar">
            {errorMsg && (
              <div className="p-3 text-xs bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25 rounded-lg font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Boat Selection */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Embarcação *</Label>
              <Combobox
                options={boatOptions}
                value={selectedBoatId}
                onValueChange={(val) => setSelectedBoatId(val)}
                placeholder="-- Selecione a Embarcação --"
                searchPlaceholder="Pesquisar por nome ou tipo..."
                emptyText="Nenhuma embarcação correspondente"
                clearable
              />

              {selectedBoatObj && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant={boatRuleBadges.isCustom ? 'warning' : 'secondary'} className="text-[10px]">
                    {boatRuleBadges.activeLimitLabel}
                  </Badge>
                  <Badge variant={boatRuleBadges.isCustom ? 'warning' : 'secondary'} className="text-[10px]">
                    {boatRuleBadges.weekendRuleLabel}
                  </Badge>
                </div>
              )}
            </div>

            {/* Owner Filtered Selection */}
            <div className="space-y-1.5">
              <Label htmlFor="res-select-client" className="text-xs font-semibold">
                Coproprietário Solicitante *
              </Label>
              <Select
                value={selectedClientId || '__none__'}
                onValueChange={(val) => setSelectedClientId(val === '__none__' ? '' : val)}
                disabled={!selectedBoatId}
              >
                <SelectTrigger id="res-select-client">
                  <SelectValue
                    placeholder={
                      !selectedBoatId ? 'Selecione primeiro uma embarcação...' : '-- Escolha um dos Coproprietários --'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    {!selectedBoatId ? 'Selecione primeiro uma embarcação...' : '-- Escolha um dos Coproprietários --'}
                  </SelectItem>
                  {availableOwners.map(owner => {
                    const isInactive = owner.status === 'inativo';
                    return (
                      <SelectItem key={owner.id} value={owner.id} disabled={isInactive}>
                        {getFirstTwoNames(owner.nome).toUpperCase()} (Cota {owner.cota || 'N/A'})
                        {isInactive ? ' [CADASTRO INATIVO]' : ''}
                        {owner.statusFinanceiro === 'inadimplente' ? ' (INADIMPLENTE)' : ''}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>

              {selectedBoatId && boats.find(b => b.id === selectedBoatId)?.emManutencao && (
                <div className="mt-2 flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 p-2.5 rounded-lg text-amber-800 dark:text-amber-300 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold uppercase tracking-wider block text-[10px]">Aviso de Manutenção</span>
                    <span className="leading-tight">A embarcação selecionada encontra-se em manutenção.</span>
                  </div>
                </div>
              )}

              {selectedClientId && availableOwners.find(o => o.id === selectedClientId)?.status === 'inativo' && (
                <div className="mt-2 flex items-start gap-2 bg-muted border border-border p-2.5 rounded-lg text-foreground text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground" />
                  <div>
                    <span className="font-bold uppercase tracking-wider block text-[10px]">Cadastro Inativo</span>
                    <span className="leading-tight text-muted-foreground">
                      Este cliente está com o cadastro inativo e não pode realizar novas reservas. Reative-o na tela de Clientes.
                    </span>
                  </div>
                </div>
              )}

              {selectedClientId && availableOwners.find(o => o.id === selectedClientId)?.statusFinanceiro === 'inadimplente' && (
                <div className="mt-2 flex items-start gap-2 bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-lg text-rose-800 dark:text-rose-300 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold uppercase tracking-wider block text-[10px]">Aviso Financeiro</span>
                    <span className="leading-tight">
                      Cliente Inadimplente. {availableOwners.find(o => o.id === selectedClientId)?.observacoesFinanceiras}
                    </span>
                  </div>
                </div>
              )}

              {selectedClientId && activeBookings && (
                <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold">
                  <span className="text-muted-foreground">Agendamentos ativos (a vir):</span>
                  <Badge
                    variant={activeBookings.length >= boatRules.maxReservasAtivas ? 'destructive' : 'success'}
                    className="text-[10px]"
                  >
                    {activeBookings.length}/{boatRules.maxReservasAtivas} {activeBookings.length === 1 ? 'ativo' : 'ativos'}
                  </Badge>
                </div>
              )}

              {selectedBoatId && availableOwners.length === 0 && (
                <p className="text-[10px] text-destructive mt-1">
                  Este veículo não possui donos cadastrados. Cadastre-os na aba de Clientes.
                </p>
              )}
            </div>

            {/* Tipo de Reserva */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Tipo de Agendamento *</Label>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={bookingType === 'single' ? 'default' : 'outline'}
                  onClick={() => setBookingType('single')}
                >
                  Dia Único
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={(bookingType as string) === 'range' ? 'default' : 'outline'}
                  onClick={() => setBookingType('range' as any)}
                >
                  Período
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={bookingType === 'distinct' ? 'default' : 'outline'}
                  onClick={() => setBookingType('distinct')}
                >
                  Dias Distintos
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 animate-in fade-in duration-150">
              {bookingType === 'single' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="res-datepicker" className="text-xs font-semibold">Data da Reserva *</Label>
                  <Input
                    id="res-datepicker"
                    type="date"
                    value={data}
                    onChange={(e) => {
                      setData(e.target.value);
                      setStartDate(e.target.value);
                      setEndDate(e.target.value);
                    }}
                    required
                    className="h-10"
                  />
                </div>
              ) : (bookingType as string) === 'range' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="res-start-datepicker" className="text-xs font-semibold">Data de Início *</Label>
                    <Input
                      id="res-start-datepicker"
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        setData(e.target.value);
                      }}
                      required
                      className="h-10 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="res-end-datepicker" className="text-xs font-semibold">Data de Término *</Label>
                    <Input
                      id="res-end-datepicker"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                      className="h-10 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Adicionar Datas Específicas *</Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      type="date"
                      value={distinctInput}
                      onChange={(e) => setDistinctInput(e.target.value)}
                      className="flex-1 min-w-[160px] h-10"
                    />
                    <Button
                      type="button"
                      onClick={() => {
                        if (distinctInput && !distinctDates.includes(distinctInput)) {
                          setDistinctDates(prev => [...prev, distinctInput].sort());
                          setData(distinctInput);
                        }
                      }}
                      className="w-full sm:w-auto h-10 shrink-0"
                    >
                      Adicionar
                    </Button>
                  </div>
                  {distinctDates.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {distinctDates.map(d => (
                        <Badge key={d} variant="secondary" className="gap-1.5 py-1 px-2 text-xs">
                          <span>{new Date(d + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                          <button
                            type="button"
                            onClick={() => setDistinctDates(prev => prev.filter(x => x !== d))}
                            className="text-muted-foreground hover:text-destructive cursor-pointer"
                            aria-label="Remover data"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sound system control */}
            {selectedBoatObj?.temSom && (
              <div className="bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 rounded-xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="flex items-start gap-2.5">
                  <div className="p-1.5 bg-amber-100 dark:bg-amber-500/20 rounded-lg text-amber-700 dark:text-amber-300 shrink-0">
                    <Volume2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">Controle de Som Obrigatório</h4>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300/90 leading-normal">
                      A embarcação <span className="font-bold">{getBoatCode(selectedBoatObj)}</span> exige a remoção do equipamento de som quando não estiver em uso para fins de conservação e segurança.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <Label className="flex items-center gap-2 bg-card/70 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer">
                    <Checkbox
                      checked={somTesteSaida === 'ok'}
                      onCheckedChange={(checked) => setSomTesteSaida(checked === true ? 'ok' : 'nao_realizado')}
                    />
                    <span className="text-[11px] font-bold text-foreground leading-tight">Som OK na Saída</span>
                  </Label>

                  <Label className="flex items-center gap-2 bg-card/70 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer">
                    <Checkbox
                      checked={somTesteRetorno === 'ok'}
                      onCheckedChange={(checked) => setSomTesteRetorno(checked === true ? 'ok' : 'nao_realizado')}
                    />
                    <span className="text-[11px] font-bold text-foreground leading-tight">Som OK no Retorno</span>
                  </Label>
                </div>

                <Label
                  htmlFor="somRetiradoCheck"
                  className="flex items-center gap-2 bg-card/70 p-2.5 rounded-lg border border-amber-200/60 dark:border-amber-500/20 cursor-pointer"
                >
                  <Checkbox
                    id="somRetiradoCheck"
                    checked={somRetirado}
                    onCheckedChange={(checked) => setSomRetirado(checked === true)}
                  />
                  <span className="text-[11px] font-semibold text-foreground leading-tight">
                    Confirmar acoplamento de som para esta saída (Equipamento liberado e testado pelo cotista)
                  </span>
                </Label>
              </div>
            )}

            {/* Observations */}
            <div className="space-y-1.5">
              <Label htmlFor="res-observations" className="text-xs font-semibold">
                Observações da Saída / Marina
              </Label>
              <Textarea
                id="res-observations"
                placeholder="Ex: Marinheiro contratado, abastecimento prévio, etc."
                value={observações}
                onChange={(e) => setObservações(e.target.value)}
                rows={3}
                className="resize-none"
              />
            </div>

            {selectedClosedDates.length > 0 && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-900 dark:text-rose-200 space-y-1.5 animate-in fade-in duration-150">
                <div className="flex items-start gap-2">
                  <CalendarOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="text-xs font-extrabold uppercase tracking-wider block">
                      Marina Fechada na(s) Data(s) Selecionada(s)
                    </span>
                    <ul className="space-y-0.5 text-[11px] list-disc pl-4">
                      {selectedClosedDates.map(item => (
                        <li key={item.data}>
                          <strong>{formatClosedDateBR(item.data)}</strong>
                          {item.motivo ? ` — ${item.motivo}` : ' — Fechamento programado'}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {adminRuleEvaluation.hasWarnings && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-950 dark:text-amber-200 space-y-2 animate-in fade-in duration-150">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="text-xs font-extrabold uppercase tracking-wider block">
                      Aviso de Exceção às Regras ({selectedBoatObj ? getBoatCode(selectedBoatObj) : 'Embarcação'})
                    </span>
                    <ul className="space-y-1 text-[11px] leading-snug list-disc pl-4">
                      {adminRuleEvaluation.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                    <p className="text-[10px] opacity-85 font-medium pt-0.5">
                      No Portal do Cliente esta operação é bloqueada, mas o Administrador pode abrir exceção mediante confirmação.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-muted/50 p-3 rounded-lg border border-border text-[11px] text-muted-foreground leading-relaxed">
              <span className="font-bold text-foreground block">Sincronização Integrada:</span>
              O agendamento será automaticamente sincronizado no calendário do Google Calendar e registrado na planilha mensal da embarcação.
            </div>
          </div>

          {showExceptionConfirmPrompt && hasAnyAdminWarning ? (
            <div className="p-5 pt-4 border-t border-rose-500/30 bg-rose-500/10 space-y-3 shrink-0 animate-in fade-in duration-150">
              <div className="flex items-start gap-2.5 text-rose-900 dark:text-rose-200">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider">
                    Confirmar Agendamento em Exceção?
                  </h4>
                  <p className="text-[11px] mt-0.5 leading-relaxed opacity-90">
                    {selectedClosedDates.length > 0 && !adminRuleEvaluation.hasWarnings
                      ? 'A marina está programada para estar fechada na(s) data(s) selecionada(s). Confirme que está ciente para prosseguir.'
                      : selectedClosedDates.length > 0 && adminRuleEvaluation.hasWarnings
                        ? 'Esta reserva excede as regras da embarcação e cai em data(s) de marina fechada. Confirme que está ciente para prosseguir.'
                        : 'Você está prestes a criar uma reserva que excede as regras configuradas para esta embarcação. Confirme que está ciente para prosseguir.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowExceptionConfirmPrompt(false)}
                  disabled={isSubmitting}
                  className="flex-1 text-xs font-bold"
                >
                  Revisar / Voltar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setConfirmAdminException(true);
                    executeReservationSave(true);
                  }}
                  disabled={isSubmitting}
                  className="flex-1 text-xs font-extrabold"
                >
                  {isSubmitting ? 'Salvando Exceção...' : 'Estou Ciente, Confirmar Exceção'}
                </Button>
              </div>
            </div>
          ) : (
            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2.5 p-4 sm:px-6 border-t border-border bg-muted/40 shrink-0">
              <Button
                id="btn-cancel-res"
                type="button"
                variant="outline"
                onClick={onClose}
                className="flex-1"
              >
                Cancelar
              </Button>
              <Button
                id="btn-submit-res"
                type="submit"
                disabled={isSubmitting}
                className={cn(
                  'flex-1 font-bold',
                  hasAnyAdminWarning && 'bg-amber-600 hover:bg-amber-700 text-white'
                )}
              >
                {isSubmitting ? (
                  'Reservando...'
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{hasAnyAdminWarning ? 'Solicitar Exceção e Salvar' : 'Salvar Reserva'}</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
