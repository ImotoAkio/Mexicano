import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import Logo from './components/Logo';
import { loadFromRemote } from './db';
import { io } from 'socket.io-client';
import ErrorBoundary from './components/shared/ErrorBoundary';
import { STORAGE_KEYS, UI } from './utils/constants';
import { notifyServerBuildId } from './lib/appUpdater';
import { summarizeFleetInsuranceAlerts } from './utils/insuranceAlerts';

const Dashboard = lazy(() => import('./components/Dashboard'));
const SchedulesPage = lazy(() => import('./components/SchedulesPage'));
const SchedulesReportPage = lazy(() => import('./components/SchedulesReportPage'));
const ClientPage = lazy(() => import('./components/ClientPage'));
const BoatPage = lazy(() => import('./components/BoatPage'));
const IntegrationsPage = lazy(() => import('./components/IntegrationsPage'));
const SoundControlsPage = lazy(() => import('./components/SoundControlsPage'));
const FinanceDashboardPage = lazy(() => import('./components/finance/FinanceDashboardPage'));
const FinanceFluxoCaixa = lazy(() => import('./components/finance/FinanceFluxoCaixa'));
const FinanceLancamentos = lazy(() => import('./components/finance/FinanceLancamentos'));
const FinanceCadastroConfigs = lazy(() => import('./components/finance/FinanceCadastroConfigs'));
const FinanceRelatorios = lazy(() => import('./components/finance/FinanceRelatorios'));
const FinanceGempMigrationPage = lazy(() => import('./components/finance/FinanceGempMigrationPage'));
const FinanceConferenciaPage = lazy(() => import('./components/finance/FinanceConferenciaPage'));
const FinanceClientesPage = lazy(() => import('./components/finance/FinanceClientesPage'));
const FinanceRepassesAsaas = lazy(() => import('./components/finance/FinanceRepassesAsaas'));
import LoginPage from './components/LoginPage';
import ClientLoginPage from './components/ClientLoginPage';
const ClientDashboardPage = lazy(() => import('./components/ClientDashboardPage'));
const MarinaDashboard = lazy(() => import('./components/MarinaDashboard'));
const MarinaOperadorDashboard = lazy(() => import('./components/MarinaOperadorDashboard'));
const ComercialDashboard = lazy(() => import('./components/comercial/ComercialDashboard'));
const FinanceiroDashboard = lazy(() => import('./components/finance/FinanceiroDashboard'));
const UsersPage = lazy(() => import('./components/UsersPage'));
const FeedbackForm = lazy(() => import('./components/FeedbackForm'));
const FeedbackAdmin = lazy(() => import('./components/FeedbackAdmin'));
const PecasServicosPage = lazy(() => import('./components/PecasServicosPage'));
const ChamadosPage = lazy(() => import('./components/ChamadosPage'));
const PierTvDisplay = lazy(() => import('./components/MarinaOperador/PierTvDisplay'));
const PecasHorimetrosPage = lazy(() => import('./components/pecas/PecasHorimetrosPage'));
const PecasAcessoriosPage = lazy(() => import('./components/pecas/PecasAcessoriosPage'));
const PecasWhatsAppPage = lazy(() => import('./components/pecas/PecasWhatsAppPage'));
const PecasAtividadesPage = lazy(() => import('./components/pecas/PecasAtividadesPage'));
const PecasIndicadoresPage = lazy(() => import('./components/pecas/PecasIndicadoresPage'));
const PecasCombustivelPage = lazy(() => import('./components/pecas/PecasCombustivelPage'));
const PortalInterno = lazy(() => import('./components/finance/PortalInterno'));
const AdminChecklistsPage = lazy(() => import('./components/AdminChecklistsPage'));
const AdminFuelPage = lazy(() => import('./components/MarinaFuelView'));
const MarinaTanksView = lazy(() => import('./components/MarinaTanksView'));
const WhatsAppPage = lazy(() => import('./components/WhatsAppPage'));
const WhatsAppAtendimentoPage = lazy(() => import('./components/WhatsAppAtendimentoPage'));
const NotificationsRobotPage = lazy(() => import('./components/NotificationsRobotPage'));
const FinanceWhatsAppPage = lazy(() => import('./components/FinanceWhatsAppPage'));
const FinanceSchedulesPage = lazy(() => import('./components/FinanceSchedulesPage'));
const AvisosSaidaPage = lazy(() => import('./components/AvisosSaidaPage'));
const ControleFolgasPage = lazy(() => import('./components/ControleFolgasPage'));
const ControleEpiPage = lazy(() => import('./components/ControleEpiPage'));
const DPPage = lazy(() => import('./components/DP/DPPage'));
const BoletosPage = lazy(() => import('./components/finance/BoletosPage'));
const RetroativoPage = lazy(() => import('./components/RetroativoPage').then(m => ({ default: m.RetroativoPage })));
const AuditLogsPage = lazy(() => import('./components/AuditLogsPage'));
const SharedChecklistPage = lazy(() => import('./components/SharedChecklistPage'));
const ContractGeneratorPage = lazy(() => import('./components/ContractGeneratorPage'));
const SimuladoPage = lazy(() => import('./components/SimuladoPage'));
const UtvPage = lazy(() => import('./components/utv/UtvPage'));
const MarinaAgendamentosView = lazy(() => import('./components/MarinaAgendamentosView'));
const CatalogoPublicoPage = lazy(() => import('./components/comercial/CatalogoPublicoPage'));
const ValidarEmbarquePage = lazy(() => import('./components/ValidarEmbarquePage'));
const ControleAtividadesPage = lazy(() => import('./components/ControleAtividadesPage'));
const ServicosGeraisDashboard = lazy(() => import('./components/ServicosGeraisDashboard'));
const McpAdminPage = lazy(() => import('./components/McpAdminPage'));
const PasseiosValeDashboard = lazy(() => import('./components/passeios-vale/PasseiosValeDashboard'));
import { clientDB, boatDB, reservationDB, registrosAtividadesDB } from './db';
import {
  Compass,
  Calendar as CalendarIcon,
  Users,
  Ship,
  Anchor,
  Settings,
  Speaker,
  Shield,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Kanban,
  Database,
  Wallet,
  FileSearch,
  FileText,
  TrendingUp,
  ClipboardList,
  MessageSquare,
  CheckCircle,
  ShieldCheck,
  Wrench,
  Droplet, Droplets, Clock, Upload, Trash2, Edit2, Play, Download, Printer, Receipt, History, Package, PieChart, CalendarDays,
  Truck, Calculator, Bot, ArrowLeftRight, Search, Gauge
} from 'lucide-react';
import { WhatsAppIcon } from './components/icons/WhatsAppIcon';

// Wrappers para reuso dos componentes da Marina no Admin
const AdminChecklistsWrapper = () => {
  const [data, setData] = useState<any>({ clients: [], boats: [], reservations: [] });

  const loadData = (forceNetwork = false) => {
    const currentReservations = reservationDB.getAll();
    setData({
      clients: clientDB.getAll(),
      boats: boatDB.getAll(),
      reservations: currentReservations
    });
    if (!forceNetwork && currentReservations.length > 0) return;
    const token = localStorage.getItem('admin_token');
    if (!token || token === 'null' || token === 'undefined') return;
    fetch('/api/db/pull', { headers: { 'Authorization': `Bearer ${token}` } })
      .then(res => res.ok ? res.json() : null)
      .then(serverData => {
        if (serverData && serverData.reservations) {
          setData(prev => ({ ...prev, reservations: serverData.reservations }));
        }
      }).catch(console.error);
  };

  useEffect(() => {
    loadData(false);
  }, []);

  return <AdminChecklistsPage data={data} setData={setData} reloadData={() => loadData(true)} />;
};

