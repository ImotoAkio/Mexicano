import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  CheckCircle2,
  Clock,
  Compass,
  Droplets,
  Edit3,
  GripVertical,
  MapPin,
  Package,
  Ship,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import { JetSkiIcon } from './icons/JetSkiIcon';
import { getBoatCode } from '../utils/boatUtils';
import { analyzeReservaAcessorios } from '../utils/acessoriosUtils';
import {
  DayForecastSummary,
  ForecastBadgeTone,
  ReservationTimingInfo,
  shiftHHMM
} from '../utils/pierForecastUtils';
import type { ReservationFinancialStatus } from '../utils/marinaFinancialStatus';
import { FinancialStatusBadge } from './shared/FinancialStatusBadge';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from './ui';

interface MarinaFilaSequenciaViewProps {
  agendados: any[];
  noPier: any[];
  navegando: any[];
  retornaram: any[];
  forecastPlan: DayForecastSummary;
  canReorder: boolean;
  reorderBlockedReason?: string;
  isReordering: boolean;
  getEmbarcacao: (id: string) => any;
  getCliente: (id: string) => any;
  formatDisplayName: (name: string) => string;
  hasFuelPrepRequest: (r: any) => boolean;
  isReservationConfirmed: (r: any) => boolean;
  onSyncOrderByForecast: () => void;
  onMoveItem: (reservaId: string, direction: 'up' | 'down' | 'top') => void;
  onDropReorder: (draggedId: string, targetId: string) => void;
  onOpenQuickPrevisao: (reserva: any) => void;
  onShiftPrevisao: (reserva: any, deltaMinutes: number) => Promise<void>;
  onOpenDetails: (reserva: any) => void;
  onOpenPlano: (reserva: any) => void;
  onEditPlano?: (reserva: any) => void;
  onRemoveReserva?: (reserva: any) => void;
  onOpenConfirmModal: (reserva: any) => void;
  onBaixarBarco: (reserva: any) => void;
  onMarcarSaida: (reserva: any) => void;
  onOpenChegadaFuel: (reserva: any) => void;
  onSubirBarco: (reserva: any) => void;
  getFinancialStatus?: (reserva: any) => ReservationFinancialStatus;
  onBlockedLaunchClick?: (reserva: any, finStatus: ReservationFinancialStatus) => void;
}

