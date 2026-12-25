import React, { useState, useEffect, useRef, useMemo } from 'react';
import { getBoatCode } from '../utils/boatUtils';
import {
  LogOut, Ship, Clock, CheckCircle2, Droplets, ArrowRight, Loader2, Camera, Navigation, Anchor,
  Check, ChevronLeft, ChevronRight, ClipboardList, X, Layers, Truck, Shield, Home, Menu,
  CalendarDays, Settings, Volume2, VolumeX, LifeBuoy, Flame, Calendar, Banknote, QrCode,
  CreditCard, Building2, Wrench, Printer, Wallet, Users, Compass, MapPin, Package, Edit3, Trash2,
  PanelLeftClose, PanelLeftOpen, AlertTriangle, RefreshCw
} from 'lucide-react';
import { analyzeReservaAcessorios, aggregateDayAcessorios } from '../utils/acessoriosUtils';
import { formatDurationCompact, normalizeHHMM, parseHHMM } from '../utils/pierForecastUtils';
import MarinaFilaPierView from './MarinaFilaPierView';
import Logo from './Logo';
import { io } from 'socket.io-client';
import { logAction, chamadoDB } from '../db';
import { initAudioUnlock, playMarinaBeep, isSoundEnabled, setSoundEnabled } from '../utils/marinaNotifications';
import MarinaChecklistsView from './MarinaChecklistsView';
import MarinaFuelView from './MarinaFuelView';
import MarinaTanksView from './MarinaTanksView';
import MarinaChamadosView from './MarinaChamadosView';
import MarinaCaixaView from './MarinaCaixaView';
import MarinaEmbarcacoesPage from './MarinaEmbarcacoesPage';
import MarinaClientesPage from './MarinaClientesPage';
import MarinaAgendamentosView from './MarinaAgendamentosView';
import AdicionarFilaModal from './AdicionarFilaModal';
import ControleFolgasPage from './ControleFolgasPage';
import ControleAtividadesPage from './ControleAtividadesPage';
import AvisosSaidaPage from './AvisosSaidaPage';
import SettingsPage from './SettingsPage';
import PlanoNavegacaoModal from './PlanoNavegacaoModal';
import EditarPlanoNavegacaoModal from './EditarPlanoNavegacaoModal';
import RemoverFilaConfirmModal from './RemoverFilaConfirmModal';
import { getFuelInventory } from '../utils/fuelInventory';
import { getFuelPrice, isPartnerFuelEntity, PECAS_SERVICOS_CLIENT_ID, type PartnerFuelPrices } from '../utils/constants';
import { getTodayLocalYMD } from '../utils/fuelTransactionUtils';
import { uploadPhotoToStorage } from '../utils/checklistStorage';
import {
  EMPTY_MARINA_FINANCIAL_BLOCKS,
  fetchMarinaFinancialBlocks,
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
} from '../utils/marinaFinancialStatus';
import {
  FinancialLaunchAlertBox,
  FinancialStatusBadge,
} from './shared/FinancialStatusBadge';
import refFrente from '../assets/images/checklist/frente.png';
import refTras from '../assets/images/checklist/tras.png';
import refEsquerda from '../assets/images/checklist/esquerda.png';
import refDireita from '../assets/images/checklist/direita.png';
import refPainel from '../assets/images/checklist/painel.png';
import refCasco from '../assets/images/checklist/casco.png';
import {
  PageHeader,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Button,
  Badge,
  Input,
  Textarea,
  Label,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  EmptyState,
  useConfirm,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface MarinaDashboardProps {
  onLogout?: () => void;
  operadorNome?: string;
  embedded?: boolean;
}

const CHECKLIST_ANGLES = [
  { id: 'proa', label: 'Proa (Frente)', icon: Navigation, refImage: refFrente },
  { id: 'popa', label: 'Popa (Motor/Traseira)', icon: Anchor, refImage: refTras },
  { id: 'bombordo', label: 'Lateral Esquerda', icon: Camera, refImage: refEsquerda },
  { id: 'estibordo', label: 'Lateral Direita', icon: Camera, refImage: refDireita },
  { id: 'painel', label: 'Interior / Painel', icon: Ship, refImage: refPainel },
  { id: 'casco', label: 'Casco (Ângulo Inferior)', icon: Layers, refImage: refCasco }
];

const getFormattedDate = (date: Date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const parseTimeToMinutes = (timeStr?: string | null): number | null => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  if (!trimmed || trimmed === 'Não informada' || trimmed === 'Sem previsão' || trimmed === '--:--') return null;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hh = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  if (isNaN(hh) || isNaN(mm)) return null;
  return hh * 60 + mm;
};

function ZoomableImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [scale, setScale] = useState(1);
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={{ transform: `scale(${scale})`, transition: 'transform 0.2s ease-in-out' }}
      onClick={() => setScale(s => s === 1 ? 2 : 1)}
    />
  );
}

