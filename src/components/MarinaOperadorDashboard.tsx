import React, { useState, useEffect, useCallback, useRef } from 'react';
import { getBoatCode, matchesBoatSearch } from '../utils/boatUtils';
import { 
  LogOut, 
  Ship, 
  Clock, 
  CheckCircle2, 
  Droplets, 
  ArrowRight, 
  Loader2, 
  Save, 
  Camera, 
  Navigation, 
  Anchor, 
  Check, 
  User as UserIcon, 
  ClipboardList, 
  Search, 
  X, 
  ArrowDownCircle, 
  ArrowUpCircle,
  Layers,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Shield,
  Volume2,
  LifeBuoy,
  Flame,
  RotateCcw,
  CreditCard,
  QrCode,
  Banknote,
  Building2,
  FileCheck,
  Paperclip,
  Eye,
  Plus,
  PlusCircle,
  Trash2,
  Info,
  Play,
  Bell,
  Calendar,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import Logo from './Logo';
import { io } from 'socket.io-client';
import { notifyServerBuildId } from '../lib/appUpdater';
import { logAction, getAdminToken } from '../db';
import { consumeFuelForEmbarcacao, restoreFuelForEmbarcacao, getFuelInventory } from '../utils/fuelInventory';
import {
  getFuelPrice,
  PASSEIOS_VALE_CLIENT_ID,
  PASSEIOS_VALE_CLIENT_NAME,
  MEXICANO_INTERNAL_CLIENT_ID,
  MEXICANO_INTERNAL_DISPLAY_NAME,
  PECAS_SERVICOS_CLIENT_ID,
  PECAS_SERVICOS_CLIENT_NAME,
  isInternalMexicano,
  isPecasServicosClient,
  isPasseiosValeClient,
  isPasseiosValeBoat,
  isPartnerFuelEntity,
  type PartnerFuelPrices,
} from '../utils/constants';
import { getTodayLocalYMD, getCanonicalFuelDate, getFuelObservation } from '../utils/fuelTransactionUtils';
import { OperationsTab } from './MarinaOperador/OperationsTab';
import { ChecklistsTab } from './MarinaOperador/ChecklistsTab';
import { useMarinaClosedDates, setCachedMarinaClosedDates } from '../hooks/useMarinaClosedDates';
import { useChecklistGlobalConfig, setCachedChecklistGlobalConfig } from '../hooks/useChecklistGlobalConfig';
import { FuelRecordsTab } from './MarinaOperador/FuelRecordsTab';
import { ChecklistCaptureModal } from './MarinaOperador/ChecklistCaptureModal';
import { FuelRegistrationModal } from './MarinaOperador/FuelRegistrationModal';
import { AvulsoChecklistModal } from './MarinaOperador/AvulsoChecklistModal';
import { AvulsoFuelSelectorModal } from './MarinaOperador/AvulsoFuelSelectorModal';
import { ViewChecklistModal } from './MarinaOperador/ViewChecklistModal';
import { PerfilTab } from './MarinaOperador/PerfilTab';
import { AtividadesOperacionaisTab } from './MarinaOperador/AtividadesOperacionaisTab';
import { NotificationDrawer } from './MarinaOperador/NotificationDrawer';
import { NotificationBanner } from './MarinaOperador/NotificationBanner';
import InstallAppSheet from './pwa/InstallAppSheet';
import { usePWAInstall } from '../lib/pwaInstall';
import {
  StaffPushState,
  getStaffPushState,
  enableStaffPush,
  syncStaffPushSubscription,
  unsubscribeStaffPush,
  sendStaffTestPush,
} from '../lib/staffPush';
import logoMarinaSrc from '../../logos/logo_marina.svg';
import {
  MarinaNotificationItem,
  playNotificationSound,
  triggerMobileVibration,
  initAudioUnlock,
  getStrictBoatCode
} from '../utils/marinaNotifications';
import {
  ChecklistDraftSummary,
  CHECKLIST_DRAFTS_CHANGED_EVENT,
  buildChecklistDraftKey,
  requestPersistentStorage,
  listChecklistDraftSummaries,
  findChecklistDraftWithServer,
  deleteChecklistDraftEverywhere,
  isDraftNonEmpty,
  getActiveChecklistSession,
  setActiveChecklistSession,
} from '../utils/checklistDraftStore';
import { mergeChecklistEquipamentosByStage } from '../utils/checklistConfig';
import AdicionarFilaModal from './AdicionarFilaModal';
import {
  EMPTY_MARINA_FINANCIAL_BLOCKS,
  fetchMarinaFinancialBlocks,
  getReservationFinancialStatus,
  type MarinaFinancialBlocksMap,
  type ReservationFinancialStatus,
} from '../utils/marinaFinancialStatus';

// Jet Ski Reference Images
// import refJetFrente from '../assets/images/checklist/jet/frente.svg';
// import refJetTras from '../assets/images/checklist/jet/tras.svg';
// import refJetEsquerda from '../assets/images/checklist/jet/esquerda.svg';
// import refJetDireita from '../assets/images/checklist/jet/direita.svg';
// import refJetPainel from '../assets/images/checklist/jet/painel.svg';
// import refJetCasco from '../assets/images/checklist/jet/casco.svg';

interface MarinaOperadorDashboardProps {
  onLogout: () => void;
  operadorNome?: string;
}

const getFormattedDate = (date: Date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const getTodayBrasiliaClient = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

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

export default function MarinaOperadorDashboard({ onLogout, operadorNome }: MarinaOperadorDashboardProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedDate, setSelectedDate] = useState<string>(getFormattedDate(new Date()));
  const todayStr = getFormattedDate(new Date());
  const { getClosedDate } = useMarinaClosedDates();
  useChecklistGlobalConfig();

  const handlePrevDay = () => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    setSelectedDate(getFormattedDate(d));
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    setSelectedDate(getFormattedDate(d));
  };

  const handleSetToday = () => {
    setSelectedDate(todayStr);
  };

  const handleSelectDate = (dateStr: string) => {
    if (dateStr) setSelectedDate(dateStr);
  };

  const dateInputRef = useRef<HTMLInputElement>(null);

  const getRelativeDateInfo = (dateStr: string) => {
    const dToday = new Date(todayStr + 'T12:00:00');
    const dTarget = new Date(dateStr + 'T12:00:00');
    const diffDays = Math.round((dTarget.getTime() - dToday.getTime()) / (1000 * 60 * 60 * 24));
    const weekDaysShort = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    let label = 'Hoje';
    if (diffDays === -1) label = 'Ontem';
    else if (diffDays === 1) label = 'Amanhã';
    else if (diffDays !== 0) label = weekDaysShort[dTarget.getDay()] || '';

    return {
      isToday: diffDays === 0,
      label
    };
  };

  const { isToday, label: relativeLabel } = getRelativeDateInfo(selectedDate);

  const [activeTab, setActiveTab] = useState<'operacao' | 'checklists' | 'abastecimentos' | 'atividades' | 'perfil'>('operacao');
  const [filterType, setFilterType] = useState<string>('todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [showOnlyConfirmed, setShowOnlyConfirmed] = useState(false);
  const [sortOrder, setSortOrder] = useState<'hora' | 'az'>('hora');
  
  
  // --- NOVOS MÓDULOS DE ESTADO ---
  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [fuelReservaTarget, setFuelReservaTarget] = useState<any>(null);
  const [fuelEmbarcacaoTarget, setFuelEmbarcacaoTarget] = useState<any>(null);

  const [isAvulsoFuelSelectorOpen, setIsAvulsoFuelSelectorOpen] = useState(false);
  const [fuelTargetMode, setFuelTargetMode] = useState<'reserva' | 'embarcacao' | 'avulso' | 'passeios_vale' | 'pecas_servicos'>('reserva');
  const [fuelAvulsoName, setFuelAvulsoName] = useState('');
  const [fuelSelectedClient, setFuelSelectedClient] = useState<any>(null);
  const [partnerFuelPrices, setPartnerFuelPrices] = useState<PartnerFuelPrices>({ passeios_vale: 9, mexicano: 9, pecas_servicos: 9 });
  const [pvBoatsState, setPvBoatsState] = useState<any[]>([]);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    fetch('/api/fuel/partners-context', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((ctx) => {
        if (Array.isArray(ctx?.passeiosValeEmbarcacoes)) setPvBoatsState(ctx.passeiosValeEmbarcacoes);
        if (ctx?.prices) {
          setPartnerFuelPrices({
            passeios_vale: Number(ctx.prices.passeios_vale) || 9,
            mexicano: Number(ctx.prices.mexicano) || 9,
            pecas_servicos: Number(ctx.prices.pecas_servicos) || 9,
          });
        }
      })
      .catch(() => {});
  }, []);

  const [isCaptureModalOpen, setIsCaptureModalOpen] = useState(false);
  const [captureModalTipo, setCaptureModalTipo] = useState<'descida' | 'subida' | 'saida' | 'retorno' | 'avulso'>('descida');
  const [captureReservaTarget, setCaptureReservaTarget] = useState<any>(null);
  const [captureEmbarcacaoTarget, setCaptureEmbarcacaoTarget] = useState<any>(null);
  const [captureDateTarget, setCaptureDateTarget] = useState<string | undefined>(undefined);
  const [restoredFromCrash, setRestoredFromCrash] = useState(false);
  const [draftSummaries, setDraftSummaries] = useState<ChecklistDraftSummary[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const hasCheckedAutoRestoreRef = useRef(false);

  const [isAvulsoModalOpen, setIsAvulsoModalOpen] = useState(false);
  const [selectedViewReserva, setSelectedViewReserva] = useState<any>(null);
  const [isAddFilaModalOpen, setIsAddFilaModalOpen] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    boatCode?: string;
    boatName?: string;
    icon?: 'anchor' | 'navigation' | 'check' | 'down' | 'alert';
    confirmLabel: string;
    confirmColor: 'amber' | 'blue' | 'emerald' | 'rose';
    financialStatus?: ReservationFinancialStatus;
    hideConfirm?: boolean;
    onRecheckFinance?: () => Promise<void>;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [boatBlocks, setBoatBlocks] = useState<MarinaFinancialBlocksMap>(EMPTY_MARINA_FINANCIAL_BLOCKS);
  const [isRefreshingFinance, setIsRefreshingFinance] = useState(false);

  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [activeBannerNotification, setActiveBannerNotification] = useState<MarinaNotificationItem | null>(null);
  const [notifications, setNotifications] = useState<MarinaNotificationItem[]>([]);
  const [pushState, setPushState] = useState<StaffPushState>(() => getStaffPushState());
  const [isActivatingPush, setIsActivatingPush] = useState(false);
  const [atividadesBadge, setAtividadesBadge] = useState<{ open: number; refacoes: number }>({ open: 0, refacoes: 0 });
  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;
  const currentAdminUserIdRef = useRef<string>('');
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsRef = useRef<MarinaNotificationItem[]>([]);
  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);
  const pwa = usePWAInstall({ autoShow: false });
  const currentUser = { 
    nome: operadorNome || localStorage.getItem('admin_name') || localStorage.getItem('admin_username') || 'Operador' 
  };

  const fetchResumoAtividades = useCallback(async () => {
    try {
      const token = getAdminToken();
      const res = await fetch(
        `/api/atividades-operacionais/resumo-operador?data=${encodeURIComponent(
          selectedDate
        )}&classe=marinheiro&operadorNome=${encodeURIComponent(currentUser.nome)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (res.ok) {
        const json = await res.json();
        setAtividadesBadge({
          open: Number(json.minhasAbertas ?? json.totalAbertas ?? 0),
          refacoes: Number(json.refacoes ?? 0),
        });
      }
    } catch {}
  }, [selectedDate, currentUser.nome]);

  useEffect(() => {
    void fetchResumoAtividades();
    const onRefresh = () => {
      void fetchResumoAtividades();
    };
    window.addEventListener('atividades-resumo-refresh', onRefresh);
    return () => window.removeEventListener('atividades-resumo-refresh', onRefresh);
  }, [fetchResumoAtividades]);

const [toast, setToast] = useState<{ message: string; type: 'info' | 'success' | 'warning' } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'success' | 'warning' = 'info') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const dataRef = useRef<any>(null);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const onLogoutRef = useRef(onLogout);
  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  const refreshDraftSummaries = useCallback(async (includeServer = false) => {
    const list = await listChecklistDraftSummaries({ includeServer });
    setDraftSummaries(list);
  }, []);

  useEffect(() => {
    void requestPersistentStorage();
    void refreshDraftSummaries(true);

    let lastHiddenAt = 0;
    const handleDraftsChanged = () => {
      void refreshDraftSummaries(false);
    };
    const handleOnline = () => {
      void refreshDraftSummaries(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        if (lastHiddenAt === 0 || Date.now() - lastHiddenAt > 5000) {
          void refreshDraftSummaries(true);
        }
      }
    };

    window.addEventListener(CHECKLIST_DRAFTS_CHANGED_EVENT, handleDraftsChanged);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener(CHECKLIST_DRAFTS_CHANGED_EVENT, handleDraftsChanged);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshDraftSummaries]);

  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  useEffect(() => {
    initAudioUnlock();
  }, []);

  const getEmbarcacao = (id: string) => data?.boats?.find((b: any) => b.id === id);
  const getCliente = (id: string) => data?.clients?.find((c: any) => c.id === id);

  const fetchOperadorNotifications = useCallback(async () => {
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') return;
      const res = await fetch('/api/marina/operador/notifications', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.currentUserId) {
        currentAdminUserIdRef.current = String(json.currentUserId);
      }
      if (Array.isArray(json?.notifications)) {
        const list = json.notifications as MarinaNotificationItem[];
        list.forEach((n) => seenNotificationIdsRef.current.add(n.id));
        setNotifications(list);
      }
    } catch {}
  }, []);

  const fetchOperadorNotificationsRef = useRef(fetchOperadorNotifications);
  useEffect(() => {
    fetchOperadorNotificationsRef.current = fetchOperadorNotifications;
  }, [fetchOperadorNotifications]);

  const markNotificationRead = useCallback(async (id: string) => {
    if (!id) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') return;
      await fetch('/api/marina/operador/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id }),
      });
    } catch {}
  }, []);

  const markReservationNotificationsRead = useCallback(async (reservationId?: string) => {
    if (!reservationId) return;
    const hasUnread = notificationsRef.current.some(
      (n) => !n.read && n.reservationId === reservationId
    );
    if (!hasUnread) return;
    setNotifications((prev) =>
      prev.map((n) => (n.reservationId === reservationId ? { ...n, read: true } : n))
    );
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') return;
      await fetch('/api/marina/operador/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reservationId }),
      });
    } catch {}
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') return;
      await fetch('/api/marina/operador/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ all: true }),
      });
    } catch {}
  }, []);

  const handleEnablePush = useCallback(async () => {
    setIsActivatingPush(true);
    const res = await enableStaffPush();
    setIsActivatingPush(false);
    setPushState(getStaffPushState());
    if (res.ok) {
      showToast('Notificações em 2º plano ativadas!', 'success');
    } else if (res.message) {
      showToast(res.message, 'warning');
    }
  }, [showToast]);

  const handleTestPush = useCallback(async () => {
    playNotificationSound('warning');
    triggerMobileVibration([300, 150, 300, 150, 450]);
    if (getStaffPushState() === 'granted') {
      return sendStaffTestPush();
    }
    return { ok: true, delivered: 0 };
  }, []);

  const fetchBoatBlocks = useCallback(async (forceRefresh = false): Promise<MarinaFinancialBlocksMap | null> => {
    setIsRefreshingFinance(true);
    try {
      const result = await fetchMarinaFinancialBlocks(forceRefresh);
      if (result) {
        setBoatBlocks(result);
      }
      return result;
    } finally {
      setIsRefreshingFinance(false);
    }
  }, []);

  const fetchBoatBlocksRef = useRef(fetchBoatBlocks);
  useEffect(() => {
    fetchBoatBlocksRef.current = fetchBoatBlocks;
  }, [fetchBoatBlocks]);

  const fetchData = useCallback(async (isInitial = false, forceRefresh = false) => {
    if (isInitial && !dataRef.current) setLoading(true);
    try {
      const token = localStorage.getItem('admin_token');
      if (!token) {
        onLogoutRef.current();
        return;
      }
      const url = (forceRefresh || isInitial) ? '/api/db/pull?forceRefresh=true' : '/api/db/pull';
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` },
        cache: 'no-store'
      });
      if (res.status === 401 || res.status === 403) {
        showToast("Sessão expirada ou sem acesso. Faça login novamente.", "warning");
        onLogoutRef.current();
        return;
      }
      if (!res.ok) throw new Error('Falha ao obter dados operacionais.');
      const json = await res.json();
      setData(json);
      void fetchBoatBlocksRef.current(forceRefresh);
    } catch (err: any) {
      if (isInitial && !dataRef.current) setError(err.message);
      showToast("Erro ao conectar ao servidor.", "warning");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const fetchDataRef = useRef(fetchData);
  useEffect(() => {
    fetchDataRef.current = fetchData;
  }, [fetchData]);

  useEffect(() => {
    try {
      localStorage.removeItem('marina_last_known_res_state_v1');
    } catch {}

    void fetchDataRef.current(true);
    void fetchBoatBlocksRef.current(false);
    void fetchOperadorNotificationsRef.current();
    void syncStaffPushSubscription().then(() => {
      setPushState(getStaffPushState());
    });

    // Trata abertura direta via clique em notificação Push (cold start)
    try {
      const params = new URLSearchParams(window.location.search);
      const notifParam = params.get('notif');
      const boatParam = params.get('boat');
      const reservaParam = params.get('reserva');
      if (notifParam || boatParam || reservaParam) {
        setSelectedDate(getTodayBrasiliaClient());
        setActiveTab('operacao');
        if (boatParam && boatParam !== 'M--') {
          setSearchTerm(boatParam);
        }
        if (notifParam) {
          void markNotificationRead(notifParam);
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {}

    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || payload.type !== 'MARINA_NOTIFICATION_CLICK') return;
      if (payload.notificationId) {
        void markNotificationRead(String(payload.notificationId));
      } else if (payload.reservationId) {
        void markReservationNotificationsRead(String(payload.reservationId));
      }
      setSelectedDate(getTodayBrasiliaClient());
      setActiveTab('operacao');
      if (payload.boatCode && payload.boatCode !== 'M--') {
        setSearchTerm(String(payload.boatCode));
      }
      void fetchDataRef.current(false);
      void fetchOperadorNotificationsRef.current();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    const token = localStorage.getItem('admin_token');
    if (!token || token === 'null' || token === 'undefined') {
      return () => {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.removeEventListener('message', handleSwMessage);
        }
      };
    }

    const socket = io(window.location.origin, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 5
    });
    
    let isInitialConnect = true;
    socket.on('connect', () => {
      setIsSocketConnected(true);
      if (!isInitialConnect) {
        void fetchDataRef.current(false);
        void fetchOperadorNotificationsRef.current();
      }
      isInitialConnect = false;
    });

    const handleAppVersion = (payload: any) => {
      notifyServerBuildId(payload?.buildId);
    };

    socket.on('app_version', handleAppVersion);

    socket.on('disconnect', () => {
      setIsSocketConnected(false);
    });

    // Sincronização silenciosa do estado operacional em tempo real (sem flood de alertas)
    socket.on('marina_update', (payload: any) => {
      const reservationData = payload?.reservation || payload?.data;
      if (!reservationData || (payload.type && payload.type !== 'reservations')) {
        void fetchDataRef.current(false);
        return;
      }

      const reservation = reservationData;
      const { action } = payload;

      setData((prev: any) => {
        if (!prev) return prev;
        let updatedReservations = [...(prev.reservations || [])];

        if (action === 'delete') {
          updatedReservations = updatedReservations.filter((r: any) => r.id !== reservation.id);
        } else if (action === 'new') {
          const exists = updatedReservations.some((r: any) => r.id === reservation.id);
          if (!exists) updatedReservations.push(reservation);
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
    });

    socket.on('marina_caixa_update', () => {
      void fetchDataRef.current(false);
    });

    socket.on('chamado_update', () => {
      void fetchDataRef.current(false);
    });

    socket.on('finance_updated', () => {
      void fetchBoatBlocksRef.current(true);
    });

    const handleFinanceUpdatedWindow = () => {
      void fetchBoatBlocksRef.current(true);
    };
    window.addEventListener('finance_updated', handleFinanceUpdatedWindow);

    socket.on('atividades_operacionais_update', () => {
      window.dispatchEvent(new CustomEvent('atividades-resumo-refresh'));
    });

    socket.on('config_updated', (payload: any) => {
      if (payload && payload.marina_datas_fechadas !== undefined) {
        setCachedMarinaClosedDates(payload.marina_datas_fechadas);
      }
      if (payload && payload.checklist_global_config !== undefined) {
        setCachedChecklistGlobalConfig(payload.checklist_global_config);
      }
    });

    // Notificações operacionais reais: apenas de hoje, não visualizadas, e nunca para a própria ação
    socket.on('marina_operador_notification', (notif: MarinaNotificationItem) => {
      if (!notif || !notif.id) return;
      const todayBrasilia = getTodayBrasiliaClient();
      if (notif.eventDate && notif.eventDate !== todayBrasilia) return;
      if (
        notif.actorUserId &&
        currentAdminUserIdRef.current &&
        String(notif.actorUserId) === String(currentAdminUserIdRef.current)
      ) {
        return;
      }
      if (seenNotificationIdsRef.current.has(notif.id)) return;
      seenNotificationIdsRef.current.add(notif.id);

      const incoming: MarinaNotificationItem = { ...notif, read: false };
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
      setActiveBannerNotification(incoming);
      playNotificationSound(incoming.severity);
      triggerMobileVibration();
    });
    
    // Reconciliação silenciosa quando retorna após mais de 15s em segundo plano
    let lastHiddenAt = 0;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        setPushState(getStaffPushState());
        if (lastHiddenAt > 0 && Date.now() - lastHiddenAt > 15000) {
          void fetchDataRef.current(false);
          void fetchOperadorNotificationsRef.current();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Backstop periódico a cada 30s para garantir sincronia mesmo se eventos Socket forem perdidos ou originados em outra instância
    const syncInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchDataRef.current(false);
        void fetchOperadorNotificationsRef.current();
      }
    }, 30000);
    
    return () => {
      clearInterval(syncInterval);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('finance_updated', handleFinanceUpdatedWindow);
      socket.off('app_version', handleAppVersion);
      socket.disconnect();
    };
  }, [markNotificationRead, markReservationNotificationsRead]);

  // Auto-restauração caso o celular/navegador tenha recarregado ou descartado a aba durante um checklist
  useEffect(() => {
    if (loading || hasCheckedAutoRestoreRef.current) return;
    hasCheckedAutoRestoreRef.current = true;

    void (async () => {
      const session = getActiveChecklistSession();
      if (!session) return;

      const draft = await findChecklistDraftWithServer(session);
      if (!draft) {
        setActiveChecklistSession(null);
        return;
      }

      if (!isDraftNonEmpty(draft)) {
        setActiveChecklistSession(null);
        await deleteChecklistDraftEverywhere({
          draftKey: draft.draftKey,
          tipo: draft.tipo,
          reservaId: draft.reservaId,
          embarcacaoId: draft.embarcacaoId,
          selectedDate: draft.selectedDate,
        });
        return;
      }

      const matchedReserva =
        (draft.reservaId && dataRef.current?.reservations?.find((r: any) => r.id === draft.reservaId)) ||
        draft.reservaSnapshot ||
        null;
      const matchedBoat =
        (draft.embarcacaoId && dataRef.current?.boats?.find((b: any) => b.id === draft.embarcacaoId)) ||
        draft.embarcacaoSnapshot ||
        (matchedReserva?.embarcacaoId
          ? dataRef.current?.boats?.find((b: any) => b.id === matchedReserva.embarcacaoId)
          : null) ||
        null;

      if (!matchedReserva && !matchedBoat) {
        setActiveChecklistSession(null);
        return;
      }

      setCaptureReservaTarget(matchedReserva);
      setCaptureEmbarcacaoTarget(matchedBoat);
      setCaptureModalTipo(draft.tipo);
      setCaptureDateTarget(draft.selectedDate || undefined);
      setRestoredFromCrash(true);
      setIsCaptureModalOpen(true);
      showToast(`Checklist de ${draft.boatCode} retomado de onde você parou!`, 'info');
    })();
  }, [loading, data, showToast]);

  const openChecklistModal = (
    tipo: 'descida' | 'subida' | 'saida' | 'retorno' | 'avulso',
    reserva: any | null,
    boat: any | null,
    isCrashRestore = false,
    overrideDate?: string
  ) => {
    const effectiveDate = overrideDate || reserva?.data || reserva?.date || selectedDate;
    const draftKey = buildChecklistDraftKey(
      tipo,
      reserva?.id,
      boat?.id || reserva?.embarcacaoId,
      effectiveDate
    );
    setActiveChecklistSession({
      draftKey,
      tipo,
      reservaId: reserva?.id ?? null,
      embarcacaoId: boat?.id || reserva?.embarcacaoId || null,
      selectedDate: effectiveDate,
      openedAt: Date.now(),
    });
    setCaptureReservaTarget(reserva);
    setCaptureEmbarcacaoTarget(boat);
    setCaptureModalTipo(tipo);
    setCaptureDateTarget(effectiveDate);
    setRestoredFromCrash(isCrashRestore);
    setIsCaptureModalOpen(true);
  };

  const handleOpenChecklistDescida = (reserva: any) => {
    openChecklistModal('descida', reserva, getEmbarcacao(reserva.embarcacaoId));
  };

  const handleOpenChecklistSubida = (reserva: any) => {
    openChecklistModal('subida', reserva, getEmbarcacao(reserva.embarcacaoId));
  };

  const handleResumeDraft = async (draftKey: string) => {
    const summary = draftSummaries.find((d) => d.draftKey === draftKey);
    const draft = await findChecklistDraftWithServer({
      draftKey,
      tipo: summary?.tipo,
      reservaId: summary?.reservaId,
      embarcacaoId: summary?.embarcacaoId,
      selectedDate: summary?.selectedDate,
    });
    if (!draft || !isDraftNonEmpty(draft)) {
      await deleteChecklistDraftEverywhere({
        draftKey,
        tipo: summary?.tipo,
        reservaId: summary?.reservaId,
        embarcacaoId: summary?.embarcacaoId,
        selectedDate: summary?.selectedDate,
      });
      await refreshDraftSummaries(false);
      showToast('Rascunho não encontrado ou expirado.', 'warning');
      return;
    }

    const matchedReserva =
      (draft.reservaId && dataRef.current?.reservations?.find((r: any) => r.id === draft.reservaId)) ||
      draft.reservaSnapshot ||
      null;
    const matchedBoat =
      (draft.embarcacaoId && dataRef.current?.boats?.find((b: any) => b.id === draft.embarcacaoId)) ||
      draft.embarcacaoSnapshot ||
      (matchedReserva?.embarcacaoId
        ? dataRef.current?.boats?.find((b: any) => b.id === matchedReserva.embarcacaoId)
        : null) ||
      null;

    if (!matchedReserva && !matchedBoat) {
      showToast('Não foi possível localizar a embarcação deste rascunho.', 'warning');
      return;
    }

    openChecklistModal(draft.tipo, matchedReserva, matchedBoat, false, draft.selectedDate);
  };

  const handleDiscardDraft = async (draftKey: string) => {
    const summary = draftSummaries.find((d) => d.draftKey === draftKey);
    await deleteChecklistDraftEverywhere({
      draftKey,
      tipo: summary?.tipo,
      reservaId: summary?.reservaId,
      embarcacaoId: summary?.embarcacaoId,
      selectedDate: summary?.selectedDate,
    });
    const session = getActiveChecklistSession();
    if (session?.draftKey === draftKey) {
      setActiveChecklistSession(null);
    }
    await refreshDraftSummaries(false);
    showToast('Rascunho descartado.', 'info');
  };

  const handleMarcarDescida = (reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId);
    const client = getCliente(reserva.clienteId);
    const code = getStrictBoatCode(boat, reserva);
    const finStatus = getReservationFinancialStatus({ reserva, client, boatBlocks });

    setConfirmModal({
      isOpen: true,
      title: finStatus.blocksLaunch ? 'Marcar Descida (Cliente bloqueado)' : 'Marcar Descida para o Píer',
      description: finStatus.blocksLaunch
        ? `Confirmar que a embarcação ${code} foi descida para a água / píer? O aviso financeiro é apenas informativo e não impede a descida.`
        : `Confirmar que a embarcação ${code} foi descida para a água / píer?`,
      boatCode: code,
      boatName: boat?.nome || reserva.barcoNome,
      icon: finStatus.blocksLaunch ? 'alert' : 'down',
      confirmLabel: 'Confirmar Descida',
      confirmColor: finStatus.blocksLaunch ? 'rose' : 'blue',
      financialStatus: finStatus,
      onRecheckFinance: finStatus.blocksLaunch
        ? async () => {
            const freshMap = await fetchBoatBlocks(true);
            const nextStatus = getReservationFinancialStatus({
              reserva,
              client: getCliente(reserva.clienteId),
              boatBlocks: freshMap || boatBlocks,
            });
            setConfirmModal((prev) =>
              prev
                ? {
                    ...prev,
                    title: nextStatus.blocksLaunch ? 'Marcar Descida (Cliente bloqueado)' : 'Marcar Descida para o Píer',
                    description: nextStatus.blocksLaunch
                      ? `Confirmar que a embarcação ${code} foi descida para a água / píer? O aviso financeiro é apenas informativo e não impede a descida.`
                      : `Confirmar que a embarcação ${code} foi descida para a água / píer?`,
                    icon: nextStatus.blocksLaunch ? 'alert' : 'down',
                    confirmColor: nextStatus.blocksLaunch ? 'rose' : 'blue',
                    financialStatus: nextStatus,
                  }
                : prev
            );
            showToast(
              nextStatus.blocksLaunch
                ? `Ainda consta bloqueio financeiro para o cliente de ${code}.`
                : `Financeiro de ${code} regularizado!`,
              nextStatus.blocksLaunch ? 'warning' : 'success'
            );
          }
        : undefined,
      onConfirm: async () => {
        setConfirmModal(null);
        const previousReserva = reserva;
        const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const updatedReserva = {
          ...reserva,
          horaDescida: horaAtual,
          statusMarina: 'pronta',
          statusOperacional: 'pronto_na_agua',
          operadorDescida: currentUser.nome,
        };

        setData((prev: any) => {
          if (!prev) return prev;
          const reservations = (prev.reservations || []).map((r: any) =>
            r.id === reserva.id ? { ...r, ...updatedReserva } : r
          );
          return { ...prev, reservations };
        });

        try {
          const res = await fetch('/api/db/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
            body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setData((prev: any) => {
              if (!prev) return prev;
              const reservations = (prev.reservations || []).map((r: any) =>
                r.id === previousReserva.id ? previousReserva : r
              );
              return { ...prev, reservations };
            });
            showToast(errData.message || 'Não foi possível registrar a descida no servidor.', 'warning');
            void fetchBoatBlocks(true);
            return;
          }
          showToast(`Descida de ${code} para o píer registrada com sucesso!`, 'success');
          void markReservationNotificationsRead(reserva.id);
          if (boat) {
            await logAction(currentUser.nome, 'MARCAR_DESCIDA', `Embarcação ${code} desceu para o píer às ${horaAtual}`);
          }
        } catch (err) {
          setData((prev: any) => {
            if (!prev) return prev;
            const reservations = (prev.reservations || []).map((r: any) =>
              r.id === previousReserva.id ? previousReserva : r
            );
            return { ...prev, reservations };
          });
          showToast('Erro ao sincronizar descida com o servidor.', 'warning');
        }
      }
    });
  };

  const handleMarcarSaida = (reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId);
    const code = getStrictBoatCode(boat, reserva);

    setConfirmModal({
      isOpen: true,
      title: 'Marcar Saída / Partida',
      description: `A embarcação ${code} está liberada e saindo para navegar na água?`,
      boatCode: code,
      boatName: boat?.nome || reserva.barcoNome,
      icon: 'navigation',
      confirmLabel: 'Confirmar Saída',
      confirmColor: 'blue',
      onConfirm: async () => {
        setConfirmModal(null);
        const previousReserva = reserva;
        const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const updatedReserva = {
          ...reserva,
          horaSaida: horaAtual,
          statusMarina: 'navegando',
          statusOperacional: 'navegando'
        };

        // 1. Atualização OTIMISTA instantânea na tela (0ms - zero recarregamento!)
        setData((prev: any) => {
          if (!prev) return prev;
          const reservations = (prev.reservations || []).map((r: any) =>
            r.id === reserva.id ? { ...r, ...updatedReserva } : r
          );
          return { ...prev, reservations };
        });

        // 2. Salva no banco de dados
        try {
          const res = await fetch('/api/db/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
            body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setData((prev: any) => {
              if (!prev) return prev;
              const reservations = (prev.reservations || []).map((r: any) =>
                r.id === previousReserva.id ? previousReserva : r
              );
              return { ...prev, reservations };
            });
            showToast(errData.message || 'Não foi possível registrar a saída no servidor.', 'warning');
            void fetchBoatBlocks(true);
            return;
          }
          showToast(`Saída de ${code} registrada com sucesso!`, 'success');
          void markReservationNotificationsRead(reserva.id);
          if (boat) {
            await logAction(currentUser.nome, 'MARCAR_SAIDA', `Embarcação ${code} marcou saída ${horaAtual}`);
          }
        } catch (err) {
          setData((prev: any) => {
            if (!prev) return prev;
            const reservations = (prev.reservations || []).map((r: any) =>
              r.id === previousReserva.id ? previousReserva : r
            );
            return { ...prev, reservations };
          });
          showToast('Erro ao sincronizar saída com o servidor.', 'warning');
        }
      }
    });
  };

  const handleChegadaEAbastecimento = (reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId);
    const code = getStrictBoatCode(boat, reserva);

    setConfirmModal({
      isOpen: true,
      title: 'Chegada no Píer',
      description: `A embarcação ${code} encostou no píer e está pronta para abastecer ou subir?`,
      boatCode: code,
      boatName: boat?.nome || reserva.barcoNome,
      icon: 'anchor',
      confirmLabel: 'Confirmar Chegada',
      confirmColor: 'amber',
      onConfirm: async () => {
        setConfirmModal(null);
        const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const updatedReserva = {
          ...reserva,
          horaChegada: horaAtual,
          statusMarina: 'chegada',
          statusOperacional: 'retornou'
        };

        // 1. Atualização OTIMISTA instantânea na tela (0ms - zero recarregamento!)
        setData((prev: any) => {
          if (!prev) return prev;
          const reservations = (prev.reservations || []).map((r: any) =>
            r.id === reserva.id ? { ...r, ...updatedReserva } : r
          );
          return { ...prev, reservations };
        });

        showToast(`Chegada de ${code} registrada! Pronta para abastecer/subir.`, 'success');
        void markReservationNotificationsRead(reserva.id);

        // 2. Salva no banco de dados em segundo plano silencioso
        try {
          await fetch('/api/db/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
            body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
          });
        } catch (err) {
          showToast('Erro ao sincronizar chegada com o servidor.', 'warning');
        }
      }
    });
  };

  const handleFinalizarNaAgua = (reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId);
    const code = getStrictBoatCode(boat, reserva);

    setConfirmModal({
      isOpen: true,
      title: 'Finalizar Passeio (Na Água)',
      description: `Confirmar que ${code} encerrou o passeio e permanece atracada na água?`,
      boatCode: code,
      boatName: boat?.nome || reserva.modeloAvulso || reserva.barcoNome,
      icon: 'check',
      confirmLabel: 'Finalizar Passeio',
      confirmColor: 'emerald',
      onConfirm: async () => {
        setConfirmModal(null);
        const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const updatedReserva = {
          ...reserva,
          horaSubida: horaAtual,
          operadorSubida: currentUser.nome,
          observacoesSubida: 'Embarcação atracada na água (Passeios do Vale)',
          statusMarina: 'guardada',
          statusOperacional: 'guardado',
        };

        setData((prev: any) => {
          if (!prev) return prev;
          const reservations = (prev.reservations || []).map((r: any) =>
            r.id === reserva.id ? { ...r, ...updatedReserva } : r
          );
          return { ...prev, reservations };
        });

        showToast(`Passeio de ${code} finalizado!`, 'success');
        void markReservationNotificationsRead(reserva.id);

        try {
          await fetch('/api/db/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
            body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
          });
          await logAction(currentUser.nome, 'FINALIZAR_NA_AGUA', `Passeio ${code} finalizado na água às ${horaAtual}`);
        } catch (err) {
          showToast('Erro ao sincronizar finalização com o servidor.', 'warning');
        }
      }
    });
  };

  const handleCaptureModalSuccess = async (checklistData: any) => {
    // Process new checklist data (descida/subida/avulso)
    const target = captureReservaTarget;
    const boat = captureEmbarcacaoTarget;

    if (!target && !boat) return;

    let updatedReserva = target
      ? { ...target }
      : {
          id: `chk_${Date.now()}`,
          embarcacaoId: boat.id,
          clienteId: boat.clienteId || boat.donos?.[0] || '',
          data: selectedDate,
          periodo: 'integral',
          status: 'confirmado',
          origem: 'checklist_avulso',
          createdAt: new Date().toISOString(),
        };

    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    if (captureModalTipo === 'descida') {
      updatedReserva.fotosChecklistDescida = checklistData.fotos; // Mapeado por ângulo
      updatedReserva.fotosExtrasDescida = checklistData.fotosExtras; // Array normal
      if (checklistData.itensSeguranca !== undefined) {
        updatedReserva.checklistEquipamentos = mergeChecklistEquipamentosByStage(
          updatedReserva.checklistEquipamentos,
          'descida',
          checklistData.itensSeguranca
        );
      }
      updatedReserva.checklistObservacoes = checklistData.observacoes;
      updatedReserva.operadorDescida = updatedReserva.operadorDescida || currentUser.nome;
    } else if (captureModalTipo === 'subida') {
      updatedReserva.horaSubida = horaAtual;
      updatedReserva.statusMarina = 'guardada';
      updatedReserva.statusOperacional = 'guardado';
      updatedReserva.fotosChecklistSubida = checklistData.fotos;
      updatedReserva.fotosExtrasSubida = checklistData.fotosExtras;
      updatedReserva.operadorSubida = currentUser.nome;
      updatedReserva.observacoesSubida = checklistData.observacoes;
      if (checklistData.itensSeguranca !== undefined) {
        updatedReserva.checklistEquipamentos = mergeChecklistEquipamentosByStage(
          updatedReserva.checklistEquipamentos,
          'subida',
          checklistData.itensSeguranca
        );
      }
    } else {
      // Para avulsos ou outros modos que não exigem lógica prévia
      updatedReserva.horaManual = horaAtual;
      updatedReserva.fotosAvulsas = checklistData.fotos;
      updatedReserva.fotosExtrasAvulsas = checklistData.fotosExtras;
      if (checklistData.itensSeguranca !== undefined) {
        updatedReserva.checklistEquipamentos = mergeChecklistEquipamentosByStage(
          updatedReserva.checklistEquipamentos,
          captureModalTipo,
          checklistData.itensSeguranca
        );
      }
    }

    const retryDelays = [1000, 2000];
    let savedOk = false;
    let lastError: any = null;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const res = await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
        });
        if (res.ok) {
          savedOk = true;
          break;
        }
        const errBody = await res.json().catch(() => null);
        const err: any = new Error(errBody?.message || `Falha ao gravar no banco (${res.status})`);
        err.status = res.status;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw err;
        }
        lastError = err;
      } catch (err: any) {
        if (err?.status && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
          throw err;
        }
        lastError = err;
      }

      if (attempt < retryDelays.length) {
        await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
      }
    }

    if (!savedOk) {
      throw new Error(
        lastError?.message && /401|403|400/.test(String(lastError?.status || ''))
          ? lastError.message
          : 'Não foi possível sincronizar o checklist com o servidor. Suas fotos continuam salvas neste aparelho — toque em Concluir para tentar novamente.'
      );
    }

    // Atualiza na memória do operador após confirmação no servidor
    setData((prev: any) => {
      const base = prev || { boats: boat ? [boat] : [], clients: [], reservations: [] };
      const currentReservations = base.reservations || [];
      const exists = currentReservations.some((r: any) => r.id === updatedReserva.id);
      const reservations = exists
        ? currentReservations.map((r: any) =>
            r.id === updatedReserva.id ? { ...r, ...updatedReserva } : r
          )
        : [updatedReserva, ...currentReservations];
      return { ...base, reservations };
    });

    setActiveChecklistSession(null);
    void markReservationNotificationsRead(updatedReserva.id);
    showToast(`Checklist de ${captureModalTipo} salvo com sucesso!`, 'success');
  };

  const handleFuelConfirm = async (fuelData: any) => {
    const isAvulso = fuelTargetMode === 'avulso';
    const isPvStandalone = fuelTargetMode === 'passeios_vale';
    const isPsStandalone = fuelTargetMode === 'pecas_servicos';
    const isFaturaPv = !isAvulso && (fuelData.statusCobranca === 'fatura_passeios_vale' || isPvStandalone);
    const isFaturaPs = !isAvulso && !isPvStandalone && (fuelData.statusCobranca === 'fatura_pecas_servicos' || isPsStandalone);
    const isFaturaMx = !isAvulso && !isPvStandalone && !isFaturaPs && fuelData.statusCobranca === 'fatura_mexicano';
    const isPartnerFatura = isFaturaPv || isFaturaMx || isFaturaPs;
    const isSemCobranca = !isAvulso && !isPartnerFatura && fuelData.statusCobranca === 'sem_cobranca';
    const isPaid = !isPartnerFatura && !isSemCobranca && fuelData.statusCobranca === 'pago';
    const finalStatusCobranca = isPaid ? 'pago' : 'pendente';

    const finalPaymentType = isFaturaPv
      ? 'fatura_passeios_vale'
      : isFaturaPs
        ? 'fatura_pecas_servicos'
        : isFaturaMx
          ? 'fatura_mexicano'
          : isSemCobranca
            ? 'sem_cobranca'
            : (!isAvulso && !isPaid)
              ? 'faturado'
              : (fuelData.paymentType || 'pix');
    const price = Number(fuelData.precoPorLitro) || getFuelPrice(finalPaymentType === 'sem_cobranca' ? 'pix' : finalPaymentType, partnerFuelPrices);
    const obsClean = String(fuelData.observacao || '').trim();
    const todayYmd = getTodayLocalYMD();

    try {
      if (fuelTargetMode === 'reserva') {
        if (!fuelReservaTarget) return;
        const boat = fuelEmbarcacaoTarget;

        const updatedReserva = {
          ...fuelReservaTarget,
          abastecimentoLitros: fuelData.liters,
          abastecimentoFormaPagamento: finalPaymentType || null,
          abastecimentoStatusCobranca: finalStatusCobranca,
          abastecimentoValorTotal: isSemCobranca ? null : Math.round(fuelData.liters * price * 100) / 100,
          abastecimentoComprovanteUrl: fuelData.comprovanteUrl || null,
          abastecimentoOperador: currentUser.nome,
          abastecimentoObservacao: obsClean || null,
        };

        // 1. Atualização OTIMISTA imediata
        setData((prev: any) => {
          if (!prev) return prev;
          const currentReservations = prev.reservations || [];
          return {
            ...prev,
            reservations: currentReservations.map((r: any) =>
              r.id === updatedReserva.id ? { ...r, ...updatedReserva } : r
            )
          };
        });

        setIsFuelModalOpen(false);
        void markReservationNotificationsRead(updatedReserva.id);
        showToast(
          isPartnerFatura
            ? `Abastecimento lançado em aberto (${isFaturaPv ? 'Fatura Passeios do Vale' : isFaturaPs ? 'Fatura Peças e Serviços' : 'Fatura El Mexicano'})!`
            : isSemCobranca
              ? 'Abastecimento registrado para conferência do gerente!'
              : !isPaid
                ? 'Abastecimento enviado para Conferência da Administradora!'
                : 'Abastecimento salvo com sucesso!',
          'success'
        );

        const saveRes = await fetch('/api/db/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
        });
        const saveJson = await saveRes.json().catch(() => null);
        if (saveJson?.fuelTransaction) {
          const ft = saveJson.fuelTransaction;
          setData((prev: any) => {
            if (!prev) return prev;
            const currentTrans = prev.transacoes || [];
            const exists = currentTrans.some((t: any) => t.id === ft.id);
            return {
              ...prev,
              transacoes: exists
                ? currentTrans.map((t: any) => t.id === ft.id ? ft : t)
                : [ft, ...currentTrans],
            };
          });
        }

        // Dedução automática de combustível dos galões no píer
        const previousLiters = Number(fuelReservaTarget.abastecimentoLitros || 0);
        const currentLiters = Number(fuelData.liters || 0);
        const diff = currentLiters - previousLiters;
        const boatName = boat?.nome || fuelReservaTarget.barcoNome || 'Embarcação';

        if (diff > 0) {
          await consumeFuelForEmbarcacao(diff, boatName, currentUser.nome, updatedReserva.data || todayYmd);
        } else if (diff < 0) {
          await restoreFuelForEmbarcacao(Math.abs(diff), `Ajuste de abastecimento: ${boatName}`, currentUser.nome, updatedReserva.data || todayYmd);
        }
      } else {
        // Modo Avulso, Passeios do Vale, Peças e Serviços ou Embarcação (Standalone)
        const boat = (fuelTargetMode === 'embarcacao' || isPvStandalone || isPsStandalone) ? fuelEmbarcacaoTarget : null;
        const client = fuelTargetMode === 'embarcacao' ? fuelSelectedClient : null;
        const targetName = boat ? (boat.nome || getBoatCode(boat)) : (isPsStandalone ? 'Oficina' : fuelAvulsoName);
        const existingId = fuelReservaTarget?.isStandalone ? fuelReservaTarget.id : null;

        if (fuelData.liters > 0) {
          const isFaturado = !isPaid && !isSemCobranca && !isPartnerFatura && finalPaymentType === 'faturado';
          const isValeBoat = !boat || !Array.isArray(boat.empresas) || boat.empresas.length === 0
            ? true
            : (boat.empresas.includes('VALE') || !boat.empresas.includes('MARINA'));
          const targetEmp = isFaturado
            ? (isValeBoat ? 'Vale Administradora' : 'Marina Velho Chico')
            : 'Marina Velho Chico';
          const valorTotal = Math.round(fuelData.liters * price * 100) / 100;
          const transacao: any = {
              id: existingId || `trans_standalone_fuel_${Date.now()}`,
              tipo: 'receita',
              categoria: 'combustivel',
              empresa: targetEmp,
              valor: valorTotal,
              valorOriginal: valorTotal,
              dataEmissao: todayYmd,
              dataVencimento: todayYmd,
              dataPagamento: isPaid ? todayYmd : null,
              status: isPaid ? 'pago' : (isFaturado ? 'aguardando_aprovacao' : 'lancado'),
              ...(isFaturado ? { conferenciaStatus: 'pendente' } : {}),
              metodoPagamento: finalPaymentType || null,
              descricao: isFaturaPv
                ? `Abastecimento Passeios do Vale (${targetName}): ${fuelData.liters}L a R$${price.toFixed(2)}/L`
                : isFaturaPs
                  ? `Abastecimento Peças e Serviços (${targetName || 'Oficina'}): ${fuelData.liters}L a R$${price.toFixed(2)}/L`
                  : isFaturaMx
                    ? `Abastecimento El Mexicano (${targetName}): ${fuelData.liters}L a R$${price.toFixed(2)}/L`
                    : isSemCobranca
                      ? `Abastecimento Registrado (Conferência Gerente): ${fuelData.liters}L - ${targetName}`
                      : `Abastecimento Standalone: ${fuelData.liters}L a R$${price.toFixed(2)}/L - ${targetName}`,
              clienteId: isFaturaPv
                ? PASSEIOS_VALE_CLIENT_ID
                : isFaturaPs
                  ? PECAS_SERVICOS_CLIENT_ID
                  : isFaturaMx
                    ? MEXICANO_INTERNAL_CLIENT_ID
                    : (client ? client.id : (boat ? (boat.clienteId || boat.donos?.[0] || null) : 'cliente_avulso')),
              embarcacaoId: isFaturaPs ? (boat ? boat.id : null) : (boat ? boat.id : 'embarcacao_avulsa'),
              operador: currentUser.nome,
              comprovante: fuelData.comprovanteUrl || null,
              comprovanteUrl: fuelData.comprovanteUrl || null,
              createdAt: new Date().toISOString(),
              metadata: {
                litros: fuelData.liters,
                precoPorLitro: price,
                dataAbastecimento: todayYmd,
                observacao: obsClean || null,
                ...(isFaturaPv ? { faturaParceiro: 'passeios_vale' } : {}),
                ...(isFaturaPs ? { faturaParceiro: 'pecas_servicos' } : {}),
                ...(isFaturaMx ? { faturaParceiro: 'mexicano' } : {}),
                ...(isFaturado
                  ? {
                      sendToGempRequested: true,
                      conferencia: {
                        status: 'pendente',
                        origem: 'MARINA_COMBUSTIVEL',
                        empresaOrigem: 'Marina Velho Chico',
                        empresaDestinoSugerida: targetEmp,
                        enviarAoGempAposAprovacao: true,
                        solicitadoPor: currentUser.nome,
                        solicitadoEm: new Date().toISOString(),
                        litros: fuelData.liters,
                        precoPorLitro: price,
                        ...(obsClean ? { observacao: obsClean } : {}),
                      },
                    }
                  : {}),
              }
          };

          setData((prev: any) => {
            if (!prev) return prev;
            const currentTrans = prev.transacoes || [];
            const exists = currentTrans.some((t: any) => t.id === transacao.id);
            const transacoes = exists
              ? currentTrans.map((t: any) => t.id === transacao.id ? transacao : t)
              : [transacao, ...currentTrans];
            return { ...prev, transacoes };
          });

          setIsFuelModalOpen(false);
          showToast(
            isFaturaPv
              ? 'Abastecimento Passeios do Vale lançado em aberto!'
              : isFaturaPs
                ? 'Abastecimento Peças e Serviços lançado em aberto!'
                : isFaturaMx
                  ? 'Abastecimento El Mexicano lançado em aberto!'
                  : 'Abastecimento registrado com sucesso!',
            'success'
          );

          const saveRes = await fetch('/api/financeiro/transacoes/save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
              body: JSON.stringify({ action: 'upsert', data: transacao })
          });
          if (!saveRes.ok) {
            const errJson = await saveRes.json().catch(() => null);
            throw new Error(errJson?.message || 'Falha ao salvar lançamento financeiro do abastecimento.');
          }

          const effectiveBoatName = boat ? (boat.nome || getBoatCode(boat)) : (targetName || 'Venda Avulsa');
          await consumeFuelForEmbarcacao(fuelData.liters, effectiveBoatName, currentUser.nome, todayYmd);
        } else {
          setIsFuelModalOpen(false);
        }
      }
    } catch (err) {
      showToast('Erro ao salvar abastecimento.', 'warning');
      throw err;
    }
  };

  const getSortTime = (reserva: any): string => {
    const raw = reserva.previsaoSaida || reserva.horaSaida || reserva.horaDescida;
    if (raw && typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed && trimmed !== 'Não informada' && trimmed !== 'Sem previsão' && trimmed !== '--:--') {
        const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
        if (match) {
          const hh = match[1].padStart(2, '0');
          const mm = match[2];
          return `${hh}:${mm}`;
        }
        return trimmed;
      }
    }
    return '99:99';
  };

  const isReservaCancelada = (r: any): boolean => {
    return r?.status === 'cancelado' || r?.statusMarina === 'cancelada';
  };

  const totalDayReservations = (data?.reservations?.filter((r: any) => (r.data || r.date) === selectedDate) || [])
    .sort((a: any, b: any) => {
      const isCanceladoA = isReservaCancelada(a);
      const isCanceladoB = isReservaCancelada(b);
      // Reservas canceladas vão SEMPRE para o final da lista
      if (isCanceladoA !== isCanceladoB) {
        return isCanceladoA ? 1 : -1;
      }

      const timeA = getSortTime(a);
      const timeB = getSortTime(b);
      const timeCompare = timeA.localeCompare(timeB);
      if (timeCompare !== 0) return timeCompare;

      const boatA = getEmbarcacao(a.embarcacaoId);
      const boatB = getEmbarcacao(b.embarcacaoId);
      const nameA = (boatA?.nome || a.barcoNome || '').toString();
      const nameB = (boatB?.nome || b.barcoNome || '').toString();
      return nameA.localeCompare(nameB, 'pt-BR', { numeric: true });
    });

  const getFilteredReservations = () => {
    if (!data?.reservations) return [];
    
    let filtered = data.reservations.filter((r: any) => {
      const d = r.data || r.date;
      return d === selectedDate;
    });
    
    if (filterType === 'agendadas') {
      filtered = filtered.filter((r: any) => !isReservaCancelada(r) && !r.horaDescida && r.statusMarina !== 'guardada' && r.statusOperacional !== 'guardado' && r.status !== 'confirmado' && r.statusMarina !== 'confirmada');
    } else if (filterType === 'confirmadas') {
      filtered = filtered.filter((r: any) => !isReservaCancelada(r) && !r.horaDescida && (r.status === 'confirmado' || r.statusMarina === 'confirmada'));
    } else if (filterType === 'prontas') {
      filtered = filtered.filter((r: any) => 
        !isReservaCancelada(r) &&
        r.horaDescida && 
        r.statusMarina !== 'chegada' && 
        r.statusMarina !== 'guardada' &&
        r.statusOperacional !== 'guardado' &&
        !r.horaSubida
      );
    } else if (filterType === 'retornaram') {
      filtered = filtered.filter((r: any) => 
        !isReservaCancelada(r) && (
          r.statusMarina === 'chegada' || 
          r.statusMarina === 'guardada' ||
          r.statusOperacional === 'retornou' ||
          r.statusOperacional === 'guardado' ||
          r.horaSubida
        )
      );
    }

    if (searchTerm.trim()) {
      filtered = filtered.filter((r: any) => {
        const boat = getEmbarcacao(r.embarcacaoId);
        const client = getCliente(r.clienteId);
        return matchesBoatSearch(searchTerm, boat, client, r);
      });
    }

    if (showOnlyConfirmed) {
      filtered = filtered.filter((r: any) => !isReservaCancelada(r) && !r.horaDescida && (r.status === 'confirmado' || r.statusMarina === 'confirmada'));
    }

    filtered.sort((a: any, b: any) => {
      const isCanceladoA = isReservaCancelada(a);
      const isCanceladoB = isReservaCancelada(b);

      // Reservas canceladas DEVEM SEMPRE ir para o final da lista!
      if (isCanceladoA !== isCanceladoB) {
        return isCanceladoA ? 1 : -1;
      }

      const timeA = getSortTime(a);
      const timeB = getSortTime(b);
      const boatA = getEmbarcacao(a.embarcacaoId);
      const boatB = getEmbarcacao(b.embarcacaoId);
      const nameA = (boatA?.nome || a.barcoNome || '').toString();
      const nameB = (boatB?.nome || b.barcoNome || '').toString();

      if (sortOrder === 'hora') {
        const timeCompare = timeA.localeCompare(timeB);
        if (timeCompare !== 0) return timeCompare;
        return nameA.localeCompare(nameB, 'pt-BR', { numeric: true });
      } else {
        const nameCompare = nameA.localeCompare(nameB, 'pt-BR', { numeric: true });
        if (nameCompare !== 0) return nameCompare;
        return timeA.localeCompare(timeB);
      }
    });
    
    return filtered;
  };

  const reservasDoDia = getFilteredReservations();
  const descidasCount = totalDayReservations.filter((r: any) => !isReservaCancelada(r) && (r.horaDescida || r.statusMarina === 'pronta')).length;

  const standaloneFuelData = (data?.transacoes || []).filter((t: any) => {
    const catLower = String(t.categoria || '').toLowerCase();
    if (!['abastecimento marina', 'combustivel', 'combustível'].includes(catLower)) return false;
    if (!String(t.id || '').startsWith('trans_standalone_fuel_')) return false;
    const tDate = getCanonicalFuelDate(t);
    return tDate === selectedDate;
  }).map((t: any) => {
    let liters = 0;
    if (t.metadata?.litros) {
        liters = parseFloat(t.metadata.litros);
    } else {
        const litersMatch = t.descricao?.match(/:\s*([0-9.,]+)L/i);
        liters = litersMatch ? parseFloat(litersMatch[1].replace(',', '.')) : 0;
    }

    let targetName = 'Visitante';
    if (isPasseiosValeBoat(t.embarcacaoId)) {
        const pv = pvBoatsState.find((b: any) => b.id === t.embarcacaoId) || (data?.passeiosValeEmbarcacoes || []).find((b: any) => b.id === t.embarcacaoId);
        targetName = pv?.nome || 'Passeios do Vale';
    } else if (!t.embarcacaoId && (t.metodoPagamento === 'fatura_pecas_servicos' || isPecasServicosClient(t.clienteId))) {
        targetName = 'Peças e Serviços (Oficina)';
    } else if (t.descricao) {
        const parts = t.descricao.split(' - ');
        if (parts.length > 1) {
            targetName = parts.slice(1).join(' - ');
        } else {
            const paren = t.descricao.match(/\(([^)]+)\)/);
            if (paren?.[1]) targetName = paren[1];
        }
    }

    return {
      id: t.id,
      embarcacaoId: t.embarcacaoId,
      clienteId: t.clienteId,
      abastecimentoLitros: liters,
      abastecimentoFormaPagamento: t.metodoPagamento,
      abastecimentoStatusCobranca: t.status === 'pago' ? 'pago' : 'pendente',
      abastecimentoValorTotal: t.valor,
      abastecimentoComprovanteUrl: t.comprovanteUrl || t.comprovante,
      abastecimentoOperador: t.operador,
      abastecimentoObservacao: getFuelObservation(t),
      barcoNome: targetName,
      clienteNome: isPasseiosValeClient(t.clienteId)
        ? PASSEIOS_VALE_CLIENT_NAME
        : isPecasServicosClient(t.clienteId)
          ? PECAS_SERVICOS_CLIENT_NAME
          : isInternalMexicano(t.clienteId)
            ? MEXICANO_INTERNAL_DISPLAY_NAME
            : (t.clienteId && t.clienteId !== 'cliente_avulso' ? getCliente(t.clienteId)?.nome : 'Visitante Avulso'),
      isStandalone: true,
      transacaoOriginal: t
    };
  });

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-[#070B18] text-white">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
      </div>
    );
  }

    const handleSelectNotification = (notif: MarinaNotificationItem) => {
      setIsNotificationDrawerOpen(false);
      if (!notif.read) {
        void markNotificationRead(notif.id);
      }
      const code = notif.boatCode || notif.boatName;
      if (code && code !== 'M--') {
        setSelectedDate(getTodayBrasiliaClient());
        setActiveTab('operacao');
        setSearchTerm(code);
        showToast(`Filtrando embarcação: ${code}`, 'info');
      }
    };

    return (
    <div className="h-[100dvh] w-full bg-slate-100 text-slate-800 flex flex-col font-sans overflow-hidden relative">

      {/* Ultra-Compact Top Bar fixa no app-shell: Navegação de Datas + Notificações */}
      <header className="shrink-0 z-30 bg-slate-900 text-white border-b border-slate-800 shadow-sm pt-safe">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2">
          {/* Navegação Entre Dias (<, Data + Calendário, >) */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {/* Botão Dia Anterior */}
            <button
              type="button"
              onClick={handlePrevDay}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0 border border-slate-700/80 shadow-2xs"
              title="Dia anterior"
            >
              <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Seletor Central de Data com Calendário */}
            <div
              className={`relative overflow-hidden flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border transition cursor-pointer select-none min-w-0 ${
                isToday
                  ? 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-white shadow-2xs'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-200'
              }`}
              title="Clique para escolher no calendário"
            >
              <input
                type="date"
                ref={dateInputRef}
                value={selectedDate}
                onChange={(e) => handleSelectDate(e.target.value)}
                onClick={(e) => {
                  try {
                    (e.currentTarget as any).showPicker?.();
                  } catch {}
                }}
                aria-label="Selecionar data"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <Calendar className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${isToday ? 'text-blue-400' : 'text-amber-400'}`} />
              
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-extrabold text-xs sm:text-sm truncate">
                  {relativeLabel}
                </span>
                <span className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">
                  · {formatDisplayDate(selectedDate)}
                </span>
              </div>

              {/* Contador de Saídas do Dia */}
              <span className={`text-[10px] font-black px-1.5 py-0.2 rounded-full shrink-0 ${
                isToday 
                  ? 'bg-blue-600/30 text-blue-300 border border-blue-500/30' 
                  : 'bg-amber-500/30 text-amber-200 border border-amber-500/40'
              }`}>
                {totalDayReservations.length}
              </span>
            </div>

            {/* Botão Próximo Dia */}
            <button
              type="button"
              onClick={handleNextDay}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0 border border-slate-700/80 shadow-2xs"
              title="Próximo dia"
            >
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Botão Rápido Hoje (se estiver em outro dia) */}
            {!isToday && (
              <button
                type="button"
                onClick={handleSetToday}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-black tracking-wide active:scale-95 transition cursor-pointer shrink-0"
                title="Voltar para Hoje"
              >
                Hoje
              </button>
            )}
          </div>

          {/* Lado Direito: Status Online + Botão Notificações */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Status socket dot */}
            <span 
              className={`w-2 h-2 rounded-full shrink-0 ${isSocketConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} 
              title={isSocketConnected ? 'Sistema online em tempo real' : 'Sistema desconectado'} 
            />

            {/* Notification Bell Button */}
            <button
              type="button"
              onClick={() => setIsNotificationDrawerOpen(true)}
              className="relative p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 active:scale-95 transition-all cursor-pointer shadow-2xs shrink-0"
              title="Central de Notificações"
            >
              <Bell className={`w-4 h-4 sm:w-5 sm:h-5 ${unreadNotificationsCount > 0 ? 'text-blue-400 animate-[bounce_2s_infinite]' : 'text-slate-300'}`} />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-black px-1 min-w-[16px] h-[16px] rounded-full flex items-center justify-center border-2 border-slate-900 shadow-md animate-pulse">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Real-time Floating Notification Banner */}
      <NotificationBanner
        notification={activeBannerNotification}
        onDismiss={() => {
          if (activeBannerNotification?.id) {
            void markNotificationRead(activeBannerNotification.id);
          }
          setActiveBannerNotification(null);
        }}
        onOpenHistory={() => {
          if (activeBannerNotification?.id) {
            void markNotificationRead(activeBannerNotification.id);
          }
          setIsNotificationDrawerOpen(true);
        }}
      />

      {/* Conteúdo da Aba Selecionada em Container de Rolagem Dedicado PWA */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden ios-scroll"
      >
        {activeTab === 'operacao' && (
          <OperationsTab
            reservasDoDia={reservasDoDia}
            getEmbarcacao={getEmbarcacao}
            getCliente={getCliente}
            selectedDate={selectedDate}
            formatDisplayDate={formatDisplayDate}
            onPrevDay={handlePrevDay}
            onNextDay={handleNextDay}
            onSetToday={handleSetToday}
            onSelectDate={handleSelectDate}
            totalDayReservationsCount={totalDayReservations.length}
            onMarcarDescida={handleMarcarDescida}
            onChecklistDescida={handleOpenChecklistDescida}
            onMarcarSaida={handleMarcarSaida}
            onChegadaEAbastecimento={handleChegadaEAbastecimento}
            onChecklistSubida={handleOpenChecklistSubida}
            onFinalizarNaAgua={handleFinalizarNaAgua}
            onAbastecer={(reserva) => {
              setFuelTargetMode('reserva');
              setFuelReservaTarget(reserva);
              setFuelEmbarcacaoTarget(getEmbarcacao(reserva.embarcacaoId));
              setIsFuelModalOpen(true);
            }}
            showOnlyConfirmed={showOnlyConfirmed}
            setShowOnlyConfirmed={setShowOnlyConfirmed}
            sortOrder={sortOrder}
            setSortOrder={setSortOrder}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onAdicionarFila={() => setIsAddFilaModalOpen(true)}
            draftSummaries={draftSummaries}
            onResumeDraft={handleResumeDraft}
            onDiscardDraft={handleDiscardDraft}
            closedDateInfo={getClosedDate(selectedDate) || null}
            boatBlocks={boatBlocks}
            onRefreshFinance={() => void fetchBoatBlocks(true)}
            isRefreshingFinance={isRefreshingFinance}
          />
        )}

        {activeTab === 'checklists' && (
          <ChecklistsTab
            totalDayReservations={reservasDoDia}
            getEmbarcacao={getEmbarcacao}
            getCliente={getCliente}
            selectedDate={selectedDate}
            formatDisplayDate={formatDisplayDate}
            onOpenAvulsoModal={() => setIsAvulsoModalOpen(true)}
            onViewChecklist={(reserva) => setSelectedViewReserva(reserva)}
            draftSummaries={draftSummaries}
            boatBlocks={boatBlocks}
          />
        )}

        {activeTab === 'abastecimentos' && (
          <FuelRecordsTab
            totalDayReservations={[...reservasDoDia, ...standaloneFuelData]}
            getEmbarcacao={getEmbarcacao}
            getCliente={getCliente}
            selectedDate={selectedDate}
            formatDisplayDate={formatDisplayDate}
            handleOpenFuelModal={(reserva) => {
              if (reserva.isStandalone) {
                const isPsStandalone =
                  String(reserva.abastecimentoFormaPagamento || '').toLowerCase() === 'fatura_pecas_servicos' ||
                  isPecasServicosClient(reserva.clienteId);
                setFuelTargetMode(
                  isPsStandalone
                    ? 'pecas_servicos'
                    : reserva.embarcacaoId === 'embarcacao_avulsa' || !reserva.embarcacaoId
                      ? 'avulso'
                      : 'embarcacao'
                );
                setFuelAvulsoName(reserva.barcoNome);
                setFuelSelectedClient(isPsStandalone ? { id: PECAS_SERVICOS_CLIENT_ID, nome: PECAS_SERVICOS_CLIENT_NAME } : getCliente(reserva.clienteId));
                setFuelReservaTarget(reserva); // We can still pass the mock reserva target
              } else {
                setFuelTargetMode('reserva');
                setFuelReservaTarget(reserva);
              }
              setFuelEmbarcacaoTarget(reserva.embarcacaoId ? getEmbarcacao(reserva.embarcacaoId) : null);
              setIsFuelModalOpen(true);
            }}
            onOpenAvulsoFuel={() => {
              setIsAvulsoFuelSelectorOpen(true);
            }}
          />
        )}

        {activeTab === 'atividades' && (
          <main className="max-w-4xl mx-auto p-3 sm:p-4 pb-8">
            <AtividadesOperacionaisTab
              classeDestino="marinheiro"
              operadorNome={currentUser.nome}
              selectedDate={selectedDate}
              onDateChange={handleSelectDate}
            />
          </main>
        )}

        {activeTab === 'perfil' && (
          <PerfilTab
            operadorNome={currentUser.nome}
            isSocketConnected={isSocketConnected}
            onLogout={() => {
              void unsubscribeStaffPush();
              localStorage.removeItem('admin_token');
              localStorage.removeItem('admin_username');
              localStorage.removeItem('admin_role');
              localStorage.removeItem('admin_name');
              onLogout();
            }}
            showToast={showToast}
            onOpenNotifications={() => setIsNotificationDrawerOpen(true)}
            pushState={pushState}
            isActivatingPush={isActivatingPush}
            onEnablePush={handleEnablePush}
            onTestPush={handleTestPush}
            canOfferInstall={pwa.canOfferInstall}
            onOpenInstallSheet={pwa.open}
            unreadCount={unreadNotificationsCount}
            totalTodayCount={notifications.length}
          />
        )}
      </div>

      {/* Navegação por Abas Principais (Bottom Bar) */}
      <nav className="shrink-0 bg-white border-t border-slate-200 px-2 pt-1.5 pb-safe flex items-center justify-around w-full z-40 shadow-[0_-4px_10px_-4px_rgba(0,0,0,0.08)]">
        <button
          onClick={() => setActiveTab('operacao')}
          className={`flex-1 pt-2 pb-1 px-1 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'operacao'
              ? 'text-blue-600'
              : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <div className="relative">
            <Play className={`w-6 h-6 ${activeTab === 'operacao' ? 'fill-current' : ''}`} />
            <span className="absolute -top-2 -right-3 bg-blue-100 text-blue-800 text-[9px] px-1.5 py-0.5 rounded-full font-bold">
              {reservasDoDia.length}
            </span>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Operação</span>
        </button>

        <button
          onClick={() => setActiveTab('checklists')}
          className={`flex-1 pt-2 pb-1 px-1 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'checklists'
              ? 'text-blue-600'
              : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <ClipboardList className={`w-6 h-6`} />
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Checklists</span>
        </button>

        <button
          onClick={() => setActiveTab('abastecimentos')}
          className={`flex-1 pt-2 pb-1 px-1 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'abastecimentos'
              ? 'text-blue-600'
              : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <div className="relative">
            <Droplets className={`w-6 h-6 ${activeTab === 'abastecimentos' ? 'fill-current' : ''}`} />
            <span className="absolute -top-2 -right-3 bg-cyan-100 text-cyan-800 text-[9px] px-1.5 py-0.5 rounded-full font-bold">
              {[...reservasDoDia, ...standaloneFuelData].filter((r: any) => Number(r.abastecimentoLitros) > 0).length}
            </span>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Combustível</span>
        </button>

        <button
          onClick={() => setActiveTab('atividades')}
          className={`flex-1 pt-2 pb-1 px-1 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'atividades'
              ? 'text-blue-600'
              : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <div className="relative">
            <CheckCircle2 className={`w-6 h-6`} />
            {(atividadesBadge.open > 0 || atividadesBadge.refacoes > 0) && (
              <span
                className={`absolute -top-2 -right-3 text-[9px] px-1.5 py-0.5 rounded-full font-bold font-mono tabular-nums ${
                  atividadesBadge.refacoes > 0
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-teal-100 text-teal-800'
                }`}
              >
                {atividadesBadge.open}
              </span>
            )}
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Atividades</span>
        </button>

        <button
          onClick={() => setActiveTab('perfil')}
          className={`flex-1 pt-2 pb-1 px-1 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'perfil'
              ? 'text-blue-600'
              : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <UserIcon className="w-6 h-6" />
          <span className="text-[10px] font-bold uppercase tracking-wider mt-1">Perfil</span>
        </button>
      </nav>

      {/* Toast Feedback flutuante na parte inferior */}
      {toast && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] left-4 right-4 sm:left-auto sm:right-6 sm:w-80 z-[9990] animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className={`px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 text-sm font-semibold border backdrop-blur-md ${
            toast.type === 'success' 
              ? 'bg-slate-900/95 text-emerald-400 border-emerald-500/30 shadow-emerald-950/30' 
              : toast.type === 'warning' 
              ? 'bg-slate-900/95 text-amber-400 border-amber-500/30 shadow-amber-950/30' 
              : 'bg-slate-900/95 text-blue-400 border-blue-500/30 shadow-blue-950/30'
          }`}>
            <span className="flex-1">{toast.message}</span>
            <button
              onClick={() => setToast(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Single-Screen de Captura de Fotos e Checklist */}
      {isCaptureModalOpen && (
        <ChecklistCaptureModal
          key={`${captureModalTipo}_${captureReservaTarget?.id || captureEmbarcacaoTarget?.id || 'new'}`}
          isOpen={isCaptureModalOpen}
          onClose={() => {
            setIsCaptureModalOpen(false);
            setCaptureReservaTarget(null);
            setCaptureEmbarcacaoTarget(null);
            setCaptureDateTarget(undefined);
            setRestoredFromCrash(false);
            setActiveChecklistSession(null);
            void refreshDraftSummaries(false);
          }}
          tipo={captureModalTipo}
          reservaTarget={captureReservaTarget}
          embarcacaoTarget={captureEmbarcacaoTarget}
          selectedDate={captureDateTarget || selectedDate}
          restoredFromCrash={restoredFromCrash}
          onDraftChange={() => void refreshDraftSummaries(false)}
          onSuccess={handleCaptureModalSuccess}
        />
      )}

      {/* Modal de Registro e Tratamento de Combustível Touch-First */}
      <FuelRegistrationModal
        isOpen={isFuelModalOpen}
        onClose={() => {
          setIsFuelModalOpen(false);
          setFuelTargetMode('reserva');
          setFuelReservaTarget(null);
          setFuelEmbarcacaoTarget(null);
          setFuelAvulsoName('');
          setFuelSelectedClient(null);
        }}
        reservaTarget={fuelReservaTarget}
        embarcacaoTarget={fuelEmbarcacaoTarget}
        onConfirm={handleFuelConfirm}
        standaloneMode={fuelTargetMode !== 'reserva' ? (fuelTargetMode as 'embarcacao'|'avulso'|'passeios_vale'|'pecas_servicos') : undefined}
        avulsoNome={fuelAvulsoName}
        standaloneClient={fuelSelectedClient}
        partnerPrices={partnerFuelPrices}
      />

      {/* Modal Seletor de Abastecimento Avulso */}
      <AvulsoFuelSelectorModal
        isOpen={isAvulsoFuelSelectorOpen}
        onClose={() => setIsAvulsoFuelSelectorOpen(false)}
        data={{ ...data, passeiosValeEmbarcacoes: pvBoatsState.length > 0 ? pvBoatsState : (data?.passeiosValeEmbarcacoes || []) }}
        getCliente={getCliente}
        onConfirm={(payload) => {
          setIsAvulsoFuelSelectorOpen(false);
          if (payload.type === 'embarcacao') {
            setFuelTargetMode('embarcacao');
            setFuelEmbarcacaoTarget(payload.boat);
            setFuelSelectedClient(payload.client);
            setFuelReservaTarget(null);
          } else if (payload.type === 'passeios_vale') {
            setFuelTargetMode('passeios_vale');
            setFuelEmbarcacaoTarget(payload.boat);
            setFuelSelectedClient({ id: PASSEIOS_VALE_CLIENT_ID, nome: PASSEIOS_VALE_CLIENT_NAME });
            setFuelReservaTarget(null);
          } else if (payload.type === 'pecas_servicos') {
            setFuelTargetMode('pecas_servicos');
            setFuelEmbarcacaoTarget(payload.boat || null);
            setFuelSelectedClient({ id: PECAS_SERVICOS_CLIENT_ID, nome: PECAS_SERVICOS_CLIENT_NAME });
            setFuelAvulsoName(payload.boat ? getBoatCode(payload.boat) : 'Oficina');
            setFuelReservaTarget(null);
          } else {
            setFuelTargetMode('avulso');
            setFuelAvulsoName(payload.name);
            setFuelSelectedClient(null);
            setFuelReservaTarget(null);
            setFuelEmbarcacaoTarget(null);
          }
          setIsFuelModalOpen(true);
        }}
      />

      {/* Modal de Checklist Avulso */}
      <AvulsoChecklistModal
        isOpen={isAvulsoModalOpen}
        onClose={() => setIsAvulsoModalOpen(false)}
        data={data}
        getCliente={getCliente}
        draftSummaries={draftSummaries}
        selectedDate={selectedDate}
        onConfirm={(boat, mode) => {
          setIsAvulsoModalOpen(false);
          const existingReserva = (data?.reservations || []).find((r: any) =>
            (r.data || r.date) === selectedDate &&
            r.embarcacaoId === boat.id &&
            r.status !== 'cancelado' &&
            r.statusMarina !== 'cancelada'
          ) || null;
          openChecklistModal(mode, existingReserva, boat);
        }}
      />

      {/* Modal de Visualização de Checklist */}
      <ViewChecklistModal
        reserva={selectedViewReserva}
        getEmbarcacao={getEmbarcacao}
        getCliente={getCliente}
        draftSummaries={draftSummaries}
        selectedDate={selectedDate}
        onClose={() => setSelectedViewReserva(null)}
        onOpenChecklistForDescida={(reserva) => {
          setSelectedViewReserva(null);
          handleOpenChecklistDescida(reserva);
        }}
        onOpenChecklistForSubida={(reserva) => {
          setSelectedViewReserva(null);
          handleOpenChecklistSubida(reserva);
        }}
      />

      {/* Modal para Adicionar Imediatamente na Fila de Descida */}
      <AdicionarFilaModal
        isOpen={isAddFilaModalOpen}
        onClose={() => setIsAddFilaModalOpen(false)}
        allowFinancialOverride={true}
        onSuccess={(newReserva: any) => {
          if (newReserva) {
            setData((prev: any) => {
              if (!prev) return prev;
              const current = prev.reservations || [];
              const exists = current.some((r: any) => r.id === newReserva.id);
              return {
                ...prev,
                reservations: exists
                  ? current.map((r: any) => r.id === newReserva.id ? newReserva : r)
                  : [newReserva, ...current]
              };
            });
          }
          showToast('Embarcação adicionada à fila de descida com sucesso!', 'success');
        }}
      />

      {/* Drawer de Notificações e Histórico com Controles de Celular */}
      <NotificationDrawer
        isOpen={isNotificationDrawerOpen}
        onClose={() => setIsNotificationDrawerOpen(false)}
        notifications={notifications}
        onMarkRead={(id) => void markNotificationRead(id)}
        onMarkAllRead={() => void markAllNotificationsRead()}
        onSelectNotification={handleSelectNotification}
        pushState={pushState}
        isActivatingPush={isActivatingPush}
        onEnablePush={handleEnablePush}
        onOpenInstallSheet={pwa.open}
        onTestPush={handleTestPush}
      />

      {/* PWA Install Sheet para Operação (Android / iPhone) */}
      <InstallAppSheet
        open={pwa.isOpen}
        onClose={pwa.dismiss}
        method={pwa.method}
        platform={pwa.platform}
        onNativeInstall={pwa.promptNativeInstall}
        context="operador"
        appPath="/admin"
        appName="Marina Op."
      />

      {/* Modal de Confirmação Rápida In-App (Substitui window.confirm nativo sem travar a tela) */}
      {confirmModal && confirmModal.isOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setConfirmModal(null)}
        >
          <div 
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 text-slate-900 transform transition-all"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Ícone e Cabeçalho */}
            <div className="flex items-center gap-3">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
                confirmModal.confirmColor === 'rose'
                  ? 'bg-rose-100 text-rose-600 border border-rose-200'
                  : confirmModal.confirmColor === 'amber'
                  ? 'bg-amber-100 text-amber-600 border border-amber-200'
                  : confirmModal.confirmColor === 'emerald'
                  ? 'bg-emerald-100 text-emerald-600 border border-emerald-200'
                  : 'bg-blue-100 text-blue-600 border border-blue-200'
              }`}>
                {confirmModal.icon === 'alert' ? (
                  <AlertTriangle className="w-6 h-6 stroke-[2.2]" />
                ) : confirmModal.icon === 'anchor' ? (
                  <Anchor className="w-6 h-6 stroke-[2.2]" />
                ) : confirmModal.icon === 'navigation' ? (
                  <Navigation className="w-6 h-6 stroke-[2.2]" />
                ) : confirmModal.icon === 'down' ? (
                  <ArrowDownCircle className="w-6 h-6 stroke-[2.2]" />
                ) : (
                  <Check className="w-6 h-6 stroke-[2.5]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-base text-slate-900 leading-tight">
                  {confirmModal.title}
                </h3>
                {confirmModal.boatCode && (
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="font-mono font-black text-xs px-2 py-0.5 rounded-md bg-slate-900 text-amber-300">
                      {confirmModal.boatCode}
                    </span>
                    {confirmModal.boatName && confirmModal.boatName !== confirmModal.boatCode && (
                      <span className="text-xs text-slate-500 font-semibold truncate">
                        {confirmModal.boatName}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Descrição */}
            <p className="text-sm text-slate-600 leading-relaxed font-medium">
              {confirmModal.description}
            </p>

            {/* Situação Financeira na Descida */}
            {confirmModal.financialStatus && confirmModal.financialStatus.status !== 'nao_aplicavel' && (
              confirmModal.financialStatus.status === 'em_dia' ? (
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Financeiro: Em dia — Liberado para descida</span>
                </div>
              ) : confirmModal.financialStatus.status === 'alerta_cliente' ? (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Cliente bloqueado</span>
                  </div>
                  <p className="text-[11px] text-amber-800 leading-snug">
                    Aviso informativo: este cliente está com bloqueio financeiro. A movimentação da embarcação continua liberada.
                  </p>
                </div>
              ) : confirmModal.financialStatus.status === 'inadimplente' ? (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="font-extrabold text-rose-950 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Cliente bloqueado</span>
                    </div>
                    <p className="text-[11px] text-rose-800 leading-snug">
                      Aviso informativo: este cliente está com bloqueio financeiro. A movimentação da embarcação continua liberada.
                    </p>
                  </div>
                  {confirmModal.onRecheckFinance && (
                    <button
                      type="button"
                      disabled={isRefreshingFinance}
                      onClick={() => {
                        if (confirmModal.onRecheckFinance) {
                          void confirmModal.onRecheckFinance();
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRefreshingFinance ? 'animate-spin' : ''}`} />
                      <span>Reverificar</span>
                    </button>
                  )}
                </div>
              ) : null
            )}

            {/* Botões Grandes para Uso Rápido e Seguro no Celular */}
            {confirmModal.hideConfirm ? (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmModal(null)}
                  className="py-3.5 px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider transition active:scale-95 cursor-pointer text-center"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={isRefreshingFinance}
                  onClick={() => {
                    if (confirmModal.onRecheckFinance) {
                      void confirmModal.onRecheckFinance();
                    }
                  }}
                  className="py-3.5 px-4 rounded-xl font-black text-xs uppercase tracking-wider text-white bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-600/30 transition active:scale-95 cursor-pointer text-center inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingFinance ? 'animate-spin' : ''}`} />
                  <span>Reverificar</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmModal(null)}
                  className="py-3.5 px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider transition active:scale-95 cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const onConf = confirmModal.onConfirm;
                    onConf();
                  }}
                  className={`py-3.5 px-4 rounded-xl font-black text-xs uppercase tracking-wider text-white shadow-md transition active:scale-95 cursor-pointer text-center ${
                    confirmModal.confirmColor === 'rose'
                      ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30'
                      : confirmModal.confirmColor === 'amber'
                      ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/30'
                      : confirmModal.confirmColor === 'emerald'
                      ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30'
                      : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/30'
                  }`}
                >
                  {confirmModal.confirmLabel}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
