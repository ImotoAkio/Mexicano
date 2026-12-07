import React, { useState, useEffect, useRef, useMemo } from 'react';
import { reservationDB, boatDB, clientDB } from '../db';
import { CalendarEvent } from '../googleCalendar';
import { Embarcacao, Cliente } from '../types';
import { isInternalMexicano } from '../utils/constants';
import { getBoatCode } from '../utils/boatUtils';
import {
  useMarinaClosedDates,
  MarinaClosedDate,
  normalizeMarinaClosedDates,
  toLocalDateIso,
  formatClosedDateShortBR,
  getClosedDatesForMonth,
} from '../hooks/useMarinaClosedDates';
// @ts-ignore
import logoSrc from '../assets/images/vale_nauticos_logo_1780256879963.png';
import { 
  Calendar, 
  Download, 
  Copy, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Grid, 
  AlertCircle,
  ChevronDown,
  RefreshCw,
  Send,
  Sparkles,
  Info,
  CalendarOff
} from 'lucide-react';

interface MonthlyCalendarGeneratorProps {
  initialBoatId?: string;
  initialDate?: Date | string;
  onClose?: () => void;
  autoExport?: boolean;
  onExport?: (base64: string) => void;
  // Make it usable by client dashboard
  providedBoats?: Embarcacao[];
  providedReservations?: any[];
  providedClients?: Cliente[];
  marinaDatasFechadas?: Array<{ data: string; motivo: string }>;
  clientName?: string;
  reservationDates?: string;
}

type DayStatus = {
  type: 'confirmed' | 'active' | 'canceled' | 'closed' | 'special_closed';
  label: string;
  sublabel?: string;
  specialClosedMotivo?: string;
};

function fitCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(trimmed + ellipsis).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.trimEnd() + ellipsis;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) {
          const remaining = [current, ...words.slice(i + 1)].join(' ');
          lines.push(fitCanvasText(ctx, remaining, maxWidth));
          return lines;
        }
      } else {
        lines.push(fitCanvasText(ctx, word, maxWidth));
        current = '';
        if (lines.length >= maxLines) return lines;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(fitCanvasText(ctx, current, maxWidth));
  }

  return lines.slice(0, maxLines);
}

// Utility to get 1st and 2nd word from name
function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

function parseEventDescription(desc: string) {
  if (!desc) return { details: [], notes: '' };
  const lines = desc.split('\n');
  const details: { label: string; value: string }[] = [];
  let notes = '';

  lines.forEach(line => {
    if (line.includes(':')) {
      const idx = line.indexOf(':');
      const label = line.substring(0, idx).trim();
      const value = line.substring(idx + 1).trim();
      details.push({ label, value });
    } else if (line.trim().startsWith('Obs:')) {
      notes = line.replace('Obs:', '').trim();
    }
  });

  return { details, notes };
}

const WEEKDAYS = ['DOM.', 'SEG.', 'TER.', 'QUA.', 'QUI.', 'SEX.', 'SÁB.'];
const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

