import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { Droplets, ChevronLeft, ChevronRight, FileText, User as UserIcon, CheckCircle2, Clock, Info, ChevronDown, ChevronUp, Plus, Loader2, Save, Upload, Ship, Search, SlidersHorizontal, MoreVertical, ArrowUpRight, ArrowDownRight, X, Download, Building2, CreditCard, DollarSign, Send, Calendar, Filter, RefreshCw, Check, SquarePen, Trash2, Banknote, QrCode, Zap, Wallet, User, FileSpreadsheet, Anchor, Settings2, Link2, Wrench } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Textarea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Combobox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Checkbox,
  KpiCard,
  EmptyState,
  useConfirm,
  toast,
} from './ui';
import { Cliente, Embarcacao, FaturaCombustivel, PasseiosValeEmbarcacao } from '../types';
import { getBoatCode, matchesBoatSearch } from '../utils/boatUtils';
import {
  getFuelPrice,
  getFuelPaymentLabel,
  PASSEIOS_VALE_CLIENT_ID,
  PASSEIOS_VALE_CLIENT_NAME,
  MEXICANO_INTERNAL_CLIENT_ID,
  MEXICANO_INTERNAL_DISPLAY_NAME,
  PECAS_SERVICOS_CLIENT_ID,
  PECAS_SERVICOS_CLIENT_NAME,
  isInternalMexicano,
  isPecasServicosClient,
  isPasseiosValeBoat,
  isPasseiosValeClient,
  isPartnerFuelEntity,
  type PartnerFuelPrices,
} from '../utils/constants';
import {
  getTodayLocalYMD,
  parseYMD,
  formatDateBR,
  getCanonicalFuelDate,
  getFuelLiters,
  parseFuelLitersValue,
  isRevenueFuelTransaction,
  deduplicateReservationFuelTransactions,
  getFuelReceiptUrl,
  getFuelOperator,
  getFuelObservation,
  getFuelPartnerType,
  isAvulsoFuel,
  classifyFuelStatus,
} from '../utils/fuelTransactionUtils';
import { logAction } from '../db';
import FuelPartnerInvoicesTab from './FuelPartnerInvoicesTab';

interface MarinaFuelViewProps {
  data: {
    transacoes?: any[];
    boats?: Embarcacao[];
    clients?: Cliente[];
    reservations?: any[];
    passeiosValeEmbarcacoes?: PasseiosValeEmbarcacao[];
    contasBancarias?: any[];
  };
  operadorNome?: string;
  setData?: React.Dispatch<React.SetStateAction<any>>;
  reloadData?: () => void;
  isAdmin?: boolean;
}

type FuelPeriodPreset =
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | 'first_half'
  | 'second_half'
  | 'this_month'
  | 'last_month'
  | 'all'
  | 'custom';