const AdminFuelWrapper = () => {
  const [data, setData] = useState<any>({ clients: [], boats: [], transacoes: [], reservations: [], passeiosValeEmbarcacoes: [], contasBancarias: [] });
  const syncTimerRef = useRef<number | null>(null);

  const loadData = useCallback(() => {
    setData((prev: any) => ({
      ...prev,
      clients: clientDB.getAll(),
      boats: boatDB.getAll(),
      reservations: reservationDB.getAll()
    }));
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    const headers = { 'Authorization': `Bearer ${token}` };
    Promise.all([
      fetch('/api/financeiro/transacoes', { headers }).then(r => r.ok ? r.json() : []).catch(() => []),
      fetch('/api/db/pull', { headers }).then(r => r.ok ? r.json() : null).catch(() => null),
    ])
    .then(([transacoes, dbData]) => {
      setData((prev: any) => ({
        ...prev,
        clients: dbData?.clients || prev.clients || clientDB.getAll(),
        boats: dbData?.boats || prev.boats || boatDB.getAll(),
        transacoes: Array.isArray(transacoes) ? transacoes : (dbData?.transacoes || []),
        reservations: dbData?.reservations || prev.reservations || reservationDB.getAll(),
        passeiosValeEmbarcacoes: dbData?.passeiosValeEmbarcacoes || prev.passeiosValeEmbarcacoes || [],
        contasBancarias: dbData?.contasBancarias || prev.contasBancarias || [],
      }));
    })
    .catch(console.error);
  }, []);

  useEffect(() => {
    loadData();

    const scheduleReload = () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        loadData();
      }, 250);
    };

    window.addEventListener('finance_updated', scheduleReload);
    window.addEventListener('db_updated', scheduleReload);
    window.addEventListener('db_synced', scheduleReload);

    const token = localStorage.getItem('admin_token');
    let socket: any = null;
    if (token) {
      try {
        socket = io('/', {
          path: '/socket.io',
          auth: { token },
          transports: ['polling', 'websocket'],
          reconnection: true,
        });
        socket.on('finance_updated', scheduleReload);
        socket.on('fuel_faturas_updated', scheduleReload);
        socket.on('fuel_partners_config_updated', scheduleReload);
        socket.on('marina_update', scheduleReload);
        socket.on('marina_caixa_update', scheduleReload);
      } catch (err) {
        console.warn('Erro ao conectar socket em AdminFuelWrapper:', err);
      }
    }

    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      window.removeEventListener('finance_updated', scheduleReload);
      window.removeEventListener('db_updated', scheduleReload);
      window.removeEventListener('db_synced', scheduleReload);
      if (socket) socket.disconnect();
    };
  }, [loadData]);

  return <AdminFuelPage data={data} setData={setData} reloadData={loadData} operadorNome="Admin" isAdmin={true} />;
};

type TabType = 'finance-dashboard' | 'finance-fluxo' | 'finance-cadastros' | 'finance-relatorios' | 'finance-gemp' | 'finance-clientes' | 'finance-repasses-asaas' | 'dp-dashboard' | 'dashboard' | 'schedules' | 'marina-agendamentos' | 'reports' | 'clients' | 'boats' | 'contratos' | 'integrations' | 'mcp-manager' | 'sound' | 'finance-aprovacoes' | 'finance-lancamentos' | 'finance-fuel' | 'finance-atividades' | 'finance-cobranca' | 'finance-whatsapp' | 'finance-schedules' | 'finance-boletos' | 'users' | 'feedback' | 'manutencoes' | 'chamados' | 'portal-interno' | 'checklists' | 'fuel' | 'tanques' | 'whatsapp' | 'atendimento-whatsapp' | 'aviso-saida' | 'controle-folgas' | 'controle-epi' | 'controle-atividades' | 'audit-logs' | 'pecas-whatsapp' | 'pecas-atividades' | 'pecas-horimetros' | 'pecas-acessorios' | 'pecas-indicadores' | 'pecas-combustivel' | 'utv-operacao' | 'utv-controle-anual' | 'utv-rateio' | 'notificacoes-robot' | 'comercial-hub' | 'marina-hub' | 'passeios-vale';

function persistClientSessionToken(token: string, reservaId?: string | null) {
  if (!token || token === 'null' || token === 'undefined') return;
  (window as any).__CLIENT_TOKEN__ = token;
  if (reservaId) {
    (window as any).__AUTO_CHECKIN_RESERVA_ID__ = reservaId;
  }
  const writeToStorage = () => {
    localStorage.setItem('client_token', token);
    localStorage.setItem('last_user_type', 'client');
    if (reservaId) {
      localStorage.setItem('auto_checkin_reserva_id', reservaId);
    }
  };
  try {
    writeToStorage();
  } catch {
    try {
      localStorage.removeItem('client_data_cache');
      localStorage.removeItem('marina_data_cache');
      writeToStorage();
    } catch {}
  }
}