function getToneClasses(tone: ForecastBadgeTone): string {
  switch (tone) {
    case 'rose':
      return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/35 dark:text-rose-200 dark:border-rose-800/60';
    case 'amber':
      return 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60';
    case 'orange':
      return 'bg-orange-50 text-orange-900 border-orange-200 dark:bg-orange-950/35 dark:text-orange-200 dark:border-orange-800/60';
    case 'sky':
      return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800/60';
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export default function MarinaFilaSequenciaView({
  agendados,
  noPier,
  navegando,
  retornaram,
  forecastPlan,
  canReorder,
  reorderBlockedReason,
  isReordering,
  getEmbarcacao,
  getCliente,
  formatDisplayName,
  hasFuelPrepRequest,
  isReservationConfirmed,
  onSyncOrderByForecast,
  onMoveItem,
  onDropReorder,
  onOpenQuickPrevisao,
  onShiftPrevisao,
  onOpenDetails,
  onOpenPlano,
  onEditPlano,
  onRemoveReserva,
  onOpenConfirmModal,
  onBaixarBarco,
  onMarcarSaida,
  onOpenChegadaFuel,
  onSubirBarco,
  getFinancialStatus,
  onBlockedLaunchClick
}: MarinaFilaSequenciaViewProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [shiftingId, setShiftingId] = useState<string | null>(null);
  const [waterStage, setWaterStage] = useState<'nopier' | 'navegando' | 'retornaram'>(() => {
    if (noPier.length > 0) return 'nopier';
    if (navegando.length > 0) return 'navegando';
    return 'retornaram';
  });

  const waterItems =
    waterStage === 'nopier' ? noPier : waterStage === 'navegando' ? navegando : retornaram;
  const totalOnWater = noPier.length + navegando.length + retornaram.length;

  const handleQuickShift = async (e: React.MouseEvent, reserva: any, delta: number) => {
    e.stopPropagation();
    if (shiftingId === reserva.id) return;
    setShiftingId(reserva.id);
    try {
      await onShiftPrevisao(reserva, delta);
    } finally {
      setShiftingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. CABEÇALHO DA SEQUÊNCIA DE DESCIDAS */}
      <Card className="bg-card border-border p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Sequência de Descidas do Trator
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                {agendados.length}{' '}
                {agendados.length === 1 ? 'embarcação aguardando' : 'embarcações aguardando'}
                {forecastPlan.queueClearTimeLabel && (
                  <>
                    {' '}
                    · Fila termina est.{' '}
                    <span className="font-mono font-medium text-foreground">
                      ~{forecastPlan.queueClearTimeLabel}
                    </span>
                  </>
                )}
              </p>
            </div>

            {forecastPlan.peakWindows.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {forecastPlan.peakWindows.map((win) => (
                  <Badge
                    key={win.hour}
                    variant="outline"
                    className={`gap-1 px-2 py-0.5 text-[11px] font-mono tabular-nums ${
                      win.isCongested
                        ? 'bg-orange-50 border-orange-200 text-orange-900 dark:bg-orange-950/35 dark:border-orange-800/60 dark:text-orange-200 font-medium'
                        : 'bg-muted/50 border-border text-muted-foreground'
                    }`}
                    title={`Previsões na faixa de ${win.label}: ${win.count} barcos (~${win.totalMinutes} min de rampa)`}
                  >
                    <span>{win.label}:</span>
                    <span>{win.count}</span>
                    {win.isCongested && <span className="font-sans text-[10px]">· gargalo</span>}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {!canReorder && reorderBlockedReason && (
              <Badge variant="secondary" className="text-[11px] font-normal px-2.5 py-1">
                {reorderBlockedReason}
              </Badge>
            )}
            <Button
              type="button"
              size="sm"
              variant={forecastPlan.inversionCount > 0 ? 'default' : 'outline'}
              onClick={onSyncOrderByForecast}
              disabled={isReordering || agendados.length < 2}
              className="gap-1.5"
              title="Reordena a fila do trator cronologicamente pela previsão de saída"
            >
              <Sparkles
                className={`w-3.5 h-3.5 ${
                  forecastPlan.inversionCount > 0 ? 'text-[#B69D74]' : 'text-muted-foreground'
                }`}
              />
              <span>
                {forecastPlan.inversionCount > 0
                  ? `Sincronizar fila por previsão (${forecastPlan.inversionCount})`
                  : 'Alinhada por previsão'}
              </span>
            </Button>
          </div>
        </div>

        {/* Lista / Tabela Operacional de Descidas */}
        {agendados.length === 0 ? (
          <EmptyState
            icon={<Ship />}
            title="Nenhuma embarcação aguardando descida"
            description="Ajuste os filtros atuais ou adicione uma nova embarcação à fila do píer."
            className="border border-dashed border-border rounded-xl bg-muted/30 py-10"
          />
        ) : (
          <div className="overflow-x-auto border border-border rounded-xl">
            <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow className="bg-muted/60 hover:bg-muted/60 border-b border-border text-[11px]">
                  <TableHead className="py-2.5 px-3 w-[124px]">Fila</TableHead>
                  <TableHead className="py-2.5 px-3 w-[160px]">Previsão / Est.</TableHead>
                  <TableHead className="py-2.5 px-3 w-[170px]">Situação</TableHead>
                  <TableHead className="py-2.5 px-3">Embarcação e Cliente</TableHead>
                  <TableHead className="py-2.5 px-3 w-[180px]">Preparo</TableHead>
                  <TableHead className="py-2.5 px-3 text-right w-[220px]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {agendados.map((reserva, idx) => {
                  const barco = getEmbarcacao(reserva.embarcacaoId);
                  const cliente = getCliente(reserva.clienteId);
                  const boatTitle = barco
                    ? getBoatCode(barco)
                    : reserva.modeloAvulso || reserva.barcoNome || reserva.embarcacaoNome || 'Embarcação';
                  const clientTitle = formatDisplayName(
                    cliente?.nome || reserva.nomeAvulso || reserva.clienteNome || 'Cliente'
                  );
                  const vaga = barco?.vaga || reserva.embarcacaoVaga;
                  const rawTipo = (barco?.tipo || reserva.tipoAvulso || reserva.embarcacaoTipo || '').toLowerCase();
                  const isJet = rawTipo === 'jet' || boatTitle.toLowerCase().includes('jet');
                  const confirmed = isReservationConfirmed(reserva);
                  const needsFuelPrep = hasFuelPrepRequest(reserva);
                  const acInfo = analyzeReservaAcessorios(reserva, cliente, barco);
                  const posFila = Number(reserva.posicaoFila) || 0;
                  const timing: ReservationTimingInfo | undefined = forecastPlan.timingById.get(
                    reserva.id
                  );
                  const finStatus = getFinancialStatus?.(reserva);

                  const isDraggedOver = dragOverId === reserva.id && draggingId !== reserva.id;
                  const rowTint =
                    timing?.urgency === 'atrasado'
                      ? 'bg-rose-50/50 hover:bg-rose-50/80 dark:bg-rose-950/20 dark:hover:bg-rose-950/35'
                      : timing?.urgency === 'descer_agora'
                      ? 'bg-amber-50/45 hover:bg-amber-50/75 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                      : 'bg-card hover:bg-muted/40';

                  return (
                    <TableRow
                      key={reserva.id}
                      draggable={canReorder && !isReordering}
                      onDragStart={(e) => {
                        if (!canReorder || isReordering) {
                          e.preventDefault();
                          return;
                        }
                        setDraggingId(reserva.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', reserva.id);
                      }}
                      onDragOver={(e) => {
                        if (!canReorder || !draggingId) return;
                        e.preventDefault();
                        if (dragOverId !== reserva.id) setDragOverId(reserva.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverId === reserva.id) setDragOverId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const sourceId = draggingId || e.dataTransfer.getData('text/plain');
                        setDraggingId(null);
                        setDragOverId(null);
                        if (canReorder && sourceId && sourceId !== reserva.id) {
                          onDropReorder(sourceId, reserva.id);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverId(null);
                      }}
                      onClick={() => onOpenDetails(reserva)}
                      className={`transition-colors cursor-pointer ${rowTint} ${
                        isDraggedOver ? 'ring-2 ring-inset ring-primary/40 bg-muted/60' : ''
                      }`}
                    >
                      {/* Col 1: Posição + Controles de Ordem */}
                      <TableCell className="py-2.5 px-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <span
                            className={`text-muted-foreground/60 ${
                              canReorder ? 'cursor-grab active:cursor-grabbing hover:text-foreground' : 'opacity-40'
                            }`}
                            title={
                              canReorder
                                ? 'Arraste para reordenar'
                                : reorderBlockedReason || 'Reordenação bloqueada'
                            }
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-foreground min-w-[26px]">
                            {posFila > 0 ? `#${posFila}` : `${idx + 1}º`}
                          </span>
                          <div className="inline-flex items-center gap-0.5 ml-0.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onMoveItem(reserva.id, 'up')}
                              disabled={!canReorder || isReordering || idx === 0}
                              title={!canReorder ? reorderBlockedReason : 'Subir 1 posição'}
                              aria-label="Subir 1 posição"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onMoveItem(reserva.id, 'down')}
                              disabled={!canReorder || isReordering || idx === agendados.length - 1}
                              title={!canReorder ? reorderBlockedReason : 'Descer 1 posição'}
                              aria-label="Descer 1 posição"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </Button>
                            {idx > 0 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => onMoveItem(reserva.id, 'top')}
                                disabled={!canReorder || isReordering}
                                title={!canReorder ? reorderBlockedReason : 'Mover para 1º da fila'}
                                aria-label="Mover para 1º da fila"
                                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                              >
                                <ArrowUpToLine className="w-3 h-3" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Col 2: Previsão + Estimativa do Trator */}
                      <TableCell className="py-2.5 px-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => onOpenQuickPrevisao(reserva)}
                            className={`font-mono tabular-nums gap-1 ${
                              timing?.previsaoSaida
                                ? 'bg-card border-border text-foreground font-semibold'
                                : 'bg-muted/40 border-dashed border-muted-foreground/40 text-muted-foreground hover:text-foreground'
                            }`}
                            title="Clique para editar previsão de saída e retorno"
                          >
                            <Clock className="w-3 h-3 text-muted-foreground" />
                            <span>{timing?.previsaoSaida || 'Definir'}</span>
                          </Button>

                          {timing?.previsaoSaida && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={(e) => handleQuickShift(e, reserva, 15)}
                              disabled={shiftingId === reserva.id}
                              title={`Adiar previsão em 15 min (para ${shiftHHMM(timing.previsaoSaida, 15)})`}
                              className="px-1.5 font-mono tabular-nums text-[11px]"
                            >
                              +15m
                            </Button>
                          )}
                        </div>
                        {timing?.estimatedLaunchLabel && !timing.isPasseiosVale && (
                          <div className="text-[11px] text-muted-foreground font-mono tabular-nums mt-1">
                            Est. ~{timing.estimatedLaunchLabel}
                          </div>
                        )}
                      </TableCell>

                      {/* Col 3: Status da Previsão */}
                      <TableCell className="py-2.5 px-3 align-middle">
                        <div className="flex flex-col items-start gap-1">
                          {timing?.statusBadge && (
                            <Badge
                              variant="outline"
                              className={`text-[11px] font-medium tabular-nums ${getToneClasses(
                                timing.statusBadge.tone
                              )}`}
                            >
                              {timing.statusBadge.label}
                            </Badge>
                          )}
                          {timing?.isOutOfOrder && (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60 text-[10px] font-medium"
                            >
                              Fora de ordem
                            </Badge>
                          )}
                        </div>
                      </TableCell>

                      {/* Col 4: Embarcação e Cliente */}
                      <TableCell className="py-2.5 px-3 align-middle">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isJet ? (
                            <JetSkiIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          ) : (
                            <Ship className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          )}
                          <span className="font-semibold text-foreground">{boatTitle}</span>
                          {vaga && (
                            <span className="text-[11px] text-muted-foreground">· Vaga {vaga}</span>
                          )}
                          {reserva.origem === 'passeios_vale' && (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/35 dark:text-teal-200 dark:border-teal-800/60 font-semibold"
                            >
                              Passeios do Vale · Na água
                            </Badge>
                          )}
                          {reserva.origem === 'avulso' && (
                            <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                              · Avulso
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground mt-0.5">
                          <span className="font-medium text-foreground/85">{clientTitle}</span>
                          {finStatus && <FinancialStatusBadge finStatus={finStatus} compact />}
                          {reserva.destino && (
                            <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                              <span aria-hidden="true">·</span>
                              <MapPin className="w-3 h-3 text-muted-foreground shrink-0" />
                              <span className="truncate">{reserva.destino}</span>
                            </span>
                          )}
                          {reserva.pessoasABordo && (
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              <span aria-hidden="true">·</span>
                              <Users className="w-3 h-3 text-muted-foreground shrink-0" />
                              <span>{reserva.pessoasABordo}</span>
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Col 5: Preparo */}
                      <TableCell className="py-2.5 px-3 align-middle">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              confirmed
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                confirmed ? 'bg-emerald-500' : 'bg-amber-500'
                              }`}
                            />
                            <span>{confirmed ? 'Confirmado' : 'Aguardando'}</span>
                          </span>
                          {needsFuelPrep && (
                            <Badge
                              variant="outline"
                              className="gap-1 bg-amber-50 text-amber-900 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60 text-[10px] font-medium"
                            >
                              <Droplets className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>
                                {reserva.combustivelInicial === 'tanque_cheio'
                                  ? 'Tanque cheio'
                                  : `${reserva.litrosAbastecerPrevio}L`}
                              </span>
                            </Badge>
                          )}
                          {acInfo.status === 'com_acessorios' && (
                            <Badge
                              variant="outline"
                              className="gap-1 bg-amber-50 text-amber-950 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60 text-[10px] font-medium max-w-[165px]"
                            >
                              <Package className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                              <span className="truncate">
                                {acInfo.items.map((it) => it.shortLabel).join(' · ')}
                              </span>
                            </Badge>
                          )}
                        </div>
                      </TableCell>

                      {/* Col 6: Ações */}
                      <TableCell
                        className="py-2.5 px-3 align-middle text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => onOpenPlano(reserva)}
                            title="Ver Plano de Navegação"
                            className="gap-1 text-muted-foreground hover:text-foreground"
                          >
                            <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                            <span>Plano</span>
                          </Button>
                          {onEditPlano && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onEditPlano(reserva)}
                              title="Editar plano de navegação"
                              aria-label="Editar plano de navegação"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {onRemoveReserva && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onRemoveReserva(reserva)}
                              title="Cancelar ou excluir da fila"
                              aria-label="Cancelar ou excluir da fila"
                              className="h-7 w-7 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {!confirmed && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => onOpenConfirmModal(reserva)}
                            >
                              Confirmar
                            </Button>
                          )}
                          {reserva.origem === 'passeios_vale' ? (
                            <Button
                              type="button"
                              size="xs"
                              variant={finStatus?.blocksLaunch ? 'destructive' : 'default'}
                              onClick={() => {
                                if (finStatus?.blocksLaunch && onBlockedLaunchClick) {
                                  onBlockedLaunchClick(reserva, finStatus);
                                  return;
                                }
                                onMarcarSaida(reserva);
                              }}
                              className={
                                finStatus?.blocksLaunch
                                  ? ''
                                  : 'bg-teal-700 hover:bg-teal-800 text-white'
                              }
                              title={finStatus?.blocksLaunch ? finStatus.detail : 'Registrar saída'}
                            >
                              {finStatus?.blocksLaunch ? 'Saída (Alerta)' : 'Saída'}
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="xs"
                              variant={finStatus?.blocksLaunch ? 'destructive' : 'default'}
                              onClick={() => {
                                if (finStatus?.blocksLaunch && onBlockedLaunchClick) {
                                  onBlockedLaunchClick(reserva, finStatus);
                                  return;
                                }
                                onBaixarBarco(reserva);
                              }}
                              title={finStatus?.blocksLaunch ? finStatus.detail : 'Baixar embarcação'}
                            >
                              {finStatus?.blocksLaunch ? 'Baixar (Alerta)' : 'Baixar'}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {/* 2. FAIXA COMPACTA DE OPERAÇÕES NO PÍER E NA ÁGUA */}
      {totalOnWater > 0 && (
        <Card className="bg-card border-border p-3.5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Acompanhamento no Píer e na Água
            </span>

            <div className="inline-flex items-center bg-muted p-0.5 rounded-lg">
              {[
                { id: 'nopier' as const, label: 'No píer', count: noPier.length },
                { id: 'navegando' as const, label: 'Navegando', count: navegando.length },
                { id: 'retornaram' as const, label: 'Retornaram', count: retornaram.length }
              ].map((tab) => {
                const active = waterStage === tab.id;
                return (
                  <Button
                    key={tab.id}
                    type="button"
                    size="xs"
                    variant={active ? 'secondary' : 'ghost'}
                    onClick={() => setWaterStage(tab.id)}
                    className={`gap-1.5 rounded-md ${
                      active
                        ? 'bg-card text-foreground shadow-xs hover:bg-card'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {tab.count}
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>

          {waterItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Nenhuma embarcação nesta etapa no momento.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {waterItems.map((res) => {
                const barco = getEmbarcacao(res.embarcacaoId);
                const cliente = getCliente(res.clienteId);
                const boatTitle = barco
                  ? getBoatCode(barco)
                  : res.modeloAvulso || res.barcoNome || res.embarcacaoNome || 'Embarcação';
                const clientTitle = formatDisplayName(
                  cliente?.nome || res.nomeAvulso || res.clienteNome || 'Cliente'
                );
                const timing = forecastPlan.timingById.get(res.id);
                const finStatus = getFinancialStatus?.(res);

                return (
                  <div
                    key={res.id}
                    onClick={() => onOpenDetails(res)}
                    className="p-3 rounded-xl border border-border hover:border-foreground/25 bg-muted/30 flex items-center justify-between gap-2.5 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {boatTitle}
                        </span>
                        {timing?.statusBadge && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] px-1.5 py-0 font-medium tabular-nums ${getToneClasses(
                              timing.statusBadge.tone
                            )}`}
                          >
                            {timing.statusBadge.label}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-[11px] text-muted-foreground truncate">{clientTitle}</p>
                        {finStatus && <FinancialStatusBadge finStatus={finStatus} compact />}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-muted-foreground flex items-center gap-2 flex-wrap">
                        {waterStage === 'nopier' && (
                          <>
                            <span>Píer {res.horaDescida || '--:--'}</span>
                            {timing?.previsaoSaida && <span>· Prev. {timing.previsaoSaida}</span>}
                          </>
                        )}
                        {waterStage === 'navegando' && (
                          <>
                            <span>Saída {res.horaSaida || '--:--'}</span>
                            {timing?.previsaoChegada && <span>· Ret. {timing.previsaoChegada}</span>}
                          </>
                        )}
                        {waterStage === 'retornaram' && (
                          <>
                            <span>Chegou {res.horaChegada || '--:--'}</span>
                            {timing?.previsaoChegada && <span>· Prev. {timing.previsaoChegada}</span>}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {onEditPlano && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => onEditPlano(res)}
                          title="Editar plano de navegação"
                          aria-label="Editar plano de navegação"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {onRemoveReserva && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => onRemoveReserva(res)}
                          title="Cancelar ou excluir da fila"
                          aria-label="Cancelar ou excluir da fila"
                          className="h-7 w-7 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {waterStage === 'nopier' && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => onMarcarSaida(res)}
                          >
                            Saída
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            onClick={() => onOpenChegadaFuel(res)}
                          >
                            Chegada
                          </Button>
                        </>
                      )}
                      {waterStage === 'navegando' && (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => onOpenChegadaFuel(res)}
                        >
                          Chegada
                        </Button>
                      )}
                      {waterStage === 'retornaram' && (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => onSubirBarco(res)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{res.origem === 'passeios_vale' ? 'Finalizar' : 'Subir'}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