export default function MarinaDashboard({ onLogout, operadorNome, embedded = false }: MarinaDashboardProps) {
  const { confirm, ConfirmDialogElement } = useConfirm();

  const [data, setData] = useState<any>(() => {
    try {
      const cached = localStorage.getItem('marina_data_cache');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<boolean>(() => {
    try {
      return !localStorage.getItem('marina_data_cache');
    } catch {
      return true;
    }
  });
  const [error, setError] = useState('');

  const [selectedDate, setSelectedDate] = useState<string>(getFormattedDate(new Date()));
  const dataRef = useRef(data);
  dataRef.current = data;

  const recentLocalUpdates = useRef<Map<string, number>>(new Map());
  const lastFetchTimeRef = useRef<number>(Date.now());

  const showToast = (msg: string, type: 'info' | 'success' | 'warning' = 'info') => {
    if (type === 'success') toast.success(msg);
    else if (type === 'warning') toast.warning(msg);
    else toast.info(msg);
  };

  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [isSoundActive, setIsSoundActive] = useState<boolean>(() => isSoundEnabled());

  const handleToggleSound = () => {
    const next = !isSoundActive;
    setIsSoundActive(next);
    setSoundEnabled(next);
    if (next) {
      playMarinaBeep('reserva');
      showToast('Alertas sonoros ativados', 'success');
    } else {
      showToast('Alertas sonoros desativados', 'info');
    }
  };

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  type MarinaTabType = 'home' | 'operacao' | 'chamados' | 'embarcacoes-clientes' | 'clientes' | 'embarcacoes' | 'checklists' | 'agendamentos' | 'folgas' | 'atividades' | 'aviso-saida' | 'combustivel' | 'tanques' | 'configuracoes' | 'caixa';
  const [activeTab, setActiveTab] = useState<MarinaTabType>(() => {
    try {
      const saved = localStorage.getItem('marina_active_tab') as MarinaTabType;
      const validTabs: MarinaTabType[] = ['home', 'operacao', 'chamados', 'embarcacoes-clientes', 'clientes', 'embarcacoes', 'checklists', 'agendamentos', 'folgas', 'atividades', 'aviso-saida', 'combustivel', 'tanques', 'configuracoes', 'caixa'];
      return saved && validTabs.includes(saved) ? saved : 'home';
    } catch {
      return 'home';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('marina_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  const [selectedReserva, setSelectedReserva] = useState<any>(null);
  const [checklistMode, setChecklistMode] = useState<'descida' | 'subida'>('descida');
  const [checklistFotos, setChecklistFotos] = useState<Record<string, string[]>>({});
  const [checklistObservacoes, setChecklistObservacoes] = useState('');
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [uploadingAngle, setUploadingAngle] = useState<string | null>(null);
  const [fuelModalOpen, setFuelModalOpen] = useState(false);
  const [liters, setLiters] = useState('');
  const [paymentType, setPaymentType] = useState('pix');
  const [comprovanteUrl, setComprovanteUrl] = useState<string | null>(null);
  const [fuelAction, setFuelAction] = useState<'only_fuel' | 'fuel_and_pay'>('only_fuel');
  const [fuelObservacao, setFuelObservacao] = useState('');
  const [partnerFuelPrices, setPartnerFuelPrices] = useState<PartnerFuelPrices>({ passeios_vale: 9, mexicano: 9, pecas_servicos: 9 });
  const [isUploadingComprovante, setIsUploadingComprovante] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [detailsReserva, setDetailsReserva] = useState<any>(null);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [editingDetailsTimes, setEditingDetailsTimes] = useState(false);
  const [detailsEditSaida, setDetailsEditSaida] = useState('');
  const [detailsEditChegada, setDetailsEditChegada] = useState('');
  const [isSavingDetailsTimes, setIsSavingDetailsTimes] = useState(false);
  const [planoNavegacaoReserva, setPlanoNavegacaoReserva] = useState<any>(null);
  const [editingPlanoReserva, setEditingPlanoReserva] = useState<any>(null);
  const [removingReserva, setRemovingReserva] = useState<any>(null);
  const [isAddFilaOpen, setIsAddFilaOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ urls: string[]; currentIndex: number; title: string } | null>(null);
  const [boatBlocks, setBoatBlocks] = useState<MarinaFinancialBlocksMap>(EMPTY_MARINA_FINANCIAL_BLOCKS);
  const [isRefreshingFinance, setIsRefreshingFinance] = useState(false);

  const fetchBoatBlocks = async (forceRefresh = false): Promise<MarinaFinancialBlocksMap | null> => {
    setIsRefreshingFinance(true);
    try {
      const result = await fetchMarinaFinancialBlocks(forceRefresh);
      if (result) setBoatBlocks(result);
      return result;
    } finally {
      setIsRefreshingFinance(false);
    }
  };

  const parseFotos = (fotos: any, fallbackFotos?: any): string[] => {
    const extract = (val: any): string[] => {
      if (!val) return [];
      let result: any[] = [];
      if (Array.isArray(val)) {
        result = val;
      } else if (typeof val === 'object') {
        Object.values(val).forEach((entry) => {
          if (Array.isArray(entry)) result.push(...entry);
          else result.push(entry);
        });
      } else if (typeof val === 'string') {
        try {
          const parsed = JSON.parse(val);
          if (Array.isArray(parsed)) result = parsed;
          else if (parsed && typeof parsed === 'object') {
            Object.values(parsed).forEach((entry) => {
              if (Array.isArray(entry)) result.push(...entry);
              else result.push(entry);
            });
          }
        } catch {
          result = val.split(',').map((s: string) => s.trim()).filter(Boolean);
        }
      }
      return result.filter(url => typeof url === 'string' && url.trim().length > 0 && !url.startsWith('blob:'));
    };
    const primary = extract(fotos);
    if (primary.length > 0 || !fallbackFotos) return primary;
    return extract(fallbackFotos);
  };

  useEffect(() => {
    initAudioUnlock();
    fetchData(true);
    void fetchBoatBlocks(false);

    const handleGlobalDragOver = (e: DragEvent) => e.preventDefault();
    const handleGlobalDrop = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', handleGlobalDragOver);
    window.addEventListener('drop', handleGlobalDrop);

    const token = localStorage.getItem('admin_token');
    const socket = io(window.location.origin, {
      path: '/socket.io',
      auth: { token: token || undefined },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 25,
      reconnectionDelay: 1000
    });

    let isInitialSocketConnect = true;
    socket.on('connect', () => {
      setIsSocketConnected(true);
      if (!isInitialSocketConnect || dataRef.current) {
        void fetchData(false, true);
      }
      isInitialSocketConnect = false;
    });

    socket.on('disconnect', () => {
      setIsSocketConnected(false);
    });

    socket.on('connect_error', (err) => {
      console.warn('[MarinaDashboard] Socket connection error:', err.message);
      setIsSocketConnected(false);
    });

    socket.on('marina_update', (payload: any) => {
      console.log('[MarinaDashboard] Socket marina_update recebido:', payload);
      const { action } = payload || {};
      const reservationData = payload?.reservation || payload?.data;

      if (reservationData?.id && recentLocalUpdates.current.has(reservationData.id)) {
        const time = recentLocalUpdates.current.get(reservationData.id)!;
        if (Date.now() - time < 5000) {
          recentLocalUpdates.current.delete(reservationData.id);
          return;
        }
        recentLocalUpdates.current.delete(reservationData.id);
      }

      try {
        if (action === 'cancel') {
          playMarinaBeep('alerta');
        } else if (action === 'new') {
          playMarinaBeep('reserva');
        }
      } catch (err) {
        console.warn('[MarinaDashboard] Falha ao reproduzir áudio:', err);
      }

      if (action === 'reorder' && Array.isArray(payload?.ordenacao)) {
        const orderMap = new Map<string, number>();
        for (const item of payload.ordenacao) {
          if (item?.id && typeof item.posicaoFila === 'number') {
            orderMap.set(item.id, item.posicaoFila);
          }
        }
        if (orderMap.size > 0) {
          setData((prev: any) => {
            if (!prev) return prev;
            return {
              ...prev,
              reservations: (prev.reservations || []).map((r: any) =>
                orderMap.has(r.id) ? { ...r, posicaoFila: orderMap.get(r.id) } : r
              )
            };
          });
        }
        return;
      }

      if (reservationData && reservationData.id) {
        const reservation = reservationData;
        setData((prev: any) => {
          if (!prev) return prev;
          let updatedReservations = [...(prev.reservations || [])];

          if (action === 'delete') {
            updatedReservations = updatedReservations.filter((r: any) => r.id !== reservation.id);
          } else if (action === 'new') {
            const exists = updatedReservations.some((r: any) => r.id === reservation.id);
            if (!exists) {
              updatedReservations.push(reservation);
            }
          } else {
            const idx = updatedReservations.findIndex((r: any) => r.id === reservation.id);
            if (idx >= 0) {
              updatedReservations[idx] = { ...updatedReservations[idx], ...reservation };
            } else {
              updatedReservations.push(reservation);
            }
          }

          return { ...prev, reservations: updatedReservations };
        });

        const boat = dataRef.current?.boats?.find((b: any) => b.id === reservation.embarcacaoId);
        const boatLabel = reservation.embarcacaoNome || (boat ? getBoatCode(boat) : null) || boat?.nome || reservation.modeloAvulso || reservation.embarcacaoId || 'Embarcação';
        const clientLabel = reservation.clienteNome || reservation.nomeAvulso || '';
        const clientSuffix = clientLabel ? ` (${clientLabel})` : '';

        const acToastInfo = analyzeReservaAcessorios(reservation, undefined, boat);
        const checkinSuffix =
          acToastInfo.status === 'com_acessorios'
            ? ` • Acessórios: ${acToastInfo.textSummary}`
            : acToastInfo.status === 'sem_acessorios_confirmado'
              ? ' • Sem acessórios'
              : '';

        const messages: Record<string, { msg: string; type: 'info' | 'success' | 'warning' }> = {
          new: { msg: `Nova reserva na fila: ${boatLabel}${clientSuffix}`, type: 'info' },
          checkin: { msg: `Check-in confirmado: ${boatLabel}${clientSuffix}${checkinSuffix}`, type: 'success' },
          cancel: { msg: `Reserva cancelada: ${boatLabel}${clientSuffix}`, type: 'warning' },
          upsert: { msg: `Reserva atualizada: ${boatLabel}${clientSuffix}`, type: 'info' },
          status: { msg: `Status atualizado: ${boatLabel}`, type: 'info' },
          update: { msg: `Reserva atualizada: ${boatLabel}`, type: 'info' },
          delete: { msg: `Reserva removida da fila`, type: 'warning' },
        };

        const info = messages[action] || { msg: `Atualização: ${boatLabel}`, type: 'info' as const };
        showToast(info.msg, info.type);
      } else {
        showToast('Fila do Píer atualizada em tempo real', 'info');
      }
    });

    socket.on('chamado_update', () => fetchData());
    socket.on('fuel_inventory_updated', () => fetchData());
    socket.on('fuel_faturas_updated', () => {
      void fetchData(false, true, true);
    });
    socket.on('fuel_partners_config_updated', () => {
      void fetchData(false, true, true);
    });
    socket.on('marina_caixa_update', () => fetchData());
    socket.on('finance_updated', () => {
      void fetchBoatBlocks(true);
      void fetchData(false, true, true);
    });

    const handleFinanceUpdatedWindow = () => {
      void fetchBoatBlocks(true);
    };
    window.addEventListener('finance_updated', handleFinanceUpdatedWindow);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (Date.now() - lastFetchTimeRef.current > 15 * 1000) {
          void fetchData(false, true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const syncInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchData(false, true);
      }
    }, 30000);

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener('dragover', handleGlobalDragOver);
      window.removeEventListener('drop', handleGlobalDrop);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('finance_updated', handleFinanceUpdatedWindow);
      socket.disconnect();
    };
  }, []);

  const chartDays = useMemo(() => {
    const dayLabels = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
    const today = new Date();
    const currentDayOfWeek = today.getDay();
    const mondayOffset = currentDayOfWeek === 0 ? -6 : 1 - currentDayOfWeek;
    const monday = new Date(today);
    monday.setDate(today.getDate() + mondayOffset);

    return dayLabels.map((dayName, index) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + index);
      const dateStr = d.toISOString().split('T')[0];
      const count = (data?.reservations || []).filter((r: any) => r.data === dateStr && r.status !== 'cancelado').length;
      return { dayName, dateStr, count };
    });
  }, [data?.reservations]);

  const chartPoints = useMemo(() => {
    const maxVal = Math.max(5, ...chartDays.map(d => d.count));
    const width = 500;
    const paddingX = 40;
    const stepX = (width - 2 * paddingX) / (chartDays.length - 1);

    return chartDays.map((d, i) => {
      const x = Math.round(paddingX + i * stepX);
      const y = Math.round(115 - (d.count / maxVal) * 85);
      return { ...d, x, y };
    });
  }, [chartDays]);

  const chartPathD = useMemo(() => {
    if (chartPoints.length === 0) return '';
    let d = `M ${chartPoints[0].x},${chartPoints[0].y}`;
    for (let i = 0; i < chartPoints.length - 1; i++) {
      const p0 = chartPoints[i];
      const p1 = chartPoints[i + 1];
      const dx = (p1.x - p0.x) / 2.5;
      d += ` C ${p0.x + dx},${p0.y} ${p1.x - dx},${p1.y} ${p1.x},${p1.y}`;
    }
    return d;
  }, [chartPoints]);

  const chartFillD = useMemo(() => {
    if (!chartPathD || chartPoints.length === 0) return '';
    const firstX = chartPoints[0].x;
    const lastX = chartPoints[chartPoints.length - 1].x;
    return `${chartPathD} L ${lastX},135 L ${firstX},135 Z`;
  }, [chartPathD, chartPoints]);

  const operationalEfficiency = useMemo(() => {
    const dayReservations = (data?.reservations || []).filter(
      (r: any) => r.data === selectedDate && r.status !== 'cancelado' && r.origem !== 'passeios_vale'
    );

    const totalAgendados = dayReservations.length;
    const descidasRealizadas = dayReservations.filter((r: any) => !!r.horaDescida);

    const descidasComPrevisao = descidasRealizadas.filter((r: any) => {
      const descidaMin = parseTimeToMinutes(r.horaDescida);
      const prevMin = parseTimeToMinutes(r.previsaoSaida);
      return descidaMin !== null && prevMin !== null;
    });

    const descidasAntesOuNoHorario = descidasComPrevisao.filter((r: any) => {
      const descidaMin = parseTimeToMinutes(r.horaDescida)!;
      const prevMin = parseTimeToMinutes(r.previsaoSaida)!;
      return descidaMin <= prevMin;
    });

    const descidasAtrasadas = descidasComPrevisao.length - descidasAntesOuNoHorario.length;

    const percentual = descidasRealizadas.length === 0
      ? 0
      : descidasComPrevisao.length > 0
        ? Math.round((descidasAntesOuNoHorario.length / descidasComPrevisao.length) * 100)
        : 100;

    return {
      totalAgendados,
      totalDescidas: descidasRealizadas.length,
      totalComPrevisao: descidasComPrevisao.length,
      antesDoHorario: descidasAntesOuNoHorario.length,
      atrasadas: descidasAtrasadas,
      percentual,
      temDados: descidasRealizadas.length > 0
    };
  }, [data?.reservations, selectedDate]);

  const fetchData = async (isInitial = false, isSilent = false, forceRefresh = false) => {
    if (isInitial && !dataRef.current && !isSilent) setLoading(true);
    try {
      const url = (forceRefresh || isInitial) ? '/api/db/pull?forceRefresh=true' : '/api/db/pull';
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('Falha ao obter dados.');
      const json = await res.json();
      lastFetchTimeRef.current = Date.now();
      setData(json);
      void fetchBoatBlocks(forceRefresh);
      try {
        localStorage.setItem('marina_data_cache', JSON.stringify(json));
      } catch {
        try {
          localStorage.removeItem('marina_data_cache');
        } catch {}
      }
    } catch (err: any) {
      if (!dataRef.current) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const openChecklistForDescida = (reserva: any) => {
    setSelectedReserva(reserva);
    setChecklistMode('descida');
    setChecklistFotos({});
    setChecklistObservacoes('');
    setChecklistOpen(true);
  };

  const openChecklistForSubida = (reserva: any) => {
    if (!reserva.horaChegada && reserva.statusMarina !== 'chegada') {
      toast.warning('O checklist de subida só pode ser realizado na aba Retornaram, após o abastecimento da embarcação.');
      return;
    }
    setSelectedReserva(reserva);
    setChecklistMode('subida');
    setChecklistFotos({});
    setChecklistObservacoes('');
    setChecklistOpen(true);
  };

  const openFuelForChegada = (reserva: any) => {
    setSelectedReserva(reserva);
    setLiters(reserva.abastecimentoLitros || '');
    const pType = isPartnerFuelEntity({
      clienteId: reserva.clienteId,
      embarcacaoId: reserva.embarcacaoId,
      origem: reserva.origem,
      metodoPagamento: reserva.abastecimentoFormaPagamento,
    });
    if (pType === 'passeios_vale') {
      setPaymentType('fatura_passeios_vale');
      setFuelAction('only_fuel');
    } else if (pType === 'mexicano') {
      setPaymentType('fatura_mexicano');
      setFuelAction('only_fuel');
    } else if (pType === 'pecas_servicos') {
      setPaymentType('fatura_pecas_servicos');
      setFuelAction('only_fuel');
    } else {
      setPaymentType(reserva.abastecimentoFormaPagamento || 'pix');
      setFuelAction(reserva.abastecimentoStatusCobranca === 'pago' ? 'fuel_and_pay' : 'only_fuel');
    }
    setFuelObservacao(reserva.abastecimentoObservacao || '');
    setComprovanteUrl(reserva.abastecimentoComprovanteUrl || null);
    setFuelModalOpen(true);
    const token = localStorage.getItem('admin_token');
    if (token) {
      fetch('/api/fuel/partners-context', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((ctx) => {
          if (ctx?.prices) {
            setPartnerFuelPrices({
              passeios_vale: Number(ctx.prices.passeios_vale) || 9,
              mexicano: Number(ctx.prices.mexicano) || 9,
              pecas_servicos: Number(ctx.prices.pecas_servicos) || 9,
            });
          }
        })
        .catch(() => {});
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>, angleId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingAngle(angleId);
    try {
      const imageUrl = await uploadPhotoToStorage(file);
      setChecklistFotos(prev => ({ ...prev, [angleId]: [...(prev[angleId] || []), imageUrl] }));
    } catch (err) {
      toast.error('Erro ao fazer upload da foto.');
    } finally {
      setUploadingAngle(null);
    }
  };

  const handleUploadComprovante = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingComprovante(true);
    const formData = new FormData();
    formData.append('comprovante', file);

    try {
      const res = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
        body: formData
      });

      const json = await res.json();
      if (!json.success) throw new Error(json.message);

      setComprovanteUrl(json.url);
    } catch (err) {
      toast.error('Erro ao fazer upload do comprovante.');
    } finally {
      setIsUploadingComprovante(false);
    }
  };

  const proceedChecklist = () => {
    const fotosArray = Object.values(checklistFotos).flat();

    if (checklistMode === 'descida') {
      executeSalvarChecklistDescida(fotosArray);
    } else if (checklistMode === 'subida') {
      executeRegistrarSubida(fotosArray);
    }
  };

  // --- Drag and Drop Handlers ---
  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, reserva: any, originCol: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/json', JSON.stringify({ reservaId: reserva.id, originCol }));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
  };

  const executeMoveReservaToTarget = async (originCol: string, targetCol: string, reserva: any) => {
    if (reserva.abastecimentoLitros > 0 && targetCol !== 'retornaram') {
      const ok = await confirm({
        title: 'Reverter Estágio',
        description: 'Esta embarcação já retornou e possui registros de abastecimento. Retorná-la a um estado anterior manterá esses dados. Deseja continuar?',
        confirmLabel: 'Continuar',
        cancelLabel: 'Cancelar',
      });
      if (!ok) return;
    }

    const currentOperator = operadorNome || 'Gerente';
    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    let updatedReserva = { ...reserva };

    if (targetCol === 'agendados') {
      updatedReserva.statusMarina = 'agendado';
      updatedReserva.horaDescida = null;
      updatedReserva.operadorDescida = null;
      updatedReserva.horaSaida = null;
      updatedReserva.operadorSaida = null;
      updatedReserva.horaChegada = null;
      updatedReserva.operadorChegada = null;
    } else if (targetCol === 'nopier') {
      updatedReserva.statusMarina = 'pier';
      if (!updatedReserva.horaDescida) updatedReserva.horaDescida = horaAtual;
      if (!updatedReserva.operadorDescida) updatedReserva.operadorDescida = currentOperator;
      updatedReserva.horaSaida = null;
      updatedReserva.operadorSaida = null;
      updatedReserva.horaChegada = null;
      updatedReserva.operadorChegada = null;
    } else if (targetCol === 'navegando') {
      updatedReserva.statusMarina = 'saida';
      if (!updatedReserva.horaDescida) updatedReserva.horaDescida = horaAtual;
      if (!updatedReserva.operadorDescida) updatedReserva.operadorDescida = currentOperator;
      if (!updatedReserva.horaSaida) updatedReserva.horaSaida = horaAtual;
      if (!updatedReserva.operadorSaida) updatedReserva.operadorSaida = currentOperator;
      updatedReserva.horaChegada = null;
      updatedReserva.operadorChegada = null;
    }

    recentLocalUpdates.current.set(reserva.id, Date.now());

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.message || 'Não foi possível mover a embarcação.', 'warning');
        void fetchBoatBlocks(true);
        return;
      }

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === reserva.id ? updatedReserva : r)
      }));
      await logAction('Estágio Alterado', `Embarcação movida para: ${targetCol}`, reserva.embarcacaoId, currentOperator);
      showToast('Estágio da embarcação atualizado.', 'info');
    } catch (err) {
      toast.error('Erro ao atualizar o estágio.');
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>, targetCol: string) => {
    e.preventDefault();
    e.stopPropagation();
    const dataStr = e.dataTransfer.getData('application/json');
    if (!dataStr) return;

    try {
      const { reservaId, originCol } = JSON.parse(dataStr);
      if (originCol === targetCol) return;

      const reserva = totalDayReservations.find((r: any) => r.id === reservaId);
      if (!reserva) return;

      if (originCol === 'agendados' && targetCol === 'nopier') {
        await executeRegistrarDescida([], reserva);
      } else if (originCol === 'nopier' && targetCol === 'navegando') {
        await executeMarcarSaida(reserva);
      } else if (targetCol === 'retornaram') {
        openFuelForChegada(reserva);
      } else {
        await executeMoveReservaToTarget(originCol, targetCol, reserva);
      }
    } catch (err) {
      console.error('Erro no drag and drop', err);
    }
  };

  const executeSalvarChecklistDescida = async (fotosChecklistDescida: string[], reservaTarget?: any) => {
    const alvo = reservaTarget || selectedReserva;
    if (!alvo) return;

    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...alvo,
      fotosChecklistDescida: fotosChecklistDescida.length > 0 ? fotosChecklistDescida : alvo.fotosChecklistDescida,
      observacoesChecklistDescida: checklistObservacoes || alvo.observacoesChecklistDescida,
      operadorDescida: alvo.operadorDescida || currentOperator,
    };

    recentLocalUpdates.current.set(alvo.id, Date.now());

    try {
      await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === alvo.id ? updatedReserva : r)
      }));
      await logAction('Checklist', 'Registrou checklist da embarcação (descida)', alvo.embarcacaoId, currentOperator);
      setChecklistOpen(false);
      showToast('Checklist salvo com sucesso!', 'success');
    } catch (err) {
      toast.error('Erro ao salvar checklist.');
    }
  };

  const executeRegistrarDescida = async (fotosChecklistDescida: string[], reservaTarget?: any) => {
    const alvo = reservaTarget || selectedReserva;
    if (!alvo) return;

    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...alvo,
      horaDescida: horaAtual,
      fotosChecklistDescida: fotosChecklistDescida.length > 0 ? fotosChecklistDescida : alvo.fotosChecklistDescida,
      observacoesChecklistDescida: checklistObservacoes || alvo.observacoesChecklistDescida,
      statusMarina: 'pier',
      operadorDescida: currentOperator
    };

    recentLocalUpdates.current.set(alvo.id, Date.now());

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.message || 'Não foi possível registrar a descida.', 'warning');
        void fetchBoatBlocks(true);
        return;
      }

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === alvo.id ? updatedReserva : r)
      }));
      await logAction('Descida', 'Registrou descida da embarcação para o píer', alvo.embarcacaoId, currentOperator);
      setChecklistOpen(false);
      showToast('Embarcação baixada para o píer com sucesso!', 'success');
    } catch (err) {
      toast.error('Erro ao salvar descida.');
    }
  };

  const executeMarcarSaida = async (reserva: any) => {
    const ok = await confirm({
      title: 'Confirmar Saída',
      description: 'Confirmar a saída efetiva da embarcação do pier?',
      confirmLabel: 'Confirmar Saída',
      cancelLabel: 'Cancelar',
    });
    if (!ok) return;

    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...reserva,
      horaSaida: horaAtual,
      statusMarina: 'saida',
      operadorSaida: currentOperator
    };

    recentLocalUpdates.current.set(reserva.id, Date.now());

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.message || 'Não foi possível registrar a saída.', 'warning');
        void fetchBoatBlocks(true);
        return;
      }

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === reserva.id ? updatedReserva : r)
      }));
      await logAction('Saída', 'Marcou saída da embarcação', reserva.embarcacaoId, currentOperator);
      showToast('Saída da embarcação registrada!', 'info');
    } catch (err) {
      toast.error('Erro ao marcar saída.');
    }
  };

  const handleConfirmFuelAndRegisterArrival = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReserva) return;
    if (!liters || Number(liters) < 0) {
      toast.warning('Preencha os litros corretamente.');
      return;
    }

    setIsSubmitting(true);

    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const litersNum = Number(liters) || 0;
    const currentOperator = operadorNome || localStorage.getItem('user_name') || localStorage.getItem('usuario_nome') || 'Gerente';
    const obsClean = fuelObservacao.trim();
    const pType = isPartnerFuelEntity({
      clienteId: selectedReserva.clienteId,
      embarcacaoId: selectedReserva.embarcacaoId,
      origem: selectedReserva.origem,
      metodoPagamento: paymentType,
    });
    const isPartner = Boolean(pType);
    const isAdminBilled = fuelAction === 'fuel_and_pay' && paymentType === 'faturado';
    const isPaidNow = fuelAction === 'fuel_and_pay' && !isAdminBilled && !isPartner && paymentType !== 'fatura_pecas_servicos';
    const finalPaymentMethod = isPartner
      ? (pType === 'passeios_vale' ? 'fatura_passeios_vale' : pType === 'pecas_servicos' ? 'fatura_pecas_servicos' : 'fatura_mexicano')
      : fuelAction === 'fuel_and_pay'
        ? paymentType
        : 'sem_cobranca';
    const unitPrice = getFuelPrice(finalPaymentMethod === 'sem_cobranca' ? 'pix' : finalPaymentMethod, partnerFuelPrices);
    const computedValorTotal = litersNum > 0 && finalPaymentMethod !== 'sem_cobranca'
      ? Math.round(litersNum * unitPrice * 100) / 100
      : null;

    const updatedReserva = {
      ...selectedReserva,
      horaChegada: selectedReserva.horaChegada || horaAtual,
      statusMarina: selectedReserva.statusMarina || 'chegada',
      operadorChegada: selectedReserva.operadorChegada || currentOperator,
      abastecimentoOperador: currentOperator,
      abastecimentoLitros: litersNum > 0 ? litersNum : (selectedReserva.abastecimentoLitros || 0),
      abastecimentoFormaPagamento: litersNum > 0 ? finalPaymentMethod : null,
      abastecimentoValorTotal: computedValorTotal,
      abastecimentoObservacao: obsClean || null,
      abastecimentoComprovanteUrl: comprovanteUrl || selectedReserva.abastecimentoComprovanteUrl || null,
      abastecimentoStatusCobranca: litersNum > 0 ? (isPaidNow ? 'pago' : 'pendente') : (selectedReserva.abastecimentoStatusCobranca || 'sem_abastecimento'),
      abastecimentoDataHora: selectedReserva.abastecimentoDataHora || new Date().toISOString()
    };

    recentLocalUpdates.current.set(selectedReserva.id, Date.now());

    try {
      const saveRes = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      const saveJson = await saveRes.json().catch(() => null);

      const previousLiters = Number(selectedReserva.abastecimentoLitros || 0);
      const diff = litersNum - previousLiters;
      const boatName = selectedReserva.barcoNome || getEmbarcacao(selectedReserva.embarcacaoId)?.nome || 'Embarcação';
      const dataRef = selectedReserva.data || getTodayLocalYMD();

      if (diff > 0) {
        const { consumeFuelForEmbarcacao } = await import('../utils/fuelInventory');
        await consumeFuelForEmbarcacao(diff, boatName, currentOperator, dataRef);
      } else if (diff < 0) {
        const { restoreFuelForEmbarcacao } = await import('../utils/fuelInventory');
        await restoreFuelForEmbarcacao(Math.abs(diff), `Ajuste de abastecimento: ${boatName}`, currentOperator, dataRef);
      }

      setData((prev: any) => {
        const nextRes = prev.reservations.map((r: any) => r.id === updatedReserva.id ? updatedReserva : r);
        const ft = saveJson?.fuelTransaction;
        const currentTx = prev.transacoes || [];
        const nextTx = ft
          ? [ft, ...currentTx.filter((x: any) => x.id !== ft.id)]
          : currentTx;
        return {
          ...prev,
          reservations: nextRes,
          transacoes: nextTx,
        };
      });

      const statusLog = litersNum > 0
        ? (isPartner ? `Fatura ${pType === 'passeios_vale' ? 'Passeios do Vale' : pType === 'pecas_servicos' ? 'Peças e Serviços' : 'El Mexicano'}` : isAdminBilled ? 'Administradora (Conferência)' : isPaidNow ? 'Cobrado imediatamente' : 'Pendente de cobrança')
        : 'Sem abastecimento';
      await logAction('Chegada', `Marcou chegada e abastecimento de ${litersNum}L (${statusLog})${obsClean ? ` · Obs: ${obsClean}` : ''}`, updatedReserva.embarcacaoId, currentOperator);

      setFuelModalOpen(false);
      showToast('Chegada e abastecimento salvos com sucesso!', 'success');
    } catch (err) {
      toast.error('Erro ao salvar chegada.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeRegistrarSubida = async (fotosChecklistSubida: string[], reservaTarget?: any) => {
    const alvo = reservaTarget || selectedReserva;
    if (!alvo) return;
    if (!alvo.horaChegada && alvo.statusMarina !== 'chegada') {
      toast.warning('A subida só pode ser registrada na aba Retornaram, após o abastecimento da embarcação.');
      return;
    }
    setIsSubmitting(true);

    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...alvo,
      horaSubida: horaAtual,
      fotosChecklistSubida: fotosChecklistSubida.length > 0 ? fotosChecklistSubida : alvo.fotosChecklistSubida,
      observacoesChecklistSubida: checklistObservacoes || alvo.observacoesChecklistSubida,
      statusMarina: 'guardada',
      operadorSubida: currentOperator
    };

    recentLocalUpdates.current.set(alvo.id, Date.now());

    try {
      await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === alvo.id ? updatedReserva : r)
      }));

      await logAction('Subida', 'Registrou subida da embarcação (guardada)', alvo.embarcacaoId, currentOperator);

      setChecklistOpen(false);
      showToast(alvo.origem === 'passeios_vale' ? 'Passeio finalizado (embarcação atracada na água).' : 'Embarcação subida e guardada com sucesso!', 'success');
    } catch (err) {
      toast.error('Erro ao salvar subida.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeConfirmarReserva = async (
    reserva: any,
    confirmData: {
      previsaoSaida: string;
      previsaoChegada: string;
      destino: string;
      pessoasABordo: number;
    }
  ) => {
    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...reserva,
      status: 'confirmado',
      statusMarina: reserva.statusMarina || 'agendado',
      previsaoSaida: confirmData.previsaoSaida || reserva.previsaoSaida || '09:00',
      previsaoChegada: confirmData.previsaoChegada || reserva.previsaoChegada || '17:00',
      destino: confirmData.destino || reserva.destino || 'Ilha do Rodeadouro',
      pessoasABordo: confirmData.pessoasABordo || reserva.pessoasABordo || 2
    };

    recentLocalUpdates.current.set(reserva.id, Date.now());

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      const json = await res.json().catch(() => null);
      const syncedReserva = json?.reservation ? { ...updatedReserva, ...json.reservation } : updatedReserva;

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => (r.id === reserva.id ? syncedReserva : r))
      }));
      if (detailsReserva?.id === reserva.id) {
        setDetailsReserva(syncedReserva);
      }

      await logAction('Confirmação', `Confirmou saída da reserva (${confirmData.destino})`, reserva.embarcacaoId, currentOperator);
      showToast('Saída da reserva confirmada com sucesso!', 'success');
    } catch (err) {
      toast.error('Erro ao confirmar reserva.');
    }
  };

  const executeUpdatePrevisao = async (
    reserva: any,
    patch: { previsaoSaida?: string | null; previsaoChegada?: string | null }
  ) => {
    const currentOperator = operadorNome || 'Gerente';
    const updatedReserva = {
      ...reserva,
      previsaoSaida:
        patch.previsaoSaida !== undefined
          ? patch.previsaoSaida || null
          : reserva.previsaoSaida,
      previsaoChegada:
        patch.previsaoChegada !== undefined
          ? patch.previsaoChegada || null
          : reserva.previsaoChegada
    };

    recentLocalUpdates.current.set(reserva.id, Date.now());

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });
      if (!res.ok) throw new Error('Falha ao atualizar previsão.');
      const json = await res.json().catch(() => null);
      const syncedReserva = json?.reservation ? { ...updatedReserva, ...json.reservation } : updatedReserva;

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => (r.id === reserva.id ? syncedReserva : r))
      }));
      if (detailsReserva?.id === reserva.id) {
        setDetailsReserva(syncedReserva);
      }

      await logAction(
        'Previsão Atualizada',
        `Previsão ajustada (Saída: ${syncedReserva.previsaoSaida || 'N/I'}, Retorno: ${syncedReserva.previsaoChegada || 'N/I'})`,
        reserva.embarcacaoId,
        currentOperator
      );
      showToast('Previsão de saída atualizada!', 'success');
    } catch (err) {
      showToast('Erro ao salvar previsão de saída.', 'warning');
      throw err;
    }
  };

  const executeReorderFila = async (
    ordenacao: Array<{ id: string; posicaoFila: number }>,
    toastMessage = 'Sequência da fila atualizada!'
  ) => {
    if (!ordenacao.length) return;
    const currentOperator = operadorNome || 'Gerente';
    const orderMap = new Map<string, number>();
    for (const item of ordenacao) {
      orderMap.set(item.id, item.posicaoFila);
    }

    setData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        reservations: (prev.reservations || []).map((r: any) =>
          orderMap.has(r.id) ? { ...r, posicaoFila: orderMap.get(r.id) } : r
        )
      };
    });

    try {
      const res = await fetch('/api/marina/fila/reordenar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ ordenacao })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || 'Erro ao reordenar fila.');
      }

      await logAction('Fila Reordenada', toastMessage, 'fila_pier', currentOperator);
      showToast(toastMessage, 'success');
    } catch (err) {
      await fetchData(false, true);
      showToast('Não foi possível salvar a nova ordem da fila.', 'warning');
    }
  };

  const handlePlanoSaved = async (updatedReserva: any) => {
    if (!updatedReserva?.id) return;
    const currentOperator = operadorNome || 'Gerente';
    recentLocalUpdates.current.set(updatedReserva.id, Date.now());

    setData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        reservations: (prev.reservations || []).map((r: any) =>
          r.id === updatedReserva.id ? { ...r, ...updatedReserva } : r
        )
      };
    });

    if (detailsReserva?.id === updatedReserva.id) {
      setDetailsReserva((prev: any) => (prev ? { ...prev, ...updatedReserva } : updatedReserva));
    }
    if (planoNavegacaoReserva?.id === updatedReserva.id) {
      setPlanoNavegacaoReserva((prev: any) => (prev ? { ...prev, ...updatedReserva } : updatedReserva));
    }

    await logAction(
      'Plano Atualizado',
      `Editou plano de navegação (${updatedReserva.destino || 'sem destino'}, saída ${updatedReserva.previsaoSaida || '--:--'})`,
      updatedReserva.embarcacaoId,
      currentOperator
    );
    showToast('Plano de navegação atualizado!', 'success');
  };

  const handleCancelReserva = async (reserva: any) => {
    if (!reserva?.id) return;
    const currentOperator = operadorNome || 'Gerente';
    recentLocalUpdates.current.set(reserva.id, Date.now());

    const res = await fetch(`/api/marina/agendamentos/${reserva.id}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${localStorage.getItem('admin_token')}`
      }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao cancelar saída da fila.');
    }

    setData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        reservations: (prev.reservations || []).map((r: any) =>
          r.id === reserva.id ? { ...r, status: 'cancelado' } : r
        )
      };
    });

    if (detailsReserva?.id === reserva.id) {
      setDetailsModalOpen(false);
      setDetailsReserva(null);
    }
    if (planoNavegacaoReserva?.id === reserva.id) {
      setPlanoNavegacaoReserva(null);
    }

    await logAction('Cancelamento', 'Cancelou saída da fila do píer', reserva.embarcacaoId, currentOperator);
    showToast('Saída cancelada na fila do píer.', 'warning');
  };

  const handleDeleteReservaPermanent = async (reserva: any) => {
    if (!reserva?.id) return;
    const currentOperator = operadorNome || 'Gerente';
    recentLocalUpdates.current.set(reserva.id, Date.now());

    const res = await fetch(`/api/marina/agendamentos/${reserva.id}?permanent=true`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${localStorage.getItem('admin_token')}`
      }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao excluir registro da fila.');
    }

    setData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        reservations: (prev.reservations || []).filter((r: any) => r.id !== reserva.id)
      };
    });

    if (detailsReserva?.id === reserva.id) {
      setDetailsModalOpen(false);
      setDetailsReserva(null);
    }
    if (planoNavegacaoReserva?.id === reserva.id) {
      setPlanoNavegacaoReserva(null);
    }

    await logAction('Exclusão na Fila', 'Excluiu definitivamente registro da fila do píer', reserva.embarcacaoId, currentOperator);
    showToast('Embarcação removida da fila com sucesso.', 'success');
  };

  const getEmbarcacao = (id: string) => data?.boats?.find((b: any) => b.id === id);
  const getCliente = (id: string) => data?.clients?.find((c: any) => c.id === id);

  const totalDayReservations = data?.reservations?.filter((r: any) => r.data === selectedDate) || [];

  const countTotalAgendamentos = totalDayReservations.filter((r: any) => r.status !== 'cancelado').length;
  const countConfirmados = totalDayReservations.filter((r: any) => !r.horaDescida && !r.horaSaida && !r.horaChegada && !r.horaSubida && r.status !== 'cancelado' && (r.status === 'confirmado' || r.statusMarina === 'confirmada')).length;
  const countApenasAgendados = totalDayReservations.filter((r: any) => !r.horaDescida && !r.horaSaida && !r.horaChegada && !r.horaSubida && r.status !== 'cancelado' && r.status !== 'confirmado' && r.statusMarina !== 'confirmada').length;
  const countNoPier = totalDayReservations.filter((r: any) => r.horaDescida && !r.horaSaida && r.statusMarina !== 'saida' && r.statusOperacional !== 'navegando' && !r.horaChegada && r.statusMarina !== 'chegada' && !r.horaSubida && r.statusMarina !== 'guardada' && r.status !== 'cancelado').length;
  const countNavegando = totalDayReservations.filter((r: any) => (r.horaSaida || r.statusMarina === 'saida' || r.statusOperacional === 'navegando') && !r.horaChegada && r.statusMarina !== 'chegada' && !r.horaSubida && r.statusMarina !== 'guardada' && r.status !== 'cancelado').length;
  const homeInadimplentesCount = totalDayReservations.filter((r: any) => {
    if (r.status === 'cancelado' || r.statusMarina === 'cancelada') return false;
    const st = getReservationFinancialStatus({ reserva: r, client: getCliente(r.clienteId), boatBlocks });
    return st.status === 'inadimplente' || st.status === 'alerta_cliente';
  }).length;
  const countTodas = totalDayReservations.filter((r: any) => r.status !== 'cancelado').length;

  const homeDayAcessorios = useMemo(
    () => aggregateDayAcessorios(totalDayReservations, getCliente, getEmbarcacao),
    [totalDayReservations, data?.clients, data?.boats]
  );

  const countPendingChamados = useMemo(() => {
    try {
      const allChm = chamadoDB.getAll();
      return allChm.filter(c => (c.solicitanteTipo === 'gerente' || c.solicitanteTipo === 'operador') && (c.status === 'pendente' || c.status === 'em_analise')).length;
    } catch {
      return 0;
    }
  }, [data, activeTab]);

  const displayDateStr = new Date(selectedDate + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

  const fuelInventory = getFuelInventory();
  const tanqueLitros = fuelInventory.tanquePrincipalLitros || 0;
  const tanqueCapacidade = fuelInventory.tanqueCapacidadeMaxima || 10000;
  const tanquePct = Math.min(100, Math.round((tanqueLitros / tanqueCapacidade) * 100));

  const galoesQtd = fuelInventory.galoesPierQuantidade || 0;
  const galaoParcial = fuelInventory.galaoParcialLitros || 0;
  const totalLitrosGaloes = (galoesQtd * (fuelInventory.galoesCapacidadeLitros || 20)) + galaoParcial;

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background text-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background text-foreground flex-col gap-4 p-6">
        <p className="text-destructive font-semibold text-sm">{error}</p>
        {onLogout && (
          <Button type="button" variant="outline" onClick={onLogout}>
            Sair
          </Button>
        )}
      </div>
    );
  }

  const navSections: Array<{
    id: string;
    title: string;
    items: Array<{
      id: MarinaTabType;
      label: string;
      icon: React.ElementType;
      isMatch?: (tab: MarinaTabType) => boolean;
      badge?: number;
      badgeVariant?: 'default' | 'warning';
      iconClass?: string;
    }>;
  }> = [
    {
      id: 'visao-geral',
      title: 'Visão Geral',
      items: [
        { id: 'home', label: 'Visão Geral', icon: Home },
      ]
    },
    {
      id: 'pier',
      title: 'Operação do Píer',
      items: [
        { id: 'operacao', label: 'Fila do Píer', icon: Ship, badge: countTodas, badgeVariant: 'default' },
        { id: 'checklists', label: 'Auditoria Checklists', icon: ClipboardList },
        { id: 'aviso-saida', label: 'Planos de Navegação', icon: Printer },
      ]
    },
    {
      id: 'cadastros',
      title: 'Cadastros & Reservas',
      items: [
        {
          id: 'embarcacoes',
          label: 'Embarcações',
          icon: Ship,
          isMatch: (t) => t === 'embarcacoes' || t === 'embarcacoes-clientes'
        },
        { id: 'clientes', label: 'Clientes', icon: Users },
        { id: 'agendamentos', label: 'Consulta Agendamentos', icon: CalendarDays },
      ]
    },
    {
      id: 'servicos',
      title: 'Serviços & Manutenção',
      items: [
        { id: 'chamados', label: 'Chamados de Serviços', icon: Wrench, badge: countPendingChamados > 0 ? countPendingChamados : undefined, badgeVariant: 'warning' },
      ]
    },
    {
      id: 'insumos',
      title: 'Insumos & Combustível',
      items: [
        { id: 'combustivel', label: 'Abastecimentos', icon: Droplets },
        { id: 'tanques', label: 'Estoque de Tanques', icon: Truck },
      ]
    },
    {
      id: 'financeiro',
      title: 'Caixa & Financeiro',
      items: [
        { id: 'caixa', label: 'Controle de Caixa', icon: Wallet, iconClass: 'text-emerald-600 dark:text-emerald-400' },
      ]
    },
    {
      id: 'equipe',
      title: 'Gestão de Equipe',
      items: [
        { id: 'atividades', label: 'Controle de Atividades', icon: CheckCircle2, iconClass: 'text-teal-600 dark:text-teal-400' },
        { id: 'folgas', label: 'Controle de Folgas', icon: Calendar },
      ]
    }
  ];

  // Unused openChecklist helpers referenced in checklist lifecycle guard
  void openChecklistForDescida;
  void openChecklistForSubida;

  return (
    <div className={cn(embedded ? 'h-full' : 'h-[100dvh]', 'w-full flex bg-background font-sans text-foreground overflow-hidden relative')}>
      {/* Sidebar Desktop (El Mexicano Shell) */}
      <aside
        className={cn(
          'hidden sm:flex bg-card border-r border-border flex-col h-full transition-all duration-300 overflow-hidden z-30 shrink-0',
          isSidebarOpen ? 'w-[244px]' : 'w-[72px]'
        )}
      >
        <div className="min-h-[4.5rem] flex items-center justify-between px-3 border-b border-border/70">
          {isSidebarOpen ? (
            <>
              <div className="flex items-center min-w-0 flex-1 justify-center py-2">
                <Logo className="h-10 w-full text-[#B69D74]" editable={true} />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setIsSidebarOpen(false)}
                className="shrink-0 ml-1"
                title="Recolher Menu"
              >
                <PanelLeftClose className="w-4 h-4" />
              </Button>
            </>
          ) : (
            <div className="w-full flex flex-col items-center justify-center py-2 gap-1">
              <Logo className="h-7 w-auto text-[#B69D74]" editable={true} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setIsSidebarOpen(true)}
                className="h-6 w-6"
                title="Expandir Menu"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto py-4 px-3 space-y-4 subtle-scrollbar">
          {navSections.map((sec, secIdx) => (
            <div key={sec.id} className="space-y-1">
              {isSidebarOpen ? (
                <p className="px-3 pt-1 pb-0.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider select-none">
                  {sec.title}
                </p>
              ) : (
                secIdx > 0 && <div className="w-6 h-px bg-border mx-auto my-2" />
              )}

              <nav className="space-y-0.5">
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.isMatch ? item.isMatch(activeTab) : activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      title={item.label}
                      className={cn(
                        'relative w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer',
                        isSidebarOpen ? 'gap-2.5 px-3 h-9' : 'justify-center px-0 h-10',
                        isActive
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground font-medium hover:bg-muted hover:text-foreground'
                      )}
                    >
                      {isActive && (
                        <span
                          className={cn(
                            'absolute top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary',
                            isSidebarOpen ? '-left-3' : '-left-3'
                          )}
                        />
                      )}
                      <Icon
                        className={cn('w-4 h-4 shrink-0', !isActive && item.iconClass)}
                        strokeWidth={isActive ? 2.25 : 1.75}
                      />
                      {isSidebarOpen && (
                        <div className="flex items-center justify-between w-full min-w-0 gap-2">
                          <span className="truncate">{item.label}</span>
                          {item.badge !== undefined && (
                            <Badge
                              variant={item.badgeVariant === 'warning' ? 'warning' : 'secondary'}
                              className="text-[10px] px-1.5 py-0 h-4 tabular-nums shrink-0"
                            >
                              {item.badge}
                            </Badge>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-border bg-muted/30">
          <div className={cn('flex items-center', isSidebarOpen ? 'justify-between gap-2' : 'flex-col gap-2 justify-center')}>
            {isSidebarOpen && (
              <div className="min-w-0 flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs shrink-0">
                  {(operadorNome || 'Gerente').substring(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate leading-none">{operadorNome || 'Gerente'}</p>
                  <p className="text-[10px] text-muted-foreground font-medium truncate mt-0.5">Gerente de Marina</p>
                </div>
              </div>
            )}

            <div className={cn('flex items-center gap-0.5', !isSidebarOpen && 'flex-col')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={handleToggleSound}
                className={isSoundActive ? 'text-primary' : 'text-muted-foreground'}
                title={isSoundActive ? 'Alertas sonoros ativados (clique para silenciar)' : 'Alertas sonoros silenciados (clique para ativar)'}
              >
                {isSoundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </Button>

              <Button
                type="button"
                variant={activeTab === 'configuracoes' ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={() => setActiveTab('configuracoes')}
                className={activeTab === 'configuracoes' ? 'text-primary' : 'text-muted-foreground'}
                title="Configurações do Sistema"
              >
                <Settings className="w-4 h-4" />
              </Button>

              {onLogout && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onLogout}
                  className="text-muted-foreground hover:text-destructive"
                  title="Sair do sistema"
                >
                  <LogOut className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Sheet */}
      <Sheet open={isMobileNavOpen} onOpenChange={setIsMobileNavOpen}>
        <SheetContent side="left" className="w-[82vw] max-w-[300px] p-0 gap-0">
          <SheetHeader className="px-4 py-3 border-b border-border flex flex-row items-center gap-2">
            <Logo className="h-7 w-auto text-[#B69D74]" />
            <div className="min-w-0">
              <SheetTitle className="text-xs font-black uppercase truncate">Módulos Marina</SheetTitle>
              <SheetDescription className="sr-only">Navegação de seções da Marina</SheetDescription>
            </div>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-3 space-y-4 subtle-scrollbar">
            {navSections.map((sec) => (
              <div key={sec.id}>
                <p className="px-2.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                  {sec.title}
                </p>
                <div className="space-y-0.5">
                  {sec.items.map((item) => {
                    const Icon = item.icon;
                    const isAct = item.isMatch ? item.isMatch(activeTab) : activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setIsMobileNavOpen(false);
                        }}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer',
                          isAct
                            ? 'bg-accent text-accent-foreground'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        )}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge !== undefined && (
                          <Badge variant={item.badgeVariant === 'warning' ? 'warning' : 'secondary'} className="text-[10px]">
                            {item.badge}
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div>
              <p className="px-2.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                Sistema
              </p>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('configuracoes');
                  setIsMobileNavOpen(false);
                }}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer',
                  activeTab === 'configuracoes'
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span>Configurações</span>
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full overflow-hidden">
        {/* Mobile Header Bar */}
        <div className="sm:hidden px-3 py-2 bg-card border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsMobileNavOpen(true)}
              className="gap-1.5 text-xs font-bold shrink-0"
              title="Abrir seções da Marina"
            >
              <Menu className="w-4 h-4" />
              <span>Marina</span>
            </Button>
            {!embedded && (
              <Logo className="h-7 w-28 text-[#B69D74] shrink-0" editable={true} />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={handleToggleSound}
              className={isSoundActive ? 'text-primary' : 'text-muted-foreground'}
              title="Alertas sonoros"
            >
              {isSoundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </Button>
            <Button
              type="button"
              variant={activeTab === 'configuracoes' ? 'secondary' : 'ghost'}
              size="icon-sm"
              onClick={() => setActiveTab('configuracoes')}
              className={activeTab === 'configuracoes' ? 'text-primary' : 'text-muted-foreground'}
              title="Configurações"
            >
              <Settings className="w-4 h-4" />
            </Button>
            {!embedded && onLogout && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onLogout}
                className="text-muted-foreground hover:text-destructive"
                title="Sair"
              >
                <LogOut className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <main className="flex-1 min-h-0 overflow-y-auto subtle-scrollbar p-3 sm:p-6 bg-background pb-6">
          {activeTab === 'home' && (
            <div className="space-y-6 max-w-7xl mx-auto pb-10">
              {/* Executive Header */}
              <Card>
                <CardContent className="p-5">
                  <PageHeader
                    title="Controle Operacional & Analytics"
                    subtitle="Visão consolidada do fluxo do píer, ocupação de vagas, estoque de combustível e histórico de relatórios."
                    badge={
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="text-[10px] font-extrabold uppercase tracking-wider">
                          Painel Gerencial Marina
                        </Badge>
                        <span className="text-xs font-semibold text-muted-foreground">• {displayDateStr}</span>
                      </div>
                    }
                    actions={
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('chamados')}>
                          <Wrench className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Chamados</span>
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('embarcacoes')}>
                          <Ship className="w-4 h-4" />
                          <span>Embarcações</span>
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('clientes')}>
                          <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span>Clientes</span>
                        </Button>
                        <Button type="button" size="sm" onClick={() => setActiveTab('operacao')}>
                          <Ship className="w-4 h-4" />
                          <span>Fila do Píer</span>
                        </Button>
                        <Button type="button" variant="secondary" size="sm" onClick={() => setActiveTab('combustivel')}>
                          <Droplets className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Combustível</span>
                        </Button>
                      </div>
                    }
                  />
                </CardContent>
              </Card>

              {/* Metric Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-5 space-y-3 hover:shadow-md transition-all">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      Agendamentos Hoje
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/25">
                      <Clock className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-3xl font-black text-foreground tabular-nums">{countTotalAgendamentos}</span>
                      {countConfirmados > 0 ? (
                        <Badge variant="success" className="text-[11px] gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{countConfirmados} Confirmada{countConfirmados > 1 ? 's' : ''}</span>
                        </Badge>
                      ) : (
                        <Badge variant="warning" className="text-[11px] gap-1">
                          <Clock className="w-3 h-3" />
                          <span>Agendadas</span>
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground font-medium mt-1">
                      {countConfirmados > 0
                        ? `${countConfirmados} confirmada(s) • ${countApenasAgendados} aguardando check-in`
                        : 'Total de descidas agendadas no dia'}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {homeDayAcessorios.totalReservasComAcessorios > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setActiveTab('operacao')}
                          className="h-6 bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px]"
                        >
                          <Package className="w-3 h-3" />
                          <span>{homeDayAcessorios.totalReservasComAcessorios} com acessórios</span>
                        </Button>
                      )}
                      {homeInadimplentesCount > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setActiveTab('operacao')}
                          className="h-6 bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300 text-[10px]"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>{homeInadimplentesCount} inadimplente{homeInadimplentesCount > 1 ? 's' : ''}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>

                <Card className="p-5 space-y-3 hover:shadow-md transition-all">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      No Píer Prontas
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-accent text-primary dark:text-accent-foreground flex items-center justify-center border border-primary/20">
                      <Anchor className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-foreground tabular-nums">{countNoPier}</span>
                      <Badge variant="info" className="text-[11px]">Na água</Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-medium mt-1">Barcos prontos à espera do cliente</p>
                  </div>
                </Card>

                <Card className="p-5 space-y-3 hover:shadow-md transition-all">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      Navegando no Rio
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center border border-sky-500/25">
                      <Navigation className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-foreground tabular-nums">{countNavegando}</span>
                      <Badge variant="info" className="text-[11px]">Em rio</Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-medium mt-1">Barcos navegando no rio</p>
                  </div>
                </Card>

                <Card className="p-5 space-y-3 hover:shadow-md transition-all">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      Total Embarcações
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-muted text-foreground flex items-center justify-center border border-border">
                      <Ship className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-foreground tabular-nums">{data?.boats?.length || 0}</span>
                      <Badge variant="secondary" className="text-[11px]">Cadastradas</Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-medium mt-1">Total de barcos sob gestão da marina</p>
                  </div>
                </Card>
              </div>

              {/* Analytics Section */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-extrabold text-base text-foreground">Movimentação Operacional no Píer</h3>
                      <p className="text-xs text-muted-foreground">Fluxo semanal de descidas e saídas de embarcações</p>
                    </div>
                    <Badge variant="secondary" className="text-[11px]">Semana Atual</Badge>
                  </div>

                  <div className="w-full pt-4 pb-2">
                    <div className="relative h-48 w-full">
                      <svg className="w-full h-full overflow-visible" viewBox="0 0 500 150">
                        <defs>
                          <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>
                        <line x1="40" y1="30" x2="460" y2="30" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="40" y1="70" x2="460" y2="70" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="40" y1="110" x2="460" y2="110" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />

                        {chartFillD && <path d={chartFillD} fill="url(#chartGradient)" />}
                        {chartPathD && (
                          <path
                            d={chartPathD}
                            fill="none"
                            stroke="var(--primary)"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {chartPoints.map((pt, idx) => (
                          <g key={idx}>
                            <text
                              x={pt.x}
                              y={pt.y - 10}
                              textAnchor="middle"
                              fill="var(--foreground)"
                              className="text-[11px] font-black select-none pointer-events-none"
                            >
                              {pt.count}
                            </text>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="5"
                              fill="var(--primary)"
                              stroke="var(--card)"
                              strokeWidth="2.5"
                            />
                          </g>
                        ))}
                      </svg>
                    </div>

                    <div className="flex justify-between text-[11px] font-bold text-muted-foreground pt-2 border-t border-border px-4">
                      {chartDays.map((d, i) => (
                        <span key={i} className="text-center w-8">{d.dayName}</span>
                      ))}
                    </div>
                  </div>
                </Card>

                {/* Efficiency Gauge Card */}
                <Card className="p-5 flex flex-col justify-between space-y-4">
                  <div>
                    <h3 className="font-extrabold text-base text-foreground">Eficiência Operacional</h3>
                    <p className="text-xs text-muted-foreground">Descidas antes ou no horário de saída previsto</p>
                  </div>

                  <div className="flex flex-col items-center justify-center my-auto py-2">
                    <div className="relative w-44 h-32 flex items-center justify-center">
                      <svg className="w-44 h-44 -rotate-90 transform" viewBox="0 0 100 100">
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="transparent"
                          stroke="var(--muted)"
                          strokeWidth="10"
                          strokeDasharray="251.2"
                          strokeDashoffset="0"
                          strokeLinecap="round"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="transparent"
                          stroke={
                            !operationalEfficiency.temDados
                              ? 'var(--border)'
                              : operationalEfficiency.percentual >= 90
                                ? '#10b981'
                                : operationalEfficiency.percentual >= 70
                                  ? '#f59e0b'
                                  : '#f43f5e'
                          }
                          strokeWidth="10"
                          strokeDasharray="251.2"
                          strokeDashoffset={251.2 - (251.2 * operationalEfficiency.percentual) / 100}
                          strokeLinecap="round"
                          className="transition-all duration-700 ease-out"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pt-4">
                        <span className="text-3xl font-black text-foreground font-mono">
                          {operationalEfficiency.percentual}%
                        </span>
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                          Pontualidade
                        </span>
                      </div>
                    </div>

                    <div
                      className={cn(
                        'w-full border rounded-xl p-3 text-center mt-2',
                        operationalEfficiency.temDados
                          ? operationalEfficiency.percentual >= 90
                            ? 'bg-emerald-500/10 border-emerald-500/25'
                            : operationalEfficiency.percentual >= 70
                              ? 'bg-amber-500/10 border-amber-500/25'
                              : 'bg-rose-500/10 border-rose-500/25'
                          : 'bg-muted/50 border-border'
                      )}
                    >
                      {operationalEfficiency.temDados ? (
                        <>
                          <p
                            className={cn(
                              'text-xs font-bold',
                              operationalEfficiency.percentual >= 90
                                ? 'text-emerald-800 dark:text-emerald-300'
                                : operationalEfficiency.percentual >= 70
                                  ? 'text-amber-800 dark:text-amber-300'
                                  : 'text-rose-800 dark:text-rose-300'
                            )}
                          >
                            {operationalEfficiency.totalComPrevisao > 0
                              ? `${operationalEfficiency.antesDoHorario} de ${operationalEfficiency.totalComPrevisao} ${operationalEfficiency.totalComPrevisao === 1 ? 'embarcação descida' : 'embarcações descidas'} no prazo`
                              : `${operationalEfficiency.totalDescidas} descida(s) realizada(s)`}
                          </p>
                          <p
                            className={cn(
                              'text-[10px] font-medium',
                              operationalEfficiency.percentual >= 90
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : operationalEfficiency.percentual >= 70
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                            )}
                          >
                            {operationalEfficiency.atrasadas > 0
                              ? `${operationalEfficiency.atrasadas} descida(s) realizada(s) após a previsão`
                              : 'Todas as descidas realizadas antes ou no horário previsto'}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-foreground font-bold">
                            0 descidas realizadas de {operationalEfficiency.totalAgendados} agendadas
                          </p>
                          <p className="text-[10px] text-muted-foreground font-medium">
                            Calculado automaticamente ao registrar descidas no píer
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              </div>

              {/* Bottom Control Section */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Droplets className="w-5 h-5 text-primary" />
                      <h3 className="font-extrabold text-base text-foreground">Estoque dos Tanques</h3>
                    </div>
                    <Button type="button" variant="link" size="xs" onClick={() => setActiveTab('tanques')} className="gap-1">
                      <span>Gerenciar</span>
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>

                  <div className="space-y-3">
                    <div className="bg-muted/40 p-4 rounded-xl border border-border space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Tanque Principal</span>
                        <Badge variant={tanquePct <= 20 ? 'destructive' : tanquePct <= 40 ? 'warning' : 'success'}>
                          {tanquePct}%
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-foreground font-mono">
                          {tanqueLitros.toLocaleString('pt-BR')} L
                        </span>
                        <span className="text-[11px] text-muted-foreground font-medium">
                          Cap: {tanqueCapacidade.toLocaleString('pt-BR')}L
                        </span>
                      </div>
                      <div className="w-full bg-muted h-2.5 rounded-full overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            tanquePct <= 20 ? 'bg-rose-500' : tanquePct <= 40 ? 'bg-amber-500' : 'bg-emerald-500'
                          )}
                          style={{ width: `${tanquePct}%` }}
                        />
                      </div>
                    </div>

                    <div className="bg-muted/40 p-4 rounded-xl border border-border space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Galões no Píer</span>
                        <Badge variant="info">
                          {galoesQtd} {galoesQtd === 1 ? 'galão cheio' : 'galões cheios'}
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-foreground font-mono">
                          {totalLitrosGaloes.toLocaleString('pt-BR')} L
                        </span>
                        <span className="text-[11px] text-muted-foreground font-medium">
                          {galaoParcial > 0 ? `+ ${galaoParcial}L parcial` : 'Píer pronto'}
                        </span>
                      </div>
                      <div className="w-full bg-muted h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-primary h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, Math.round((totalLitrosGaloes / 200) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </Card>

                {/* Relatório de Operações no Píer */}
                <Card className="lg:col-span-2 overflow-hidden">
                  <CardHeader className="px-5 py-4 border-b border-border flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-extrabold">Relatório de Operações no Píer</CardTitle>
                      <p className="text-xs text-muted-foreground mt-0.5">Últimas movimentações registradas na data</p>
                    </div>
                    <Button type="button" variant="link" size="xs" onClick={() => setActiveTab('operacao')} className="gap-1">
                      <span>Ver Fila Completa</span>
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </CardHeader>

                  {totalDayReservations.length === 0 ? (
                    <EmptyState
                      icon={<Ship />}
                      title="Nenhuma movimentação na data"
                      description="Não há saídas ou reservas registradas para a data selecionada."
                      className="border-0 rounded-none"
                    />
                  ) : (
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Embarcação</TableHead>
                          <TableHead>Cliente</TableHead>
                          <TableHead>Financeiro</TableHead>
                          <TableHead>Estágio Atual</TableHead>
                          <TableHead>Acessórios</TableHead>
                          <TableHead>Prev. Saída</TableHead>
                          <TableHead className="text-right">Ação</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {totalDayReservations.slice(0, 5).map((r: any) => {
                          const boat = getEmbarcacao(r.embarcacaoId);
                          const client = getCliente(r.clienteId);
                          const acInfo = analyzeReservaAcessorios(r, client, boat);
                          const finStatus = r.status === 'cancelado' ? null : getReservationFinancialStatus({ reserva: r, client, boatBlocks });
                          const isSaida = !!r.horaSaida;
                          const isChegada = !!r.horaChegada;
                          const isSubida = !!r.horaSubida;
                          const isDescida = !!r.horaDescida;
                          const isConfirmado = r.status === 'confirmado' || r.statusMarina === 'confirmada';

                          const stageVariant = isSubida || isConfirmado ? 'success' : isChegada || isSaida || isDescida ? 'info' : 'warning';
                          const stageLabel = isSubida ? 'Guardada' : isChegada ? 'Retornou' : isSaida ? 'Navegando' : isDescida ? 'No Píer' : isConfirmado ? 'Confirmado' : 'Agendado';

                          return (
                            <TableRow key={r.id}>
                              <TableCell className="font-bold text-foreground">
                                {boat?.nome || 'Embarcação'}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {client?.nome || 'Cliente'}
                              </TableCell>
                              <TableCell>
                                {finStatus && finStatus.status !== 'nao_aplicavel' ? (
                                  <FinancialStatusBadge finStatus={finStatus} compact />
                                ) : (
                                  <span className="text-muted-foreground/40">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge variant={stageVariant} className="text-[10px] uppercase tracking-wider">
                                  {stageLabel}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                {acInfo.status === 'com_acessorios' ? (
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {acInfo.items.map((item) => (
                                      <Badge key={item.key} variant="warning" className="text-[10px]">
                                        {item.shortLabel}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : acInfo.status === 'sem_acessorios_confirmado' ? (
                                  <span className="text-[11px] text-muted-foreground">Não levará</span>
                                ) : acInfo.status === 'aguardando_confirmacao' ? (
                                  <span className="text-[11px] text-amber-600 dark:text-amber-400">A definir</span>
                                ) : (
                                  <span className="text-muted-foreground/40">—</span>
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-muted-foreground">
                                {r.previsaoSaida || '--:--'}
                              </TableCell>
                              <TableCell className="text-right space-x-1 whitespace-nowrap">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => setPlanoNavegacaoReserva(r)}
                                  className="text-[#B69D74]"
                                  title="Ver Plano de Navegação do Cliente"
                                >
                                  <Compass className="w-3 h-3" />
                                  <span>Plano</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => setActiveTab('operacao')}
                                >
                                  Ver no Píer
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </Card>
              </div>
            </div>
          )}

          {activeTab === 'operacao' && (
            <MarinaFilaPierView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              allReservations={data?.reservations || []}
              getEmbarcacao={getEmbarcacao}
              getCliente={getCliente}
              isSocketConnected={isSocketConnected}
              onRefresh={() => fetchData(false, false, true)}
              onOpenAddFila={() => setIsAddFilaOpen(true)}
              onOpenDetails={(reserva) => {
                setDetailsReserva(reserva);
                setEditingDetailsTimes(false);
                setDetailsModalOpen(true);
              }}
              onOpenPlano={(reserva) => setPlanoNavegacaoReserva(reserva)}
              onEditPlano={(reserva) => setEditingPlanoReserva(reserva)}
              onRemoveReserva={(reserva) => setRemovingReserva(reserva)}
              onBaixarBarco={(reserva) => executeRegistrarDescida([], reserva)}
              onMarcarSaida={(reserva) => executeMarcarSaida(reserva)}
              onOpenChegadaFuel={(reserva) => openFuelForChegada(reserva)}
              onSubirBarco={(reserva) => executeRegistrarSubida([], reserva)}
              onConfirmarReserva={executeConfirmarReserva}
              onUpdatePrevisao={executeUpdatePrevisao}
              onReorderFila={executeReorderFila}
              onDropCard={handleDrop}
              onDragStartCard={handleDragStart}
              onDragOverCol={handleDragOver}
              boatBlocks={boatBlocks}
              onRefreshFinance={() => void fetchBoatBlocks(true)}
              isRefreshingFinance={isRefreshingFinance}
            />
          )}

          {activeTab === 'chamados' && (
            <MarinaChamadosView
              operadorNome={operadorNome}
              showToast={showToast}
            />
          )}

          {activeTab === 'checklists' && (
            <MarinaChecklistsView
              data={data}
              operadorNome={operadorNome}
              setData={setData}
            />
          )}

          {activeTab === 'combustivel' && (
            <MarinaFuelView
              data={data}
              operadorNome={operadorNome}
              setData={setData}
              reloadData={() => fetchData(false, true, true)}
            />
          )}

          {activeTab === 'tanques' && (
            <MarinaTanksView
              operadorNome={operadorNome}
              showToast={showToast}
            />
          )}

          {activeTab === 'caixa' && (
            <MarinaCaixaView
              operadorNome={operadorNome}
              clients={data?.clients || []}
              boats={data?.boats || []}
              reloadData={fetchData}
            />
          )}

          {(activeTab === 'embarcacoes-clientes' || activeTab === 'embarcacoes') && (
            <div className="max-w-7xl mx-auto">
              <MarinaEmbarcacoesPage
                operadorNome={operadorNome}
                showToast={showToast}
              />
            </div>
          )}

          {activeTab === 'clientes' && (
            <div className="max-w-7xl mx-auto">
              <MarinaClientesPage
                operadorNome={operadorNome}
                showToast={showToast}
              />
            </div>
          )}

          {activeTab === 'agendamentos' && (
            <div className="max-w-7xl mx-auto">
              <MarinaAgendamentosView />
            </div>
          )}

          {activeTab === 'folgas' && (
            <div className="max-w-7xl mx-auto">
              <ControleFolgasPage />
            </div>
          )}

          {activeTab === 'atividades' && (
            <div className="max-w-7xl mx-auto">
              <ControleAtividadesPage />
            </div>
          )}

          {activeTab === 'aviso-saida' && (
            <div className="max-w-7xl mx-auto">
              <AvisosSaidaPage
                reservations={data?.reservations}
                boats={data?.boats}
                clients={data?.clients}
                onReservationUpdated={(updated) => {
                  void handlePlanoSaved(updated);
                }}
                onReservationRemoved={(id, mode) => {
                  setData((prev: any) => {
                    if (!prev) return prev;
                    return {
                      ...prev,
                      reservations:
                        mode === 'delete'
                          ? (prev.reservations || []).filter((r: any) => r.id !== id)
                          : (prev.reservations || []).map((r: any) =>
                              r.id === id ? { ...r, status: 'cancelado' } : r
                            )
                    };
                  });
                  showToast(
                    mode === 'delete'
                      ? 'Registro removido da fila com sucesso.'
                      : 'Saída cancelada com sucesso.',
                    mode === 'delete' ? 'success' : 'warning'
                  );
                }}
              />
            </div>
          )}

          {activeTab === 'configuracoes' && (
            <div className="max-w-7xl mx-auto">
              <SettingsPage operadorNome={operadorNome} showToast={showToast} />
            </div>
          )}
        </main>
      </div>

      {/* Bottom Navigation Bar (Mobile Only) */}
      <div className="sm:hidden shrink-0 bg-card border-t border-border shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-30 safe-area-bottom">
        <div className="flex justify-around items-center h-14 max-w-md mx-auto px-1">
          {[
            { id: 'home', label: 'Início', icon: Home },
            { id: 'operacao', label: 'Fila', icon: Ship },
            { id: 'checklists', label: 'Checklist', icon: ClipboardList },
            { id: 'combustivel', label: 'Posto', icon: Droplets },
          ].map((tab) => {
            const Icon = tab.icon;
            const isAct = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as MarinaTabType)}
                className={cn(
                  'flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer',
                  isAct ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="w-5 h-5" strokeWidth={isAct ? 2.25 : 1.75} />
                <span className="text-[9px] font-bold uppercase tracking-wider">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setIsMobileNavOpen(true)}
            className={cn(
              'flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer',
              !['home', 'operacao', 'checklists', 'combustivel'].includes(activeTab)
                ? 'text-primary'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[9px] font-bold uppercase tracking-wider">Mais</span>
          </button>
        </div>
      </div>

      {/* Checklist Bottom Sheet Modal */}
      <Sheet open={checklistOpen} onOpenChange={setChecklistOpen}>
        <SheetContent side="bottom" className="max-h-[90dvh] rounded-t-3xl p-0 gap-0 flex flex-col">
          <SheetHeader className="px-5 py-4 border-b border-border flex flex-row items-center gap-3 pr-12">
            <div
              className={cn(
                'w-10 h-10 rounded-full flex items-center justify-center shrink-0',
                checklistMode === 'descida' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-muted text-foreground'
              )}
            >
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <SheetTitle className="capitalize">Checklist de {checklistMode}</SheetTitle>
              <SheetDescription>Fotos do estado da embarcação</SheetDescription>
            </div>
          </SheetHeader>

          <div className="p-5 overflow-y-auto flex-1 space-y-4 min-h-0 subtle-scrollbar">
            <p className="text-sm text-muted-foreground">
              Tire fotos dos ângulos abaixo. Isso não é obrigatório, mas ajuda a comprovar o estado do barco.
            </p>

            <div className="grid grid-cols-2 gap-3">
              {CHECKLIST_ANGLES.map(angle => {
                const Icon = angle.icon;
                const fotos = checklistFotos[angle.id] || [];
                const isUploaded = fotos.length > 0;
                const isUploading = uploadingAngle === angle.id;

                return (
                  <div key={angle.id} className="relative flex flex-col gap-2">
                    {fotos.length > 0 && (
                      <div className="flex overflow-x-auto gap-2 pb-1 subtle-scrollbar">
                        {fotos.map((url, i) => (
                          <img key={i} src={url} className="w-12 h-12 rounded-lg object-cover border border-border shrink-0" alt="Miniatura" />
                        ))}
                      </div>
                    )}
                    <div className="relative">
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => handleUploadPhoto(e, angle.id)}
                        className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer"
                        disabled={isUploading}
                      />

                      <div
                        className={cn(
                          'border-2 border-dashed rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2 h-24 transition-colors',
                          isUploaded
                            ? 'border-primary/40 bg-accent'
                            : 'border-border bg-muted/40'
                        )}
                      >
                        {isUploading ? (
                          <Loader2 className="w-6 h-6 text-primary animate-spin" />
                        ) : (
                          <Icon className={cn('w-6 h-6', isUploaded ? 'text-primary' : 'text-muted-foreground')} />
                        )}

                        <div>
                          <span className={cn('block text-[11px] font-bold leading-tight', isUploaded ? 'text-primary' : 'text-foreground')}>
                            {isUploaded ? `${angle.label} (${fotos.length})` : angle.label}
                          </span>
                          {isUploaded && <span className="block text-[10px] text-primary font-medium mt-0.5">Adicionar +</span>}
                          {!isUploaded && !isUploading && (
                            <span className="block text-[10px] text-muted-foreground mt-0.5">Tocar p/ Câmera</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5 pt-2">
              <Label className="text-xs font-bold">Detalhes / Observações</Label>
              <Textarea
                value={checklistObservacoes}
                onChange={(e) => setChecklistObservacoes(e.target.value)}
                placeholder="Alguma avaria, item faltando, ou observação importante?"
                className="text-xs resize-none min-h-[80px]"
              />
            </div>
          </div>

          <SheetFooter className="p-5 pt-3 border-t border-border shrink-0">
            <Button
              type="button"
              size="lg"
              onClick={proceedChecklist}
              className={cn(
                'w-full py-6 font-black text-base uppercase tracking-wide',
                Object.keys(checklistFotos).length > 0 && 'bg-emerald-600 hover:bg-emerald-700 text-white'
              )}
            >
              {Object.keys(checklistFotos).length > 0 ? (
                <>
                  <Check className="w-5 h-5" />
                  Finalizar c/ Fotos
                </>
              ) : (
                <>
                  <ArrowRight className="w-5 h-5" />
                  Pular e Continuar
                </>
              )}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Fuel Responsive Modal */}
      <Dialog open={fuelModalOpen} onOpenChange={setFuelModalOpen}>
        {(() => {
          const selectedPartnerType = selectedReserva
            ? isPartnerFuelEntity({
                clienteId: selectedReserva.clienteId,
                embarcacaoId: selectedReserva.embarcacaoId,
                origem: selectedReserva.origem,
                metodoPagamento: paymentType,
              })
            : null;
          const partnerPaymentKey =
            selectedPartnerType === 'passeios_vale'
              ? 'fatura_passeios_vale'
              : selectedPartnerType === 'pecas_servicos'
                ? 'fatura_pecas_servicos'
                : 'fatura_mexicano';
          const partnerUnitPrice = getFuelPrice(partnerPaymentKey, partnerFuelPrices);
          const partnerLabel =
            selectedPartnerType === 'passeios_vale'
              ? 'Passeios do Vale'
              : selectedPartnerType === 'pecas_servicos'
                ? 'Peças e Serviços'
                : 'El Mexicano';
          const partnerEstimatedTotal = (Number(liters) || 0) * partnerUnitPrice;

          return (
        <DialogContent className="max-w-2xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border shrink-0 pr-12">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-accent text-primary rounded-full flex items-center justify-center shrink-0">
                <Droplets className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-lg">Abastecimento</DialogTitle>
                <DialogDescription className="text-xs font-medium">
                  Registrar combustível e retorno
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleConfirmFuelAndRegisterArrival} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="p-5 space-y-6 overflow-y-auto subtle-scrollbar flex-1 min-h-0">
              <div className="space-y-2">
                <Label className="text-sm font-bold">Litros Abastecidos (L)</Label>
                <div className="relative">
                  <Input
                    type="text"
                    inputMode="decimal"
                    pattern="[0-9]*[.,]?[0-9]*"
                    required
                    value={liters}
                    onChange={(e) => setLiters(e.target.value.replace(',', '.'))}
                    className="px-4 py-6 font-mono text-2xl font-bold pr-10"
                    placeholder="0.0"
                    autoFocus
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold text-xl pointer-events-none">
                    L
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 mt-2">
                  {[0, 50, 100, 150].map(val => (
                    <Button
                      type="button"
                      key={val}
                      variant="secondary"
                      onClick={() => setLiters(val.toString())}
                      className="font-bold text-xs"
                    >
                      {val === 0 ? 'Zero' : '+' + val + 'L'}
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground font-medium">
                  Toque nos botões ou digite os litros manualmente.
                </p>
              </div>

              {Number(liters) > 0 && selectedPartnerType ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl border border-teal-200 bg-teal-50/80 dark:border-teal-800 dark:bg-teal-950/40 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                        Fatura Parceiro — {partnerLabel}
                      </span>
                      <span className="text-xs font-bold font-mono text-teal-900 dark:text-teal-200">
                        R$ {partnerUnitPrice.toFixed(2).replace('.', ',')}/L
                      </span>
                    </div>
                    <p className="text-xs text-teal-900/80 dark:text-teal-200/80 leading-relaxed">
                      Este abastecimento não é cobrado na hora. Ele será lançado automaticamente em aberto para emissão de fatura e baixa posterior na aba <strong>Faturas Parceiros</strong>.
                    </p>
                    <div className="pt-2 border-t border-teal-200/70 dark:border-teal-800/70 flex items-center justify-between">
                      <span className="text-xs font-bold text-teal-800 dark:text-teal-300">Total estimado a faturar</span>
                      <span className="text-lg font-black font-mono text-teal-900 dark:text-teal-100">
                        R$ {partnerEstimatedTotal.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                  </div>
                </div>
              ) : Number(liters) > 0 && (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <Label className="text-sm font-bold">Ação do Combustível *</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label
                        className={cn(
                          'flex items-center p-3 border rounded-xl cursor-pointer transition-all',
                          fuelAction === 'only_fuel'
                            ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500'
                            : 'border-border bg-card hover:bg-muted/40'
                        )}
                      >
                        <input type="radio" value="only_fuel" checked={fuelAction === 'only_fuel'} onChange={() => setFuelAction('only_fuel')} className="sr-only" />
                        <div className="flex-1">
                          <span className="font-bold text-sm text-foreground block">Apenas Lançar Consumo</span>
                          <span className="block text-xs text-sky-700 dark:text-sky-400 font-medium mt-0.5">Cobrança pendente/posterior</span>
                        </div>
                      </label>
                      <label
                        className={cn(
                          'flex items-center p-3 border rounded-xl cursor-pointer transition-all',
                          fuelAction === 'fuel_and_pay'
                            ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                            : 'border-border bg-card hover:bg-muted/40'
                        )}
                      >
                        <input type="radio" value="fuel_and_pay" checked={fuelAction === 'fuel_and_pay'} onChange={() => setFuelAction('fuel_and_pay')} className="sr-only" />
                        <div className="flex-1">
                          <span className="font-bold text-sm text-foreground block">Receber Agora</span>
                          <span className="block text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">Lançar e registrar pagamento</span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {fuelAction === 'fuel_and_pay' && (
                    <div className="space-y-4 animate-fade-in border-t border-border pt-5">
                      <Label className="text-sm font-bold">Forma de Pagamento *</Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {[
                          { val: 'dinheiro', title: 'Dinheiro', icon: Banknote, desc: `R$ ${getFuelPrice('dinheiro').toFixed(2).replace('.', ',')}/L (Caixa Físico)` },
                          { val: 'pix', title: 'PIX', icon: QrCode, desc: `R$ ${getFuelPrice('pix').toFixed(2).replace('.', ',')}/L (Conta Bancária)` },
                          { val: 'cartao_credito', title: 'Cartão Crédito', icon: CreditCard, desc: `R$ ${getFuelPrice('cartao_credito').toFixed(2).replace('.', ',')}/L (Maquininha)` },
                          { val: 'cartao_debito', title: 'Cartão Débito', icon: CreditCard, desc: `R$ ${getFuelPrice('cartao_debito').toFixed(2).replace('.', ',')}/L (Maquininha)` },
                          { val: 'faturado', title: 'Administradora (Pós-pago)', icon: Building2, desc: 'R$ 13,00/L', span2: true },
                          { val: 'fatura_pecas_servicos', title: 'Fatura Peças e Serviços', icon: Wrench, desc: `R$ ${getFuelPrice('fatura_pecas_servicos', partnerFuelPrices).toFixed(2).replace('.', ',')}/L (Em aberto p/ fatura)`, span2: true },
                        ].map((pm) => {
                          const Icon = pm.icon;
                          const isSelected = paymentType === pm.val;
                          return (
                            <label
                              key={pm.val}
                              className={cn(
                                'flex items-center p-3 border rounded-xl cursor-pointer transition-all',
                                pm.span2 && 'sm:col-span-2',
                                isSelected
                                  ? 'border-primary bg-accent ring-1 ring-primary'
                                  : 'border-border bg-card hover:bg-muted/40'
                              )}
                            >
                              <input type="radio" name="payment" value={pm.val} checked={isSelected} onChange={() => setPaymentType(pm.val)} className="sr-only" />
                              <div className="flex-1 text-left">
                                <span className="font-bold text-sm text-foreground flex items-center gap-1.5">
                                  <Icon className="w-4 h-4 text-primary" /> {pm.title}
                                </span>
                                <span className="block text-xs text-muted-foreground font-medium mt-0.5">{pm.desc}</span>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      <div className="mt-2 p-4 bg-primary rounded-2xl text-primary-foreground flex justify-between items-center shadow-inner">
                        <span className="text-sm font-bold opacity-85">Total a lançar:</span>
                        <span className="font-black text-2xl font-mono text-[#B69D74]">
                          R$ {(Number(liters) * getFuelPrice(paymentType)).toFixed(2).replace('.', ',')}
                        </span>
                      </div>

                      {['pix', 'cartao_credito', 'cartao_debito'].includes(paymentType) && (
                        <div className="mt-4 p-4 border border-border rounded-2xl bg-card space-y-3">
                          <Label className="text-sm font-bold">
                            Comprovante de Pagamento <span className="text-xs font-normal text-muted-foreground">(Opcional)</span>
                          </Label>

                          {comprovanteUrl ? (
                            <div className="relative rounded-xl overflow-hidden border border-border bg-muted/40">
                              {comprovanteUrl.endsWith('.pdf') ? (
                                <div className="flex items-center justify-center p-6 bg-muted">
                                  <span className="text-sm font-medium text-muted-foreground">PDF Anexado</span>
                                </div>
                              ) : (
                                <img src={comprovanteUrl} alt="Comprovante" className="w-full h-32 object-cover" />
                              )}
                              <Button
                                type="button"
                                variant="destructive"
                                size="icon-sm"
                                onClick={() => setComprovanteUrl(null)}
                                className="absolute top-2 right-2 rounded-full"
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div>
                              <input
                                type="file"
                                accept="image/*,application/pdf"
                                capture="environment"
                                onChange={handleUploadComprovante}
                                className="hidden"
                                id="comprovante-upload"
                              />
                              <label
                                htmlFor="comprovante-upload"
                                className="w-full py-4 border-2 border-dashed border-border rounded-xl flex flex-col items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:border-foreground/40 cursor-pointer transition-colors"
                              >
                                {isUploadingComprovante ? (
                                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                                ) : (
                                  <>
                                    <Camera className="w-6 h-6" />
                                    <span className="text-xs font-bold uppercase tracking-wider">Tirar Foto ou Anexar</span>
                                  </>
                                )}
                              </label>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2 border-t border-border pt-4">
                <Label className="text-sm font-bold">Observação do Abastecimento <span className="text-xs font-normal text-muted-foreground">(Opcional)</span></Label>
                <Textarea
                  rows={2}
                  value={fuelObservacao}
                  onChange={(e) => setFuelObservacao(e.target.value)}
                  placeholder="Ex: Após passeio, tanque completo, observações operacionais..."
                  className="resize-none"
                />
              </div>
            </div>

            <DialogFooter className="p-4 sm:px-5 border-t border-border bg-card shrink-0">
              {Number(liters) === 0 ? (
                <Button type="submit" disabled={isSubmitting} size="lg" className="w-full py-6 font-black uppercase tracking-wide">
                  <ArrowRight className="w-5 h-5" />
                  Confirmar Chegada (Sem Abastecimento)
                </Button>
              ) : selectedPartnerType ? (
                <Button type="submit" disabled={isSubmitting} size="lg" className="w-full py-6 font-black uppercase tracking-wide bg-teal-600 hover:bg-teal-700 text-white">
                  <Check className="w-5 h-5" />
                  Confirmar Chegada e Lançar na Fatura
                </Button>
              ) : fuelAction === 'only_fuel' ? (
                <Button type="submit" disabled={isSubmitting} size="lg" className="w-full py-6 font-black uppercase tracking-wide bg-sky-600 hover:bg-sky-700 text-white">
                  <Check className="w-5 h-5" />
                  Lançar Consumo e Chegada
                </Button>
              ) : (
                <Button type="submit" disabled={isSubmitting} size="lg" className="w-full py-6 font-black uppercase tracking-wide bg-emerald-600 hover:bg-emerald-700 text-white">
                  <Check className="w-5 h-5" />
                  Confirmar Chegada & Pagamento
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
          );
        })()}
      </Dialog>

      {/* Details Modal */}
      {detailsReserva && (
        <Dialog
          open={detailsModalOpen && Boolean(detailsReserva)}
          onOpenChange={(open) => {
            if (!open) setDetailsModalOpen(false);
          }}
        >
          <DialogContent className="max-w-lg max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
            <DialogHeader className="p-5 border-b border-border shrink-0">
              <DialogTitle className="text-lg">Detalhes da Reserva</DialogTitle>
              <DialogDescription className="sr-only">
                Informações completas do agendamento e movimentação no píer.
              </DialogDescription>
            </DialogHeader>

            <div className="p-5 overflow-y-auto space-y-6 flex-1 min-h-0 subtle-scrollbar">
              <div>
                {(() => {
                  const detailBoat = data?.boats?.find((b: any) => b.id === detailsReserva.embarcacaoId);
                  const detailClient = data?.clients?.find((c: any) => c.id === detailsReserva.clienteId);
                  const detailBoatTitle = detailBoat?.nome || detailsReserva.modeloAvulso || detailsReserva.barcoNome || detailsReserva.embarcacaoNome || 'Embarcação';
                  const detailClientTitle = detailClient?.nome || detailsReserva.nomeAvulso || detailsReserva.clienteNome || 'Cliente';
                  const posFila = Number(detailsReserva.posicaoFila) || 0;

                  return (
                    <>
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {posFila > 0 && (
                          <Badge className="font-mono tabular-nums">#{posFila}</Badge>
                        )}
                        <h3 className="font-black text-2xl text-foreground leading-none">
                          {detailBoatTitle}
                        </h3>
                        {detailBoat?.numero && (
                          <Badge variant="secondary" className="font-mono">
                            {detailBoat.numero}
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground text-sm font-medium">{detailClientTitle}</p>
                    </>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-muted/50 p-3 rounded-xl border border-border">
                  <span className="text-[10px] text-muted-foreground font-bold uppercase block mb-1">Status Geral</span>
                  <span className="font-semibold text-foreground capitalize">{detailsReserva.status}</span>
                </div>
                <div className="bg-muted/50 p-3 rounded-xl border border-border">
                  <span className="text-[10px] text-muted-foreground font-bold uppercase block mb-1">Status Marina</span>
                  <span className="font-semibold text-foreground capitalize">{detailsReserva.statusMarina || 'Agendado'}</span>
                </div>
              </div>

              {/* Situação Financeira */}
              {(() => {
                const detailFinStatus = getReservationFinancialStatus({
                  reserva: detailsReserva,
                  client: getCliente(detailsReserva.clienteId),
                  boatBlocks,
                });
                if (detailFinStatus.status === 'nao_aplicavel') return null;

                if (detailFinStatus.status === 'em_dia') {
                  return (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Situação Financeira: Em dia — Cliente liberado para descida</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void fetchBoatBlocks(true)}
                        disabled={isRefreshingFinance}
                        className="px-2 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={cn('w-3 h-3', isRefreshingFinance && 'animate-spin')} />
                        <span>Atualizar</span>
                      </button>
                    </div>
                  );
                }

                return (
                  <FinancialLaunchAlertBox
                    finStatus={detailFinStatus}
                    onRefreshFinance={detailFinStatus.status === 'inadimplente' ? () => void fetchBoatBlocks(true) : undefined}
                    isRefreshing={isRefreshingFinance}
                  />
                );
              })()}

              {/* Plano de Navegação */}
              <div className="bg-muted/40 border border-border rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-[#B69D74]" />
                    <span className="text-xs font-bold text-foreground">Plano de Navegação</span>
                  </div>
                  <Badge variant={(detailsReserva.status === 'confirmado' || detailsReserva.statusMarina === 'confirmada' || !!detailsReserva.destino) ? 'success' : 'warning'} className="gap-1.5">
                    <span className={cn('w-1.5 h-1.5 rounded-full', (detailsReserva.status === 'confirmado' || detailsReserva.statusMarina === 'confirmada' || !!detailsReserva.destino) ? 'bg-emerald-500' : 'bg-amber-500')} />
                    {(detailsReserva.status === 'confirmado' || detailsReserva.statusMarina === 'confirmada' || !!detailsReserva.destino) ? 'Confirmado' : 'Aguardando'}
                  </Badge>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="text-[10px] font-medium text-muted-foreground block mb-0.5">Destino Previsto</span>
                    <span className="font-semibold text-foreground flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span>{detailsReserva.destino || 'Não informado previamente'}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <span className="text-[10px] font-medium text-muted-foreground block mb-0.5">Pessoas a Bordo</span>
                      <span className="font-semibold text-foreground flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span>{detailsReserva.pessoasABordo || '2'} pessoas</span>
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-medium text-muted-foreground block mb-0.5">Combustível</span>
                      <span className="font-semibold text-foreground block truncate">
                        {detailsReserva.combustivelInicial === 'tanque_cheio' ? 'Tanque Cheio' : detailsReserva.litrosAbastecerPrevio ? `${detailsReserva.litrosAbastecerPrevio}L` : 'Nível Atual'}
                      </span>
                    </div>
                  </div>

                  {detailsReserva.marinheiroPiloto && (
                    <div className="pt-1">
                      <span className="text-[10px] font-medium text-muted-foreground block mb-0.5">Comandante / Marinheiro</span>
                      <span className="font-semibold text-foreground block truncate">
                        {detailsReserva.marinheiroPiloto}
                      </span>
                    </div>
                  )}

                  {(() => {
                    const acInfo = analyzeReservaAcessorios(
                      detailsReserva,
                      getCliente(detailsReserva.clienteId),
                      getEmbarcacao(detailsReserva.embarcacaoId)
                    );
                    if (acInfo.status === 'nao_aplicavel') return null;

                    if (acInfo.status === 'com_acessorios') {
                      return (
                        <div className="pt-1">
                          <span className="text-[10px] font-medium text-muted-foreground block mb-1">Acessórios Solicitados</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {acInfo.items.map((it) => (
                              <Badge key={it.key} variant="warning" className="gap-1">
                                <Package className="w-3 h-3" />
                                <span>{it.label}</span>
                              </Badge>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (acInfo.status === 'sem_acessorios_confirmado') {
                      return (
                        <div className="pt-1">
                          <span className="text-[10px] font-medium text-muted-foreground block mb-1">Acessórios</span>
                          <Badge variant="secondary" className="gap-1.5">
                            <Package className="w-3.5 h-3.5" />
                            <span>Cliente optou por não levar acessórios</span>
                          </Badge>
                        </div>
                      );
                    }

                    return (
                      <div className="pt-1">
                        <span className="text-[10px] font-medium text-muted-foreground block mb-1">Acessórios</span>
                        <Badge variant="warning" className="gap-1.5">
                          <Package className="w-3.5 h-3.5" />
                          <span>Aguardando definição no check-in</span>
                        </Badge>
                      </div>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                  <Button type="button" size="sm" onClick={() => setPlanoNavegacaoReserva(detailsReserva)} className="w-full">
                    <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>Ver Detalhes do Plano</span>
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingPlanoReserva(detailsReserva)} className="w-full">
                    <Edit3 className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>Editar Plano</span>
                  </Button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-muted-foreground uppercase">Horários</h4>
                  {!editingDetailsTimes && detailsReserva.status !== 'cancelado' && (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => {
                        setDetailsEditSaida(normalizeHHMM(detailsReserva.previsaoSaida) || '');
                        setDetailsEditChegada(normalizeHHMM(detailsReserva.previsaoChegada) || '');
                        setEditingDetailsTimes(true);
                      }}
                    >
                      Ajustar previsões
                    </Button>
                  )}
                </div>
                <div className="space-y-2">
                  {editingDetailsTimes ? (
                    <div className="p-3 border border-border bg-muted/40 rounded-xl space-y-3">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="space-y-1">
                          <Label className="text-xs">Prev. Saída</Label>
                          <Input
                            type="time"
                            value={detailsEditSaida}
                            onChange={(e) => setDetailsEditSaida(e.target.value)}
                            className="font-mono font-semibold"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Prev. Chegada</Label>
                          <Input
                            type="time"
                            value={detailsEditChegada}
                            onChange={(e) => setDetailsEditChegada(e.target.value)}
                            className="font-mono font-semibold"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setEditingDetailsTimes(false)}
                          disabled={isSavingDetailsTimes}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          disabled={isSavingDetailsTimes}
                          onClick={async () => {
                            setIsSavingDetailsTimes(true);
                            try {
                              await executeUpdatePrevisao(detailsReserva, {
                                previsaoSaida: normalizeHHMM(detailsEditSaida),
                                previsaoChegada: normalizeHHMM(detailsEditChegada)
                              });
                              setEditingDetailsTimes(false);
                            } finally {
                              setIsSavingDetailsTimes(false);
                            }
                          }}
                        >
                          {isSavingDetailsTimes ? 'Salvando...' : 'Salvar previsões'}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between items-center p-3 border border-border rounded-lg">
                        <span className="text-sm font-medium text-muted-foreground">Prev. Saída</span>
                        <span className={cn('font-mono font-bold', detailsReserva.previsaoSaida ? 'text-foreground' : 'text-muted-foreground text-xs')}>
                          {detailsReserva.previsaoSaida || 'Não informada'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center p-3 border border-border rounded-lg">
                        <span className="text-sm font-medium text-muted-foreground">Prev. Chegada</span>
                        <span className={cn('font-mono font-bold', detailsReserva.previsaoChegada ? 'text-foreground' : 'text-muted-foreground text-xs')}>
                          {detailsReserva.previsaoChegada || 'Não informada'}
                        </span>
                      </div>
                    </>
                  )}
                  {detailsReserva.horaDescida && (() => {
                    const descMin = parseHHMM(detailsReserva.horaDescida);
                    const prevMin = parseHHMM(detailsReserva.previsaoSaida);
                    const delta = descMin !== null && prevMin !== null ? descMin - prevMin : null;
                    return (
                      <div className="flex justify-between items-center p-3 border border-amber-500/30 bg-amber-500/10 rounded-lg">
                        <div>
                          <span className="text-sm font-medium text-amber-800 dark:text-amber-300 block">Descida (Pier)</span>
                          {delta !== null && (
                            <span className={cn('text-[11px] font-semibold', delta <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                              {delta <= 0 ? 'No prazo' : `+${formatDurationCompact(delta)} atraso`}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-amber-900 dark:text-amber-200 block">{detailsReserva.horaDescida}</span>
                          {detailsReserva.operadorDescida && <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold uppercase">{detailsReserva.operadorDescida}</span>}
                        </div>
                      </div>
                    );
                  })()}
                  {detailsReserva.horaSaida && (
                    <div className="flex justify-between items-center p-3 border border-sky-500/30 bg-sky-500/10 rounded-lg">
                      <span className="text-sm font-medium text-sky-700 dark:text-sky-300">Saída Efetiva</span>
                      <div className="text-right">
                        <span className="font-mono font-bold text-sky-900 dark:text-sky-200 block">{detailsReserva.horaSaida}</span>
                        {detailsReserva.operadorSaida && <span className="text-[10px] text-sky-700 dark:text-sky-400 font-bold uppercase">{detailsReserva.operadorSaida}</span>}
                      </div>
                    </div>
                  )}
                  {detailsReserva.horaChegada && (() => {
                    const chegMin = parseHHMM(detailsReserva.horaChegada);
                    const prevChegMin = parseHHMM(detailsReserva.previsaoChegada);
                    const deltaCheg = chegMin !== null && prevChegMin !== null ? chegMin - prevChegMin : null;
                    return (
                      <div className="flex justify-between items-center p-3 border border-emerald-500/30 bg-emerald-500/10 rounded-lg">
                        <div>
                          <span className="text-sm font-medium text-emerald-800 dark:text-emerald-300 block">Chegada Efetiva</span>
                          {deltaCheg !== null && (
                            <span className={cn('text-[11px] font-semibold', deltaCheg <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                              {deltaCheg <= 0 ? 'Retornou no prazo' : `+${formatDurationCompact(deltaCheg)} atraso`}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-emerald-900 dark:text-emerald-200 block">{detailsReserva.horaChegada}</span>
                          {detailsReserva.operadorChegada && <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold uppercase">{detailsReserva.operadorChegada}</span>}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-muted-foreground uppercase mb-2">Observações / Detalhes</h4>
                <div className="p-3 bg-muted/40 border border-border rounded-xl text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                  {detailsReserva.observações || detailsReserva.observacoes || detailsReserva.observacoesDescida || 'Nenhuma observação.'}
                </div>
              </div>

              {((parseFotos(detailsReserva.fotosChecklistDescida).concat(parseFotos(detailsReserva.fotosChecklistSaida))).length > 0 || parseFotos(detailsReserva.fotosChecklistChegada).length > 0 || parseFotos(detailsReserva.fotosChecklistSubida).length > 0) && (
                <div>
                  <h4 className="text-xs font-bold text-muted-foreground uppercase mb-2">Galeria de Fotos</h4>
                  {parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida).length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-semibold text-muted-foreground mb-2">Checklist de Descida</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida).map((url: string, i: number) => (
                          <img key={`d_${i}`} src={url} alt="Descida" className="h-20 w-20 object-cover rounded-lg border border-border cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida), title: 'Checklist de Descida' })} />
                        ))}
                      </div>
                    </div>
                  )}
                  {parseFotos(detailsReserva.fotosChecklistChegada).length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-semibold text-muted-foreground mb-2">Checklist de Chegada</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistChegada).map((url: string, i: number) => (
                          <img key={`c_${i}`} src={url} alt="Chegada" className="h-20 w-20 object-cover rounded-lg border border-border cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistChegada), title: 'Checklist de Chegada' })} />
                        ))}
                      </div>
                    </div>
                  )}
                  {parseFotos(detailsReserva.fotosChecklistSubida).length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-2">Checklist de Subida</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistSubida).map((url: string, i: number) => (
                          <img key={`s_${i}`} src={url} alt="Subida" className="h-20 w-20 object-cover rounded-lg border border-border cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistSubida), title: 'Checklist de Subida' })} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(() => {
                const boat = getEmbarcacao(detailsReserva.embarcacaoId);
                const isJet = boat
                  ? (boat.tipo === 'jet' || (boat.nome || '').toLowerCase().includes('jet'))
                  : ((detailsReserva as any)?.embarcacaoTipo === 'jet' || ((detailsReserva as any)?.barcoNome || (detailsReserva as any)?.embarcacaoNome || '').toLowerCase().includes('jet'));

                if (isJet) {
                  const allObs = [
                    detailsReserva.checklistObservacoes,
                    detailsReserva.observacoesChecklistDescida ? `Descida: ${detailsReserva.observacoesChecklistDescida}` : '',
                    detailsReserva.observacoesChecklistSubida ? `Subida: ${detailsReserva.observacoesChecklistSubida}` : ''
                  ].filter(Boolean).join('\n');

                  return allObs ? (
                    <div className="pt-2 border-t border-border space-y-2">
                      <div className="bg-muted/50 p-2.5 rounded-xl border border-border text-xs text-foreground font-medium">
                        <span className="font-bold block text-[10px] uppercase text-muted-foreground">Observações do Marinheiro:</span>
                        <p className="whitespace-pre-wrap">{allObs}</p>
                      </div>
                    </div>
                  ) : null;
                }

                return (
                  <div className="pt-3 border-t border-border space-y-2">
                    <h4 className="text-xs font-bold text-foreground uppercase flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Segurança & Equipamentos da Lancha</span>
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                      {[
                        { key: 'som', label: 'Som', icon: Volume2, ok: detailsReserva.checklistEquipamentos?.som !== false },
                        { key: 'boias', label: 'Bóias', icon: LifeBuoy, ok: detailsReserva.checklistEquipamentos?.boias !== false },
                        { key: 'coletes', label: 'Coletes', icon: Shield, ok: detailsReserva.checklistEquipamentos?.coletes !== false },
                        { key: 'extintor', label: 'Extintor', icon: Flame, ok: detailsReserva.checklistEquipamentos?.extintor !== false },
                      ].map((eq) => {
                        const EqIcon = eq.icon;
                        return (
                          <div
                            key={eq.key}
                            className={cn(
                              'p-2.5 rounded-xl border flex items-center justify-between',
                              eq.ok
                                ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25'
                                : 'bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-500/25'
                            )}
                          >
                            <span className="flex items-center gap-1.5">
                              <EqIcon className="w-3.5 h-3.5" /> {eq.label}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              {eq.ok ? (
                                <>
                                  <Check className="w-3.5 h-3.5" /> OK
                                </>
                              ) : (
                                <>
                                  <AlertTriangle className="w-3.5 h-3.5" /> Avaria
                                </>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {(() => {
                      const allObs = [
                        detailsReserva.checklistObservacoes,
                        detailsReserva.observacoesChecklistDescida ? `Descida: ${detailsReserva.observacoesChecklistDescida}` : '',
                        detailsReserva.observacoesChecklistSubida ? `Subida: ${detailsReserva.observacoesChecklistSubida}` : ''
                      ].filter(Boolean).join('\n');

                      return allObs ? (
                        <div className="bg-muted/50 p-2.5 rounded-xl border border-border text-xs text-foreground font-medium mt-1">
                          <span className="font-bold block text-[10px] uppercase text-muted-foreground">Observações do Marinheiro:</span>
                          <p className="whitespace-pre-wrap">{allObs}</p>
                        </div>
                      ) : null;
                    })()}
                  </div>
                );
              })()}
            </div>

            <DialogFooter className="p-4 sm:px-5 border-t border-border bg-muted/40 flex flex-row flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setRemovingReserva(detailsReserva)}
                title="Cancelar ou excluir da fila"
              >
                <Trash2 className="w-4 h-4" />
                <span>Excluir / Cancelar</span>
              </Button>
              {detailsReserva.status !== 'confirmado' &&
                detailsReserva.statusMarina !== 'confirmada' &&
                detailsReserva.status !== 'cancelado' &&
                !detailsReserva.horaDescida && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      executeConfirmarReserva(detailsReserva, {
                        previsaoSaida: detailsReserva.previsaoSaida || '09:00',
                        previsaoChegada: detailsReserva.previsaoChegada || '17:00',
                        destino: detailsReserva.destino || 'Ilha do Rodeadouro',
                        pessoasABordo: Number(detailsReserva.pessoasABordo) || 2
                      })
                    }
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Confirmar Saída
                  </Button>
                )}
              <Button type="button" size="sm" onClick={() => setDetailsModalOpen(false)} className="flex-1">
                Fechar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Lightbox Modal */}
      {lightbox && (
        <Dialog
          open={Boolean(lightbox)}
          onOpenChange={(open) => {
            if (!open) setLightbox(null);
          }}
        >
          <DialogContent className="max-w-5xl w-[95vw] max-h-[92dvh] bg-stone-950/95 border-white/10 text-white p-4 sm:p-6 flex flex-col gap-4 overflow-hidden">
            <DialogHeader className="sr-only">
              <DialogTitle>{lightbox.title}</DialogTitle>
              <DialogDescription>Visualização ampliada de fotos do checklist.</DialogDescription>
            </DialogHeader>

            <div className="relative flex-1 min-h-[300px] flex items-center justify-center bg-stone-900/60 rounded-xl overflow-hidden border border-white/10">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setLightbox(prev => prev ? { ...prev, currentIndex: Math.max(0, prev.currentIndex - 1) } : null)}
                disabled={lightbox.currentIndex === 0}
                className="absolute left-3 z-10 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full"
              >
                <ChevronLeft className="w-6 h-6" />
              </Button>

              <ZoomableImage
                src={lightbox.urls[lightbox.currentIndex]}
                alt="Zoomed"
                className="max-w-full max-h-[68dvh] object-contain"
              />

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setLightbox(prev => prev ? { ...prev, currentIndex: Math.min(prev.urls.length - 1, prev.currentIndex + 1) } : null)}
                disabled={lightbox.currentIndex === lightbox.urls.length - 1}
                className="absolute right-3 z-10 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full"
              >
                <ChevronRight className="w-6 h-6" />
              </Button>
            </div>

            <div className="bg-stone-900/80 border border-white/10 rounded-xl px-4 py-3 flex items-center justify-between text-stone-200">
              <h4 className="font-bold text-white uppercase tracking-wider text-sm">{lightbox.title}</h4>
              <Badge variant="secondary" className="bg-stone-800 text-stone-200 border-stone-700">
                {lightbox.currentIndex + 1} / {lightbox.urls.length}
              </Badge>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Modais Filhos */}
      <AdicionarFilaModal
        isOpen={isAddFilaOpen}
        onClose={() => setIsAddFilaOpen(false)}
        targetDate={selectedDate}
        allowFinancialOverride={true}
        onSuccess={() => {
          fetchData();
          showToast('Embarcação colocada na fila de descida com sucesso!', 'success');
        }}
      />

      {planoNavegacaoReserva && (
        <PlanoNavegacaoModal
          isOpen={!!planoNavegacaoReserva}
          onClose={() => setPlanoNavegacaoReserva(null)}
          reservation={planoNavegacaoReserva}
          boat={getEmbarcacao(planoNavegacaoReserva.embarcacaoId)}
          client={getCliente(planoNavegacaoReserva.clienteId)}
          onEdit={(res) => {
            setPlanoNavegacaoReserva(null);
            setEditingPlanoReserva(res);
          }}
          onDelete={(res) => {
            setPlanoNavegacaoReserva(null);
            setRemovingReserva(res);
          }}
        />
      )}

      <EditarPlanoNavegacaoModal
        isOpen={!!editingPlanoReserva}
        onClose={() => setEditingPlanoReserva(null)}
        reservation={editingPlanoReserva}
        boats={data?.boats || []}
        clients={data?.clients || []}
        onSaved={(updated) => {
          void handlePlanoSaved(updated);
        }}
        onRequestDelete={(res) => setRemovingReserva(res)}
      />

      <RemoverFilaConfirmModal
        isOpen={!!removingReserva}
        reservation={removingReserva}
        boatTitle={(() => {
          if (!removingReserva) return '';
          const b = getEmbarcacao(removingReserva.embarcacaoId);
          return b ? getBoatCode(b) : removingReserva.modeloAvulso || removingReserva.barcoNome || removingReserva.embarcacaoNome || 'Embarcação';
        })()}
        clientTitle={(() => {
          if (!removingReserva) return '';
          const c = getCliente(removingReserva.clienteId);
          return c?.nome || removingReserva.nomeAvulso || removingReserva.clienteNome || 'Cliente';
        })()}
        onClose={() => setRemovingReserva(null)}
        onConfirmCancel={handleCancelReserva}
        onConfirmDeletePermanent={handleDeleteReservaPermanent}
      />

      {ConfirmDialogElement}
    </div>
  );
}