export default function MarinaFuelView({ data, operadorNome, setData, reloadData, isAdmin }: MarinaFuelViewProps) {
  const showFinancials = Boolean(isAdmin);
  const { confirm, ConfirmDialogElement } = useConfirm();
  const getTodayStr = () => getTodayLocalYMD();
  const getAuthToken = () => localStorage.getItem('admin_token') || localStorage.getItem('marina_token') || '';
  const getDefaultMonthStart = () => {
    const today = getTodayStr();
    return `${today.slice(0, 7)}-01`;
  };

  // Period & Filter State (default: Este Mês, para manter lançamentos retroativos da quinzena sempre visíveis)
  const [periodPreset, setPeriodPreset] = useState<FuelPeriodPreset>('this_month');
  const [startDate, setStartDate] = useState<string>(getDefaultMonthStart());
  const [endDate, setEndDate] = useState<string>(getTodayStr());

  const [boatFilter, setBoatFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [paymentFilter, setPaymentFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pago' | 'pendente'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportKind, setExportKind] = useState<'abastecimentos' | 'consolidado' | 'pdf'>('abastecimentos');
  const [exportPeriodMode, setExportPeriodMode] = useState<'screen' | 'single_day' | 'range' | 'today' | 'yesterday' | '7days' | '30days' | 'first_half' | 'second_half' | 'this_month' | 'last_month' | 'all'>('screen');
  const [exportSingleDate, setExportSingleDate] = useState<string>(getTodayStr());
  const [exportStartDate, setExportStartDate] = useState<string>(getTodayStr());
  const [exportEndDate, setExportEndDate] = useState<string>(getTodayStr());
  const [exportKeepFilters, setExportKeepFilters] = useState<boolean>(true);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const [modalComprovante, setModalComprovante] = useState<string | null>(null);

  // New Fuel Modal state
  const [activeMainTab, setActiveMainTab] = useState<'abastecimentos' | 'faturas'>('abastecimentos');
  const [pvBoatsState, setPvBoatsState] = useState<PasseiosValeEmbarcacao[]>(data?.passeiosValeEmbarcacoes || []);
  const [partnerPrices, setPartnerPrices] = useState<PartnerFuelPrices>({ passeios_vale: 9, mexicano: 9, pecas_servicos: 9 });
  const [faturasState, setFaturasState] = useState<FaturaCombustivel[]>([]);
  const [liveFuelData, setLiveFuelData] = useState<{ transacoes: any[]; reservations: any[] } | null>(null);
  const [isLoadingLiveFuel, setIsLoadingLiveFuel] = useState(false);
  const liveSyncTimerRef = useRef<number | null>(null);
  const [pricesModalOpen, setPricesModalOpen] = useState(false);
  const [editPvPrice, setEditPvPrice] = useState('9.00');
  const [editMxPrice, setEditMxPrice] = useState('9.00');
  const [editPsPrice, setEditPsPrice] = useState('9.00');
  const [isSavingPrices, setIsSavingPrices] = useState(false);

  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [saleMode, setSaleMode] = useState<'avulso' | 'embarcacao' | 'passeios_vale'>('embarcacao');
  const [avulsoIdentificacao, setAvulsoIdentificacao] = useState('');
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedReservaId, setSelectedReservaId] = useState('');
  const [showAllClientsInCreate, setShowAllClientsInCreate] = useState(false);
  const [showReservaPicker, setShowReservaPicker] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [liters, setLiters] = useState('');
  const [customUnitPrice, setCustomUnitPrice] = useState<string>('');
  const [fuelDate, setFuelDate] = useState<string>(getTodayStr());
  const [fuelTime, setFuelTime] = useState<string>('');
  const [fuelOperatorInput, setFuelOperatorInput] = useState<string>(operadorNome || 'Gerente');
  const [fuelObservacao, setFuelObservacao] = useState<string>('');
  const [deductStock, setDeductStock] = useState<boolean>(true);
  const [paymentType, setPaymentType] = useState<'pix' | 'dinheiro' | 'cartao_credito' | 'cartao_debito' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos' | 'sem_cobranca' | null>('pix');
  const [statusCobranca, setStatusCobranca] = useState<'pago' | 'pendente' | 'sem_cobranca' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos'>('pago');
  const [comprovanteUrl, setComprovanteUrl] = useState<string | null>(null);
  const [isUploadingComprovante, setIsUploadingComprovante] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Charge Item Modal state
  const [chargeTargetItem, setChargeTargetItem] = useState<any | null>(null);
  const [chargePaymentType, setChargePaymentType] = useState<'pix' | 'dinheiro' | 'cartao_credito' | 'cartao_debito' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos'>('pix');
  const [chargePaymentDate, setChargePaymentDate] = useState<string>(getTodayStr());
  const [chargeObservacao, setChargeObservacao] = useState<string>('');
  const [chargeComprovanteUrl, setChargeComprovanteUrl] = useState<string | null>(null);
  const [isUploadingChargeComprovante, setIsUploadingChargeComprovante] = useState(false);

  // Edit Fuel Modal state
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [editBoatId, setEditBoatId] = useState('');
  const [editClientId, setEditClientId] = useState('');
  const [editReservaId, setEditReservaId] = useState('');
  const [editAvulsoIdentificacao, setEditAvulsoIdentificacao] = useState('');
  const [editLiters, setEditLiters] = useState('');
  const [editUnitPrice, setEditUnitPrice] = useState('');
  const [editPaymentType, setEditPaymentType] = useState<'pix' | 'dinheiro' | 'cartao_credito' | 'cartao_debito' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos' | 'sem_cobranca'>('pix');
  const [editStatus, setEditStatus] = useState<'pago' | 'pendente'>('pago');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editOperator, setEditOperator] = useState('');
  const [editObservacao, setEditObservacao] = useState('');

  // Quick Baixa modal for partner tx from main table
  const [quickBaixaTx, setQuickBaixaTx] = useState<any | null>(null);
  const [quickBaixaDate, setQuickBaixaDate] = useState<string>(getTodayStr());
  const [quickBaixaMetodo, setQuickBaixaMetodo] = useState<string>('pix');
  const [quickBaixaObs, setQuickBaixaObs] = useState<string>('');

  const loadFuelPartnerData = useCallback(async () => {
    const token = getAuthToken();
    if (!token) return;
    try {
      const [ctxRes, fatRes] = await Promise.all([
        fetch('/api/fuel/partners-context', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/fuel/faturas', { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (ctxRes.ok) {
        const ctx = await ctxRes.json();
        if (Array.isArray(ctx?.passeiosValeEmbarcacoes)) {
          setPvBoatsState(ctx.passeiosValeEmbarcacoes);
        }
        if (ctx?.prices) {
          const pv = Number(ctx.prices.passeios_vale) || 9;
          const mx = Number(ctx.prices.mexicano) || 9;
          const ps = Number(ctx.prices.pecas_servicos) || 9;
          setPartnerPrices({ passeios_vale: pv, mexicano: mx, pecas_servicos: ps });
          setEditPvPrice(pv.toFixed(2));
          setEditMxPrice(mx.toFixed(2));
          setEditPsPrice(ps.toFixed(2));
        }
      }
      if (fatRes.ok) {
        const fj = await fatRes.json();
        if (Array.isArray(fj?.faturas)) {
          setFaturasState(fj.faturas);
        }
      }
    } catch {
      // silent
    }
  }, []);

  const loadLiveFuelRegistros = useCallback(async () => {
    const token = getAuthToken();
    if (!token) return;
    setIsLoadingLiveFuel(true);
    try {
      const res = await fetch('/api/fuel/registros', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.transacoes) && Array.isArray(json?.reservations)) {
        setLiveFuelData({
          transacoes: json.transacoes,
          reservations: json.reservations,
        });
      }
      if (Array.isArray(json?.passeiosValeEmbarcacoes)) {
        setPvBoatsState(json.passeiosValeEmbarcacoes);
      }
      if (json?.prices) {
        const pv = Number(json.prices.passeios_vale) || 9;
        const mx = Number(json.prices.mexicano) || 9;
        const ps = Number(json.prices.pecas_servicos) || 9;
        setPartnerPrices({ passeios_vale: pv, mexicano: mx, pecas_servicos: ps });
        setEditPvPrice(pv.toFixed(2));
        setEditMxPrice(mx.toFixed(2));
        setEditPsPrice(ps.toFixed(2));
      }
    } catch {
      // silent
    } finally {
      setIsLoadingLiveFuel(false);
    }
  }, []);

  useEffect(() => {
    void loadFuelPartnerData();
    void loadLiveFuelRegistros();
  }, [loadFuelPartnerData, loadLiveFuelRegistros]);

  useEffect(() => {
    const token = getAuthToken();
    const scheduleLiveSync = () => {
      if (liveSyncTimerRef.current !== null) {
        window.clearTimeout(liveSyncTimerRef.current);
      }
      liveSyncTimerRef.current = window.setTimeout(() => {
        liveSyncTimerRef.current = null;
        void loadLiveFuelRegistros();
        void loadFuelPartnerData();
      }, 250);
    };

    window.addEventListener('finance_updated', scheduleLiveSync);
    window.addEventListener('db_updated', scheduleLiveSync);

    let socket: any = null;
    if (token) {
      try {
        socket = io('/', {
          path: '/socket.io',
          auth: { token },
          transports: ['polling', 'websocket'],
          reconnection: true,
        });
        socket.on('fuel_faturas_updated', scheduleLiveSync);
        socket.on('fuel_partners_config_updated', scheduleLiveSync);
        socket.on('finance_updated', scheduleLiveSync);
        socket.on('marina_update', scheduleLiveSync);
        socket.on('fuel_inventory_updated', scheduleLiveSync);
        socket.on('marina_caixa_update', scheduleLiveSync);
      } catch (err) {
        console.warn('Erro ao conectar socket em MarinaFuelView:', err);
      }
    }
    return () => {
      if (liveSyncTimerRef.current !== null) {
        window.clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = null;
      }
      window.removeEventListener('finance_updated', scheduleLiveSync);
      window.removeEventListener('db_updated', scheduleLiveSync);
      if (socket) socket.disconnect();
    };
  }, [loadFuelPartnerData, loadLiveFuelRegistros]);

  useEffect(() => {
    if (Array.isArray(data?.passeiosValeEmbarcacoes) && data.passeiosValeEmbarcacoes.length > 0 && pvBoatsState.length === 0) {
      setPvBoatsState(data.passeiosValeEmbarcacoes);
    }
  }, [data?.passeiosValeEmbarcacoes, pvBoatsState.length]);

  const effectivePvBoats = pvBoatsState.length > 0 ? pvBoatsState : (data?.passeiosValeEmbarcacoes || []);

  const handleSavePartnerPrices = async (e: React.FormEvent) => {
    e.preventDefault();
    const pv = parseFloat(editPvPrice.replace(',', '.'));
    const mx = parseFloat(editMxPrice.replace(',', '.'));
    const ps = parseFloat(editPsPrice.replace(',', '.'));
    if (!Number.isFinite(pv) || pv <= 0 || !Number.isFinite(mx) || mx <= 0 || !Number.isFinite(ps) || ps <= 0) {
      toast.warning('Informe preços válidos maiores que zero.');
      return;
    }
    setIsSavingPrices(true);
    try {
      const res = await fetch('/api/fuel/partners-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({ passeios_vale: pv, mexicano: mx, pecas_servicos: ps }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao salvar preços.');
      setPartnerPrices({
        passeios_vale: json.prices.passeios_vale,
        mexicano: json.prices.mexicano,
        pecas_servicos: json.prices.pecas_servicos,
      });
      setPricesModalOpen(false);
      toast.success('Preços dos parceiros atualizados!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar preços.');
    } finally {
      setIsSavingPrices(false);
    }
  };

  const handleConfirmQuickBaixa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickBaixaTx) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/fuel/transacoes/${encodeURIComponent(quickBaixaTx.id)}/baixar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({
          dataPagamento: quickBaixaDate,
          metodoPagamentoBaixa: quickBaixaMetodo,
          observacao: quickBaixaObs.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao dar baixa.');
      toast.success('Baixa registrada com sucesso!');
      setQuickBaixaTx(null);
      setQuickBaixaObs('');
      await loadFuelPartnerData();
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao dar baixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectPeriodPreset = (preset: FuelPeriodPreset) => {
    setPeriodPreset(preset);
    const todayStr = getTodayStr();
    const [yyyyStr, mmStr] = todayStr.split('-');
    const yearNum = Number(yyyyStr);
    const monthIdx = Number(mmStr) - 1;
    const today = new Date(yearNum, monthIdx, Number(todayStr.split('-')[2]));

    if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const yyyy = y.getFullYear();
      const mm = String(y.getMonth() + 1).padStart(2, '0');
      const dd = String(y.getDate()).padStart(2, '0');
      setStartDate(`${yyyy}-${mm}-${dd}`);
      setEndDate(`${yyyy}-${mm}-${dd}`);
    } else if (preset === '7days') {
      const d7 = new Date(today);
      d7.setDate(d7.getDate() - 6);
      const yyyy = d7.getFullYear();
      const mm = String(d7.getMonth() + 1).padStart(2, '0');
      const dd = String(d7.getDate()).padStart(2, '0');
      setStartDate(`${yyyy}-${mm}-${dd}`);
      setEndDate(todayStr);
    } else if (preset === '30days') {
      const d30 = new Date(today);
      d30.setDate(d30.getDate() - 29);
      const yyyy = d30.getFullYear();
      const mm = String(d30.getMonth() + 1).padStart(2, '0');
      const dd = String(d30.getDate()).padStart(2, '0');
      setStartDate(`${yyyy}-${mm}-${dd}`);
      setEndDate(todayStr);
    } else if (preset === 'first_half') {
      setStartDate(`${yyyyStr}-${mmStr}-01`);
      setEndDate(`${yyyyStr}-${mmStr}-15`);
    } else if (preset === 'second_half') {
      const lastDay = new Date(yearNum, monthIdx + 1, 0).getDate();
      setStartDate(`${yyyyStr}-${mmStr}-16`);
      setEndDate(`${yyyyStr}-${mmStr}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'this_month') {
      setStartDate(`${yyyyStr}-${mmStr}-01`);
      setEndDate(todayStr);
    } else if (preset === 'last_month') {
      const lm = new Date(yearNum, monthIdx - 1, 1);
      const yyyy = lm.getFullYear();
      const mm = String(lm.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(yearNum, monthIdx, 0).getDate();
      const lastDayStr = String(lastDay).padStart(2, '0');
      setStartDate(`${yyyy}-${mm}-01`);
      setEndDate(`${yyyy}-${mm}-${lastDayStr}`);
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  const getPeriodLabel = () => {
    if (periodPreset === 'today') return 'Hoje';
    if (periodPreset === 'yesterday') return 'Ontem';
    if (periodPreset === '7days') return 'Últimos 7 dias';
    if (periodPreset === '30days') return 'Últimos 30 dias';
    if (periodPreset === 'first_half') return '1ª Quinzena (01 a 15)';
    if (periodPreset === 'second_half') return '2ª Quinzena (16 ao fim)';
    if (periodPreset === 'this_month') return 'Este Mês';
    if (periodPreset === 'last_month') return 'Mês Passado';
    if (periodPreset === 'all') return 'Todo o Período';
    if (startDate && endDate) {
      if (startDate === endDate) {
        return formatDateBR(startDate);
      }
      const [y1, m1, d1] = startDate.split('-');
      const [y2, m2, d2] = endDate.split('-');
      return `${d1}/${m1} a ${d2}/${m2}/${y2}`;
    }
    if (startDate) return `A partir de ${formatDateBR(startDate)}`;
    if (endDate) return `Até ${formatDateBR(endDate)}`;
    return 'Personalizado';
  };

  const getDateOnlyStr = (dateVal?: string | null): string | null => parseYMD(dateVal);

  const isDateInRange = (dateVal?: string | null, start?: string, end?: string): boolean => {
    if (!start && !end) return true;
    const d = getDateOnlyStr(dateVal);
    if (!d) return false;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  };

  const getEmbarcacao = (id: string): any => {
    if (!id) return undefined;
    const found = data?.boats?.find(b => b.id === id);
    if (found) return found;
    const pv = effectivePvBoats.find(b => b.id === id);
    if (pv) return { ...pv, codigo: pv.nome, numero: '', empresa: 'PASSEIOS_VALE', isPasseiosVale: true };
    return undefined;
  };
  const getCliente = (id: string): any => {
    if (!id) return undefined;
    const found = data?.clients?.find(c => c.id === id);
    if (found) return found;
    if (isPasseiosValeClient(id)) return { id: PASSEIOS_VALE_CLIENT_ID, nome: PASSEIOS_VALE_CLIENT_NAME };
    if (isPecasServicosClient(id)) return { id: PECAS_SERVICOS_CLIENT_ID, nome: PECAS_SERVICOS_CLIENT_NAME };
    if (isInternalMexicano(id)) return { id: MEXICANO_INTERNAL_CLIENT_ID, nome: MEXICANO_INTERNAL_DISPLAY_NAME };
    return undefined;
  };

  const resolveFuelTargetCompany = (boat: any): string => {
    const empStr = String(boat?.empresa || '').toUpperCase();
    if (empStr.includes('VALE') || Boolean(boat?.modeloCota)) {
      return 'Vale Administradora';
    }
    if (empStr.includes('MARINA')) {
      return 'Marina Velho Chico';
    }
    return 'Vale Administradora';
  };

  const sourceTransacoes = liveFuelData ? liveFuelData.transacoes : (data?.transacoes || []);
  const sourceReservations = liveFuelData ? liveFuelData.reservations : (data?.reservations || []);

  // Build ALL revenue fuel transactions before date filtering so deduplication stays accurate even after date edits
  const allDirectTransactions = sourceTransacoes
    .filter(isRevenueFuelTransaction)
    .map((t: any) => {
      const descLower = (t.descricao || '').toLowerCase();
      let pm = t.metodoPagamento;
      let st = t.status;

      if (!pm || pm === 'Pendente' || pm === 'pendente') {
        if (descLower.includes('faturado') || descLower.includes('administradora') || descLower.includes('admin')) {
          pm = 'faturado';
          if (!st || st === 'pendente') st = 'lancado';
        } else if (descLower.includes('crédito') || descLower.includes('credito') || descLower.includes('credit')) {
          pm = 'cartao_credito';
          if (!st || st === 'pendente') st = 'pago';
        } else if (descLower.includes('débito') || descLower.includes('debito')) {
          pm = 'cartao_debito';
          if (!st || st === 'pendente') st = 'pago';
        } else if (descLower.includes('dinheiro') || descLower.includes('caixa')) {
          pm = 'dinheiro';
          if (!st || st === 'pendente') st = 'pago';
        } else if (descLower.includes('pix')) {
          pm = 'pix';
          if (!st || st === 'pendente') st = 'pago';
        }
      }

      const canonicalDate = getCanonicalFuelDate(t) || '';
      const receiptUrl = getFuelReceiptUrl(t);
      const operatorName = getFuelOperator(t);
      const avulsoFlag = isAvulsoFuel(t);

      return {
        ...t,
        data: canonicalDate,
        hora: t.hora || t.metadata?.horaAbastecimento || '',
        comprovanteUrl: receiptUrl,
        operador: operatorName,
        observacao: getFuelObservation(t),
        isAvulso: avulsoFlag,
        identificacaoAvulso: t.identificacaoAvulso || t.metadata?.identificacaoAvulso,
        litrosParsed: getFuelLiters(t),
        metodoPagamento: pm || t.metodoPagamento,
        status: st || t.status
      };
    });

  // Include fuel recorded in non-cancelled reservations (before date filtering)
  const allReservationFuelTransactions = sourceReservations
    .filter((r: any) => {
      if (String(r.status || '').toLowerCase().trim() === 'cancelado') return false;
      const litros = parseFuelLitersValue(r.abastecimentoLitros);
      return litros > 0;
    })
    .map((r: any) => {
      const litros = parseFuelLitersValue(r.abastecimentoLitros);
      const rawResStatus = String(r.abastecimentoStatusCobranca || '').toLowerCase().trim();
      const rawPm = (r.abastecimentoFormaPagamento || '').toLowerCase().trim();
      const partnerType = isPartnerFuelEntity({
        clienteId: r.clienteId,
        embarcacaoId: r.embarcacaoId,
        origem: r.origem,
        metodoPagamento: rawPm,
      });
      const isSemCobranca = rawPm === 'sem_cobranca' || (!partnerType && !rawPm && rawResStatus !== 'pago' && rawResStatus !== 'cobrado');
      const isCobrado = !isSemCobranca && (rawResStatus === 'pago' || rawResStatus === 'cobrado');
      const pm = isSemCobranca
        ? 'sem_cobranca'
        : rawPm || (partnerType === 'passeios_vale' ? 'fatura_passeios_vale' : partnerType === 'pecas_servicos' ? 'fatura_pecas_servicos' : partnerType === 'mexicano' ? 'fatura_mexicano' : 'pix');
      const unitPrice = getFuelPrice(pm, partnerPrices);
      const valorTotal = Number(r.abastecimentoValorTotal) || (litros * unitPrice);
      const rDateYmd = parseYMD(r.data) || parseYMD(r.abastecimentoDataHora) || parseYMD(r.horaChegada) || getTodayStr();
      return {
        id: `res_fuel_${r.id}`,
        reservaId: r.id,
        tipo: 'receita',
        categoria: 'combustivel',
        descricao: isSemCobranca
          ? `Abastecimento Marina (Sem cobrança · Conferir): ${litros}L`
          : `Abastecimento Marina (${getFuelPaymentLabel(pm)}): ${litros}L`,
        valor: valorTotal,
        status: isSemCobranca ? 'pendente' : (isCobrado ? 'pago' : (partnerType ? 'lancado' : 'pendente')),
        metodoPagamento: pm,
        isSemCobranca,
        data: rDateYmd,
        dataEmissao: rDateYmd,
        dataVencimento: rDateYmd,
        clienteId: r.clienteId,
        embarcacaoId: r.embarcacaoId,
        origem: r.origem,
        empresa: 'Marina Velho Chico',
        comprovanteUrl: r.abastecimentoComprovanteUrl || null,
        operador: r.abastecimentoOperador || r.operadorChegada || 'Marinheiro',
        observacao: r.abastecimentoObservacao || '',
        litrosParsed: litros,
        isFromReservation: true,
        reservationRef: r,
        metadata: {
          litros,
          observacao: r.abastecimentoObservacao || '',
          ...(partnerType ? { faturaParceiro: partnerType } : {}),
        },
      };
    });

  const dedupedReservationFuelTransactions = deduplicateReservationFuelTransactions(
    allDirectTransactions,
    allReservationFuelTransactions
  );

  const directTransactions = allDirectTransactions.filter((t: any) => isDateInRange(t.data, startDate, endDate));

  const allTransactions = [
    ...allDirectTransactions,
    ...dedupedReservationFuelTransactions,
  ].filter((t: any) => isDateInRange(t.data, startDate, endDate));

  const fuelTransactions = allTransactions.filter(t => {
    // Boat filter
    if (boatFilter !== 'all') {
      if (boatFilter === 'avulso') {
        if (!isAvulsoFuel(t)) return false;
      } else if (t.embarcacaoId !== boatFilter) {
        return false;
      }
    }

    // Client filter
    if (clientFilter !== 'all' && t.clienteId !== clientFilter) {
      return false;
    }

    // Payment method filter
    if (paymentFilter !== 'all') {
      const pm = (t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase();
      const desc = (t.descricao || '').toLowerCase();
      if (paymentFilter === 'dinheiro') {
        if (pm !== 'dinheiro' && !desc.includes('dinheiro') && !desc.includes('caixa')) return false;
      } else if (paymentFilter === 'pix') {
        if (pm === 'dinheiro' || desc.includes('dinheiro')) return false;
        if (pm !== 'pix' && !desc.includes('pix')) return false;
      } else if (paymentFilter === 'cartao_credito') {
        if (pm !== 'cartao_credito' && !desc.includes('crédito') && !desc.includes('credito') && !desc.includes('credit')) return false;
      } else if (paymentFilter === 'cartao_debito') {
        if (pm !== 'cartao_debito' && !desc.includes('débito') && !desc.includes('debito')) return false;
      } else if (paymentFilter === 'faturado') {
        if (pm !== 'faturado' && !desc.includes('admin') && !desc.includes('faturado') && !desc.includes('administradora')) return false;
      } else if (paymentFilter === 'fatura_passeios_vale') {
        if (pm !== 'fatura_passeios_vale' && t.metadata?.faturaParceiro !== 'passeios_vale' && !isPasseiosValeBoat(t.embarcacaoId)) return false;
      } else if (paymentFilter === 'fatura_mexicano') {
        if (pm !== 'fatura_mexicano' && t.metadata?.faturaParceiro !== 'mexicano' && !isInternalMexicano(t.clienteId)) return false;
      } else if (paymentFilter === 'fatura_pecas_servicos') {
        if (pm !== 'fatura_pecas_servicos' && t.metadata?.faturaParceiro !== 'pecas_servicos' && !isPecasServicosClient(t.clienteId)) return false;
      }
    }

    // Status filter match
    const statusInfo = classifyFuelStatus(t);
    if (statusFilter === 'pago' && !statusInfo.isPaidOrApproved) return false;
    if (statusFilter === 'pendente' && statusInfo.isPaidOrApproved) return false;

    // Search query match
    const term = searchTerm.toLowerCase().trim();
    if (term) {
      const boat = getEmbarcacao(t.embarcacaoId);
      const client = getCliente(t.clienteId);
      const isAvulsoItem = isAvulsoFuel(t);
      const obsText = getFuelObservation(t).toLowerCase();
      const fatNum = String(t.metadata?.faturaNumero || '').toLowerCase();
      const matchesSearch = (
        matchesBoatSearch(searchTerm, boat, client, t) ||
        t.descricao?.toLowerCase().includes(term) ||
        obsText.includes(term) ||
        fatNum.includes(term) ||
        (boat?.nome && boat.nome.toLowerCase().includes(term)) ||
        (client?.nome && client.nome.toLowerCase().includes(term)) ||
        t.identificacaoAvulso?.toLowerCase().includes(term) ||
        (isAvulsoItem && 'avulso'.includes(term)) ||
        t.id?.toLowerCase().includes(term)
      );
      if (!matchesSearch) return false;
    }

    return true;
  }).sort((a, b) => {
    const dCmp = String(b.data || '').localeCompare(String(a.data || ''));
    if (dCmp !== 0) return dCmp;
    return String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''));
  });

  const activeFilterCount = 
    (periodPreset !== 'this_month' ? 1 : 0) +
    (boatFilter !== 'all' ? 1 : 0) +
    (clientFilter !== 'all' ? 1 : 0) +
    (paymentFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (searchTerm.trim() !== '' ? 1 : 0);

  const handleResetFilters = () => {
    handleSelectPeriodPreset('this_month');
    setBoatFilter('all');
    setClientFilter('all');
    setPaymentFilter('all');
    setStatusFilter('all');
    setSearchTerm('');
  };

  let totalLiters = 0;
  let paidLiters = 0;
  let pendingLiters = 0;
  let totalValue = 0;
  let totalPendingValue = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let totalDinheiro = 0;
  let totalPix = 0;
  let totalCredito = 0;
  let totalDebito = 0;
  let totalAdmin = 0;
  let totalParceiros = 0;
  let litersDinheiro = 0;
  let litersPix = 0;
  let litersCredito = 0;
  let litersDebito = 0;
  let litersAdmin = 0;
  let litersParceiros = 0;

  fuelTransactions.forEach(t => {
    const statusInfo = classifyFuelStatus(t);
    const pm = (t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase();
    const desc = (t.descricao || '').toLowerCase();
    const valor = Number(t.valor || 0);
    const itemLiters = getFuelLiters(t);
    const isPartnerItem = statusInfo.isFaturaParceiro || pm === 'fatura_passeios_vale' || pm === 'fatura_mexicano' || pm === 'fatura_pecas_servicos';

    if (statusInfo.isPaidOrApproved) {
      totalValue += valor;
      paidCount += 1;
      paidLiters += itemLiters;
      if (isPartnerItem) {
        totalParceiros += valor;
        litersParceiros += itemLiters;
      } else if (pm === 'dinheiro' || desc.includes('dinheiro') || desc.includes('caixa')) {
        totalDinheiro += valor;
        litersDinheiro += itemLiters;
      } else if (pm === 'faturado' || desc.includes('faturado') || desc.includes('administradora')) {
        totalAdmin += valor;
        litersAdmin += itemLiters;
      } else if (pm === 'cartao_credito' || desc.includes('crédito') || desc.includes('credito') || desc.includes('credit')) {
        totalCredito += valor;
        litersCredito += itemLiters;
      } else if (pm === 'cartao_debito' || desc.includes('débito') || desc.includes('debito')) {
        totalDebito += valor;
        litersDebito += itemLiters;
      } else if (desc.includes('cartão') || desc.includes('cartao') || desc.includes('maquininha')) {
        totalDebito += valor;
        litersDebito += itemLiters;
      } else {
        totalPix += valor;
        litersPix += itemLiters;
      }
    } else {
      totalPendingValue += valor;
      pendingCount += 1;
      pendingLiters += itemLiters;
      if (isPartnerItem) {
        totalParceiros += valor;
        litersParceiros += itemLiters;
      } else if (pm === 'faturado' || desc.includes('faturado') || desc.includes('administradora')) {
        totalAdmin += valor;
        litersAdmin += itemLiters;
      }
    }
    
    totalLiters += itemLiters;
  });

  const toggleSelectAll = () => {
    if (selectedIds.length === fuelTransactions.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(fuelTransactions.map(t => t.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const handleUploadComprovante = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingComprovante(true);
    try {
      const formData = new FormData();
      formData.append('comprovante', file);

      const token = getAuthToken();
      const res = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: formData
      });

      if (!res.ok) throw new Error('Falha no upload');
      const dataRes = await res.json();
      const url = dataRes.url || dataRes.imageUrl;
      if (!url) throw new Error('URL do comprovante não retornada');
      setComprovanteUrl(url);
      toast.success('Comprovante anexado!');
    } catch (err) {
      toast.error('Erro ao enviar comprovante.');
    } finally {
      setIsUploadingComprovante(false);
    }
  };

  const ensureDateInCurrentFilter = (targetDate: string) => {
    if (!targetDate) return;
    if (startDate && targetDate < startDate) {
      setStartDate(targetDate);
      setPeriodPreset('custom');
    }
    if (endDate && targetDate > endDate) {
      setEndDate(targetDate);
      setPeriodPreset('custom');
    }
  };

  const saveFuelTransaction = async (keepModalOpen: boolean) => {
    const isFaturaPsPreview = saleMode === 'embarcacao' && statusCobranca === 'fatura_pecas_servicos';
    if (saleMode === 'embarcacao' || saleMode === 'passeios_vale') {
      if ((!selectedBoatId && !isFaturaPsPreview) || !liters || parseFloat(liters.replace(',', '.')) <= 0) {
        toast.warning(isFaturaPsPreview ? 'Informe os litros abastecidos.' : 'Selecione uma embarcação e informe os litros.');
        return;
      }
    } else {
      if (!liters || parseFloat(liters.replace(',', '.')) <= 0) {
        toast.warning('Informe a quantidade de litros abastecidos.');
        return;
      }
    }

    const effectiveDate = parseYMD(fuelDate) || getTodayStr();
    const litrosNum = parseFloat(liters.replace(',', '.'));
    if (!Number.isFinite(litrosNum) || litrosNum <= 0) {
      toast.warning('Informe uma quantidade de litros válida.');
      return;
    }

    const isAvulso = saleMode === 'avulso';
    const isPvMode = saleMode === 'passeios_vale';
    const isFaturaPv = !isAvulso && (statusCobranca === 'fatura_passeios_vale' || (isPvMode && statusCobranca !== 'pago'));
    const isFaturaMx = !isAvulso && !isPvMode && statusCobranca === 'fatura_mexicano';
    const isFaturaPs = !isAvulso && !isPvMode && statusCobranca === 'fatura_pecas_servicos';
    const isPartnerFatura = isFaturaPv || isFaturaMx || isFaturaPs;
    const isSemCobranca = !isAvulso && !isPartnerFatura && statusCobranca === 'sem_cobranca';
    const isPendenteAdmin = !isAvulso && !isPartnerFatura && !isSemCobranca && statusCobranca === 'pendente';

    const effectivePaymentType = isFaturaPv
      ? 'fatura_passeios_vale'
      : isFaturaMx
        ? 'fatura_mexicano'
        : isFaturaPs
          ? 'fatura_pecas_servicos'
          : isSemCobranca
            ? 'sem_cobranca'
            : isPendenteAdmin
              ? 'faturado'
              : paymentType;

    const effectiveStatus = isPendenteAdmin
      ? 'aguardando_aprovacao'
      : isPartnerFatura
        ? 'lancado'
        : isSemCobranca
          ? 'lancado'
          : 'pago';

    if (effectiveStatus === 'pago' && (!effectivePaymentType || effectivePaymentType === 'sem_cobranca')) {
      toast.warning('Selecione uma forma de pagamento para cobrança imediata.');
      return;
    }

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada. Faça login novamente.');
      return;
    }

    setIsSubmitting(true);

    const tableUnitPrice = getFuelPrice(effectivePaymentType === 'sem_cobranca' ? 'pix' : (effectivePaymentType || 'pix'), partnerPrices);
    const parsedCustomPrice = customUnitPrice.trim() ? parseFloat(customUnitPrice.replace(',', '.')) : NaN;
    const precoPorLitro = Number.isFinite(parsedCustomPrice) && parsedCustomPrice > 0 ? parsedCustomPrice : tableUnitPrice;
    const paymentLabel = isPendenteAdmin
      ? 'Lançado na Administradora'
      : getFuelPaymentLabel(effectivePaymentType || 'pix');
    const valorTotal = Math.round(litrosNum * precoPorLitro * 100) / 100;

    const boat = isAvulso || !selectedBoatId ? null : getEmbarcacao(selectedBoatId);
    const clientId = isFaturaPv
      ? PASSEIOS_VALE_CLIENT_ID
      : isFaturaMx
        ? MEXICANO_INTERNAL_CLIENT_ID
        : isFaturaPs
          ? PECAS_SERVICOS_CLIENT_ID
          : isAvulso
            ? ''
            : (selectedClientId || boat?.donos?.[0] || '');
    const identificacao = avulsoIdentificacao.trim() || 'Visitante Externo';
    const targetCompany = isPendenteAdmin ? resolveFuelTargetCompany(boat) : 'Marina Velho Chico';
    const obsClean = fuelObservacao.trim();
    const operatorClean = fuelOperatorInput.trim() || operadorNome || 'Gerente';
    const horaClean = fuelTime.trim();
    const linkedReserva = selectedReservaId ? sourceReservations.find((r: any) => r.id === selectedReservaId) : null;

    const descricao = isAvulso
      ? `Abastecimento Avulso (${identificacao}): ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L (${paymentLabel})`
      : isFaturaPv
        ? `Abastecimento Passeios do Vale (${boat?.nome || 'Embarcação'}): ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L`
        : isFaturaMx
          ? `Abastecimento El Mexicano (${boat?.nome || 'Embarcação'}): ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L`
          : isFaturaPs
            ? `Abastecimento Peças e Serviços (${boat?.nome || 'Oficina'}): ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L`
            : isPendenteAdmin
              ? `Abastecimento Faturado Administradora: ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L`
              : isSemCobranca
                ? `Abastecimento Marina (Sem cobrança · Conferir): ${litrosNum}L`
                : `Abastecimento Marina (${paymentLabel}): ${litrosNum}L a R$${precoPorLitro.toFixed(2)}/L`;

    const existingForReserva = linkedReserva
      ? sourceTransacoes.find((x: any) => x.reservaId === linkedReserva.id && x.status !== 'cancelado')
      : null;

    const newTransacao: any = {
      id: existingForReserva?.id || (linkedReserva ? `trans_fuel_res_${linkedReserva.id}` : `trans_${Date.now()}`),
      reservaId: linkedReserva?.id || null,
      tipo: 'receita',
      categoria: 'combustivel',
      descricao,
      valor: valorTotal,
      valorOriginal: valorTotal,
      status: effectiveStatus,
      conferenciaStatus: isPendenteAdmin ? 'pendente' : null,
      metodoPagamento: effectivePaymentType,
      data: effectiveDate,
      dataEmissao: effectiveDate,
      dataVencimento: effectiveDate,
      dataPagamento: effectiveStatus === 'pago' ? effectiveDate : null,
      clienteId: clientId || null,
      embarcacaoId: isAvulso ? null : (selectedBoatId || null),
      empresa: targetCompany,
      isAvulso,
      identificacaoAvulso: isAvulso ? identificacao : undefined,
      comprovante: comprovanteUrl,
      comprovanteUrl,
      operadorMarina: operatorClean,
      operador: operatorClean,
      observacao: obsClean || null,
      metadata: {
        litros: litrosNum,
        precoPorLitro,
        dataAbastecimento: effectiveDate,
        ...(horaClean ? { horaAbastecimento: horaClean } : {}),
        observacao: obsClean || null,
        estoqueDescontado: deductStock,
        isAvulso,
        ...(isAvulso ? { identificacaoAvulso: identificacao } : {}),
        ...(isFaturaPv ? { faturaParceiro: 'passeios_vale' } : {}),
        ...(isFaturaMx ? { faturaParceiro: 'mexicano' } : {}),
        ...(isFaturaPs ? { faturaParceiro: 'pecas_servicos' } : {}),
        ...(isPendenteAdmin
          ? {
              sendToGempRequested: true,
              conferencia: {
                status: 'pendente',
                origem: 'MARINA_COMBUSTIVEL',
                empresaOrigem: 'Marina Velho Chico',
                empresaDestinoSugerida: targetCompany,
                enviarAoGempAposAprovacao: true,
                solicitadoPor: operatorClean,
                solicitadoEm: new Date().toISOString(),
                litros: litrosNum,
                precoPorLitro,
                ...(obsClean ? { observacao: obsClean } : {}),
              },
            }
          : {}),
      },
      createdAt: existingForReserva?.createdAt || new Date().toISOString()
    };

    try {
      const saveRes = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: newTransacao })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Falha ao gravar lançamento no servidor.');
      }

      if (linkedReserva) {
        const updatedReserva = {
          ...linkedReserva,
          abastecimentoLitros: litrosNum,
          abastecimentoFormaPagamento: effectivePaymentType,
          abastecimentoStatusCobranca: effectiveStatus === 'pago' ? 'pago' : 'pendente',
          abastecimentoValorTotal: valorTotal,
          abastecimentoComprovanteUrl: comprovanteUrl || linkedReserva.abastecimentoComprovanteUrl || null,
          abastecimentoOperador: operatorClean,
          abastecimentoObservacao: obsClean || null,
          abastecimentoDataHora: horaClean ? `${effectiveDate}T${horaClean}:00` : `${effectiveDate}T12:00:00`,
        };
        await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva, skipAutoFuelTransaction: true })
        }).catch(() => null);
      }

      if (deductStock) {
        const { consumeFuelForEmbarcacao } = await import('../utils/fuelInventory');
        await consumeFuelForEmbarcacao(
          litrosNum,
          isAvulso ? `Avulso (${identificacao})` : isFaturaPs ? (boat?.nome || 'Peças e Serviços (Oficina)') : (boat?.nome || 'Embarcação'),
          operatorClean,
          effectiveDate
        );
      }

      setLiveFuelData((prev) => prev ? ({
        transacoes: [newTransacao, ...prev.transacoes.filter((x: any) => x.id !== newTransacao.id)],
        reservations: linkedReserva
          ? prev.reservations.map((r: any) => r.id === linkedReserva.id ? {
              ...r,
              abastecimentoLitros: litrosNum,
              abastecimentoFormaPagamento: effectivePaymentType,
              abastecimentoStatusCobranca: effectiveStatus === 'pago' ? 'pago' : 'pendente',
              abastecimentoValorTotal: valorTotal,
              abastecimentoObservacao: obsClean || null,
              abastecimentoOperador: operatorClean,
            } : r)
          : prev.reservations,
      }) : prev);

      if (setData) {
        setData((prev: any) => ({
          ...prev,
          transacoes: [newTransacao, ...(prev?.transacoes || []).filter((x: any) => x.id !== newTransacao.id)],
          reservations: linkedReserva
            ? (prev?.reservations || []).map((r: any) => r.id === linkedReserva.id ? {
                ...r,
                abastecimentoLitros: litrosNum,
                abastecimentoFormaPagamento: effectivePaymentType,
                abastecimentoStatusCobranca: effectiveStatus === 'pago' ? 'pago' : 'pendente',
                abastecimentoValorTotal: valorTotal,
                abastecimentoObservacao: obsClean || null,
                abastecimentoOperador: operatorClean,
              } : r)
            : (prev?.reservations || []),
        }));
      }

      ensureDateInCurrentFilter(effectiveDate);

      await logAction(
        isAvulso ? 'Abastecimento Avulso' : isFaturaPv ? 'Abastecimento Passeios do Vale' : isFaturaMx ? 'Abastecimento El Mexicano' : isFaturaPs ? 'Abastecimento Peças e Serviços' : 'Abastecimento Marina',
        `Registrou abastecimento ${isAvulso ? `avulso (${identificacao})` : isFaturaPs ? `de ${boat?.nome || 'Peças e Serviços (Oficina)'}` : `de ${boat?.nome || 'Embarcação'}`} em ${formatDateBR(effectiveDate)} de ${litrosNum}L via ${paymentLabel} (R$ ${valorTotal.toFixed(2)}).${obsClean ? ` Obs: ${obsClean}` : ''}`,
        selectedBoatId || '',
        operatorClean
      );

      toast.success(
        isPendenteAdmin
          ? `Abastecimento de ${formatDateBR(effectiveDate)} enviado para Conferência Admin!`
          : isPartnerFatura
            ? `Abastecimento lançado em aberto para faturamento (${paymentLabel})!`
            : `Abastecimento de ${formatDateBR(effectiveDate)} registrado!`
      );

      if (keepModalOpen) {
        setSelectedBoatId('');
        setSelectedClientId('');
        setSelectedReservaId('');
        setShowAllClientsInCreate(false);
        setShowReservaPicker(false);
        setShowAdvancedOptions(false);
        setAvulsoIdentificacao('');
        setLiters('');
        setCustomUnitPrice('');
        setFuelObservacao('');
        setComprovanteUrl(null);
      } else {
        setIsFuelModalOpen(false);
      }

      void loadFuelPartnerData();
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar abastecimento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveFuelTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveFuelTransaction(false);
  };

  const handleSendToAdmin = async (t: any) => {
    const match = t.descricao ? (t.descricao.match(/:\s*([0-9.,]+)\s*L/i) || t.descricao.match(/([0-9.,]+)\s*L/i)) : null;
    const litrosNum = match ? parseFloat(match[1].replace(',', '.')) : (t.reservationRef?.abastecimentoLitros || 0);

    if (litrosNum <= 0) {
      toast.error('Quantidade de litros inválida.');
      return;
    }

    const pricePerLiter = getFuelPrice('faturado');
    const totalValue = litrosNum * pricePerLiter;
    const boat = getEmbarcacao(t.embarcacaoId);
    const boatName = getBoatCode(boat);
    const targetCompany = resolveFuelTargetCompany(boat);

    const confirmed = await confirm({
      title: 'Enviar para Conferência do Administrador?',
      description: `Confirmar envio de ${litrosNum}L (${boatName}) para ${targetCompany} a R$ ${pricePerLiter.toFixed(2)}/L (Total: R$ ${totalValue.toFixed(2)})? O título passará pela página de Conferência antes de ir ao GEMP.`,
      confirmLabel: 'Confirmar envio',
    });
    if (!confirmed) {
      return;
    }

    setIsSubmitting(true);
    const transacao = {
      id: t.isFromReservation ? `trx_fuel_${Date.now()}` : t.id,
      reservaId: t.reservaId || t.reservationRef?.id || null,
      tipo: 'receita',
      categoria: 'combustivel',
      empresa: targetCompany,
      contaBancariaId: undefined,
      planoContasId: undefined,
      valor: totalValue,
      data: t.data || getTodayStr(),
      dataEmissao: t.data || getTodayStr(),
      dataVencimento: t.data || getTodayStr(),
      dataPagamento: null,
      status: 'aguardando_aprovacao',
      conferenciaStatus: 'pendente',
      metodoPagamento: 'faturado',
      descricao: `Abastecimento Faturado Administradora: ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`,
      clienteId: t.clienteId,
      embarcacaoId: t.embarcacaoId,
      operador: operadorNome || 'Gerente',
      metadata: {
        litros: litrosNum,
        precoPorLitro: pricePerLiter,
        sendToGempRequested: true,
        conferencia: {
          status: 'pendente',
          origem: 'MARINA_COMBUSTIVEL',
          empresaOrigem: 'Marina Velho Chico',
          empresaDestinoSugerida: targetCompany,
          enviarAoGempAposAprovacao: true,
          solicitadoPor: operadorNome || 'Gerente',
          solicitadoEm: new Date().toISOString(),
          litros: litrosNum,
          precoPorLitro: pricePerLiter,
        },
      },
      createdAt: new Date().toISOString()
    };

    try {
      const saveRes = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getAuthToken()}`
        },
        body: JSON.stringify({ action: 'upsert', data: transacao })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Erro ao enviar abastecimento para a administradora.');
      }

      if (t.reservationRef) {
        const updatedReserva = {
          ...t.reservationRef,
          abastecimentoStatusCobranca: 'pendente',
          abastecimentoFormaPagamento: 'faturado',
          abastecimentoValorTotal: totalValue
        };
        await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${getAuthToken()}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva, skipAutoFuelTransaction: true })
        });
      }

      await logAction('Abastecimento Administradora', `Enviou ${litrosNum}L de ${boatName} para conferência (${targetCompany} - R$ ${totalValue.toFixed(2)})`, t.embarcacaoId, operadorNome);
      toast.success('Abastecimento enviado para a fila de Conferência do Administrador (aguardando aprovação antes do GEMP)!');
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error('Erro ao enviar abastecimento para a administradora.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmChargeItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chargeTargetItem) return;

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada. Faça login novamente.');
      return;
    }

    setIsSubmitting(true);
    const t = chargeTargetItem;
    const litrosNum = getFuelLiters(t);

    const isFaturadoCharge = chargePaymentType === 'faturado';
    const isFaturaPvCharge = chargePaymentType === 'fatura_passeios_vale';
    const isFaturaMxCharge = chargePaymentType === 'fatura_mexicano';
    const isFaturaPsCharge = chargePaymentType === 'fatura_pecas_servicos';
    const isPartnerCharge = isFaturaPvCharge || isFaturaMxCharge || isFaturaPsCharge;
    const pricePerLiter = getFuelPrice(chargePaymentType, partnerPrices);
    const paymentLabel = isFaturadoCharge ? 'Enviar para a Administradora' : getFuelPaymentLabel(chargePaymentType);
    const txStatus = isFaturadoCharge ? 'aguardando_aprovacao' : isPartnerCharge ? 'lancado' : 'pago';

    const totalValue = Math.round(litrosNum * pricePerLiter * 100) / 100;
    const boat = getEmbarcacao(t.embarcacaoId);
    const boatName = boat ? getBoatCode(boat) : isFaturaPsCharge ? 'Peças e Serviços (Oficina)' : 'Embarcação';
    const targetCompany = isFaturadoCharge ? resolveFuelTargetCompany(boat) : 'Marina Velho Chico';
    const originalDate = getCanonicalFuelDate(t) || getTodayStr();
    const effectivePayDate = parseYMD(chargePaymentDate) || originalDate;
    const finalReceipt = chargeComprovanteUrl || getFuelReceiptUrl(t) || null;
    const obsClean = chargeObservacao.trim() || getFuelObservation(t) || '';

    const transacao: any = {
      id: t.isFromReservation ? `trans_fuel_res_${t.reservaId || t.reservationRef?.id || Date.now()}` : t.id,
      reservaId: t.reservaId || t.reservationRef?.id || null,
      tipo: 'receita',
      categoria: 'combustivel',
      empresa: targetCompany,
      contaBancariaId: undefined,
      planoContasId: undefined,
      valor: totalValue,
      data: originalDate,
      dataEmissao: originalDate,
      dataVencimento: originalDate,
      dataPagamento: txStatus === 'pago' ? effectivePayDate : null,
      status: txStatus,
      conferenciaStatus: isFaturadoCharge ? 'pendente' : null,
      metodoPagamento: chargePaymentType,
      descricao: `Abastecimento Marina (${paymentLabel}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`,
      clienteId: isFaturaPvCharge ? PASSEIOS_VALE_CLIENT_ID : isFaturaMxCharge ? MEXICANO_INTERNAL_CLIENT_ID : isFaturaPsCharge ? PECAS_SERVICOS_CLIENT_ID : (t.clienteId || null),
      embarcacaoId: t.embarcacaoId || null,
      operador: getFuelOperator(t) || operadorNome || 'Gerente',
      comprovante: finalReceipt,
      comprovanteUrl: finalReceipt,
      metadata: {
        ...(t.metadata && typeof t.metadata === 'object' ? t.metadata : {}),
        litros: litrosNum,
        precoPorLitro: pricePerLiter,
        dataAbastecimento: originalDate,
        observacao: obsClean || null,
        ...(isFaturaPvCharge ? { faturaParceiro: 'passeios_vale' } : {}),
        ...(isFaturaMxCharge ? { faturaParceiro: 'mexicano' } : {}),
        ...(isFaturaPsCharge ? { faturaParceiro: 'pecas_servicos' } : {}),
        ...(isFaturadoCharge
          ? {
              sendToGempRequested: true,
              conferencia: {
                status: 'pendente',
                origem: 'MARINA_COMBUSTIVEL',
                empresaOrigem: 'Marina Velho Chico',
                empresaDestinoSugerida: targetCompany,
                enviarAoGempAposAprovacao: true,
                solicitadoPor: operadorNome || 'Gerente',
                solicitadoEm: new Date().toISOString(),
                litros: litrosNum,
                precoPorLitro: pricePerLiter,
                ...(obsClean ? { observacao: obsClean } : {}),
              },
            }
          : {}),
      },
      createdAt: t.createdAt || new Date().toISOString()
    };

    try {
      const saveRes = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: transacao })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Erro ao salvar cobrança.');
      }

      if (t.reservationRef) {
        const updatedReserva = {
          ...t.reservationRef,
          abastecimentoStatusCobranca: txStatus === 'pago' ? 'pago' : 'pendente',
          abastecimentoFormaPagamento: chargePaymentType,
          abastecimentoValorTotal: totalValue,
          abastecimentoObservacao: obsClean || t.reservationRef.abastecimentoObservacao || null,
          abastecimentoComprovanteUrl: finalReceipt || t.reservationRef.abastecimentoComprovanteUrl
        };
        const resSave = await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva, skipAutoFuelTransaction: true })
        });
        if (!resSave.ok) {
          throw new Error('Erro ao atualizar reserva vinculada.');
        }
      }

      setLiveFuelData((prev) => {
        if (!prev) return prev;
        const updatedTxs = [transacao, ...prev.transacoes.filter((x: any) => x.id !== transacao.id)];
        const updatedRes = t.reservationRef
          ? prev.reservations.map((r: any) => r.id === t.reservationRef.id ? {
              ...r,
              abastecimentoStatusCobranca: txStatus === 'pago' ? 'pago' : 'pendente',
              abastecimentoFormaPagamento: chargePaymentType,
              abastecimentoValorTotal: totalValue,
              abastecimentoComprovanteUrl: finalReceipt || t.reservationRef.abastecimentoComprovanteUrl
            } : r)
          : prev.reservations;
        return { transacoes: updatedTxs, reservations: updatedRes };
      });

      if (setData) {
        setData((prev: any) => {
          const currentTxs = prev?.transacoes || [];
          const updatedTxs = [transacao, ...currentTxs.filter((x: any) => x.id !== transacao.id)];
          const currentRes = prev?.reservations || [];
          const updatedRes = t.reservationRef 
            ? currentRes.map((r: any) => r.id === t.reservationRef.id ? { 
                ...r, 
                abastecimentoStatusCobranca: txStatus === 'pago' ? 'pago' : 'pendente', 
                abastecimentoFormaPagamento: chargePaymentType, 
                abastecimentoValorTotal: totalValue,
                abastecimentoComprovanteUrl: finalReceipt || t.reservationRef.abastecimentoComprovanteUrl
              } : r)
            : currentRes;
          return {
            ...prev,
            transacoes: updatedTxs,
            reservations: updatedRes
          };
        });
      }

      await logAction('Cobrança Combustível', `Registrou cobrança de ${litrosNum}L de ${boatName} via ${paymentLabel} (R$ ${totalValue.toFixed(2)})`, t.embarcacaoId, operadorNome);
      setChargeTargetItem(null);
      toast.success(
        isFaturadoCharge
          ? 'Abastecimento enviado para a Conferência do Administrador/Financeiro!'
          : 'Cobrança realizada com sucesso!'
      );
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar cobrança.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUploadChargeComprovante = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada.');
      return;
    }

    setIsUploadingChargeComprovante(true);
    const formData = new FormData();
    formData.append('comprovante', file);

    try {
      const res = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      if (!res.ok) throw new Error('Falha no upload');
      const json = await res.json();
      const imgUrl = json.url || json.imageUrl;
      if (imgUrl) {
        setChargeComprovanteUrl(imgUrl);
        toast.success('Comprovante anexado!');
      } else {
        toast.error('Erro ao processar arquivo.');
      }
    } catch (err) {
      toast.error('Erro ao enviar comprovante.');
    } finally {
      setIsUploadingChargeComprovante(false);
    }
  };

  const handleDeleteFuel = async (t: any) => {
    const boat = getEmbarcacao(t.embarcacaoId);
    const boatName = isAvulsoFuel(t) ? (t.identificacaoAvulso || 'Venda Avulsa') : getBoatCode(boat);

    const confirmed = await confirm({
      title: `Excluir abastecimento de ${boatName}?`,
      description: 'Tem certeza que deseja excluir este lançamento de abastecimento?',
      confirmLabel: 'Excluir',
      variant: 'destructive',
    });
    if (!confirmed) {
      return;
    }

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada.');
      return;
    }

    setIsSubmitting(true);
    try {
      const litrosARestaurar = getFuelLiters(t);
      const shouldRestoreStock = t.metadata?.estoqueDescontado !== false;

      if (litrosARestaurar > 0 && shouldRestoreStock) {
        await fetch('/api/fuel/restore', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            litros: litrosARestaurar,
            motivo: `Cancelamento de abastecimento de ${boatName}`,
            dataRef: getCanonicalFuelDate(t) || undefined,
          })
        }).catch(err => console.error("Erro ao estornar combustível:", err));
      }

      if (t.id && !t.id.startsWith('res_fuel_')) {
        const delRes = await fetch('/api/financeiro/transacoes/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ action: 'delete', data: t.id })
        });
        if (!delRes.ok) throw new Error('Falha ao excluir transação no servidor.');
      }

      if (t.reservationRef) {
        const updatedReserva = {
          ...t.reservationRef,
          abastecimentoLitros: 0,
          abastecimentoStatusCobranca: null,
          abastecimentoValorTotal: 0
        };
        const resDel = await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
        });
        if (!resDel.ok) throw new Error('Falha ao limpar abastecimento da reserva.');
      }

      setLiveFuelData((prev) => prev ? ({
        transacoes: prev.transacoes.filter((item: any) => item.id !== t.id),
        reservations: prev.reservations.map((r: any) => {
          if (r.id === t.reservaId || r.id === t.reservationRef?.id) {
            return {
              ...r,
              abastecimentoLitros: 0,
              abastecimentoStatusCobranca: null,
              abastecimentoValorTotal: 0
            };
          }
          return r;
        })
      }) : prev);

      if (setData) {
        setData((prev: any) => ({
          ...prev,
          transacoes: (prev?.transacoes || []).filter((item: any) => item.id !== t.id),
          reservations: (prev?.reservations || []).map((r: any) => {
            if (r.id === t.reservaId || r.id === t.reservationRef?.id) {
              return {
                ...r,
                abastecimentoLitros: 0,
                abastecimentoStatusCobranca: null,
                abastecimentoValorTotal: 0
              };
            }
            return r;
          })
        }));
      }

      await logAction('Exclusão de Abastecimento', `Excluiu lançamento de abastecimento (${boatName})`, t.embarcacaoId || '', operadorNome);
      toast.success('Registro excluído com sucesso!');
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao excluir registro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBulkDeleteFuel = async () => {
    if (selectedIds.length === 0) return;
    const confirmed = await confirm({
      title: `Excluir ${selectedIds.length} lançamento(s)?`,
      description: `Tem certeza que deseja excluir os ${selectedIds.length} lançamentos selecionados?`,
      confirmLabel: 'Excluir selecionados',
      variant: 'destructive',
    });
    if (!confirmed) return;

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada.');
      return;
    }

    setIsSubmitting(true);
    try {
      for (const id of selectedIds) {
        const target = fuelTransactions.find(t => t.id === id);
        if (target) {
          const litrosARestaurar = getFuelLiters(target);
          const shouldRestoreStock = target.metadata?.estoqueDescontado !== false;

          if (litrosARestaurar > 0 && shouldRestoreStock) {
            const b = getEmbarcacao(target.embarcacaoId);
            const targetName = isAvulsoFuel(target) ? (target.identificacaoAvulso || 'Venda Avulsa') : getBoatCode(b);
            await fetch('/api/fuel/restore', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                litros: litrosARestaurar,
                motivo: `Cancelamento em massa de abastecimento de ${targetName}`,
                dataRef: getCanonicalFuelDate(target) || undefined,
              })
            }).catch(err => console.error("Erro ao estornar:", err));
          }

          if (target.id && !target.id.startsWith('res_fuel_')) {
            const delRes = await fetch('/api/financeiro/transacoes/save', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({ action: 'delete', data: target.id })
            });
            if (!delRes.ok) throw new Error('Falha ao excluir lançamento.');
          }
          if (target.reservationRef) {
            const updatedReserva = {
              ...target.reservationRef,
              abastecimentoLitros: 0,
              abastecimentoStatusCobranca: null,
              abastecimentoValorTotal: 0
            };
            const resDel = await fetch('/api/db/save', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReserva })
            });
            if (!resDel.ok) throw new Error('Falha ao limpar reserva.');
          }
        }
      }

      const deletedSet = new Set(selectedIds);
      const deletedResIds = new Set(
        fuelTransactions
          .filter(t => deletedSet.has(t.id) && (t.reservaId || t.reservationRef?.id))
          .map(t => t.reservaId || t.reservationRef?.id)
      );
      setLiveFuelData((prev) => prev ? ({
        transacoes: prev.transacoes.filter((item: any) => !deletedSet.has(item.id)),
        reservations: deletedResIds.size > 0
          ? prev.reservations.map((r: any) => deletedResIds.has(r.id) ? {
              ...r,
              abastecimentoLitros: 0,
              abastecimentoStatusCobranca: null,
              abastecimentoValorTotal: 0
            } : r)
          : prev.reservations,
      }) : prev);
      if (setData) {
        setData((prev: any) => ({
          ...prev,
          transacoes: (prev?.transacoes || []).filter((item: any) => !deletedSet.has(item.id)),
        }));
      }
      setSelectedIds([]);
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
      toast.success('Registros selecionados excluídos com sucesso!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir lançamentos selecionados.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEditModal = (t: any) => {
    setEditingItem(t);
    setEditBoatId(t.embarcacaoId && t.embarcacaoId !== 'embarcacao_avulsa' ? t.embarcacaoId : '');
    setEditClientId(t.clienteId && t.clienteId !== 'cliente_avulso' ? t.clienteId : '');
    setEditReservaId(t.reservaId || t.reservationRef?.id || '');
    const avulsoNameFromDesc = t.descricao?.includes('Avulso (')
      ? t.descricao.split('Avulso (')[1]?.split(')')[0]
      : '';
    setEditAvulsoIdentificacao(t.identificacaoAvulso || t.metadata?.identificacaoAvulso || avulsoNameFromDesc || '');
    
    const litersVal = getFuelLiters(t);
    setEditLiters(String(litersVal || ''));
    const unitVal = Number(t.metadata?.precoPorLitro || (litersVal > 0 ? Number(t.valor || 0) / litersVal : 0));
    setEditUnitPrice(unitVal > 0 ? unitVal.toFixed(2) : '');
    
    const pm = (t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase();
    if (pm === 'dinheiro') setEditPaymentType('dinheiro');
    else if (pm === 'cartao_credito') setEditPaymentType('cartao_credito');
    else if (pm === 'cartao_debito') setEditPaymentType('cartao_debito');
    else if (pm === 'faturado') setEditPaymentType('faturado');
    else if (pm === 'fatura_passeios_vale') setEditPaymentType('fatura_passeios_vale');
    else if (pm === 'fatura_mexicano') setEditPaymentType('fatura_mexicano');
    else if (pm === 'fatura_pecas_servicos') setEditPaymentType('fatura_pecas_servicos');
    else if (pm === 'sem_cobranca') setEditPaymentType('sem_cobranca');
    else setEditPaymentType('pix');

    const statusInfo = classifyFuelStatus(t);
    setEditStatus(statusInfo.isPaidOrApproved ? 'pago' : 'pendente');
    setEditDate(getCanonicalFuelDate(t) || getTodayStr());
    setEditTime(t.hora || t.metadata?.horaAbastecimento || '');
    setEditOperator(getFuelOperator(t) || operadorNome || '');
    setEditObservacao(getFuelObservation(t));
  };

  const handleSaveEditItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const isAvulsoItem = isAvulsoFuel(editingItem);
    const isPsEditOptionalBoat = editPaymentType === 'fatura_pecas_servicos';

    if (!editingItem || (!editBoatId && !isAvulsoItem && !isPsEditOptionalBoat) || !editLiters) {
      toast.warning(isAvulsoItem || isPsEditOptionalBoat ? 'Informe a quantidade de litros.' : 'Informe a embarcação e a quantidade de litros.');
      return;
    }

    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada.');
      return;
    }

    const litrosNum = parseFloat(editLiters.replace(',', '.'));
    if (!Number.isFinite(litrosNum) || litrosNum <= 0) {
      toast.warning('Informe uma quantidade de litros válida.');
      return;
    }

    const effectiveEditDate = parseYMD(editDate) || getCanonicalFuelDate(editingItem) || getTodayStr();
    setIsSubmitting(true);

    const basePrice = getFuelPrice(editPaymentType === 'sem_cobranca' ? 'pix' : editPaymentType, partnerPrices);
    const parsedEditUnit = editUnitPrice.trim() ? parseFloat(editUnitPrice.replace(',', '.')) : NaN;
    const pricePerLiter = Number.isFinite(parsedEditUnit) && parsedEditUnit > 0 ? parsedEditUnit : basePrice;
    const paymentLabel = getFuelPaymentLabel(editPaymentType);

    const valorTotal = Math.round(litrosNum * pricePerLiter * 100) / 100;
    const boat = isAvulsoItem ? null : getEmbarcacao(editBoatId);
    const identificacaoEdit = editAvulsoIdentificacao.trim() || editingItem.identificacaoAvulso || 'Visitante Externo';
    const boatName = isAvulsoItem ? `Avulso (${identificacaoEdit})` : (boat ? getBoatCode(boat) : 'Embarcação');

    const oldLiters = getFuelLiters(editingItem);
    const diff = Math.round((litrosNum - oldLiters) * 100) / 100;
    const shouldAdjustStock = editingItem.metadata?.estoqueDescontado !== false;

    if (diff !== 0 && shouldAdjustStock) {
      if (diff > 0) {
        await fetch('/api/fuel/consume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({
            litros: diff,
            barcoNome: boatName,
            operador: editOperator || operadorNome,
            detalhes: 'Ajuste de abastecimento (+)',
            dataRef: effectiveEditDate,
          })
        }).catch(err => console.error(err));
      } else {
        await fetch('/api/fuel/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({
            litros: Math.abs(diff),
            motivo: `Ajuste de abastecimento (-) ${boatName}`,
            dataRef: effectiveEditDate,
          })
        }).catch(err => console.error(err));
      }
    }

    const isFaturaPvEdit = editPaymentType === 'fatura_passeios_vale';
    const isFaturaMxEdit = editPaymentType === 'fatura_mexicano';
    const isFaturaPsEdit = editPaymentType === 'fatura_pecas_servicos';
    const isPartnerEdit = isFaturaPvEdit || isFaturaMxEdit || isFaturaPsEdit;
    const isSemCobrancaEdit = editPaymentType === 'sem_cobranca';
    const isFaturadoEdit = editPaymentType === 'faturado' && editStatus !== 'pago';
    const obsClean = editObservacao.trim();
    const opClean = editOperator.trim() || getFuelOperator(editingItem) || operadorNome || 'Gerente';
    const horaClean = editTime.trim();

    const descricao = isAvulsoItem
      ? `Abastecimento Avulso (${identificacaoEdit}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L (${paymentLabel})`
      : isFaturaPvEdit
        ? `Abastecimento Passeios do Vale (${boat?.nome || 'Embarcação'}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`
        : isFaturaMxEdit
          ? `Abastecimento El Mexicano (${boat?.nome || 'Embarcação'}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`
          : isFaturaPsEdit
            ? `Abastecimento Peças e Serviços (${boat?.nome || 'Oficina'}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`
            : isSemCobrancaEdit
              ? `Abastecimento Marina (Sem cobrança · Conferir): ${litrosNum}L`
              : `Abastecimento Marina (${paymentLabel}): ${litrosNum}L a R$${pricePerLiter.toFixed(2)}/L`;

    const existingMeta = editingItem.metadata && typeof editingItem.metadata === 'object' ? editingItem.metadata : {};
    const nextConferenciaMeta = existingMeta.conferencia
      ? { ...existingMeta.conferencia, litros: litrosNum, precoPorLitro: pricePerLiter, observacao: obsClean || null }
      : undefined;

    const effectiveEditStatus = isSemCobrancaEdit
      ? 'lancado'
      : isFaturadoEdit
        ? 'aguardando_aprovacao'
        : (editStatus === 'pago' ? 'pago' : 'lancado');
    const effectiveReservaStatus = !isSemCobrancaEdit && editStatus === 'pago' ? 'pago' : 'pendente';

    const updatedTrans = {
      ...editingItem,
      id: editingItem.isFromReservation ? `trans_fuel_res_${editReservaId || editingItem.reservaId || Date.now()}` : editingItem.id,
      reservaId: editReservaId || editingItem.reservaId || editingItem.reservationRef?.id || null,
      tipo: 'receita',
      categoria: 'combustivel',
      valor: valorTotal,
      data: effectiveEditDate,
      dataEmissao: effectiveEditDate,
      dataVencimento: effectiveEditDate,
      dataPagamento: !isSemCobrancaEdit && editStatus === 'pago' ? effectiveEditDate : null,
      status: effectiveEditStatus,
      ...(isFaturadoEdit ? { conferenciaStatus: 'pendente' } : isPartnerEdit || isSemCobrancaEdit ? { conferenciaStatus: null } : {}),
      metodoPagamento: editPaymentType,
      descricao,
      clienteId: isFaturaPvEdit ? PASSEIOS_VALE_CLIENT_ID : isFaturaMxEdit ? MEXICANO_INTERNAL_CLIENT_ID : isFaturaPsEdit ? PECAS_SERVICOS_CLIENT_ID : isAvulsoItem ? null : (editClientId || boat?.donos?.[0] || null),
      embarcacaoId: isAvulsoItem ? null : (editBoatId || null),
      empresa: isFaturadoEdit && !isAvulsoItem ? resolveFuelTargetCompany(boat) : (isPartnerEdit ? 'Marina Velho Chico' : (editingItem.empresa || 'Marina Velho Chico')),
      isAvulso: isAvulsoItem,
      identificacaoAvulso: isAvulsoItem ? identificacaoEdit : undefined,
      operador: opClean,
      observacao: obsClean || null,
      comprovante: getFuelReceiptUrl(editingItem),
      comprovanteUrl: getFuelReceiptUrl(editingItem),
      metadata: {
        ...existingMeta,
        litros: litrosNum,
        precoPorLitro: pricePerLiter,
        dataAbastecimento: effectiveEditDate,
        ...(horaClean ? { horaAbastecimento: horaClean } : {}),
        observacao: obsClean || null,
        isAvulso: isAvulsoItem,
        ...(isAvulsoItem ? { identificacaoAvulso: identificacaoEdit } : {}),
        ...(isFaturaPvEdit ? { faturaParceiro: 'passeios_vale' } : isFaturaMxEdit ? { faturaParceiro: 'mexicano' } : isFaturaPsEdit ? { faturaParceiro: 'pecas_servicos' } : {}),
        ...(nextConferenciaMeta ? { conferencia: nextConferenciaMeta } : {}),
      },
      createdAt: editingItem.createdAt || new Date().toISOString()
    };

    try {
      const saveRes = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: updatedTrans })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Erro ao atualizar lançamento.');
      }

      const targetReserva = editReservaId
        ? sourceReservations.find((r: any) => r.id === editReservaId) || editingItem.reservationRef
        : editingItem.reservationRef;
      const updatedReservaPayload = targetReserva ? {
        ...targetReserva,
        abastecimentoLitros: litrosNum,
        abastecimentoStatusCobranca: effectiveReservaStatus,
        abastecimentoFormaPagamento: editPaymentType,
        abastecimentoValorTotal: valorTotal,
        abastecimentoOperador: opClean,
        abastecimentoObservacao: obsClean || null,
      } : null;
      if (updatedReservaPayload) {
        const resSave = await fetch('/api/db/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ type: 'reservations', action: 'upsert', data: updatedReservaPayload, skipAutoFuelTransaction: true })
        });
        if (!resSave.ok) throw new Error('Erro ao atualizar reserva vinculada.');
      }

      setLiveFuelData((prev) => prev ? ({
        transacoes: [updatedTrans, ...prev.transacoes.filter((x: any) => x.id !== updatedTrans.id && x.id !== editingItem.id)],
        reservations: updatedReservaPayload
          ? prev.reservations.map((r: any) => r.id === updatedReservaPayload.id ? updatedReservaPayload : r)
          : prev.reservations,
      }) : prev);

      if (setData) {
        setData((prev: any) => ({
          ...prev,
          transacoes: [updatedTrans, ...(prev?.transacoes || []).filter((x: any) => x.id !== updatedTrans.id && x.id !== editingItem.id)],
          reservations: updatedReservaPayload
            ? (prev?.reservations || []).map((r: any) => r.id === updatedReservaPayload.id ? updatedReservaPayload : r)
            : (prev?.reservations || []),
        }));
      }

      ensureDateInCurrentFilter(effectiveEditDate);
      await logAction('Edição de Abastecimento', `Atualizou abastecimento de ${boatName} em ${formatDateBR(effectiveEditDate)} (${litrosNum}L - R$ ${valorTotal.toFixed(2)})`, editBoatId || '', opClean);
      setEditingItem(null);
      toast.success('Lançamento atualizado com sucesso!');
      void loadFuelPartnerData();
      void loadLiveFuelRegistros();
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar lançamento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const resolveExportDates = () => {
    const today = new Date();
    const todayStr = getTodayStr();
    const fmtDate = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    if (exportPeriodMode === 'screen') {
      return { s: startDate, e: endDate, label: getPeriodLabel() };
    }
    if (exportPeriodMode === 'single_day') {
      const d = exportSingleDate || todayStr;
      return { s: d, e: d, label: `Dia ${d.split('-').reverse().join('/')}` };
    }
    if (exportPeriodMode === 'range') {
      const s = exportStartDate;
      const e = exportEndDate;
      const lbl = s && e ? `${s.split('-').reverse().join('/')} a ${e.split('-').reverse().join('/')}` : s ? `A partir de ${s.split('-').reverse().join('/')}` : e ? `Até ${e.split('-').reverse().join('/')}` : 'Todo o Período';
      return { s, e, label: lbl };
    }
    if (exportPeriodMode === 'today') return { s: todayStr, e: todayStr, label: 'Hoje' };
    if (exportPeriodMode === 'yesterday') {
      const y = new Date(today); y.setDate(y.getDate() - 1);
      const yStr = fmtDate(y);
      return { s: yStr, e: yStr, label: 'Ontem' };
    }
    if (exportPeriodMode === '7days') {
      const d7 = new Date(today); d7.setDate(d7.getDate() - 6);
      return { s: fmtDate(d7), e: todayStr, label: 'Últimos 7 dias' };
    }
    if (exportPeriodMode === '30days') {
      const d30 = new Date(today); d30.setDate(d30.getDate() - 29);
      return { s: fmtDate(d30), e: todayStr, label: 'Últimos 30 dias' };
    }
    if (exportPeriodMode === 'first_half') {
      return { s: `${todayStr.slice(0, 7)}-01`, e: `${todayStr.slice(0, 7)}-15`, label: '1ª Quinzena (01 a 15)' };
    }
    if (exportPeriodMode === 'second_half') {
      const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      return { s: `${todayStr.slice(0, 7)}-16`, e: `${todayStr.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`, label: '2ª Quinzena (16 ao fim)' };
    }
    if (exportPeriodMode === 'this_month') {
      return { s: `${todayStr.slice(0, 7)}-01`, e: todayStr, label: 'Este Mês' };
    }
    if (exportPeriodMode === 'last_month') {
      const lm = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const lastDay = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
      const ym = `${lm.getFullYear()}-${String(lm.getMonth() + 1).padStart(2, '0')}`;
      return { s: `${ym}-01`, e: `${ym}-${String(lastDay).padStart(2, '0')}`, label: 'Mês Passado' };
    }
    return { s: '', e: '', label: 'Todo o Período' };
  };

  const handleExportExcel = async (
    kind: 'abastecimentos' | 'consolidado',
    overrideOpts?: { dataInicio?: string; dataFim?: string; rotuloPeriodo?: string; keepFilters?: boolean; idsOnly?: boolean }
  ) => {
    const token = getAuthToken();
    if (!token) {
      toast.error('Sessão expirada. Faça login novamente para exportar.');
      return;
    }
    setIsExportingExcel(true);
    try {
      const s = overrideOpts ? overrideOpts.dataInicio : startDate;
      const e = overrideOpts ? overrideOpts.dataFim : endDate;
      const keep = overrideOpts ? (overrideOpts.keepFilters !== false) : true;
      const params = new URLSearchParams();
      if (s) params.set('dataInicio', s);
      if (e) params.set('dataFim', e);
      if (overrideOpts?.rotuloPeriodo) params.set('rotuloPeriodo', overrideOpts.rotuloPeriodo);
      if (kind === 'abastecimentos' && keep) {
        if (boatFilter !== 'all') params.set('embarcacaoId', boatFilter);
        if (clientFilter !== 'all') params.set('clienteId', clientFilter);
        if (paymentFilter !== 'all') params.set('formaPagamento', paymentFilter);
        if (statusFilter !== 'all') params.set('status', statusFilter);
        if (searchTerm.trim()) params.set('busca', searchTerm.trim());
        if ((overrideOpts?.idsOnly || !overrideOpts) && selectedIds.length > 0) params.set('ids', selectedIds.join(','));
      }
      const endpoint = kind === 'abastecimentos'
        ? `/api/fuel/export-excel/abastecimentos?${params.toString()}`
        : `/api/fuel/export-excel/consolidado?${params.toString()}`;
      const res = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || 'Erro ao gerar planilha Excel.');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const fileMatch = disp.match(/filename="?([^"]+)"?/i);
      const filename = fileMatch?.[1] || (kind === 'abastecimentos' ? `Relatorio_Abastecimentos_${getTodayStr()}.xlsx` : `Relatorio_Consolidado_Combustivel_${getTodayStr()}.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao exportar Excel.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportSelected = () => {
    const itemsToExport = selectedIds.length > 0 
      ? fuelTransactions.filter(t => selectedIds.includes(t.id))
      : fuelTransactions;

    if (itemsToExport.length === 0) {
      toast.warning('Nenhum registro selecionado para exportar.');
      return;
    }

    // Calculation Metrics for PDF Report
    let totalLiters = 0;
    let totalRevenue = 0;
    let totalPixValue = 0;
    let totalDinheiroValue = 0;
    let totalCreditValue = 0;
    let totalDebitValue = 0;
    let totalAdminValue = 0;
    let totalParceirosValue = 0;
    let totalPixLiters = 0;
    let totalDinheiroLiters = 0;
    let totalCreditLiters = 0;
    let totalDebitLiters = 0;
    let totalAdminLiters = 0;
    let totalParceirosLiters = 0;

    const boatMap: Record<string, { name: string; liters: number; value: number; count: number }> = {};

    itemsToExport.forEach(t => {
      const litersVal = getFuelLiters(t);
      const val = Number(t.valor) || 0;

      totalLiters += litersVal;
      totalRevenue += val;

      const pm = (t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase();
      const desc = (t.descricao || '').toLowerCase();
      const isPartnerItem = pm === 'fatura_passeios_vale' || pm === 'fatura_mexicano' || pm === 'fatura_pecas_servicos' || Boolean(t.metadata?.faturaParceiro);
      if (isPartnerItem) {
        totalParceirosValue += val;
        totalParceirosLiters += litersVal;
      } else if (pm === 'dinheiro' || desc.includes('dinheiro') || desc.includes('caixa')) {
        totalDinheiroValue += val;
        totalDinheiroLiters += litersVal;
      } else if (pm === 'faturado' || desc.includes('faturado') || desc.includes('administradora')) {
        totalAdminValue += val;
        totalAdminLiters += litersVal;
      } else if (pm === 'cartao_credito' || desc.includes('crédito') || desc.includes('credito') || desc.includes('credit')) {
        totalCreditValue += val;
        totalCreditLiters += litersVal;
      } else if (pm === 'cartao_debito' || desc.includes('débito') || desc.includes('debito')) {
        totalDebitValue += val;
        totalDebitLiters += litersVal;
      } else {
        totalPixValue += val;
        totalPixLiters += litersVal;
      }

      const boat = getEmbarcacao(t.embarcacaoId);
      const boatName = isAvulsoFuel(t)
        ? (t.identificacaoAvulso ? `Avulso (${t.identificacaoAvulso})` : 'Venda Avulsa')
        : (boat?.nome || t.reservationRef?.embarcacaoNome || t.reservationRef?.modeloAvulso || 'Embarcação');
      if (!boatMap[boatName]) {
        boatMap[boatName] = { name: boatName, liters: 0, value: 0, count: 0 };
      }
      boatMap[boatName].liters += litersVal;
      boatMap[boatName].value += val;
      boatMap[boatName].count += 1;
    });

    const topBoats = Object.values(boatMap).sort((a, b) => showFinancials ? (b.value - a.value) : (b.liters - a.liters));

    // Build Executive PDF Document HTML window
    const logoSrc = localStorage.getItem('custom_sidebar_logo') || '';
    const nowStr = new Date().toLocaleString('pt-BR');
    const periodStr = getPeriodLabel();

    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      toast.error('Por favor, permita pop-ups no navegador para visualizar e salvar o PDF.');
      return;
    }

    reportWindow.document.write(`
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Relatorio_Abastecimentos_${getTodayStr()}.pdf</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            background: #ffffff;
            margin: 0;
            padding: 16px;
            font-size: 11px;
            line-height: 1.4;
          }
          .header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            border-bottom: 2px solid #2563eb;
            padding-bottom: 12px;
            margin-bottom: 16px;
          }
          .brand {
            display: flex;
            align-items: center;
            gap: 12px;
          }
          .brand img {
            max-height: 44px;
            max-width: 150px;
            object-fit: contain;
          }
          .title-area h1 {
            margin: 0;
            font-size: 18px;
            font-weight: 900;
            color: #0f172a;
            letter-spacing: -0.5px;
          }
          .title-area p {
            margin: 2px 0 0 0;
            font-size: 10px;
            color: #64748b;
            font-weight: 600;
          }
          .meta-box {
            text-align: right;
            font-size: 10px;
            color: #475569;
          }
          .meta-box strong {
            color: #0f172a;
          }

          /* KPI Grid Cards */
          .kpi-grid {
            display: grid;
            grid-template-columns: repeat(${showFinancials ? 4 : 3}, 1fr);
            gap: 10px;
            margin-bottom: 20px;
          }
          .kpi-card {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 10px;
            padding: 10px;
          }
          .kpi-card .label {
            font-size: 9px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #64748b;
            margin-bottom: 3px;
          }
          .kpi-card .val {
            font-size: 16px;
            font-weight: 900;
            color: #0f172a;
          }
          .kpi-card .sub {
            font-size: 9px;
            color: #2563eb;
            font-weight: 700;
            margin-top: 2px;
          }

          /* Charts & Analytics Section */
          .analytics-section {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
            margin-bottom: 20px;
          }
          .chart-box {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            padding: 12px;
          }
          .chart-box h3 {
            margin: 0 0 10px 0;
            font-size: 12px;
            font-weight: 800;
            color: #1e293b;
            border-bottom: 1px solid #f1f5f9;
            padding-bottom: 6px;
          }
          
          /* Progress bar chart */
          .bar-item {
            margin-bottom: 8px;
          }
          .bar-label {
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            font-weight: 700;
            margin-bottom: 2px;
          }
          .bar-bg {
            height: 7px;
            background: #e2e8f0;
            border-radius: 4px;
            overflow: hidden;
          }
          .bar-fill {
            height: 100%;
            border-radius: 4px;
          }
          .bg-pix { background: #2563eb; }
          .bg-cartao_credito { background: #0284c7; }
          .bg-faturado { background: #d97706; }

          /* Table Styling */
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10px;
            margin-top: 8px;
          }
          th {
            background: #f1f5f9;
            color: #475569;
            font-size: 9px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            padding: 7px 8px;
            text-align: left;
            border-bottom: 1px solid #cbd5e1;
          }
          td {
            padding: 7px 8px;
            border-bottom: 1px solid #e2e8f0;
            color: #334155;
          }
          tr:nth-child(even) td {
            background: #f8fafc;
          }
          .badge {
            display: inline-block;
            padding: 2px 6px;
            border-radius: 10px;
            font-size: 9px;
            font-weight: 800;
          }
          .badge-pago { background: #dcfce7; color: #15803d; }
          .badge-pendente { background: #fef3c7; color: #b45309; }
          .badge-vencido { background: #fee2e2; color: #b91c1c; }
          .badge-faturado { background: #dbeafe; color: #1d4ed8; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; }

          .total-row td {
            font-weight: 900;
            background: #eff6ff;
            color: #1e40af;
            border-top: 2px solid #2563eb;
            font-size: 11px;
          }

          .footer {
            margin-top: 24px;
            padding-top: 10px;
            border-top: 1px solid #e2e8f0;
            display: flex;
            justify-content: space-between;
            font-size: 9px;
            color: #94a3b8;
          }

          @media print {
            .no-print { display: none !important; }
            body { padding: 0; }
          }
        </style>
      </head>
      <body>

        <!-- Top Action Bar for Exporting PDF -->
        <div class="no-print" style="background:#0f172a; padding:12px 20px; margin:-16px -16px 16px -16px; display:flex; align-items:center; justify-content:space-between; color:white;">
          <div style="font-weight:bold; font-size:13px;">📄 Relatório de Abastecimentos Prontos para PDF</div>
          <div style="display:flex; gap:10px;">
            <button onclick="window.print()" style="background:#2563eb; color:white; border:none; padding:8px 16px; border-radius:8px; font-weight:bold; cursor:pointer; font-size:12px;">🖨️ Baixar / Salvar PDF</button>
            <button onclick="window.close()" style="background:#334155; color:white; border:none; padding:8px 16px; border-radius:8px; font-weight:bold; cursor:pointer; font-size:12px;">Fechar</button>
          </div>
        </div>

        <!-- Header -->
        <div class="header">
          <div class="brand">
            ${logoSrc ? `<img src="${logoSrc}" alt="Logo" />` : `<div style="font-size:20px; font-weight:900; color:#2563eb;">MARINA ERP</div>`}
            <div class="title-area">
              <h1>Relatório de Abastecimentos</h1>
              <p>${showFinancials ? 'Gestão Executiva de Combustível e Vendas' : 'Controle Operacional de Volumes de Combustível'}</p>
            </div>
          </div>
          <div class="meta-box">
            <div>Data de Emissão: <strong>${nowStr}</strong></div>
            <div>Período: <strong>${periodStr}</strong></div>
            <div>Operador: <strong>${operadorNome || 'Gerente de Marina'}</strong></div>
          </div>
        </div>

        <!-- KPI Cards Grid -->
        <div class="kpi-grid">
          ${showFinancials ? `
          <div class="kpi-card">
            <div class="label">Faturamento Total</div>
            <div class="val">${totalRevenue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</div>
            <div class="sub">${itemsToExport.length} Registros</div>
          </div>
          <div class="kpi-card">
            <div class="label">Volume Total</div>
            <div class="val">${totalLiters.toFixed(1)} L</div>
            <div class="sub">Dispensado na Bomba</div>
          </div>
          <div class="kpi-card">
            <div class="label">Enviar p/ Administradora</div>
            <div class="val">${totalAdminValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</div>
            <div class="sub">${totalAdminLiters.toFixed(1)} L faturados</div>
          </div>
          <div class="kpi-card">
            <div class="label">Recebimentos Diretos (PIX/Din/Cartão)</div>
            <div class="val">${(totalDinheiroValue + totalPixValue + totalDebitValue + totalCreditValue).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</div>
            <div class="sub">${(totalDinheiroLiters + totalPixLiters + totalDebitLiters + totalCreditLiters).toFixed(1)} L recebidos</div>
          </div>
          ` : `
          <div class="kpi-card">
            <div class="label">Volume Total</div>
            <div class="val">${totalLiters.toFixed(1)} L</div>
            <div class="sub">Dispensado na Bomba</div>
          </div>
          <div class="kpi-card">
            <div class="label">Abastecimentos</div>
            <div class="val">${itemsToExport.length}</div>
            <div class="sub">Registros no período</div>
          </div>
          <div class="kpi-card">
            <div class="label">Média por Registro</div>
            <div class="val">${itemsToExport.length > 0 ? (totalLiters / itemsToExport.length).toFixed(1) : '0.0'} L</div>
            <div class="sub">Volume médio abastecido</div>
          </div>
          `}
        </div>

        <!-- Analytics Section (Charts & Breakdown) -->
        <div class="analytics-section">
          <!-- Chart 1: Distribution -->
          <div class="chart-box">
            <h3>${showFinancials ? '📊 Distribuição por Forma de Pagamento' : '📊 Distribuição de Volume por Modalidade'}</h3>
            ${showFinancials ? `
            <div class="bar-item">
              <div class="bar-label">
                <span>Caixa Físico / Dinheiro (R$ ${getFuelPrice("dinheiro").toFixed(2).replace(".", ",")}/L)</span>
                <span>${totalDinheiroValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${totalRevenue > 0 ? Math.round((totalDinheiroValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-pix" style="width: ${totalRevenue > 0 ? (totalDinheiroValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>PIX Digital (R$ ${getFuelPrice("pix").toFixed(2).replace(".", ",")}/L)</span>
                <span>${totalPixValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${totalRevenue > 0 ? Math.round((totalPixValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-pix" style="width: ${totalRevenue > 0 ? (totalPixValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Cartão de Crédito (R$ ${getFuelPrice("cartao_credito").toFixed(2).replace(".", ",")}/L)</span>
                <span>${totalCreditValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${totalRevenue > 0 ? Math.round((totalCreditValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-cartao_credito" style="width: ${totalRevenue > 0 ? (totalCreditValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Cartão de Débito (R$ ${getFuelPrice("cartao_debito").toFixed(2).replace(".", ",")}/L)</span>
                <span>${totalDebitValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${totalRevenue > 0 ? Math.round((totalDebitValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-cartao_credito" style="width: ${totalRevenue > 0 ? (totalDebitValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Enviar p/ Administradora (R$ ${getFuelPrice("faturado").toFixed(2).replace(".", ",")}/L)</span>
                <span>${totalAdminValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${totalRevenue > 0 ? Math.round((totalAdminValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-faturado" style="width: ${totalRevenue > 0 ? (totalAdminValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>

            ${totalParceirosValue > 0 ? `
            <div class="bar-item">
              <div class="bar-label">
                <span>Faturas Parceiros (Passeios do Vale / El Mexicano / Peças)</span>
                <span>${totalParceirosValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} · ${totalParceirosLiters.toFixed(1)} L (${totalRevenue > 0 ? Math.round((totalParceirosValue / totalRevenue) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill" style="background:#0d9488; width: ${totalRevenue > 0 ? (totalParceirosValue / totalRevenue) * 100 : 0}%"></div>
              </div>
            </div>
            ` : ''}
            ` : `
            <div class="bar-item">
              <div class="bar-label">
                <span>Dinheiro</span>
                <span>${totalDinheiroLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalDinheiroLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-pix" style="width: ${totalLiters > 0 ? (totalDinheiroLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>PIX</span>
                <span>${totalPixLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalPixLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-pix" style="width: ${totalLiters > 0 ? (totalPixLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Cartão de Crédito</span>
                <span>${totalCreditLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalCreditLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-cartao_credito" style="width: ${totalLiters > 0 ? (totalCreditLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Cartão de Débito</span>
                <span>${totalDebitLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalDebitLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-cartao_credito" style="width: ${totalLiters > 0 ? (totalDebitLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>

            <div class="bar-item">
              <div class="bar-label">
                <span>Administradora</span>
                <span>${totalAdminLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalAdminLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill bg-faturado" style="width: ${totalLiters > 0 ? (totalAdminLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>

            ${totalParceirosLiters > 0 ? `
            <div class="bar-item">
              <div class="bar-label">
                <span>Parceiros (Passeios do Vale / El Mexicano)</span>
                <span>${totalParceirosLiters.toFixed(1)} L (${totalLiters > 0 ? Math.round((totalParceirosLiters / totalLiters) * 100) : 0}%)</span>
              </div>
              <div class="bar-bg">
                <div class="bar-fill" style="background:#0d9488; width: ${totalLiters > 0 ? (totalParceirosLiters / totalLiters) * 100 : 0}%"></div>
              </div>
            </div>
            ` : ''}
            `}
          </div>

          <!-- Chart 2: Top Boats Breakdown -->
          <div class="chart-box">
            <h3>⛵ Top Embarcações por Volume</h3>
            ${topBoats.slice(0, 4).map(b => `
              <div class="bar-item">
                <div class="bar-label">
                  <span>${b.name} (${b.count}x)</span>
                  <span>${showFinancials ? `${b.liters.toFixed(1)} L - ${b.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : `${b.liters.toFixed(1)} L`}</span>
                </div>
                <div class="bar-bg">
                  <div class="bar-fill bg-pix" style="width: ${totalLiters > 0 ? (b.liters / totalLiters) * 100 : 0}%"></div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- Detailed Transactions Table -->
        <h3 style="font-size:13px; font-weight:800; margin: 0 0 6px 0; color:#1e293b;">📋 Detalhamento dos Lançamentos (${itemsToExport.length})</h3>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Data</th>
              <th>Embarcação</th>
              <th>Cotista / Cliente</th>
              <th>Litros (L)</th>
              ${showFinancials ? '<th>Valor (R$)</th>' : ''}
              <th>Forma de Pagamento</th>
              <th>Observação</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${itemsToExport.map(t => {
              const boat = getEmbarcacao(t.embarcacaoId);
              const client = getCliente(t.clienteId);
              const litersVal = getFuelLiters(t);
              const statusInfo = classifyFuelStatus(t);
              const isFaturado = statusInfo.isFaturado;
              const isPago = statusInfo.isPaidOrApproved;
              const isVencido = statusInfo.isVencido;
              const isAguard = statusInfo.isAwaitingConference;
              const pm = (t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '').toLowerCase();
              const obsText = getFuelObservation(t) || '-';
              
              let pmLabel = getFuelPaymentLabel(pm);
              if (pm === 'faturado') pmLabel = 'Enviar p/ Administradora';

              const badgeCls = isVencido ? 'badge-vencido' : isAguard ? 'badge-faturado' : isPago ? (isFaturado ? 'badge-faturado' : 'badge-pago') : 'badge-pendente';
              const badgeLabel = statusInfo.label;

              return `
                <tr>
                  <td style="font-family:monospace; font-weight:bold; font-size:9px;">#${String(t.id || '').slice(-8)}</td>
                  <td>${formatDateBR(getCanonicalFuelDate(t))}</td>
                  <td><strong>${isAvulsoFuel(t) ? (t.identificacaoAvulso ? `Avulso (${t.identificacaoAvulso})` : 'Venda Avulsa') : (boat?.nome || t.reservationRef?.embarcacaoNome || t.reservationRef?.modeloAvulso || 'Embarcação')}</strong></td>
                  <td>${isAvulsoFuel(t) ? 'Cliente Avulso' : (client?.nome || t.reservationRef?.clienteNome || t.reservationRef?.nomeAvulso || 'N/A')}</td>
                  <td style="font-weight:bold;">${litersVal.toFixed(1)} L</td>
                  ${showFinancials ? `<td style="font-weight:bold;">${Number(t.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>` : ''}
                  <td>${pmLabel}</td>
                  <td>${obsText}</td>
                  <td><span class="badge ${badgeCls}">${badgeLabel}</span></td>
                </tr>
              `;
            }).join('')}
            <tr class="total-row">
              <td colspan="4" style="text-align:right;">TOTAL ACUMULADO:</td>
              <td>${totalLiters.toFixed(1)} L</td>
              ${showFinancials ? `<td>${totalRevenue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>` : ''}
              <td colspan="3"></td>
            </tr>
          </tbody>
        </table>

        <!-- Footer -->
        <div class="footer">
          <div>Documento gerado eletronicamente pelo Marina ERP.</div>
          <div>Relatório Oficial de Gestão</div>
        </div>

        <script>
          // Automatically prompt print dialog when opened
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 400);
          };
        </script>

      </body>
      </html>
    `);
    reportWindow.document.close();
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 text-foreground font-sans relative pb-24">
      
      {/* Outer Card Canvas */}
      <div className="bg-card rounded-3xl p-6 border border-border shadow-xs space-y-6">
        
        {/* Page Top Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-foreground tracking-tight">
              {showFinancials ? 'Financeiro & Abastecimento' : 'Controle de Abastecimentos'}
            </h1>
            <p className="text-xs text-muted-foreground font-medium mt-0.5">
              {showFinancials
                ? 'Gerencie receitas de combustíveis, vendas e controle de bombas da marina.'
                : 'Acompanhe volumes abastecidos, registros e controle de bombas da marina.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Period Selector Button */}
            <div className="relative">
              <Button
                type="button"
                variant={isFilterPanelOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
                onClick={() => setIsFilterPanelOpen(!isFilterPanelOpen)}
                className={
                  isFilterPanelOpen || activeFilterCount > 0
                    ? 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:border-sky-500/30 dark:text-sky-300 dark:hover:bg-sky-500/25'
                    : ''
                }
              >
                <Calendar className="size-4 text-sky-600 dark:text-sky-400" />
                <span>{getPeriodLabel()}</span>
                <ChevronDown className={`size-3.5 transition-transform ${isFilterPanelOpen ? 'rotate-180' : ''}`} />
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={isLoadingLiveFuel}
              onClick={() => {
                void loadLiveFuelRegistros();
                void loadFuelPartnerData();
                if (reloadData) reloadData();
              }}
              title="Atualizar abastecimentos direto do servidor"
            >
              <RefreshCw className={`size-4 text-muted-foreground ${isLoadingLiveFuel ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={isExportingExcel}
              onClick={() => {
                setExportKind(showFinancials ? 'abastecimentos' : 'pdf');
                setExportPeriodMode('screen');
                setExportStartDate(startDate || getTodayStr());
                setExportEndDate(endDate || getTodayStr());
                setExportSingleDate(startDate || getTodayStr());
                setExportModalOpen(true);
              }}
            >
              {isExportingExcel ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              ) : (
                <Download className="size-4 text-muted-foreground" />
              )}
              <span>Exportar</span>
            </Button>

            {/* Partner Prices Button */}
            {showFinancials && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditPvPrice((partnerPrices.passeios_vale ?? 9).toFixed(2));
                  setEditMxPrice((partnerPrices.mexicano ?? 9).toFixed(2));
                  setEditPsPrice((partnerPrices.pecas_servicos ?? 9).toFixed(2));
                  setPricesModalOpen(true);
                }}
                title="Configurar preço por litro de Passeios do Vale, El Mexicano e Peças e Serviços"
              >
                <Settings2 className="size-4 text-muted-foreground" />
                <span className="hidden sm:inline">Preços Parceiros</span>
              </Button>
            )}

            <Button
              type="button"
              onClick={() => {
                const today = getTodayStr();
                setSaleMode('embarcacao');
                setSelectedBoatId('');
                setSelectedClientId('');
                setSelectedReservaId('');
                setShowAllClientsInCreate(false);
                setShowReservaPicker(false);
                setShowAdvancedOptions(false);
                setAvulsoIdentificacao('');
                setLiters('');
                setCustomUnitPrice('');
                setFuelDate(today);
                setFuelTime('');
                setFuelOperatorInput(operadorNome || 'Gerente');
                setFuelObservacao('');
                setDeductStock(true);
                setStatusCobranca('pago');
                setComprovanteUrl(null);
                setPaymentType('pix');
                setIsFuelModalOpen(true);
              }}
            >
              <Plus className="size-4" />
              <span>Registrar Abastecimento</span>
            </Button>
          </div>
        </div>

        {/* Main Tab Switcher: Abastecimentos vs Faturas Parceiros */}
        {showFinancials && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
            <Button
              type="button"
              variant={activeMainTab === 'abastecimentos' ? 'default' : 'secondary'}
              size="sm"
              onClick={() => setActiveMainTab('abastecimentos')}
            >
              <Droplets className="size-3.5" />
              <span>Abastecimentos</span>
            </Button>
            <Button
              type="button"
              variant={activeMainTab === 'faturas' ? 'default' : 'secondary'}
              size="sm"
              onClick={() => {
                setActiveMainTab('faturas');
                void loadFuelPartnerData();
              }}
            >
              <FileText className="size-3.5" />
              <span>Faturas Parceiros (Passeios / Mexicano / Peças)</span>
              {(() => {
                const pendingCnt = directTransactions.filter((tx) => {
                  const st = classifyFuelStatus(tx);
                  return st.isFaturaParceiro && !st.isPaidOrApproved;
                }).length;
                return pendingCnt > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-stone-950 text-[10px] font-black">
                    {pendingCnt}
                  </span>
                ) : null;
              })()}
            </Button>
          </div>
        )}

        {showFinancials && activeMainTab === 'faturas' && (
          <FuelPartnerInvoicesTab
            partnerTransactions={directTransactions.filter((tx) => classifyFuelStatus(tx).isFaturaParceiro)}
            faturas={faturasState}
            boats={data?.boats || []}
            passeiosValeEmbarcacoes={effectivePvBoats}
            contasBancarias={data?.contasBancarias || []}
            operadorNome={operadorNome}
            onRefresh={() => {
              void loadFuelPartnerData();
              if (reloadData) reloadData();
            }}
          />
        )}

        {(!showFinancials || activeMainTab === 'abastecimentos') && (<>

        {/* Quick Period & Quinzena Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/50 border border-border rounded-2xl p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'today', label: 'Hoje' },
              { id: 'first_half', label: '1ª Quinzena (01–15)' },
              { id: 'second_half', label: '2ª Quinzena (16–Fim)' },
              { id: 'this_month', label: 'Este Mês' },
              { id: 'last_month', label: 'Mês Passado' },
            ].map(preset => (
              <Button
                key={preset.id}
                type="button"
                size="xs"
                variant={periodPreset === preset.id ? 'default' : 'outline'}
                onClick={() => handleSelectPeriodPreset(preset.id as FuelPeriodPreset)}
              >
                {preset.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="quick-start-date" className="text-[11px] font-semibold text-muted-foreground">De:</Label>
              <Input
                id="quick-start-date"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPeriodPreset('custom');
                }}
                className="h-8 w-[140px] text-xs cursor-pointer"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Label htmlFor="quick-end-date" className="text-[11px] font-semibold text-muted-foreground">Até:</Label>
              <Input
                id="quick-end-date"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPeriodPreset('custom');
                }}
                className="h-8 w-[140px] text-xs cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Executive KPI Cards */}
        {showFinancials ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <KpiCard
              label="Receita Recebida"
              value={totalValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              icon={<DollarSign />}
              iconTone="success"
              sublabel={`${paidCount} pago${paidCount === 1 ? '' : 's'} · ${getPeriodLabel()}`}
            />
            <KpiCard
              label="Total de Litros"
              value={`${totalLiters.toFixed(1)} L`}
              icon={<Droplets />}
              iconTone="info"
              sublabel={`Média ${fuelTransactions.length > 0 ? (totalLiters / fuelTransactions.length).toFixed(1) : '0.0'} L/reg`}
            />
            <KpiCard
              label="Pendentes / Conferência"
              value={totalPendingValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              icon={<Clock />}
              iconTone="warning"
              sublabel={`${pendingCount} em aberto`}
            />
            <KpiCard
              label="Abastecimentos"
              value={fuelTransactions.length}
              icon={<Ship />}
              iconTone="neutral"
              sublabel={`Ticket ${fuelTransactions.length > 0 ? ((totalValue + totalPendingValue) / fuelTransactions.length).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0,00'}`}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <KpiCard
              label="Total de Litros"
              value={`${totalLiters.toFixed(1)} L`}
              icon={<Droplets />}
              iconTone="info"
              sublabel={getPeriodLabel()}
            />
            <KpiCard
              label="Abastecimentos"
              value={fuelTransactions.length}
              icon={<Ship />}
              iconTone="neutral"
              sublabel={`${paidCount} concluído${paidCount === 1 ? '' : 's'}`}
            />
            <KpiCard
              label="Média por Registro"
              value={`${fuelTransactions.length > 0 ? (totalLiters / fuelTransactions.length).toFixed(1) : '0.0'} L`}
              icon={<Droplets />}
              iconTone="success"
              sublabel="Volume médio abastecido"
            />
            <KpiCard
              label="Em Aberto"
              value={`${pendingLiters.toFixed(1)} L`}
              icon={<Clock />}
              iconTone="warning"
              sublabel={`${pendingCount} registro${pendingCount === 1 ? '' : 's'} pendente${pendingCount === 1 ? '' : 's'}`}
            />
          </div>
        )}

        {/* Breakdown Strip by Payment Method */}
        {showFinancials && fuelTransactions.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {[
              { label: 'Dinheiro (Caixa)', value: totalDinheiro, liters: litersDinheiro, cls: 'bg-emerald-50/70 border-emerald-200/70 text-emerald-900 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300' },
              { label: 'PIX (Digital)', value: totalPix, liters: litersPix, cls: 'bg-cyan-50/70 border-cyan-200/70 text-cyan-900 dark:bg-cyan-500/15 dark:border-cyan-500/30 dark:text-cyan-300' },
              { label: 'Cartão Débito', value: totalDebito, liters: litersDebito, cls: 'bg-sky-50/70 border-sky-200/70 text-sky-900 dark:bg-sky-500/15 dark:border-sky-500/30 dark:text-sky-300' },
              { label: 'Cartão Crédito', value: totalCredito, liters: litersCredito, cls: 'bg-indigo-50/70 border-indigo-200/70 text-indigo-900 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300' },
              { label: 'Administradora', value: totalAdmin, liters: litersAdmin, cls: 'bg-purple-50/70 border-purple-200/70 text-purple-900 dark:bg-purple-500/15 dark:border-purple-500/30 dark:text-purple-300' },
              { label: 'Parceiros (Fatura)', value: totalParceiros, liters: litersParceiros, cls: 'bg-teal-50/70 border-teal-200/70 text-teal-900 dark:bg-teal-500/15 dark:border-teal-500/30 dark:text-teal-300' },
            ].map(item => (
              <div key={item.label} className={`rounded-xl border px-3 py-2 flex flex-col justify-between ${item.cls}`}>
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 truncate">{item.label}</span>
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <span className="text-xs font-black font-mono tabular-nums">
                    {item.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </span>
                  <span className="text-[10px] font-semibold opacity-80 font-mono tabular-nums">{item.liters.toFixed(1)}L</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Search, Filter & Tabs Bar */}
        <div className="space-y-4 pt-2">
          <div className="flex flex-col lg:flex-row items-center justify-between gap-3">
            
            <div className="flex items-center gap-2 w-full lg:w-auto flex-1 max-w-xl">
              {/* Search Bar */}
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Pesquisar por cliente, barco ou detalhes..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-8 h-9 text-xs"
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

              {/* Toggle Filter Panel Button */}
              <Button
                type="button"
                variant={isFilterPanelOpen || activeFilterCount > 0 ? 'default' : 'outline'}
                onClick={() => setIsFilterPanelOpen(!isFilterPanelOpen)}
                className="shrink-0"
              >
                <SlidersHorizontal className="size-4" />
                <span>Filtros</span>
                {activeFilterCount > 0 && (
                  <span className="w-5 h-5 rounded-full bg-primary-foreground text-primary font-extrabold text-[10px] flex items-center justify-center">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </div>

            {/* Status Tabs */}
            <div className="flex items-center gap-1 bg-muted p-1 rounded-xl w-full lg:w-auto overflow-x-auto subtle-scrollbar border border-border/60">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'pago', label: showFinancials ? 'Pagos / Concluídos' : 'Concluídos' },
                { id: 'pendente', label: showFinancials ? 'Faturamento / Pendentes' : 'Pendentes' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id as any)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.id ? 'bg-card text-foreground shadow-2xs font-bold' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

          </div>

          {/* Expandable Filter Panel */}
          {isFilterPanelOpen && (
            <div className="p-4 bg-muted/40 border border-border rounded-2xl space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5 uppercase tracking-wider">
                  <Filter className="w-3.5 h-3.5 text-primary" />
                  <span>Filtros Avançados</span>
                </span>
                {activeFilterCount > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleResetFilters}
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15"
                  >
                    <X className="size-3" />
                    <span>Limpar Filtros</span>
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                
                {/* 1. Período Preset */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Período</span>
                  </Label>
                  <Select
                    value={periodPreset}
                    onValueChange={(val) => handleSelectPeriodPreset(val as any)}
                  >
                    <SelectTrigger className="w-full h-9 text-xs bg-card">
                      <SelectValue placeholder="Selecione o período" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="today">Hoje</SelectItem>
                      <SelectItem value="yesterday">Ontem</SelectItem>
                      <SelectItem value="7days">Últimos 7 dias</SelectItem>
                      <SelectItem value="30days">Últimos 30 dias</SelectItem>
                      <SelectItem value="first_half">1ª Quinzena (01 a 15)</SelectItem>
                      <SelectItem value="second_half">2ª Quinzena (16 ao fim)</SelectItem>
                      <SelectItem value="this_month">Este Mês</SelectItem>
                      <SelectItem value="last_month">Mês Passado</SelectItem>
                      <SelectItem value="all">Todo o Período</SelectItem>
                      <SelectItem value="custom">Personalizado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 2. Embarcação Filter */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <Ship className="w-3.5 h-3.5" />
                    <span>Embarcação</span>
                  </Label>
                  <Combobox
                    options={[
                      { value: 'all', label: 'Todas as Embarcações' },
                      { value: 'avulso', label: 'Apenas Vendas Avulsas / Externas' },
                      ...effectivePvBoats.map((pv) => ({
                        value: pv.id,
                        label: `${pv.nome} (Passeios do Vale)`,
                        sublabel: pv.tipo === 'catamara' ? 'Catamarã' : 'Lancha',
                      })),
                      ...(data?.boats || []).map((boat) => ({
                        value: boat.id,
                        label: getBoatCode(boat),
                        sublabel: boat.vaga ? `Vaga: ${boat.vaga}` : 'Sem Vaga',
                      })),
                    ]}
                    value={boatFilter}
                    onValueChange={(val) => setBoatFilter(val || 'all')}
                    placeholder="Selecione a embarcação..."
                    searchPlaceholder="Pesquisar embarcação..."
                  />
                </div>

                {/* 3. Cliente Filter */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>Cliente</span>
                  </Label>
                  <Combobox
                    options={[
                      { value: 'all', label: 'Todos os Clientes' },
                      ...(data?.clients || []).map((client) => ({
                        value: client.id,
                        label: client.nome,
                        sublabel: client.telefone || undefined,
                      })),
                    ]}
                    value={clientFilter}
                    onValueChange={(val) => setClientFilter(val || 'all')}
                    placeholder="Selecione o cliente..."
                    searchPlaceholder="Pesquisar cliente..."
                  />
                </div>

                {/* 4. Forma de Pagamento Filter */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Forma de Pagamento</span>
                  </Label>
                  <Select
                    value={paymentFilter}
                    onValueChange={(val) => setPaymentFilter(val)}
                  >
                    <SelectTrigger className="w-full h-9 text-xs bg-card">
                      <SelectValue placeholder="Todas as formas" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas as Formas</SelectItem>
                      <SelectItem value="dinheiro">Dinheiro (Caixa Físico)</SelectItem>
                      <SelectItem value="pix">PIX (Conta Digital)</SelectItem>
                      <SelectItem value="cartao_credito">Cartão de Crédito</SelectItem>
                      <SelectItem value="cartao_debito">Cartão de Débito</SelectItem>
                      <SelectItem value="faturado">Administradora (Faturado)</SelectItem>
                      <SelectItem value="fatura_passeios_vale">Fatura Passeios do Vale</SelectItem>
                      <SelectItem value="fatura_mexicano">Fatura El Mexicano</SelectItem>
                      <SelectItem value="fatura_pecas_servicos">Fatura Peças e Serviços</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

              </div>

              {/* Date pickers row always visible so user can pick any date or range directly */}
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
                <div className="flex items-center gap-2">
                  <Label htmlFor="adv-start-date" className="text-[11px] font-semibold text-muted-foreground">De:</Label>
                  <Input
                    id="adv-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    className="h-8 w-[145px] text-xs cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="adv-end-date" className="text-[11px] font-semibold text-muted-foreground">Até:</Label>
                  <Input
                    id="adv-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    className="h-8 w-[145px] text-xs cursor-pointer"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    if (startDate) {
                      setEndDate(startDate);
                      setPeriodPreset('custom');
                    }
                  }}
                >
                  Apenas data inicial
                </Button>
              </div>
            </div>
          )}

          {/* Active Filters Chips Bar */}
          {activeFilterCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-extrabold text-muted-foreground uppercase tracking-wider mr-1">Filtros ativos:</span>
              
              {periodPreset !== 'this_month' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 text-[11px] font-semibold">
                  <span>Período: {getPeriodLabel()}</span>
                  <button type="button" onClick={() => handleSelectPeriodPreset('this_month')} className="hover:opacity-75 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {boatFilter !== 'all' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30 text-[11px] font-semibold">
                  <span>Barco: {boatFilter === 'avulso' ? 'Vendas Avulsas' : (getEmbarcacao(boatFilter)?.nome || boatFilter)}</span>
                  <button type="button" onClick={() => setBoatFilter('all')} className="hover:opacity-75 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {clientFilter !== 'all' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30 text-[11px] font-semibold">
                  <span>Cliente: {getCliente(clientFilter)?.nome || clientFilter}</span>
                  <button type="button" onClick={() => setClientFilter('all')} className="hover:opacity-75 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {paymentFilter !== 'all' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 text-[11px] font-semibold">
                  <span>
                    Pagamento: {
                      paymentFilter === 'dinheiro' ? 'Caixa Físico' :
                      paymentFilter === 'pix' ? 'PIX' :
                      paymentFilter === 'cartao_credito' ? 'Cartão Crédito' :
                      paymentFilter === 'cartao_debito' ? 'Cartão Débito' :
                      paymentFilter === 'faturado' ? 'Administradora' :
                      paymentFilter
                    }
                  </span>
                  <button type="button" onClick={() => setPaymentFilter('all')} className="hover:opacity-75 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {searchTerm.trim() !== '' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted text-foreground border border-border text-[11px] font-semibold">
                  <span>Busca: "{searchTerm}"</span>
                  <button type="button" onClick={() => setSearchTerm('')} className="hover:opacity-75 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer ml-1"
              >
                Limpar tudo
              </button>
            </div>
          )}

        </div>

        {/* Unified Data Table (Mobile Responsive) */}
        <div className="bg-card border border-border rounded-2xl md:rounded-3xl overflow-hidden shadow-xs">
          {fuelTransactions.length === 0 ? (
            <EmptyState
              icon={<Droplets />}
              title="Nenhum registro encontrado"
              description="Tente ajustar ou limpar os filtros de busca."
              action={
                activeFilterCount > 0 ? (
                  <Button type="button" variant="secondary" size="sm" onClick={handleResetFilters}>
                    Limpar Filtros
                  </Button>
                ) : undefined
              }
              className="border-0 rounded-none py-16"
            />
          ) : (
            <div className="flex flex-col">
              {/* Header Row (Hidden on Small Screens) */}
              <div className="hidden md:grid grid-cols-[minmax(0,3.5fr)_minmax(0,2.5fr)_minmax(0,2.5fr)_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_50px] gap-4 px-5 py-3.5 bg-muted/50 border-b border-border">
                <div className="flex items-center gap-3">
                  <Checkbox
                    checked={selectedIds.length > 0 && selectedIds.length === fuelTransactions.length}
                    onCheckedChange={toggleSelectAll}
                  />
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Embarcação / Ref</span>
                </div>
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Cliente / Data</span>
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  {showFinancials ? 'Valor (Litros)' : 'Volume (Litros)'}
                </span>
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Status</span>
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Pagamento</span>
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase text-right pr-2 col-span-2">Ações</span>
              </div>

              {/* Rows */}
              <div className="divide-y divide-border/60">
                {fuelTransactions.map(t => {
                  const boat = getEmbarcacao(t.embarcacaoId);
                  const client = getCliente(t.clienteId);
                  const isSelected = selectedIds.includes(t.id);
                  const isAvulsoItem = isAvulsoFuel(t);
                  const avulsoDetail = t.identificacaoAvulso || (t.descricao?.includes('Avulso (') ? t.descricao.split('Avulso (')[1]?.split(')')[0] : 'Visitante Externo');
                  const litersVal = getFuelLiters(t);
                  const statusInfo = classifyFuelStatus(t);
                  const isAwaitingConference = statusInfo.isAwaitingConference;
                  const isItemCobrado = statusInfo.isPaidOrApproved;
                  const displayDate = formatDateBR(getCanonicalFuelDate(t));
                  const displayOperator = getFuelOperator(t);

                  const StatusBadge = () => (
                      statusInfo.badgeVariant === 'conference' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 tracking-tight shrink-0 border border-amber-200/70 dark:border-amber-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                            {statusInfo.label}
                        </span>
                      ) : statusInfo.badgeVariant === 'overdue' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 tracking-tight shrink-0 border border-rose-200/70 dark:border-rose-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                            {statusInfo.label}
                        </span>
                      ) : isItemCobrado ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 tracking-tight shrink-0 border border-emerald-200/60 dark:border-emerald-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            {statusInfo.label}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 tracking-tight shrink-0 border border-amber-200/60 dark:border-amber-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                            {statusInfo.label}
                        </span>
                      )
                  );

                  const renderRowMenu = (trigger: React.ReactNode) => (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => handleOpenEditModal(t)}>
                          <SquarePen className="size-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Editar</span>
                        </DropdownMenuItem>
                        {t.comprovanteUrl && (
                          <DropdownMenuItem onClick={() => setModalComprovante(t.comprovanteUrl)}>
                            <FileText className="size-3.5 text-sky-600 dark:text-sky-400" />
                            <span>Ver Recibo</span>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => handleDeleteFuel(t)}
                        >
                          <Trash2 className="size-3.5" />
                          <span>Apagar</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  );

                  return (
                    <div
                      key={t.id}
                      className={`group flex flex-col md:grid md:grid-cols-[minmax(0,3.5fr)_minmax(0,2.5fr)_minmax(0,2.5fr)_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_50px] gap-3 md:gap-4 p-4 md:px-5 md:py-3.5 transition-colors ${
                        isSelected ? 'bg-sky-50/60 dark:bg-sky-500/10' : 'hover:bg-muted/40'
                      }`}
                    >
                      {/* Embarcação / Identificação (Desktop + Shared Mobile Top Row) */}
                      <div className="flex items-start md:items-center gap-3">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleSelectOne(t.id)}
                          className="shrink-0 mt-1 md:mt-0"
                        />

                        <div className="flex bg-muted border border-border rounded-xl w-10 h-10 md:hidden shrink-0 items-center justify-center">
                            {isAvulsoItem ? <Zap className="w-5 h-5 text-indigo-500 dark:text-indigo-400" /> : <Droplets className="w-5 h-5 text-sky-500 dark:text-sky-400" />}
                        </div>

                        <div className="flex flex-col min-w-0 justify-center">
                          <span className="text-[14px] md:text-[13px] font-medium tracking-tight text-foreground truncate flex items-center gap-1.5">
                            <span className="truncate">
                              {isAvulsoItem
                                ? 'Abst. Avulso'
                                : (boat
                                    ? getBoatCode(boat)
                                    : (statusInfo.partnerType === 'pecas_servicos'
                                        ? 'Peças e Serviços (Oficina)'
                                        : (t.reservationRef?.embarcacaoNome || t.reservationRef?.modeloAvulso || 'Embarcação')))}
                            </span>
                            {statusInfo.partnerType === 'passeios_vale' && (
                              <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 dark:bg-teal-500/15 dark:border-teal-500/30 dark:text-teal-300 text-[9px] font-bold shrink-0">
                                Passeios
                              </span>
                            )}
                            {statusInfo.partnerType === 'mexicano' && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300 text-[9px] font-bold shrink-0">
                                Mexicano
                              </span>
                            )}
                            {statusInfo.partnerType === 'pecas_servicos' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300 text-[9px] font-bold shrink-0">
                                Peças e Serviços
                              </span>
                            )}
                          </span>

                          {/* Mobile subtitle rendering */}
                          <span className="md:hidden text-[12px] text-muted-foreground block truncate leading-tight">
                            {isAvulsoItem ? (avulsoDetail || 'Visitante Externo') : (client?.nome || t.reservationRef?.clienteNome || t.reservationRef?.nomeAvulso || 'N/A')}
                          </span>

                          <span className="hidden md:flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono truncate">
                            <span>{isAvulsoItem ? (avulsoDetail || 'Visitante Externo') : `#${t.id.substring(t.id.length - 8)}`}</span>
                            {t.metadata?.faturaNumero && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 text-[9px] font-bold">
                                {t.metadata.faturaNumero}
                              </span>
                            )}
                            {(t.reservaId || t.reservationRef?.id) && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] text-indigo-600 dark:text-indigo-400 font-sans font-semibold" title="Vinculado a reserva">
                                <Link2 className="w-2.5 h-2.5" /> Res.
                              </span>
                            )}
                          </span>

                          {getFuelObservation(t) && (
                            <span className="text-[11px] text-muted-foreground italic truncate mt-0.5" title={getFuelObservation(t)}>
                              Obs: {getFuelObservation(t)}
                            </span>
                          )}
                        </div>

                        {/* Mobile Status placed right natively */}
                        <div className="md:hidden ml-auto">
                            <StatusBadge />
                        </div>
                      </div>

                      {/* Desktop Client / Date */}
                      <div className="hidden md:flex flex-col min-w-0 justify-center">
                        <span className="text-[13px] tracking-tight text-foreground truncate">
                          {isAvulsoItem ? 'Cliente Avulso' : (client?.nome || t.reservationRef?.clienteNome || t.reservationRef?.nomeAvulso || 'N/A')}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {displayDate} {t.hora ? `às ${t.hora}` : ''}
                        </span>
                      </div>

                      {/* Value / Quantities (Mobile boxed, Desktop inline) */}
                      <div className="flex justify-between items-center md:flex-col md:items-start md:justify-center p-3 md:p-0 bg-muted/40 md:bg-transparent rounded-2xl md:rounded-none border border-border/70 md:border-transparent mt-1 md:mt-0">
                          <div className="flex flex-col">
                            <span className="text-[10px] md:hidden text-muted-foreground uppercase tracking-wider font-semibold mb-0.5">
                              {showFinancials ? 'Valor & Volume' : 'Volume'}
                            </span>
                            {showFinancials ? (
                              <>
                                <span className="text-[14px] md:text-[13px] font-semibold text-foreground tracking-tight tabular-nums">
                                  {Number(t.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </span>
                                <span className="text-[12px] md:text-[11px] text-indigo-600 dark:text-indigo-400 font-medium md:text-muted-foreground border md:border-transparent border-indigo-200/60 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/15 md:bg-transparent md:dark:bg-transparent px-1.5 md:px-0 py-0.5 md:py-0 rounded-md md:rounded-none self-start md:self-auto mt-1 md:mt-0 tabular-nums">
                                  {litersVal.toFixed(1)} Litros
                                </span>
                              </>
                            ) : (
                              <span className="text-[14px] md:text-[13px] font-semibold text-foreground tracking-tight tabular-nums">
                                {litersVal.toFixed(1)} Litros
                              </span>
                            )}
                          </div>

                          <div className="md:hidden text-right flex flex-col items-end">
                            <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-0.5 block">Data</span>
                            <span className="text-[12px] font-mono text-foreground">{displayDate}</span>
                            <span className="text-[11px] text-muted-foreground block">{t.hora ? `${t.hora}` : ''}</span>
                          </div>
                      </div>

                      {/* Status (Desktop) */}
                      <div className="hidden md:flex flex-col justify-center items-start">
                        <StatusBadge />
                      </div>

                      {/* Payment Mode */}
                      <div className="flex items-center md:flex-col md:items-start md:justify-center gap-2 md:gap-0 p-3 md:p-0 bg-muted/40 md:bg-transparent rounded-2xl md:rounded-none border border-border/70 md:border-transparent -mt-1 md:mt-0">
                        <Wallet className="w-4 h-4 md:w-3.5 md:h-3.5 text-muted-foreground shrink-0 inline-block md:hidden mb-0.5" />
                        <span className="text-[12px] text-foreground tracking-tight truncate flex items-center md:gap-1.5 flex-1">
                          <Wallet className="w-3.5 h-3.5 text-muted-foreground shrink-0 hidden md:inline-block" />
                          {getFuelPaymentLabel(t.metodoPagamento || t.reservationRef?.abastecimentoFormaPagamento || '') || 'Não Informado'}
                        </span>
                        {displayOperator && (
                          <span className="text-[11px] text-muted-foreground font-medium truncate flex items-center gap-1 mt-0 md:mt-0.5 bg-card md:bg-transparent px-1.5 md:px-0 py-0.5 md:py-0 rounded border md:border-transparent border-border" title="Operador">
                              <User className="w-3 h-3 shrink-0 opacity-70" />
                              {displayOperator}
                          </span>
                        )}
                      </div>

                      {/* Actions (Unified approach for Mobile and Desktop Actions) */}
                      <div className="flex items-center justify-end md:justify-end md:ml-auto md:col-span-2 mt-1 md:mt-0 w-full gap-2">
                        {/* Mobile Actions */}
                        <div className="md:hidden flex w-full gap-2">
                            {showFinancials && (statusInfo.isFaturaParceiro && !isItemCobrado && !t.isFromReservation ? (
                                <Button
                                    type="button"
                                    variant="success"
                                    onClick={() => {
                                        setQuickBaixaTx(t);
                                        setQuickBaixaDate(getTodayStr());
                                        setQuickBaixaMetodo('pix');
                                        setQuickBaixaObs('');
                                    }}
                                    className="flex-1 h-10"
                                >
                                    <CheckCircle2 className="size-4" /> Dar Baixa
                                </Button>
                            ) : (!isItemCobrado && !isAwaitingConference) && (
                                <Button
                                    type="button"
                                    onClick={() => {
                                        setChargeTargetItem(t);
                                        setChargePaymentType(t.metodoPagamento === 'cartao_credito' ? 'cartao_credito' : t.metodoPagamento === 'faturado' ? 'faturado' : t.metodoPagamento === 'fatura_passeios_vale' ? 'fatura_passeios_vale' : t.metodoPagamento === 'fatura_mexicano' ? 'fatura_mexicano' : t.metodoPagamento === 'fatura_pecas_servicos' ? 'fatura_pecas_servicos' : 'pix');
                                        setChargePaymentDate(getCanonicalFuelDate(t) || getTodayStr());
                                        setChargeObservacao(getFuelObservation(t));
                                        setChargeComprovanteUrl(getFuelReceiptUrl(t));
                                    }}
                                    className="flex-1 h-10"
                                >
                                    <Droplets className="size-4" /> Cobrar
                                </Button>
                            ))}

                            {renderRowMenu(
                              <Button
                                type="button"
                                variant="secondary"
                                className={`${!showFinancials || isItemCobrado ? 'flex-1' : 'w-12'} h-10`}
                              >
                                <MoreVertical className="size-4" />
                                {(!showFinancials || isItemCobrado) && <span>Mais Opções</span>}
                              </Button>
                            )}
                        </div>

                        {/* Desktop Actions */}
                        <div className="hidden md:flex relative items-center gap-2">
                            {showFinancials && (statusInfo.isFaturaParceiro && !isItemCobrado && !t.isFromReservation ? (
                              <Button
                                type="button"
                                variant="success"
                                size="xs"
                                onClick={() => {
                                  setQuickBaixaTx(t);
                                  setQuickBaixaDate(getTodayStr());
                                  setQuickBaixaMetodo('pix');
                                  setQuickBaixaObs('');
                                }}
                              >
                                <CheckCircle2 className="size-3.5" />
                                <span>Dar Baixa</span>
                              </Button>
                            ) : (
                              <Button
                                  type="button"
                                  size="xs"
                                  variant={isAwaitingConference || isItemCobrado ? 'outline' : 'default'}
                                  onClick={() => {
                                    if (!isItemCobrado && !isAwaitingConference) {
                                      setChargeTargetItem(t);
                                      setChargePaymentType(
                                        t.metodoPagamento === 'cartao_credito'
                                          ? 'cartao_credito'
                                          : t.metodoPagamento === 'faturado'
                                            ? 'faturado'
                                            : t.metodoPagamento === 'fatura_passeios_vale'
                                              ? 'fatura_passeios_vale'
                                              : t.metodoPagamento === 'fatura_mexicano'
                                                ? 'fatura_mexicano'
                                                : t.metodoPagamento === 'fatura_pecas_servicos'
                                                  ? 'fatura_pecas_servicos'
                                                  : 'pix'
                                      );
                                      setChargePaymentDate(getCanonicalFuelDate(t) || getTodayStr());
                                      setChargeObservacao(getFuelObservation(t));
                                      setChargeComprovanteUrl(getFuelReceiptUrl(t));
                                    }
                                  }}
                                  disabled={isItemCobrado || isAwaitingConference}
                                  className={
                                    isAwaitingConference
                                      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 disabled:opacity-100'
                                      : isItemCobrado
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 disabled:opacity-100'
                                        : ''
                                  }
                              >
                                  {isAwaitingConference ? (
                                    <>
                                      <Clock className="size-3.5 text-amber-600 dark:text-amber-400" />
                                      <span>Em Conferência</span>
                                    </>
                                  ) : (
                                    <>
                                      {isItemCobrado ? <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" /> : <Droplets className="size-3.5" />}
                                      <span>{isItemCobrado ? 'Cobrado' : 'Cobrar'}</span>
                                    </>
                                  )}
                              </Button>
                            ))}

                            {renderRowMenu(
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="rounded-full"
                                aria-label="Mais ações"
                              >
                                <MoreVertical className="size-4" />
                              </Button>
                            )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        </>)}

      </div>

      {/* Floating Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:bottom-6 z-50 bg-stone-950 dark:bg-card border border-stone-800 dark:border-border text-white dark:text-foreground shadow-2xl rounded-2xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between sm:justify-start gap-2 sm:gap-3 animate-slide-up-fast">
          <span className="text-xs font-black">{selectedIds.length} Selecionado(s)</span>
          <div className="h-4 w-[1px] bg-stone-700 dark:bg-border"></div>
          
          {showFinancials && (
            <Button
              type="button"
              variant="success"
              size="xs"
              onClick={() => handleExportExcel('abastecimentos')}
              disabled={isExportingExcel}
            >
              <FileSpreadsheet className="size-3.5" />
              <span>Excel (.xlsx)</span>
            </Button>
          )}

          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={handleExportSelected}
          >
            <Download className="size-3.5 text-sky-500" />
            <span>PDF</span>
          </Button>

          <Button
            type="button"
            variant="destructive"
            size="xs"
            onClick={handleBulkDeleteFuel}
          >
            <Trash2 className="size-3.5" />
            <span>Apagar</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setSelectedIds([])}
            className="text-stone-400 hover:text-white dark:text-muted-foreground dark:hover:text-foreground ml-1"
            title="Limpar seleção"
          >
            <X className="size-4" />
          </Button>
        </div>
      )}

      {/* Modal Comprovante */}
      <Dialog
        open={Boolean(modalComprovante)}
        onOpenChange={(open) => {
          if (!open) setModalComprovante(null);
        }}
      >
        <DialogContent className="max-w-lg p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border pr-12">
            <DialogTitle>Comprovante de Pagamento</DialogTitle>
            <DialogDescription>Visualização do anexo enviado para este lançamento.</DialogDescription>
          </DialogHeader>
          <div className="p-6 bg-muted/40">
            {modalComprovante && (
              <img src={modalComprovante} alt="Comprovante" className="w-full rounded-xl border border-border shadow-xs" />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* New Fuel Record Modal */}
      <Dialog open={isFuelModalOpen} onOpenChange={setIsFuelModalOpen}>
        <DialogContent className="sm:max-w-[580px] p-0 gap-0 overflow-hidden max-h-[92dvh] flex flex-col">
          {/* Modal Header */}
          <DialogHeader className="px-6 py-4 border-b border-border pr-12 shrink-0 bg-card">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold tracking-tight">
              {saleMode === 'avulso' ? (
                <Zap className="size-4 text-primary shrink-0" />
              ) : (
                <Droplets className="size-4 text-primary shrink-0" />
              )}
              <span>Lançar Abastecimento</span>
            </DialogTitle>
            <DialogDescription className="sr-only">
              Registre a saída de combustível e defina a condição de cobrança.
            </DialogDescription>
          </DialogHeader>

          {/* Pinned Mode Switcher */}
          <div className="px-6 py-3 border-b border-border/60 bg-muted/20 shrink-0">
            <div className="grid grid-cols-3 p-1 bg-muted/80 rounded-lg gap-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSaleMode('embarcacao');
                  setSelectedBoatId('');
                  setSelectedClientId('');
                  setSelectedReservaId('');
                  setShowReservaPicker(false);
                  setStatusCobranca('pago');
                  if (!paymentType || ['fatura_passeios_vale', 'fatura_pecas_servicos'].includes(paymentType)) setPaymentType('pix');
                  setCustomUnitPrice('');
                }}
                className={`h-8 rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  saleMode === 'embarcacao'
                    ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                <Ship className="size-3.5 shrink-0" />
                <span>Marina</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleMode('passeios_vale');
                  setSelectedBoatId(effectivePvBoats[0]?.id || '');
                  setSelectedClientId(PASSEIOS_VALE_CLIENT_ID);
                  setSelectedReservaId('');
                  setShowReservaPicker(false);
                  setStatusCobranca('fatura_passeios_vale');
                  setPaymentType('fatura_passeios_vale');
                  setCustomUnitPrice((partnerPrices.passeios_vale ?? 9).toFixed(2));
                }}
                className={`h-8 rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  saleMode === 'passeios_vale'
                    ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                <Anchor className="size-3.5 shrink-0" />
                <span className="truncate">Passeios do Vale</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleMode('avulso');
                  setSelectedReservaId('');
                  setShowReservaPicker(false);
                  setStatusCobranca('pago');
                  if (!paymentType || ['faturado', 'fatura_passeios_vale', 'fatura_mexicano', 'fatura_pecas_servicos', 'sem_cobranca'].includes(paymentType)) {
                    setPaymentType('pix');
                  }
                  setCustomUnitPrice('');
                }}
                className={`h-8 rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  saleMode === 'avulso'
                    ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                <Zap className="size-3.5 shrink-0" />
                <span>Avulso</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveFuelTransaction} className="flex flex-col flex-1 min-h-0">
            <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1 subtle-scrollbar">
              {/* Block 1: Identificação (Quem e Quando) */}
              <div className="space-y-3.5">
                {saleMode === 'avulso' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="avulso-id" className="text-xs font-medium text-foreground">
                      Identificação do Jet / Visitante{' '}
                      <span className="text-muted-foreground font-normal">(opcional)</span>
                    </Label>
                    <Input
                      id="avulso-id"
                      type="text"
                      value={avulsoIdentificacao}
                      onChange={(e) => setAvulsoIdentificacao(e.target.value)}
                      placeholder="Ex: Jet Sea-Doo Amarelo"
                    />
                  </div>
                ) : saleMode === 'passeios_vale' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Embarcação *</Label>
                      <Select
                        value={selectedBoatId || '__none__'}
                        onValueChange={(val) => setSelectedBoatId(val === '__none__' ? '' : val)}
                      >
                        <SelectTrigger className="w-full h-9 text-xs font-medium">
                          <SelectValue placeholder="Selecione a embarcação..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Selecione a embarcação...</SelectItem>
                          {effectivePvBoats.map((pv) => (
                            <SelectItem key={pv.id} value={pv.id}>
                              {pv.nome} ({pv.tipo === 'catamara' ? 'Catamarã' : 'Lancha'})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Cliente</Label>
                      <div className="h-9 px-3 rounded-md border border-border/80 bg-muted/40 text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                        <Anchor className="size-3.5 shrink-0" />
                        <span className="truncate">Passeios do Vale</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">
                        {statusCobranca === 'fatura_pecas_servicos' ? (
                          <>Embarcação <span className="text-muted-foreground font-normal">(opcional / oficina)</span></>
                        ) : (
                          'Embarcação *'
                        )}
                      </Label>
                      <Combobox
                        clearable
                        options={(data?.boats || []).map((b) => ({
                          value: b.id,
                          label: getBoatCode(b),
                          sublabel: b.vaga ? `Vaga: ${b.vaga}` : 'Sem Vaga',
                        }))}
                        value={selectedBoatId}
                        onValueChange={(boatId) => {
                          setSelectedBoatId(boatId);
                          if (statusCobranca === 'fatura_pecas_servicos') return;
                          const b = getEmbarcacao(boatId);
                          if (b?.donos?.[0]) {
                            setSelectedClientId(b.donos[0]);
                            if (isInternalMexicano(b.donos[0])) {
                              setStatusCobranca('fatura_mexicano');
                              setPaymentType('fatura_mexicano');
                              setCustomUnitPrice((partnerPrices.mexicano ?? 9).toFixed(2));
                            }
                          } else {
                            setSelectedClientId('');
                          }
                        }}
                        placeholder={statusCobranca === 'fatura_pecas_servicos' ? 'Consumo Oficina / Geral (opc.)' : 'Selecione o barco...'}
                        searchPlaceholder="Pesquisar barco..."
                      />
                    </div>

                    <div className="space-y-1.5">
                      {statusCobranca === 'fatura_pecas_servicos' ? (
                        <>
                          <Label className="text-xs font-medium text-foreground">Cliente</Label>
                          <div className="h-9 px-3 rounded-md border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/15 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <Wrench className="size-3.5 shrink-0" />
                            <span className="truncate">{PECAS_SERVICOS_CLIENT_NAME}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <Label className="text-xs font-medium text-foreground">Cotista / Cliente *</Label>
                            <label
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                              title="Incluir todos os clientes, inclusive El Mexicano"
                            >
                              <Checkbox
                                checked={showAllClientsInCreate}
                                onCheckedChange={(checked) => setShowAllClientsInCreate(checked === true)}
                              />
                              <span>Todos</span>
                            </label>
                          </div>
                          <Combobox
                            clearable
                            disabled={!selectedBoatId && !showAllClientsInCreate}
                            options={(data?.clients || [])
                              .filter((c) => {
                                if (showAllClientsInCreate) return true;
                                const selectedBoat = getEmbarcacao(selectedBoatId);
                                if (!selectedBoat) return true;
                                if (selectedBoat.donos && Array.isArray(selectedBoat.donos) && selectedBoat.donos.length > 0) {
                                  return selectedBoat.donos.includes(c.id);
                                }
                                return true;
                              })
                              .map((c) => ({
                                value: c.id,
                                label: c.nome,
                                sublabel: isInternalMexicano(c.id)
                                  ? 'Interno (Fatura El Mexicano)'
                                  : isPecasServicosClient(c)
                                    ? 'Parceiro (Fatura Peças e Serviços)'
                                    : (c.cota ? `Cota ${c.cota}` : c.cpf ? `CPF: ${c.cpf}` : undefined),
                              }))}
                            value={selectedClientId}
                            onValueChange={(val) => {
                              setSelectedClientId(val);
                              if (isInternalMexicano(val)) {
                                setStatusCobranca('fatura_mexicano');
                                setPaymentType('fatura_mexicano');
                                setCustomUnitPrice((partnerPrices.mexicano ?? 9).toFixed(2));
                              } else if (isPecasServicosClient(val)) {
                                setStatusCobranca('fatura_pecas_servicos');
                                setPaymentType('fatura_pecas_servicos');
                                setCustomUnitPrice((partnerPrices.pecas_servicos ?? 9).toFixed(2));
                              }
                            }}
                            placeholder={(!selectedBoatId && !showAllClientsInCreate) ? 'Selecione o barco...' : 'Selecione o cotista...'}
                            searchPlaceholder="Pesquisar cotista/cliente..."
                          />
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Date / Time / Reserva Row */}
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-3">
                  <div className={`space-y-1.5 ${saleMode !== 'avulso' ? 'sm:col-span-4' : 'sm:col-span-6'}`}>
                    <Label htmlFor="fuel-date" className="text-xs font-medium text-foreground">Data *</Label>
                    <Input
                      id="fuel-date"
                      type="date"
                      required
                      value={fuelDate}
                      onChange={(e) => setFuelDate(e.target.value)}
                      className="cursor-pointer tabular-nums"
                    />
                  </div>
                  <div className={`space-y-1.5 ${saleMode !== 'avulso' ? 'sm:col-span-3' : 'sm:col-span-6'}`}>
                    <Label htmlFor="fuel-time" className="text-xs font-medium text-foreground">
                      Hora <span className="text-muted-foreground font-normal">(opc.)</span>
                    </Label>
                    <Input
                      id="fuel-time"
                      type="time"
                      value={fuelTime}
                      onChange={(e) => setFuelTime(e.target.value)}
                      className="cursor-pointer tabular-nums"
                    />
                  </div>
                  {saleMode !== 'avulso' && (
                    <div className="space-y-1.5 col-span-2 sm:col-span-5">
                      <Label className="text-xs font-medium text-foreground">
                        Reserva <span className="text-muted-foreground font-normal">(opc.)</span>
                      </Label>
                      {selectedReservaId ? (
                        <div className="h-9 w-full px-3 rounded-md border border-primary/40 bg-primary/5 text-primary text-xs font-medium flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setShowReservaPicker((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 min-w-0 cursor-pointer"
                            aria-expanded={showReservaPicker}
                          >
                            <Link2 className="size-3.5 shrink-0" />
                            <span className="truncate">Reserva vinculada</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReservaId('');
                              setShowReservaPicker(false);
                            }}
                            aria-label="Remover vínculo com reserva"
                            className="p-0.5 rounded hover:bg-primary/15 cursor-pointer shrink-0"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={showReservaPicker}
                          onClick={() => setShowReservaPicker((prev) => !prev)}
                          className="h-9 w-full px-3 rounded-md border border-dashed border-border bg-card hover:bg-muted/40 text-xs text-muted-foreground hover:text-foreground flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <Link2 className="size-3.5 shrink-0" />
                            <span>Vincular reserva</span>
                          </span>
                          {showReservaPicker ? (
                            <ChevronUp className="size-3.5 shrink-0" />
                          ) : (
                            <ChevronDown className="size-3.5 shrink-0" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Reservation Combobox (disclosure) */}
                {saleMode !== 'avulso' && (showReservaPicker || selectedReservaId) && (
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-[11px] font-medium text-muted-foreground">
                        Buscar reserva por data, barco ou cliente
                      </Label>
                      {!selectedReservaId && (
                        <button
                          type="button"
                          onClick={() => setShowReservaPicker(false)}
                          className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Ocultar
                        </button>
                      )}
                    </div>
                    <Combobox
                      clearable
                      options={[
                        { value: '__none__', label: 'Sem vínculo com reserva...' },
                        ...(sourceReservations)
                          .filter((r: any) => r.status !== 'cancelado')
                          .filter((r: any) => {
                            if (saleMode === 'passeios_vale') {
                              return r.origem === 'passeios_vale' || isPasseiosValeBoat(r.embarcacaoId) || isPasseiosValeClient(r.clienteId);
                            }
                            if (selectedBoatId && r.embarcacaoId !== selectedBoatId) return false;
                            return true;
                          })
                          .sort((a: any, b: any) => String(b.data || '').localeCompare(String(a.data || '')))
                          .slice(0, 120)
                          .map((r: any) => {
                            const rb = getEmbarcacao(r.embarcacaoId);
                            const rc = getCliente(r.clienteId);
                            const rDate = formatDateBR(r.data);
                            return {
                              value: r.id,
                              label: `${rDate} · ${rb ? getBoatCode(rb) : (r.modeloAvulso || 'Barco')} · ${rc?.nome || r.nomeAvulso || 'Cliente'}`,
                              sublabel: r.abastecimentoLitros
                                ? `Já possui ${r.abastecimentoLitros}L`
                                : (r.origem === 'passeios_vale' ? 'Passeios do Vale' : r.origem === 'comercial' ? 'El Mexicano' : r.periodo || ''),
                            };
                          }),
                      ]}
                      value={selectedReservaId || '__none__'}
                      onValueChange={(rawId) => {
                        const resId = rawId === '__none__' ? '' : rawId;
                        setSelectedReservaId(resId);
                        if (!resId) return;
                        const r = sourceReservations.find((x: any) => x.id === resId);
                        if (!r) return;
                        if (r.embarcacaoId) setSelectedBoatId(r.embarcacaoId);
                        if (r.clienteId) setSelectedClientId(r.clienteId);
                        if (r.data) setFuelDate(parseYMD(r.data) || fuelDate);
                        if (r.abastecimentoLitros && !liters) setLiters(String(r.abastecimentoLitros));
                        if (r.abastecimentoObservacao && !fuelObservacao) setFuelObservacao(String(r.abastecimentoObservacao));
                        const pType = isPartnerFuelEntity({ clienteId: r.clienteId, embarcacaoId: r.embarcacaoId, origem: r.origem });
                        if (pType === 'passeios_vale') {
                          setSaleMode('passeios_vale');
                          setStatusCobranca('fatura_passeios_vale');
                          setPaymentType('fatura_passeios_vale');
                          setCustomUnitPrice((partnerPrices.passeios_vale ?? 9).toFixed(2));
                        } else if (pType === 'mexicano') {
                          setSaleMode('embarcacao');
                          setStatusCobranca('fatura_mexicano');
                          setPaymentType('fatura_mexicano');
                          setCustomUnitPrice((partnerPrices.mexicano ?? 9).toFixed(2));
                        } else if (pType === 'pecas_servicos') {
                          setSaleMode('embarcacao');
                          setSelectedClientId(PECAS_SERVICOS_CLIENT_ID);
                          setStatusCobranca('fatura_pecas_servicos');
                          setPaymentType('fatura_pecas_servicos');
                          setCustomUnitPrice((partnerPrices.pecas_servicos ?? 9).toFixed(2));
                        }
                      }}
                      placeholder="Buscar reserva por data, barco ou cliente..."
                      searchPlaceholder="Digite data, barco ou cliente..."
                    />
                  </div>
                )}
              </div>

              {/* Block 2: Volume e Cobrança */}
              <div className="pt-4 border-t border-border/60 space-y-4">
                {/* Litros & Valor/Litro */}
                <div className={`grid ${showFinancials ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                  <div className="space-y-1.5">
                    <Label htmlFor="fuel-liters" className="text-xs font-medium text-foreground">Litros *</Label>
                    <div className="relative">
                      <Input
                        id="fuel-liters"
                        type="text"
                        inputMode="decimal"
                        pattern="[0-9]*[.,]?[0-9]*"
                        value={liters}
                        onChange={(e) => setLiters(e.target.value.replace(',', '.'))}
                        className="font-mono text-base font-semibold h-10 pr-8 tabular-nums"
                        placeholder="0,0"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground pointer-events-none">
                        L
                      </span>
                    </div>
                  </div>
                  {showFinancials && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="fuel-unit-price" className="text-xs font-medium text-foreground">Valor / Litro</Label>
                        {customUnitPrice.trim() && (
                          <button
                            type="button"
                            onClick={() => setCustomUnitPrice('')}
                            className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Padrão
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground pointer-events-none">
                          R$
                        </span>
                        <Input
                          id="fuel-unit-price"
                          type="text"
                          inputMode="decimal"
                          value={customUnitPrice}
                          onChange={(e) => setCustomUnitPrice(e.target.value.replace(',', '.'))}
                          placeholder={getFuelPrice(paymentType === 'sem_cobranca' ? 'pix' : (paymentType || 'pix'), partnerPrices).toFixed(2)}
                          className="font-mono text-base font-semibold h-10 pl-9 tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Condição de Cobrança */}
                {saleMode === 'passeios_vale' && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">Condição de cobrança</Label>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-muted/60 rounded-lg border border-border/60">
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('fatura_passeios_vale');
                          setPaymentType('fatura_passeios_vale');
                          setCustomUnitPrice((partnerPrices.passeios_vale ?? 9).toFixed(2));
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer ${
                          statusCobranca === 'fatura_passeios_vale'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Fatura Passeios
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('pago');
                          setPaymentType('pix');
                          setCustomUnitPrice('');
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer ${
                          statusCobranca === 'pago'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Pago no ato (exceção)
                      </button>
                    </div>
                  </div>
                )}

                {saleMode === 'embarcacao' && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">Condição de cobrança</Label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 bg-muted/60 rounded-lg border border-border/60">
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('pago');
                          if (!paymentType || ['faturado', 'fatura_passeios_vale', 'fatura_mexicano', 'fatura_pecas_servicos', 'sem_cobranca'].includes(paymentType)) setPaymentType('pix');
                          setCustomUnitPrice('');
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          statusCobranca === 'pago'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Pago no ato
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('pendente');
                          setPaymentType('faturado');
                          setCustomUnitPrice(getFuelPrice('faturado').toFixed(2));
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          statusCobranca === 'pendente'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Administradora
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('fatura_mexicano');
                          setPaymentType('fatura_mexicano');
                          setCustomUnitPrice((partnerPrices.mexicano ?? 9).toFixed(2));
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          statusCobranca === 'fatura_mexicano'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Fatura Mexicano
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('fatura_pecas_servicos');
                          setPaymentType('fatura_pecas_servicos');
                          setSelectedClientId(PECAS_SERVICOS_CLIENT_ID);
                          setCustomUnitPrice((partnerPrices.pecas_servicos ?? 9).toFixed(2));
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          statusCobranca === 'fatura_pecas_servicos'
                            ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200 shadow-xs ring-1 ring-amber-300 dark:ring-amber-500/40 font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Fatura Peças
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusCobranca('sem_cobranca');
                          setPaymentType('sem_cobranca');
                          setCustomUnitPrice('');
                        }}
                        className={`h-8 px-2 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          statusCobranca === 'sem_cobranca'
                            ? 'bg-background text-foreground shadow-xs ring-1 ring-border font-semibold'
                            : 'text-muted-foreground hover:text-foreground font-medium'
                        }`}
                      >
                        Sem cobrança
                      </button>
                    </div>
                  </div>
                )}

                {/* Forma de Pagamento OR Compact 1-line Info Strip */}
                {saleMode !== 'avulso' && statusCobranca === 'pendente' ? (
                  <div className="px-3 py-2 rounded-lg bg-muted/50 border border-border/70 text-xs text-muted-foreground flex items-center gap-2">
                    <Building2 className="size-3.5 shrink-0 text-foreground/70" />
                    <span>Contas a Receber na Vale Administradora · venc. {formatDateBR(fuelDate)} · vai para Conferência.</span>
                  </div>
                ) : saleMode !== 'avulso' && (statusCobranca === 'fatura_passeios_vale' || statusCobranca === 'fatura_mexicano' || statusCobranca === 'fatura_pecas_servicos') ? (
                  <div className="px-3 py-2 rounded-lg bg-muted/50 border border-border/70 text-xs text-muted-foreground flex items-center gap-2">
                    <FileText className="size-3.5 shrink-0 text-foreground/70" />
                    <span>
                      Lançamento em aberto na Marina · agrupar em Faturas Parceiros ({statusCobranca === 'fatura_passeios_vale' ? 'Passeios do Vale' : statusCobranca === 'fatura_pecas_servicos' ? 'Peças e Serviços' : 'El Mexicano'}).
                    </span>
                  </div>
                ) : saleMode !== 'avulso' && statusCobranca === 'sem_cobranca' ? (
                  <div className="px-3 py-2 rounded-lg bg-muted/50 border border-border/70 text-xs text-muted-foreground flex items-center gap-2">
                    <Clock className="size-3.5 shrink-0 text-foreground/70" />
                    <span>Consumo registrado com cobrança pendente para definir depois.</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">Forma de pagamento</Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: 'dinheiro', icon: Banknote, label: 'Dinheiro' },
                        { id: 'pix', icon: QrCode, label: 'PIX' },
                        { id: 'cartao_debito', icon: CreditCard, label: 'Débito' },
                        { id: 'cartao_credito', icon: CreditCard, label: 'Crédito' },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        const isSelected = paymentType === opt.id;
                        return (
                          <label
                            key={opt.id}
                            className={`h-9 px-2.5 rounded-lg border text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-primary bg-primary/10 text-primary font-semibold'
                                : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50 font-medium'
                            }`}
                          >
                            <input
                              type="radio"
                              name="payment"
                              value={opt.id}
                              checked={isSelected}
                              onChange={() => setPaymentType(opt.id as any)}
                              className="sr-only"
                            />
                            <Icon className="size-3.5 shrink-0" />
                            <span>{opt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Block 3: Observação & Opções Secundárias */}
              <div className="pt-4 border-t border-border/60 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="fuel-obs" className="text-xs font-medium text-foreground">
                    Observação <span className="text-muted-foreground font-normal">(opcional)</span>
                  </Label>
                  <Textarea
                    id="fuel-obs"
                    rows={2}
                    value={fuelObservacao}
                    onChange={(e) => setFuelObservacao(e.target.value)}
                    placeholder="Ex: Após passeio, tanque completo..."
                    className="resize-none text-sm"
                  />
                </div>

                {/* Compact Action / Disclosure Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <label className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-muted/50 text-xs font-medium text-foreground inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                      {isUploadingComprovante ? (
                        <>
                          <Loader2 className="size-3.5 text-muted-foreground animate-spin" />
                          <span>Enviando...</span>
                        </>
                      ) : comprovanteUrl ? (
                        <>
                          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Comprovante anexado</span>
                        </>
                      ) : (
                        <>
                          <Upload className="size-3.5 text-muted-foreground" />
                          <span>Anexar comprovante</span>
                        </>
                      )}
                      <input
                        type="file"
                        className="hidden"
                        accept="image/*,.pdf"
                        onChange={handleUploadComprovante}
                        disabled={isUploadingComprovante}
                      />
                    </label>
                    {comprovanteUrl && !isUploadingComprovante && (
                      <button
                        type="button"
                        onClick={() => setComprovanteUrl(null)}
                        aria-label="Remover comprovante"
                        className="h-8 w-8 rounded-lg border border-border bg-card hover:bg-muted/50 text-muted-foreground hover:text-foreground inline-flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-expanded={showAdvancedOptions}
                    onClick={() => setShowAdvancedOptions((prev) => !prev)}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span>Operador e estoque</span>
                    {!deductStock && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[10px] font-semibold">
                        Sem baixa
                      </span>
                    )}
                    {showAdvancedOptions ? (
                      <ChevronUp className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                  </button>
                </div>

                {showAdvancedOptions && (
                  <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div className="space-y-1.5">
                      <Label htmlFor="fuel-operator" className="text-xs font-medium text-foreground">
                        Operador / Responsável
                      </Label>
                      <Input
                        id="fuel-operator"
                        type="text"
                        value={fuelOperatorInput}
                        onChange={(e) => setFuelOperatorInput(e.target.value)}
                        placeholder="Nome do operador..."
                      />
                    </div>
                    <label className="h-9 px-3 rounded-md border border-border/80 bg-muted/30 flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <Checkbox
                        checked={deductStock}
                        onCheckedChange={(checked) => setDeductStock(checked === true)}
                      />
                      <span>Descontar do estoque da marina</span>
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* Pinned Footer with Live Total + Actions */}
            {(() => {
              const l = parseFloat(liters.replace(',', '.') || '0');
              const effPm = statusCobranca === 'fatura_passeios_vale'
                ? 'fatura_passeios_vale'
                : statusCobranca === 'fatura_mexicano'
                  ? 'fatura_mexicano'
                  : statusCobranca === 'fatura_pecas_servicos'
                    ? 'fatura_pecas_servicos'
                    : statusCobranca === 'pendente'
                      ? 'faturado'
                      : (paymentType === 'sem_cobranca' ? 'pix' : (paymentType || 'pix'));
              const customNum = customUnitPrice.trim() ? parseFloat(customUnitPrice.replace(',', '.')) : NaN;
              const p = Number.isFinite(customNum) && customNum > 0 ? customNum : getFuelPrice(effPm, partnerPrices);
              const tot = l * p;
              const boatOptional = saleMode === 'avulso' || statusCobranca === 'fatura_pecas_servicos';
              const isSaveDisabled = isSubmitting || (!boatOptional ? (!selectedBoatId || !liters) : (!liters || parseFloat(liters.replace(',', '.') || '0') <= 0));

              return (
                <div className="px-6 py-3.5 border-t border-border bg-muted/25 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-col">
                    {showFinancials ? (
                      <>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {l > 0 ? `${l.toFixed(1).replace('.', ',')} L × R$ ${p.toFixed(2).replace('.', ',')}` : 'Total estimado'}
                        </span>
                        <span className="text-lg font-bold font-mono tracking-tight text-foreground tabular-nums leading-tight">
                          {tot.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-muted-foreground">Volume a registrar</span>
                        <span className="text-lg font-bold font-mono tracking-tight text-foreground tabular-nums leading-tight">
                          {l.toFixed(1).replace('.', ',')} L
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsFuelModalOpen(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isSaveDisabled}
                      onClick={() => saveFuelTransaction(true)}
                    >
                      Salvar e novo
                    </Button>
                    <Button
                      type="submit"
                      variant="default"
                      size="sm"
                      isLoading={isSubmitting}
                      disabled={isSaveDisabled}
                    >
                      {!isSubmitting && <Save className="size-3.5" />}
                      <span>
                        {statusCobranca === 'pendente'
                          ? 'Enviar p/ Admin'
                          : statusCobranca === 'fatura_passeios_vale' || statusCobranca === 'fatura_mexicano' || statusCobranca === 'fatura_pecas_servicos'
                            ? 'Lançar fatura'
                            : 'Registrar'}
                      </span>
                    </Button>
                  </div>
                </div>
              );
            })()}
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Cobrar / Enviar para Administradora */}
      {showFinancials && (
      <Dialog
        open={Boolean(chargeTargetItem)}
        onOpenChange={(open) => {
          if (!open) setChargeTargetItem(null);
        }}
      >
        <DialogContent className="max-w-md p-0 gap-0 overflow-hidden max-h-[92dvh] flex flex-col">
          {chargeTargetItem && (() => {
            const t = chargeTargetItem;
            const match = t.descricao ? (t.descricao.match(/:\s*([0-9.,]+)\s*L/i) || t.descricao.match(/([0-9.,]+)\s*L/i)) : null;
            const litrosNum = match ? parseFloat(match[1].replace(',', '.')) : (t.reservationRef?.abastecimentoLitros || 0);
            const boat = getEmbarcacao(t.embarcacaoId);
            const client = getCliente(t.clienteId);

            const preco = getFuelPrice(chargePaymentType, partnerPrices);
            const totalCalc = litrosNum * preco;

            return (
              <>
                <DialogHeader className="px-5 py-4 border-b border-border pr-12 shrink-0">
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Droplets className="size-5 text-sky-600 dark:text-sky-400" />
                    <span>Cobrança de Combustível</span>
                  </DialogTitle>
                  <DialogDescription>Escolha a modalidade de cobrança e confirme o lançamento.</DialogDescription>
                </DialogHeader>

                <form onSubmit={handleConfirmChargeItem} className="p-5 space-y-4 overflow-y-auto flex-1 subtle-scrollbar">
                  <div className="bg-sky-50 border border-sky-200 dark:bg-sky-500/15 dark:border-sky-500/30 rounded-xl p-4 space-y-1">
                    <div className="flex justify-between items-center text-xs font-semibold text-sky-900 dark:text-sky-200">
                      <span>Embarcação: {boat?.nome || 'M99'}</span>
                      <span className="font-mono text-sm font-black tabular-nums">{litrosNum} Litros</span>
                    </div>
                    <div className="text-xs text-sky-700 dark:text-sky-300 font-medium">
                      Cliente: {client?.nome || 'Cliente'}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="block tracking-tight">Selecione a Modalidade de Cobrança *</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        { id: 'dinheiro', icon: Banknote, label: 'Dinheiro', desc: 'Caixa físico', color: 'emerald', price: getFuelPrice('dinheiro') },
                        { id: 'pix', icon: QrCode, label: 'PIX', desc: 'Transferência imediata', color: 'cyan', price: getFuelPrice('pix') },
                        { id: 'cartao_debito', icon: CreditCard, label: 'Débito', desc: 'Maquininha', color: 'blue', price: getFuelPrice('cartao_debito') },
                        { id: 'cartao_credito', icon: CreditCard, label: 'Crédito', desc: 'Maquininha', color: 'indigo', price: getFuelPrice('cartao_credito') },
                        ...(chargeTargetItem?.isAvulso ? [] : [
                          { id: 'faturado', icon: Building2, label: 'Administradora', desc: 'Venc. data registro', color: 'purple', price: getFuelPrice('faturado') },
                          { id: 'fatura_passeios_vale', icon: Anchor, label: 'Fatura Passeios', desc: 'Passeios do Vale', color: 'cyan', price: getFuelPrice('fatura_passeios_vale', partnerPrices) },
                          { id: 'fatura_mexicano', icon: Ship, label: 'Fatura Mexicano', desc: 'El Mexicano', color: 'indigo', price: getFuelPrice('fatura_mexicano', partnerPrices) },
                          { id: 'fatura_pecas_servicos', icon: Wrench, label: 'Fatura Peças', desc: 'Peças e Serviços', color: 'amber', price: getFuelPrice('fatura_pecas_servicos', partnerPrices) },
                        ])
                      ].map(opt => {
                        const Icon = opt.icon;
                        const isSelected = chargePaymentType === opt.id;

                        const colorMap: Record<string, string> = {
                          emerald: isSelected ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-500/20 ring-1 ring-emerald-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                          cyan: isSelected ? 'border-cyan-500 bg-cyan-50/60 dark:bg-cyan-500/20 ring-1 ring-cyan-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                          blue: isSelected ? 'border-sky-500 bg-sky-50/60 dark:bg-sky-500/20 ring-1 ring-sky-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                          indigo: isSelected ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/20 ring-1 ring-indigo-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                          purple: isSelected ? 'border-purple-500 bg-purple-50/60 dark:bg-purple-500/20 ring-1 ring-purple-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                          amber: isSelected ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-500/20 ring-1 ring-amber-500' : 'border-border bg-card hover:bg-muted/60 active:scale-[0.98]',
                        };

                        const textMap: Record<string, string> = {
                          emerald: isSelected ? 'text-emerald-900 dark:text-emerald-200' : 'text-foreground',
                          cyan: isSelected ? 'text-cyan-900 dark:text-cyan-200' : 'text-foreground',
                          blue: isSelected ? 'text-sky-900 dark:text-sky-200' : 'text-foreground',
                          indigo: isSelected ? 'text-indigo-900 dark:text-indigo-200' : 'text-foreground',
                          purple: isSelected ? 'text-purple-900 dark:text-purple-200' : 'text-foreground',
                          amber: isSelected ? 'text-amber-900 dark:text-amber-200' : 'text-foreground',
                        };

                        const iconMap: Record<string, string> = {
                          emerald: isSelected ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
                          cyan: isSelected ? 'text-cyan-600 dark:text-cyan-400' : 'text-muted-foreground',
                          blue: isSelected ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground',
                          indigo: isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted-foreground',
                          purple: isSelected ? 'text-purple-600 dark:text-purple-400' : 'text-muted-foreground',
                          amber: isSelected ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground',
                        };

                        return (
                          <label key={opt.id} className={`flex items-center p-3 rounded-xl border transition-all cursor-pointer ${colorMap[opt.color]}`}>
                            <input type="radio" name="chargePayment" value={opt.id} checked={isSelected} onChange={() => setChargePaymentType(opt.id as any)} className="sr-only" />
                            <div className="flex-1 flex flex-col">
                              <span className={`font-semibold text-[13px] flex items-center gap-1.5 transition-colors ${textMap[opt.color]}`}>
                                <Icon className={`w-4 h-4 ${iconMap[opt.color]}`} />
                                {opt.label}
                              </span>
                              <div className="flex items-center justify-between mt-1">
                                <span className="text-[10px] text-muted-foreground font-medium">{opt.desc}</span>
                                <span className="text-[11px] font-mono font-semibold text-foreground tabular-nums">
                                  R$ {opt.price.toFixed(2)}/L
                                </span>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Total Calculation Display for Cobrar */}
                  <div className="p-4 bg-sky-50/60 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-500/30 rounded-2xl flex items-center justify-between transition-all">
                    <div className="text-xs">
                      <span className="text-muted-foreground font-semibold uppercase tracking-widest text-[9px]">Valor do Abastecimento</span>
                      <span className="text-[11px] font-semibold text-foreground block mt-0.5 tabular-nums">
                        {litrosNum.toFixed(1)}L x R$ {preco.toFixed(2)}/L
                      </span>
                    </div>
                    <span className="text-xl tracking-tight font-black font-mono text-sky-950 dark:text-sky-200 tabular-nums">
                      {totalCalc.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="charge-obs">Observação (Opcional)</Label>
                    <Textarea
                      id="charge-obs"
                      rows={2}
                      value={chargeObservacao}
                      onChange={(e) => setChargeObservacao(e.target.value)}
                      placeholder="Observações do abastecimento..."
                      className="resize-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="block">Anexar Comprovante / Recibo (Imagem ou PDF - Opcional)</Label>
                    <div className="flex items-center justify-center w-full">
                      <label className="flex flex-col items-center justify-center w-full h-20 border-2 border-border border-dashed rounded-xl cursor-pointer bg-muted/40 hover:bg-muted/70 active:scale-[0.99] transition-all">
                        <div className="flex flex-col items-center justify-center pt-2 pb-2">
                          {isUploadingChargeComprovante ? (
                            <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
                          ) : chargeComprovanteUrl ? (
                            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold text-xs">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Comprovante Anexado com Sucesso!</span>
                            </div>
                          ) : (
                            <>
                              <Upload className="w-5 h-5 text-muted-foreground mb-1" />
                              <p className="text-[11px] text-muted-foreground font-medium">Clique para anexar Imagem ou PDF</p>
                            </>
                          )}
                        </div>
                        <input
                          type="file"
                          accept="image/*,.pdf,application/pdf"
                          onChange={handleUploadChargeComprovante}
                          disabled={isUploadingChargeComprovante}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="p-3 bg-muted/50 border border-border rounded-xl flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground uppercase">Valor Total a Lançar:</span>
                    <span className="text-lg font-black text-foreground font-mono tabular-nums">
                      {totalCalc.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    isLoading={isSubmitting}
                    disabled={isSubmitting}
                    className="w-full uppercase tracking-wider font-extrabold"
                  >
                    {!isSubmitting && <Save className="size-4" />}
                    <span>Confirmar Lançamento</span>
                  </Button>
                </form>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
      )}

      {/* Modal Editar Lançamento */}
      <Dialog
        open={Boolean(editingItem)}
        onOpenChange={(open) => {
          if (!open) setEditingItem(null);
        }}
      >
        <DialogContent className="max-w-md p-0 gap-0 overflow-hidden max-h-[92dvh] flex flex-col">
          {editingItem && (() => {
            const isAvulsoItem = isAvulsoFuel(editingItem);
            const litrosNum = parseFloat(editLiters.replace(',', '.') || '0');
            const customEditP = editUnitPrice.trim() ? parseFloat(editUnitPrice.replace(',', '.')) : NaN;
            const preco = Number.isFinite(customEditP) && customEditP > 0
              ? customEditP
              : getFuelPrice(editPaymentType === 'sem_cobranca' ? 'pix' : editPaymentType, partnerPrices);
            const totalCalc = litrosNum * preco;

            return (
              <>
                <DialogHeader className="px-5 py-4 border-b border-border pr-12 shrink-0">
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <SquarePen className="size-5 text-amber-600 dark:text-amber-400" />
                    <span>Editar Lançamento {isAvulsoItem ? '(Avulso)' : ''}</span>
                  </DialogTitle>
                  <DialogDescription>Atualize os dados do abastecimento e salve as alterações.</DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSaveEditItem} className="p-5 space-y-4 overflow-y-auto flex-1 subtle-scrollbar">
                  
                  {isAvulsoItem ? (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/15 dark:border-emerald-500/30 rounded-xl text-xs text-emerald-950 dark:text-emerald-200 flex items-start gap-2">
                      <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block font-bold">Abastecimento Avulso / Externo</strong>
                        Lançamento sem vínculo obrigatório com embarcação ou cotista cadastrado.
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Embarcação */}
                      <div className="space-y-1.5">
                        <Label>Embarcação *</Label>
                        <Combobox
                          options={[
                            ...effectivePvBoats.map((pv) => ({
                              value: pv.id,
                              label: `${pv.nome} (Passeios do Vale)`,
                              sublabel: pv.tipo === 'catamara' ? 'Catamarã' : 'Lancha',
                            })),
                            ...(data?.boats || []).map((b) => ({
                              value: b.id,
                              label: getBoatCode(b),
                              sublabel: b.vaga ? `Vaga: ${b.vaga}` : 'Sem Vaga',
                            })),
                          ]}
                          value={editBoatId}
                          onValueChange={(val) => {
                            setEditBoatId(val);
                            const b = getEmbarcacao(val);
                            if (isPasseiosValeBoat(val)) setEditClientId(PASSEIOS_VALE_CLIENT_ID);
                            else if (b?.donos?.[0]) setEditClientId(b.donos[0]);
                          }}
                          placeholder="Selecione a embarcação..."
                          searchPlaceholder="Pesquisar embarcação..."
                        />
                      </div>

                      {/* Cliente */}
                      <div className="space-y-1.5">
                        <Label>Cliente / Proprietário</Label>
                        <Combobox
                          clearable
                          options={(data?.clients || []).map((c) => ({
                            value: c.id,
                            label: c.nome,
                            sublabel: c.telefone || undefined,
                          }))}
                          value={editClientId}
                          onValueChange={(val) => setEditClientId(val)}
                          placeholder="Selecione o cliente..."
                          searchPlaceholder="Pesquisar cliente..."
                        />
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    {/* Litros */}
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-liters">Litros (L) *</Label>
                      <Input
                        id="edit-liters"
                        type="text"
                        inputMode="decimal"
                        value={editLiters}
                        onChange={(e) => setEditLiters(e.target.value.replace(',', '.'))}
                        className="font-mono font-semibold"
                        placeholder="0.0"
                      />
                    </div>

                    {/* Data */}
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-date">Data do Lançamento</Label>
                      <Input
                        id="edit-date"
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Status & Forma de Pagamento */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Status</Label>
                      <Select
                        value={editStatus}
                        onValueChange={(val) => setEditStatus(val as any)}
                      >
                        <SelectTrigger className="w-full h-9 text-xs">
                          <SelectValue placeholder="Selecione o status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pago">Pago / Publicado</SelectItem>
                          <SelectItem value="pendente">Pendente</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Forma de Pagamento</Label>
                      <Select
                        value={editPaymentType}
                        onValueChange={(val) => {
                          const nextPm = val as any;
                          setEditPaymentType(nextPm);
                          if (nextPm === 'sem_cobranca') {
                            setEditStatus('pendente');
                          }
                          if (!showFinancials) {
                            setEditUnitPrice('');
                          }
                        }}
                      >
                        <SelectTrigger className="w-full h-9 text-xs">
                          <SelectValue placeholder="Selecione a forma" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="dinheiro">{showFinancials ? 'Dinheiro (Caixa Físico - R$9/L)' : 'Dinheiro'}</SelectItem>
                          <SelectItem value="pix">{showFinancials ? 'PIX (Conta Bancária - R$9/L)' : 'PIX'}</SelectItem>
                          <SelectItem value="cartao_credito">Cartão Crédito</SelectItem>
                          <SelectItem value="cartao_debito">Cartão Débito</SelectItem>
                          <SelectItem value="faturado">{showFinancials ? 'Administradora (R$13/L)' : 'Administradora'}</SelectItem>
                          <SelectItem value="fatura_passeios_vale">Fatura Passeios do Vale</SelectItem>
                          <SelectItem value="fatura_mexicano">Fatura El Mexicano</SelectItem>
                          <SelectItem value="fatura_pecas_servicos">Fatura Peças e Serviços</SelectItem>
                          <SelectItem value="sem_cobranca">Sem Cobrança</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className={`grid ${showFinancials ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                    {showFinancials && (
                      <div className="space-y-1.5">
                        <Label htmlFor="edit-unit-price">Preço / Litro (R$)</Label>
                        <Input
                          id="edit-unit-price"
                          type="text"
                          inputMode="decimal"
                          value={editUnitPrice}
                          onChange={(e) => setEditUnitPrice(e.target.value.replace(',', '.'))}
                          className="font-mono font-bold"
                        />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-operator">Operador</Label>
                      <Input
                        id="edit-operator"
                        type="text"
                        value={editOperator}
                        onChange={(e) => setEditOperator(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-obs">Observação</Label>
                    <Textarea
                      id="edit-obs"
                      rows={2}
                      value={editObservacao}
                      onChange={(e) => setEditObservacao(e.target.value)}
                      placeholder="Observações do abastecimento..."
                      className="resize-none"
                    />
                  </div>

                  {showFinancials && (
                    <div className="p-3 bg-amber-50 border border-amber-200 dark:bg-amber-500/15 dark:border-amber-500/30 rounded-xl flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-900 dark:text-amber-200 uppercase">Valor Total Calculado:</span>
                      <span className="text-base font-black text-amber-950 dark:text-amber-100 font-mono tabular-nums">
                        {totalCalc.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </span>
                    </div>
                  )}

                  <DialogFooter className="pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingItem(null)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      isLoading={isSubmitting}
                      disabled={isSubmitting || (!isAvulsoItem && !editBoatId) || !editLiters}
                      className="bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      {!isSubmitting && <Save className="size-4" />}
                      <span>Salvar Alterações</span>
                    </Button>
                  </DialogFooter>

                </form>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Modal de Exportação */}
      <Dialog open={exportModalOpen} onOpenChange={setExportModalOpen}>
        <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border pr-12">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-muted text-foreground flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <DialogTitle className="text-sm font-bold">Exportar Relatório</DialogTitle>
            </div>
            <DialogDescription>Escolha o formato e o período desejado para exportação.</DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4 text-xs">
            {showFinancials ? (
              <div className="grid grid-cols-3 p-1 bg-muted rounded-lg gap-0.5 border border-border/60">
                {[
                  { id: 'abastecimentos', label: 'Abastec. (.xlsx)' },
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
            ) : (
              <div className="p-3 rounded-xl bg-muted/50 border border-border text-muted-foreground">
                Será gerado o relatório operacional de volumes em <strong className="text-foreground">PDF</strong> com os filtros atuais da tela ({getPeriodLabel()}).
              </div>
            )}

            {showFinancials && exportKind !== 'pdf' && (
              <>
                <div className="space-y-1.5">
                  <Label>Período</Label>
                  <Select
                    value={exportPeriodMode}
                    onValueChange={(val) => setExportPeriodMode(val as any)}
                  >
                    <SelectTrigger className="w-full h-9 text-xs">
                      <SelectValue placeholder="Selecione o período" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="screen">Filtro atual ({getPeriodLabel()})</SelectItem>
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
                    <Label htmlFor="export-single-date">Data</Label>
                    <Input
                      id="export-single-date"
                      type="date"
                      value={exportSingleDate}
                      onChange={e => setExportSingleDate(e.target.value)}
                    />
                  </div>
                )}

                {exportPeriodMode === 'range' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="export-start-date">Início</Label>
                      <Input
                        id="export-start-date"
                        type="date"
                        value={exportStartDate}
                        onChange={e => setExportStartDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="export-end-date">Fim</Label>
                      <Input
                        id="export-end-date"
                        type="date"
                        value={exportEndDate}
                        onChange={e => setExportEndDate(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {exportKind === 'abastecimentos' && (
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                    <Checkbox
                      checked={exportKeepFilters}
                      onCheckedChange={checked => setExportKeepFilters(checked === true)}
                    />
                    <span>Aplicar filtros ativos da tela</span>
                  </label>
                )}
              </>
            )}

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setExportModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                isLoading={isExportingExcel}
                disabled={isExportingExcel}
                onClick={() => {
                  if (!showFinancials || exportKind === 'pdf') {
                    setExportModalOpen(false);
                    handleExportSelected();
                  } else {
                    const { s, e, label } = resolveExportDates();
                    handleExportExcel(exportKind, {
                      dataInicio: s || undefined,
                      dataFim: e || undefined,
                      rotuloPeriodo: label,
                      keepFilters: exportKeepFilters,
                    });
                  }
                }}
              >
                {!isExportingExcel && (
                  (!showFinancials || exportKind === 'pdf') ? (
                    <FileText className="size-3.5" />
                  ) : (
                    <Download className="size-3.5" />
                  )
                )}
                <span>{!showFinancials || exportKind === 'pdf' ? 'Imprimir / PDF' : 'Baixar .xlsx'}</span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Configurar Preço por Litro dos Parceiros */}
      {showFinancials && (
      <Dialog open={pricesModalOpen} onOpenChange={setPricesModalOpen}>
        <DialogContent className="max-w-sm p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border pr-12">
            <DialogTitle className="text-sm font-bold">Preços Parceiros (R$ / Litro)</DialogTitle>
            <DialogDescription>Defina o valor padrão por litro para cada parceiro.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSavePartnerPrices} className="p-5 space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="price-pv">Passeios do Vale (R$/L)</Label>
              <Input
                id="price-pv"
                type="text"
                inputMode="decimal"
                value={editPvPrice}
                onChange={(e) => setEditPvPrice(e.target.value.replace(',', '.'))}
                className="font-mono font-bold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="price-mx">El Mexicano (R$/L)</Label>
              <Input
                id="price-mx"
                type="text"
                inputMode="decimal"
                value={editMxPrice}
                onChange={(e) => setEditMxPrice(e.target.value.replace(',', '.'))}
                className="font-mono font-bold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="price-ps">Peças e Serviços (R$/L)</Label>
              <Input
                id="price-ps"
                type="text"
                inputMode="decimal"
                value={editPsPrice}
                onChange={(e) => setEditPsPrice(e.target.value.replace(',', '.'))}
                className="font-mono font-bold"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setPricesModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSavingPrices} disabled={isSavingPrices}>
                {isSavingPrices ? 'Salvando...' : 'Salvar Preços'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* Modal Baixa Rápida (Parceiros) */}
      {showFinancials && (
      <Dialog
        open={Boolean(quickBaixaTx)}
        onOpenChange={(open) => {
          if (!open) setQuickBaixaTx(null);
        }}
      >
        <DialogContent className="max-w-sm p-0 gap-0 overflow-hidden">
          {quickBaixaTx && (
            <>
              <DialogHeader className="px-5 py-4 border-b border-border pr-12">
                <DialogTitle className="text-sm font-bold">Dar Baixa no Abastecimento</DialogTitle>
                <DialogDescription>
                  Valor:{' '}
                  <strong className="text-foreground">
                    {Number(quickBaixaTx.valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </strong>
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleConfirmQuickBaixa} className="p-5 space-y-3 text-xs">
                <div className="space-y-1.5">
                  <Label htmlFor="quick-baixa-date">Data do Pagamento</Label>
                  <Input
                    id="quick-baixa-date"
                    type="date"
                    required
                    value={quickBaixaDate}
                    onChange={(e) => setQuickBaixaDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Forma de Recebimento</Label>
                  <Select value={quickBaixaMetodo} onValueChange={setQuickBaixaMetodo}>
                    <SelectTrigger className="w-full h-9 text-xs">
                      <SelectValue placeholder="Selecione..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pix">PIX</SelectItem>
                      <SelectItem value="transferencia">Transferência</SelectItem>
                      <SelectItem value="dinheiro">Dinheiro</SelectItem>
                      <SelectItem value="compensacao">Compensação Interna</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="quick-baixa-obs">Observação (Opcional)</Label>
                  <Textarea
                    id="quick-baixa-obs"
                    rows={2}
                    value={quickBaixaObs}
                    onChange={(e) => setQuickBaixaObs(e.target.value)}
                    className="resize-none"
                  />
                </div>
                <DialogFooter className="pt-2">
                  <Button type="button" variant="outline" onClick={() => setQuickBaixaTx(null)}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="success" isLoading={isSubmitting} disabled={isSubmitting}>
                    {isSubmitting ? 'Salvando...' : 'Confirmar Baixa'}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
      )}

      {ConfirmDialogElement}
    </div>
  );
}
