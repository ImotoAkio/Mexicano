import React, { useState, useEffect, useMemo } from 'react';
import { 
  Wallet, TrendingUp, TrendingDown, Plus, Search, 
  Download, Eye, AlertCircle, RefreshCw, XCircle, Calendar, Filter,
  Receipt, Building2, Upload, Database, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight
} from 'lucide-react';
import { TransacaoFinanceira, Cliente, Embarcacao, Reserva } from '../../types';
import { jsPDF } from 'jspdf';
import { toBlob } from 'html-to-image';
// @ts-ignore
import logoUrl from '../../assets/images/vale_nauticos_logo_1780256879963.png';

import TransactionDetailsModal from './TransactionDetailsModal';
import ImportXMLModal from './ImportXMLModal';
import ImportGempModal from './ImportGempModal';
import FinanceLancamentoDrawer from './FinanceLancamentoDrawer';
import Select from 'react-select';
import { clientDB } from '../../db';

const cleanDescription = (desc: string) => {
  if (!desc) return '';
  let cleaned = desc.replace(/^Serviço realizado:\s*/i, '');
  cleaned = cleaned.replace(/\s*-\s*Cliente Ref:.*$/i, '');
  cleaned = cleaned.replace(/^Cliente Ref:.*$/i, '');
  return cleaned.trim();
};

interface FinanceLancamentosProps {
  empresaFiltro?: string;
  privacyMode?: boolean;
  hideTopHeader?: boolean;
  onOpenNovoLancamento?: () => void;
}

