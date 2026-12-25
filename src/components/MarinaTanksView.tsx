import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { io } from 'socket.io-client';
import {
  Droplets,
  Loader2,
  Save,
  AlertTriangle,
  CheckCircle2,
  Truck,
  ArrowUpRight,
  ArrowDownRight,
  X,
  Search,
  RefreshCw,
  Package,
  ShieldCheck,
  ChevronRight,
  ChevronLeft,
  Printer,
  Trash2,
  SlidersHorizontal,
  Calendar,
  Sunrise,
  Sunset,
  Activity,
  AlertOctagon,
  TrendingDown,
  BarChart3,
  Eye,
  RotateCcw,
  Download,
  FileSpreadsheet,
  ChevronDown,
} from 'lucide-react';
import {
  FuelInventory,
  FuelHistoryEntry,
  getFuelAuthToken,
  getFuelInventory,
  getFuelHistory,
  saveFuelHistory,
  appendFuelMovementApi,
  getEstoqueTotalLitros,
} from '../utils/fuelInventory';
import {
  DailyFuelReconciliationResult,
  FuelDayMovement,
  FuelSalesCrossCheck,
  computeDailyFuelReconciliation,
  computeReadingTotals,
  getBrasiliaDateYMD,
  roundFuel2,
} from '../utils/fuelReconciliation';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  useConfirm,
} from './ui';

interface MarinaTanksViewProps {
  operadorNome?: string;
  showToast?: (message: string, type: 'info' | 'success' | 'warning') => void;
}

type TanksTab = 'conferencia' | 'auditoria' | 'estoque';

function getAuthToken(): string | null {
  return getFuelAuthToken() || null;
}

function shiftDateYMD(ymd: string, deltaDays: number): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return getBrasiliaDateYMD();
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays, 12, 0, 0));
  return d.toISOString().slice(0, 10);
}

function formatDateBR(ymd?: string | null): string {
  if (!ymd) return '-';
  const clean = String(ymd).slice(0, 10);
  const p = clean.split('-');
  if (p.length !== 3) return clean;
  return `${p[2]}/${p[1]}/${p[0]}`;
}

