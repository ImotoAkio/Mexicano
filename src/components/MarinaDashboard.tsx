import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getBoatCode } from '../utils/boatUtils';
import { LogOut, Ship, Clock, CheckCircle2, Droplets, ArrowRight, Loader2, Save, Camera, Navigation, Anchor, Image as ImageIcon, Check, ChevronLeft, ChevronRight, User as UserIcon, ClipboardList, Zap, Bell, X, Layers, Truck, Shield, Home, Menu, TrendingUp, CalendarDays, Settings, Volume2, VolumeX, LifeBuoy, Flame, Calendar, Banknote, QrCode, CreditCard, Building2, Wrench, Printer, Wallet, Plus, Users, Compass, MapPin, Package, Edit3, Trash2 } from 'lucide-react';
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
import FinanceSchedulesPage from './FinanceSchedulesPage';
import MarinaAgendamentosView from './MarinaAgendamentosView';
import AdicionarFilaModal from './AdicionarFilaModal';
import ControleFolgasPage from './ControleFolgasPage';
import ControleAtividadesPage from './ControleAtividadesPage';
import AvisosSaidaPage from './AvisosSaidaPage';
import SettingsPage from './SettingsPage';
import PlanoNavegacaoModal from './PlanoNavegacaoModal';
import EditarPlanoNavegacaoModal from './EditarPlanoNavegacaoModal';
import RemoverFilaConfirmModal from './RemoverFilaConfirmModal';
import { getFuelInventory, consumeFuelForEmbarcacao } from '../utils/fuelInventory';
import { getFuelPrice } from '../utils/constants';
import { uploadPhotoToStorage } from '../utils/checklistStorage';
import refFrente from '../assets/images/checklist/frente.png';
import refTras from '../assets/images/checklist/tras.png';
import refEsquerda from '../assets/images/checklist/esquerda.png';
import refDireita from '../assets/images/checklist/direita.png';
import refPainel from '../assets/images/checklist/painel.png';
import refCasco from '../assets/images/checklist/casco.png';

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