export default function FinanceLancamentos({
  empresaFiltro: externalEmpresaFiltro,
  privacyMode = false,
  hideTopHeader = false,
  onOpenNovoLancamento,
}: FinanceLancamentosProps) {
  const [transacoes, setTransacoes] = useState<TransacaoFinanceira[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>(() => clientDB.getAll());
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>([]);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [loading, setLoading] = useState(() => clientDB.getAll().length === 0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [contasBancarias, setContasBancarias] = useState<any[]>([]);
  const [planosContas, setPlanosContas] = useState<any[]>([]);
  const [centrosCusto, setCentrosCusto] = useState<any[]>([]);
  const [fornecedores, setFornecedores] = useState<any[]>([]);
  const [taxaJurosMensal, setTaxaJurosMensal] = useState<number>(2.2);
  const [taxaMultaAtraso, setTaxaMultaAtraso] = useState<number>(2.0);

  // Logged User Details
  const [loggedUser, setLoggedUser] = useState<{ role: string; username: string } | null>(null);
  const [internalEmpresaFiltro, setInternalEmpresaFiltro] = useState<string>('Todos');

  const empresaFiltro = externalEmpresaFiltro !== undefined ? externalEmpresaFiltro : internalEmpresaFiltro;

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [tipoFilter, setTipoFilter] = useState<string>('todos');
  const [clienteFilter, setClienteFilter] = useState<string>('todos');
  const [embarcacaoFilter, setEmbarcacaoFilter] = useState<string>('todos');
  const [dataInicioFilter, setDataInicioFilter] = useState<string>('');
  const [dataFimFilter, setDataFimFilter] = useState<string>('');

  // Ordenação nos filtros
  const [sortBy, setSortBy] = useState<string>(() => {
    return localStorage.getItem('finance_lancamentos_sort_by') || 'vencimento_desc';
  });

  // Limite de registros exibidos e paginação
  const [itemsPerPage, setItemsPerPage] = useState<number | 'todos'>(() => {
    const saved = localStorage.getItem('finance_lancamentos_items_per_page');
    if (saved === 'todos') return 'todos';
    const parsed = Number(saved);
    return [25, 50, 100, 200].includes(parsed) ? parsed : 50;
  });
  const [currentPage, setCurrentPage] = useState<number>(1);

  const handleItemsPerPageChange = (val: number | 'todos') => {
    setItemsPerPage(val);
    localStorage.setItem('finance_lancamentos_items_per_page', String(val));
    setCurrentPage(1);
  };

  const handleSortByChange = (val: string) => {
    setSortBy(val);
    localStorage.setItem('finance_lancamentos_sort_by', val);
    setCurrentPage(1);
  };

  const formatDateSafe = (dateStr?: string) => {
    if (!dateStr) return '-';
    const cleanStr = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(cleanStr)) {
      const parts = cleanStr.substring(0, 10).split('-');
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    if (/^\d{2}\/\d{2}\/\d{4}/.test(cleanStr)) {
      return cleanStr;
    }
    const d = new Date(cleanStr);
    if (isNaN(d.getTime())) return cleanStr || '-';
    return d.toLocaleDateString('pt-BR');
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, tipoFilter, clienteFilter, embarcacaoFilter, dataInicioFilter, dataFimFilter, empresaFiltro, sortBy, itemsPerPage]);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isGempModalOpen, setIsGempModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TransacaoFinanceira | null>(null);
  const [viewingTransaction, setViewingTransaction] = useState<TransacaoFinanceira | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const handleOpenTransaction = (t: TransacaoFinanceira) => {
    setViewingTransaction(t);
    const tok = localStorage.getItem('admin_token');
    if (tok && t.id) {
      fetch(`/api/financeiro/transacoes/${t.id}`, { headers: { Authorization: `Bearer ${tok}` } })
        .then(r => r.ok ? r.json() : null)
        .then(full => { if (full?.id) setViewingTransaction(full); })
        .catch(() => {});
    }
  };

  // Upload state
  const [isUploading, setIsUploading] = useState<{[key: string]: boolean}>({});

  // Client Debt check tab states
  const [selectedClienteId, setSelectedClienteId] = useState<string>('');
  const [manualStatusFinanceiro, setManualStatusFinanceiro] = useState<'em_dia' | 'inadimplente' | 'pendente'>('em_dia');
  const [manualObservacoesFinanceiras, setManualObservacoesFinanceiras] = useState('');
  const [isUpdatingClientStatus, setIsUpdatingClientStatus] = useState(false);
  const [isCopyingImage, setIsCopyingImage] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('admin_token');
    if (token) {
      try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(window.atob(base64).split('').map(c => {
          return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
        setLoggedUser(JSON.parse(jsonPayload));
      } catch (e) {
        console.error("Error decoding token:", e);
      }
    }
  }, []);

  const getDaysDiff = (dateStr: string) => {
    const due = new Date(dateStr + 'T12:00:00');
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const diffTime = today.getTime() - due.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 ? diffDays : 0;
  };

  const calculateTransactionInterest = (t: TransacaoFinanceira) => {
    const baseVal = Number(t.valor || 0);
    const st = String(t.status || '').toLowerCase();
    if (t.tipo !== 'receita' || st === 'pago' || st === 'realizado' || st === 'cancelado' || st === 'negociado') {
      return { days: 0, interest: 0, total: baseVal };
    }
    
    const isOverdue = st === 'vencido' || ((st === 'lancado' || st === 'pendente') && new Date(t.dataVencimento + 'T23:59:59') < new Date());
    
    if (!isOverdue) return { days: 0, interest: 0, total: baseVal };

    const days = getDaysDiff(t.dataVencimento);
    if (days <= 0) return { days: 0, interest: 0, total: baseVal };

    const fine = baseVal * (Math.max(0, taxaMultaAtraso) / 100);
    const ratePerDay = (Math.max(0, taxaJurosMensal) / 100) / 30;
    const interestOnly = baseVal * ratePerDay * days;
    const totalFees = Number((fine + interestOnly).toFixed(2));
    const total = Number((baseVal + totalFees).toFixed(2));

    return { days, interest: totalFees, total };
  };

  const fetchData = async (showLoading = false) => {
    if (showLoading && clientes.length === 0) setLoading(true);
    setIsRefreshing(true);
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') return;
      const headers = { 'Authorization': `Bearer ${token}` };
      const [res, resBasicos, resConfig] = await Promise.all([
        fetch('/api/financeiro/transacoes', { headers }),
        fetch('/api/financeiro/cadastros-basicos', { headers }),
        fetch('/api/financeiro/configuracoes', { headers }),
      ]);
      if (res.ok) {
        const transacoesData = await res.json();
        if (Array.isArray(transacoesData)) setTransacoes(transacoesData);
      }
      if (resBasicos.ok) {
        const b = await resBasicos.json();
        if (Array.isArray(b.contasBancarias)) setContasBancarias(b.contasBancarias);
        if (Array.isArray(b.planosContas)) setPlanosContas(b.planosContas);
        if (Array.isArray(b.fornecedores)) setFornecedores(b.fornecedores);
        if (Array.isArray(b.centrosCusto)) setCentrosCusto(b.centrosCusto);
        if (Array.isArray(b.clientes)) setClientes(b.clientes);
        if (Array.isArray(b.embarcacoes)) setEmbarcacoes(b.embarcacoes);
      }
      if (resConfig.ok) {
        const d = await resConfig.json();
        if (d.success && d.configuracoes) {
          setTaxaJurosMensal(parseFloat(d.configuracoes.taxaJurosMensal ?? '2.2'));
          setTaxaMultaAtraso(parseFloat(d.configuracoes.taxaMultaAtraso ?? '2.0'));
        }
      }
    } catch (err) {
      console.error("Failed to load finance data", err);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(true);

    const handleUpdate = () => {
      fetchData();
    };

    window.addEventListener('finance_updated', handleUpdate);
    window.addEventListener('db_updated', handleUpdate);

    return () => {
      window.removeEventListener('finance_updated', handleUpdate);
      window.removeEventListener('db_updated', handleUpdate);
    };
  }, []);

  const handleSaveLancamentos = async (novosLancamentos: Partial<TransacaoFinanceira>[]) => {
    setIsModalOpen(false);
    setEditingItem(null);
    const withIds = novosLancamentos.map(l => ({
      ...l, id: l.id || `fin_${Date.now()}_${Math.random().toString(36).substring(7)}`, createdAt: l.createdAt || new Date().toISOString()
    }));

    setTransacoes(prev => {
      const updated = [...prev];
      withIds.forEach(newItem => {
        const idx = updated.findIndex(t => t.id === newItem.id);
        if (idx !== -1) updated[idx] = newItem as any;
        else updated.unshift(newItem as any);
      });
      return updated;
    });

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ action: 'upsert', data: withIds })
      });
      const json = await res.json().catch(() => ({}));
      fetchData();
      window.dispatchEvent(new CustomEvent('finance_updated'));
      if (json?.gempSync) {
        if (json.gempSync.failed > 0) {
          const firstErr = json.gempSync.results?.find((r: any) => r.status === 'error')?.message || 'Falha ao enviar ao GEMP.';
          alert(`Lançamento salvo localmente, mas falhou ao enviar ao GEMP (${json.gempSync.sent} enviados, ${json.gempSync.failed} falha): ${firstErr}`);
        } else if (json.gempSync.sent > 0) {
          alert(`Lançamento salvo e enviado ao GEMP com sucesso (${json.gempSync.sent} título(s))!`);
        }
      }
    } catch(e) {
      console.error("Erro ao salvar lançamentos", e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir esta transação?")) return;
    
    const token = localStorage.getItem('admin_token');
    try {
      await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'delete', data: { id } })
      });
      fetchData();
      window.dispatchEvent(new CustomEvent('finance_updated'));
    } catch (err) {
      console.error("Error deleting transacao:", err);
    }
  };

  const handleUploadFile = async (t: TransacaoFinanceira, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(prev => ({ ...prev, [t.id]: true }));
    const token = localStorage.getItem('admin_token');
    const formDataUpload = new FormData();
    formDataUpload.append('comprovante', file);

    try {
      const resUpload = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formDataUpload
      });

      if (!resUpload.ok) {
        const errData = await resUpload.json();
        alert(`Erro no upload: ${errData.message || 'Falha ao enviar arquivo'}`);
        return;
      }

      const uploadResult = await resUpload.json();
      const fileUrl = uploadResult.url;

      const updatedTrans: TransacaoFinanceira = { 
        ...t, 
        comprovante: fileUrl,
        status: 'pago',
        dataPagamento: new Date().toISOString().split('T')[0]
      };
      
      const resSave = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: updatedTrans })
      });

      if (resSave.ok) {
        fetchData();
        setViewingTransaction(updatedTrans);
        window.dispatchEvent(new CustomEvent('finance_updated'));
      } else {
        alert('Erro ao vincular o comprovante ao lançamento.');
      }
    } catch (err) {
      console.error("Upload error:", err);
      alert('Erro de rede ou processamento do arquivo.');
    } finally {
      setIsUploading(prev => ({ ...prev, [t.id]: false }));
    }
  };

  const handleConfirmarBaixa = async (t: TransacaoFinanceira) => {
    if (!confirm("Confirmar baixa (pagamento) deste lançamento?")) return;

    const token = localStorage.getItem('admin_token');
    const updatedTrans: TransacaoFinanceira = {
      ...t,
      status: 'pago',
      dataPagamento: new Date().toISOString().split('T')[0]
    };

    try {
      const res = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: updatedTrans })
      });
      if (res.ok) {
        fetchData();
        window.dispatchEvent(new CustomEvent('finance_updated'));
      } else {
        alert('Erro ao confirmar baixa.');
      }
    } catch (err) {
      console.error("Error confirming settlement:", err);
    }
  };

  const handleAprovarLancamento = async (t: TransacaoFinanceira) => {
    if (!confirm("Confirmar a aprovação deste débito?")) return;

    const token = localStorage.getItem('admin_token');
    const isOverdue = new Date(t.dataVencimento + 'T23:59:59') < new Date();
    const updatedTrans: TransacaoFinanceira = {
      ...t,
      status: isOverdue ? 'vencido' : 'lancado'
    };

    try {
      const res = await fetch('/api/financeiro/transacoes/save', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: updatedTrans })
      });
      if (res.ok) {
        fetchData();
        window.dispatchEvent(new CustomEvent('finance_updated'));
      } else {
        alert('Erro ao aprovar débito.');
      }
    } catch (err) {
      console.error("Error approving transaction:", err);
    }
  };

  const openModal = (item?: TransacaoFinanceira) => {
    if (onOpenNovoLancamento && !item) {
      onOpenNovoLancamento();
      return;
    }
    setEditingItem(item || null);
    setIsModalOpen(true);
  };

  // Filtered transactions
  const clientsMap = useMemo(() => new Map(clientes.map(c => [c.id, c])), [clientes]);
  const fornecedoresMap = useMemo(() => new Map(fornecedores.map(f => [f.id, f])), [fornecedores]);
  const boatsMap = useMemo(() => new Map(embarcacoes.map(b => [b.id, b])), [embarcacoes]);

  // Filtered transactions (memoized + O(1) map lookups)
  const filteredTransacoes = useMemo(() => {
    const searchLower = searchTerm.toLowerCase();
    return transacoes.filter(t => {
      if (empresaFiltro !== 'Todos' && t.empresa !== empresaFiltro) return false;
      const clientName = clientsMap.get(t.clienteId || '')?.nome?.toLowerCase() || '';
      const fornObj = fornecedoresMap.get(t.fornecedorId || '');
      const fornName = (fornObj?.nomeFantasia || fornObj?.razaoSocial || '').toLowerCase();
      const metaObj = typeof t.metadata === 'string' ? (() => { try { return JSON.parse(t.metadata); } catch { return null; } })() : t.metadata;
      const gempFavName = (metaObj?.gempClienteNome || metaObj?.gempFornecedorNome || '').toLowerCase();
      const gempBoatVaga = (metaObj?.gempEmbarcacaoVaga || '').toLowerCase();
      const boatName = boatsMap.get(t.embarcacaoId || '')?.nome?.toLowerCase() || '';
      const valueStr = String(t.valor);
      const dateFormatted = formatDateSafe(t.dataVencimento);

      const matchesSearch = !searchLower || (
        (t.categoria || '').toLowerCase().includes(searchLower) ||
        (t.descricao && t.descricao.toLowerCase().includes(searchLower)) ||
        clientName.includes(searchLower) ||
        fornName.includes(searchLower) ||
        gempFavName.includes(searchLower) ||
        gempBoatVaga.includes(searchLower) ||
        boatName.includes(searchLower) ||
        valueStr.includes(searchLower) ||
        dateFormatted.includes(searchLower) ||
        (t.status || '').toLowerCase().includes(searchLower) ||
        (t.tipo || '').toLowerCase().includes(searchLower)
      );
      if (!matchesSearch) return false;

      const stLower = String(t.status || '').toLowerCase();
      const matchesStatus = statusFilter === 'todos'
        ? true
        : statusFilter === 'baixas'
          ? (!['pago', 'realizado'].includes(stLower) && !!t.comprovante)
          : statusFilter === 'pago'
            ? (stLower === 'pago' || stLower === 'realizado')
            : statusFilter === 'lancado'
              ? (stLower === 'lancado' || stLower === 'pendente')
              : statusFilter === 'vencido'
                ? (stLower === 'vencido' || ((stLower === 'lancado' || stLower === 'pendente') && new Date(t.dataVencimento + 'T23:59:59') < new Date()))
                : (t.status === statusFilter);
      if (!matchesStatus) return false;

      if (tipoFilter !== 'todos' && t.tipo !== tipoFilter) return false;
      if (clienteFilter !== 'todos' && t.clienteId !== clienteFilter) return false;

      if (embarcacaoFilter !== 'todos') {
        const isDirect = t.embarcacaoId === embarcacaoFilter;
        const cliente = clientsMap.get(t.clienteId || '');
        const isClientBoat = !t.embarcacaoId && cliente && (
          cliente.embarcacaoId === embarcacaoFilter ||
          cliente.embarcacoes?.some((e: any) => e.embarcacaoId === embarcacaoFilter)
        );
        if (!isDirect && !isClientBoat) return false;
      }

      if (dataInicioFilter && (t.dataVencimento || '') < dataInicioFilter) return false;
      if (dataFimFilter && (t.dataVencimento || '') > dataFimFilter) return false;

      return true;
    });
  }, [transacoes, empresaFiltro, searchTerm, statusFilter, tipoFilter, clienteFilter, embarcacaoFilter, dataInicioFilter, dataFimFilter, clientsMap, fornecedoresMap, boatsMap]);
  const sortedTransacoes = useMemo(() => {
    const list = [...filteredTransacoes];
    list.sort((a, b) => {
      if (sortBy === 'vencimento_desc') {
        const da = a.dataVencimento ? new Date(a.dataVencimento).getTime() : 0;
        const db = b.dataVencimento ? new Date(b.dataVencimento).getTime() : 0;
        return (isNaN(db) ? 0 : db) - (isNaN(da) ? 0 : da);
      }
      if (sortBy === 'vencimento_asc') {
        const da = a.dataVencimento ? new Date(a.dataVencimento).getTime() : 0;
        const db = b.dataVencimento ? new Date(b.dataVencimento).getTime() : 0;
        return (isNaN(da) ? 0 : da) - (isNaN(db) ? 0 : db);
      }
      if (sortBy === 'valor_desc') {
        return (Number(b.valor) || 0) - (Number(a.valor) || 0);
      }
      if (sortBy === 'valor_asc') {
        return (Number(a.valor) || 0) - (Number(b.valor) || 0);
      }
      if (sortBy === 'cliente_asc') {
        const nameA = (clientsMap.get(a.clienteId || '')?.nome || fornecedoresMap.get(a.fornecedorId || '')?.nomeFantasia || a.metadata?.gempClienteNome || a.metadata?.gempFornecedorNome || a.descricao || '').toLowerCase();
        const nameB = (clientsMap.get(b.clienteId || '')?.nome || fornecedoresMap.get(b.fornecedorId || '')?.nomeFantasia || b.metadata?.gempClienteNome || b.metadata?.gempFornecedorNome || b.descricao || '').toLowerCase();
        return nameA.localeCompare(nameB);
      }
      if (sortBy === 'cliente_desc') {
        const nameA = (clientsMap.get(a.clienteId || '')?.nome || fornecedoresMap.get(a.fornecedorId || '')?.nomeFantasia || a.metadata?.gempClienteNome || a.metadata?.gempFornecedorNome || a.descricao || '').toLowerCase();
        const nameB = (clientsMap.get(b.clienteId || '')?.nome || fornecedoresMap.get(b.fornecedorId || '')?.nomeFantasia || b.metadata?.gempClienteNome || b.metadata?.gempFornecedorNome || b.descricao || '').toLowerCase();
        return nameB.localeCompare(nameA);
      }
      if (sortBy === 'cadastro_desc') {
        const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return (isNaN(cb) ? 0 : cb) - (isNaN(ca) ? 0 : ca);
      }
      if (sortBy === 'cadastro_asc') {
        const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return (isNaN(ca) ? 0 : ca) - (isNaN(cb) ? 0 : cb);
      }
      if (sortBy === 'categoria_asc') {
        return (a.categoria || '').localeCompare(b.categoria || '');
      }
      return 0;
    });
    return list;
  }, [filteredTransacoes, sortBy, clientes, fornecedores]);

  // Paginação e limitação da lista exibida
  const totalItems = sortedTransacoes.length;
  const isAll = itemsPerPage === 'todos';
  const numericLimit = isAll ? totalItems : itemsPerPage;
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / numericLimit));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = isAll ? 0 : (safeCurrentPage - 1) * numericLimit;
  const endIndex = isAll ? totalItems : Math.min(startIndex + numericLimit, totalItems);
  const displayedTransacoes = isAll
    ? sortedTransacoes
    : sortedTransacoes.slice(startIndex, endIndex);

  // KPIs
  const totalRecebidos = filteredTransacoes
    .filter(t => t.tipo === 'receita' && (t.status === 'pago' || (t.status as string) === 'realizado'))
    .reduce((acc, t) => acc + (Number(t.valor) || 0), 0);

  const aReceber = filteredTransacoes
    .filter(t => t.tipo === 'receita' && (t.status === 'lancado' || (t.status as string) === 'pendente'))
    .reduce((acc, t) => acc + (Number(t.valor) || 0), 0);

  let totalAtrasadoPrincipal = 0;
  let totalAtrasadoJuros = 0;
  filteredTransacoes.forEach(t => {
    if (t.tipo === 'receita') {
      const st = String(t.status || '').toLowerCase();
      const isOverdue = st === 'vencido' || ((st === 'lancado' || st === 'pendente') && new Date(t.dataVencimento + 'T23:59:59') < new Date());
      if (isOverdue) {
        const { interest } = calculateTransactionInterest(t);
        totalAtrasadoPrincipal += Number(t.valor) || 0;
        totalAtrasadoJuros += interest;
      }
    }
  });
  const totalVencidosComJuros = totalAtrasadoPrincipal + totalAtrasadoJuros;

  const formatCurrency = (val: number) => {
    if (privacyMode) return 'R$ ••••';
    return `R$ ${(Number(val) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const getStatusBadge = (t: TransacaoFinanceira) => {
    const conciliacaoPill =
      t.gempConciliacaoStatus === 'pendente_baixa_gemp' ? (
        <span className="text-[9px] font-bold rounded px-1.5 py-0.5 text-amber-800 bg-amber-100/80 border border-amber-200 inline-block">
          Pendente GEMP
        </span>
      ) : t.gempConciliacaoStatus === 'divergente_gemp' ? (
        <span className="text-[9px] font-bold rounded px-1.5 py-0.5 text-rose-800 bg-rose-100/80 border border-rose-200 inline-block">
          Divergente GEMP
        </span>
      ) : null;

    let mainBadge: React.ReactNode;
    const stBadge = String(t.status || '').toLowerCase();
    if (!['pago', 'realizado', 'cancelado', 'lancado', 'pendente', 'negociado'].includes(stBadge) && t.comprovante) {
      mainBadge = (
        <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-amber-700 bg-amber-50 border border-amber-200/60 inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
          Solicitação de Baixa
        </span>
      );
    } else {
      switch (stBadge) {
        case 'pago':
        case 'realizado':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-emerald-700 bg-emerald-50 border border-emerald-200/60 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Pago
            </span>
          );
          break;
        case 'lancado':
        case 'pendente':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-amber-700 bg-amber-50 border border-amber-200/60 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              Lançado
            </span>
          );
          break;
        case 'vencido':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-rose-700 bg-rose-50 border border-rose-200/60 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
              Atrasado
            </span>
          );
          break;
        case 'cancelado':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-stone-500 bg-stone-100 border border-stone-200 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-stone-400" />
              Cancelado
            </span>
          );
          break;
        case 'negociado':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-indigo-700 bg-indigo-50 border border-indigo-200/60 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
              Negociado
            </span>
          );
          break;
        case 'aguardando_aprovacao':
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-amber-800 bg-amber-50 border border-amber-200/80 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              Aguard. Conferência
            </span>
          );
          break;
        default:
          mainBadge = (
            <span className="text-[10px] font-semibold rounded-md px-2 py-0.5 text-stone-600 bg-stone-100">
              {t.status}
            </span>
          );
      }
    }

    if (!conciliacaoPill) return mainBadge;
    return (
      <div className="inline-flex flex-col items-start gap-1">
        {mainBadge}
        {conciliacaoPill}
      </div>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-5 w-full">
      {/* 1. Page Header (Estilo Padrão Comercial) */}
      {!hideTopHeader && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900">Lançamentos Financeiros</h1>
            <p className="text-xs text-stone-500 mt-0.5">
              Gestão de contas a pagar e receber, liquidações, comprovantes e conciliação bancária.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto shrink-0 sm:flex-wrap">
            {externalEmpresaFiltro === undefined && (
              <select
                value={internalEmpresaFiltro}
                onChange={(e) => setInternalEmpresaFiltro(e.target.value)}
                className="col-span-2 sm:col-span-1 h-9 px-3 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-700 focus:outline-none focus:border-mx-ink cursor-pointer"
              >
                <option value="Todos">Todas as Empresas</option>
                <option value="Marina Velho Chico">Marina Velho Chico</option>
                <option value="Vale Administradora">Vale Administradora</option>
                <option value="Mexicano">Mexicano</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => fetchData()}
              disabled={isRefreshing}
              className="h-9 px-3 rounded-lg bg-white border border-stone-200/90 hover:bg-stone-50 text-stone-700 flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer shadow-xs disabled:opacity-60"
              title="Sincronizar lançamentos"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-stone-500 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Atualizando…' : 'Sincronizar'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsGempModalOpen(true)}
              className="h-9 px-3 rounded-lg bg-amber-50 border border-amber-300/80 hover:bg-amber-100/80 text-amber-950 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shadow-xs"
              title="Importar Contas a Receber e Pagar do ERP GEMP (Firebird)"
            >
              <Database className="w-3.5 h-3.5 text-amber-700" />
              <span>Importar GEMP</span>
            </button>

            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="h-9 px-3 rounded-lg bg-white border border-stone-200/90 hover:bg-stone-50 text-stone-700 flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shadow-xs"
              title="Importar extrato XML"
            >
              <Download className="w-3.5 h-3.5 text-stone-500" />
              <span>Importar XML</span>
            </button>

            <button
              type="button"
              onClick={() => openModal()}
              className="h-9 px-3.5 sm:px-4 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white flex items-center justify-center gap-1.5 text-xs font-semibold shadow-[0_4px_12px_-4px_rgba(43,17,32,0.6)] transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Lançamento</span>
            </button>
          </div>
        </div>
      )}

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white rounded-xl border border-stone-200/80 p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-medium text-stone-500 truncate">Total Recebido (Pago)</span>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0">
              <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-base sm:text-xl font-bold text-emerald-700 tabular-nums truncate">{formatCurrency(totalRecebidos)}</div>
            <div className="text-[10px] sm:text-xs text-stone-400 mt-0.5 truncate">Receitas quitadas</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-medium text-stone-500 truncate">A Receber (Em Aberto)</span>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-base sm:text-xl font-bold text-blue-700 tabular-nums truncate">{formatCurrency(aReceber)}</div>
            <div className="text-[10px] sm:text-xs text-stone-400 mt-0.5 truncate">Previsão em aberto</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-3.5 sm:p-4 shadow-xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-medium text-stone-500 truncate">Em Atraso (Com Juros)</span>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-rose-50 flex items-center justify-center text-rose-600 shrink-0">
              <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="mt-1.5 sm:mt-2">
            <div className="text-base sm:text-xl font-bold text-rose-600 tabular-nums truncate">{formatCurrency(totalVencidosComJuros)}</div>
            <div className="text-[10px] sm:text-xs text-stone-400 mt-0.5 truncate">
              {totalAtrasadoJuros > 0 ? `+ ${formatCurrency(totalAtrasadoJuros)} juros/multa` : 'Valores vencidos'}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Total de Registros</span>
            <div className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center text-stone-600">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold text-stone-900 tabular-nums">{filteredTransacoes.length}</div>
            <div className="text-xs text-stone-400 mt-0.5">
              {isAll || filteredTransacoes.length <= (typeof itemsPerPage === 'number' ? itemsPerPage : 0)
                ? 'Transações filtradas na lista'
                : `Exibindo ${displayedTransacoes.length} de ${filteredTransacoes.length} registros`}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Painel de Filtros Padronizado */}
      <div className="bg-white rounded-xl border border-stone-200/80 p-3 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="flex items-center gap-2 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar por descrição, cliente, embarcação ou valor..."
              className="w-full h-10 pl-9 pr-4 rounded-lg bg-stone-50 border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-mx-ink/20 focus:bg-white focus:border-mx-ink transition-all"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters(v => !v)}
            className={`lg:hidden h-10 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
              showMobileFilters || statusFilter !== 'todos' || tipoFilter !== 'todos' || clienteFilter !== 'todos' || dataInicioFilter || dataFimFilter
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-stone-50 text-stone-700 border-stone-200'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filtros</span>
          </button>
          </div>

          <div className={`${showMobileFilters ? 'flex' : 'hidden lg:flex'} flex-wrap items-center gap-2`}>
            <select
              value={tipoFilter}
              onChange={e => setTipoFilter(e.target.value)}
              className="w-full sm:w-auto h-10 px-3 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-700 focus:outline-none focus:border-mx-ink cursor-pointer"
            >
              <option value="todos">Todos os Tipos</option>
              <option value="receita">Receitas (+)</option>
              <option value="despesa">Despesas (-)</option>
            </select>

            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto h-10 px-3 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-700 focus:outline-none focus:border-mx-ink cursor-pointer"
            >
              <option value="todos">Todos os Status</option>
              <option value="pago">Quitados</option>
              <option value="lancado">Em Aberto</option>
              <option value="vencido">Em Atraso</option>
              <option value="aguardando_aprovacao">Aguard. Conferência</option>
              <option value="baixas">Apenas Baixas</option>
              <option value="negociado">Negociados</option>
              <option value="cancelado">Cancelados</option>
            </select>

            <div className="w-full sm:w-44">
              <Select
                value={{ value: clienteFilter, label: clienteFilter === 'todos' ? 'Todos Clientes' : clientes.find(c => c.id === clienteFilter)?.nome || 'Não encontrado' }}
                onChange={(selected) => setClienteFilter(selected?.value || 'todos')}
                options={[
                  { value: 'todos', label: 'Todos Clientes' },
                  ...clientes.map(c => ({ value: c.id, label: c.nome }))
                ]}
                styles={{
                  control: (base, state) => ({
                    ...base,
                    borderRadius: '0.5rem',
                    borderColor: state.isFocused ? '#2b1120' : '#e7e5e4',
                    backgroundColor: '#fafaf9',
                    minHeight: '40px',
                    fontSize: '0.75rem',
                    fontWeight: '500',
                    color: '#292524',
                    boxShadow: 'none'
                  }),
                  menu: (base) => ({ ...base, fontSize: '0.75rem', zIndex: 50 })
                }}
                placeholder="Cliente..."
              />
            </div>

            {/* Ordenar Por */}
            <div className="flex items-center gap-1.5 bg-stone-50 border border-stone-200 rounded-lg px-2.5 h-10 shadow-2xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <select
                value={sortBy}
                onChange={e => handleSortByChange(e.target.value)}
                className="bg-transparent text-xs font-medium text-stone-700 focus:outline-none cursor-pointer pr-1"
                title="Ordenar por"
              >
                <option value="vencimento_desc">Vencimento (Mais recentes)</option>
                <option value="vencimento_asc">Vencimento (Mais antigos)</option>
                <option value="valor_desc">Valor (Maior)</option>
                <option value="valor_asc">Valor (Menor)</option>
                <option value="cliente_asc">Cliente / Favorecido (A–Z)</option>
                <option value="cliente_desc">Cliente / Favorecido (Z–A)</option>
                <option value="cadastro_desc">Cadastro (Mais recentes)</option>
                <option value="cadastro_asc">Cadastro (Mais antigos)</option>
                <option value="categoria_asc">Categoria (A–Z)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Linha secundária de filtros: Período, Limite de Exibição e Limpar */}
        <div className={`${showMobileFilters ? 'flex' : 'hidden lg:flex'} flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2.5 border-t border-stone-100 text-xs`}>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <span className="text-stone-400 font-medium flex items-center gap-1 shrink-0">
                <Calendar className="w-3.5 h-3.5" />
                Período:
              </span>
              <input
                type="date"
                value={dataInicioFilter}
                onChange={e => setDataInicioFilter(e.target.value)}
                className="flex-1 sm:flex-none min-w-0 h-8 px-2.5 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-700 focus:outline-none focus:border-mx-ink"
              />
              <span className="text-stone-400">até</span>
              <input
                type="date"
                value={dataFimFilter}
                onChange={e => setDataFimFilter(e.target.value)}
                className="flex-1 sm:flex-none min-w-0 h-8 px-2.5 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-700 focus:outline-none focus:border-mx-ink"
              />
            </div>

            {/* Seletor rápido de quantidade por página */}
            <div className="flex items-center gap-1.5 pl-0 sm:pl-3 sm:border-l sm:border-stone-200">
              <span className="text-stone-400 font-medium">Exibir:</span>
              <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 shadow-2xs">
                {([25, 50, 100, 200, 'todos'] as const).map(qty => (
                  <button
                    key={String(qty)}
                    type="button"
                    onClick={() => handleItemsPerPageChange(qty)}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                      itemsPerPage === qty
                        ? 'bg-white text-stone-900 shadow-2xs border border-stone-200/80 font-bold'
                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/60'
                    }`}
                  >
                    {qty === 'todos' ? 'Todos' : qty}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(searchTerm || statusFilter !== 'todos' || tipoFilter !== 'todos' || clienteFilter !== 'todos' || embarcacaoFilter !== 'todos' || dataInicioFilter || dataFimFilter || sortBy !== 'vencimento_desc' || itemsPerPage !== 50) && (
            <button
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('todos');
                setTipoFilter('todos');
                setClienteFilter('todos');
                setEmbarcacaoFilter('todos');
                setDataInicioFilter('');
                setDataFimFilter('');
                setSortBy('vencimento_desc');
                setItemsPerPage(50);
              }}
              className="h-8 px-2.5 text-xs font-medium text-stone-500 hover:text-stone-800 hover:bg-stone-100 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 self-end sm:self-auto"
            >
              <XCircle className="w-3.5 h-3.5" /> Limpar Filtros
            </button>
          )}
        </div>
      </div>

      {/* 4. Tabela de Lançamentos */}
      <div className="bg-white rounded-xl border border-stone-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 flex flex-col items-center justify-center text-stone-400 gap-3">
            <div className="w-8 h-8 border-3 border-mx-ink border-t-transparent rounded-full animate-spin" />
            <p className="font-semibold text-xs">Carregando dados financeiros...</p>
          </div>
        ) : totalItems === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center text-stone-400 gap-2">
            <div className="w-12 h-12 bg-stone-100 rounded-full flex items-center justify-center mb-1">
              <Search className="w-5 h-5 text-stone-400" />
            </div>
            <p className="font-semibold text-sm text-stone-800">Nenhum lançamento encontrado.</p>
            <p className="text-xs text-stone-400 max-w-sm text-center">Tente ajustar os filtros ou pesquisar outro termo.</p>
          </div>
        ) : (
          <div>
            {/* Mobile Cards List */}
            <div className="md:hidden divide-y divide-stone-100">
              {displayedTransacoes.map((t) => {
                const cliente = clientes.find(c => c.id === t.clienteId);
                const fornecedor = fornecedores.find(f => f.id === t.fornecedorId);
                const barco = embarcacoes.find(b => b.id === t.embarcacaoId);
                const meta = typeof t.metadata === 'string'
                  ? (() => { try { return JSON.parse(t.metadata); } catch { return null; } })()
                  : t.metadata;
                const gempFavNome = meta?.gempClienteNome || meta?.gempFornecedorNome || '';
                const ownerLabel = cliente?.nome || fornecedor?.nomeFantasia || fornecedor?.razaoSocial || gempFavNome || 'Sem vínculo';
                const { days, interest } = calculateTransactionInterest(t);
                return (
                  <div
                    key={t.id}
                    onClick={() => handleOpenTransaction(t)}
                    className="p-3.5 hover:bg-stone-50/70 active:bg-stone-50 transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-xs text-stone-900 truncate">{ownerLabel}</p>
                        <p className="text-[11px] font-medium text-stone-600 truncate mt-0.5">{t.categoria}</p>
                        {t.descricao && (
                          <p className="text-[11px] text-stone-400 truncate">{cleanDescription(t.descricao)}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`font-bold text-sm tabular-nums block ${t.tipo === 'receita' ? 'text-stone-900' : 'text-rose-700'}`}>
                          {t.tipo === 'despesa' && '- '}{formatCurrency(Number(t.valor))}
                        </span>
                        {days > 0 && (
                          <span className="text-[10px] text-rose-600 font-bold tabular-nums">
                            + {formatCurrency(interest)} ({days}d)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[11px] text-stone-500">
                        <span className="font-semibold text-stone-700">{formatDateSafe(t.dataVencimento)}</span>
                        {barco?.nome && (
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200/60 truncate max-w-[130px]">
                            {barco.nome}
                          </span>
                        )}
                      </div>
                      {getStatusBadge(t)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 border-b border-stone-200/80 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Cliente / Favorecido</th>
                    <th className="py-3 px-4">Embarcação</th>
                    <th className="py-3 px-4">Categoria / Descrição</th>
                    <th className="py-3 px-4">Vencimento</th>
                    <th className="py-3 px-4">Valor</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {displayedTransacoes.map((t) => {
                    const cliente = clientes.find(c => c.id === t.clienteId);
                    const fornecedor = fornecedores.find(f => f.id === t.fornecedorId);
                    const barco = embarcacoes.find(b => b.id === t.embarcacaoId);
                    const meta = typeof t.metadata === 'string'
                      ? (() => { try { return JSON.parse(t.metadata); } catch { return null; } })()
                      : t.metadata;
                    const gempFavNome = meta?.gempClienteNome || meta?.gempFornecedorNome || '';
                    const gempFavDoc = meta?.gempClienteCpfCnpj || meta?.gempFornecedorCnpj || '';
                    const gempEmbarcacaoVaga = meta?.gempEmbarcacaoVaga || '';

                    let nomesEmbarcacoes = barco ? barco.nome : '';
                    if (!nomesEmbarcacoes && cliente) {
                      const clientBoats: string[] = [];
                      if (cliente.embarcacaoId) {
                        const b = embarcacoes.find(x => x.id === cliente.embarcacaoId);
                        if (b) clientBoats.push(b.nome);
                      }
                      if (cliente.embarcacoes?.length) {
                        cliente.embarcacoes.forEach(cb => {
                          if (cb.embarcacaoId !== cliente.embarcacaoId) {
                            const b = embarcacoes.find(x => x.id === cb.embarcacaoId);
                            if (b) clientBoats.push(b.nome);
                          }
                        });
                      }
                      nomesEmbarcacoes = clientBoats.join(' / ');
                    }
                    if (!nomesEmbarcacoes && gempEmbarcacaoVaga) {
                      nomesEmbarcacoes = gempEmbarcacaoVaga;
                    }

                    return (
                      <tr
                        key={t.id}
                        onClick={() => setViewingTransaction(t)}
                        className="hover:bg-stone-50/60 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          {cliente ? (
                            <div>
                              <span className="font-semibold text-stone-900 block truncate max-w-[200px]">
                                {cliente.nome}
                              </span>
                              {cliente.cpf && (
                                <span className="text-[10px] text-stone-400 block font-mono">
                                  {cliente.cpf}
                                </span>
                              )}
                            </div>
                          ) : fornecedor ? (
                            <div>
                              <span className="font-semibold text-stone-900 block truncate max-w-[200px]">
                                {fornecedor.nomeFantasia || fornecedor.razaoSocial}
                              </span>
                              {fornecedor.cnpjCpf && (
                                <span className="text-[10px] text-stone-400 block font-mono">
                                  {fornecedor.cnpjCpf}
                                </span>
                              )}
                            </div>
                          ) : gempFavNome ? (
                            <div>
                              <span className="font-semibold text-stone-800 block truncate max-w-[200px]">
                                {gempFavNome}
                              </span>
                              <div className="flex items-center gap-1 mt-0.5">
                                {gempFavDoc && (
                                  <span className="text-[10px] text-stone-400 font-mono">
                                    {gempFavDoc}
                                  </span>
                                )}
                                <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                  GEMP
                                </span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-stone-400 italic">Geral / Não vinculado</span>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          {nomesEmbarcacoes ? (
                            <span className="font-medium text-[11px] text-stone-700 bg-stone-100 border border-stone-200/60 px-2 py-0.5 rounded-md inline-block truncate max-w-[150px]">
                              {nomesEmbarcacoes}
                            </span>
                          ) : (
                            <span className="text-xs text-stone-400">-</span>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <p className="font-semibold text-stone-900 text-xs">{t.categoria}</p>
                          {t.descricao && (
                            <p className="text-[11px] text-stone-500 truncate max-w-xs">{cleanDescription(t.descricao)}</p>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <div className="font-semibold text-stone-800 text-xs mb-1">
                            {formatDateSafe(t.dataVencimento)}
                          </div>
                          {getStatusBadge(t)}
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex flex-col">
                            <span className={`font-bold text-sm tabular-nums ${t.tipo === 'receita' ? 'text-stone-900' : 'text-rose-700'}`}>
                              {t.tipo === 'despesa' && '- '}{formatCurrency(Number(t.valor))}
                            </span>
                            {(() => {
                              const { days, interest } = calculateTransactionInterest(t);
                              if (days > 0) {
                                return (
                                  <span className="text-[10px] text-rose-600 font-bold mt-0.5 tabular-nums">
                                    + {formatCurrency(interest)} ({days}d)
                                  </span>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => handleOpenTransaction(t)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
                              title="Visualizar Detalhes"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Barra de Paginação e Controles de Limite */}
            <div className="px-4 py-3 border-t border-stone-200/80 bg-stone-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-600">
              <div className="flex items-center gap-3">
                <span>
                  Mostrando <strong className="text-stone-900 font-semibold">{totalItems === 0 ? 0 : startIndex + 1}</strong> a{' '}
                  <strong className="text-stone-900 font-semibold">{endIndex}</strong> de{' '}
                  <strong className="text-stone-900 font-semibold">{totalItems}</strong> lançamentos
                </span>

                {/* Seletor rápido de quantidade por página no rodapé */}
                <div className="hidden md:flex items-center gap-1.5 pl-3 border-l border-stone-200">
                  <span className="text-stone-400">Exibir:</span>
                  <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 shadow-2xs">
                    {([25, 50, 100, 200, 'todos'] as const).map(qty => (
                      <button
                        key={String(qty)}
                        type="button"
                        onClick={() => handleItemsPerPageChange(qty)}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-all cursor-pointer ${
                          itemsPerPage === qty
                            ? 'bg-stone-900 text-white shadow-2xs'
                            : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                        }`}
                      >
                        {qty === 'todos' ? 'Todos' : qty}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Controles de Navegação de Página */}
              {!isAll && totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="w-7 h-7 flex items-center justify-center rounded-md border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Primeira Página"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    className="px-2.5 h-7 flex items-center gap-1 rounded-md border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Página Anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline text-xs">Anterior</span>
                  </button>

                  <div className="px-2.5 text-xs font-semibold text-stone-700 whitespace-nowrap">
                    Página <span className="text-stone-900 font-bold">{safeCurrentPage}</span> de <span className="text-stone-900 font-bold">{totalPages}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="px-2.5 h-7 flex items-center gap-1 rounded-md border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Próxima Página"
                  >
                    <span className="hidden sm:inline text-xs">Próxima</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="w-7 h-7 flex items-center justify-center rounded-md border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Última Página"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal de Detalhes da Transação */}
      {viewingTransaction && (
        <TransactionDetailsModal
          transacao={viewingTransaction}
          cliente={clientes.find(c => c.id === viewingTransaction.clienteId)}
          embarcacao={embarcacoes.find(b => b.id === viewingTransaction.embarcacaoId)}
          onClose={() => setViewingTransaction(null)}
          onEdit={() => {
            setViewingTransaction(null);
            openModal(viewingTransaction);
          }}
          onDelete={() => {
            setViewingTransaction(null);
            handleDelete(viewingTransaction.id);
          }}
          onApprove={() => {
            handleAprovarLancamento(viewingTransaction);
            setViewingTransaction(null);
          }}
          onConfirmPayment={() => {
            handleConfirmarBaixa(viewingTransaction);
            setViewingTransaction(null);
          }}
          onUploadReceipt={(e) => {
            handleUploadFile(viewingTransaction, e);
          }}
          isUploading={isUploading[viewingTransaction.id] || false}
          onGenerateAsaas={async (billingType) => {
            try {
              const token = localStorage.getItem('admin_token');
              const res = await fetch(`/api/financeiro/transacoes/${viewingTransaction.id}/gerar-asaas`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ billingType })
              });
              const json = await res.json();
              if (json.success) {
                const updatedTx = {
                  ...viewingTransaction,
                  asaasPaymentId: json.asaasPaymentId,
                  asaasPaymentUrl: json.asaasPaymentUrl
                };
                setViewingTransaction(updatedTx);
                setTransacoes(prev => prev.map(t => t.id === viewingTransaction.id ? updatedTx : t));
                alert("Cobrança Asaas gerada com sucesso!");
              } else {
                alert(`Erro: ${json.message || "Erro desconhecido"}`);
              }
            } catch (err: any) {
              alert(`Erro ao conectar com servidor: ${err.message}`);
            }
          }}
        />
      )}

      {/* Modais */}
      <ImportGempModal
        isOpen={isGempModalOpen}
        onClose={() => setIsGempModalOpen(false)}
        onImportSuccess={() => fetchData()}
        defaultEmpresa={empresaFiltro}
        contasBancarias={contasBancarias}
        planosContas={planosContas}
        centrosDeCusto={centrosCusto}
      />

      <ImportXMLModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportSuccess={() => fetchData()}
        clientes={clientes}
        embarcacoes={embarcacoes}
        planosContas={planosContas}
        fornecedores={fornecedores}
        centrosDeCusto={centrosCusto}
      />

      <FinanceLancamentoDrawer
        open={isModalOpen}
        onClose={() => { setIsModalOpen(false); setEditingItem(null); }}
        onSave={handleSaveLancamentos}
        editingItem={editingItem}
        defaultEmpresa={empresaFiltro}
        planosContas={planosContas}
        centrosCusto={centrosCusto}
        clientes={clientes}
        fornecedores={fornecedores}
        contasBancarias={contasBancarias}
        embarcacoes={embarcacoes}
      />
    </div>
  );
}