export default function App() {
  const [currentPath, setCurrentPath] = useState(() => window.location.pathname);
  
  // Client session: JWT-based with local cache for instant PWA loading
  const [clientToken, setClientToken] = useState<string | null>(() => {
    try {
      // Se estiver na rota curta de Magic Link (/m/:code), aguarda a resolução da API (/api/m/:code)
      // sem disparar requisições concorrentes com um token antigo do localStorage
      if (window.location.pathname.startsWith('/m/')) {
        return null;
      }
      const searchParams = new URLSearchParams(window.location.search);
      const urlToken = searchParams.get('token') || searchParams.get('auth_token');
      const urlReservaId = searchParams.get('reserva') || searchParams.get('reservaId');
      if (urlToken && urlToken !== 'null' && urlToken !== 'undefined') {
        const prevToken = localStorage.getItem('client_token');
        if (prevToken !== urlToken || urlReservaId) {
          try { localStorage.removeItem('client_data_cache'); } catch {}
        }
        persistClientSessionToken(urlToken, urlReservaId);
        return urlToken;
      }
    } catch (e) {
      console.warn("Erro ao ler token da URL na inicialização:", e);
    }
    try {
      const stored = localStorage.getItem('client_token');
      if (stored && stored !== 'null' && stored !== 'undefined') {
        (window as any).__CLIENT_TOKEN__ = stored;
        return stored;
      }
    } catch {}
    return (window as any).__CLIENT_TOKEN__ || null;
  });
  const [clientData, setClientData] = useState<{ client: any; boats: any[]; reservations: any[]; transacoes?: any[]; chamados?: any[]; manutencoes?: any[]; marinaDatasFechadas?: any[] } | null>(() => {
    try {
      const cached = localStorage.getItem('client_data_cache');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [clientLoading, setClientLoading] = useState(false);

  // Admin session: JWT-based
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return !!localStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN);
  });
  const [adminRole, setAdminRole] = useState<string | null>(() => {
    return localStorage.getItem('admin_role') || null;
  });
  const [adminName, setAdminName] = useState<string>(() => {
    return localStorage.getItem('admin_name') || localStorage.getItem('admin_username') || '';
  });
  const [adminUsername, setAdminUsername] = useState<string>(() => {
    return localStorage.getItem('admin_username') || '';
  });
  const [isRoleLoading, setIsRoleLoading] = useState(false);
  const [isAdminDbLoaded, setIsAdminDbLoaded] = useState(false);
  const [dbData, setDbData] = useState<any>({});
  const [pendingConferenciaCount, setPendingConferenciaCount] = useState<number>(0);
  const [insuranceAlertInfo, setInsuranceAlertInfo] = useState<{ total: number; expired: number }>({
    total: 0,
    expired: 0,
  });

  useEffect(() => {
    const refreshInsuranceAlerts = () => {
      const boatsSource = Array.isArray(dbData?.boats) && dbData.boats.length > 0 ? dbData.boats : boatDB.getAll();
      if (!Array.isArray(boatsSource) || boatsSource.length === 0) {
        setInsuranceAlertInfo({ total: 0, expired: 0 });
        return;
      }
      const summary = summarizeFleetInsuranceAlerts(boatsSource);
      setInsuranceAlertInfo({
        total: summary.totalAlerts,
        expired: summary.expired.length,
      });
    };
    refreshInsuranceAlerts();
    window.addEventListener('db_updated', refreshInsuranceAlerts);
    window.addEventListener('db_synced', refreshInsuranceAlerts);
    return () => {
      window.removeEventListener('db_updated', refreshInsuranceAlerts);
      window.removeEventListener('db_synced', refreshInsuranceAlerts);
    };
  }, [dbData]);

  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.ADMIN_ACTIVE_TAB);
    if (!saved || saved === 'finance-recorrencia') return 'schedules';
    return saved as TabType;
  });
  const [pendingOpenOSId, setPendingOpenOSId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [mobileMenuSearch, setMobileMenuSearch] = useState('');

  // Controle de grupos recolhiveis (accordions) na Sidebar do Admin
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('admin_sidebar_collapsed_groups');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const toggleGroupCollapse = (groupName: string) => {
    setCollapsedGroups(prev => {
      const updated = { ...prev, [groupName]: !prev[groupName] };
      try {
        localStorage.setItem('admin_sidebar_collapsed_groups', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ADMIN_ACTIVE_TAB, activeTab);
  }, [activeTab]);

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  // Processamento de Magic Link de acesso direto do cliente via WhatsApp
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const urlToken = searchParams.get('token') || searchParams.get('auth_token');
      const urlReservaId = searchParams.get('reserva') || searchParams.get('reservaId');

      if (urlToken && urlToken !== 'null' && urlToken !== 'undefined') {
        persistClientSessionToken(urlToken, urlReservaId);
        setClientToken(urlToken);
        // Limpa os parâmetros da URL mantendo a rota do portal
        window.history.replaceState(null, '', '/portal');
        setCurrentPath('/portal');
      }
    } catch (e) {
      console.warn("Erro ao processar magic link:", e);
    }
  }, []);

  // Processamento de Short Magic Link seguro (/m/:code)
  useEffect(() => {
    if (window.location.pathname.startsWith('/m/')) {
      const code = window.location.pathname.replace(/^\/m\//, '').replace(/\/+$/, '').trim();
      if (code) {
        fetch(`/api/m/${code}`)
          .then(res => res.json())
          .then(data => {
            if (data.success && data.token) {
              try { localStorage.removeItem('client_data_cache'); } catch {}
              setClientData(null);
              persistClientSessionToken(data.token, data.reservaId);
              setClientToken(data.token);
              window.history.replaceState(null, '', '/portal');
              setCurrentPath('/portal');
            } else {
              window.history.replaceState(null, '', '/portal?expirado=1');
              setCurrentPath('/portal');
            }
          })
          .catch(() => {
            window.history.replaceState(null, '', '/portal');
            setCurrentPath('/portal');
          });
      }
    }
  }, []);


  useEffect(() => {
    // Lógica inteligente de roteamento inicial da PWA
    if (currentPath === '/' || currentPath === '/portal') {
      const lastUserType = localStorage.getItem('last_user_type');
      
      // 1. Se tem admin_token mas não tem client_token, joga pro admin
      if (isAuthenticated && !clientToken) {
        window.history.replaceState(null, '', '/admin');
        setCurrentPath('/admin');
        return;
      }
      
      // 2. Se NÃO está logado de nenhuma das formas, mas o último login foi como admin
      // Isso evita que o funcionário veja a tela do cliente após o token expirar.
      if (!isAuthenticated && !clientToken && lastUserType === 'admin') {
        window.history.replaceState(null, '', '/admin');
        setCurrentPath('/admin');
      }
    }
  }, [currentPath, isAuthenticated, clientToken]);


  // Fetch admin role
  useEffect(() => {
    if (isAuthenticated && (currentPath.startsWith('/admin') || currentPath.startsWith('/passeios')) && (!adminRole || !adminName) && !isRoleLoading) {
      setIsRoleLoading(true);
      fetch('/api/auth/validate', {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` }
      })
      .then(res => res.json())
      .then(data => {
        if (data.valid) {
          setAdminRole(data.role as any);
          localStorage.setItem('admin_role', data.role || '');
          setAdminName(data.nome || data.username || 'Operador');
          localStorage.setItem('admin_name', data.nome || data.username || 'Operador');
          setAdminUsername(data.username || '');
          localStorage.setItem('admin_username', data.username || '');
          const roleStr = (data.role || '').toLowerCase().trim();
          if (roleStr === 'financeiro') {
            setActiveTab('finance-lancamentos');
          } else if (roleStr === 'pecas_servicos') {
            setActiveTab('manutencoes');
          } else if (roleStr === 'comercial') {
            setActiveTab('contratos');
          }
        } else {
          handleLogout();
        }
      })
      .catch(() => handleLogout())
      .finally(() => setIsRoleLoading(false));
    }
  }, [isAuthenticated, currentPath, adminRole, isRoleLoading]);

  // Load DB into memory
  useEffect(() => {
    let isMounted = true;
    const roleNow = (adminRole || localStorage.getItem('admin_role') || '').toLowerCase().trim();
    if (isAuthenticated && !isAdminDbLoaded && roleNow !== 'passeios_vale') {
      loadFromRemote().then((data) => {
        if (isMounted) {
          setDbData(data);
          setIsAdminDbLoaded(true);
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, isAdminDbLoaded]);

  // Real-time synchronization for Admin/Marina/Peças/Financeiro dashboard
  useEffect(() => {
    if (isAuthenticated && (adminRole || localStorage.getItem('admin_role') || '').toLowerCase().trim() !== 'passeios_vale') {
      const token = localStorage.getItem('admin_token');
      const socket = io('/', { path: '/socket.io', auth: { token } });

      const handleGlobalAdminSync = () => {
        // Silently reload the DB into memory to update internal arrays
        // This will reflect in any page currently mounted since they do polling/intervals on the local memory arrays
        loadFromRemote().then((data) => {
          setDbData(data);
        });
      };

      const handleAppVersion = (payload: any) => {
        notifyServerBuildId(payload?.buildId);
      };

      const fetchConferenciaBadge = () => {
        const currentRole = (adminRole || localStorage.getItem('admin_role') || '').toLowerCase().trim();
        if (currentRole !== 'admin' && currentRole !== 'financeiro') return;
        fetch('/api/financeiro/conferencia/resumo', { headers: { Authorization: `Bearer ${token}` } })
          .then(r => (r.ok ? r.json() : null))
          .then(resData => {
            if (typeof resData?.pendentesCount === 'number') {
              setPendingConferenciaCount(resData.pendentesCount);
            }
          })
          .catch(() => {});
      };

      fetchConferenciaBadge();
      window.addEventListener('finance_updated', fetchConferenciaBadge);

      socket.on('app_version', handleAppVersion);
      socket.on('chamado_update', handleGlobalAdminSync);
      socket.on('manutencao_update', handleGlobalAdminSync);
      socket.on('finance_conferencia_updated', fetchConferenciaBadge);
      socket.on('finance_updated', fetchConferenciaBadge);

      return () => {
        window.removeEventListener('finance_updated', fetchConferenciaBadge);
        socket.off('app_version', handleAppVersion);
        socket.off('chamado_update', handleGlobalAdminSync);
        socket.off('manutencao_update', handleGlobalAdminSync);
        socket.off('finance_conferencia_updated', fetchConferenciaBadge);
        socket.off('finance_updated', fetchConferenciaBadge);
        socket.disconnect();
      };
    }
  }, [isAuthenticated, currentPath]);

  const fetchClientData = async (showLoading = false, forceRefresh = false) => {
    const activeToken = clientToken || localStorage.getItem('client_token') || (window as any).__CLIENT_TOKEN__;
    if (!activeToken || activeToken === 'null' || activeToken === 'undefined') return;
    if (showLoading && !clientData) setClientLoading(true);
    try {
      const url = forceRefresh ? '/api/client/me?forceRefresh=true' : '/api/client/me';
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${activeToken}` }
      });
      if (res.status === 401 || res.status === 403) {
        const currentStored = localStorage.getItem('client_token') || (window as any).__CLIENT_TOKEN__;
        if (!currentStored || currentStored === activeToken) {
          localStorage.removeItem('client_token');
          localStorage.removeItem('client_data_cache');
          delete (window as any).__CLIENT_TOKEN__;
          setClientToken(null);
          setClientData(null);
        }
      } else if (res.ok) {
        const data = await res.json();
        persistClientSessionToken(activeToken);
        setClientData(data);
        try {
          localStorage.setItem('client_data_cache', JSON.stringify(data));
        } catch {}
      }
    } catch (e) {
      console.warn('Erro ao carregar dados do cliente:', e);
    } finally {
      if (showLoading) setClientLoading(false);
    }
  };

  useEffect(() => {
    if (clientToken) {
      persistClientSessionToken(clientToken);
      const hasAutoCheckin = !!(localStorage.getItem('auto_checkin_reserva_id') || (window as any).__AUTO_CHECKIN_RESERVA_ID__);
      fetchClientData(true, hasAutoCheckin);
      const interval = setInterval(() => {
        if (document.visibilityState === 'visible') {
          fetchClientData(false);
        }
      }, 60000);
      return () => clearInterval(interval);
    }
  }, [clientToken]);

  const effectiveRole = (adminRole || localStorage.getItem('admin_role') || '').toLowerCase().trim();
  const isAdmin = effectiveRole === 'admin';
  const isPecasServicos = effectiveRole === 'pecas_servicos';
  const isFinanceiro = effectiveRole === 'financeiro';
  const isComercial = effectiveRole === 'comercial';
  const isFullWidthPage = ['manutencoes', 'pecas-atividades', 'pecas-acessorios', 'pecas-horimetros', 'pecas-indicadores', 'pecas-combustivel', 'comercial-hub', 'marina-hub', 'passeios-vale', 'atendimento-whatsapp'].includes(activeTab);

  const menuGroups = [
    {
      group: 'Visão Geral & Reservas',
      items: [
        { id: 'dashboard' as TabType, label: 'Painel Geral', icon: Compass },
        { id: 'schedules' as TabType, label: 'Agendamentos Cotas', icon: CalendarIcon },
        { id: 'marina-agendamentos' as TabType, label: 'Agendamentos Marina', icon: Anchor },
      ]
    },
    {
      group: 'Marina & Operação',
      items: [
        { id: 'marina-hub' as TabType, label: 'Painel da Marina (Fila)', icon: Anchor },
        { id: 'controle-atividades' as TabType, label: 'Controle de Atividades', icon: CheckCircle },
        { id: 'checklists' as TabType, label: 'Checklists Diários', icon: ClipboardList },
        { id: 'aviso-saida' as TabType, label: 'Planos de Navegação', icon: Printer },
        { id: 'fuel' as TabType, label: 'Abastecimento', icon: Droplets },
        { id: 'tanques' as TabType, label: 'Controle de Tanques', icon: Gauge },
      ]
    },
    {
      group: 'Comercial & Cotistas',
      items: [
        { id: 'comercial-hub' as TabType, label: 'Hub Comercial (CRM & Vendas)', icon: Kanban },
        { id: 'clients' as TabType, label: 'Cadastro de Clientes', icon: Users },
        {
          id: 'boats' as TabType,
          label: 'Cadastro de Embarcações',
          icon: Ship,
          badge: insuranceAlertInfo.total > 0 ? insuranceAlertInfo.total : undefined,
          badgeVariant: insuranceAlertInfo.expired > 0 ? 'danger' : 'warning',
        },
        { id: 'contratos' as TabType, label: 'Gerador de Contratos', icon: FileText },
        { id: 'reports' as TabType, label: 'Relatórios & Histórico', icon: FileSearch },
      ]
    },
    {
      group: 'Manutenção & Peças',
      items: [
        { id: 'manutencoes' as TabType, label: 'Painel de Manutenções', icon: Wrench },
        { id: 'chamados' as TabType, label: 'Chamados', icon: ClipboardList },
        { id: 'pecas-horimetros' as TabType, label: 'Controle de Horímetros', icon: Clock },
        { id: 'pecas-indicadores' as TabType, label: 'Indicadores & Relatórios', icon: TrendingUp },
        { id: 'pecas-atividades' as TabType, label: 'Quadro de Atividades', icon: ClipboardList },
        { id: 'pecas-acessorios' as TabType, label: 'Checklist de Acessórios', icon: Package },
        { id: 'pecas-combustivel' as TabType, label: 'Combustível & Faturas', icon: Droplets },
        { id: 'pecas-whatsapp' as TabType, label: 'WhatsApp Peças', icon: MessageSquare },
      ]
    },
    {
      group: 'Financeiro',
      items: [
        { id: 'finance-dashboard' as TabType, label: 'Visão Geral (Dashboard)', icon: PieChart },
        { id: 'finance-aprovacoes' as TabType, label: 'Conferência & Aprovações', icon: ShieldCheck, badge: pendingConferenciaCount > 0 ? pendingConferenciaCount : undefined },
        { id: 'finance-lancamentos' as TabType, label: 'Lançamentos (Pagar/Receber)', icon: FileText },
        { id: 'finance-fluxo' as TabType, label: 'Fluxo de Caixa', icon: Wallet },
        { id: 'finance-boletos' as TabType, label: 'Envio de Boletos', icon: Receipt },
        { id: 'finance-repasses-asaas' as TabType, label: 'Repasses Asaas', icon: ArrowLeftRight },
        { id: 'finance-clientes' as TabType, label: 'Clientes & Cotistas', icon: Users },
        { id: 'finance-relatorios' as TabType, label: 'Relatórios & DRE', icon: FileSearch },
        { id: 'finance-cadastros' as TabType, label: 'Cadastros Financeiros', icon: Settings },
        { id: 'finance-gemp' as TabType, label: 'Migração ERP GEMP', icon: Database },
        { id: 'finance-whatsapp' as TabType, label: 'WhatsApp', icon: WhatsAppIcon, isWhatsApp: true },
      ]
    },
    {
      group: 'Departamento Pessoal',
      items: [
        { id: 'dp-dashboard' as TabType, label: 'Painel & Cadastros', icon: Users },
        { id: 'controle-atividades' as TabType, label: 'Controle de Atividades', icon: CheckCircle },
        { id: 'controle-folgas' as TabType, label: 'Controle de Folgas', icon: CalendarIcon },
        { id: 'controle-epi' as TabType, label: 'Controle de EPI', icon: Shield },
      ]
    },
    {
      group: 'UTV Trilha (Off-Road)',
      items: [
        { id: 'utv-operacao' as TabType, label: 'Módulo UTV Trilha', icon: Truck },
      ]
    },
    {
      group: 'Empresas Parceiras',
      items: [
        { id: 'passeios-vale' as TabType, label: 'Passeios do Vale', icon: Anchor },
      ]
    },
    {
      group: 'Administração & Sistema',
      items: [
        { id: 'mcp-manager' as TabType, label: 'Servidor MCP & IA Gemini', icon: Bot },
        { id: 'users' as TabType, label: 'Gestão de Usuários', icon: Shield },
        { id: 'whatsapp' as TabType, label: 'Central de WhatsApp', icon: MessageSquare },
        { id: 'atendimento-whatsapp' as TabType, label: 'Atendimento IA (WhatsApp)', icon: Bot },
        { id: 'notificacoes-robot' as TabType, label: 'Robô de Notificações', icon: Bot },
        { id: 'integrations' as TabType, label: 'Configurações & Integrações', icon: Settings },
        { id: 'audit-logs' as TabType, label: 'Registro de Atividades', icon: History },
        { id: 'portal-interno' as TabType, label: 'Portal Interno', icon: MessageSquare },
        { id: 'feedback' as TabType, label: 'Central de Feedback', icon: MessageSquare },
      ]
    }
  ].map(group => ({
    ...group,
    items: group.items.filter(item => {
      // Regra estrita: O módulo UTV e o gerenciamento do Servidor MCP são exclusivos para o administrador
      if ((item.id.startsWith('utv-') || item.id === 'mcp-manager' || item.id === 'passeios-vale' || item.id === 'atendimento-whatsapp') && !isAdmin) {
        return false;
      }
      if (isFinanceiro) {
        return ['finance-dashboard', 'finance-aprovacoes', 'finance-lancamentos', 'finance-fluxo', 'finance-cadastros', 'finance-relatorios', 'finance-gemp', 'finance-fuel', 'fuel', 'tanques', 'finance-boletos', 'finance-repasses-asaas', 'finance-clientes', 'finance-whatsapp', 'manutencoes', 'pecas-indicadores', 'portal-interno', 'finance-schedules', 'clients', 'boats'].includes(item.id);
      } else if (isPecasServicos) {
        return ['manutencoes', 'chamados', 'pecas-horimetros', 'pecas-indicadores', 'pecas-acessorios', 'pecas-combustivel', 'pecas-whatsapp', 'pecas-atividades', 'checklists', 'finance-schedules', 'boats', 'clients'].includes(item.id);
      } else if (isComercial) {
        return ['contratos', 'clients', 'boats', 'schedules', 'aviso-saida', 'portal-interno'].includes(item.id);
      }
      return true;
    })
  })).filter(group => group.items.length > 0);

  const activeTabLabel = menuGroups.flatMap(g => g.items).find(i => i.id === activeTab)?.label || 'Painel Admin';

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileMenuOpen]);

  // Garante que o grupo da tab ativa nunca fique colapsado/escondido
  useEffect(() => {
    const activeGroup = menuGroups.find(g => g.items.some(i => i.id === activeTab));
    if (activeGroup && collapsedGroups[activeGroup.group]) {
      setCollapsedGroups(prev => {
        const next = { ...prev, [activeGroup.group]: false };
        try {
          localStorage.setItem('admin_sidebar_collapsed_groups', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [activeTab]);

  useEffect(() => {
    if (!isAdmin && ['utv-operacao', 'utv-controle-anual', 'utv-rateio'].includes(activeTab)) {
      setActiveTab('schedules');
    } else if (isFinanceiro && !['finance-dashboard', 'finance-aprovacoes', 'finance-lancamentos', 'finance-fluxo', 'finance-cadastros', 'finance-relatorios', 'finance-gemp', 'finance-fuel', 'fuel', 'tanques', 'finance-boletos', 'finance-repasses-asaas', 'finance-clientes', 'finance-whatsapp', 'manutencoes', 'pecas-indicadores', 'portal-interno', 'finance-schedules', 'clients', 'boats'].includes(activeTab)) {
      setActiveTab('finance-dashboard');
    } else if (isPecasServicos && !['manutencoes', 'chamados', 'pecas-horimetros', 'pecas-indicadores', 'pecas-acessorios', 'pecas-combustivel', 'pecas-whatsapp', 'pecas-atividades', 'checklists', 'finance-schedules', 'boats', 'clients'].includes(activeTab)) {
      setActiveTab('manutencoes');
    } else if (isComercial && !['contratos', 'clients', 'boats', 'schedules', 'aviso-saida', 'portal-interno'].includes(activeTab)) {
      setActiveTab('contratos');
    }
  }, [effectiveRole, activeTab, isAdmin]);

  const allowedTabIds = new Set(menuGroups.flatMap(g => g.items.map(i => i.id)));
  const isFinanceSection = activeTab.startsWith('finance-') && activeTab !== 'finance-schedules';
  const isReservasSection = ['schedules', 'marina-agendamentos', 'finance-schedules', 'reports', 'aviso-saida'].includes(activeTab);

  const financeQuickTabs = ([
    { id: 'finance-dashboard' as TabType, label: 'Resumo' },
    { id: 'finance-aprovacoes' as TabType, label: 'Conferência' },
    { id: 'finance-lancamentos' as TabType, label: 'Lançamentos' },
    { id: 'finance-fluxo' as TabType, label: 'Fluxo' },
    { id: 'finance-boletos' as TabType, label: 'Boletos' },
    { id: 'finance-repasses-asaas' as TabType, label: 'Repasses' },
    { id: 'finance-clientes' as TabType, label: 'Clientes' },
    { id: 'finance-relatorios' as TabType, label: 'DRE' },
    { id: 'finance-cadastros' as TabType, label: 'Cadastros' },
    { id: 'finance-whatsapp' as TabType, label: 'WhatsApp' },
  ]).filter(t => allowedTabIds.has(t.id));

  const reservasQuickTabs = ([
    { id: 'schedules' as TabType, label: 'Reservas' },
    { id: 'marina-agendamentos' as TabType, label: 'Agenda Marina' },
    { id: 'finance-schedules' as TabType, label: 'Consulta' },
    { id: 'reports' as TabType, label: 'Relatórios' },
    { id: 'aviso-saida' as TabType, label: 'Avisos' },
  ]).filter(t => allowedTabIds.has(t.id));

  const contextualQuickTabs = isFinanceSection
    ? financeQuickTabs
    : isReservasSection
    ? reservasQuickTabs
    : [];

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
    setMobileMenuSearch('');
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_KEYS.ADMIN_TOKEN);
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin_name');
    localStorage.removeItem('admin_role');
    localStorage.removeItem(STORAGE_KEYS.ADMIN_ACTIVE_TAB);
    localStorage.removeItem('marina_token');
    localStorage.removeItem('marina_active_tab');
    localStorage.removeItem('marina_data_cache');
    setIsAuthenticated(false);
    setAdminRole(null);
    setAdminName('');
    setIsAdminDbLoaded(false);
    setDbData({});
    setActiveTab('schedules');
  };

  useEffect(() => {
    const handler = () => {
      handleLogout();
    };
    const clientExpiredHandler = () => {
      localStorage.removeItem('client_token');
      localStorage.removeItem('client_data_cache');
      delete (window as any).__CLIENT_TOKEN__;
      setClientToken(null);
      setClientData(null);
    };
    window.addEventListener('auth-expired', handler);
    window.addEventListener('client-auth-expired', clientExpiredHandler);
    return () => {
      window.removeEventListener('auth-expired', handler);
      window.removeEventListener('client-auth-expired', clientExpiredHandler);
    };
  }, []);

  const isFeedbackRoute = currentPath === '/feedback' || currentPath.startsWith('/feedback');
  const isQuizRoute = currentPath === '/simulado' || currentPath.startsWith('/simulado/');
  const isAdminRoute = currentPath.startsWith('/admin') || currentPath === '/passeios' || currentPath.startsWith('/passeios-do-vale');
  const isSimuladorRoute = currentPath === '/simulador-epi';
  const isSharedChecklistRoute = currentPath.startsWith('/checklist/share/');
  const isPierTvRoute = currentPath === '/tv-pier' || currentPath.startsWith('/tv-pier');
  const isCatalogoRoute = currentPath === '/catalogo' || currentPath.startsWith('/catalogo');
  const isValidarEmbarqueRoute = currentPath === '/validar-embarque' || currentPath.startsWith('/validar-embarque') || currentPath.startsWith('/validar-ticket');
  const isClientRoute = !isAdminRoute && !isCatalogoRoute && !isFeedbackRoute && !isSimuladorRoute && !isSharedChecklistRoute && !isPierTvRoute && !isQuizRoute && !isValidarEmbarqueRoute;

  // ═══════════ VALIDADOR DE EMBARQUE PÚBLICO (/validar-embarque) ═══════════
  if (isValidarEmbarqueRoute) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-[#07080c]"><div className="w-8 h-8 border-4 border-[#B69D74] border-t-transparent rounded-full animate-spin"></div></div>}>
        <ValidarEmbarquePage />
      </Suspense>
    );
  }

  // ═══════════ CATÁLOGO DIGITAL PÚBLICO (/catalogo) ═══════════
  if (isCatalogoRoute) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-[#F8F7F4]"><div className="w-8 h-8 border-4 border-[#2D0A16] border-t-transparent rounded-full animate-spin"></div></div>}>
        <CatalogoPublicoPage />
      </Suspense>
    );
  }

  // ═══════════ SIMULADO PUBLIC PAGE (/simulado) ═══════════
  if (isQuizRoute) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-[#186b77] border-t-transparent rounded-full animate-spin"></div></div>}>
        <SimuladoPage />
      </Suspense>
    );
  }

  // ═══════════ FEEDBACK PUBLIC PAGE (/feedback) ═══════════
  if (isFeedbackRoute) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
        <FeedbackForm />
      </Suspense>
    );
  }

  // ═══════════ SHARED CHECKLIST PAGE (/checklist/share/:id) ═══════════
  if (isSharedChecklistRoute) {
    const sharedChecklistId = currentPath.split('/checklist/share/')[1] || '';
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
        <SharedChecklistPage checklistId={sharedChecklistId} />
      </Suspense>
    );
  }

  // ═══════════ RESOLUÇÃO DO SHORT MAGIC LINK (/m/:code) ═══════════
  if (currentPath.startsWith('/m/')) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-900 text-white gap-3">
        <div className="w-10 h-10 border-4 border-[#186b77] border-t-transparent rounded-full animate-spin"></div>
        <span className="text-xs text-slate-300 font-medium animate-pulse">Acessando embarcação com link seguro...</span>
      </div>
    );
  }

  // ═══════════ PORTAL DO CLIENTE (Módulo PWA) ═══════════
  if (isClientRoute) {
    return (
      <AnimatePresence mode="wait">
        {!clientToken ? (
          <motion.div
            key="client-login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="w-full min-h-screen"
          >
            <ClientLoginPage 
              onLoginSuccess={(token) => {
                persistClientSessionToken(token);
                setClientToken(token);
                // fetchClientData runs automatically in useEffect when clientToken changes
              }} 
            />
          </motion.div>
        ) : (
          <motion.div
            key="client-dashboard"
            initial={{ opacity: 0, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="w-full min-h-screen"
          >
            <Suspense fallback={
              <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-900 text-white gap-3">
                <div className="w-10 h-10 border-4 border-[#186b77] border-t-transparent rounded-full animate-spin"></div>
                <span className="text-xs text-slate-400 font-medium animate-pulse">Carregando dados da sua embarcação...</span>
              </div>
            }>
              {clientData ? (
                <ClientDashboardPage
                  client={clientData.client}
                  clientToken={clientToken}
                  boats={clientData.boats || []}
                  reservations={clientData.reservations || []}
                  transacoes={clientData.transacoes || []}
                  chamados={clientData.chamados || []}
                  manutencoes={clientData.manutencoes || []}
                  marinaDatasFechadas={clientData.marinaDatasFechadas || []}
                  onLogout={() => {
                    localStorage.removeItem('client_token');
                    localStorage.removeItem('client_data_cache');
                    delete (window as any).__CLIENT_TOKEN__;
                    setClientToken(null);
                    setClientData(null);
                  }}
                  onRefresh={(force) => fetchClientData(false, force)}
                />
              ) : (
                <div className="h-screen w-full flex items-center justify-center bg-slate-900"><div className="w-8 h-8 border-4 border-[#186b77] border-t-transparent rounded-full animate-spin"></div></div>
              )}
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  // ═══════════ PAINEL ADMINISTRATIVO (/admin) ═══════════

  if (!isAuthenticated) {
    return (
      <LoginPage 
        onLogin={(role, name, username) => {
          if (role) {
            setAdminRole(role);
            localStorage.setItem('admin_role', role);
            const roleStr = role.toLowerCase().trim();
            if (roleStr === 'financeiro') {
              setActiveTab('finance-lancamentos');
            } else if (roleStr === 'pecas_servicos') {
              setActiveTab('manutencoes');
            } else if (roleStr === 'comercial') {
              setActiveTab('contratos');
            } else {
              setActiveTab('dashboard');
            }
          }
          if (name) {
            setAdminName(name);
            localStorage.setItem('admin_name', name);
          }
          if (username) { setAdminUsername(username); localStorage.setItem('admin_username', username); }
          setIsAuthenticated(true);
        }} 
      />
    );
  }

  if (isPierTvRoute) {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-900"><div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div></div>}>
        <PierTvDisplay />
      </Suspense>
    );
  }

  if (isRoleLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (currentPath === '/simulador-epi') {
    return (
      <Suspense fallback={<div className="h-screen w-full flex items-center justify-center"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
        <RetroativoPage />
      </Suspense>
    );
  }

  const normalizedRole = (adminRole || '').toLowerCase().trim();

  if (normalizedRole === 'marina_operador') {
    return (
      <div className="h-[100dvh] w-full overflow-hidden">
        <Suspense fallback={<div className="h-screen w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div></div>}>
          <MarinaOperadorDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  if (normalizedRole === 'servicos_gerais') {
    return (
      <div className="admin-panel min-h-[100dvh] w-full">
        <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin"></div></div>}>
          <ServicosGeraisDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  if (normalizedRole === 'marina_gerente') {
    return (
      <div className="admin-panel h-[100dvh] w-full overflow-hidden">
        <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
          <MarinaDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  if (normalizedRole === 'passeios_vale') {
    return (
      <div className="admin-panel min-h-[100dvh] w-full">
        <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-teal-700 border-t-transparent rounded-full animate-spin"></div></div>}>
          <PasseiosValeDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  if (adminRole === 'comercial') {
    return (
      <div className="admin-panel h-[100dvh] w-full overflow-hidden">
        <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
          <ComercialDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  if (normalizedRole === 'financeiro') {
    return (
      <div className="admin-panel h-[100dvh] w-full overflow-hidden">
        <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-[#f6f3f0]"><div className="w-8 h-8 border-4 border-[#2b1120] border-t-transparent rounded-full animate-spin"></div></div>}>
          <FinanceiroDashboard onLogout={handleLogout} operadorNome={adminName} />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="admin-panel h-[100dvh] w-full flex flex-col md:flex-row bg-[#f8fafc] text-slate-900 font-sans overflow-hidden">
      
      {/* Mobile Top Bar (em fluxo flex, respeitando safe-area sem sobrepor conteúdo) */}
      <header className="md:hidden shrink-0 bg-white border-b border-slate-200/80 pt-[env(safe-area-inset-top)] z-30 shadow-2xs">
        <div className="h-14 px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Abrir menu de navegação"
              className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Logo className={`h-7 w-auto shrink-0 ${isPecasServicos ? 'text-[#B69D74]' : isFinanceiro ? 'text-brand-500' : 'text-[#186b77]'}`} />
            <div className="min-w-0 flex flex-col">
              <span className="text-xs font-bold text-slate-900 truncate leading-tight">
                {activeTabLabel}
              </span>
              <span className="text-[10px] font-semibold text-slate-400 truncate leading-tight">
                {isPecasServicos ? 'Vale Administradora' : isFinanceiro ? 'Financeiro' : 'Administração'}
              </span>
            </div>
          </div>

          {!isFinanceiro && !isPecasServicos && !isComercial && activeTab !== 'dashboard' && (
            <button
              type="button"
              onClick={() => handleTabChange('dashboard')}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              title="Ir para Painel Geral"
            >
              <Compass className="w-3.5 h-3.5 text-[#186b77]" />
              <span>Início</span>
            </button>
          )}
        </div>
      </header>

      {/* Barra Contextual Mobile de Sub-navegação (Financeiro & Reservas) */}
      {contextualQuickTabs.length > 1 && (
        <nav
          aria-label="Sub-navegação rápida"
          className="md:hidden shrink-0 bg-white border-b border-slate-200/80 px-2.5 py-2 overflow-x-auto hide-scrollbar flex items-center gap-1.5 z-20"
        >
          {contextualQuickTabs.map(tab => {
            const isTabActive = activeTab === tab.id;
            const isWhatsAppTab = tab.id === 'finance-whatsapp';
            const activeColors = isWhatsAppTab
              ? 'bg-[#25D366] text-white border-[#25D366] shadow-2xs'
              : isFinanceSection
              ? 'bg-brand-500 text-white border-brand-500 shadow-2xs'
              : 'bg-[#186b77] text-white border-[#186b77] shadow-2xs';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabChange(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  isTabActive
                    ? activeColors
                    : isWhatsAppTab
                      ? 'bg-[#25D366]/10 text-[#128C7E] border-[#25D366]/30 hover:bg-[#25D366]/15'
                      : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100'
                }`}
              >
                {isWhatsAppTab && <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />}
                {tab.label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Mobile Drawer Backdrop */}
      {isMobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[1px] transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation */}
      <aside className={`
        fixed md:static inset-y-0 left-0 z-50 md:z-auto
        w-[82vw] max-w-[300px] ${isSidebarOpen ? 'md:w-64' : 'md:w-20'}
        bg-white border-r border-slate-200/80 flex flex-col justify-between shadow-2xl md:shadow-none
        pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0
        transition-all duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="flex flex-col h-full overflow-hidden">
          
          {/* Logo & Header */}
          <div className="h-14 md:h-16 flex items-center justify-between px-4 border-b border-slate-100 shrink-0">
            <div className="flex items-center space-x-3 overflow-hidden">
              <Logo className={`h-8 w-auto shrink-0 ${isPecasServicos ? 'text-[#B69D74]' : isFinanceiro ? 'text-brand-500' : 'text-[#186b77]'}`} />
              {isPecasServicos && (isSidebarOpen || isMobileMenuOpen) && (
                <div className="flex flex-col overflow-hidden">
                  <span className="text-xs font-black text-slate-800 leading-tight tracking-tight uppercase truncate">
                    Vale Administradora
                  </span>
                  <span className="text-[10px] font-bold text-[#B69D74] leading-none truncate">
                    Peças & Serviços
                  </span>
                </div>
              )}
              {isFinanceiro && (isSidebarOpen || isMobileMenuOpen) && (
                <div className="flex flex-col overflow-hidden">
                  <span className="text-xs font-black text-slate-800 leading-tight tracking-tight uppercase truncate">
                    Painel Financeiro
                  </span>
                  <span className="text-[10px] font-bold text-brand-600 leading-none truncate">
                    Gestão Integrada
                  </span>
                </div>
              )}
              {!isPecasServicos && !isFinanceiro && isMobileMenuOpen && (
                <div className="flex flex-col overflow-hidden md:hidden">
                  <span className="text-xs font-black text-slate-800 leading-tight tracking-tight uppercase truncate">
                    Vila Náutica
                  </span>
                  <span className="text-[10px] font-bold text-[#186b77] leading-none truncate">
                    Menu Administrativo
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-label="Fechar menu"
              className="md:hidden w-9 h-9 rounded-lg flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="hidden md:flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-colors"
            >
              {isSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>

          {/* Busca rápida no Menu Mobile */}
          {isMobileMenuOpen && (
            <div className="md:hidden px-3 pt-2.5 pb-1 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={mobileMenuSearch}
                  onChange={e => setMobileMenuSearch(e.target.value)}
                  placeholder="Buscar tela ou módulo..."
                  className="w-full pl-8 pr-7 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#186b77]"
                />
                {mobileMenuSearch && (
                  <button
                    type="button"
                    onClick={() => setMobileMenuSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Limpar busca do menu"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Navigation Links */}
          <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3">
            {menuGroups.map((group, idx) => {
              const qMenu = mobileMenuSearch.trim().toLowerCase();
              const visibleItems = qMenu && isMobileMenuOpen
                ? group.items.filter(item =>
                    item.label.toLowerCase().includes(qMenu) ||
                    group.group.toLowerCase().includes(qMenu)
                  )
                : group.items;
              if (visibleItems.length === 0) return null;

              const isCollapsed = qMenu && isMobileMenuOpen ? false : Boolean(collapsedGroups[group.group]);
              const hasActiveItem = visibleItems.some(i => i.id === activeTab);
              const showExpanded = isSidebarOpen || isMobileMenuOpen;

              return (
                <div key={idx} className="space-y-1">
                  {showExpanded ? (
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse(group.group)}
                      className="w-full flex items-center justify-between px-2.5 py-2 md:py-1.5 rounded-lg text-[10px] uppercase font-black tracking-wider text-slate-400 hover:text-slate-700 hover:bg-slate-100/70 transition-all cursor-pointer select-none group"
                      title={isCollapsed ? `Expandir ${group.group}` : `Recolher ${group.group}`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        {group.group}
                        {hasActiveItem && isCollapsed && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#186b77]" />
                        )}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition-transform duration-200 shrink-0 ${isCollapsed ? '-rotate-90' : 'rotate-0'}`} />
                    </button>
                  ) : (
                    <div className="my-2 border-t border-slate-100" />
                  )}

                  {(!isCollapsed || !showExpanded) && (
                    <div className="space-y-1">
                      {visibleItems.map((item: any) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        const isWhatsApp = Boolean(item.isWhatsApp);

                        return (
                          <button
                            key={item.id}
                            onClick={() => handleTabChange(item.id)}
                            title={!showExpanded ? item.label : undefined}
                            className={`
                              w-full flex items-center px-3 py-2.5 md:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer relative
                              ${isWhatsApp
                                ? (isActive
                                    ? 'bg-[#25D366] text-white shadow-xs'
                                    : 'text-[#128C7E] hover:bg-[#25D366]/10 hover:text-[#075E54]')
                                : isActive 
                                  ? (isFinanceiro || activeTab.startsWith('finance-') ? 'bg-brand-500 text-white shadow-xs' : 'bg-[#186b77] text-white shadow-xs') 
                                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'}
                            `}
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${showExpanded ? 'mr-3' : 'mx-auto'} ${isActive ? 'text-white' : isWhatsApp ? 'text-[#25D366]' : 'text-slate-400'}`} />
                            {showExpanded && <span className="truncate flex-1 text-left">{item.label}</span>}
                            {showExpanded && item.badge !== undefined && (
                              <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : item.badgeVariant === 'danger'
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : 'bg-amber-100 text-amber-800 border border-amber-200'
                              }`}>
                                {item.badge}
                              </span>
                            )}
                            {!showExpanded && item.badge !== undefined && (
                              <span className={`absolute top-1.5 right-2.5 w-2 h-2 rounded-full ring-2 ring-white ${
                                item.badgeVariant === 'danger' ? 'bg-rose-500' : 'bg-amber-500'
                              }`} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* User & Logout Footer */}
          <div className="p-3 border-t border-slate-100 shrink-0">
            <button
              onClick={handleLogout}
              className="w-full flex items-center px-3 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 shrink-0 ${(isSidebarOpen || isMobileMenuOpen) ? 'mr-3' : 'mx-auto'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              {(isSidebarOpen || isMobileMenuOpen) && <span>Sair</span>}
            </button>
          </div>

        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col relative overflow-hidden">
        <div className={`flex-1 min-w-0 min-h-0 w-full relative ${isFullWidthPage ? 'h-full overflow-hidden' : 'overflow-y-auto subtle-scrollbar'}`}>
          <div className={isFullWidthPage ? 'w-full h-full min-w-0' : 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3.5 sm:py-6 w-full pb-6 sm:pb-14 overflow-x-clip'}>
            <ErrorBoundary>
              <Suspense fallback={<div className="h-full w-full min-h-[400px] flex items-center justify-center"><div className="w-8 h-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin"></div></div>}>
                {activeTab === 'dashboard' && adminRole !== 'financeiro' && adminRole !== 'pecas_servicos' && <Dashboard onNavigate={handleTabChange} />}
                {activeTab === 'schedules' && <SchedulesPage />}
                {activeTab === 'marina-agendamentos' && <MarinaAgendamentosView />}
                {activeTab === 'finance-schedules' && <FinanceSchedulesPage />}
                {activeTab === 'whatsapp' && <WhatsAppPage />}
                {activeTab === 'atendimento-whatsapp' && isAdmin && <WhatsAppAtendimentoPage />}
                {activeTab === 'notificacoes-robot' && <NotificationsRobotPage />}
                {activeTab === 'checklists' && <AdminChecklistsWrapper />}
                {(activeTab === 'fuel' || activeTab === 'finance-fuel') && <AdminFuelWrapper />}
                {activeTab === 'tanques' && <MarinaTanksView operadorNome={adminName} />}
                {activeTab === 'reports' && <SchedulesReportPage />}
                {activeTab === 'clients' && <ClientPage />}
                {activeTab === 'boats' && <BoatPage />}
                {activeTab === 'contratos' && <ContractGeneratorPage />}
                {activeTab === 'sound' && <SoundControlsPage />}
                {activeTab === 'chamados' && <ChamadosPage onNavigateToOS={() => setActiveTab('manutencoes')} />}
                {activeTab === 'manutencoes' && (
                  <PecasServicosPage
                    initialOSId={pendingOpenOSId}
                    onConsumeInitialOS={() => setPendingOpenOSId(null)}
                    onNavigateToIndicadores={() => setActiveTab('pecas-indicadores')}
                  />
                )}
                {activeTab === 'pecas-indicadores' && (
                  <PecasIndicadoresPage
                    onNavigateToOS={(osId) => {
                      if (osId) setPendingOpenOSId(osId);
                      setActiveTab('manutencoes');
                    }}
                  />
                )}
                {activeTab === 'pecas-horimetros' && (
                  <PecasHorimetrosPage
                    onNavigateToOS={(osId) => {
                      if (osId) setPendingOpenOSId(osId);
                      setActiveTab('manutencoes');
                    }}
                  />
                )}
                {activeTab === 'pecas-acessorios' && <PecasAcessoriosPage />}
                {activeTab === 'pecas-combustivel' && <PecasCombustivelPage />}
                {activeTab === 'pecas-whatsapp' && <PecasWhatsAppPage />}
                {activeTab === 'pecas-atividades' && <PecasAtividadesPage />}
                {activeTab === 'finance-dashboard' && (
                  <FinanceDashboardPage onOpenConferencia={() => handleTabChange('finance-aprovacoes')} />
                )}
                {activeTab === 'finance-aprovacoes' && (
                  <FinanceConferenciaPage operadorNome={adminName} />
                )}
                {activeTab === 'finance-lancamentos' && <FinanceLancamentos />}
                {activeTab === 'finance-fluxo' && <FinanceFluxoCaixa />}
                {activeTab === 'finance-cadastros' && <FinanceCadastroConfigs />}
                {activeTab === 'finance-gemp' && <FinanceGempMigrationPage />}
                {activeTab === 'finance-relatorios' && <FinanceRelatorios />}
                {activeTab === 'finance-boletos' && <BoletosPage />}
                {activeTab === 'finance-repasses-asaas' && <FinanceRepassesAsaas operadorNome={adminName} />}
                {activeTab === 'finance-clientes' && <FinanceClientesPage />}
                {activeTab === 'finance-whatsapp' && <FinanceWhatsAppPage />}
                {activeTab === 'users' && <UsersPage />}
                {activeTab === 'feedback' && <FeedbackAdmin />}
                {activeTab === 'integrations' && <IntegrationsPage onNavigate={handleTabChange} />}
                {activeTab === 'mcp-manager' && <McpAdminPage />}
                {activeTab === 'portal-interno' && <PortalInterno />}
                {activeTab === 'aviso-saida' && <AvisosSaidaPage />}
                {activeTab === 'dp-dashboard' && <DPPage />}
                {activeTab === 'controle-folgas' && <ControleFolgasPage />}
                {activeTab === 'controle-epi' && <ControleEpiPage />}
                {activeTab === 'controle-atividades' && <ControleAtividadesPage />}
                {activeTab === 'audit-logs' && <AuditLogsPage logs={registrosAtividadesDB.getAll() || []} boats={boatDB.getAll() || []} />}
                {activeTab === 'utv-operacao' && isAdmin && <UtvPage initialTab="operacao" />}
                {activeTab === 'utv-controle-anual' && isAdmin && <UtvPage initialTab="controle-anual" />}
                {activeTab === 'utv-rateio' && isAdmin && <UtvPage initialTab="rateio" />}
                {activeTab === 'comercial-hub' && <ComercialDashboard embedded onLogout={handleLogout} operadorNome={adminName} />}
                {activeTab === 'marina-hub' && <MarinaDashboard embedded onLogout={handleLogout} operadorNome={adminName} />}
                {activeTab === 'passeios-vale' && isAdmin && <PasseiosValeDashboard embedded operadorNome={adminName} />}
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>
      </main>

      {/* Bottom Navigation Bar Mobile (em fluxo flex, sem sobrepor conteúdo) */}
      {isAdmin && !['marina-hub', 'comercial-hub', 'passeios-vale'].includes(activeTab) && (
        <nav
          aria-label="Navegação principal mobile"
          className="md:hidden shrink-0 bg-white border-t border-slate-200/90 safe-area-bottom z-30"
        >
          <div className="grid grid-cols-5 h-14">
            <button
              type="button"
              onClick={() => handleTabChange('dashboard')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                activeTab === 'dashboard' ? 'text-[#186b77]' : 'text-slate-500'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>Início</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('schedules')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                isReservasSection ? 'text-[#186b77]' : 'text-slate-500'
              }`}
            >
              <CalendarIcon className="w-4 h-4" />
              <span>Reservas</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('finance-lancamentos')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                isFinanceSection ? 'text-brand-600' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-4 h-4" />
              <span>Financeiro</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('clients')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                activeTab === 'clients' ? 'text-[#186b77]' : 'text-slate-500'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Clientes</span>
            </button>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                isMobileMenuOpen ? 'text-[#186b77]' : 'text-slate-500'
              }`}
            >
              <Menu className="w-4 h-4" />
              <span>Menu</span>
            </button>
          </div>
        </nav>
      )}

    </div>
  );
}