const formatDisplayDate = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const yyyy = parseInt(parts[0], 10);
  const mm = parseInt(parts[1], 10) - 1;
  const dd = parseInt(parts[2], 10);
  const d = new Date(yyyy, mm, dd);
  const months = ['Jan.', 'Fev.', 'Mar.', 'Abr.', 'Mai.', 'Jun.', 'Jul.', 'Ago.', 'Set.', 'Out.', 'Nov.', 'Dez.'];
  const dayStr = String(d.getDate()).padStart(2, '0');
  return `${dayStr} De ${months[d.getMonth()]}`;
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

  // Rastreamento para suprimir eco e evitar recarregamentos no cliente que originou a ação
  const recentLocalUpdates = useRef<Map<string, number>>(new Map());
  const lastFetchTimeRef = useRef<number>(Date.now());

  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'success' | 'warning' } | null>(null);
  const showToast = (msg: string, type: 'info' | 'success' | 'warning' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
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

    // Prevenir comportamento padrão do HTML5 Drag and Drop em toda a janela
    // Se o usuário soltar um cartão acidentalmente fora da coluna, o navegador NÃO navega/recarrega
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

      // Se esta atualização foi gerada pelo próprio usuário há menos de 5 segundos, suprimir o eco
      if (reservationData?.id && recentLocalUpdates.current.has(reservationData.id)) {
        const time = recentLocalUpdates.current.get(reservationData.id)!;
        if (Date.now() - time < 5000) {
          recentLocalUpdates.current.delete(reservationData.id);
          return;
        }
        recentLocalUpdates.current.delete(reservationData.id);
      }

      // 1. Tocar bip sonoro apenas para eventos externos reais
      try {
        if (action === 'cancel') {
          playMarinaBeep('alerta');
        } else if (action === 'new') {
          playMarinaBeep('reserva');
        }
      } catch (err) {
        console.warn('[MarinaDashboard] Falha ao reproduzir áudio:', err);
      }

      // 2. Atualização otimista imediata na memória para renderização fluida sem recarregar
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

        // 3. Notificação visual via Toast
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
          new:     { msg: `Nova reserva na fila: ${boatLabel}${clientSuffix}`, type: 'info' },
          checkin: { msg: `Check-in confirmado: ${boatLabel}${clientSuffix}${checkinSuffix}`, type: 'success' },
          cancel:  { msg: `Reserva cancelada: ${boatLabel}${clientSuffix}`, type: 'warning' },
          upsert:  { msg: `Reserva atualizada: ${boatLabel}${clientSuffix}`, type: 'info' },
          status:  { msg: `Status atualizado: ${boatLabel}`, type: 'info' },
          update:  { msg: `Reserva atualizada: ${boatLabel}`, type: 'info' },
          delete:  { msg: `Reserva removida da fila`, type: 'warning' },
        };

        const info = messages[action] || { msg: `Atualização: ${boatLabel}`, type: 'info' as const };
        showToast(info.msg, info.type);
      } else {
        showToast('Fila do Píer atualizada em tempo real', 'info');
      }
    });

    // Atualizações adicionais relevantes para o painel da marina (chamados, combustivel, caixa)
    socket.on('chamado_update', () => fetchData());
    socket.on('fuel_inventory_updated', () => fetchData());
    socket.on('marina_caixa_update', () => fetchData());

    // Sincronização ao alternar abas do navegador (sync silencioso após >15s) + backstop a cada 30s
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
      socket.disconnect();
    };
  }, []);

  // Calculo de movimentacao semanal real para o grafico SVG (Hook antes de retornos condicionais)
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

  // Cálculo dinâmico de Eficiência Operacional (descidas antes ou no horário de previsão de saída)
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

    // Se nenhuma descida foi realizada no dia, a eficiência é 0%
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
      try {
        localStorage.setItem('marina_data_cache', JSON.stringify(json));
      } catch {}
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
      alert('O checklist de subida só pode ser realizado na aba Retornaram, após o abastecimento da embarcação.');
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
    setPaymentType('pix');
    setComprovanteUrl(null);
    setFuelAction('only_fuel');
    setFuelModalOpen(true);
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>, angleId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingAngle(angleId);
    try {
      const imageUrl = await uploadPhotoToStorage(file);
      setChecklistFotos(prev => ({ ...prev, [angleId]: [...(prev[angleId] || []), imageUrl] }));
    } catch (err) {
      alert('Erro ao fazer upload da foto.');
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
      alert('Erro ao fazer upload do comprovante.');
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
    // Prevent reverting fully processed return tickets unless confirmed
    if (reserva.abastecimentoLitros > 0 && targetCol !== 'retornaram') {
      if (!confirm("Esta embarcação já retornou e possui registros de abastecimento. Retorná-la a um estado anterior manterá esses dados. Deseja continuar?")) return;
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
        showToast(errData.message || 'Não foi possível mover a embarcação (verifique pendências financeiras).', 'warning');
        return;
      }

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === reserva.id ? updatedReserva : r)
      }));
      await logAction('Estágio Alterado', `Embarcação movida para: ${targetCol}`, reserva.embarcacaoId, currentOperator);
      showToast('Estágio da embarcação atualizado.', 'info');
    } catch (err) {
      alert('Erro ao atualizar o estágio.');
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

      // Normal expected sequential flow
      if (originCol === 'agendados' && targetCol === 'nopier') {
        await executeRegistrarDescida([], reserva);
      } else if (originCol === 'nopier' && targetCol === 'navegando') {
        await executeMarcarSaida(reserva);
      } else if (targetCol === 'retornaram') {
        // ALWAYS show fuel / return prompt if going to "retornaram", regardless of origin
        openFuelForChegada(reserva);
      } else {
        // Any other non-standard movement (skipping, or reverting backward)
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
      alert('Erro ao salvar checklist.');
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
        showToast(errData.message || 'Descida bloqueada por pendência financeira.', 'warning');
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
      alert('Erro ao salvar descida.');
    }
  };

  const executeMarcarSaida = async (reserva: any) => {
    if (!confirm("Confirmar a saída efetiva da embarcação do pier?")) return;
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
        showToast(errData.message || 'Saída bloqueada por pendência financeira.', 'warning');
        return;
      }
      
      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === reserva.id ? updatedReserva : r)
      }));
      await logAction('Saída', 'Marcou saída da embarcação', reserva.embarcacaoId, currentOperator);
      showToast('Saída da embarcação registrada!', 'info');
    } catch (err) {
      alert('Erro ao marcar saída.');
    }
  };

  const handleConfirmFuelAndRegisterArrival = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReserva) return;
    if (!liters || Number(liters) < 0) {
      alert('Preencha os litros corretamente.');
      return;
    }
    
    setIsSubmitting(true);
    
    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const litersNum = Number(liters) || 0;
    const currentOperator = operadorNome || localStorage.getItem('user_name') || localStorage.getItem('usuario_nome') || 'Gerente';
    
    const updatedReserva = { 
      ...selectedReserva, 
      horaChegada: selectedReserva.horaChegada || horaAtual,
      statusMarina: selectedReserva.statusMarina || 'chegada',
      operadorChegada: selectedReserva.operadorChegada || currentOperator,
      abastecimentoOperador: currentOperator,
      abastecimentoLitros: litersNum > 0 ? litersNum : (selectedReserva.abastecimentoLitros || 0),
      abastecimentoFormaPagamento: fuelAction === 'fuel_and_pay' ? paymentType : null,
      abastecimentoComprovanteUrl: comprovanteUrl || selectedReserva.abastecimentoComprovanteUrl || null,
      abastecimentoStatusCobranca: litersNum > 0 ? (fuelAction === 'fuel_and_pay' ? 'pago' : 'pendente') : (selectedReserva.abastecimentoStatusCobranca || 'sem_abastecimento'),
      abastecimentoDataHora: selectedReserva.abastecimentoDataHora || new Date().toISOString()
    };

    recentLocalUpdates.current.set(selectedReserva.id, Date.now());

    try {
      await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
      });

      const previousLiters = Number(selectedReserva.abastecimentoLitros || 0);
      const diff = litersNum - previousLiters;
      const boatName = selectedReserva.barcoNome || getEmbarcacao(selectedReserva.embarcacaoId)?.nome || 'Embarcação';

      if (diff > 0) {
        const { consumeFuelForEmbarcacao } = await import('../utils/fuelInventory');
        await consumeFuelForEmbarcacao(diff, boatName, currentOperator);
      } else if (diff < 0) {
        const { restoreFuelForEmbarcacao } = await import('../utils/fuelInventory');
        await restoreFuelForEmbarcacao(Math.abs(diff), `Ajuste de abastecimento: ${boatName}`, currentOperator);
      }

      setData((prev: any) => ({
        ...prev,
        reservations: prev.reservations.map((r: any) => r.id === updatedReserva.id ? updatedReserva : r)
      }));
      
      const statusLog = litersNum > 0
        ? (fuelAction === 'fuel_and_pay' ? 'Cobrado imediatamente' : 'Pendente de cobrança')
        : 'Sem abastecimento';
      await logAction('Chegada', `Marcou chegada e abastecimento de ${litersNum}L (${statusLog})`, updatedReserva.embarcacaoId, currentOperator);

      setFuelModalOpen(false);
      showToast('Chegada e abastecimento salvos com sucesso!', 'success');
    } catch (err) {
      alert('Erro ao salvar chegada.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeRegistrarSubida = async (fotosChecklistSubida: string[], reservaTarget?: any) => {
    const alvo = reservaTarget || selectedReserva;
    if (!alvo) return;
    if (!alvo.horaChegada && alvo.statusMarina !== 'chegada') {
      alert('A subida só pode ser registrada na aba Retornaram, após o abastecimento da embarcação.');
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
      alert('Erro ao salvar subida.');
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
      alert('Erro ao confirmar reserva.');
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

  // Dados reais de estoque do módulo de tanques (fuelInventory)
  const fuelInventory = getFuelInventory();
  const tanqueLitros = fuelInventory.tanquePrincipalLitros || 0;
  const tanqueCapacidade = fuelInventory.tanqueCapacidadeMaxima || 10000;
  const tanquePct = Math.min(100, Math.round((tanqueLitros / tanqueCapacidade) * 100));

  const galoesQtd = fuelInventory.galoesPierQuantidade || 0;
  const galaoParcial = fuelInventory.galaoParcialLitros || 0;
  const totalLitrosGaloes = (galoesQtd * (fuelInventory.galoesCapacidadeLitros || 20)) + galaoParcial;

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-950 text-white">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-950 text-white flex-col gap-4">
        <p className="text-red-400">{error}</p>
        <button onClick={onLogout} className="px-4 py-2 bg-slate-800 rounded-lg">Sair</button>
      </div>
    );
  }

  return (
    <div className={`${embedded ? 'h-full' : 'h-[100dvh]'} w-full flex bg-[#f4f5f7] font-sans text-slate-800 overflow-hidden relative`}>
      
      {/* Sidebar - Light Theme Executiva (Desktop & Tablet) */}
      <aside className={`hidden sm:flex bg-white border-r border-slate-200 flex-col h-full transition-all duration-300 overflow-hidden z-30 shrink-0 ${isSidebarOpen ? 'w-64' : 'w-20'}`}>
        <div className="min-h-[4.5rem] flex items-center justify-between px-3 border-b border-slate-100">
          <div className="flex items-center min-w-0 flex-1 justify-center py-2">
            <Logo className="h-10 w-full text-[#B69D74]" editable={true} />
          </div>
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors hidden sm:block cursor-pointer shrink-0 ml-1"
            title={isSidebarOpen ? "Recolher Menu" : "Expandir Menu"}
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-5 px-3 space-y-6 subtle-scrollbar">
          {/* Visão Geral */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Visão Geral</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('home')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'home' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Visão Geral"
              >
                <Home className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Visão Geral</span>}
              </button>
            </nav>
          </div>

          {/* Operação do Píer */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Operação do Píer</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('operacao')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'operacao' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Fila do Píer"
              >
                <Ship className="w-4 h-4 shrink-0" />
                {isSidebarOpen && (
                  <div className="flex items-center justify-between w-full">
                    <span>Fila do Píer</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeTab === 'operacao' ? 'bg-white/20 text-white' : 'bg-blue-500/20 text-blue-600'}`}>{countTodas}</span>
                  </div>
                )}
              </button>

              <button 
                onClick={() => setActiveTab('checklists')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'checklists' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Auditoria de Checklists"
              >
                <ClipboardList className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Auditoria Checklists</span>}
              </button>

              <button 
                onClick={() => setActiveTab('aviso-saida')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'aviso-saida' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Planos de Navegação"
              >
                <Printer className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Planos de Navegação</span>}
              </button>
            </nav>
          </div>

          {/* Cadastros & Reservas */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Cadastros & Reservas</p>}
            <nav className="space-y-1">
              <button
                onClick={() => setActiveTab('embarcacoes')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${(activeTab === 'embarcacoes' || activeTab === 'embarcacoes-clientes') ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Embarcações da Marina e Frota"
              >
                <Ship className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Embarcações</span>}
              </button>

              <button
                onClick={() => setActiveTab('clientes')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'clientes' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Clientes e Cotistas da Marina"
              >
                <Users className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Clientes</span>}
              </button>

              <button 
                onClick={() => setActiveTab('agendamentos')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'agendamentos' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Consulta de Agendamentos"
              >
                <CalendarDays className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Consulta Agendamentos</span>}
              </button>
            </nav>
          </div>

          {/* Serviços & Manutenção */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Serviços & Manutenção</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('chamados')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'chamados' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Chamados de Serviços e Manutenção (Peças & Serviços)"
              >
                <Wrench className="w-4 h-4 shrink-0" />
                {isSidebarOpen && (
                  <div className="flex items-center justify-between w-full">
                    <span>Chamados de Serviços</span>
                    {countPendingChamados > 0 && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeTab === 'chamados' ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-600'}`}>
                        {countPendingChamados}
                      </span>
                    )}
                  </div>
                )}
              </button>
            </nav>
          </div>

          {/* Insumos & Combustível */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Insumos & Combustível</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('combustivel')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'combustivel' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Vendas de Combustível"
              >
                <Droplets className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Abastecimentos</span>}
              </button>

              <button 
                onClick={() => setActiveTab('tanques')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'tanques' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Estoque de Tanques"
              >
                <Truck className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Estoque de Tanques</span>}
              </button>
            </nav>
          </div>

          {/* Caixa & Financeiro */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Caixa & Financeiro</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('caixa')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'caixa' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Controle de Caixa da Marina"
              >
                <Wallet className="w-4 h-4 shrink-0 text-emerald-500" />
                {isSidebarOpen && <span>Controle de Caixa</span>}
              </button>
            </nav>
          </div>

          {/* Gestão de Equipe */}
          <div>
            {isSidebarOpen && <p className="px-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Gestão de Equipe</p>}
            <nav className="space-y-1">
              <button 
                onClick={() => setActiveTab('atividades')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'atividades' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Controle de Atividades"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-600" />
                {isSidebarOpen && <span>Controle de Atividades</span>}
              </button>

              <button 
                onClick={() => setActiveTab('folgas')}
                className={`w-full flex items-center px-3 py-2.5 rounded-xl transition-all text-xs font-bold cursor-pointer ${isSidebarOpen ? 'space-x-3' : 'justify-center'} ${activeTab === 'folgas' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                title="Controle de Folgas"
              >
                <Calendar className="w-4 h-4 shrink-0" />
                {isSidebarOpen && <span>Controle de Folgas</span>}
              </button>
            </nav>
          </div>
        </div>

        {/* Sidebar Footer User Info & Action Buttons */}
        <div className="p-3 border-t border-slate-100 bg-slate-50/50">
          <div className={`flex items-center ${isSidebarOpen ? 'justify-between' : 'flex-col gap-2 justify-center'}`}>
            {isSidebarOpen && (
              <div className="min-w-0 flex items-center space-x-2">
                <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                  {(operadorNome || 'Gerente').substring(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate leading-none">{operadorNome || 'Gerente'}</p>
                  <p className="text-[10px] text-slate-400 font-medium truncate mt-0.5">Gerente de Marina</p>
                </div>
              </div>
            )}
            
            <div className="flex items-center gap-1">
              <button 
                type="button"
                onClick={handleToggleSound}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  isSoundActive
                    ? 'text-blue-600 hover:bg-blue-50'
                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
                }`}
                title={isSoundActive ? 'Alertas sonoros ativados (clique para silenciar)' : 'Alertas sonoros silenciados (clique para ativar)'}
              >
                {isSoundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <button 
                onClick={() => setActiveTab('configuracoes')}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'configuracoes' 
                    ? 'text-blue-600 bg-blue-100/80 font-bold shadow-xs' 
                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
                }`}
                title="Configurações do Sistema"
              >
                <Settings className="w-4 h-4" />
              </button>

              <button 
                onClick={onLogout}
                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                title="Sair do sistema"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer com todas as abas da Marina */}
      {isMobileNavOpen && (
        <div className="sm:hidden fixed inset-0 z-[70] flex">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setIsMobileNavOpen(false)}
          />
          <div className="relative w-[82vw] max-w-[300px] h-full bg-white shadow-2xl flex flex-col overflow-hidden z-10 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Logo className="h-7 w-auto text-[#B69D74]" />
                <span className="text-xs font-black text-slate-800 uppercase truncate">Módulos Marina</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileNavOpen(false)}
                className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                aria-label="Fechar menu Marina"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4 subtle-scrollbar">
              {[
                {
                  title: 'Operação do Píer',
                  items: [
                    { id: 'home', label: 'Visão Geral', icon: Home },
                    { id: 'operacao', label: `Fila do Píer (${countTodas})`, icon: Ship },
                    { id: 'checklists', label: 'Auditoria Checklists', icon: ClipboardList },
                    { id: 'aviso-saida', label: 'Planos de Navegação', icon: Printer },
                  ]
                },
                {
                  title: 'Cadastros & Reservas',
                  items: [
                    { id: 'embarcacoes', label: 'Embarcações', icon: Ship },
                    { id: 'clientes', label: 'Clientes', icon: Users },
                    { id: 'agendamentos', label: 'Consulta Agendamentos', icon: CalendarDays },
                  ]
                },
                {
                  title: 'Serviços & Insumos',
                  items: [
                    { id: 'chamados', label: `Chamados${countPendingChamados > 0 ? ` (${countPendingChamados})` : ''}`, icon: Wrench },
                    { id: 'combustivel', label: 'Abastecimentos', icon: Droplets },
                    { id: 'tanques', label: 'Estoque de Tanques', icon: Truck },
                    { id: 'caixa', label: 'Controle de Caixa', icon: Wallet },
                  ]
                },
                {
                  title: 'Equipe & Sistema',
                  items: [
                    { id: 'atividades', label: 'Controle de Atividades', icon: CheckCircle2 },
                    { id: 'folgas', label: 'Controle de Folgas', icon: Calendar },
                    { id: 'configuracoes', label: 'Configurações', icon: Settings },
                  ]
                }
              ].map((sec) => (
                <div key={sec.title}>
                  <p className="px-2.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">{sec.title}</p>
                  <div className="space-y-1">
                    {sec.items.map((item) => {
                      const Icon = item.icon;
                      const isAct = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(item.id as MarinaTabType);
                            setIsMobileNavOpen(false);
                          }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                            isAct ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Area Principal */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full overflow-hidden">
        
        {/* Mobile Header Bar (Exibido apenas em telas menores que sm) */}
        <div className="sm:hidden px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileNavOpen(true)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0"
              title="Abrir seções da Marina"
            >
              <Menu className="w-4 h-4" />
              <span>Marina</span>
            </button>
            {!embedded && (
              <Logo className="h-7 w-28 text-[#B69D74] shrink-0" editable={true} />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleToggleSound}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${isSoundActive ? 'text-blue-600 bg-blue-50' : 'text-slate-400 hover:bg-slate-100'}`}
              title="Alertas sonoros"
            >
              {isSoundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button 
              onClick={() => setActiveTab('configuracoes')}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                activeTab === 'configuracoes' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-500 hover:bg-slate-100'
              }`}
              title="Configurações"
            >
              <Settings className="w-4 h-4" />
            </button>
            {!embedded && onLogout && (
              <button 
                onClick={onLogout}
                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                title="Sair"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Content Body com Scroll Interno */}
        <main className="flex-1 min-h-0 overflow-y-auto subtle-scrollbar p-3 sm:p-6 bg-[#f4f5f7] pb-6">
          
          {/* ABA HOME: VISÃO GERAL EXECUTIVA & RELATÓRIOS */}
          {activeTab === 'home' && (
            <div className="space-y-6 max-w-7xl mx-auto pb-10">
              
              {/* Header Executivo & Controles de Período */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200/80 rounded-full text-[10px] font-black uppercase tracking-wider">
                      Painel Gerencial Marina
                    </span>
                    <span className="text-xs font-semibold text-slate-400">• {displayDateStr}</span>
                  </div>
                  <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
                    Controle Operacional & Analytics
                  </h1>
                  <p className="text-xs text-slate-500 font-medium">
                    Visão consolidada do fluxo do píer, ocupação de vagas, estoque de combustível e histórico de relatórios.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button 
                    onClick={() => setActiveTab('chamados')}
                    className="px-3.5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>Chamados</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('embarcacoes')}
                    className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    title="Embarcações da Marina e Frota"
                  >
                    <Ship className="w-4 h-4" />
                    <span>Embarcações</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('clientes')}
                    className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    title="Clientes e Cotistas da Marina"
                  >
                    <Users className="w-4 h-4" />
                    <span>Clientes</span>
                  </button>
                  <button 
                    onClick={() => setActiveTab('operacao')}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                  >
                    <Ship className="w-4 h-4" />
                    <span>Fila do Píer</span>
                  </button>
                  <button 
                    onClick={() => setActiveTab('combustivel')}
                    className="px-3 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <Droplets className="w-4 h-4 text-amber-400" />
                    <span>Combustível</span>
                  </button>
                </div>
              </div>

              {/* Metric Cards Grid - Estilo Analytics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Metric 1: Agendamentos Hoje */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs hover:shadow-md transition-all space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Agendamentos Hoje</span>
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold border border-amber-100">
                      <Clock className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-slate-900">{countTotalAgendamentos}</span>
                      {countConfirmados > 0 ? (
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-0.5 border border-emerald-100/60">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>{countConfirmados} Confirmada{countConfirmados > 1 ? 's' : ''}</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full flex items-center gap-0.5 border border-amber-100/60">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Agendadas</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 font-medium mt-1">
                      {countConfirmados > 0 
                        ? `${countConfirmados} confirmada(s) • ${countApenasAgendados} aguardando check-in` 
                        : 'Total de descidas agendadas no dia'}
                    </p>
                    {homeDayAcessorios.totalReservasComAcessorios > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('operacao')}
                        className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 text-[10px] font-bold transition-colors cursor-pointer"
                      >
                        <Package className="w-3 h-3 text-amber-700" />
                        <span>
                          {homeDayAcessorios.totalReservasComAcessorios} com acessórios
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Metric 2 */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs hover:shadow-md transition-all space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">No Píer Prontas</span>
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold border border-blue-100">
                      <Anchor className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-slate-900">{countNoPier}</span>
                      <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                        Na água
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-medium mt-1">Barcos prontos à espera do cliente</p>
                  </div>
                </div>

                {/* Metric 3 */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs hover:shadow-md transition-all space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Navegando no Rio</span>
                    <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center font-bold border border-sky-100">
                      <Navigation className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-slate-900">{countNavegando}</span>
                      <span className="text-[11px] font-bold text-sky-600 bg-sky-50 px-2 py-0.5 rounded-full">
                        Em rio
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-medium mt-1">Barcos navegando no rio</p>
                  </div>
                </div>

                {/* Metric 4 */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs hover:shadow-md transition-all space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Total Embarcações</span>
                    <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold border border-indigo-100">
                      <Ship className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-black text-slate-900">{data?.boats?.length || 0}</span>
                      <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                        Cadastradas
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-medium mt-1">Total de barcos sob gestão da marina</p>
                  </div>
                </div>
              </div>

              {/* Analytics Section: Gráficos de Tendência & Desempenho Operacional */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Main Movement Graph Card (Dynamic SVG Line Chart) */}
                <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-extrabold text-base text-slate-900">Movimentação Operacional no Píer</h3>
                      <p className="text-xs text-slate-400">Fluxo semanal de descidas e saídas de embarcações</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg">
                        Semana Atual
                      </span>
                    </div>
                  </div>

                  {/* Dynamic SVG Area Chart */}
                  <div className="w-full pt-4 pb-2">
                    <div className="relative h-48 w-full">
                      <svg className="w-full h-full overflow-visible" viewBox="0 0 500 150">
                        <defs>
                          <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.35" />
                            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>
                        {/* Grid lines */}
                        <line x1="40" y1="30" x2="460" y2="30" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="40" y1="70" x2="460" y2="70" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="40" y1="110" x2="460" y2="110" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="4 4" />

                        {/* Smooth trend path passing exactly through every point */}
                        {chartFillD && (
                          <path
                            d={chartFillD}
                            fill="url(#chartGradient)"
                          />
                        )}
                        {chartPathD && (
                          <path
                            d={chartPathD}
                            fill="none"
                            stroke="#2563eb"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Data Points - Fixed and Exactly Aligned to Curve (x, y) */}
                        {chartPoints.map((pt, idx) => (
                          <g key={idx}>
                            {/* Number badge label above point */}
                            <text
                              x={pt.x}
                              y={pt.y - 10}
                              textAnchor="middle"
                              className="text-[11px] font-black fill-blue-700 select-none pointer-events-none"
                            >
                              {pt.count}
                            </text>
                            {/* Circle indicator - Fixed, strictly at (x, y) without hover displacement */}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="5"
                              fill="#2563eb"
                              stroke="#ffffff"
                              strokeWidth="2.5"
                            />
                          </g>
                        ))}
                      </svg>
                    </div>

                    {/* X Axis Labels */}
                    <div className="flex justify-between text-[11px] font-bold text-slate-400 pt-2 border-t border-slate-100 px-4">
                      {chartDays.map((d, i) => (
                        <span key={i} className="text-center w-8">{d.dayName}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Efficiency Gauge Ring Card (Radial Gauge) */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-extrabold text-base text-slate-900">Eficiência Operacional</h3>
                      <p className="text-xs text-slate-400">Descidas antes ou no horário de saída previsto</p>
                    </div>
                  </div>

                  {/* SVG Semi-Circle / Gauge Ring */}
                  <div className="flex flex-col items-center justify-center my-auto py-2">
                    <div className="relative w-44 h-32 flex items-center justify-center">
                      <svg className="w-44 h-44 -rotate-90 transform" viewBox="0 0 100 100">
                        {/* Background track */}
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="transparent"
                          stroke="#f1f5f9"
                          strokeWidth="10"
                          strokeDasharray="251.2"
                          strokeDashoffset="0"
                          strokeLinecap="round"
                        />
                        {/* Active progress track */}
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="transparent"
                          stroke={
                            !operationalEfficiency.temDados
                              ? '#e2e8f0'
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
                        <span className="text-3xl font-black text-slate-900 font-mono">
                          {operationalEfficiency.percentual}%
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Pontualidade
                        </span>
                      </div>
                    </div>

                    <div className={`w-full border rounded-xl p-3 text-center mt-2 ${
                      operationalEfficiency.temDados
                        ? operationalEfficiency.percentual >= 90
                          ? 'bg-emerald-50 border-emerald-100'
                          : operationalEfficiency.percentual >= 70
                            ? 'bg-amber-50 border-amber-100'
                            : 'bg-rose-50 border-rose-100'
                        : 'bg-slate-50 border-slate-100'
                    }`}>
                      {operationalEfficiency.temDados ? (
                        <>
                          <p className={`text-xs font-bold ${
                            operationalEfficiency.percentual >= 90
                              ? 'text-emerald-800'
                              : operationalEfficiency.percentual >= 70
                                ? 'text-amber-800'
                                : 'text-rose-800'
                          }`}>
                            {operationalEfficiency.totalComPrevisao > 0 
                              ? `${operationalEfficiency.antesDoHorario} de ${operationalEfficiency.totalComPrevisao} ${operationalEfficiency.totalComPrevisao === 1 ? 'embarcação descida' : 'embarcações descidas'} no prazo`
                              : `${operationalEfficiency.totalDescidas} descida(s) realizada(s)`}
                          </p>
                          <p className={`text-[10px] font-medium ${
                            operationalEfficiency.percentual >= 90
                              ? 'text-emerald-600'
                              : operationalEfficiency.percentual >= 70
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }`}>
                            {operationalEfficiency.atrasadas > 0 
                              ? `${operationalEfficiency.atrasadas} descida(s) realizada(s) após a previsão` 
                              : 'Todas as descidas realizadas antes ou no horário previsto'}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-slate-700 font-bold">
                            0 descidas realizadas de {operationalEfficiency.totalAgendados} agendadas
                          </p>
                          <p className="text-[10px] text-slate-500 font-medium">
                            Calculado automaticamente ao registrar descidas no píer
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Control Section: Relatórios de Tanques & Tabela de Atividades Recentes */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Tanques de Combustível Controls - Real Inventory Data */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Droplets className="w-5 h-5 text-blue-600" />
                      <h3 className="font-extrabold text-base text-slate-900">Estoque dos Tanques</h3>
                    </div>
                    <button 
                      onClick={() => setActiveTab('tanques')}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Gerenciar</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    {/* Tanque Principal */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Tanque Principal</span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          tanquePct <= 20 ? 'bg-rose-50 text-rose-700' :
                          tanquePct <= 40 ? 'bg-amber-50 text-amber-700' :
                          'bg-emerald-50 text-emerald-700'
                        }`}>
                          {tanquePct}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-slate-900 font-mono">
                          {tanqueLitros.toLocaleString('pt-BR')} L
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">
                          Cap: {tanqueCapacidade.toLocaleString('pt-BR')}L
                        </span>
                      </div>
                      <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                        <div 
                          className={`h-full rounded-full transition-all ${
                            tanquePct <= 20 ? 'bg-rose-500' :
                            tanquePct <= 40 ? 'bg-amber-500' :
                            'bg-emerald-500'
                          }`} 
                          style={{ width: `${tanquePct}%` }} 
                        />
                      </div>
                    </div>

                    {/* Galões no Píer */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Galões no Píer</span>
                        <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">
                          {galoesQtd} {galoesQtd === 1 ? 'galão cheio' : 'galões cheios'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-slate-900 font-mono">
                          {totalLitrosGaloes.toLocaleString('pt-BR')} L
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {galaoParcial > 0 ? `+ ${galaoParcial}L parcial` : 'Píer pronto'}
                        </span>
                      </div>
                      <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                        <div 
                          className="bg-blue-500 h-full rounded-full transition-all" 
                          style={{ width: `${Math.min(100, Math.round((totalLitrosGaloes / 200) * 100))}%` }} 
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tabela de Atividades Recentes do Píer */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-extrabold text-base text-slate-900">Relatório de Operações no Píer</h3>
                      <p className="text-xs text-slate-400">Últimas movimentações registradas na data</p>
                    </div>
                    <button 
                      onClick={() => setActiveTab('operacao')}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ver Fila Completa</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] font-extrabold uppercase text-slate-400">
                          <th className="pb-2">Embarcação</th>
                          <th className="pb-2">Cliente</th>
                          <th className="pb-2">Estágio Atual</th>
                          <th className="pb-2">Acessórios</th>
                          <th className="pb-2">Prev. Saída</th>
                          <th className="pb-2 text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 font-medium">
                        {(totalDayReservations.slice(0, 5) || []).map((r: any) => {
                          const boat = getEmbarcacao(r.embarcacaoId);
                          const client = getCliente(r.clienteId);
                          const acInfo = analyzeReservaAcessorios(r, client, boat);
                          const isSaida = !!r.horaSaida;
                          const isChegada = !!r.horaChegada;
                          const isSubida = !!r.horaSubida;
                          const isDescida = !!r.horaDescida;
                          const isConfirmado = r.status === 'confirmado' || r.statusMarina === 'confirmada';

                          return (
                            <tr key={r.id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="py-2.5 font-bold text-slate-900">
                                {boat?.nome || 'Embarcação'}
                              </td>
                              <td className="py-2.5 text-slate-600">
                                {client?.nome || 'Cliente'}
                              </td>
                              <td className="py-2.5">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                                  isSubida ? 'bg-emerald-50 text-emerald-700' :
                                  isChegada ? 'bg-teal-50 text-teal-700' :
                                  isSaida ? 'bg-sky-50 text-sky-700' :
                                  isDescida ? 'bg-blue-50 text-blue-700' :
                                  isConfirmado ? 'bg-emerald-50 text-emerald-800' :
                                  'bg-amber-50 text-amber-800'
                                }`}>
                                  {isSubida ? 'Guardada' : isChegada ? 'Retornou' : isSaida ? 'Navegando' : isDescida ? 'No Píer' : isConfirmado ? 'Confirmado' : 'Agendado'}
                                </span>
                              </td>
                              <td className="py-2.5">
                                {acInfo.status === 'com_acessorios' ? (
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {acInfo.items.map((item) => (
                                      <span
                                        key={item.key}
                                        className="px-1.5 py-0.5 bg-amber-50 text-amber-900 border border-amber-200 rounded text-[10px] font-bold"
                                      >
                                        {item.shortLabel}
                                      </span>
                                    ))}
                                  </div>
                                ) : acInfo.status === 'sem_acessorios_confirmado' ? (
                                  <span className="text-[11px] text-slate-500">Não levará</span>
                                ) : acInfo.status === 'aguardando_confirmacao' ? (
                                  <span className="text-[11px] text-amber-600">A definir</span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-2.5 font-mono text-slate-500">
                                {r.previsaoSaida || '--:--'}
                              </td>
                              <td className="py-2.5 text-right space-x-2">
                                <button 
                                  onClick={() => setPlanoNavegacaoReserva(r)}
                                  className="text-[10px] font-bold text-[#B69D74] hover:text-[#917951] cursor-pointer inline-flex items-center gap-0.5"
                                  title="Ver Plano de Navegação do Cliente"
                                >
                                  <Compass className="w-3 h-3" />
                                  <span>Plano</span>
                                </button>
                                <button 
                                  onClick={() => setActiveTab('operacao')}
                                  className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  Ver no Píer
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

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
            reloadData={fetchData}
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

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-sm animate-toast-in">
          <div className={`flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border backdrop-blur-xl ${
            toast.type === 'success' ? 'bg-emerald-950/90 border-emerald-700/50 text-emerald-100' :
            toast.type === 'warning' ? 'bg-amber-950/90 border-amber-700/50 text-amber-100' :
            'bg-slate-950/90 border-blue-700/50 text-blue-100'
          }`}>
            <div className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
              toast.type === 'success' ? 'bg-emerald-500/20' :
              toast.type === 'warning' ? 'bg-amber-500/20' :
              'bg-blue-500/20'
            }`}>
              <Bell className="w-4 h-4" />
            </div>
            <span className="text-sm font-semibold flex-1">{toast.msg}</span>
            <button onClick={() => setToast(null)} className="shrink-0 text-white/50 hover:text-white/80 text-lg font-bold leading-none cursor-pointer">×</button>
          </div>
        </div>
      )}

      {/* Bottom Navigation Bar (Mobile Only - in-flow dentro da área principal para não sobrepor conteúdo) */}
      <div className="sm:hidden shrink-0 bg-white border-t border-slate-200 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-30 safe-area-bottom">
        <div className="flex justify-around items-center h-14 max-w-md mx-auto px-1">
          <button 
            onClick={() => setActiveTab('home')}
            className={`flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer ${activeTab === 'home' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <Home className={`w-5 h-5 ${activeTab === 'home' ? 'fill-blue-100' : ''}`} />
            <span className="text-[9px] font-bold uppercase tracking-wider">Início</span>
          </button>
          <button 
            onClick={() => setActiveTab('operacao')}
            className={`flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer ${activeTab === 'operacao' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <Ship className={`w-5 h-5 ${activeTab === 'operacao' ? 'fill-blue-100' : ''}`} />
            <span className="text-[9px] font-bold uppercase tracking-wider">Fila</span>
          </button>
          <button 
            onClick={() => setActiveTab('checklists')}
            className={`flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer ${activeTab === 'checklists' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <ClipboardList className={`w-5 h-5 ${activeTab === 'checklists' ? 'fill-blue-100' : ''}`} />
            <span className="text-[9px] font-bold uppercase tracking-wider">Checklist</span>
          </button>
          <button 
            onClick={() => setActiveTab('combustivel')}
            className={`flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer ${activeTab === 'combustivel' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <Droplets className={`w-5 h-5 ${activeTab === 'combustivel' ? 'fill-blue-100' : ''}`} />
            <span className="text-[9px] font-bold uppercase tracking-wider">Posto</span>
          </button>
          <button 
            type="button"
            onClick={() => setIsMobileNavOpen(true)}
            className={`flex flex-col items-center justify-center w-full h-full space-y-0.5 transition-colors cursor-pointer ${!['home','operacao','checklists','combustivel'].includes(activeTab) ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[9px] font-bold uppercase tracking-wider">Mais</span>
          </button>
        </div>
      </div>

      {/* Styles for Bottom Sheets */}
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        .animate-slide-up-fast {
          animation: slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes toastIn {
          from { opacity: 0; transform: translate(-50%, -1rem); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }
        .animate-toast-in {
          animation: toastIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
      `}</style>

      {/* Checklist Bottom Sheet Modal */}
      {checklistOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setChecklistOpen(false)}></div>
          
          <div className="bg-white w-full rounded-t-3xl shadow-2xl relative z-10 animate-slide-up-fast pb-8 max-h-[90vh] flex flex-col">
            <div className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 shrink-0"></div>
            
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${checklistMode === 'descida' ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-800'}`}>
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-slate-900 leading-none capitalize">
                    Checklist de {checklistMode}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-1">Fotos do estado da embarcação</p>
                </div>
              </div>
              <button onClick={() => setChecklistOpen(false)} className="p-2 bg-slate-100 text-slate-500 rounded-full active:bg-slate-200">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M1 1L13 13M1 13L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              <p className="text-sm text-slate-600 mb-2">Tire fotos dos ângulos abaixo. Isso não é obrigatório, mas ajuda a comprovar o estado do barco.</p>
              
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
                            <img key={i} src={url} className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0" alt="Miniatura" />
                          ))}
                        </div>
                      )}
                      <div className="relative">
                        {/* Hidden File Input */}
                        <input 
                          type="file" 
                          accept="image/*" 
                          capture="environment"
                          onChange={(e) => handleUploadPhoto(e, angle.id)}
                          className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-pointer"
                          disabled={isUploading}
                        />
                        
                        <div className={`border-2 border-dashed rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2 h-24 transition-colors ${
                          isUploaded 
                            ? 'border-blue-200 bg-blue-50 active:bg-blue-100' 
                            : 'border-slate-200 bg-slate-50 active:bg-slate-100'
                        }`}>
                          {isUploading ? (
                            <Loader2 className="w-6 h-6 text-blue-500 animate-spin" />
                          ) : (
                            <Icon className={`w-6 h-6 ${isUploaded ? 'text-blue-500' : 'text-slate-400'}`} />
                          )}
                          
                          <div>
                            <span className={`block text-[11px] font-bold leading-tight ${isUploaded ? 'text-blue-700' : 'text-slate-700'}`}>
                              {isUploaded ? `${angle.label} (${fotos.length})` : angle.label}
                            </span>
                            {isUploaded && <span className="block text-[10px] text-blue-600 font-medium mt-0.5">Adicionar +</span>}
                            {!isUploaded && !isUploading && (
                              <span className="block text-[10px] text-slate-400 mt-0.5">Tocar p/ Câmera</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 pb-2">
              <label className="text-xs font-bold text-slate-700 block mb-1">Detalhes / Observações</label>
              <textarea
                value={checklistObservacoes}
                onChange={(e) => setChecklistObservacoes(e.target.value)}
                placeholder="Alguma avaria, item faltando, ou observação importante?"
                className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all resize-none min-h-[80px]"
              />
            </div>

            <div className="p-5 pt-2 border-t border-slate-100 shrink-0 space-y-3 mt-auto">
              <button 
                onClick={proceedChecklist}
                className={`w-full py-4 text-white rounded-2xl font-black text-base uppercase tracking-wide flex items-center justify-center gap-2 transition-colors shadow-md ${
                  Object.keys(checklistFotos).length > 0
                    ? 'bg-green-600 active:bg-green-700'
                    : 'bg-slate-900 active:bg-slate-800'
                }`}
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
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Fuel Responsive Modal */}
      {fuelModalOpen && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-end md:justify-center p-0 md:p-4">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity" onClick={() => setFuelModalOpen(false)}></div>

          <div className="bg-white w-full max-w-2xl rounded-t-3xl md:rounded-3xl shadow-2xl relative z-10 animate-slide-up-fast md:animate-scale-in flex flex-col max-h-[90vh]">
            <div className="md:hidden w-12 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 shrink-0"></div>

            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center">
                  <Droplets className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-slate-900 leading-none">Abastecimento</h3>
                  <p className="text-xs text-slate-500 font-medium mt-1">Registrar combustível e retorno</p>
                </div>
              </div>
              <button type="button" onClick={() => setFuelModalOpen(false)} className="p-2 bg-slate-100 text-slate-500 rounded-full hover:bg-slate-200 active:bg-slate-300 transition-colors">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M1 1L13 13M1 13L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            <div className="overflow-y-auto subtle-scrollbar">
              <form onSubmit={handleConfirmFuelAndRegisterArrival} className="p-5 space-y-6">

                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700 block">Litros Abastecidos (L)</label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      pattern="[0-9]*[.,]?[0-9]*"
                      required
                      value={liters}
                      onChange={(e) => setLiters(e.target.value.replace(',', '.'))}
                      className="w-full px-4 py-4 bg-slate-50 border border-slate-200 rounded-2xl font-mono text-2xl font-bold focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                      placeholder="0.0"
                      autoFocus
                    />
                    <span className="absolute right-5 top-4 text-slate-400 font-bold text-xl">L</span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 mt-2">
                    {[0, 50, 100, 150].map(val => (
                      <button
                        type="button"
                        key={val}
                        onClick={() => setLiters(val.toString())}
                        className="py-3 bg-blue-50 text-blue-700 rounded-xl font-bold text-xs border border-blue-100 hover:bg-blue-100 active:bg-blue-200 transition-colors flex items-center justify-center"
                      >
                        {val === 0 ? 'Zero' : '+' + val + 'L'}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500 font-medium">Toque nos botões ou digite os litros manualmente.</p>
                </div>

                {Number(liters) > 0 && (
                  <div className="space-y-6">
                    <div className="space-y-3">
                      <label className="text-sm font-bold text-slate-700 block">Ação do Combustível *</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all " + (fuelAction === 'only_fuel' ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                          <input type="radio" value="only_fuel" checked={fuelAction === 'only_fuel'} onChange={() => setFuelAction('only_fuel')} className="sr-only" />
                          <div className="flex-1">
                            <span className="font-bold text-sm text-sky-900 block">Apenas Lançar Consumo</span>
                            <span className="block text-xs text-sky-700 font-medium mt-0.5">Cobrança pendente/posterior</span>
                          </div>
                        </label>
                        <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all " + (fuelAction === 'fuel_and_pay' ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                          <input type="radio" value="fuel_and_pay" checked={fuelAction === 'fuel_and_pay'} onChange={() => setFuelAction('fuel_and_pay')} className="sr-only" />
                          <div className="flex-1">
                            <span className="font-bold text-sm text-emerald-900 block">Receber Agora</span>
                            <span className="block text-xs text-emerald-700 font-medium mt-0.5">Lançar e registrar pagamento</span>
                          </div>
                        </label>
                      </div>
                    </div>

                    {fuelAction === 'fuel_and_pay' && (
                      <div className="space-y-4 animate-fade-in border-t border-slate-100 pt-5">
                        <label className="text-sm font-bold text-slate-700 block">Forma de Pagamento *</label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all active:scale-[0.98] " + (paymentType === 'dinheiro' ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                            <input type="radio" name="payment" value="dinheiro" checked={paymentType === 'dinheiro'} onChange={() => setPaymentType('dinheiro')} className="sr-only" />
                            <div className="flex-1 text-left">
                              <span className="font-bold text-sm text-emerald-950 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><Banknote className="w-4 h-4 text-emerald-600" /> Dinheiro</span>
                              </span>
                              <span className="block text-xs text-emerald-700 font-medium mt-0.5">R$ {getFuelPrice('dinheiro').toFixed(2).replace('.', ',')}/L (Caixa Físico)</span>
                            </div>
                          </label>
                          <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all active:scale-[0.98] " + (paymentType === 'pix' ? 'border-cyan-500 bg-cyan-50 ring-1 ring-cyan-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                            <input type="radio" name="payment" value="pix" checked={paymentType === 'pix'} onChange={() => setPaymentType('pix')} className="sr-only" />
                            <div className="flex-1 text-left">
                              <span className="font-bold text-sm text-cyan-950 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><QrCode className="w-4 h-4 text-cyan-600" /> PIX</span>
                              </span>
                              <span className="block text-xs text-cyan-700 font-medium mt-0.5">R$ {getFuelPrice('pix').toFixed(2).replace('.', ',')}/L (Conta Bancária)</span>
                            </div>
                          </label>
                          <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all active:scale-[0.98] " + (paymentType === 'cartao_credito' ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                            <input type="radio" name="payment" value="cartao_credito" checked={paymentType === 'cartao_credito'} onChange={() => setPaymentType('cartao_credito')} className="sr-only" />
                            <div className="flex-1 text-left">
                              <span className="font-bold text-sm text-slate-900 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><CreditCard className="w-4 h-4 text-blue-600" /> Cartão Crédito</span>
                              </span>
                              <span className="block text-xs text-slate-500 font-medium mt-0.5">R$ {getFuelPrice('cartao_credito').toFixed(2).replace('.', ',')}/L (Maquininha)</span>
                            </div>
                          </label>
                          <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all active:scale-[0.98] " + (paymentType === 'cartao_debito' ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                            <input type="radio" name="payment" value="cartao_debito" checked={paymentType === 'cartao_debito'} onChange={() => setPaymentType('cartao_debito')} className="sr-only" />
                            <div className="flex-1 text-left">
                              <span className="font-bold text-sm text-slate-900 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><CreditCard className="w-4 h-4 text-blue-600" /> Cartão Débito</span>
                              </span>
                              <span className="block text-xs text-slate-500 font-medium mt-0.5">R$ {getFuelPrice('cartao_debito').toFixed(2).replace('.', ',')}/L (Maquininha)</span>
                            </div>
                          </label>
                          <label className={"flex items-center p-3 border rounded-xl cursor-pointer transition-all active:scale-[0.98] sm:col-span-2 " + (paymentType === 'faturado' ? 'border-purple-500 bg-purple-50 ring-1 ring-purple-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                            <input type="radio" name="payment" value="faturado" checked={paymentType === 'faturado'} onChange={() => setPaymentType('faturado')} className="sr-only" />
                            <div className="flex-1 text-left">
                              <span className="font-bold text-sm text-purple-950 flex items-center gap-1.5">
                                <Building2 className="w-4 h-4 text-purple-600" />
                                <span>Administradora (Pós-pago)</span>
                              </span>
                              <span className="block text-xs text-purple-700 font-medium mt-0.5">R$ 13,00/L</span>
                            </div>
                          </label>
                        </div>

                        <div className="mt-2 p-4 bg-slate-900 rounded-2xl text-white flex justify-between items-center shadow-inner">
                          <span className="text-sm font-bold text-slate-300">Total a lançar:</span>
                          <span className="font-black text-2xl font-mono text-[#B69D74]">
                            R$ {(Number(liters) * getFuelPrice(paymentType)).toFixed(2).replace('.', ',')}
                          </span>
                        </div>

                        {['pix', 'cartao_credito', 'cartao_debito'].includes(paymentType) && (
                          <div className="mt-4 p-4 border border-slate-200 rounded-2xl bg-white space-y-3">
                            <label className="text-sm font-bold text-slate-700 block">
                              Comprovante de Pagamento <span className="text-xs font-normal text-slate-400">(Opcional)</span>
                            </label>

                            {comprovanteUrl ? (
                              <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                                {comprovanteUrl.endsWith('.pdf') ? (
                                  <div className="flex items-center justify-center p-6 bg-slate-100">
                                    <span className="text-sm font-medium text-slate-500">PDF Anexado</span>
                                  </div>
                                ) : (
                                  <img src={comprovanteUrl} alt="Comprovante" className="w-full h-32 object-cover" />
                                )}
                                <button
                                  type="button"
                                  onClick={() => setComprovanteUrl(null)}
                                  className="absolute top-2 right-2 p-1.5 bg-white/90 rounded-full text-red-500 shadow-sm"
                                >
                                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M1 1L13 13M1 13L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                                  </svg>
                                </button>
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
                                  className="w-full py-4 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center gap-2 text-slate-500 hover:text-slate-700 hover:border-slate-400 cursor-pointer transition-colors active:bg-slate-100"
                                >
                                  {isUploadingComprovante ? (
                                    <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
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

                <div className="pt-4 mt-2 border-t border-slate-100 sticky bottom-0 bg-white pb-2 flex-shrink-0">
                  {Number(liters) === 0 ? (
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-4 bg-slate-900 text-white rounded-2xl font-black text-base uppercase tracking-wide flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-70 transition-colors shadow-md cursor-pointer"
                    >
                      <ArrowRight className="w-5 h-5" />
                      Confirmar Chegada (Sem Abastecimento)
                    </button>
                  ) : fuelAction === 'only_fuel' ? (
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-4 bg-sky-600 text-white rounded-2xl font-black text-base uppercase tracking-wide flex items-center justify-center gap-2 hover:bg-sky-700 disabled:opacity-70 transition-colors shadow-md cursor-pointer"
                    >
                      <Check className="w-5 h-5" />
                      Lançar Consumo e Chegada
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-black text-base uppercase tracking-wide flex items-center justify-center gap-2 hover:bg-emerald-700 disabled:opacity-70 transition-colors shadow-md cursor-pointer"
                    >
                      <Check className="w-5 h-5" />
                      Confirmar Chegada & Pagamento
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {detailsModalOpen && detailsReserva && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in" onClick={() => setDetailsModalOpen(false)}>
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900">Detalhes da Reserva</h3>
              <button onClick={() => setDetailsModalOpen(false)} className="p-2 text-slate-400 hover:bg-slate-100 rounded-full">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M1 1L13 13M1 13L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
            </div>
            
            <div className="p-5 max-h-[70vh] overflow-y-auto space-y-6 subtle-scrollbar">
              <div className="mb-2">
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
                          <span className="bg-slate-900 text-white px-2 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums">
                            #{posFila}
                          </span>
                        )}
                        <h3 className="font-black text-2xl text-slate-900 leading-none">
                          {detailBoatTitle}
                        </h3>
                        {detailBoat?.numero && (
                          <span className="bg-slate-100 text-slate-800 border border-slate-200 px-2 py-0.5 rounded-md text-xs font-bold font-mono">
                            {detailBoat.numero}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-500 text-sm font-medium">
                        {detailClientTitle}
                      </p>
                    </>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block mb-1">Status Geral</span>
                  <span className="font-semibold text-slate-800 capitalize">{detailsReserva.status}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block mb-1">Status Marina</span>
                  <span className="font-semibold text-slate-800 capitalize">{detailsReserva.statusMarina || 'Agendado'}</span>
                </div>
              </div>

              {/* Plano de Navegação / Confirmação do Cliente */}
              <div className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200/50 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-[#B69D74]" />
                    <span className="text-xs font-bold text-slate-900">
                      Plano de Navegação
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                    <span className={`w-2 h-2 rounded-full ${(detailsReserva.status === 'confirmado' || detailsReserva.statusMarina === 'confirmada' || !!detailsReserva.destino) ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                    <span>{(detailsReserva.status === 'confirmado' || detailsReserva.statusMarina === 'confirmada' || !!detailsReserva.destino) ? 'Confirmado' : 'Aguardando'}</span>
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="text-[10px] font-medium text-slate-400 block mb-0.5">Destino Previsto</span>
                    <span className="font-semibold text-slate-900 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{detailsReserva.destino || 'Não informado previamente'}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <span className="text-[10px] font-medium text-slate-400 block mb-0.5">Pessoas a Bordo</span>
                      <span className="font-semibold text-slate-900 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{detailsReserva.pessoasABordo || '2'} pessoas</span>
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-medium text-slate-400 block mb-0.5">Combustível</span>
                      <span className="font-semibold text-slate-900 block truncate">
                        {detailsReserva.combustivelInicial === 'tanque_cheio' ? 'Tanque Cheio' : detailsReserva.litrosAbastecerPrevio ? `${detailsReserva.litrosAbastecerPrevio}L` : 'Nível Atual'}
                      </span>
                    </div>
                  </div>

                  {detailsReserva.marinheiroPiloto && (
                    <div className="pt-1">
                      <span className="text-[10px] font-medium text-slate-400 block mb-0.5">Comandante / Marinheiro</span>
                      <span className="font-semibold text-slate-900 block truncate">
                        {detailsReserva.marinheiroPiloto}
                      </span>
                    </div>
                  )}

                  {/* Acessórios do Passeio */}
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
                          <span className="text-[10px] font-medium text-slate-400 block mb-1">Acessórios Solicitados</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {acInfo.items.map((it) => (
                              <span key={it.key} className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 border border-amber-200 text-amber-950 rounded text-xs font-semibold">
                                <Package className="w-3 h-3 text-amber-700" />
                                <span>{it.label}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (acInfo.status === 'sem_acessorios_confirmado') {
                      return (
                        <div className="pt-1">
                          <span className="text-[10px] font-medium text-slate-400 block mb-1">Acessórios</span>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 border border-slate-200/80 text-slate-600 rounded-lg text-xs font-medium">
                            <Package className="w-3.5 h-3.5 text-slate-400" />
                            <span>Cliente optou por não levar acessórios</span>
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div className="pt-1">
                        <span className="text-[10px] font-medium text-slate-400 block mb-1">Acessórios</span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50/50 border border-dashed border-amber-200 text-amber-800 rounded-lg text-xs font-medium">
                          <Package className="w-3.5 h-3.5 text-amber-600" />
                          <span>Aguardando definição no check-in</span>
                        </span>
                      </div>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPlanoNavegacaoReserva(detailsReserva);
                    }}
                    className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>Ver Detalhes do Plano</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPlanoReserva(detailsReserva)}
                    className="w-full py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#B69D74]" />
                    <span>Editar Plano</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-slate-400 uppercase">Horários</h4>
                  {!editingDetailsTimes && detailsReserva.status !== 'cancelado' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailsEditSaida(normalizeHHMM(detailsReserva.previsaoSaida) || '');
                        setDetailsEditChegada(normalizeHHMM(detailsReserva.previsaoChegada) || '');
                        setEditingDetailsTimes(true);
                      }}
                      className="text-xs font-semibold text-[#8f774e] hover:text-slate-900 cursor-pointer"
                    >
                      Ajustar previsões
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {editingDetailsTimes ? (
                    <div className="p-3 border border-slate-200 bg-slate-50/70 rounded-xl space-y-3">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Prev. Saída</label>
                          <input
                            type="time"
                            value={detailsEditSaida}
                            onChange={(e) => setDetailsEditSaida(e.target.value)}
                            className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 font-mono font-semibold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Prev. Chegada</label>
                          <input
                            type="time"
                            value={detailsEditChegada}
                            onChange={(e) => setDetailsEditChegada(e.target.value)}
                            className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 font-mono font-semibold text-slate-900"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingDetailsTimes(false)}
                          disabled={isSavingDetailsTimes}
                          className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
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
                          className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isSavingDetailsTimes ? 'Salvando...' : 'Salvar previsões'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between items-center p-3 border border-slate-100 rounded-lg">
                        <span className="text-sm font-medium text-slate-600">Prev. Saída</span>
                        <span className={`font-mono font-bold ${detailsReserva.previsaoSaida ? 'text-slate-800' : 'text-slate-400 text-xs'}`}>
                          {detailsReserva.previsaoSaida || 'Não informada'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center p-3 border border-slate-100 rounded-lg">
                        <span className="text-sm font-medium text-slate-600">Prev. Chegada</span>
                        <span className={`font-mono font-bold ${detailsReserva.previsaoChegada ? 'text-slate-800' : 'text-slate-400 text-xs'}`}>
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
                      <div className="flex justify-between items-center p-3 border border-amber-100 bg-amber-50 rounded-lg">
                        <div>
                          <span className="text-sm font-medium text-amber-800 block">Descida (Pier)</span>
                          {delta !== null && (
                            <span className={`text-[11px] font-semibold ${delta <= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {delta <= 0 ? 'No prazo' : `+${formatDurationCompact(delta)} atraso`}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-amber-900 block">{detailsReserva.horaDescida}</span>
                          {detailsReserva.operadorDescida && <span className="text-[10px] text-amber-700 font-bold uppercase">{detailsReserva.operadorDescida}</span>}
                        </div>
                      </div>
                    );
                  })()}
                  {detailsReserva.horaSaida && (
                    <div className="flex justify-between items-center p-3 border border-blue-100 bg-blue-50 rounded-lg">
                      <span className="text-sm font-medium text-blue-700">Saída Efetiva</span>
                      <div className="text-right">
                        <span className="font-mono font-bold text-blue-800 block">{detailsReserva.horaSaida}</span>
                        {detailsReserva.operadorSaida && <span className="text-[10px] text-blue-600/70 font-bold uppercase">{detailsReserva.operadorSaida}</span>}
                      </div>
                    </div>
                  )}
                  {detailsReserva.horaChegada && (() => {
                    const chegMin = parseHHMM(detailsReserva.horaChegada);
                    const prevChegMin = parseHHMM(detailsReserva.previsaoChegada);
                    const deltaCheg = chegMin !== null && prevChegMin !== null ? chegMin - prevChegMin : null;
                    return (
                      <div className="flex justify-between items-center p-3 border border-green-100 bg-green-50 rounded-lg">
                        <div>
                          <span className="text-sm font-medium text-green-800 block">Chegada Efetiva</span>
                          {deltaCheg !== null && (
                            <span className={`text-[11px] font-semibold ${deltaCheg <= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {deltaCheg <= 0 ? 'Retornou no prazo' : `+${formatDurationCompact(deltaCheg)} atraso`}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-green-900 block">{detailsReserva.horaChegada}</span>
                          {detailsReserva.operadorChegada && <span className="text-[10px] text-green-700 font-bold uppercase">{detailsReserva.operadorChegada}</span>}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">Observações / Detalhes</h4>
                <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {detailsReserva.observações || detailsReserva.observacoes || detailsReserva.observacoesDescida || 'Nenhuma observação.'}
                </div>
              </div>

              {((parseFotos(detailsReserva.fotosChecklistDescida).concat(parseFotos(detailsReserva.fotosChecklistSaida))).length > 0 || parseFotos(detailsReserva.fotosChecklistChegada).length > 0 || parseFotos(detailsReserva.fotosChecklistSubida).length > 0) && (
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">Galeria de Fotos</h4>
                  {parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida).length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-semibold text-slate-600 mb-2">Checklist de Descida</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida).map((url: string, i: number) => (
                          <img key={`d_${i}`} src={url} alt="Descida" className="h-20 w-20 object-cover rounded-lg border border-slate-200 cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistDescida, detailsReserva.fotosChecklistSaida), title: 'Checklist de Descida' })}/>
                        ))}
                      </div>
                    </div>
                  )}
                  {parseFotos(detailsReserva.fotosChecklistChegada).length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-semibold text-slate-600 mb-2">Checklist de Chegada</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistChegada).map((url: string, i: number) => (
                          <img key={`c_${i}`} src={url} alt="Chegada" className="h-20 w-20 object-cover rounded-lg border border-slate-200 cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistChegada), title: 'Checklist de Chegada' })}/>
                        ))}
                      </div>
                    </div>
                  )}
                  {parseFotos(detailsReserva.fotosChecklistSubida).length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-600 mb-2">Checklist de Subida</p>
                      <div className="flex gap-2 overflow-x-auto subtle-scrollbar pb-2">
                        {parseFotos(detailsReserva.fotosChecklistSubida).map((url: string, i: number) => (
                          <img key={`s_${i}`} src={url} alt="Subida" className="h-20 w-20 object-cover rounded-lg border border-slate-200 cursor-pointer transition-transform hover:scale-105" onClick={() => setLightbox({ currentIndex: i, urls: parseFotos(detailsReserva.fotosChecklistSubida), title: 'Checklist de Subida' })}/>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Equipamentos & Segurança da Lancha (Apenas para Lanchas) */}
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
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium">
                        <span className="font-bold text-slate-900 block text-[10px] uppercase">Observações do Marinheiro:</span>
                        <p className="whitespace-pre-wrap">{allObs}</p>
                      </div>
                    </div>
                  ) : null;
                }

                return (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <h4 className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-amber-600" />
                      <span>Segurança & Equipamentos da Lancha</span>
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        detailsReserva.checklistEquipamentos?.som !== false ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
                      }`}>
                        <span className="flex items-center gap-1.5"><Volume2 className="w-3.5 h-3.5" /> Som</span>
                        <span>{detailsReserva.checklistEquipamentos?.som !== false ? '✓ OK' : '⚠️ Avaria'}</span>
                      </div>
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        detailsReserva.checklistEquipamentos?.boias !== false ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
                      }`}>
                        <span className="flex items-center gap-1.5"><LifeBuoy className="w-3.5 h-3.5" /> Bóias</span>
                        <span>{detailsReserva.checklistEquipamentos?.boias !== false ? '✓ OK' : '⚠️ Avaria'}</span>
                      </div>
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        detailsReserva.checklistEquipamentos?.coletes !== false ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
                      }`}>
                        <span className="flex items-center gap-1.5"><Shield className="w-3.5 h-3.5" /> Coletes</span>
                        <span>{detailsReserva.checklistEquipamentos?.coletes !== false ? '✓ OK' : '⚠️ Avaria'}</span>
                      </div>
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between ${
                        detailsReserva.checklistEquipamentos?.extintor !== false ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-200'
                      }`}>
                        <span className="flex items-center gap-1.5"><Flame className="w-3.5 h-3.5" /> Extintor</span>
                        <span>{detailsReserva.checklistEquipamentos?.extintor !== false ? '✓ OK' : '⚠️ Avaria'}</span>
                      </div>
                    </div>
                    {(() => {
                      const allObs = [
                        detailsReserva.checklistObservacoes,
                        detailsReserva.observacoesChecklistDescida ? `Descida: ${detailsReserva.observacoesChecklistDescida}` : '',
                        detailsReserva.observacoesChecklistSubida ? `Subida: ${detailsReserva.observacoesChecklistSubida}` : ''
                      ].filter(Boolean).join('\n');
                      
                      return allObs ? (
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium mt-1">
                          <span className="font-bold text-slate-900 block text-[10px] uppercase">Observações do Marinheiro:</span>
                          <p className="whitespace-pre-wrap">{allObs}</p>
                        </div>
                      ) : null;
                    })()}
                  </div>
                );
              })()}
            </div>
            
            <div className="p-5 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRemovingReserva(detailsReserva)}
                className="px-4 py-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-bold text-sm transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                title="Cancelar ou excluir da fila"
              >
                <Trash2 className="w-4 h-4" />
                <span>Excluir / Cancelar</span>
              </button>
              {detailsReserva.status !== 'confirmado' &&
                detailsReserva.statusMarina !== 'confirmada' &&
                detailsReserva.status !== 'cancelado' &&
                !detailsReserva.horaDescida && (
                  <button
                    type="button"
                    onClick={() =>
                      executeConfirmarReserva(detailsReserva, {
                        previsaoSaida: detailsReserva.previsaoSaida || '09:00',
                        previsaoChegada: detailsReserva.previsaoChegada || '17:00',
                        destino: detailsReserva.destino || 'Ilha do Rodeadouro',
                        pessoasABordo: Number(detailsReserva.pessoasABordo) || 2
                      })
                    }
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm transition-colors cursor-pointer"
                  >
                    Confirmar Saída
                  </button>
                )}
              <button 
                onClick={() => setDetailsModalOpen(false)}
                className="flex-1 py-3 bg-slate-900 text-white rounded-xl font-bold text-sm transition-colors active:bg-slate-800 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightbox && (
        <div className="fixed inset-0 z-[100] bg-slate-950/95 flex items-center justify-center animate-fade-in backdrop-blur-sm" onClick={() => setLightbox(null)}>
          <div className="absolute top-4 right-4 flex items-center gap-4 z-10">
            <button onClick={() => setLightbox(null)} className="p-2 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-colors cursor-pointer backdrop-blur-md">
              <X className="w-6 h-6" />
            </button>
          </div>
          
          <button 
            onClick={(e) => { e.stopPropagation(); setLightbox(prev => prev ? { ...prev, currentIndex: Math.max(0, prev.currentIndex - 1) } : null) }}
            className={`absolute left-4 p-3 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-colors cursor-pointer z-10 backdrop-blur-md ${lightbox.currentIndex === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
            disabled={lightbox.currentIndex === 0}
          >
            <ChevronLeft className="w-8 h-8" />
          </button>

          <div className="w-full max-w-5xl h-full max-h-[85vh] flex flex-col items-center justify-center p-4" onClick={e => e.stopPropagation()}>
             <div className="flex-1 w-full relative min-h-[300px] bg-slate-900/50 rounded-lg overflow-hidden border border-white/10">
               <ZoomableImage 
                 src={lightbox.urls[lightbox.currentIndex]} 
                 alt="Zoomed" 
                 className="max-w-full max-h-[70vh] object-contain" 
               />
             </div>
             <div className="mt-6 bg-slate-900/80 backdrop-blur-md border border-slate-700/50 rounded-2xl p-4 w-full max-w-2xl shadow-xl flex items-center justify-between text-slate-200">
               <div>
                 <h4 className="font-bold text-white uppercase tracking-wider text-sm">{lightbox.title}</h4>
               </div>
               <div className="text-xs font-bold text-slate-500 bg-slate-800 px-3 py-1.5 rounded-full">
                 {lightbox.currentIndex + 1} / {lightbox.urls.length}
               </div>
             </div>
          </div>

          <button
            onClick={(e) => { e.stopPropagation(); setLightbox(prev => prev ? { ...prev, currentIndex: Math.min(prev.urls.length - 1, prev.currentIndex + 1) } : null) }}
            className={`absolute right-4 p-3 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-colors cursor-pointer z-10 backdrop-blur-md ${lightbox.currentIndex === lightbox.urls.length - 1 ? 'opacity-50 cursor-not-allowed' : ''}`}
            disabled={lightbox.currentIndex === lightbox.urls.length - 1}
          >
            <ChevronRight className="w-8 h-8" />
          </button>
        </div>
      )}

      {/* Modal para Adicionar Imediatamente na Fila de Descida */}
      <AdicionarFilaModal
        isOpen={isAddFilaOpen}
        onClose={() => setIsAddFilaOpen(false)}
        targetDate={selectedDate}
        onSuccess={() => {
          fetchData();
          showToast('Embarcação colocada na fila de descida com sucesso!', 'success');
        }}
      />

      {/* Modal de Plano de Navegação do Cliente */}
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

      {/* Modal de Edição do Plano de Navegação */}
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

      {/* Modal de Confirmação para Cancelar ou Excluir da Fila */}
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

    </div>
  );
}