export default function MonthlyCalendarGenerator({
  marinaDatasFechadas = [], initialBoatId, initialDate, onClose, autoExport, onExport, providedBoats, providedReservations, providedClients, clientName, reservationDates }: MonthlyCalendarGeneratorProps) {
  const { closedDates: storeClosedDates, isLoaded: isClosedDatesLoaded, refresh: refreshClosedDates } = useMarinaClosedDates(marinaDatasFechadas);

  const normalizedPropClosedDates = useMemo<MarinaClosedDate[]>(
    () => (Array.isArray(marinaDatasFechadas) ? normalizeMarinaClosedDates(marinaDatasFechadas) : []),
    [marinaDatasFechadas]
  );

  const effectiveClosedDates = useMemo<MarinaClosedDate[]>(() => {
    if (isClosedDatesLoaded) {
      return storeClosedDates;
    }
    return normalizedPropClosedDates.length > 0 ? normalizedPropClosedDates : storeClosedDates;
  }, [isClosedDatesLoaded, storeClosedDates, normalizedPropClosedDates]);

  const isClosedDatesReady = isClosedDatesLoaded || normalizedPropClosedDates.length > 0;
  const closedDatesKey = useMemo(() => JSON.stringify(effectiveClosedDates), [effectiveClosedDates]);

  const [boats] = useState<Embarcacao[]>(() => {
    if (providedBoats) return [...providedBoats].sort((a, b) => a.nome.localeCompare(b.nome));
    return [...boatDB.getAll()].sort((a, b) => a.nome.localeCompare(b.nome));
  });
  const [selectedBoatId, setSelectedBoatId] = useState(initialBoatId || boats[0]?.id || '');
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);

  // Searchbar select states and logic
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const filteredBoats = boats.filter(b => {
    const q = searchQuery.toLowerCase().trim();
    return b.nome.toLowerCase().includes(q) || String(b.numero).includes(q);
  });

  useEffect(() => {
    const img = new Image();
    img.src = logoSrc;
    img.onload = () => {
      setLogoImage(img);
    };
  }, []);

  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDate) {
      const parsed = typeof initialDate === 'string' ? new Date(initialDate + 'T12:00:00') : new Date(initialDate);
      if (!isNaN(parsed.getTime())) {
        return parsed;
      }
    }
    return new Date();
  });
  const [allEvents, setAllEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [isSendingWhatsapp, setIsSendingWhatsapp] = useState(false);
  const [selectedMobileDateStr, setSelectedMobileDateStr] = useState<string>(() => toLocalDateIso(new Date()));
  const [showImagePreview, setShowImagePreview] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportedKeyRef = useRef<string | null>(null);

  const activeBoat = boats.find(b => b.id === selectedBoatId);

  const handleSendToWhatsapp = async () => {
    if (!activeBoat?.whatsappGroupId) return;
    setIsSendingWhatsapp(true);
    try {
      drawCanvas();
      const canvas = canvasRef.current;
      if (!canvas) throw new Error("Elemento do calendário não encontrado");
      
      const dataUrl = canvas.toDataURL('image/png');

      setToastMsg('Enviando para o WhatsApp...');
      
      const token = localStorage.getItem('admin_token') || localStorage.getItem('client_token');
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const portalUrl = (!origin || origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('tunnelmole'))
        ? 'https://mexicano.echo.dev.br/portal'
        : `${origin.replace(/\/$/, '')}/portal`;
      
      const response = await fetch('/api/whatsapp/send-calendar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          base64Image: dataUrl,
          groupId: activeBoat.whatsappGroupId,
          boatName: activeBoat.nome,
          ...(clientName ? { clientName } : {}),
          ...(reservationDates ? { dates: reservationDates } : {}),
          portalUrl
        })
      });
      
      if (!response.ok) {
        throw new Error('Falha no envio da mensagem.');
      }
      
      setToastMsg('Imagem enviada com sucesso para o grupo!');
    } catch (err: any) {
      console.error('Erro ao enviar whatsapp:', err);
      setToastMsg('Erro ao enviar para o WhatsApp: ' + err.message);
    } finally {
      setIsSendingWhatsapp(false);
    }
  };
  const boatCode = activeBoat ? getBoatCode(activeBoat) : 'M00';

  useEffect(() => {
    if (initialDate) {
      const parsed = typeof initialDate === 'string' ? new Date(initialDate + 'T12:00:00') : new Date(initialDate);
      if (!isNaN(parsed.getTime())) {
        setCurrentDate(parsed);
      }
    }
  }, [initialDate]);

  useEffect(() => {
    if (initialBoatId) {
      setSelectedBoatId(initialBoatId);
    }
  }, [initialBoatId]);

  const provResStr = providedReservations ? JSON.stringify(providedReservations.map(r => ({ id: r.id, status: r.status, data: r.data }))) : '';

  useEffect(() => {
    loadEvents();
  }, [currentDate, provResStr]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const loadEvents = async () => {
    setIsLoading(true);
    try {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      const firstDay = new Date(year, month, 1);
      const startOfGrid = new Date(firstDay);
      startOfGrid.setDate(firstDay.getDate() - firstDay.getDay()); // Go back to Sunday

      // Fetch local reservations in the 42-day grid range
      const dStart = new Date(startOfGrid);
      const dEnd = new Date(startOfGrid);
      dEnd.setDate(dEnd.getDate() + 41);
      const startStr = toLocalDateIso(dStart);
      const endStr = toLocalDateIso(dEnd);

      let localResRange;
      if (providedReservations) {
        localResRange = providedReservations.filter(r =>
          (r.status === 'confirmado' || r.status === 'agendado') &&
          r.data >= startStr &&
          r.data <= endStr
        );
      } else {
        localResRange = reservationDB.getAll().filter(r =>
          (r.status === 'confirmado' || r.status === 'agendado') &&
          r.data >= startStr &&
          r.data <= endStr
        );
      }

      const boatsList = providedBoats || boatDB.getAll();
      const clientsList = providedClients || clientDB.getAll();
      
      // Converte apenas as reservas locais (sem precisar consultar o Google Calendar)
      const mappedLocalEvents: CalendarEvent[] = localResRange.map(res => {
         const b = boatsList.find(x => x.id === res.embarcacaoId);
         const c = clientsList.find(x => x.id === res.clienteId);
         const boatCodeStr = b ? getBoatCode(b) : 'MXX';
         const rawResName = (res as any).clienteNome || (res as any).nomeAvulso || '';
         let shortName = c
           ? getFirstTwoNames(c.nome)
           : (rawResName ? getFirstTwoNames(rawResName) : 'RESERVADO');
         const isMex = c
           ? isInternalMexicano(c.id) || isInternalMexicano(c.nome)
           : (res.origem === 'comercial' || isInternalMexicano(rawResName));
         if (isMex) {
           const finalidade = res.finalidadeComercial === 'sea_trial'
             ? 'TEST DRIVE'
             : res.finalidadeComercial === 'evento'
             ? 'EVENTO'
             : res.finalidadeComercial === 'midia'
             ? 'MÍDIA'
             : 'COMERCIAL';
           shortName = `${finalidade} (MEXICANO)`;
         } else if (!c && res.observações?.includes('[NOME_RECUPERADO:')) {
           const match = res.observações.match(/\[NOME_RECUPERADO:(.*?)\]/);
           if (match) shortName = getFirstTwoNames(match[1].trim());
         }
         
         return {
           id: res.id,
           summary: `${boatCodeStr} - ${shortName} ${res.status === 'cancelado' ? '(CANCELADO)' : ''}`,
           description: `Status: ${res.status === 'confirmado' ? 'Confirmado' : res.status === 'cancelado' ? 'Cancelado' : 'Agendado'}\nObs: ${res.observações || ''}`,
           start: { date: res.data },
           end: { date: res.data }
         };
      });

      setAllEvents(mappedLocalEvents);
    } catch (err) {
      console.error('Erro ao carregar eventos:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Generate calendar grid dates (6 rows * 7 columns = 42 cells)
  const getGridDates = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOfGrid = new Date(firstDay);
    startOfGrid.setDate(firstDay.getDate() - firstDay.getDay()); // Sun

    const grid: Date[] = [];
    const curr = new Date(startOfGrid);
    for (let i = 0; i < 42; i++) {
      grid.push(new Date(curr));
      curr.setDate(curr.getDate() + 1);
    }
    return grid;
  };

  const gridDates = getGridDates();

  const monthClosedDates = useMemo(
    () => getClosedDatesForMonth(effectiveClosedDates, currentDate.getFullYear(), currentDate.getMonth()),
    [effectiveClosedDates, currentDate]
  );

  // Highlight if a specific day is mapped to the current boat or FECHADO
  const getDayStatus = (date: Date): DayStatus | null => {
    const dateStr = toLocalDateIso(date);
    const dayOfWeek = date.getDay(); // 0 = Sunday, 1 = Monday, 2 = Tuesday...

    const specialClosed = effectiveClosedDates.find(d => d.data === dateStr);

    // Check if there is an event for this boat code on this date
    const matchEvent = allEvents.find(evt => {
      const evtDate = evt.start.dateTime ? evt.start.dateTime.substring(0, 10) : evt.start.date;
      if (evtDate !== dateStr) return false;
      const summary = evt.summary.toUpperCase();
      return summary.includes(boatCode.toUpperCase()) && !summary.includes('FECHADO');
    });

    if (matchEvent) {
      let label = matchEvent.summary;
      if (label.includes('-')) {
        label = label.split('-')[1].trim();
      }

      const { details } = parseEventDescription(matchEvent.description || '');
      const statusDetail = details.find(d => d.label.toLowerCase().includes('status'));
      const currentStatus = statusDetail ? statusDetail.value : 'Agendado';
      const isCanceled = currentStatus.toLowerCase() === 'cancelado' || matchEvent.summary.toLowerCase().includes('cancelado');
      const isConfirmed = currentStatus.toLowerCase() === 'confirmado';

      const statusType = isCanceled
        ? ('canceled' as const)
        : isConfirmed
          ? ('confirmed' as const)
          : ('active' as const);

      return {
        type: statusType,
        label: `${boatCode} - ${label.toUpperCase()}`,
        specialClosedMotivo: specialClosed ? (specialClosed.motivo || 'Marina fechada') : undefined,
      };
    }

    // Special closed dates / holidays defined by administrator
    if (specialClosed) {
      return {
        type: 'special_closed',
        label: 'MARINA FECHADA',
        sublabel: specialClosed.motivo || undefined,
      };
    }

    // Monday (1) and Tuesday (2) are FECHADO (closed) if there's no booking
    if (dayOfWeek === 1 || dayOfWeek === 2) {
      return { type: 'closed', label: 'FECHADO' };
    }

    return null;
  };

  // Navigate Months
  const stepMonth = (amount: number) => {
    const next = new Date(currentDate);
    next.setMonth(currentDate.getMonth() + amount);
    setCurrentDate(next);
  };

  // Render to canvas for high-fidelity export
  const drawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1080;
    const H = 1080;
    const SCALE = 2;
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Fill background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Title / Header background and text
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, 90);

    ctx.font = 'bold 26px Inter, sans-serif';
    ctx.fillStyle = '#1E293B';
    const monthTitle = `${MONTH_NAMES[currentDate.getMonth()].toUpperCase()} ${currentDate.getFullYear()}`;
    const fullHeaderTitle = `PLANILHA DE OCUPAÇÃO - ${boatCode} — ${monthTitle}`;
    ctx.fillText(fitCanvasText(ctx, fullHeaderTitle, W - 240), 40, 55);

    // Draw brand logo in header if loaded
    if (logoImage) {
      ctx.drawImage(logoImage, W - 190, 10, 150, 70);
    }

    // Grid details
    const startY = 134;
    const footerH = 48;
    const gridH = H - startY - footerH;
    const cellW = W / 7;
    const cellH = gridH / 6;

    // Weekday headers
    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 16px Inter, sans-serif';
    WEEKDAYS.forEach((day, index) => {
      ctx.fillText(day, index * cellW + cellW / 2 - ctx.measureText(day).width / 2, 118);
    });

    const todayStr = toLocalDateIso(new Date());

    // Precompute statuses & paint special closed cell backgrounds before borders
    const cellEntries = gridDates.map((date, index) => {
      const r = Math.floor(index / 7);
      const c = index % 7;
      const x = c * cellW;
      const y = startY + r * cellH;
      const dateStr = toLocalDateIso(date);
      const isCurrentMonth = date.getMonth() === currentDate.getMonth();
      const status = getDayStatus(date);

      if (status?.type === 'special_closed') {
        ctx.fillStyle = isCurrentMonth ? '#FEF2F2' : '#FFF5F5';
        ctx.fillRect(x, y, cellW, cellH);
      }

      return { date, x, y, dateStr, isCurrentMonth, status };
    });

    // Draw grid borders
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let r = 0; r <= 6; r++) {
      const y = startY + r * cellH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    for (let c = 0; c <= 7; c++) {
      const x = c * cellW;
      ctx.beginPath();
      ctx.moveTo(x, startY);
      ctx.lineTo(x, H - footerH);
      ctx.stroke();
    }

    // Render cells content
    cellEntries.forEach(({ date, x, y, dateStr, isCurrentMonth, status }) => {
      ctx.fillStyle = isCurrentMonth ? '#1E293B' : '#94A3B8';
      ctx.font = 'bold 18px Inter, "Space Grotesk", sans-serif';

      const dayNum = date.getDate().toString();
      const numW = ctx.measureText(dayNum).width;
      const isToday = dateStr === todayStr;

      if (isToday) {
        ctx.fillStyle = '#0284C7';
        ctx.beginPath();
        ctx.arc(x + cellW / 2, y + 30, 17, 0, 2 * Math.PI);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(dayNum, x + cellW / 2 - numW / 2, y + 36);
      } else {
        ctx.fillText(dayNum, x + cellW / 2 - numW / 2, y + 36);
      }

      if (status) {
        const padding = 10;
        const pillW = cellW - padding * 2;

        if (status.type === 'special_closed') {
          const pillY = y + 58;
          const pillH = 32;

          ctx.beginPath();
          ctx.fillStyle = '#CC0000';
          ctx.roundRect ? ctx.roundRect(x + padding, pillY, pillW, pillH, 6) : ctx.rect(x + padding, pillY, pillW, pillH);
          ctx.fill();

          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 11px Inter, sans-serif';
          const fitted = fitCanvasText(ctx, status.label, pillW - 10);
          const textW = ctx.measureText(fitted).width;
          ctx.fillText(fitted, x + cellW / 2 - textW / 2, pillY + 20);

          if (status.sublabel) {
            ctx.fillStyle = '#991B1B';
            ctx.font = 'bold 10.5px Inter, sans-serif';
            const lines = wrapCanvasText(ctx, status.sublabel.toUpperCase(), cellW - 18, 2);
            lines.forEach((line, lIdx) => {
              const lw = ctx.measureText(line).width;
              ctx.fillText(line, x + cellW / 2 - lw / 2, pillY + pillH + 17 + lIdx * 14);
            });
          }
        } else {
          const pillY = y + 60;
          const pillH = 34;

          ctx.beginPath();
          if (status.type === 'closed') {
            ctx.fillStyle = '#CC0000';
          } else if (status.type === 'canceled') {
            ctx.fillStyle = '#94A3B8';
          } else if (status.type === 'confirmed') {
            ctx.fillStyle = '#16A34A';
          } else {
            ctx.fillStyle = '#F97316';
          }

          ctx.roundRect ? ctx.roundRect(x + padding, pillY, pillW, pillH, 6) : ctx.rect(x + padding, pillY, pillW, pillH);
          ctx.fill();

          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 12px Inter, sans-serif';
          const fitted = fitCanvasText(ctx, status.label, pillW - 10);
          const textW = ctx.measureText(fitted).width;
          ctx.fillText(fitted, x + cellW / 2 - textW / 2, pillY + 21);

          if (status.specialClosedMotivo) {
            const badgeY = pillY + pillH + 6;
            const badgeH = 20;
            ctx.beginPath();
            ctx.fillStyle = '#CC0000';
            ctx.roundRect ? ctx.roundRect(x + padding, badgeY, pillW, badgeH, 4) : ctx.rect(x + padding, badgeY, pillW, badgeH);
            ctx.fill();

            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 9.5px Inter, sans-serif';
            const badgeText = fitCanvasText(ctx, 'MARINA FECHADA', pillW - 8);
            const btw = ctx.measureText(badgeText).width;
            ctx.fillText(badgeText, x + cellW / 2 - btw / 2, badgeY + 13);
          }
        }
      }
    });

    // Footer legend + month closed dates summary
    const footerY = H - footerH;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, footerY, W, footerH);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, footerY);
    ctx.lineTo(W, footerY);
    ctx.stroke();

    const legendItems = [
      { color: '#16A34A', text: 'Confirmado' },
      { color: '#F97316', text: 'Agendado' },
      { color: '#CC0000', text: 'Fechado' },
    ];
    let lx = 28;
    const ly = footerY + 28;
    ctx.font = 'bold 12px Inter, sans-serif';
    legendItems.forEach((item) => {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(lx, ly - 10, 12, 12, 3) : ctx.rect(lx, ly - 10, 12, 12);
      ctx.fill();
      lx += 18;
      ctx.fillStyle = '#475569';
      ctx.fillText(item.text, lx, ly);
      lx += ctx.measureText(item.text).width + 20;
    });

    if (monthClosedDates.length > 0) {
      const closedSummaryParts = monthClosedDates.map((d) => {
        const short = formatClosedDateShortBR(d.data);
        return d.motivo ? `${short} (${d.motivo})` : short;
      });
      const summaryRaw = `Marina fechada: ${closedSummaryParts.join(' • ')}`;
      const maxSummaryW = W - lx - 28;
      if (maxSummaryW > 120) {
        ctx.font = 'bold 11.5px Inter, sans-serif';
        ctx.fillStyle = '#B91C1C';
        const fittedSummary = fitCanvasText(ctx, summaryRaw, maxSummaryW);
        const sw = ctx.measureText(fittedSummary).width;
        ctx.fillText(fittedSummary, W - 28 - sw, ly);
      }
    }
  };

  useEffect(() => {
    if (isLoading || !logoImage || !isClosedDatesReady) return;

    const timer = setTimeout(() => {
      try {
        drawCanvas();
        const canvas = canvasRef.current;
        if (canvas) {
          const dataUrl = canvas.toDataURL('image/png');
          setImageUrl(dataUrl);

          if (autoExport && onExport) {
            const exportKey = `${selectedBoatId}|${currentDate.getFullYear()}-${currentDate.getMonth()}|${provResStr}`;
            if (exportedKeyRef.current !== exportKey) {
              exportedKeyRef.current = exportKey;
              onExport(dataUrl);
            }
          }
        }
      } catch (err) {
        console.error('Erro ao gerar imagem:', err);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [allEvents, selectedBoatId, currentDate, logoImage, isLoading, isClosedDatesReady, closedDatesKey, autoExport, provResStr]);

  const captureClipboard = async () => {
    try {
      const canvas = canvasRef.current;
      if (!canvas) return;
      
      // Fallback manual click para o usuário
      if (!navigator.clipboard || !navigator.clipboard.write) {
        showToast('Navegador não suporta cópia direta. Clique com botão direito na imagem e copie!');
        return;
      }

      canvas.toBlob(async (blob) => {
        if (!blob) {
          showToast('Falha ao gerar a imagem no formato binário.');
          return;
        }
        try {
          const item = new ClipboardItem({ 'image/png': blob });
          await navigator.clipboard.write([item]);
          setCopied(true);
          showToast('Tabela copiada para a área de transferência! Cole no WhatsApp (Ctrl+V / Command+V).');
          setTimeout(() => setCopied(false), 2500);
        } catch (e: any) {
          console.error(e);
          showToast('Navegador bloqueou a cópia automática. Use o botão "Baixar Imagem" ou clique com botão direito e copie a imagem gerada abaixo.');
        }
      }, 'image/png');
    } catch (err: any) {
      showToast('Erro ao copiar a imagem: ' + err.message);
    }
  };

  const handleDownload = () => {
    try {
      drawCanvas();
      const canvas = canvasRef.current;
      if (!canvas) return;

      const dataUrl = canvas.toDataURL('image/png');
      const filename = `Escala_Marina_${boatCode}_${MONTH_NAMES[currentDate.getMonth()]}_${currentDate.getFullYear()}.png`;
      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      link.click();
      setDownloaded(true);
      showToast('Agendamentos baixados como imagem PNG!');
      setTimeout(() => setDownloaded(false), 2500);
    } catch (err: any) {
      showToast('Erro ao baixar imagem: ' + err.message);
    }
  };

  return (
    <div id="monthly-export-section" className="bg-white border border-slate-100 rounded-2xl shadow-md p-3.5 sm:p-6 space-y-4 sm:space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600 shrink-0">
            <Grid className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base truncate">Gerador de Calendário Mensal ({boatCode})</h3>
            <p className="text-xs text-slate-500 font-sans">Compartilhe ou guarde a tabela consolidada de saídas da lancha/jet ski.</p>
          </div>
        </div>

        {/* Action controllers */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            onClick={() => {
              refreshClosedDates().catch(() => {});
              loadEvents();
            }}
            className="inline-flex items-center justify-center px-3 py-2 hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            title="Atualizar Tabela"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>

          <button
            onClick={captureClipboard}
            className="inline-flex items-center justify-center px-3 py-2 hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                Copiado!
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                Copiar Imagem
              </>
            )}
          </button>

          <button
            onClick={handleDownload}
            className="inline-flex items-center justify-center px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            {downloaded ? 'Baixado!' : 'Baixar Imagem'}
          </button>

          {activeBoat?.whatsappGroupId ? (
            <button
              onClick={handleSendToWhatsapp}
              disabled={isSendingWhatsapp}
              className="inline-flex items-center justify-center px-3 py-2 bg-[#25D366] hover:bg-[#128C7E] disabled:opacity-70 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shadow-xs"
              title={`Enviar diretamente para o grupo do WhatsApp da embarcação (${activeBoat.nome})`}
            >
              <Send className={`w-3.5 h-3.5 mr-1.5 ${isSendingWhatsapp ? 'animate-pulse' : ''}`} />
              {isSendingWhatsapp ? 'Enviando...' : 'WhatsApp (Grupo)'}
            </button>
          ) : (
            <button
              onClick={captureClipboard}
              className="inline-flex items-center justify-center px-3 py-2 bg-[#25D366] hover:bg-[#128C7E] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shadow-xs"
              title="Copiar imagem formatada para colar no WhatsApp Web (Ctrl+V)"
            >
              <Copy className="w-3.5 h-3.5 mr-1.5" />
              WhatsApp Web
            </button>
          )}
        </div>
      </div>

      {toastMsg && (
        <div className="bg-amber-50 border border-amber-100 text-amber-800 rounded-lg p-3 text-xs flex items-center space-x-2">
          <Info className="w-4 h-4 text-amber-500 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Selector and Nav */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center bg-slate-50/70 p-4 rounded-xl border border-slate-100">
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
            Selecione a Embarcação
          </label>
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(!dropdownOpen);
                setSearchQuery('');
              }}
              className="w-full h-9 bg-white border border-slate-200 text-sm font-semibold rounded-lg px-2.5 flex items-center justify-between focus:outline-none focus:border-indigo-500 cursor-pointer text-left shadow-xs"
            >
              <span className="truncate">{activeBoat ? getBoatCode(activeBoat) : 'Selecione a Embarcação'}</span>
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1.5" />
            </button>
            
            {dropdownOpen && (
              <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-hidden flex flex-col">
                <div className="p-2 border-b border-slate-100 bg-slate-50/50">
                  <input
                    type="text"
                    placeholder="Pesquisar..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-indigo-500 font-medium bg-white"
                    autoFocus
                  />
                </div>
                <div className="overflow-y-auto max-h-48 divide-y divide-slate-50">
                  {filteredBoats.length === 0 ? (
                    <div className="p-3 text-xs text-slate-400 text-center">Nenhuma embarcação encontrada</div>
                  ) : (
                    filteredBoats.map(b => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setSelectedBoatId(b.id);
                          setDropdownOpen(false);
                          setSearchQuery('');
                        }}
                        className={`w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-between ${b.id === selectedBoatId ? 'bg-indigo-50 text-indigo-600 hover:bg-indigo-50' : 'text-slate-700'}`}
                      >
                        <span className="truncate pr-2">{getBoatCode(b)}</span>
                        {b.id === selectedBoatId && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="md:col-span-2 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase block leading-none mb-1">Mês Selecionado</span>
            <span className="font-bold text-slate-800 text-sm">
              {MONTH_NAMES[currentDate.getMonth()]} {currentDate.getFullYear()}
            </span>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              onClick={() => stepMonth(-1)}
              className="p-1.5 hover:bg-white bg-slate-100 border border-slate-200/65 rounded-lg text-slate-700 cursor-pointer"
              title="Mês Anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentDate(new Date())}
              className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:border-slate-350 rounded cursor-pointer"
            >
              Mês Atual
            </button>
            <button
              onClick={() => stepMonth(1)}
              className="p-1.5 hover:bg-white bg-slate-100 border border-slate-200/65 rounded-lg text-slate-700 cursor-pointer"
              title="Próximo Mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Month closed dates notice */}
      {monthClosedDates.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs text-rose-900">
          <span className="inline-flex items-center gap-1.5 font-extrabold uppercase tracking-wider text-[10px] text-rose-700">
            <CalendarOff className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            Marina fechada em {MONTH_NAMES[currentDate.getMonth()]}:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {monthClosedDates.map((item) => (
              <span
                key={item.data}
                className="inline-flex items-center gap-1 bg-white border border-rose-200 px-2 py-0.5 rounded-md text-[11px] font-bold text-rose-800"
              >
                <span className="font-mono">{formatClosedDateShortBR(item.data)}</span>
                {item.motivo && <span className="font-medium text-rose-700">• {item.motivo}</span>}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Month Grid Output — Desktop */}
      <div className="hidden md:block border border-slate-200 rounded-xl overflow-hidden shadow-xs bg-white">
        
        {/* Days of week titles */}
        <div className="grid grid-cols-7 bg-slate-50/70 border-b border-slate-100 text-center py-2.5">
          {WEEKDAYS.map(day => (
            <span key={day} className="text-xs font-bold text-slate-500">{day}</span>
          ))}
        </div>

        {/* Days list */}
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 border-l border-t border-slate-50">
          {gridDates.map((date) => {
            const dateStr = toLocalDateIso(date);
            const isCurrentMonth = date.getMonth() === currentDate.getMonth();
            const status = getDayStatus(date);
            const isToday = dateStr === toLocalDateIso(new Date());
            const isSpecialClosed = status?.type === 'special_closed';

            return (
              <div 
                key={dateStr}
                className={`min-h-[76px] p-1.5 flex flex-col justify-between transition-colors ${
                  isSpecialClosed
                    ? isCurrentMonth ? 'bg-rose-50/80 hover:bg-rose-50' : 'bg-rose-50/40 text-slate-400'
                    : isCurrentMonth ? 'bg-white hover:bg-slate-50/30' : 'bg-slate-50/30 text-slate-300'
                }`}
              >
                {/* Day num */}
                <div className="flex justify-center">
                  <span className={`text-[11px] font-bold font-sans flex items-center justify-center p-1 w-6 h-6 rounded-full ${
                    isToday 
                      ? 'bg-sky-600 text-white font-extrabold shadow-xs' 
                      : isCurrentMonth ? 'text-slate-800' : 'text-slate-400'
                  }`}>
                    {date.getDate()}
                  </span>
                </div>

                {/* Pill display element copy-paste visual */}
                {status ? (
                  <div className="mt-1 space-y-0.5">
                    <div
                      className={`py-1 px-1 rounded text-[9px] font-extrabold text-center text-white line-clamp-1 uppercase leading-none ${
                        status.type === 'special_closed' || status.type === 'closed'
                          ? 'bg-red-600'
                          : status.type === 'canceled'
                            ? 'bg-slate-400 line-through opacity-75'
                            : status.type === 'confirmed'
                              ? 'bg-emerald-600 font-extrabold'
                              : 'bg-orange-500'
                      }`}
                      title={status.sublabel ? `${status.label}: ${status.sublabel}` : status.label}
                    >
                      {status.label}
                    </div>
                    {status.type === 'special_closed' && status.sublabel && (
                      <div
                        className="text-[9px] font-bold text-rose-800 text-center line-clamp-2 leading-tight px-0.5"
                        title={status.sublabel}
                      >
                        {status.sublabel}
                      </div>
                    )}
                    {status.specialClosedMotivo && (
                      <div
                        className="py-0.5 px-1 rounded bg-red-600 text-white text-[8px] font-extrabold text-center uppercase leading-none line-clamp-1"
                        title={`Marina fechada: ${status.specialClosedMotivo}`}
                      >
                        MARINA FECHADA
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-4"></div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile Interactive Calendar + Chronological Schedule List */}
      {(() => {
        const monthAgendaEntries = gridDates
          .filter(d => d.getMonth() === currentDate.getMonth())
          .map(d => ({ date: d, dateStr: toLocalDateIso(d), status: getDayStatus(d) }))
          .filter(item => item.status && item.status.type !== 'closed');
        const activeMobileDateObj = gridDates.find(d => toLocalDateIso(d) === selectedMobileDateStr);
        const activeMobileStatus = activeMobileDateObj ? getDayStatus(activeMobileDateObj) : null;

        return (
          <div className="md:hidden space-y-4">
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs">
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-100 text-center py-2">
                {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, idx) => (
                  <span key={idx} className="text-[11px] font-bold text-slate-500">{day}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-px bg-slate-100">
                {gridDates.map((date) => {
                  const dateStr = toLocalDateIso(date);
                  const isCurrentMonth = date.getMonth() === currentDate.getMonth();
                  const status = getDayStatus(date);
                  const isToday = dateStr === toLocalDateIso(new Date());
                  const isSelected = dateStr === selectedMobileDateStr;
                  const barColor = !status
                    ? null
                    : status.type === 'special_closed' || status.type === 'closed'
                      ? 'bg-red-500'
                      : status.type === 'canceled'
                        ? 'bg-slate-400'
                        : status.type === 'confirmed'
                          ? 'bg-emerald-500'
                          : 'bg-orange-500';

                  return (
                    <button
                      type="button"
                      key={dateStr}
                      onClick={() => setSelectedMobileDateStr(dateStr)}
                      className={`min-h-[48px] p-1 flex flex-col items-center justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50 ring-2 ring-inset ring-indigo-600'
                          : status?.type === 'special_closed'
                            ? isCurrentMonth ? 'bg-rose-50/70' : 'bg-rose-50/30'
                            : isCurrentMonth ? 'bg-white' : 'bg-slate-50/60'
                      }`}
                    >
                      <span className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday
                          ? 'bg-sky-600 text-white'
                          : isSelected
                            ? 'text-indigo-700'
                            : isCurrentMonth ? 'text-slate-800' : 'text-slate-300'
                      }`}>
                        {date.getDate()}
                      </span>
                      {barColor ? (
                        <span className={`w-6 h-1.5 rounded-full ${barColor}`} />
                      ) : (
                        <span className="h-1.5" />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 px-3 py-2 bg-slate-50 border-t border-slate-100 text-[10px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-1.5 rounded-full bg-emerald-500" /> Confirmado</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-1.5 rounded-full bg-orange-500" /> Agendado</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-1.5 rounded-full bg-red-500" /> Fechado</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-1.5 rounded-full bg-slate-400" /> Cancelado</span>
              </div>
            </div>

            {/* Selected Day Card */}
            {activeMobileDateObj && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 capitalize">
                    {activeMobileDateObj.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}
                  </span>
                  {activeMobileStatus ? (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase text-white ${
                      activeMobileStatus.type === 'special_closed' || activeMobileStatus.type === 'closed'
                        ? 'bg-red-600'
                        : activeMobileStatus.type === 'canceled'
                          ? 'bg-slate-500'
                          : activeMobileStatus.type === 'confirmed'
                            ? 'bg-emerald-600'
                            : 'bg-orange-500'
                    }`}>
                      {activeMobileStatus.type === 'confirmed'
                        ? 'Confirmado'
                        : activeMobileStatus.type === 'active'
                          ? 'Agendado'
                          : activeMobileStatus.type === 'canceled'
                            ? 'Cancelado'
                            : activeMobileStatus.type === 'special_closed'
                              ? 'Marina Fechada'
                              : 'Fechado'}
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      Livre
                    </span>
                  )}
                </div>
                {activeMobileStatus ? (
                  <div className="text-xs text-slate-700 font-semibold">
                    {activeMobileStatus.label}
                    {activeMobileStatus.sublabel && (
                      <p className="text-[11px] text-rose-700 font-medium mt-0.5">{activeMobileStatus.sublabel}</p>
                    )}
                    {activeMobileStatus.specialClosedMotivo && (
                      <p className="text-[11px] text-rose-700 font-medium mt-0.5">
                        Marina fechada: {activeMobileStatus.specialClosedMotivo}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Nenhuma saída ou bloqueio registrado para esta embarcação.</p>
                )}
              </div>
            )}

            {/* Chronological Month Events List */}
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  Escala do Mês ({monthAgendaEntries.length})
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  {MONTH_NAMES[currentDate.getMonth()]}
                </span>
              </div>
              {monthAgendaEntries.length === 0 ? (
                <p className="p-4 text-center text-xs text-slate-400">
                  Nenhuma reserva ou feriado cadastrado neste mês para {boatCode}.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {monthAgendaEntries.map(({ date, dateStr, status }) => (
                    <button
                      type="button"
                      key={dateStr}
                      onClick={() => setSelectedMobileDateStr(dateStr)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                        selectedMobileDateStr === dateStr ? 'bg-indigo-50/70' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-lg bg-slate-100 text-slate-800 font-mono text-xs font-bold flex flex-col items-center justify-center shrink-0">
                          {String(date.getDate()).padStart(2, '0')}
                          <span className="text-[9px] uppercase text-slate-500 font-sans">
                            {WEEKDAYS[date.getDay()].replace('.', '')}
                          </span>
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">{status?.label}</p>
                          {status?.sublabel && (
                            <p className="text-[11px] text-rose-700 truncate">{status.sublabel}</p>
                          )}
                        </div>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${
                        status?.type === 'special_closed'
                          ? 'bg-red-600'
                          : status?.type === 'canceled'
                            ? 'bg-slate-400'
                            : status?.type === 'confirmed'
                              ? 'bg-emerald-600'
                              : 'bg-orange-500'
                      }`}>
                        {status?.type === 'confirmed'
                          ? 'Conf.'
                          : status?.type === 'active'
                            ? 'Agend.'
                            : status?.type === 'canceled'
                              ? 'Canc.'
                              : 'Fechado'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Hidden render target canvas for true export */}
      <canvas ref={canvasRef} className="hidden" />

      {imageUrl ? (
        <div className="space-y-3 border border-dashed border-indigo-200 bg-indigo-50/20 rounded-2xl p-3.5 sm:p-5 shadow-inner transition-all duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100/60 pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-800 flex items-center">
                <Sparkles className="w-4 h-4 mr-1.5 text-indigo-500 animate-pulse shrink-0" />
                Tabela em Imagem (WhatsApp)
              </span>
              <button
                type="button"
                onClick={() => setShowImagePreview(prev => !prev)}
                className="md:hidden px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{showImagePreview ? 'Ocultar' : 'Ver Imagem'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showImagePreview ? 'rotate-180' : ''}`} />
              </button>
            </div>
            <span className="hidden md:inline text-[10px] text-indigo-750 font-medium">
              👉 Clique com o botão direito sobre a imagem abaixo e selecione <strong className="font-bold underline">"Copiar imagem"</strong> ou toque e segure no celular!
            </span>
          </div>
          <div className={`${showImagePreview ? 'flex' : 'hidden md:flex'} bg-white p-2 sm:p-2.5 border border-slate-200/80 rounded-xl overflow-hidden justify-center shadow-xs`}>
            <img 
              referrerPolicy="no-referrer"
              src={imageUrl} 
              className="w-full h-auto max-w-4xl cursor-pointer hover:opacity-98 transition-all duration-150 rounded-lg hover:shadow-xs" 
              alt={`Tabela Mensal - ${boatCode}`}
              title="Clique com o botão direito e escolha 'Copiar imagem' para mandar no WhatsApp"
            />
          </div>
        </div>
      ) : (
        <div className="text-center py-6 bg-slate-50/65 rounded-xl text-slate-400 text-xs border border-dashed border-slate-200">
          Gerando imagem para o WhatsApp...
        </div>
      )}

      <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-100 flex items-start space-x-2.5">
        <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <p className="text-[11px] text-slate-500 leading-normal">
          💡 <strong>Dica de Uso:</strong> Use o botão <strong>"Copiar Imagem"</strong> para salvar a escala completa na memória do seu dispositivo. Cole de forma imediata (Ctrl+V / Command+V) nas janelas do WhatsApp Web com marinheiros ou sócios da embarcação!
        </p>
      </div>
    </div>
  );
}
