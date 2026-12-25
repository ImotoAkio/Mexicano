import React, { useMemo, useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, CalendarOff, X, CalendarDays } from 'lucide-react';
import { MarinaClosedDate, formatClosedDateBR } from '../../hooks/useMarinaClosedDates';
import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface OccupiedDateInfo {
  clientName: string;
  status: string;
}

export interface ReservationDatePickerProps {
  mode: 'single' | 'range' | 'distinct';
  singleDate: string;
  onSingleDateChange: (ymd: string) => void;
  rangeStart?: string;
  rangeEnd?: string;
  onRangeChange?: (start: string, end: string) => void;
  distinctDates: string[];
  onDistinctDatesChange: (dates: string[]) => void;
  occupiedDatesMap?: Record<string, OccupiedDateInfo>;
  closedDatesMap?: Record<string, MarinaClosedDate>;
  todayStr: string;
}

const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function toYMD(year: number, monthIndex: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYMD(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return { year, month, day };
}

function addDaysYMD(ymd: string, days: number): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return ymd;
  const dt = new Date(parsed.year, parsed.month, parsed.day, 12, 0, 0);
  dt.setDate(dt.getDate() + days);
  return toYMD(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function getNextWeekdayYMD(baseYmd: string, targetDow: number): string {
  const parsed = parseYMD(baseYmd);
  if (!parsed) return baseYmd;
  const dt = new Date(parsed.year, parsed.month, parsed.day, 12, 0, 0);
  const currentDow = dt.getDay();
  let diff = targetDow - currentDow;
  if (diff < 0) diff += 7;
  return addDaysYMD(baseYmd, diff);
}

function formatDateShortBR(ymd: string): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return ymd;
  const dt = new Date(parsed.year, parsed.month, parsed.day, 12, 0, 0);
  return dt.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
}

function formatDateFullBR(ymd: string): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return ymd;
  return `${String(parsed.day).padStart(2, '0')}/${String(parsed.month + 1).padStart(2, '0')}/${parsed.year}`;
}