function formatMoneyBR(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getLocalProvavelLabel(loc?: string): string {
  switch (loc) {
    case 'tanque_principal':
      return 'Tanque Principal';
    case 'galoes_pier':
      return 'Galões no Píer';
    case 'transferencia_nao_registrada':
      return 'Transferência Tanque → Píer não registrada';
    case 'ambos':
      return 'Tanque Principal e Galões do Píer';
    default:
      return 'Sem divergência relevante';
  }
}

function getClassificacaoBadge(classif?: string): { label: string; cls: string } {
  switch (classif) {
    case 'ok':
      return {
        label: 'Conferido OK',
        cls: 'bg-emerald-50/80 text-emerald-700 border-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35',
      };
    case 'sobra':
      return {
        label: 'Sobra Física',
        cls: 'bg-muted text-foreground border-border',
      };
    case 'atencao':
      return {
        label: 'Atenção / Divergência',
        cls: 'bg-amber-50/80 text-amber-800 border-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35',
      };
    case 'perda_critica':
      return {
        label: 'Perda Crítica',
        cls: 'bg-rose-50/80 text-rose-700 border-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/35',
      };
    case 'em_aberto':
      return {
        label: 'Dia em Aberto',
        cls: 'bg-muted text-foreground border-border',
      };
    default:
      return {
        label: 'Aguardando Abertura',
        cls: 'bg-muted text-muted-foreground border-border',
      };
  }
}

export default function MarinaTanksView({ operadorNome, showToast }: MarinaTanksViewProps) {
  const { confirm, ConfirmDialogElement } = useConfirm();
  const [activeTab, setActiveTab] = useState<TanksTab>('conferencia');
  const [inventory, setInventory] = useState<FuelInventory>(getFuelInventory);
  const [history, setHistory] = useState<FuelHistoryEntry[]>(getFuelHistory);

  // Conferência Diária state
  const todayYmd = getBrasiliaDateYMD();
  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
  const [dailyLoading, setDailyLoading] = useState<boolean>(true);
  const [dailyConference, setDailyConference] = useState<any>(null);
  const [previousClosure, setPreviousClosure] = useState<any>(null);
  const [dailyMovements, setDailyMovements] = useState<FuelDayMovement[]>([]);
  const [salesCrossCheck, setSalesCrossCheck] = useState<FuelSalesCrossCheck>({
    totalLitrosFaturados: 0,
    qtdRegistros: 0,
    registros: [],
  });
  const [precoMedioLitro, setPrecoMedioLitro] = useState<number>(10.5);
  const [serverReconciliacao, setServerReconciliacao] = useState<DailyFuelReconciliationResult | null>(null);

  // Relatório de Perdas state
  const defaultReportStart = useMemo(() => shiftDateYMD(getBrasiliaDateYMD(), -29), []);
  const [reportStartDate, setReportStartDate] = useState<string>(defaultReportStart);
  const [reportEndDate, setReportEndDate] = useState<string>(todayYmd);
  const [reportLoading, setReportLoading] = useState<boolean>(false);
  const [reportData, setReportData] = useState<{ resumo: any; itens: any[] } | null>(null);

  // Modals state
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [advancedModalOpen, setAdvancedModalOpen] = useState(false);

  // Form states - Compra
  const [purchaseDestino, setPurchaseDestino] = useState<'tanque_principal' | 'galoes_pier'>('tanque_principal');
  const [purchaseLitros, setPurchaseLitros] = useState('');
  const [purchaseGaloes, setPurchaseGaloes] = useState('');
  const [purchaseNotaFiscal, setPurchaseNotaFiscal] = useState('');
  const [purchaseFornecedor, setPurchaseFornecedor] = useState('');
  const [purchaseValorTotal, setPurchaseValorTotal] = useState('');

  // Form states - Transferência (Encher Galões)
  const [transferMode, setTransferMode] = useState<'galoes' | 'litros'>('galoes');
  const [transferGaloes, setTransferGaloes] = useState('2');
  const [transferLitros, setTransferLitros] = useState('40');
  const [transferObservacao, setTransferObservacao] = useState('');

  // Form states - Abertura do Dia
  const [openTanqueLitros, setOpenTanqueLitros] = useState('');
  const [openGaloesCheios, setOpenGaloesCheios] = useState('');
  const [openGalaoParcial, setOpenGalaoParcial] = useState('0');
  const [openObservacao, setOpenObservacao] = useState('');
  const [openSyncStock, setOpenSyncStock] = useState(true);

  // Form states - Fechamento do Dia
  const [closeTanqueLitros, setCloseTanqueLitros] = useState('');
  const [closeGaloesCheios, setCloseGaloesCheios] = useState('');
  const [closeGalaoParcial, setCloseGalaoParcial] = useState('0');
  const [closeTolerancia, setCloseTolerancia] = useState('2');
  const [closeObservacao, setCloseObservacao] = useState('');
  const [closeSyncStock, setCloseSyncStock] = useState(true);

  // Form states - Controle Avançado (Ajuste Manual pelo Gerente)
  const [adjTanqueLitros, setAdjTanqueLitros] = useState('');
  const [adjTanqueCapacidadeMaxima, setAdjTanqueCapacidadeMaxima] = useState('');
  const [adjAlertaMinimoTanque, setAdjAlertaMinimoTanque] = useState('');
  const [adjGaloesPierQuantidade, setAdjGaloesPierQuantidade] = useState('');
  const [adjGaloesCapacidadeLitros, setAdjGaloesCapacidadeLitros] = useState('');
  const [adjGalaoParcialLitros, setAdjGalaoParcialLitros] = useState('');
  const [adjMotivo, setAdjMotivo] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('todos');
  const [historyPeriodPreset, setHistoryPeriodPreset] = useState<'all' | 'last_purchase' | 'today' | '7days' | '30days' | 'this_month' | 'last_month' | 'custom'>('all');
  const [historyStartDate, setHistoryStartDate] = useState<string>('');
  const [historyEndDate, setHistoryEndDate] = useState<string>('');
  const [historyDesdeIso, setHistoryDesdeIso] = useState<string>('');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportKind, setExportKind] = useState<'tanques' | 'consolidado' | 'pdf'>('tanques');
  const [exportPeriodMode, setExportPeriodMode] = useState<'last_purchase' | 'purchase' | 'single_day' | 'range' | 'today' | 'yesterday' | '7days' | '30days' | 'this_month' | 'last_month' | 'all'>('last_purchase');
  const [exportSingleDate, setExportSingleDate] = useState<string>(todayYmd);
  const [exportStartDate, setExportStartDate] = useState<string>(shiftDateYMD(todayYmd, -6));
  const [exportEndDate, setExportEndDate] = useState<string>(todayYmd);
  const [exportStartTime, setExportStartTime] = useState<string>('');
  const [exportSelectedPurchaseId, setExportSelectedPurchaseId] = useState<string>('');
  const [exportTypeFilter, setExportTypeFilter] = useState<string>('todos');

  const fetchInventory = useCallback(() => {
    const token = getAuthToken();
    fetch('/api/fuel/inventory', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data && typeof data === 'object' && !data.error) {
          const merged: FuelInventory = {
            tanquePrincipalLitros: Number(data.tanquePrincipalLitros ?? 0),
            tanqueCapacidadeMaxima: Number(data.tanqueCapacidadeMaxima || 1000),
            alertaMinimoTanque: Number(data.alertaMinimoTanque || 200),
            galoesPierQuantidade: Number(data.galoesPierQuantidade ?? 0),
            galoesCapacidadeLitros: Number(data.galoesCapacidadeLitros || 20),
            galaoParcialLitros: Number(data.galaoParcialLitros ?? 0),
            ultimaAtualizacao: data.ultimaAtualizacao || new Date().toLocaleDateString('pt-BR'),
          };
          localStorage.setItem('marina_fuel_inventory', JSON.stringify(merged));
          setInventory(merged);
        }
      })
      .catch(() => {});
  }, []);

  const fetchHistory = useCallback((startYmd?: string, endYmd?: string) => {
    const token = getAuthToken();
    const params = new URLSearchParams();
    if (startYmd) params.set('dataInicio', startYmd);
    if (endYmd) params.set('dataFim', endYmd);
    params.set('limit', '10000');
    fetch(`/api/fuel/history?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (Array.isArray(data)) {
          setHistory(data);
          if (!startYmd && !endYmd) {
            localStorage.setItem('marina_fuel_history', JSON.stringify(data));
          }
        }
      })
      .catch(() => {});
  }, []);

  const fetchDailyConference = useCallback(async (dateYmd: string) => {
    const token = getAuthToken();
    if (!token) {
      setDailyLoading(false);
      return;
    }
    setDailyLoading(true);
    try {
      const res = await fetch(`/api/fuel/conferencia-diaria?data=${encodeURIComponent(dateYmd)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.inventory) {
          setInventory(json.inventory);
          localStorage.setItem('marina_fuel_inventory', JSON.stringify(json.inventory));
        }
        setDailyConference(json?.conference || null);
        setPreviousClosure(json?.previousClosure || null);
        setDailyMovements(Array.isArray(json?.movements) ? json.movements : []);
        setSalesCrossCheck(
          json?.salesCrossCheck || { totalLitrosFaturados: 0, qtdRegistros: 0, registros: [] }
        );
        if (typeof json?.precoMedioLitro === 'number') setPrecoMedioLitro(json.precoMedioLitro);
        setServerReconciliacao(json?.reconciliacao || null);
      }
    } catch (err) {
      console.error('Erro ao carregar conferência diária:', err);
    } finally {
      setDailyLoading(false);
    }
  }, []);

  const fetchAuditReport = useCallback(async (startYmd: string, endYmd: string) => {
    const token = getAuthToken();
    if (!token) return;
    setReportLoading(true);
    try {
      const params = new URLSearchParams({ dataInicio: startYmd, dataFim: endYmd });
      const res = await fetch(`/api/fuel/conferencia-diaria/relatorio?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setReportData({
          resumo: json?.resumo || {},
          itens: Array.isArray(json?.itens) ? json.itens : [],
        });
      }
    } catch (err) {
      console.error('Erro ao carregar relatório de perdas:', err);
    } finally {
      setReportLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInventory();
    fetchHistory();
  }, [fetchInventory, fetchHistory]);

  useEffect(() => {
    fetchDailyConference(selectedDate);
  }, [selectedDate, fetchDailyConference]);

  useEffect(() => {
    fetchAuditReport(reportStartDate, reportEndDate);
  }, [reportStartDate, reportEndDate, fetchAuditReport]);

  useEffect(() => {
    const handleLocalUpdate = (e: any) => {
      if (e.detail) {
        setInventory(e.detail);
      }
      fetchHistory();
      fetchDailyConference(selectedDate);
    };
    window.addEventListener('marina_fuel_inventory_updated', handleLocalUpdate);

    let socket: any = null;
    try {
      const token = getAuthToken();
      socket = io(window.location.origin, {
        path: '/socket.io',
        auth: { token: token || undefined },
        transports: ['polling', 'websocket'],
        reconnection: true,
      });
      socket.on('fuel_inventory_updated', (novoEstoque: any) => {
        if (novoEstoque) {
          setInventory(novoEstoque);
          localStorage.setItem('marina_fuel_inventory', JSON.stringify(novoEstoque));
        }
        fetchHistory();
        fetchDailyConference(selectedDate);
      });
      socket.on('fuel_conference_updated', () => {
        fetchDailyConference(selectedDate);
        fetchAuditReport(reportStartDate, reportEndDate);
      });
    } catch (err) {
      console.warn('Erro ao conectar socket em MarinaTanksView:', err);
    }

    return () => {
      window.removeEventListener('marina_fuel_inventory_updated', handleLocalUpdate);
      if (socket) socket.disconnect();
    };
  }, [selectedDate, reportStartDate, reportEndDate, fetchHistory, fetchDailyConference, fetchAuditReport]);

  const galoesCapacidade = Number(inventory?.galoesCapacidadeLitros || 20);
  const tanquePrincipalLitros = Number(inventory?.tanquePrincipalLitros ?? 0);
  const tanqueCapacidadeMaxima = Number(inventory?.tanqueCapacidadeMaxima || 1000);
  const alertaMinimoTanque = Number(inventory?.alertaMinimoTanque || 200);
  const galoesPierQuantidade = Number(inventory?.galoesPierQuantidade ?? 0);
  const galaoParcialLitros = Number(inventory?.galaoParcialLitros ?? 0);

  const totalEstoqueLitros = getEstoqueTotalLitros(inventory);
  const pctTanque = Math.min(100, Math.round((tanquePrincipalLitros / tanqueCapacidadeMaxima) * 100));
  const isTanqueLow = tanquePrincipalLitros <= alertaMinimoTanque;
  const litrosGaloesPier = roundFuel2(galoesPierQuantidade * galoesCapacidade + galaoParcialLitros);

  const reconciliacao: DailyFuelReconciliationResult = useMemo(() => {
    if (serverReconciliacao) return serverReconciliacao;
    return computeDailyFuelReconciliation({
      data: selectedDate,
      galoesCapacidade,
      precoMedioLitro,
      movements: dailyMovements,
      salesCrossCheck,
    });
  }, [serverReconciliacao, selectedDate, galoesCapacidade, precoMedioLitro, dailyMovements, salesCrossCheck]);

  // Live preview for Opening Modal
  const openingPreview = useMemo(() => {
    const reading = computeReadingTotals(
      {
        tanqueLitros: Number(openTanqueLitros || 0),
        galoesCheios: Number(openGaloesCheios || 0),
        galaoParcialLitros: Number(openGalaoParcial || 0),
      },
      galoesCapacidade
    );
    const prevTotal =
      previousClosure && previousClosure.fechamentoTotalLitros !== null
        ? Number(previousClosure.fechamentoTotalLitros)
        : null;
    const prevTanque =
      previousClosure && previousClosure.fechamentoTanqueLitros !== null
        ? Number(previousClosure.fechamentoTanqueLitros)
        : null;
    const prevPier =
      previousClosure && previousClosure.fechamentoPierLitros !== null
        ? Number(previousClosure.fechamentoPierLitros)
        : null;

    return {
      reading,
      hasPrev: prevTotal !== null,
      diffTotal: prevTotal !== null ? roundFuel2(reading.totalLitros - prevTotal) : 0,
      diffTanque: prevTanque !== null ? roundFuel2(reading.tanqueLitros - prevTanque) : 0,
      diffPier: prevPier !== null ? roundFuel2(reading.pierLitros - prevPier) : 0,
      prevTotal,
    };
  }, [openTanqueLitros, openGaloesCheios, openGalaoParcial, galoesCapacidade, previousClosure]);

  // Live preview for Closure Modal using shared intelligence engine
  const closurePreview = useMemo(() => {
    const aberturaInput =
      reconciliacao.abertura || {
        tanqueLitros: tanquePrincipalLitros,
        galoesCheios: galoesPierQuantidade,
        galaoParcialLitros,
      };
    const fechamentoInput = {
      tanqueLitros: Number(closeTanqueLitros || 0),
      galoesCheios: Number(closeGaloesCheios || 0),
      galaoParcialLitros: Number(closeGalaoParcial || 0),
    };
    return computeDailyFuelReconciliation({
      data: selectedDate,
      galoesCapacidade,
      precoMedioLitro,
      toleranciaLitros: Number(closeTolerancia || 2),
      abertura: aberturaInput,
      fechamento: fechamentoInput,
      fechamentoAnterior: reconciliacao.fechamentoAnterior,
      movements: dailyMovements,
      salesCrossCheck,
    });
  }, [
    reconciliacao.abertura,
    reconciliacao.fechamentoAnterior,
    tanquePrincipalLitros,
    galoesPierQuantidade,
    galaoParcialLitros,
    closeTanqueLitros,
    closeGaloesCheios,
    closeGalaoParcial,
    closeTolerancia,
    selectedDate,
    galoesCapacidade,
    precoMedioLitro,
    dailyMovements,
    salesCrossCheck,
  ]);

  // Open Modals with smart defaults
  const handleOpenOpeningModal = () => {
    if (dailyConference && dailyConference.aberturaTanqueLitros !== null) {
      setOpenTanqueLitros(String(dailyConference.aberturaTanqueLitros));
      setOpenGaloesCheios(String(dailyConference.aberturaGaloesCheios ?? 0));
      setOpenGalaoParcial(String(dailyConference.aberturaGalaoParcialLitros ?? 0));
      setOpenObservacao(dailyConference.aberturaObservacao || '');
    } else if (previousClosure && previousClosure.fechamentoTanqueLitros !== null) {
      setOpenTanqueLitros(String(previousClosure.fechamentoTanqueLitros));
      setOpenGaloesCheios(String(previousClosure.fechamentoGaloesCheios ?? 0));
      setOpenGalaoParcial(String(previousClosure.fechamentoGalaoParcialLitros ?? 0));
      setOpenObservacao('');
    } else {
      setOpenTanqueLitros(String(tanquePrincipalLitros));
      setOpenGaloesCheios(String(galoesPierQuantidade));
      setOpenGalaoParcial(String(galaoParcialLitros));
      setOpenObservacao('');
    }
    setOpenSyncStock(selectedDate === todayYmd);
    setOpeningModalOpen(true);
  };

  const handleOpenClosureModal = () => {
    if (dailyConference && dailyConference.fechamentoTanqueLitros !== null) {
      setCloseTanqueLitros(String(dailyConference.fechamentoTanqueLitros));
      setCloseGaloesCheios(String(dailyConference.fechamentoGaloesCheios ?? 0));
      setCloseGalaoParcial(String(dailyConference.fechamentoGalaoParcialLitros ?? 0));
      setCloseObservacao(dailyConference.fechamentoObservacao || '');
      setCloseTolerancia(String(dailyConference.toleranciaLitros ?? 2));
    } else if (selectedDate === todayYmd) {
      setCloseTanqueLitros(String(tanquePrincipalLitros));
      setCloseGaloesCheios(String(galoesPierQuantidade));
      setCloseGalaoParcial(String(galaoParcialLitros));
      setCloseObservacao('');
      setCloseTolerancia(String(reconciliacao.toleranciaLitros || 2));
    } else if (reconciliacao.esperado) {
      const galCheiosEsp = Math.max(0, Math.floor(reconciliacao.esperado.pierLitros / galoesCapacidade));
      const parcialEsp = Math.max(0, roundFuel2(reconciliacao.esperado.pierLitros - galCheiosEsp * galoesCapacidade));
      setCloseTanqueLitros(String(Math.max(0, reconciliacao.esperado.tanqueLitros)));
      setCloseGaloesCheios(String(galCheiosEsp));
      setCloseGalaoParcial(String(parcialEsp));
      setCloseObservacao('');
      setCloseTolerancia(String(reconciliacao.toleranciaLitros || 2));
    }
    setCloseSyncStock(selectedDate === todayYmd);
    setClosureModalOpen(true);
  };

  const handleSubmitOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    const tL = Number(openTanqueLitros);
    const gC = Number(openGaloesCheios);
    const gP = Number(openGalaoParcial || 0);
    if (isNaN(tL) || tL < 0 || isNaN(gC) || gC < 0 || isNaN(gP) || gP < 0) {
      toast.warning('Informe quantidades válidas (maiores ou iguais a zero) para a abertura.');
      return;
    }

    const token = getAuthToken();
    if (!token) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/fuel/conferencia-diaria/abertura', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          data: selectedDate,
          tanqueLitros: tL,
          galoesCheios: gC,
          galaoParcialLitros: gP,
          observacao: openObservacao.trim() || null,
          sincronizarEstoque: openSyncStock,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Falha ao salvar abertura.');

      if (json?.inventory) {
        setInventory(json.inventory);
        localStorage.setItem('marina_fuel_inventory', JSON.stringify(json.inventory));
      }
      setDailyConference(json?.conference || null);
      setPreviousClosure(json?.previousClosure || null);
      setDailyMovements(json?.movements || []);
      setSalesCrossCheck(json?.salesCrossCheck || { totalLitrosFaturados: 0, qtdRegistros: 0, registros: [] });
      setServerReconciliacao(json?.reconciliacao || null);

      fetchHistory();
      fetchAuditReport(reportStartDate, reportEndDate);
      setOpeningModalOpen(false);
      if (showToast) {
        const qb = json?.reconciliacao?.quebraNoturna;
        if (qb?.temDivergencia) {
          showToast(`Abertura salva! Atenção: detectada diferença noturna de ${qb.totalLitros}L.`, 'warning');
        } else {
          showToast('Abertura do dia registrada com sucesso!', 'success');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao registrar abertura do dia.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    const tL = Number(closeTanqueLitros);
    const gC = Number(closeGaloesCheios);
    const gP = Number(closeGalaoParcial || 0);
    const tol = Number(closeTolerancia || 2);
    if (isNaN(tL) || tL < 0 || isNaN(gC) || gC < 0 || isNaN(gP) || gP < 0) {
      toast.warning('Informe medições físicas válidas para o fechamento.');
      return;
    }

    const token = getAuthToken();
    if (!token) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/fuel/conferencia-diaria/fechamento', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          data: selectedDate,
          tanqueLitros: tL,
          galoesCheios: gC,
          galaoParcialLitros: gP,
          toleranciaLitros: tol,
          observacao: closeObservacao.trim() || null,
          sincronizarEstoque: closeSyncStock,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Falha ao salvar fechamento.');

      if (json?.inventory) {
        setInventory(json.inventory);
        localStorage.setItem('marina_fuel_inventory', JSON.stringify(json.inventory));
      }
      setDailyConference(json?.conference || null);
      setPreviousClosure(json?.previousClosure || null);
      setDailyMovements(json?.movements || []);
      setSalesCrossCheck(json?.salesCrossCheck || { totalLitrosFaturados: 0, qtdRegistros: 0, registros: [] });
      setServerReconciliacao(json?.reconciliacao || null);

      fetchHistory();
      fetchAuditReport(reportStartDate, reportEndDate);
      setClosureModalOpen(false);
      if (showToast) {
        const perda = json?.reconciliacao?.resultado?.perdaLitros || 0;
        if (perda > tol) {
          showToast(`Fechamento salvo com perda de ${perda}L localizada!`, 'warning');
        } else {
          showToast('Fechamento do dia concluído e conferido!', 'success');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao registrar fechamento do dia.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Sincronização dinâmica de galões vs litros na transferência (usando galoesCapacidade real)
  const handleGaloesChange = (val: string) => {
    setTransferGaloes(val);
    const g = Number(val);
    if (!isNaN(g) && g >= 0) {
      setTransferLitros(String(roundFuel2(g * galoesCapacidade)));
    } else {
      setTransferLitros('');
    }
  };

  const handleLitrosChange = (val: string) => {
    setTransferLitros(val);
    const l = Number(val);
    if (!isNaN(l) && l >= 0) {
      setTransferGaloes(String(Math.floor(l / galoesCapacidade)));
    } else {
      setTransferGaloes('');
    }
  };

  // 1. Registrar Compra (com validação real de capacidade + valorTotal + gravação atômica)
  const handleRegisterPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const inv = { ...inventory };
      let litrosNum = 0;
      let galoesNum = 0;

      if (purchaseDestino === 'tanque_principal') {
        litrosNum = Number(purchaseLitros);
        if (!litrosNum || litrosNum <= 0) {
          toast.warning('Informe uma quantidade válida em litros.');
          setIsSubmitting(false);
          return;
        }
        const novoVolumeTanque = roundFuel2(inv.tanquePrincipalLitros + litrosNum);
        if (novoVolumeTanque > inv.tanqueCapacidadeMaxima) {
          const confirmarExcesso = await confirm({
            title: 'Volume acima da capacidade configurada',
            description: `Atenção: ${inv.tanquePrincipalLitros}L atuais + ${litrosNum}L = ${novoVolumeTanque}L, acima da capacidade configurada (${inv.tanqueCapacidadeMaxima}L). Deseja registrar mesmo assim ajustando a capacidade ou cancelar?`,
            confirmLabel: 'Registrar e ajustar capacidade',
            cancelLabel: 'Cancelar',
          });
          if (!confirmarExcesso) {
            setIsSubmitting(false);
            return;
          }
          inv.tanqueCapacidadeMaxima = Math.ceil(novoVolumeTanque);
        }
        inv.tanquePrincipalLitros = novoVolumeTanque;
      } else {
        galoesNum = Number(purchaseGaloes);
        if (!galoesNum || galoesNum <= 0) {
          toast.warning('Informe uma quantidade válida de galões.');
          setIsSubmitting(false);
          return;
        }
        litrosNum = roundFuel2(galoesNum * inv.galoesCapacidadeLitros);
        inv.galoesPierQuantidade += galoesNum;
      }

      const valorNum = purchaseValorTotal ? Number(purchaseValorTotal) : undefined;

      await appendFuelMovementApi(
        {
          tipo: purchaseDestino === 'tanque_principal' ? 'compra_tanque' : 'compra_galoes',
          litros: litrosNum,
          galoes: galoesNum || undefined,
          fornecedor: purchaseFornecedor || 'Não informado',
          notaFiscal: purchaseNotaFiscal || 'S/N',
          valorTotal: valorNum,
          operador: operadorNome || 'Gerente',
          detalhes:
            purchaseDestino === 'tanque_principal'
              ? `Tanque Principal (+${litrosNum}L)${valorNum ? ` • ${formatMoneyBR(valorNum)}` : ''}`
              : `Galões no Píer (+${galoesNum} galões ${galoesCapacidade}L)${valorNum ? ` • ${formatMoneyBR(valorNum)}` : ''}`,
        },
        inv
      );

      setInventory(inv);
      fetchHistory();
      fetchDailyConference(selectedDate);
      setPurchaseModalOpen(false);
      setPurchaseLitros('');
      setPurchaseGaloes('');
      setPurchaseNotaFiscal('');
      setPurchaseFornecedor('');
      setPurchaseValorTotal('');

      if (showToast) showToast('Compra de combustível registrada!', 'success');
    } catch (err: any) {
      toast.error('Erro ao registrar compra no banco de dados. ' + (err.message || ''));
    } finally {
      setIsSubmitting(false);
    }
  };

  // 2. Registrar Transferência (Encher Galões sem perder restos parciais)
  const handleRegisterTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const litrosNum =
      transferMode === 'galoes'
        ? roundFuel2(Number(transferGaloes) * galoesCapacidade)
        : roundFuel2(Number(transferLitros));

    if (!litrosNum || litrosNum <= 0) {
      toast.warning('Informe uma quantidade válida de galões ou litros.');
      return;
    }

    if (litrosNum > inventory.tanquePrincipalLitros) {
      toast.warning(`Saldo insuficiente no Tanque Principal! Disponível: ${inventory.tanquePrincipalLitros}L`);
      return;
    }

    setIsSubmitting(true);

    try {
      const inv = { ...inventory };
      const cap = Number(inv.galoesCapacidadeLitros || 20);
      const totalPierAtual = roundFuel2(inv.galoesPierQuantidade * cap + inv.galaoParcialLitros);
      const novoTotalPier = roundFuel2(totalPierAtual + litrosNum);

      const galoesGerados = Math.floor(litrosNum / cap);
      inv.tanquePrincipalLitros = roundFuel2(inv.tanquePrincipalLitros - litrosNum);
      inv.galoesPierQuantidade = Math.floor(novoTotalPier / cap);
      inv.galaoParcialLitros = roundFuel2(novoTotalPier % cap);

      await appendFuelMovementApi(
        {
          tipo: 'transferencia_tanque_pier',
          litros: litrosNum,
          galoes: galoesGerados,
          operador: operadorNome || 'Gerente',
          detalhes: `Enchimento Tanque → Píer: ${litrosNum}L (${galoesGerados} galão(ões) de ${cap}L${
            litrosNum % cap > 0 ? ` + ${roundFuel2(litrosNum % cap)}L parcial` : ''
          })${transferObservacao.trim() ? ` • ${transferObservacao.trim()}` : ''}`,
        },
        inv
      );

      setInventory(inv);
      fetchHistory();
      fetchDailyConference(selectedDate);
      setTransferModalOpen(false);
      setTransferGaloes('2');
      setTransferLitros(String(2 * cap));
      setTransferObservacao('');

      if (showToast) showToast(`${litrosNum}L transferidos do Tanque para o Píer!`, 'success');
    } catch (err: any) {
      toast.error('Erro ao registrar transferência no banco de dados. ' + (err.message || ''));
    } finally {
      setIsSubmitting(false);
    }
  };

  // 4. Controle Avançado - Abertura e Salvar Ajuste Manual
  const handleOpenAdvancedModal = () => {
    setAdjTanqueLitros(String(inventory.tanquePrincipalLitros ?? 0));
    setAdjTanqueCapacidadeMaxima(String(inventory.tanqueCapacidadeMaxima ?? 1000));
    setAdjAlertaMinimoTanque(String(inventory.alertaMinimoTanque ?? 200));
    setAdjGaloesPierQuantidade(String(inventory.galoesPierQuantidade ?? 0));
    setAdjGaloesCapacidadeLitros(String(inventory.galoesCapacidadeLitros ?? 20));
    setAdjGalaoParcialLitros(String(inventory.galaoParcialLitros ?? 0));
    setAdjMotivo('Aferição física e ajuste manual de estoque');
    setAdvancedModalOpen(true);
  };

  const handleSaveAdvancedAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const novoTanque = Math.max(0, Number(adjTanqueLitros || 0));
    const novaCapTanque = Math.max(100, Number(adjTanqueCapacidadeMaxima || 1000));
    const novoAlerta = Math.max(0, Number(adjAlertaMinimoTanque || 200));
    const novosGaloes = Math.max(0, Number(adjGaloesPierQuantidade || 0));
    const novaCapGalao = Math.max(1, Number(adjGaloesCapacidadeLitros || 20));
    const novoParcial = Math.max(0, Math.min(novaCapGalao, Number(adjGalaoParcialLitros || 0)));

    const currentTotal = getEstoqueTotalLitros(inventory);
    const newTotal = roundFuel2(novoTanque + novosGaloes * novaCapGalao + novoParcial);
    const difTotal = roundFuel2(newTotal - currentTotal);

    setIsSubmitting(true);

    try {
      const updatedInv: FuelInventory = {
        tanquePrincipalLitros: novoTanque,
        tanqueCapacidadeMaxima: novaCapTanque,
        alertaMinimoTanque: novoAlerta,
        galoesPierQuantidade: novosGaloes,
        galoesCapacidadeLitros: novaCapGalao,
        galaoParcialLitros: novoParcial,
        ultimaAtualizacao: new Date().toLocaleDateString('pt-BR'),
      };

      await appendFuelMovementApi(
        {
          tipo: 'ajuste_manual',
          litros: Math.abs(difTotal),
          galoes: novosGaloes,
          diferencaLitros: difTotal,
          operador: operadorNome || 'Gerente Marina',
          detalhes: `Ajuste Gerencial (${adjMotivo || 'Aferição manual'}). Tanque: ${novoTanque}L, Píer: ${novosGaloes} galões (${roundFuel2(
            novosGaloes * novaCapGalao + novoParcial
          )}L) | Saldo: ${difTotal >= 0 ? '+' : ''}${difTotal}L`,
        },
        updatedInv
      );

      setInventory(updatedInv);
      fetchHistory();
      fetchDailyConference(selectedDate);
      setAdvancedModalOpen(false);

      if (showToast) showToast('Estoque ajustado e sincronizado no banco de dados!', 'success');
    } catch (err: any) {
      toast.error('Erro ao salvar ajuste gerencial no banco de dados. ' + (err.message || ''));
    } finally {
      setIsSubmitting(false);
    }
  };

  const purchaseEntries = useMemo(() => {
    return history
      .filter(h => h.tipo === 'compra_tanque' || h.tipo === 'compra_galoes')
      .sort((a, b) => {
        const ta = a.dataHoraIso ? Date.parse(a.dataHoraIso) : 0;
        const tb = b.dataHoraIso ? Date.parse(b.dataHoraIso) : 0;
        return tb - ta;
      });
  }, [history]);

  const lastTankPurchase = purchaseEntries[0] || null;

  const handleSelectHistoryPeriodPreset = (preset: 'all' | 'last_purchase' | 'today' | '7days' | '30days' | 'this_month' | 'last_month' | 'custom') => {
    setHistoryPeriodPreset(preset);
    if (preset === 'last_purchase' && lastTankPurchase) {
      setHistoryDesdeIso(lastTankPurchase.dataHoraIso || '');
      setHistoryStartDate(getBrasiliaDateYMD(lastTankPurchase.dataHoraIso || lastTankPurchase.dataHora));
      setHistoryEndDate(todayYmd);
      return;
    }
    setHistoryDesdeIso('');
    if (preset === 'all') {
      setHistoryStartDate('');
      setHistoryEndDate('');
    } else if (preset === 'today') {
      setHistoryStartDate(todayYmd);
      setHistoryEndDate(todayYmd);
    } else if (preset === '7days') {
      setHistoryStartDate(shiftDateYMD(todayYmd, -6));
      setHistoryEndDate(todayYmd);
    } else if (preset === '30days') {
      setHistoryStartDate(shiftDateYMD(todayYmd, -29));
      setHistoryEndDate(todayYmd);
    } else if (preset === 'this_month') {
      setHistoryStartDate(`${todayYmd.slice(0, 7)}-01`);
      setHistoryEndDate(todayYmd);
    } else if (preset === 'last_month') {
      const [yStr, mStr] = todayYmd.split('-');
      const prev = new Date(Date.UTC(Number(yStr), Number(mStr) - 2, 1, 12, 0, 0));
      const pYear = prev.getUTCFullYear();
      const pMonth = prev.getUTCMonth() + 1;
      const lastDay = new Date(Date.UTC(pYear, pMonth, 0, 12, 0, 0)).getUTCDate();
      const ym = `${pYear}-${String(pMonth).padStart(2, '0')}`;
      setHistoryStartDate(`${ym}-01`);
      setHistoryEndDate(`${ym}-${String(lastDay).padStart(2, '0')}`);
    }
  };

  // Resolve os parâmetros de período escolhidos no modal de exportação
  const resolvedExportRange = useMemo(() => {
    let dataInicio = '';
    let dataFim = '';
    let desdeIso = '';
    let ateIso = '';
    let rotuloPeriodo = 'Todo o Histórico';

    if (exportPeriodMode === 'last_purchase' && lastTankPurchase) {
      desdeIso = lastTankPurchase.dataHoraIso || '';
      dataInicio = getBrasiliaDateYMD(lastTankPurchase.dataHoraIso || lastTankPurchase.dataHora);
      dataFim = todayYmd;
      rotuloPeriodo = `Desde última compra (${lastTankPurchase.dataHora} • +${lastTankPurchase.litros}L) até agora`;
    } else if (exportPeriodMode === 'purchase') {
      const chosen = purchaseEntries.find(p => p.id === exportSelectedPurchaseId) || lastTankPurchase;
      if (chosen) {
        desdeIso = chosen.dataHoraIso || '';
        dataInicio = getBrasiliaDateYMD(chosen.dataHoraIso || chosen.dataHora);
        dataFim = todayYmd;
        rotuloPeriodo = `Desde compra de ${chosen.dataHora} (+${chosen.litros}L) até agora`;
      }
    } else if (exportPeriodMode === 'single_day') {
      dataInicio = exportSingleDate || todayYmd;
      dataFim = exportSingleDate || todayYmd;
      rotuloPeriodo = `Dia ${formatDateBR(dataInicio)}`;
    } else if (exportPeriodMode === 'range') {
      dataInicio = exportStartDate;
      dataFim = exportEndDate;
      if (exportStartDate && exportStartTime) {
        // Horário de Brasília = UTC-03:00
        desdeIso = `${exportStartDate}T${exportStartTime}:00-03:00`;
      }
      rotuloPeriodo = dataInicio && dataFim
        ? `${formatDateBR(dataInicio)}${exportStartTime ? ` ${exportStartTime}` : ''} até ${formatDateBR(dataFim)}`
        : dataInicio
        ? `A partir de ${formatDateBR(dataInicio)}`
        : dataFim
        ? `Até ${formatDateBR(dataFim)}`
        : 'Todo o Histórico';
    } else if (exportPeriodMode === 'today') {
      dataInicio = todayYmd;
      dataFim = todayYmd;
      rotuloPeriodo = `Hoje (${formatDateBR(todayYmd)})`;
    } else if (exportPeriodMode === 'yesterday') {
      const y = shiftDateYMD(todayYmd, -1);
      dataInicio = y;
      dataFim = y;
      rotuloPeriodo = `Ontem (${formatDateBR(y)})`;
    } else if (exportPeriodMode === '7days') {
      dataInicio = shiftDateYMD(todayYmd, -6);
      dataFim = todayYmd;
      rotuloPeriodo = `Últimos 7 dias (${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)})`;
    } else if (exportPeriodMode === '30days') {
      dataInicio = shiftDateYMD(todayYmd, -29);
      dataFim = todayYmd;
      rotuloPeriodo = `Últimos 30 dias (${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)})`;
    } else if (exportPeriodMode === 'this_month') {
      dataInicio = `${todayYmd.slice(0, 7)}-01`;
      dataFim = todayYmd;
      rotuloPeriodo = `Este Mês (${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)})`;
    } else if (exportPeriodMode === 'last_month') {
      const [yStr, mStr] = todayYmd.split('-');
      const prev = new Date(Date.UTC(Number(yStr), Number(mStr) - 2, 1, 12, 0, 0));
      const pYear = prev.getUTCFullYear();
      const pMonth = prev.getUTCMonth() + 1;
      const lastDay = new Date(Date.UTC(pYear, pMonth, 0, 12, 0, 0)).getUTCDate();
      const ym = `${pYear}-${String(pMonth).padStart(2, '0')}`;
      dataInicio = `${ym}-01`;
      dataFim = `${ym}-${String(lastDay).padStart(2, '0')}`;
      rotuloPeriodo = `Mês Passado (${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)})`;
    }

    return { dataInicio, dataFim, desdeIso, ateIso, rotuloPeriodo };
  }, [exportPeriodMode, lastTankPurchase, purchaseEntries, exportSelectedPurchaseId, exportSingleDate, exportStartDate, exportEndDate, exportStartTime, todayYmd]);

  const exportPreviewItems = useMemo(() => {
    const { dataInicio, dataFim, desdeIso, ateIso } = resolvedExportRange;
    const desdeMs = desdeIso && !Number.isNaN(Date.parse(desdeIso)) ? Date.parse(desdeIso) : null;
    const ateMs = ateIso && !Number.isNaN(Date.parse(ateIso)) ? Date.parse(ateIso) : null;

    return history.filter(h => {
      if (exportTypeFilter === 'compras' && !h.tipo.startsWith('compra')) return false;
      if (exportTypeFilter === 'transferencias' && h.tipo !== 'transferencia_tanque_pier') return false;
      if (exportTypeFilter === 'abastecimentos' && h.tipo !== 'abastecimento_embarcacao') return false;
      if (exportTypeFilter === 'estornos' && h.tipo !== 'estorno_abastecimento' && !(h.tipo === 'ajuste_manual' && String(h.detalhes || '').toLowerCase().startsWith('estorno de combustível'))) return false;
      if (exportTypeFilter === 'conferencias' && h.tipo !== 'abertura_dia' && h.tipo !== 'fechamento_turno') return false;
      if (exportTypeFilter === 'ajustes' && h.tipo !== 'ajuste_manual') return false;

      const itemMs = h.dataHoraIso ? Date.parse(h.dataHoraIso) : NaN;
      if (desdeMs !== null && !Number.isNaN(itemMs) && itemMs < desdeMs) return false;
      if (ateMs !== null && !Number.isNaN(itemMs) && itemMs > ateMs) return false;
      const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
      if (dataInicio && ymd < dataInicio) return false;
      if (dataFim && ymd > dataFim) return false;
      return true;
    });
  }, [history, resolvedExportRange, exportTypeFilter]);

  const exportPreviewStats = useMemo(() => {
    let entradas = 0;
    let transf = 0;
    let saidas = 0;
    for (const rawH of exportPreviewItems) {
      const litros = roundFuel2(Math.abs(Number(rawH.litros || 0)));
      if (rawH.tipo.startsWith('compra')) entradas = roundFuel2(entradas + litros);
      else if (rawH.tipo === 'transferencia_tanque_pier') transf = roundFuel2(transf + litros);
      else if (rawH.tipo === 'abastecimento_embarcacao') saidas = roundFuel2(saidas + litros);
    }
    return { count: exportPreviewItems.length, entradas, transf, saidas };
  }, [exportPreviewItems]);

  const openExportModal = (initialKind: 'tanques' | 'consolidado' | 'pdf' = 'tanques') => {
    setExportKind(initialKind);
    if (historyPeriodPreset === 'last_purchase' && lastTankPurchase) {
      setExportPeriodMode('last_purchase');
    } else if (historyStartDate && historyEndDate) {
      if (historyStartDate === historyEndDate) {
        setExportPeriodMode('single_day');
        setExportSingleDate(historyStartDate);
      } else {
        setExportPeriodMode('range');
        setExportStartDate(historyStartDate);
        setExportEndDate(historyEndDate);
      }
    } else if (lastTankPurchase) {
      setExportPeriodMode('last_purchase');
    } else {
      setExportPeriodMode('30days');
    }
    if (lastTankPurchase && !exportSelectedPurchaseId) {
      setExportSelectedPurchaseId(lastTankPurchase.id);
    }
    setExportTypeFilter(historyTypeFilter || 'todos');
    setExportModalOpen(true);
  };

  // Helper de download Excel via API autenticada
  const handleExportExcel = async (
    kind: 'tanques' | 'consolidado',
    overrideOpts?: { dataInicio?: string; dataFim?: string; desdeIso?: string; ateIso?: string; rotuloPeriodo?: string; tipo?: string }
  ) => {
    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada. Faça login novamente para exportar.');
      return;
    }
    setIsExportingExcel(true);
    try {
      const start = overrideOpts ? overrideOpts.dataInicio : historyStartDate;
      const end = overrideOpts ? overrideOpts.dataFim : historyEndDate;
      const desdeIso = overrideOpts ? overrideOpts.desdeIso : historyDesdeIso;
      const ateIso = overrideOpts?.ateIso;
      const rotulo = overrideOpts?.rotuloPeriodo;
      const tipoF = overrideOpts ? overrideOpts.tipo : historyTypeFilter;

      const params = new URLSearchParams();
      if (start) params.set('dataInicio', start);
      if (end) params.set('dataFim', end);
      if (desdeIso) params.set('desdeIso', desdeIso);
      if (ateIso) params.set('ateIso', ateIso);
      if (rotulo) params.set('rotuloPeriodo', rotulo);
      if (kind === 'tanques') {
        if (tipoF && tipoF !== 'todos') params.set('tipo', tipoF);
        if (!overrideOpts && searchTerm.trim()) params.set('busca', searchTerm.trim());
      }
      const endpoint = kind === 'tanques'
        ? `/api/fuel/export-excel/tanques?${params.toString()}`
        : `/api/fuel/export-excel/consolidado?${params.toString()}`;
      const res = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || 'Erro ao gerar planilha Excel.');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const fileMatch = disp.match(/filename="?([^"]+)"?/i);
      const filename = fileMatch?.[1] || (kind === 'tanques' ? `Relatorio_Tanques_${todayYmd}.xlsx` : `Relatorio_Consolidado_Combustivel_${todayYmd}.xlsx`);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setExportModalOpen(false);
      if (showToast) showToast('Planilha Excel gerada com sucesso!', 'success');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao exportar Excel.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // History filter (Aba 3 + Relatórios)
  const filteredHistory = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    const desdeMs = historyDesdeIso && !Number.isNaN(Date.parse(historyDesdeIso)) ? Date.parse(historyDesdeIso) : null;
    return history.filter(h => {
      if (historyTypeFilter === 'compras' && !h.tipo.startsWith('compra')) return false;
      if (historyTypeFilter === 'transferencias' && h.tipo !== 'transferencia_tanque_pier') return false;
      if (historyTypeFilter === 'abastecimentos' && h.tipo !== 'abastecimento_embarcacao') return false;
      if (historyTypeFilter === 'estornos' && h.tipo !== 'estorno_abastecimento' && !(h.tipo === 'ajuste_manual' && String(h.detalhes || '').toLowerCase().startsWith('estorno de combustível'))) return false;
      if (historyTypeFilter === 'conferencias' && h.tipo !== 'abertura_dia' && h.tipo !== 'fechamento_turno') return false;
      if (historyTypeFilter === 'ajustes' && h.tipo !== 'ajuste_manual') return false;

      if (desdeMs !== null && h.dataHoraIso) {
        const itemMs = Date.parse(h.dataHoraIso);
        if (!Number.isNaN(itemMs) && itemMs < desdeMs) return false;
      }

      if (historyStartDate || historyEndDate) {
        const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
        if (historyStartDate && ymd < historyStartDate) return false;
        if (historyEndDate && ymd > historyEndDate) return false;
      }

      return (
        !term ||
        (h.fornecedor && h.fornecedor.toLowerCase().includes(term)) ||
        (h.notaFiscal && h.notaFiscal.toLowerCase().includes(term)) ||
        (h.barcoNome && h.barcoNome.toLowerCase().includes(term)) ||
        (h.detalhes && h.detalhes.toLowerCase().includes(term)) ||
        (h.operador && h.operador.toLowerCase().includes(term))
      );
    });
  }, [history, historyTypeFilter, historyStartDate, historyEndDate, historyDesdeIso, searchTerm]);

  const filteredTotals = useMemo(() => {
    let entradasLitros = 0;
    let comprasValor = 0;
    let transfLitros = 0;
    let abastLitros = 0;
    let estornosLitros = 0;
    let ajustesSaldo = 0;
    const byDay = new Map<string, { compras: number; transf: number; abast: number; estornos: number; ajustes: number; qtd: number }>();

    for (const rawH of filteredHistory) {
      const h = { ...rawH };
      if (h.tipo === 'abastecimento_embarcacao') {
        const litrosStr = String(h.litros || '');
        const barcoStr = String(h.barcoNome || '');
        if (litrosStr.startsWith('boat_') && !isNaN(Number(barcoStr))) {
          h.litros = Number(barcoStr);
        }
      }
      const litros = roundFuel2(Math.abs(Number(h.litros || 0)));
      const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
      const day = byDay.get(ymd) || { compras: 0, transf: 0, abast: 0, estornos: 0, ajustes: 0, qtd: 0 };
      day.qtd++;

      const detLower = String(h.detalhes || '').toLowerCase();
      if (h.tipo.startsWith('compra')) {
        entradasLitros = roundFuel2(entradasLitros + litros);
        comprasValor = roundFuel2(comprasValor + Number(h.valorTotal || 0));
        day.compras = roundFuel2(day.compras + litros);
      } else if (h.tipo === 'transferencia_tanque_pier') {
        transfLitros = roundFuel2(transfLitros + litros);
        day.transf = roundFuel2(day.transf + litros);
      } else if (h.tipo === 'abastecimento_embarcacao') {
        abastLitros = roundFuel2(abastLitros + litros);
        day.abast = roundFuel2(day.abast + litros);
      } else if (h.tipo === 'estorno_abastecimento' || (h.tipo === 'ajuste_manual' && detLower.startsWith('estorno de combustível'))) {
        estornosLitros = roundFuel2(estornosLitros + litros);
        day.estornos = roundFuel2(day.estornos + litros);
      } else if (h.tipo === 'ajuste_manual') {
        const dif = roundFuel2(Number(h.diferencaLitros ?? 0));
        ajustesSaldo = roundFuel2(ajustesSaldo + dif);
        day.ajustes = roundFuel2(day.ajustes + dif);
      }
      byDay.set(ymd, day);
    }

    const dailyFlow = Array.from(byDay.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    return {
      entradasLitros,
      comprasValor,
      transfLitros,
      abastLitros,
      estornosLitros,
      ajustesSaldo,
      saldoLiquido: roundFuel2(entradasLitros + estornosLitros - abastLitros + ajustesSaldo),
      dailyFlow,
    };
  }, [filteredHistory]);

  // Gerador de Relatório Completo (sem limite de 20 registros ou 31 dias, respeitando filtros ou recorte do modal)
  const handlePrintReport = (overrideItems?: FuelHistoryEntry[], overridePeriodLabel?: string, overrideTypeLabel?: string) => {
    const itemsForReport = overrideItems || filteredHistory;
    const pctTanqueShare = totalEstoqueLitros > 0 ? Math.round((tanquePrincipalLitros / totalEstoqueLitros) * 100) : 0;
    const pctPierShare = totalEstoqueLitros > 0 ? 100 - pctTanqueShare : 0;
    const dataEmissao = new Date().toLocaleDateString('pt-BR');
    const horaEmissao = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const respNome = operadorNome || 'Gerente da Marina';
    const periodoLabel =
      overridePeriodLabel ||
      (historyPeriodPreset === 'last_purchase' && lastTankPurchase
        ? `Desde última compra (${lastTankPurchase.dataHora} • +${lastTankPurchase.litros}L) até agora`
        : historyStartDate && historyEndDate
        ? historyStartDate === historyEndDate
          ? `Dia ${formatDateBR(historyStartDate)}`
          : `${formatDateBR(historyStartDate)} a ${formatDateBR(historyEndDate)}`
        : historyStartDate
        ? `A partir de ${formatDateBR(historyStartDate)}`
        : historyEndDate
        ? `Até ${formatDateBR(historyEndDate)}`
        : 'Todo o Histórico Disponível');
    const activeTypeLabel = overrideTypeLabel || historyTypeFilter;

    // Recalcular totais sobre itemsForReport
    let repEntradasLitros = 0;
    let repComprasValor = 0;
    let repTransfLitros = 0;
    let repAbastLitros = 0;
    let repEstornosLitros = 0;
    let repAjustesSaldo = 0;
    const repByDay = new Map<string, { compras: number; transf: number; abast: number; estornos: number; ajustes: number; qtd: number }>();

    for (const rawH of itemsForReport) {
      const h = { ...rawH };
      if (h.tipo === 'abastecimento_embarcacao') {
        const litrosStr = String(h.litros || '');
        const barcoStr = String(h.barcoNome || '');
        if (litrosStr.startsWith('boat_') && !isNaN(Number(barcoStr))) h.litros = Number(barcoStr);
      }
      const litros = roundFuel2(Math.abs(Number(h.litros || 0)));
      const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
      const day = repByDay.get(ymd) || { compras: 0, transf: 0, abast: 0, estornos: 0, ajustes: 0, qtd: 0 };
      day.qtd++;
      const detLower = String(h.detalhes || '').toLowerCase();
      if (h.tipo.startsWith('compra')) {
        repEntradasLitros = roundFuel2(repEntradasLitros + litros);
        repComprasValor = roundFuel2(repComprasValor + Number(h.valorTotal || 0));
        day.compras = roundFuel2(day.compras + litros);
      } else if (h.tipo === 'transferencia_tanque_pier') {
        repTransfLitros = roundFuel2(repTransfLitros + litros);
        day.transf = roundFuel2(day.transf + litros);
      } else if (h.tipo === 'abastecimento_embarcacao') {
        repAbastLitros = roundFuel2(repAbastLitros + litros);
        day.abast = roundFuel2(day.abast + litros);
      } else if (h.tipo === 'estorno_abastecimento' || (h.tipo === 'ajuste_manual' && detLower.startsWith('estorno de combustível'))) {
        repEstornosLitros = roundFuel2(repEstornosLitros + litros);
        day.estornos = roundFuel2(day.estornos + litros);
      } else if (h.tipo === 'ajuste_manual') {
        const dif = roundFuel2(Number(h.diferencaLitros ?? 0));
        repAjustesSaldo = roundFuel2(repAjustesSaldo + dif);
        day.ajustes = roundFuel2(day.ajustes + dif);
      }
      repByDay.set(ymd, day);
    }
    const repSaldoLiquido = roundFuel2(repEntradasLitros + repEstornosLitros - repAbastLitros + repAjustesSaldo);
    const repDailyFlow = Array.from(repByDay.entries()).sort((a, b) => b[0].localeCompare(a[0]));

    const confRows = (reportData?.itens || []).map((c: any) => {
      const dif = Number(c.diferencaTotalLitros || 0);
      const difColor = c.status !== 'fechada' ? '#475569' : dif < -Number(c.toleranciaLitros || 2) ? '#b91c1c' : dif > Number(c.toleranciaLitros || 2) ? '#0369a1' : '#047857';
      const difStr = c.status !== 'fechada' ? 'Em aberto' : `${dif >= 0 ? '+' : ''}${dif} L`;
      return `
        <tr>
          <td style="font-weight: 700;">${formatDateBR(c.data)}</td>
          <td>${c.aberturaTotalLitros ?? '-'} L</td>
          <td style="color:#047857;">+${roundFuel2(Number(c.entradasTanqueLitros || 0) + Number(c.entradasGaloesLitros || 0))} L</td>
          <td style="color:#b91c1c;">-${c.saidasLiquidasLitros ?? 0} L</td>
          <td>${c.esperadoTotalLitros ?? '-'} L</td>
          <td>${c.fechamentoTotalLitros ?? '-'} L</td>
          <td style="font-weight: 800; color: ${difColor};">${difStr}</td>
          <td>${getLocalProvavelLabel(c.localProvavelPerda)}</td>
        </tr>
      `;
    }).join('');

    const comprasRowsHTML = itemsForReport
      .filter(h => h.tipo.startsWith('compra') || (h.tipo === 'ajuste_manual' && Number(h.diferencaLitros || 0) > 0))
      .map(h => `
        <tr>
          <td style="font-family:monospace;">${formatDateBR(getBrasiliaDateYMD(h.dataHoraIso || h.dataHora))}</td>
          <td style="font-weight:700;">${h.tipo === 'compra_tanque' ? 'Entrada Tanque Principal' : h.tipo === 'compra_galoes' ? 'Entrada Galões Píer' : 'Ajuste Positivo'}</td>
          <td style="font-weight:700; color:#047857; font-family:monospace;">+${h.tipo === 'ajuste_manual' ? h.diferencaLitros : h.litros} L</td>
          <td>${h.operador || '-'}</td>
          <td style="color:#475569;">${h.detalhes || '-'}</td>
        </tr>
      `)
      .join('');

    const dailyFlowRowsHTML = repDailyFlow.map(([ymd, d]) => {
      const net = roundFuel2(d.compras + d.estornos - d.abast + d.ajustes);
      return `
        <tr>
          <td style="font-weight:700;">${formatDateBR(ymd)}</td>
          <td style="color:#047857; font-family:monospace;">${d.compras > 0 ? `+${d.compras} L` : '-'}</td>
          <td style="color:#1d4ed8; font-family:monospace;">${d.transf > 0 ? `${d.transf} L` : '-'}</td>
          <td style="color:#b91c1c; font-family:monospace;">${d.abast > 0 ? `-${d.abast} L` : '-'}</td>
          <td style="font-family:monospace;">${d.estornos > 0 ? `+${d.estornos} L` : '-'}</td>
          <td style="font-family:monospace;">${d.ajustes !== 0 ? `${d.ajustes > 0 ? '+' : ''}${d.ajustes} L` : '-'}</td>
          <td style="font-weight:800; font-family:monospace; color:${net >= 0 ? '#047857' : '#b91c1c'};">${net >= 0 ? '+' : ''}${net} L</td>
          <td style="text-align:center;">${d.qtd}</td>
        </tr>
      `;
    }).join('');

    const historyRowsHTML = itemsForReport.map(rawH => {
      const h = { ...rawH };
      if (h.tipo === 'abastecimento_embarcacao') {
        const litrosStr = String(h.litros || '');
        const barcoStr = String(h.barcoNome || '');
        if (litrosStr.startsWith('boat_') && !isNaN(Number(barcoStr))) {
          h.barcoNome = h.detalhes?.match(/embarcação\s+(.+)/i)?.[1] || 'Embarcação';
          h.litros = Number(barcoStr);
        }
      }

      const isCompra = h.tipo.startsWith('compra');
      const isTransfer = h.tipo === 'transferencia_tanque_pier';
      const isAbast = h.tipo === 'abastecimento_embarcacao';
      const isEstorno = h.tipo === 'estorno_abastecimento' || (h.tipo === 'ajuste_manual' && String(h.detalhes || '').toLowerCase().startsWith('estorno de combustível'));
      const isAbertura = h.tipo === 'abertura_dia';
      const isFech = h.tipo === 'fechamento_turno';
      const isAjuste = h.tipo === 'ajuste_manual' && !isEstorno;

      let tipoLabel = 'Movimentação';
      if (h.tipo === 'compra_tanque') tipoLabel = 'Compra: Tanque Principal';
      else if (h.tipo === 'compra_galoes') tipoLabel = `Compra: Galões ${galoesCapacidade}L`;
      else if (isTransfer) tipoLabel = 'Enchimento de Galões';
      else if (isAbast) tipoLabel = h.barcoNome ? `Abastecimento (${h.barcoNome})` : 'Abastecimento Embarcação';
      else if (isEstorno) tipoLabel = 'Estorno de Abastecimento';
      else if (isAbertura) tipoLabel = 'Abertura do Dia';
      else if (isFech) tipoLabel = 'Fechamento do Dia';
      else if (isAjuste) tipoLabel = 'Ajuste Avançado';

      let volumeFormatted = `${h.litros} L`;
      let volumeColor = '#0f172a';
      if (isCompra || isEstorno) {
        volumeFormatted = `+${h.litros} L`;
        volumeColor = '#047857';
      } else if (isTransfer) {
        volumeFormatted = `${h.litros} L (interno)`;
        volumeColor = '#1d4ed8';
      } else if (isAbast) {
        volumeFormatted = `-${h.litros} L`;
        volumeColor = '#b91c1c';
      } else if (isAjuste) {
        const difVal = h.diferencaLitros ?? 0;
        volumeFormatted = `${difVal >= 0 ? '+' : ''}${difVal} L`;
        volumeColor = difVal >= 0 ? '#047857' : '#b91c1c';
      }

      return `
        <tr>
          <td style="font-family: monospace; color: #475569; white-space: nowrap;">${formatDateBR(getBrasiliaDateYMD(h.dataHoraIso || h.dataHora))}</td>
          <td style="font-weight: 700;">${tipoLabel}</td>
          <td>${h.operador || '-'}</td>
          <td style="font-weight: 700; font-family: monospace; color: ${volumeColor}; white-space: nowrap;">${volumeFormatted}</td>
          <td style="color: #475569;">${h.detalhes || '-'}</td>
        </tr>
      `;
    }).join('');

    const resumoRep = reportData?.resumo || {};
    const printHTML = `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Relatório de Combustíveis e Tanques - Marina Velho Chico</title>
        <style>
          @page { size: A4 portrait; margin: 10mm; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; padding: 14px; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; font-size: 10px; }
          .no-print { background: #0f172a; color: #fff; padding: 10px 16px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
          .no-print button { border: none; padding: 7px 14px; border-radius: 6px; font-weight: 700; font-size: 11px; cursor: pointer; }
          .header-banner { padding: 10px 0; border-bottom: 3px solid #0f172a; display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 14px; }
          .header-title h1 { font-size: 17px; font-weight: 900; text-transform: uppercase; }
          .header-title p { font-size: 10px; color: #475569; font-weight: 700; text-transform: uppercase; margin-top: 2px; }
          .header-meta { text-align: right; font-size: 9.5px; color: #475569; line-height: 1.5; }
          .section-title { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin: 14px 0 6px; border-bottom: 1.5px solid #0f172a; padding-bottom: 3px; }
          .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
          .kpi-card { border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 9px; background: #f8fafc; }
          .kpi-label { font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #475569; }
          .kpi-value { font-size: 16px; font-weight: 900; margin: 3px 0 2px; font-family: monospace; }
          .kpi-subtext { font-size: 8.5px; color: #64748b; }
          table { width: 100%; border-collapse: collapse; border: 1.5px solid #0f172a; margin-top: 5px; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; }
          th { background-color: #f1f5f9; font-size: 8.5px; font-weight: 900; text-transform: uppercase; padding: 6px 7px; text-align: left; border-bottom: 2px solid #0f172a; }
          td { padding: 5px 7px; border-bottom: 1px solid #e2e8f0; font-size: 9.5px; vertical-align: top; }
          tbody tr:nth-child(even) td { background: #f8fafc; }
          .total-row td { background: #eff6ff !important; font-weight: 900; border-top: 2px solid #0f172a; color: #1e3a8a; }
          .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 24px; page-break-inside: avoid; }
          .sig-box { text-align: center; }
          .sig-line { border-bottom: 1.5px solid #0f172a; margin-bottom: 5px; height: 22px; }
          .sig-name { font-size: 10px; font-weight: 800; }
          .sig-role { font-size: 9px; color: #475569; text-transform: uppercase; }
          @media print { .no-print { display: none !important; } body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="no-print">
          <div><strong>Relatório Completo de Tanques & Estoque</strong> (${itemsForReport.length} movimentações exibidas)</div>
          <div style="display:flex; gap:8px;">
            <button onclick="window.print()" style="background:#2563eb; color:#fff;">Imprimir / Salvar PDF</button>
            <button onclick="window.close()" style="background:#334155; color:#fff;">Fechar</button>
          </div>
        </div>

        <div class="header-banner">
          <div class="header-title">
            <h1>Marina Velho Chico • Vila Náutica</h1>
            <p>Relatório Geral de Tanques, Entradas, Fluxo Diário e Auditoria</p>
          </div>
          <div class="header-meta">
            <div>Emissão: <strong>${dataEmissao} às ${horaEmissao}</strong></div>
            <div>Responsável: <strong>${respNome}</strong></div>
            <div>Período Movimentações: <strong>${periodoLabel}</strong></div>
            <div>Filtro Tipo: <strong>${activeTypeLabel}</strong></div>
          </div>
        </div>

        <div class="section-title">1. Estoque Físico Atual (${pctTanqueShare}% Tanque | ${pctPierShare}% Píer)</div>
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Estoque Global</div>
            <div class="kpi-value">${totalEstoqueLitros.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">Tanque + Píer</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Tanque Principal</div>
            <div class="kpi-value">${tanquePrincipalLitros.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">Cap: ${tanqueCapacidadeMaxima.toLocaleString('pt-BR')} L (${pctTanque}%) | Alerta: ${alertaMinimoTanque}L</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Galões no Píer (${galoesCapacidade}L)</div>
            <div class="kpi-value">${galoesPierQuantidade} un.</div>
            <div class="kpi-subtext">Total: ${litrosGaloesPier.toLocaleString('pt-BR')} L (parcial ${galaoParcialLitros}L)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Período Filtrado</div>
            <div class="kpi-value">${itemsForReport.length} reg.</div>
            <div class="kpi-subtext">Entradas: +${repEntradasLitros}L | Saídas: -${repAbastLitros}L</div>
          </div>
        </div>

        <div class="section-title">2. Resumo das Movimentações no Período Filtrado</div>
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Compras / Entradas</div>
            <div class="kpi-value" style="color:#047857;">+${repEntradasLitros.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">${repComprasValor > 0 ? formatMoneyBR(repComprasValor) : 'Sem valor financeiro informado'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Transf. Tanque → Píer</div>
            <div class="kpi-value" style="color:#1d4ed8;">${repTransfLitros.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">Enchimento de galões</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Abastecimentos (Saídas)</div>
            <div class="kpi-value" style="color:#b91c1c;">-${repAbastLitros.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">Estornos: +${repEstornosLitros.toLocaleString('pt-BR')} L</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Saldo Líquido / Ajustes</div>
            <div class="kpi-value" style="color:${repSaldoLiquido >= 0 ? '#047857' : '#b91c1c'};">${repSaldoLiquido >= 0 ? '+' : ''}${repSaldoLiquido.toLocaleString('pt-BR')} L</div>
            <div class="kpi-subtext">Ajustes manuais: ${repAjustesSaldo >= 0 ? '+' : ''}${repAjustesSaldo} L</div>
          </div>
        </div>

        <div class="section-title">3. Entradas de Estoque Registradas</div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Tipo</th>
              <th>Volume</th>
              <th>Operador</th>
              <th>Detalhes</th>
            </tr>
          </thead>
          <tbody>
            ${comprasRowsHTML || '<tr><td colspan="5" style="padding: 10px; text-align: center; color: #64748b;">Nenhuma entrada positiva no filtro.</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">4. Fluxo Diário Consolidado (${repDailyFlow.length} dias)</div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Entradas</th>
              <th>Transf. Píer</th>
              <th>Abastec.</th>
              <th>Estornos</th>
              <th>Ajustes</th>
              <th>Saldo Dia</th>
              <th style="text-align:center;">Movs</th>
            </tr>
          </thead>
          <tbody>
            ${dailyFlowRowsHTML || '<tr><td colspan="8" style="padding: 10px; text-align: center; color: #64748b;">Sem movimentações no filtro.</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">5. Auditoria de Conferências Diárias (${formatDateBR(reportStartDate)} a ${formatDateBR(reportEndDate)})</div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Abertura</th>
              <th>Entradas</th>
              <th>Abastec.</th>
              <th>Esperado</th>
              <th>Fechamento</th>
              <th>Diferença</th>
              <th>Local Provável</th>
            </tr>
          </thead>
          <tbody>
            ${confRows || `<tr><td colspan="8" style="padding: 10px; text-align: center; color: #64748b;">Nenhuma conferência formal registrada no período (Perdas apuradas: ${Number(resumoRep.totalPerdasLitros || 0)}L).</td></tr>`}
          </tbody>
        </table>

        <div class="section-title">6. Histórico Completo de Movimentações (${itemsForReport.length} registros)</div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Operação</th>
              <th>Operador</th>
              <th>Volume (L)</th>
              <th>Detalhes</th>
            </tr>
          </thead>
          <tbody>
            ${historyRowsHTML || '<tr><td colspan="5" style="padding: 10px; text-align: center; color: #64748b;">Nenhum registro no histórico para o filtro atual.</td></tr>'}
            ${itemsForReport.length > 0 ? `
              <tr class="total-row">
                <td colspan="3">TOTAL DO PERÍODO (${itemsForReport.length} registros)</td>
                <td>+${repEntradasLitros}L / -${repAbastLitros}L</td>
                <td>Saldo líquido: ${repSaldoLiquido >= 0 ? '+' : ''}${repSaldoLiquido}L</td>
              </tr>
            ` : ''}
          </tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-name">${respNome}</div>
            <div class="sig-role">Responsável pela Marina</div>
          </div>
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-name">Administração / Auditoria</div>
            <div class="sig-role">Visto da Conferência</div>
          </div>
        </div>
      </body>
      </html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(printHTML);
      printWindow.document.close();
      setTimeout(() => {
        printWindow.focus();
      }, 250);
    } else {
      toast.warning('Permita pop-ups no seu navegador para visualizar e imprimir o relatório.');
    }
  };

  const handleDeleteHistoryEntry = async (id: string) => {
    const ok = await confirm({
      title: 'Excluir registro do histórico?',
      description: 'Excluir este registro do histórico de combustível?',
      confirmLabel: 'Excluir',
      variant: 'destructive',
    });
    if (!ok) return;
    const updated = history.filter(h => h.id !== id);
    setHistory(updated);
    try {
      await saveFuelHistory(updated);
      fetchDailyConference(selectedDate);
      if (showToast) showToast('Registro excluído do banco de dados!', 'info');
    } catch {
      if (showToast) showToast('Registro excluído offline.', 'warning');
    }
  };

  const handleClearAllHistory = async () => {
    const ok = await confirm({
      title: 'Limpar todo o histórico?',
      description: 'Tem certeza que deseja limpar todo o histórico de movimentações?',
      confirmLabel: 'Limpar tudo',
      variant: 'destructive',
    });
    if (!ok) return;
    setHistory([]);
    try {
      await saveFuelHistory([]);
      fetchDailyConference(selectedDate);
      if (showToast) showToast('Histórico limpo no banco de dados com sucesso!', 'success');
    } catch {
      if (showToast) showToast('Histórico limpo offline.', 'warning');
    }
  };

  const statusBadge = getClassificacaoBadge(reconciliacao.resultado.classificacao);

  return (
    <div className="w-full space-y-5 text-foreground font-sans pb-10">
      {/* Header + Action Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
            Controle de Tanques & Combustível
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5 font-normal">
            Acompanhamento de abertura e fechamento do dia, detecção automática de perdas e saldo de tanque/galões.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            isLoading={isExportingExcel}
            onClick={() => openExportModal('tanques')}
          >
            {!isExportingExcel && <Download className="w-3.5 h-3.5 text-muted-foreground" />}
            <span>Exportar</span>
          </Button>

          <Button
            variant="outline"
            onClick={() => openExportModal('pdf')}
          >
            <Printer className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Imprimir</span>
          </Button>

          <Button
            variant="outline"
            onClick={() => {
              setTransferGaloes('2');
              setTransferLitros(String(2 * galoesCapacidade));
              setTransferModalOpen(true);
            }}
          >
            <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Encher Galões</span>
          </Button>

          <Button
            variant="outline"
            onClick={handleOpenAdvancedModal}
            title="Ajuste manual e calibração de volumes"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Ajuste / Calibração</span>
          </Button>

          <Button onClick={() => setPurchaseModalOpen(true)}>
            <Truck className="w-3.5 h-3.5" />
            <span>Nova Compra</span>
          </Button>
        </div>
      </div>

      {/* Top Tabs + Resumo Estoque */}
      <div className="bg-card rounded-xl border border-border p-2.5 sm:px-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-muted rounded-lg gap-0.5 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('conferencia')}
            className={`px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'conferencia'
                ? 'bg-card text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground font-medium'
            }`}
          >
            <ShieldCheck className={`w-3.5 h-3.5 ${activeTab === 'conferencia' ? 'text-foreground' : 'text-muted-foreground'}`} />
            <span>Conferência Diária</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('auditoria');
              fetchAuditReport(reportStartDate, reportEndDate);
            }}
            className={`px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'auditoria'
                ? 'bg-card text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground font-medium'
            }`}
          >
            <BarChart3 className={`w-3.5 h-3.5 ${activeTab === 'auditoria' ? 'text-foreground' : 'text-muted-foreground'}`} />
            <span>Relatório de Perdas & Auditoria</span>
            {(reportData?.resumo?.diasPerdaCritica || 0) > 0 && (
              <Badge variant="destructive" size="sm" className="px-1.5 py-0 rounded-md tabular-nums">
                {reportData?.resumo?.diasPerdaCritica}
              </Badge>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('estoque')}
            className={`px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'estoque'
                ? 'bg-card text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground font-medium'
            }`}
          >
            <Droplets className={`w-3.5 h-3.5 ${activeTab === 'estoque' ? 'text-foreground' : 'text-muted-foreground'}`} />
            <span>Estoque & Movimentações</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/60 px-2.5 py-1 rounded-lg border border-border/70">
          <span>Estoque atual:</span>
          <strong className="font-mono font-semibold text-foreground tabular-nums">{totalEstoqueLitros.toLocaleString('pt-BR')} L</strong>
          <span className="text-border">|</span>
          <span className="tabular-nums">Tanque {tanquePrincipalLitros}L</span>
          <span className="text-border">•</span>
          <span className="tabular-nums">Píer {litrosGaloesPier}L</span>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* ABA 1: CONFERÊNCIA DIÁRIA INTELIGENTE                           */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'conferencia' && (
        <div className="space-y-4">
          {/* Barra de Navegação por Data & Status */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3.5 shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => setSelectedDate(prev => shiftDateYMD(prev, -1))}
                  title="Dia anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="relative flex items-center">
                  <Calendar className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
                  <Input
                    type="date"
                    value={selectedDate}
                    onChange={e => e.target.value && setSelectedDate(e.target.value)}
                    className="h-8 pl-8 pr-2.5 w-auto bg-muted/60 text-xs font-semibold cursor-pointer"
                  />
                </div>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => setSelectedDate(prev => shiftDateYMD(prev, 1))}
                  title="Próximo dia"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>

              {selectedDate !== todayYmd && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelectedDate(todayYmd)}
                >
                  Voltar p/ Hoje
                </Button>
              )}

              <span className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={handleOpenOpeningModal}
              >
                <Sunrise className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{reconciliacao.abertura ? 'Editar Abertura' : 'Registrar Abertura'}</span>
              </Button>

              <Button
                onClick={handleOpenClosureModal}
                disabled={!reconciliacao.abertura}
                title={!reconciliacao.abertura ? 'Registre primeiro a abertura do dia' : 'Registrar medição física de fechamento'}
              >
                <Sunset className="w-3.5 h-3.5" />
                <span>{reconciliacao.fechamento ? 'Atualizar Fechamento' : 'Registrar Fechamento'}</span>
              </Button>
            </div>
          </div>

          {dailyLoading ? (
            <div className="p-12 bg-card rounded-xl border border-border flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Loader2 className="w-7 h-7 animate-spin text-primary" />
              <span className="text-xs font-medium">Analisando movimentações e conferência do dia...</span>
            </div>
          ) : (
            <>
              {/* Banners de Diagnóstico Inteligente */}
              {reconciliacao.diagnosticos.length > 0 && (
                <div className="space-y-2">
                  {reconciliacao.diagnosticos.map((diag, idx) => {
                    const clsMap = {
                      critical: 'border-rose-200/80 bg-rose-50/40 dark:border-rose-500/35 dark:bg-rose-500/10',
                      warning: 'border-amber-200/80 bg-amber-50/40 dark:border-amber-500/35 dark:bg-amber-500/10',
                      ok: 'border-emerald-200/80 bg-emerald-50/35 dark:border-emerald-500/35 dark:bg-emerald-500/10',
                      info: 'border-border bg-card',
                    }[diag.severidade];
                    const IconComp =
                      diag.severidade === 'critical'
                        ? AlertOctagon
                        : diag.severidade === 'warning'
                        ? AlertTriangle
                        : diag.severidade === 'ok'
                        ? CheckCircle2
                        : Activity;
                    const iconColor = {
                      critical: 'text-rose-600 dark:text-rose-400',
                      warning: 'text-amber-600 dark:text-amber-400',
                      ok: 'text-emerald-600 dark:text-emerald-400',
                      info: 'text-muted-foreground',
                    }[diag.severidade];

                    return (
                      <div key={`${diag.codigo}_${idx}`} className={`rounded-xl border px-4 py-3 shadow-2xs flex items-start gap-3 ${clsMap}`}>
                        <IconComp className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                        <div className="text-xs space-y-0.5">
                          <div className="font-semibold text-foreground">{diag.titulo}</div>
                          <div className="text-muted-foreground leading-relaxed">{diag.detalhe}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Fluxo em 3 Blocos: Abertura -> Movimentações & Esperado -> Fechamento & Perdas */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Bloco 1: Abertura */}
                <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                        <Sunrise className="w-4 h-4 text-muted-foreground" />
                        1. Início do Dia (Abertura)
                      </span>
                      {dailyConference?.aberturaHora && (
                        <span className="text-[11px] text-muted-foreground font-mono tabular-nums">{dailyConference.aberturaHora}</span>
                      )}
                    </div>

                    {reconciliacao.abertura ? (
                      <>
                        <div>
                          <div className="text-2xl sm:text-3xl font-bold text-foreground font-mono tabular-nums">
                            {reconciliacao.abertura.totalLitros.toLocaleString('pt-BR')} <span className="text-sm font-semibold text-muted-foreground">L</span>
                          </div>
                          <div className="text-xs text-muted-foreground mt-1.5 space-y-0.5">
                            <div>
                              Tanque: <strong className="text-foreground">{reconciliacao.abertura.tanqueLitros}L</strong>
                            </div>
                            <div>
                              Píer: <strong className="text-foreground">{reconciliacao.abertura.pierLitros}L</strong> ({reconciliacao.abertura.galoesCheios} galões +{' '}
                              {reconciliacao.abertura.galaoParcialLitros}L parcial)
                            </div>
                            {dailyConference?.aberturaOperador && (
                              <div className="text-[11px] text-muted-foreground">Operador: {dailyConference.aberturaOperador}</div>
                            )}
                          </div>
                        </div>

                        {reconciliacao.quebraNoturna.disponivel && (
                          <div
                            className={`p-2.5 rounded-lg border text-xs ${
                              reconciliacao.quebraNoturna.temDivergencia
                                ? 'bg-amber-50/60 border-amber-200/70 text-amber-900 dark:bg-amber-500/15 dark:border-amber-500/35 dark:text-amber-200'
                                : 'bg-muted/60 border-border text-foreground'
                            }`}
                          >
                            <div className="font-semibold flex items-center justify-between">
                              <span>Quebra Noturna vs Último Fechamento:</span>
                              <strong className="font-mono tabular-nums">
                                {reconciliacao.quebraNoturna.totalLitros >= 0 ? '+' : ''}
                                {reconciliacao.quebraNoturna.totalLitros}L
                              </strong>
                            </div>
                            <div className="text-[11px] opacity-80 mt-0.5">
                              Fechamento anterior ({formatDateBR(previousClosure?.data)}): {reconciliacao.fechamentoAnterior?.totalLitros}L
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-5 text-center space-y-2.5">
                        <p className="text-xs text-muted-foreground">Abertura física ainda não registrada para {formatDateBR(selectedDate)}.</p>
                        <Button onClick={handleOpenOpeningModal}>
                          Registrar Início do Dia
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bloco 2: Movimentações e Esperado */}
                <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                        <Activity className="w-4 h-4 text-muted-foreground" />
                        2. Movimentação & Esperado
                      </span>
                      <span className="text-[11px] text-muted-foreground font-medium tabular-nums">
                        {reconciliacao.movimentos.qtdAbastecimentos} abast.
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-muted/60 rounded-lg border border-border/70 p-2.5">
                        <span className="text-[11px] text-muted-foreground font-medium block">Compras (+)</span>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          +{reconciliacao.movimentos.totalEntradasLitros} L
                        </span>
                      </div>
                      <div className="bg-muted/60 rounded-lg border border-border/70 p-2.5">
                        <span className="text-[11px] text-muted-foreground font-medium block">Transf. Tanque→Píer</span>
                        <span className="font-mono font-semibold text-foreground tabular-nums">
                          {reconciliacao.movimentos.transferenciasTanquePierLitros} L
                        </span>
                      </div>
                      <div className="bg-muted/60 rounded-lg border border-border/70 p-2.5">
                        <span className="text-[11px] text-muted-foreground font-medium block">Abastecimentos (-)</span>
                        <span className="font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                          -{reconciliacao.movimentos.saidasLiquidasLitros} L
                        </span>
                        {reconciliacao.movimentos.estornosLitros > 0 && (
                          <span className="text-[10px] text-muted-foreground block">
                            (Estornos: +{reconciliacao.movimentos.estornosLitros}L)
                          </span>
                        )}
                      </div>
                      <div className="bg-muted/60 rounded-lg border border-border/70 p-2.5">
                        <span className="text-[11px] text-muted-foreground font-medium block">Vendas / Reservas</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            reconciliacao.cruzamentoVendas.temDivergenciaVendas ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'
                          }`}
                        >
                          {reconciliacao.cruzamentoVendas.totalLitrosFaturados} L
                        </span>
                      </div>
                    </div>

                    {reconciliacao.esperado && (
                      <div className="bg-accent border border-primary/20 rounded-lg p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-primary">Saldo Esperado ao Fechar:</span>
                          <span className="font-mono text-base font-bold text-primary tabular-nums">
                            {reconciliacao.esperado.totalLitros} L
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-foreground/80">
                          <span>Tanque Esperado: <strong>{reconciliacao.esperado.tanqueLitros}L</strong></span>
                          <span>Píer Esperado: <strong>{reconciliacao.esperado.pierLitros}L</strong></span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bloco 3: Fechamento & Apuração de Perdas */}
                <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                        <Sunset className="w-4 h-4 text-muted-foreground" />
                        3. Fechamento & Perdas
                      </span>
                      {dailyConference?.fechamentoHora && (
                        <span className="text-[11px] text-muted-foreground font-mono tabular-nums">{dailyConference.fechamentoHora}</span>
                      )}
                    </div>

                    {reconciliacao.fechamento ? (
                      <>
                        <div className="flex items-baseline justify-between">
                          <div>
                            <div className="text-2xl sm:text-3xl font-bold text-foreground font-mono tabular-nums">
                              {reconciliacao.fechamento.totalLitros.toLocaleString('pt-BR')}{' '}
                              <span className="text-sm font-semibold text-muted-foreground">L</span>
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-1">
                              Tanque {reconciliacao.fechamento.tanqueLitros}L • Píer {reconciliacao.fechamento.pierLitros}L
                            </div>
                          </div>
                          <div className="text-right">
                            <div
                              className={`text-lg font-bold font-mono tabular-nums ${
                                reconciliacao.resultado.diferencaTotalLitros < -reconciliacao.toleranciaLitros
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : reconciliacao.resultado.diferencaTotalLitros > reconciliacao.toleranciaLitros
                                  ? 'text-foreground'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {reconciliacao.resultado.diferencaTotalLitros >= 0 ? '+' : ''}
                              {reconciliacao.resultado.diferencaTotalLitros} L
                            </div>
                            {reconciliacao.resultado.perdaLitros > 0 && (
                              <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                                ~{formatMoneyBR(reconciliacao.resultado.custoEstimadoPerda)}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Breakdown Tanque vs Pier */}
                        <div className="bg-muted/60 border border-border/70 rounded-lg p-2.5 text-[11px] space-y-1">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Diferença Tanque Principal:</span>
                            <strong
                              className={`font-mono tabular-nums ${
                                reconciliacao.resultado.diferencaTanqueLitros < -reconciliacao.toleranciaLitros
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-foreground'
                              }`}
                            >
                              {reconciliacao.resultado.diferencaTanqueLitros >= 0 ? '+' : ''}
                              {reconciliacao.resultado.diferencaTanqueLitros} L
                            </strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Diferença Galões no Píer:</span>
                            <strong
                              className={`font-mono tabular-nums ${
                                reconciliacao.resultado.diferencaPierLitros < -reconciliacao.toleranciaLitros
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-foreground'
                              }`}
                            >
                              {reconciliacao.resultado.diferencaPierLitros >= 0 ? '+' : ''}
                              {reconciliacao.resultado.diferencaPierLitros} L
                            </strong>
                          </div>
                          <div className="pt-1 border-t border-border flex justify-between items-center">
                            <span className="text-muted-foreground">Local Provável:</span>
                            <strong className="text-foreground">
                              {getLocalProvavelLabel(reconciliacao.resultado.localProvavel)}
                            </strong>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="py-5 text-center space-y-2.5">
                        <p className="text-xs text-muted-foreground">
                          {reconciliacao.abertura
                            ? 'Ao encerrar o expediente, informe a contagem física de Tanque e Galões para apurar perdas.'
                            : 'Registre primeiro a abertura para liberar o fechamento.'}
                        </p>
                        {reconciliacao.abertura && (
                          <Button onClick={handleOpenClosureModal}>
                            Fazer Fechamento do Dia
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Detalhamento do Dia: Movimentações de Estoque vs Abastecimentos/Vendas */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Coluna A: Movimentos do Tanque/Píer no Dia */}
                <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
                  <div className="px-4 py-3 bg-muted/60 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Movimentações de Estoque em {formatDateBR(selectedDate)}
                    </span>
                    <span className="text-[11px] font-medium text-muted-foreground tabular-nums">{dailyMovements.length} registro(s)</span>
                  </div>
                  <div className="divide-y divide-border/70 max-h-72 overflow-y-auto">
                    {dailyMovements.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">
                        Nenhuma movimentação registrada neste dia.
                      </div>
                    ) : (
                      dailyMovements.map(m => (
                        <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">
                              {m.tipo === 'abastecimento_embarcacao'
                                ? `Abastecimento: ${m.barcoNome || 'Embarcação'}`
                                : m.tipo === 'compra_tanque'
                                ? 'Compra Tanque Principal'
                                : m.tipo === 'compra_galoes'
                                ? 'Compra Galões Píer'
                                : m.tipo === 'transferencia_tanque_pier'
                                ? 'Enchimento Tanque → Píer'
                                : m.tipo === 'estorno_abastecimento'
                                ? 'Estorno de Abastecimento'
                                : m.tipo === 'abertura_dia'
                                ? 'Abertura do Dia'
                                : m.tipo === 'fechamento_turno'
                                ? 'Fechamento do Dia'
                                : 'Ajuste Manual'}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {m.dataHora} • {m.operador || 'Sistema'} {m.detalhes ? `• ${m.detalhes}` : ''}
                            </div>
                          </div>
                          <span
                            className={`font-mono font-semibold tabular-nums shrink-0 ${
                              m.tipo === 'abastecimento_embarcacao'
                                ? 'text-rose-700 dark:text-rose-400'
                                : m.tipo.startsWith('compra') || m.tipo === 'estorno_abastecimento'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-foreground'
                            }`}
                          >
                            {m.tipo === 'abastecimento_embarcacao'
                              ? `-${m.litros}L`
                              : m.tipo.startsWith('compra') || m.tipo === 'estorno_abastecimento'
                              ? `+${m.litros}L`
                              : `${m.litros}L`}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Coluna B: Cruzamento Financeiro/Reservas do Dia */}
                <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
                  <div className="px-4 py-3 bg-muted/60 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Cruzamento: Vendas & Reservas Abastecidas ({formatDateBR(selectedDate)})
                    </span>
                    <span className="text-[11px] font-semibold text-foreground font-mono tabular-nums">
                      Total: {salesCrossCheck.totalLitrosFaturados} L
                    </span>
                  </div>
                  <div className="divide-y divide-border/70 max-h-72 overflow-y-auto">
                    {salesCrossCheck.registros.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-foreground">
                        Nenhum abastecimento financeiro ou em reserva encontrado nesta data.
                      </div>
                    ) : (
                      salesCrossCheck.registros.map(reg => (
                        <div key={reg.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">{reg.barcoNome}</div>
                            <div className="text-[11px] text-muted-foreground">
                              Origem: {reg.origem === 'transacao' ? 'Lançamento Financeiro' : 'Reserva / Chegada'}
                              {reg.operador ? ` • ${reg.operador}` : ''}
                            </div>
                          </div>
                          <span className="font-mono font-semibold text-foreground tabular-nums shrink-0">{reg.litros} L</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* ABA 2: RELATÓRIO DE PERDAS & AUDITORIA                          */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        {activeTab === 'auditoria' && (
          <div className="space-y-4">
            {/* Filtro de Período */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3.5 shadow-2xs">
              <div className="inline-flex p-1 bg-muted rounded-lg gap-0.5 flex-wrap self-start">
                <button
                  type="button"
                  onClick={() => {
                    setReportStartDate(shiftDateYMD(todayYmd, -6));
                    setReportEndDate(todayYmd);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    reportStartDate === shiftDateYMD(todayYmd, -6) && reportEndDate === todayYmd
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  Últimos 7 dias
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportStartDate(shiftDateYMD(todayYmd, -29));
                    setReportEndDate(todayYmd);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    reportStartDate === shiftDateYMD(todayYmd, -29) && reportEndDate === todayYmd
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  Últimos 30 dias
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportStartDate(`${todayYmd.slice(0, 7)}-01`);
                    setReportEndDate(todayYmd);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    reportStartDate === `${todayYmd.slice(0, 7)}-01` && reportEndDate === todayYmd
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  Este Mês
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const [yStr, mStr] = todayYmd.split('-');
                    const prev = new Date(Date.UTC(Number(yStr), Number(mStr) - 2, 1, 12, 0, 0));
                    const pYear = prev.getUTCFullYear();
                    const pMonth = prev.getUTCMonth() + 1;
                    const lastDay = new Date(Date.UTC(pYear, pMonth, 0, 12, 0, 0)).getUTCDate();
                    const ym = `${pYear}-${String(pMonth).padStart(2, '0')}`;
                    setReportStartDate(`${ym}-01`);
                    setReportEndDate(`${ym}-${String(lastDay).padStart(2, '0')}`);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer text-muted-foreground hover:text-foreground font-medium"
                >
                  Mês Passado
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportStartDate('2026-01-01');
                    setReportEndDate(todayYmd);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    reportStartDate === '2026-01-01' && reportEndDate === todayYmd
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  Todo o Período
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground font-medium">De:</span>
                <Input
                  type="date"
                  value={reportStartDate}
                  onChange={e => e.target.value && setReportStartDate(e.target.value)}
                  className="h-8 w-auto bg-muted/60 text-xs font-semibold"
                />
                <span className="text-muted-foreground font-medium">Até:</span>
                <Input
                  type="date"
                  value={reportEndDate}
                  onChange={e => e.target.value && setReportEndDate(e.target.value)}
                  className="h-8 w-auto bg-muted/60 text-xs font-semibold"
                />
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isExportingExcel}
                  onClick={() => handleExportExcel('tanques', { dataInicio: reportStartDate, dataFim: reportEndDate })}
                >
                  {!isExportingExcel && <Download className="w-3.5 h-3.5 text-muted-foreground" />}
                  <span>Excel</span>
                </Button>
              </div>
            </div>

            {reportLoading && !reportData ? (
              <div className="p-12 bg-card rounded-xl border border-border flex flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="w-7 h-7 animate-spin text-primary" />
                <span className="text-xs font-medium">Consolidando auditoria do período...</span>
              </div>
            ) : (
              <>
                {/* 4 KPIs de Perdas e Consumo */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Total Abastecido
                    </span>
                    <div className="mt-1.5 text-2xl font-bold text-foreground font-mono tabular-nums">
                      {Number(reportData?.resumo?.totalAbastecidoLitros || 0).toLocaleString('pt-BR')} L
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {reportData?.resumo?.diasFechados || 0} dia(s) fechado(s)
                    </span>
                  </div>

                  <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">Perda Acumulada</span>
                      <TrendingDown className={`w-4 h-4 ${Number(reportData?.resumo?.totalPerdasLitros || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}`} />
                    </div>
                    <div className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${Number(reportData?.resumo?.totalPerdasLitros || 0) > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-foreground'}`}>
                      {Number(reportData?.resumo?.totalPerdasLitros || 0).toLocaleString('pt-BR')} L
                    </div>
                    <span className="text-[11px] text-muted-foreground font-medium tabular-nums">
                      Est.: {formatMoneyBR(Number(reportData?.resumo?.custoTotalPerdasEstimado || 0))}
                    </span>
                  </div>

                  <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Maior Perda Registrada
                    </span>
                    {reportData?.resumo?.maiorPerdaDia ? (
                      <>
                        <div className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                          -{reportData.resumo.maiorPerdaDia.perdaLitros} L
                        </div>
                        <span className="text-[11px] text-muted-foreground font-medium block truncate">
                          {formatDateBR(reportData.resumo.maiorPerdaDia.data)} •{' '}
                          {getLocalProvavelLabel(reportData.resumo.maiorPerdaDia.localProvavel)}
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">0 L</div>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400">Sem perdas registradas</span>
                      </>
                    )}
                  </div>

                  <div className="bg-card border border-border rounded-xl p-4 shadow-2xs space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Onde Ocorreram Divergências
                    </span>
                    <div className="text-[11px] space-y-0.5 text-muted-foreground font-medium">
                      <div className="flex justify-between">
                        <span>Galões no Píer:</span>
                        <strong className={`font-mono tabular-nums ${(reportData?.resumo?.perdasPorLocal?.galoes_pier || 0) > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-muted-foreground'}`}>
                          {reportData?.resumo?.perdasPorLocal?.galoes_pier || 0} L
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Tanque Principal:</span>
                        <strong className={`font-mono tabular-nums ${(reportData?.resumo?.perdasPorLocal?.tanque_principal || 0) > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-muted-foreground'}`}>
                          {reportData?.resumo?.perdasPorLocal?.tanque_principal || 0} L
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Quebra Noturna:</span>
                        <strong className={`font-mono tabular-nums ${(reportData?.resumo?.perdasPorLocal?.noturna || 0) > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
                          {reportData?.resumo?.perdasPorLocal?.noturna || 0} L
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Transf. ñ registrada:</span>
                        <strong className={`font-mono tabular-nums ${(reportData?.resumo?.perdasPorLocal?.transferencia_nao_registrada || 0) > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                          {reportData?.resumo?.perdasPorLocal?.transferencia_nao_registrada || 0} L
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mini Gráfico Visual: Consumo vs Divergência Diária */}
                {reportData?.itens && reportData.itens.filter((i: any) => i.status === 'fechada').length > 0 && (
                  <div className="bg-card border border-border rounded-xl p-4 shadow-2xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Comparativo Diário: Abastecimentos vs Perda/Sobra (Últimos dias fechados)
                      </span>
                      <div className="flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-primary inline-block" /> Abastecido</span>
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> Perda</span>
                        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> OK / Sobra</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {(() => {
                        const closedDays = reportData.itens.filter((i: any) => i.status === 'fechada').slice(0, 9);
                        const maxVol = Math.max(
                          10,
                          ...closedDays.map((d: any) => Math.max(Number(d.saidasLiquidasLitros || 0), Math.abs(Number(d.diferencaTotalLitros || 0))))
                        );
                        return closedDays.map((d: any) => {
                          const abast = Number(d.saidasLiquidasLitros || 0);
                          const dif = Number(d.diferencaTotalLitros || 0);
                          const tol = Number(d.toleranciaLitros || 2);
                          const isLoss = dif < -tol;
                          return (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => {
                                setSelectedDate(d.data);
                                setActiveTab('conferencia');
                              }}
                              className="bg-muted/40 hover:bg-muted/80 border border-border rounded-lg p-2.5 text-left space-y-1.5 cursor-pointer transition-colors"
                            >
                              <div className="flex justify-between items-center text-[11px]">
                                <span className="font-semibold text-foreground">{formatDateBR(d.data)}</span>
                                <span className={`font-mono font-semibold tabular-nums ${isLoss ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                  {dif >= 0 ? `+${dif}` : dif}L
                                </span>
                              </div>
                              <div className="space-y-1">
                                <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                                  <div className="h-full bg-primary rounded-full" style={{ width: `${Math.min(100, Math.round((abast / maxVol) * 100))}%` }} />
                                </div>
                                <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${isLoss ? 'bg-rose-500' : 'bg-emerald-600'}`}
                                    style={{ width: `${Math.min(100, Math.max(4, Math.round((Math.abs(dif) / maxVol) * 100)))}%` }}
                                  />
                                </div>
                              </div>
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}

                {/* Tabela de Conferências Diárias */}
                <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs">
                  <Table className="text-xs">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-3 pl-4">Data</TableHead>
                        <TableHead className="px-3">Status</TableHead>
                        <TableHead className="px-3">Abertura</TableHead>
                        <TableHead className="px-3">Entradas</TableHead>
                        <TableHead className="px-3">Abastec.</TableHead>
                        <TableHead className="px-3">Esperado</TableHead>
                        <TableHead className="px-3">Fechamento</TableHead>
                        <TableHead className="px-3">Dif. Tanque</TableHead>
                        <TableHead className="px-3">Dif. Píer</TableHead>
                        <TableHead className="px-3">Dif. Global</TableHead>
                        <TableHead className="px-3">Diagnóstico / Local</TableHead>
                        <TableHead className="px-3 pr-4 text-right">Ação</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(!reportData?.itens || reportData.itens.length === 0) ? (
                        <TableRow>
                          <TableCell colSpan={12} className="p-8 text-center text-muted-foreground text-xs">
                            Nenhuma conferência diária registrada neste período.
                          </TableCell>
                        </TableRow>
                      ) : (
                        reportData.itens.map((c: any) => {
                          const badge = getClassificacaoBadge(c.classificacao);
                          const difG = Number(c.diferencaTotalLitros || 0);
                          const tol = Number(c.toleranciaLitros || 2);
                          const difColor =
                            c.status !== 'fechada'
                              ? 'text-muted-foreground'
                              : difG < -tol
                              ? 'text-rose-700 dark:text-rose-400 font-bold'
                              : difG > tol
                              ? 'text-foreground font-semibold'
                              : 'text-emerald-700 dark:text-emerald-400 font-semibold';

                          return (
                            <TableRow key={c.id}>
                              <TableCell className="p-3 pl-4 font-semibold text-foreground whitespace-nowrap tabular-nums text-xs">
                                {formatDateBR(c.data)}
                              </TableCell>
                              <TableCell className="p-3 text-xs">
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </TableCell>
                              <TableCell className="p-3 font-mono tabular-nums text-xs">{c.aberturaTotalLitros ?? '-'} L</TableCell>
                              <TableCell className="p-3 font-mono text-emerald-700 dark:text-emerald-400 tabular-nums text-xs">
                                +{roundFuel2(Number(c.entradasTanqueLitros || 0) + Number(c.entradasGaloesLitros || 0))} L
                              </TableCell>
                              <TableCell className="p-3 font-mono text-rose-700 dark:text-rose-400 tabular-nums text-xs">-{c.saidasLiquidasLitros ?? 0} L</TableCell>
                              <TableCell className="p-3 font-mono tabular-nums text-xs">{c.esperadoTotalLitros ?? '-'} L</TableCell>
                              <TableCell className="p-3 font-mono font-semibold tabular-nums text-xs">
                                {c.fechamentoTotalLitros !== null ? `${c.fechamentoTotalLitros} L` : '-'}
                              </TableCell>
                              <TableCell className="p-3 font-mono tabular-nums text-xs">
                                {c.status === 'fechada'
                                  ? `${Number(c.diferencaTanqueLitros) >= 0 ? '+' : ''}${c.diferencaTanqueLitros}L`
                                  : '-'}
                              </TableCell>
                              <TableCell className="p-3 font-mono tabular-nums text-xs">
                                {c.status === 'fechada'
                                  ? `${Number(c.diferencaPierLitros) >= 0 ? '+' : ''}${c.diferencaPierLitros}L`
                                  : '-'}
                              </TableCell>
                              <TableCell className={`p-3 font-mono tabular-nums text-xs ${difColor}`}>
                                {c.status === 'fechada' ? `${difG >= 0 ? '+' : ''}${difG} L` : '-'}
                              </TableCell>
                              <TableCell className="p-3 text-[11px] text-muted-foreground max-w-[200px]">
                                <div className="truncate font-semibold text-foreground">
                                  {getLocalProvavelLabel(c.localProvavelPerda)}
                                </div>
                                {Math.abs(Number(c.quebraNoturnaTotalLitros || 0)) > tol && (
                                  <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                    Quebra noturna: {c.quebraNoturnaTotalLitros > 0 ? '+' : ''}
                                    {c.quebraNoturnaTotalLitros}L
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="p-3 pr-4 text-right">
                                <Button
                                  variant="outline"
                                  size="xs"
                                  onClick={() => {
                                    setSelectedDate(c.data);
                                    setActiveTab('conferencia');
                                  }}
                                >
                                  <Eye className="w-3 h-3 text-muted-foreground" />
                                  <span>Inspecionar</span>
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* ABA 3: ESTOQUE ATUAL & HISTÓRICO DE MOVIMENTAÇÕES               */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        {activeTab === 'estoque' && (
          <div className="space-y-4">
            {/* Unified KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 1: Estoque Total */}
              <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-medium text-muted-foreground">Estoque Global</span>
                  <Badge variant="secondary" size="sm" className="rounded-md">
                    Marina Total
                  </Badge>
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-bold text-foreground font-mono tabular-nums">
                      {totalEstoqueLitros.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-muted-foreground font-semibold text-sm">L</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Tanque ({tanquePrincipalLitros.toLocaleString('pt-BR')}L) + Píer ({litrosGaloesPier.toLocaleString('pt-BR')}L)
                  </p>
                </div>
              </div>

              {/* Card 2: Tanque Principal */}
              <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-medium text-muted-foreground">Tanque Principal (Bulk)</span>
                  {isTanqueLow ? (
                    <Badge variant="destructive" size="sm" className="rounded-md">
                      <AlertTriangle className="w-3 h-3" /> Crítico
                    </Badge>
                  ) : (
                    <Badge variant="success" size="sm" className="rounded-md">
                      <CheckCircle2 className="w-3 h-3" /> Nível OK
                    </Badge>
                  )}
                </div>

                <div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold text-foreground font-mono tabular-nums">
                        {tanquePrincipalLitros.toLocaleString('pt-BR')}
                      </span>
                      <span className="text-muted-foreground font-semibold text-sm">L</span>
                    </div>
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">{pctTanque}%</span>
                  </div>

                  <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-500 ${isTanqueLow ? 'bg-rose-600' : 'bg-primary'}`}
                      style={{ width: `${pctTanque}%` }}
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setTransferModalOpen(true)}
                    className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>Transferir p/ Píer</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Card 3: Galões no Píer */}
              <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-medium text-muted-foreground">
                    Galões no Píer ({galoesCapacidade}L)
                  </span>
                  <Badge variant="secondary" size="sm" className="rounded-md tabular-nums">
                    {litrosGaloesPier}L Disponível
                  </Badge>
                </div>

                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl sm:text-3xl font-bold text-foreground font-mono tabular-nums">
                      {galoesPierQuantidade}
                    </span>
                    <span className="text-muted-foreground font-medium text-xs">galões cheios</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {galaoParcialLitros > 0
                      ? `+ 1 galão em uso (${galaoParcialLitros}L restantes)`
                      : 'Prontos para consumo dos marinheiros'}
                  </p>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('conferencia');
                      handleOpenClosureModal();
                    }}
                    className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>Fechamento do Dia</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* History Table + Search/Filters */}
            <div className="bg-card border border-border rounded-xl shadow-2xs overflow-hidden">
              {/* Filtro de Período por Data + Totais do Recorte */}
              <div className="p-3.5 bg-muted/50 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="inline-flex p-1 bg-muted rounded-lg gap-0.5 flex-wrap self-start">
                  {[
                    ...(lastTankPurchase ? [{ id: 'last_purchase', label: 'Desde Última Compra' }] : []),
                    { id: 'all', label: 'Todo Período' },
                    { id: 'today', label: 'Hoje' },
                    { id: '7days', label: '7 dias' },
                    { id: '30days', label: '30 dias' },
                    { id: 'this_month', label: 'Este Mês' },
                    { id: 'last_month', label: 'Mês Passado' },
                  ].map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectHistoryPeriodPreset(p.id as any)}
                      className={`px-2.5 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                        historyPeriodPreset === p.id
                          ? 'bg-card text-foreground shadow-2xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground font-medium'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-foreground font-medium">De:</span>
                  <Input
                    type="date"
                    value={historyStartDate}
                    onChange={e => {
                      setHistoryPeriodPreset('custom');
                      setHistoryDesdeIso('');
                      setHistoryStartDate(e.target.value);
                    }}
                    className="h-8 w-auto bg-card text-xs font-semibold"
                  />
                  <span className="text-muted-foreground font-medium">Até:</span>
                  <Input
                    type="date"
                    value={historyEndDate}
                    onChange={e => {
                      setHistoryPeriodPreset('custom');
                      setHistoryDesdeIso('');
                      setHistoryEndDate(e.target.value);
                    }}
                    className="h-8 w-auto bg-card text-xs font-semibold"
                  />
                  {(historyStartDate || historyEndDate) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSelectHistoryPeriodPreset('all')}
                    >
                      Limpar Data
                    </Button>
                  )}
                </div>
              </div>

              {/* Faixa de Resumo do Filtro Atual */}
              <div className="px-4 py-2.5 bg-card border-b border-border flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                <span>
                  Entradas: <strong className="font-mono text-emerald-700 dark:text-emerald-400">+{filteredTotals.entradasLitros.toLocaleString('pt-BR')} L</strong>
                  {filteredTotals.comprasValor > 0 && <span className="text-muted-foreground"> ({formatMoneyBR(filteredTotals.comprasValor)})</span>}
                </span>
                <span className="text-border">|</span>
                <span>
                  Transf. Píer: <strong className="font-mono text-sky-700 dark:text-sky-400">{filteredTotals.transfLitros.toLocaleString('pt-BR')} L</strong>
                </span>
                <span className="text-border">|</span>
                <span>
                  Abastecimentos: <strong className="font-mono text-rose-700 dark:text-rose-400">-{filteredTotals.abastLitros.toLocaleString('pt-BR')} L</strong>
                </span>
                <span className="text-border">|</span>
                <span>
                  Saldo Líquido: <strong className={`font-mono ${filteredTotals.saldoLiquido >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{filteredTotals.saldoLiquido >= 0 ? '+' : ''}{filteredTotals.saldoLiquido.toLocaleString('pt-BR')} L</strong>
                </span>
              </div>

              <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      type="text"
                      placeholder="Pesquisar histórico (NF, fornecedor, barco)..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="pl-9 pr-8 bg-muted/60"
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <Select
                    value={historyTypeFilter}
                    onValueChange={setHistoryTypeFilter}
                  >
                    <SelectTrigger className="w-56 bg-muted/60">
                      <SelectValue placeholder="Todas Operações" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todas Operações</SelectItem>
                      <SelectItem value="compras">Compras</SelectItem>
                      <SelectItem value="transferencias">Transferências Tanque→Píer</SelectItem>
                      <SelectItem value="abastecimentos">Abastecimentos</SelectItem>
                      <SelectItem value="estornos">Estornos</SelectItem>
                      <SelectItem value="conferencias">Aberturas & Fechamentos</SelectItem>
                      <SelectItem value="ajustes">Ajustes Manuais</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground font-medium tabular-nums">{filteredHistory.length} registros</span>
                  {history.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={handleClearAllHistory}
                      className="hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/30"
                      title="Limpar todo o histórico"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpar Histórico</span>
                    </Button>
                  )}
                </div>
              </div>

              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-3 pl-4">Operação</TableHead>
                    <TableHead className="px-3">Data & Operador</TableHead>
                    <TableHead className="px-3">Volume</TableHead>
                    <TableHead className="px-3">Detalhes</TableHead>
                    <TableHead className="px-3">Status</TableHead>
                    <TableHead className="px-3 pr-4 text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="font-medium">
                  {filteredHistory.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="p-8 text-center text-muted-foreground text-xs">
                        Nenhum registro no histórico.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredHistory.map(rawH => {
                      const h = { ...rawH };
                      if (h.tipo === 'abastecimento_embarcacao') {
                        const litrosStr = String(h.litros || '');
                        const barcoStr = String(h.barcoNome || '');
                        if (litrosStr.startsWith('boat_') && !isNaN(Number(barcoStr))) {
                          h.barcoNome = h.detalhes?.match(/embarcação\s+(.+)/i)?.[1] || 'Embarcação';
                          h.litros = Number(barcoStr);
                        }
                      }

                      return (
                        <TableRow key={h.id}>
                          <TableCell className="p-3 pl-4 text-xs">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-lg bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                                {h.tipo.startsWith('compra') && <Truck className="w-3.5 h-3.5" />}
                                {h.tipo === 'transferencia_tanque_pier' && <RefreshCw className="w-3.5 h-3.5" />}
                                {h.tipo === 'abastecimento_embarcacao' && <Droplets className="w-3.5 h-3.5" />}
                                {h.tipo === 'estorno_abastecimento' && <RotateCcw className="w-3.5 h-3.5" />}
                                {h.tipo === 'abertura_dia' && <Sunrise className="w-3.5 h-3.5" />}
                                {h.tipo === 'fechamento_turno' && <ShieldCheck className="w-3.5 h-3.5" />}
                                {h.tipo === 'ajuste_manual' && <SlidersHorizontal className="w-3.5 h-3.5" />}
                              </div>

                              <span className="font-semibold text-foreground block text-xs">
                                {h.tipo === 'compra_tanque' && 'Compra Tanque Principal'}
                                {h.tipo === 'compra_galoes' && `Compra Galões ${galoesCapacidade}L`}
                                {h.tipo === 'transferencia_tanque_pier' && 'Enchimento de Galões'}
                                {h.tipo === 'abastecimento_embarcacao' && (h.barcoNome || 'Abastecimento Embarcação')}
                                {h.tipo === 'estorno_abastecimento' && 'Estorno de Abastecimento'}
                                {h.tipo === 'abertura_dia' && 'Abertura do Dia'}
                                {h.tipo === 'fechamento_turno' && 'Fechamento do Dia'}
                                {h.tipo === 'ajuste_manual' && 'Ajuste Avançado'}
                              </span>
                            </div>
                          </TableCell>

                          <TableCell className="p-3 text-muted-foreground text-xs">
                            <span className="block font-medium text-foreground tabular-nums">{h.dataHora}</span>
                            <span className="text-[11px] text-muted-foreground">Por: {h.operador}</span>
                          </TableCell>

                          <TableCell className="p-3 text-xs">
                            {h.tipo === 'ajuste_manual' ? (
                              <span
                                className={`font-semibold font-mono tabular-nums flex items-center gap-0.5 ${
                                  (h.diferencaLitros ?? 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                                }`}
                              >
                                {(h.diferencaLitros ?? 0) >= 0 ? (
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                ) : (
                                  <ArrowDownRight className="w-3.5 h-3.5" />
                                )}
                                {(h.diferencaLitros ?? 0) >= 0 ? `+${h.diferencaLitros}` : `${h.diferencaLitros}`} L
                              </span>
                            ) : h.tipo.startsWith('compra') || h.tipo === 'transferencia_tanque_pier' || h.tipo === 'estorno_abastecimento' ? (
                              <span className="font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5">
                                <ArrowUpRight className="w-3.5 h-3.5" />+{h.litros} L
                              </span>
                            ) : h.tipo === 'abastecimento_embarcacao' ? (
                              <span className="font-semibold font-mono tabular-nums text-rose-700 dark:text-rose-400 flex items-center gap-0.5">
                                <ArrowDownRight className="w-3.5 h-3.5" />-{h.litros} L
                              </span>
                            ) : (
                              <span className="font-semibold font-mono tabular-nums text-foreground">{h.litros} L</span>
                            )}
                          </TableCell>

                          <TableCell className="p-3 text-muted-foreground text-xs">
                            <span className="block text-xs truncate max-w-xs">{h.detalhes || h.fornecedor || '-'}</span>
                            {h.notaFiscal && <span className="text-[11px] text-muted-foreground font-mono">NF: {h.notaFiscal}</span>}
                          </TableCell>

                          <TableCell className="p-3 text-xs">
                            {h.tipo === 'ajuste_manual' ? (
                              <Badge variant="secondary" size="sm" className="rounded-md">
                                Ajustado
                              </Badge>
                            ) : h.diferencaLitros && h.diferencaLitros !== 0 && h.tipo !== 'estorno_abastecimento' ? (
                              <Badge variant="warning" size="sm" className="rounded-md">
                                Divergência ({h.diferencaLitros > 0 ? `+${h.diferencaLitros}` : h.diferencaLitros}L)
                              </Badge>
                            ) : (
                              <Badge variant="success" size="sm" className="rounded-md">
                                OK
                              </Badge>
                            )}
                          </TableCell>

                          <TableCell className="p-3 pr-4 text-right">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleDeleteHistoryEntry(h.id)}
                              title="Excluir este registro"
                              className="hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* MODAL A: ABERTURA DO DIA                                        */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      <Dialog open={openingModalOpen} onOpenChange={setOpeningModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <Sunrise className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="text-sm">
                  Abertura do Dia • {formatDateBR(selectedDate)}
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Informe a medição física de abertura do tanque e galões.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleSubmitOpening} className="space-y-4">
            {openingPreview.hasPrev && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  Math.abs(openingPreview.diffTotal) > 2
                    ? 'bg-amber-50/60 border-amber-200/80 text-amber-950 dark:bg-amber-500/15 dark:border-amber-500/35 dark:text-amber-200'
                    : 'bg-emerald-50/50 border-emerald-200/80 text-emerald-950 dark:bg-emerald-500/15 dark:border-emerald-500/35 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>Comparação com último fechamento ({formatDateBR(previousClosure?.data)}):</span>
                  <span className="font-mono tabular-nums">
                    {openingPreview.diffTotal >= 0 ? '+' : ''}
                    {openingPreview.diffTotal} L
                  </span>
                </div>
                <div className="text-[11px] opacity-85 mt-0.5 tabular-nums">
                  Anterior: {openingPreview.prevTotal}L → Abertura informada: {openingPreview.reading.totalLitros}L (Tanque{' '}
                  {openingPreview.diffTanque >= 0 ? '+' : ''}
                  {openingPreview.diffTanque}L | Píer {openingPreview.diffPier >= 0 ? '+' : ''}
                  {openingPreview.diffPier}L)
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Tanque Principal (L) *</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={openTanqueLitros}
                  onChange={e => setOpenTanqueLitros(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  Galões Cheios ({galoesCapacidade}L) *
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={openGaloesCheios}
                  onChange={e => setOpenGaloesCheios(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Galão Parcial (L)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.1"
                  max={galoesCapacidade}
                  value={openGalaoParcial}
                  onChange={e => setOpenGalaoParcial(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
            </div>

            <div className="bg-muted/60 border border-border rounded-lg px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-muted-foreground">Total Físico na Abertura:</span>
              <span className="font-mono text-base font-bold text-foreground tabular-nums">
                {openingPreview.reading.totalLitros} L
              </span>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Observação (Opcional)</Label>
              <Input
                type="text"
                value={openObservacao}
                onChange={e => setOpenObservacao(e.target.value)}
                placeholder="Ex: Régua medida às 07:30, bomba lacrada..."
                className="bg-muted/60 text-xs"
              />
            </div>

            {selectedDate === todayYmd && (
              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <Checkbox
                  checked={openSyncStock}
                  onCheckedChange={checked => setOpenSyncStock(checked === true)}
                />
                <span>Sincronizar saldo oficial do estoque com esta abertura</span>
              </label>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpeningModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                {!isSubmitting && <Sunrise className="w-3.5 h-3.5" />}
                <span>Confirmar Abertura</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* MODAL B: FECHAMENTO DO DIA COM SIMULAÇÃO INTELIGENTE            */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      <Dialog open={closureModalOpen} onOpenChange={setClosureModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <Sunset className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="text-sm">
                  Fechamento do Dia & Apuração • {formatDateBR(selectedDate)}
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Informe a medição física de fechamento para apuração de perdas.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleSubmitClosure} className="space-y-4">
            {closurePreview.esperado && (
              <div className="bg-accent border border-primary/20 rounded-lg p-3 text-xs space-y-1">
                <div className="flex justify-between font-semibold text-primary">
                  <span>Esperado Teórico pelo Sistema:</span>
                  <span className="font-mono tabular-nums">{closurePreview.esperado.totalLitros} L</span>
                </div>
                <div className="text-[11px] text-foreground/80 flex justify-between tabular-nums">
                  <span>Tanque esperado: <strong>{closurePreview.esperado.tanqueLitros}L</strong></span>
                  <span>Píer esperado: <strong>{closurePreview.esperado.pierLitros}L</strong></span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Tanque Físico (L) *</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={closeTanqueLitros}
                  onChange={e => setCloseTanqueLitros(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">
                  Galões Cheios *
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={closeGaloesCheios}
                  onChange={e => setCloseGaloesCheios(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Galão Parcial (L)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.1"
                  max={galoesCapacidade}
                  value={closeGalaoParcial}
                  onChange={e => setCloseGalaoParcial(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Tolerância (±L)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={closeTolerancia}
                  onChange={e => setCloseTolerancia(e.target.value)}
                  className="font-mono text-sm font-bold tabular-nums bg-muted/60"
                />
              </div>
            </div>

            {/* Preview em tempo real do Diagnóstico */}
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-2 ${
                closurePreview.resultado.classificacao === 'perda_critica'
                  ? 'bg-rose-50/60 border-rose-200/80 text-rose-950 dark:bg-rose-500/15 dark:border-rose-500/35 dark:text-rose-200'
                  : closurePreview.resultado.classificacao === 'atencao'
                  ? 'bg-amber-50/60 border-amber-200/80 text-amber-950 dark:bg-amber-500/15 dark:border-amber-500/35 dark:text-amber-200'
                  : closurePreview.resultado.classificacao === 'sobra'
                  ? 'bg-muted/60 border-border text-foreground'
                  : 'bg-emerald-50/50 border-emerald-200/80 text-emerald-950 dark:bg-emerald-500/15 dark:border-emerald-500/35 dark:text-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>Resultado Estimado (Físico: {closurePreview.fechamento?.totalLitros ?? 0}L):</span>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {closurePreview.resultado.diferencaTotalLitros >= 0 ? '+' : ''}
                  {closurePreview.resultado.diferencaTotalLitros} L
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                <div>
                  Tanque:{' '}
                  <strong className="font-mono">
                    {closurePreview.resultado.diferencaTanqueLitros >= 0 ? '+' : ''}
                    {closurePreview.resultado.diferencaTanqueLitros}L
                  </strong>
                </div>
                <div>
                  Píer:{' '}
                  <strong className="font-mono">
                    {closurePreview.resultado.diferencaPierLitros >= 0 ? '+' : ''}
                    {closurePreview.resultado.diferencaPierLitros}L
                  </strong>
                </div>
                <div>
                  Local: <strong>{getLocalProvavelLabel(closurePreview.resultado.localProvavel)}</strong>
                </div>
              </div>
              {closurePreview.diagnosticos[0] && (
                <div className="text-[11px] opacity-90 pt-1 border-t border-current/15">
                  {closurePreview.diagnosticos[closurePreview.diagnosticos.length - 1].titulo}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Observação do Fechamento</Label>
              <Input
                type="text"
                value={closeObservacao}
                onChange={e => setCloseObservacao(e.target.value)}
                placeholder="Ex: Conferido por João no encerramento do píer..."
                className="bg-muted/60 text-xs"
              />
            </div>

            {selectedDate === todayYmd && (
              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <Checkbox
                  checked={closeSyncStock}
                  onCheckedChange={checked => setCloseSyncStock(checked === true)}
                />
                <span>Calibrar saldo oficial do estoque com esta medição física</span>
              </label>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setClosureModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                {!isSubmitting && <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Concluir Fechamento</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 1. Modal: Compra */}
      <Dialog open={purchaseModalOpen} onOpenChange={setPurchaseModalOpen}>
        <DialogContent className="sm:max-w-md max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="text-sm">
                  Registrar Compra de Combustível
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Registre a entrada de combustível no tanque principal ou em galões.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleRegisterPurchase} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Destino do Combustível</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={purchaseDestino === 'tanque_principal' ? 'default' : 'outline'}
                  onClick={() => setPurchaseDestino('tanque_principal')}
                >
                  Tanque Principal
                </Button>
                <Button
                  type="button"
                  variant={purchaseDestino === 'galoes_pier' ? 'default' : 'outline'}
                  onClick={() => setPurchaseDestino('galoes_pier')}
                >
                  Galões de {galoesCapacidade}L
                </Button>
              </div>
            </div>

            {purchaseDestino === 'tanque_principal' ? (
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Quantidade (Litros) *</Label>
                <Input
                  type="number"
                  required
                  step="0.1"
                  value={purchaseLitros}
                  onChange={e => setPurchaseLitros(e.target.value)}
                  className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                  placeholder="Ex: 500"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Quantidade de Galões ({galoesCapacidade}L) *</Label>
                <Input
                  type="number"
                  required
                  value={purchaseGaloes}
                  onChange={e => setPurchaseGaloes(e.target.value)}
                  className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                  placeholder="Ex: 10"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Valor Total (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchaseValorTotal}
                  onChange={e => setPurchaseValorTotal(e.target.value)}
                  className="bg-muted/60 text-xs font-bold tabular-nums"
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Nota Fiscal</Label>
                <Input
                  type="text"
                  value={purchaseNotaFiscal}
                  onChange={e => setPurchaseNotaFiscal(e.target.value)}
                  className="bg-muted/60 text-xs"
                  placeholder="NF-123"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Fornecedor</Label>
                <Input
                  type="text"
                  value={purchaseFornecedor}
                  onChange={e => setPurchaseFornecedor(e.target.value)}
                  className="bg-muted/60 text-xs"
                  placeholder="Posto / BR"
                />
              </div>
            </div>

            {Number(purchaseValorTotal) > 0 &&
              ((purchaseDestino === 'tanque_principal' && Number(purchaseLitros) > 0) ||
                (purchaseDestino === 'galoes_pier' && Number(purchaseGaloes) > 0)) && (
                <div className="text-[11px] font-semibold text-primary bg-accent border border-primary/20 rounded-lg px-3 py-1.5 tabular-nums">
                  Custo médio calculado nesta compra:{' '}
                  {formatMoneyBR(
                    Number(purchaseValorTotal) /
                      (purchaseDestino === 'tanque_principal'
                        ? Number(purchaseLitros)
                        : Number(purchaseGaloes) * galoesCapacidade)
                  )}
                  /L
                </div>
              )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setPurchaseModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                Salvar Compra
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 2. Modal: Encher Galões */}
      <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
        <DialogContent className="sm:max-w-md max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="text-sm">
                  Encher Galões de {galoesCapacidade}L (Tanque ➔ Píer)
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Transfira combustível do tanque principal para os galões do píer.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleRegisterTransfer} className="space-y-4">
            <div className="bg-accent border border-primary/20 rounded-lg p-3 text-xs text-primary flex items-center justify-between">
              <span className="font-medium">Saldo no Tanque:</span>
              <strong className="font-mono text-sm font-bold tabular-nums">{tanquePrincipalLitros.toLocaleString('pt-BR')} L</strong>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Informar Enchimento Por *</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={transferMode === 'galoes' ? 'default' : 'outline'}
                  onClick={() => setTransferMode('galoes')}
                  className="whitespace-normal h-auto min-h-9 py-1.5"
                >
                  Quantidade de Galões ({galoesCapacidade}L)
                </Button>
                <Button
                  type="button"
                  variant={transferMode === 'litros' ? 'default' : 'outline'}
                  onClick={() => setTransferMode('litros')}
                >
                  Volume em Litros (L)
                </Button>
              </div>
            </div>

            {transferMode === 'galoes' ? (
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  Quantidade de Galões de {galoesCapacidade}L Enchidos *
                </Label>
                <Input
                  type="number"
                  required
                  min="1"
                  value={transferGaloes}
                  onChange={e => handleGaloesChange(e.target.value)}
                  className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                  placeholder="Ex: 2"
                />
                {Number(transferGaloes) > 0 && (
                  <span className="text-xs text-primary font-semibold block pt-1 tabular-nums">
                    Retirará <strong>{Number(transferGaloes) * galoesCapacidade} Litros</strong> do Tanque Principal
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Volume a Retirar do Tanque (Litros) *</Label>
                <Input
                  type="number"
                  required
                  step="0.5"
                  value={transferLitros}
                  onChange={e => handleLitrosChange(e.target.value)}
                  className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                  placeholder="Ex: 40"
                />
                {Number(transferLitros) > 0 && (
                  <span className="text-xs text-muted-foreground font-medium block pt-1 tabular-nums">
                    Equivale a <strong>{Math.floor(Number(transferLitros) / galoesCapacidade)} Galões de {galoesCapacidade}L</strong>
                    {Number(transferLitros) % galoesCapacidade > 0
                      ? ` + ${roundFuel2(Number(transferLitros) % galoesCapacidade)}L no galão parcial`
                      : ''}
                  </span>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Observação (Opcional)</Label>
              <Input
                type="text"
                value={transferObservacao}
                onChange={e => setTransferObservacao(e.target.value)}
                placeholder="Ex: Abastecimento dos galões da manhã..."
                className="bg-muted/60 text-xs"
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setTransferModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                isLoading={isSubmitting}
                disabled={!transferLitros || Number(transferLitros) <= 0}
              >
                Confirmar Enchimento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 4. Modal: Controle Avançado (Ajuste Manual pelo Gerente) */}
      <Dialog open={advancedModalOpen} onOpenChange={setAdvancedModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[92dvh] overflow-y-auto">
          {(() => {
            const curTanque = Number(inventory.tanquePrincipalLitros ?? 0);
            const curGaloes = Number(inventory.galoesPierQuantidade ?? 0);
            const curCapGalao = Number(inventory.galoesCapacidadeLitros || 20);
            const curParcial = Number(inventory.galaoParcialLitros ?? 0);
            const curPierTotal = roundFuel2(curGaloes * curCapGalao + curParcial);
            const currentEstoqueTotal = roundFuel2(curTanque + curPierTotal);

            const newTanque = Math.max(0, Number(adjTanqueLitros || 0));
            const newGaloes = Math.max(0, Number(adjGaloesPierQuantidade || 0));
            const newCapGalao = Math.max(1, Number(adjGaloesCapacidadeLitros || 20));
            const newParcial = Math.max(0, Math.min(newCapGalao, Number(adjGalaoParcialLitros || 0)));
            const newPierTotal = roundFuel2(newGaloes * newCapGalao + newParcial);
            const newTotalEstoque = roundFuel2(newTanque + newPierTotal);
            const diffTotal = roundFuel2(newTotalEstoque - currentEstoqueTotal);

            return (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-muted rounded-lg text-foreground flex items-center justify-center shrink-0">
                      <SlidersHorizontal className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <DialogTitle className="text-sm">Controle Avançado de Estoque</DialogTitle>
                        <Badge variant="secondary" size="sm" className="rounded-md">
                          Gerencial
                        </Badge>
                      </div>
                      <DialogDescription>
                        Ajuste e calibração precisa das quantidades e capacidades.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <form onSubmit={handleSaveAdvancedAdjustment} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-muted/60 border border-border rounded-xl">
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-medium text-muted-foreground block">Estoque Atual</span>
                      <p className="text-lg font-bold text-foreground font-mono tabular-nums">
                        {currentEstoqueTotal.toLocaleString('pt-BR')} <span className="text-xs font-semibold text-muted-foreground">L</span>
                      </p>
                      <span className="text-[11px] text-muted-foreground block tabular-nums">
                        Tanque: {curTanque}L | Píer: {curPierTotal}L
                      </span>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[11px] font-semibold text-primary block">Novo Total Calculado</span>
                      <p className="text-lg font-bold text-primary font-mono tabular-nums">
                        {newTotalEstoque.toLocaleString('pt-BR')} <span className="text-xs font-semibold text-primary/80">L</span>
                      </p>
                      <span className="text-[11px] text-foreground/80 font-medium block tabular-nums">
                        Tanque: {newTanque}L | Píer: {newPierTotal}L
                      </span>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[11px] font-medium text-muted-foreground block">Impacto do Ajuste</span>
                      <p
                        className={`text-lg font-bold font-mono tabular-nums flex items-center gap-1 ${
                          diffTotal === 0 ? 'text-muted-foreground' : diffTotal > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {diffTotal > 0 ? `+${diffTotal}` : diffTotal} <span className="text-xs font-semibold">L</span>
                      </p>
                      <span className="text-[11px] text-muted-foreground block font-medium">
                        {diffTotal === 0 ? 'Sem alteração de saldo' : diffTotal > 0 ? 'Acréscimo de volume' : 'Redução de volume'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-card border border-border rounded-xl p-4 space-y-3.5 shadow-2xs">
                      <div className="flex items-center gap-2 pb-2 border-b border-border">
                        <div className="w-7 h-7 bg-muted text-muted-foreground rounded-lg flex items-center justify-center shrink-0">
                          <Droplets className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-semibold text-foreground">Tanque Principal (Bulk)</h4>
                          <p className="text-[11px] text-muted-foreground">Medição e parâmetros do reservatório</p>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold">Volume Atual (Litros) *</Label>
                        <Input
                          type="number"
                          required
                          min="0"
                          step="0.5"
                          value={adjTanqueLitros}
                          onChange={e => setAdjTanqueLitros(e.target.value)}
                          className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-medium text-muted-foreground">Capacidade (L)</Label>
                          <Input
                            type="number"
                            min="100"
                            step="50"
                            value={adjTanqueCapacidadeMaxima}
                            onChange={e => setAdjTanqueCapacidadeMaxima(e.target.value)}
                            className="bg-muted/60 text-xs font-semibold font-mono tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-medium text-muted-foreground">Alerta Mínimo (L)</Label>
                          <Input
                            type="number"
                            min="0"
                            step="50"
                            value={adjAlertaMinimoTanque}
                            onChange={e => setAdjAlertaMinimoTanque(e.target.value)}
                            className="bg-muted/60 text-xs font-semibold font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="bg-card border border-border rounded-xl p-4 space-y-3.5 shadow-2xs">
                      <div className="flex items-center gap-2 pb-2 border-b border-border">
                        <div className="w-7 h-7 bg-muted text-muted-foreground rounded-lg flex items-center justify-center shrink-0">
                          <Package className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-semibold text-foreground">Galões no Píer</h4>
                          <p className="text-[11px] text-muted-foreground">Contagem de galões cheios e abertos</p>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold flex items-center justify-between">
                          <span>Galões Cheios (Qtd) *</span>
                          <span className="text-[11px] text-muted-foreground font-normal tabular-nums">({newGaloes * newCapGalao} Litros)</span>
                        </Label>
                        <Input
                          type="number"
                          required
                          min="0"
                          step="1"
                          value={adjGaloesPierQuantidade}
                          onChange={e => setAdjGaloesPierQuantidade(e.target.value)}
                          className="bg-muted/60 text-sm font-bold font-mono tabular-nums"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-medium text-muted-foreground">Galão Parcial (L)</Label>
                          <Input
                            type="number"
                            min="0"
                            max={newCapGalao}
                            step="0.5"
                            value={adjGalaoParcialLitros}
                            onChange={e => setAdjGalaoParcialLitros(e.target.value)}
                            className="bg-muted/60 text-xs font-semibold font-mono tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-medium text-muted-foreground">Cap. Galão (L)</Label>
                          <Input
                            type="number"
                            min="5"
                            step="1"
                            value={adjGaloesCapacidadeLitros}
                            onChange={e => setAdjGaloesCapacidadeLitros(e.target.value)}
                            className="bg-muted/60 text-xs font-semibold font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 bg-muted/60 border border-border rounded-xl p-4">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>Motivo / Justificativa do Ajuste *</span>
                    </Label>
                    <Input
                      type="text"
                      required
                      value={adjMotivo}
                      onChange={e => setAdjMotivo(e.target.value)}
                      className="bg-card text-xs font-medium"
                    />
                  </div>

                  <DialogFooter className="pt-2 border-t border-border">
                    <Button variant="outline" onClick={() => setAdvancedModalOpen(false)}>
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      isLoading={isSubmitting}
                      disabled={adjTanqueLitros === '' || adjGaloesPierQuantidade === '' || !adjMotivo}
                    >
                      {!isSubmitting && <Save className="w-3.5 h-3.5" />}
                      <span>Salvar e Sincronizar Estoque</span>
                    </Button>
                  </DialogFooter>
                </form>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* MODAL DE EXPORTAÇÃO */}
      <Dialog open={exportModalOpen} onOpenChange={setExportModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="text-sm">Exportar Relatório</DialogTitle>
                <DialogDescription className="sr-only">
                  Selecione o formato e o período para exportação ou impressão.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            {/* Formato */}
            <div className="grid grid-cols-3 p-1 bg-muted rounded-lg gap-0.5">
              {[
                { id: 'tanques', label: 'Tanques (.xlsx)' },
                { id: 'consolidado', label: 'Consolidado' },
                { id: 'pdf', label: 'PDF / Imprimir' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setExportKind(opt.id as any)}
                  className={`py-1.5 px-2 rounded-md text-xs transition-colors cursor-pointer ${
                    exportKind === opt.id
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Período */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Período</Label>
              <Select
                value={exportPeriodMode === 'purchase' ? `purchase:${exportSelectedPurchaseId}` : exportPeriodMode}
                onValueChange={val => {
                  if (val.startsWith('purchase:')) {
                    setExportSelectedPurchaseId(val.replace('purchase:', ''));
                    setExportPeriodMode('purchase');
                  } else {
                    setExportPeriodMode(val as any);
                  }
                }}
              >
                <SelectTrigger className="bg-muted/60">
                  <SelectValue placeholder="Selecione o período" />
                </SelectTrigger>
                <SelectContent>
                  {lastTankPurchase && (
                    <SelectItem value="last_purchase">
                      Desde última compra ({lastTankPurchase.dataHora} · +{lastTankPurchase.litros}L)
                    </SelectItem>
                  )}
                  {purchaseEntries.slice(1).map(p => (
                    <SelectItem key={p.id} value={`purchase:${p.id}`}>
                      Desde compra de {p.dataHora} (+{p.litros}L)
                    </SelectItem>
                  ))}
                  <SelectItem value="single_day">Data específica</SelectItem>
                  <SelectItem value="range">Intervalo personalizado</SelectItem>
                  <SelectItem value="today">Hoje</SelectItem>
                  <SelectItem value="yesterday">Ontem</SelectItem>
                  <SelectItem value="7days">Últimos 7 dias</SelectItem>
                  <SelectItem value="30days">Últimos 30 dias</SelectItem>
                  <SelectItem value="this_month">Este mês</SelectItem>
                  <SelectItem value="last_month">Mês passado</SelectItem>
                  <SelectItem value="all">Todo o período</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {exportPeriodMode === 'single_day' && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Data</Label>
                <Input
                  type="date"
                  value={exportSingleDate}
                  onChange={e => setExportSingleDate(e.target.value)}
                  className="bg-muted/60"
                />
              </div>
            )}

            {exportPeriodMode === 'range' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Início</Label>
                  <Input
                    type="date"
                    value={exportStartDate}
                    onChange={e => setExportStartDate(e.target.value)}
                    className="bg-muted/60"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Fim</Label>
                  <Input
                    type="date"
                    value={exportEndDate}
                    onChange={e => setExportEndDate(e.target.value)}
                    className="bg-muted/60"
                  />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label className="text-xs font-semibold">Hora inicial (opcional)</Label>
                  <Input
                    type="time"
                    value={exportStartTime}
                    onChange={e => setExportStartTime(e.target.value)}
                    className="bg-muted/60"
                  />
                </div>
              </div>
            )}

            {exportKind !== 'consolidado' && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Operações</Label>
                <Select
                  value={exportTypeFilter}
                  onValueChange={setExportTypeFilter}
                >
                  <SelectTrigger className="bg-muted/60">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas</SelectItem>
                    <SelectItem value="compras">Compras / Entradas</SelectItem>
                    <SelectItem value="transferencias">Transferências Tanque → Píer</SelectItem>
                    <SelectItem value="abastecimentos">Abastecimentos</SelectItem>
                    <SelectItem value="estornos">Estornos</SelectItem>
                    <SelectItem value="ajustes">Ajustes manuais</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Resumo discreto */}
            <div className="bg-muted/60 border border-border rounded-lg px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium tabular-nums">
                {exportPreviewStats.count} {exportPreviewStats.count === 1 ? 'registro' : 'registros'}
              </span>
              <div className="flex items-center gap-2.5 font-mono font-semibold tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">+{exportPreviewStats.entradas}L</span>
                <span className="text-border">·</span>
                <span className="text-rose-700 dark:text-rose-400">-{exportPreviewStats.saidas}L</span>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setExportModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                isLoading={isExportingExcel}
                onClick={() => {
                  if (exportKind === 'pdf') {
                    setExportModalOpen(false);
                    handlePrintReport(exportPreviewItems, resolvedExportRange.rotuloPeriodo, exportTypeFilter);
                  } else {
                    handleExportExcel(exportKind, {
                      dataInicio: resolvedExportRange.dataInicio || undefined,
                      dataFim: resolvedExportRange.dataFim || undefined,
                      desdeIso: resolvedExportRange.desdeIso || undefined,
                      ateIso: resolvedExportRange.ateIso || undefined,
                      rotuloPeriodo: resolvedExportRange.rotuloPeriodo,
                      tipo: exportTypeFilter,
                    });
                  }
                }}
              >
                {!isExportingExcel && (exportKind === 'pdf' ? (
                  <Printer className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                ))}
                <span>{exportKind === 'pdf' ? 'Imprimir / PDF' : 'Baixar .xlsx'}</span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {ConfirmDialogElement}
    </div>
  );
}