export default function ReservationDatePicker({
  mode,
  singleDate,
  onSingleDateChange,
  rangeStart = '',
  rangeEnd = '',
  onRangeChange,
  distinctDates,
  onDistinctDatesChange,
  occupiedDatesMap = {},
  closedDatesMap = {},
  todayStr,
}: ReservationDatePickerProps) {
  const initialFocus = useMemo(() => {
    const ref =
      mode === 'single'
        ? singleDate
        : mode === 'range'
          ? rangeStart || singleDate
          : distinctDates[0] || singleDate;
    const p = parseYMD(ref) || parseYMD(todayStr);
    if (p) return { year: p.year, month: p.month };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [viewYear, setViewYear] = useState(initialFocus.year);
  const [viewMonth, setViewMonth] = useState(initialFocus.month);
  const [awaitingRangeEnd, setAwaitingRangeEnd] = useState(false);

  useEffect(() => {
    setAwaitingRangeEnd(false);
  }, [mode]);

  const monthTitle = useMemo(() => {
    const dt = new Date(viewYear, viewMonth, 15, 12, 0, 0);
    const label = dt.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [viewYear, viewMonth]);

  const todayParsed = parseYMD(todayStr);
  const isViewingCurrentMonth =
    Boolean(todayParsed) && todayParsed!.year === viewYear && todayParsed!.month === viewMonth;

  const calendarCells = useMemo(() => {
    const firstDayDow = new Date(viewYear, viewMonth, 1, 12, 0, 0).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0, 12, 0, 0).getDate();
    const cells: Array<{ ymd: string | null; day: number | null; dow: number }> = [];

    for (let i = 0; i < firstDayDow; i++) {
      cells.push({ ymd: null, day: null, dow: i });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = toYMD(viewYear, viewMonth, d);
      const dow = (firstDayDow + d - 1) % 7;
      cells.push({ ymd, day: d, dow });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const navigateToDate = (ymd: string) => {
    const p = parseYMD(ymd);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleGoCurrentMonth = () => {
    if (todayParsed) {
      setViewYear(todayParsed.year);
      setViewMonth(todayParsed.month);
    }
  };

  const isDateSelected = (ymd: string): boolean => {
    if (mode === 'single') return ymd === singleDate;
    if (mode === 'distinct') return distinctDates.includes(ymd);
    return (Boolean(rangeStart) && ymd === rangeStart) || (Boolean(rangeEnd) && ymd === rangeEnd);
  };

  const isDateInRangeMiddle = (ymd: string): boolean => {
    if (mode !== 'range' || !rangeStart || !rangeEnd) return false;
    const min = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const max = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    return ymd > min && ymd < max;
  };

  const handleSelectDay = (ymd: string, isShortcut = false) => {
    const isAlreadySelected = isDateSelected(ymd);
    const isOccupied = Boolean(occupiedDatesMap[ymd]);

    if (isOccupied && !isAlreadySelected) {
      return;
    }

    if (isShortcut) {
      navigateToDate(ymd);
    }

    if (mode === 'single') {
      onSingleDateChange(ymd);
      if (onRangeChange) onRangeChange(ymd, ymd);
      return;
    }

    if (mode === 'distinct') {
      if (distinctDates.includes(ymd)) {
        onDistinctDatesChange(distinctDates.filter((d) => d !== ymd));
      } else {
        onDistinctDatesChange([...distinctDates, ymd].sort());
        onSingleDateChange(ymd);
      }
      return;
    }

    // range mode
    if (!onRangeChange) return;
    if (!awaitingRangeEnd || !rangeStart || isShortcut) {
      onRangeChange(ymd, ymd);
      onSingleDateChange(ymd);
      setAwaitingRangeEnd(true);
    } else {
      if (ymd < rangeStart) {
        onRangeChange(ymd, rangeStart);
        onSingleDateChange(ymd);
      } else {
        onRangeChange(rangeStart, ymd);
      }
      setAwaitingRangeEnd(false);
    }
  };

  const shortcuts = useMemo(
    () => [
      { label: 'Hoje', ymd: todayStr },
      { label: 'Amanhã', ymd: addDaysYMD(todayStr, 1) },
      { label: 'Próx. Sáb', ymd: getNextWeekdayYMD(todayStr, 6) },
      { label: 'Próx. Dom', ymd: getNextWeekdayYMD(todayStr, 0) },
    ],
    [todayStr]
  );

  const rangeCountDays = useMemo(() => {
    if (mode !== 'range' || !rangeStart || !rangeEnd) return 0;
    const min = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const max = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    const p1 = parseYMD(min);
    const p2 = parseYMD(max);
    if (!p1 || !p2) return 0;
    const d1 = new Date(p1.year, p1.month, p1.day, 12, 0, 0).getTime();
    const d2 = new Date(p2.year, p2.month, p2.day, 12, 0, 0).getTime();
    return Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1;
  }, [mode, rangeStart, rangeEnd]);

  return (
    <div className="rounded-xl border border-border bg-card p-3 sm:p-4 space-y-3">
      {/* Quick shortcuts */}
      <div className="flex flex-wrap items-center gap-1.5">
        {shortcuts.map((s) => {
          const occupied = Boolean(occupiedDatesMap[s.ymd]);
          const selected = isDateSelected(s.ymd);
          const closed = Boolean(closedDatesMap[s.ymd]);
          return (
            <button
              key={s.label}
              type="button"
              disabled={occupied && !selected}
              onClick={() => handleSelectDay(s.ymd, true)}
              title={
                occupied
                  ? `Ocupado por ${occupiedDatesMap[s.ymd].clientName}`
                  : closed
                    ? `Marina fechada: ${closedDatesMap[s.ymd].motivo || 'Fechamento programado'}`
                    : `${s.label} (${formatDateFullBR(s.ymd)})`
              }
              className={cn(
                'min-h-[40px] px-3 rounded-lg border text-xs font-semibold transition-all touch-manipulation cursor-pointer flex items-center gap-1.5',
                selected
                  ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                  : occupied
                    ? 'bg-muted/50 text-muted-foreground/60 border-border/60 cursor-not-allowed line-through'
                    : closed
                      ? 'bg-rose-500/5 text-rose-700 dark:text-rose-300 border-rose-500/30 hover:bg-rose-500/10'
                      : 'bg-muted/40 text-foreground border-border hover:bg-muted'
              )}
            >
              <span>{s.label}</span>
              {closed && !selected && <span className="size-1.5 rounded-full bg-rose-500" />}
            </button>
          );
        })}
      </div>

      {/* Range summary banner */}
      {mode === 'range' && (
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 border border-border p-2.5 text-xs">
          <div>
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">
              Data de Início
            </span>
            <span className="font-bold text-foreground tabular-nums">
              {rangeStart ? formatDateFullBR(rangeStart) : 'Toque para escolher'}
            </span>
          </div>
          <div className="text-right">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">
              Data de Término {rangeCountDays > 1 ? `(${rangeCountDays} dias)` : ''}
            </span>
            <span className="font-bold text-foreground tabular-nums">
              {rangeEnd ? formatDateFullBR(rangeEnd) : 'Toque no fim'}
            </span>
          </div>
          {awaitingRangeEnd && (
            <p className="col-span-2 text-[11px] text-primary font-medium pt-0.5">
              Agora toque na data de término do período.
            </p>
          )}
        </div>
      )}

      {/* Month header navigation */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={handlePrevMonth}
          className="min-w-[44px] min-h-[44px] rounded-xl touch-manipulation shrink-0"
          aria-label="Mês anterior"
        >
          <ChevronLeft className="size-5" />
        </Button>

        <div className="flex flex-col items-center min-w-0">
          <span className="text-sm font-bold text-foreground tracking-tight truncate">
            {monthTitle}
          </span>
          {!isViewingCurrentMonth && (
            <button
              type="button"
              onClick={handleGoCurrentMonth}
              className="text-[11px] font-semibold text-primary hover:underline cursor-pointer touch-manipulation py-0.5"
            >
              Voltar para mês atual
            </button>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={handleNextMonth}
          className="min-w-[44px] min-h-[44px] rounded-xl touch-manipulation shrink-0"
          aria-label="Próximo mês"
        >
          <ChevronRight className="size-5" />
        </Button>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_LABELS.map((label, idx) => (
          <div
            key={label}
            className={cn(
              'text-center text-[11px] font-bold uppercase tracking-wide py-1',
              idx === 0 || idx === 6 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'
            )}
          >
            {label}
          </div>
        ))}
      </div>

      {/* Calendar days grid */}
      <div className="grid grid-cols-7 gap-1">
        {calendarCells.map((cell, idx) => {
          if (!cell.ymd || cell.day === null) {
            return <div key={`empty-${idx}`} className="min-h-[44px] sm:min-h-[48px]" />;
          }

          const ymd = cell.ymd;
          const isToday = ymd === todayStr;
          const isPast = ymd < todayStr;
          const isSelected = isDateSelected(ymd);
          const isInMiddle = isDateInRangeMiddle(ymd);
          const occupied = occupiedDatesMap[ymd];
          const closed = closedDatesMap[ymd];
          const isWeekend = cell.dow === 0 || cell.dow === 6;

          const tooltipParts: string[] = [formatDateFullBR(ymd)];
          if (occupied) tooltipParts.push(`Ocupado: ${occupied.clientName}`);
          if (closed) tooltipParts.push(`Marina fechada: ${closed.motivo || 'Fechamento programado'}`);

          return (
            <button
              key={ymd}
              type="button"
              onClick={() => handleSelectDay(ymd)}
              disabled={Boolean(occupied) && !isSelected}
              title={tooltipParts.join(' • ')}
              aria-label={tooltipParts.join(', ')}
              aria-pressed={isSelected}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[44px] sm:min-h-[48px] rounded-xl text-sm font-semibold tabular-nums transition-all touch-manipulation select-none',
                isSelected
                  ? 'bg-primary text-primary-foreground font-bold shadow-xs ring-2 ring-primary/25 cursor-pointer'
                  : isInMiddle
                    ? 'bg-primary/15 text-primary font-semibold hover:bg-primary/25 cursor-pointer'
                    : occupied
                      ? 'bg-muted/70 text-muted-foreground/60 border border-dashed border-amber-500/40 cursor-not-allowed'
                      : closed
                        ? 'bg-rose-500/10 text-rose-800 dark:text-rose-200 border border-rose-500/35 hover:bg-rose-500/20 cursor-pointer'
                        : isPast
                          ? 'text-muted-foreground/65 hover:bg-muted cursor-pointer'
                          : isWeekend
                            ? 'bg-amber-500/5 text-foreground hover:bg-amber-500/15 border border-transparent hover:border-amber-500/25 cursor-pointer'
                            : 'text-foreground hover:bg-muted border border-transparent cursor-pointer',
                isToday && !isSelected && 'ring-1 ring-primary/70'
              )}
            >
              <span className={cn(occupied && !isSelected && 'line-through decoration-amber-600/60')}>
                {cell.day}
              </span>

              {/* Status indicator dots */}
              {(occupied || closed) && (
                <span className="flex items-center gap-0.5 absolute bottom-1">
                  {occupied && (
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        isSelected ? 'bg-primary-foreground' : 'bg-amber-500'
                      )}
                    />
                  )}
                  {closed && (
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        isSelected ? 'bg-rose-200' : 'bg-rose-500'
                      )}
                    />
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Distinct mode selected chips */}
      {mode === 'distinct' && (
        <div className="pt-2 border-t border-border space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-primary" />
              {distinctDates.length === 0
                ? 'Toque nos dias desejados acima'
                : `${distinctDates.length} ${distinctDates.length === 1 ? 'data selecionada' : 'datas selecionadas'}`}
            </span>
            {distinctDates.length > 0 && (
              <button
                type="button"
                onClick={() => onDistinctDatesChange([])}
                className="text-xs font-semibold text-destructive hover:underline cursor-pointer touch-manipulation py-1 px-1.5"
              >
                Limpar todas
              </button>
            )}
          </div>

          {distinctDates.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto subtle-scrollbar">
              {distinctDates.map((d) => {
                const closed = closedDatesMap[d];
                return (
                  <Badge
                    key={d}
                    variant={closed ? 'destructive' : 'secondary'}
                    title={closed ? `Marina fechada: ${formatClosedDateBR(d)} ${closed.motivo || ''}` : undefined}
                    className="gap-1.5 py-1.5 pl-2.5 pr-1 text-xs font-semibold min-h-[36px]"
                  >
                    {closed && <CalendarOff className="size-3 shrink-0" />}
                    <span className="capitalize tabular-nums">{formatDateShortBR(d)}</span>
                    <button
                      type="button"
                      onClick={() => onDistinctDatesChange(distinctDates.filter((x) => x !== d))}
                      className="size-6 inline-flex items-center justify-center rounded-md hover:bg-background/40 cursor-pointer touch-manipulation"
                      aria-label={`Remover ${formatDateFullBR(d)}`}
                    >
                      <X className="size-3.5" />
                    </button>
                  </Badge>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compact legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 border-t border-border/70 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" />
          Selecionado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-amber-500" />
          Ocupado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-rose-500" />
          Marina fechada
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm ring-1 ring-primary/70 bg-transparent" />
          Hoje
        </span>
      </div>
    </div>
  );
}
