import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Wallet, DollarSign, ArrowUpRight, ArrowDownRight, Plus, Minus,
  Calendar, Clock, Filter, Search, Download, Printer, Eye, Trash2,
  Edit2, Upload, Loader2, CheckCircle2, AlertCircle, RefreshCw,
  Banknote, QrCode, CreditCard, Ship, ShieldCheck, X, LifeBuoy,
  FileText, Check, ChevronDown, ChevronUp, AlertTriangle, ArrowRight,
  SlidersHorizontal, Link as LinkIcon
} from 'lucide-react';
import { TransacaoCaixaMarina, FechamentoCaixaMarina, Cliente, Embarcacao } from '../types';
import { generateMarinaCaixaPDF } from '../utils/pdfGenerator';
import { getFuelPrice } from '../utils/constants';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  KpiCard,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
  useConfirm,
} from './ui';

interface MarinaCaixaViewProps {
  operadorNome?: string;
  clients?: Cliente[];
  boats?: Embarcacao[];
  reloadData?: () => void;
}

const getTodayStr = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const formatCurrency = (val: number | null | undefined) => {
  const num = Number(val) || 0;
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

const formatDisplayDate = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

export default function MarinaCaixaView({ operadorNome, clients = [], boats = [], reloadData }: MarinaCaixaViewProps) {
  const { confirm, ConfirmDialogElement } = useConfirm();
  const currentOperator = operadorNome || localStorage.getItem('admin_name') || 'Gerente';
  const todayStr = getTodayStr();

  // ���������������������������� Estados de Dados ����������������������������
  const [transacoes, setTransacoes] = useState<TransacaoCaixaMarina[]>([]);
  const [fechamentoHoje, setFechamentoHoje] = useState<FechamentoCaixaMarina | null>(null);
  const [abastecimentosPendentes, setAbastecimentosPendentes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // ���������������������������� Estados de Filtro ����������������������������
  const [periodPreset, setPeriodPreset] = useState<'today' | 'yesterday' | '7days' | 'this_month' | 'last_month' | 'all' | 'custom'>('today');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [filterTipo, setFilterTipo] = useState<string>('todos');
  const [filterCategoria, setFilterCategoria] = useState<string>('todas');
  const [filterFormaPagto, setFilterFormaPagto] = useState<string>('todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);

  // ���������������������������� Modais ����������������������������
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TransacaoCaixaMarina | null>(null);
  const [modalType, setModalType] = useState<'entrada' | 'saida'>('entrada');
  const [modalCategoria, setModalCategoria] = useState<string>('outros_entrada');
  const [modalDescricao, setModalDescricao] = useState('');
  const [modalValor, setModalValor] = useState('');
  const [modalFormaPagto, setModalFormaPagto] = useState<string>('dinheiro');
  const [modalData, setModalData] = useState(todayStr);
  const [modalHora, setModalHora] = useState('');
  const [modalClienteTipo, setModalClienteTipo] = useState<'avulso' | 'mensalista' | 'cotista'>('avulso');
  const [modalClienteId, setModalClienteId] = useState('');
  const [modalClienteNome, setModalClienteNome] = useState('');
  const [modalEmbarcacaoId, setModalEmbarcacaoId] = useState('');
  const [modalEmbarcacaoNome, setModalEmbarcacaoNome] = useState('');
  const [modalCombustivelLitros, setModalCombustivelLitros] = useState('');
  const [modalQtdColetes, setModalQtdColetes] = useState('1');
  const [modalDiaristaNome, setModalDiaristaNome] = useState('');
  const [modalDiaristaData, setModalDiaristaData] = useState(todayStr);
  const [modalObservacoes, setModalObservacoes] = useState('');
  const [modalComprovanteUrl, setModalComprovanteUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modais específicos
  const [isAberturaModalOpen, setIsAberturaModalOpen] = useState(false);
  const [aberturaValor, setAberturaValor] = useState('');
  const [isFechamentoModalOpen, setIsFechamentoModalOpen] = useState(false);
  const [fechamentoContado, setFechamentoContado] = useState('');
  const [fechamentoObs, setFechamentoObs] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Modal de Baixa de Abastecimento
  const [baixaModalItem, setBaixaModalItem] = useState<any | null>(null);
  const [baixaFormaPagto, setBaixaFormaPagto] = useState<string>('pix');
  const [baixaValorTotal, setBaixaValorTotal] = useState('');
  const [baixaComprovanteUrl, setBaixaComprovanteUrl] = useState<string | null>(null);

  // ���������������������������� Carregamento de Dados ����������������������������
  const fetchCaixaData = async (silent = false) => {
    if (!silent) setLoading(true);
    setRefreshing(true);
    const token = localStorage.getItem('admin_token');
    const headers = { 'Authorization': `Bearer ${token}` };

    try {
      // 1. Transações do Caixa
      const params = new URLSearchParams();
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
      if (filterTipo !== 'todos') params.append('tipo', filterTipo);
      if (filterCategoria !== 'todas') params.append('categoria', filterCategoria);
      if (filterFormaPagto !== 'todas') params.append('formaPagamento', filterFormaPagto);
      if (searchTerm.trim()) params.append('search', searchTerm.trim());

      const resTrx = await fetch(`/api/marina/caixa/transacoes?${params.toString()}`, { headers });
      if (resTrx.ok) {
        const dataTrx = await resTrx.json();
        setTransacoes(Array.isArray(dataTrx) ? dataTrx : []);
      }

      // 2. Fechamento de Hoje
      const resFech = await fetch(`/api/marina/caixa/fechamento?data=${todayStr}`, { headers });
      if (resFech.ok) {
        const dataFech = await resFech.json();
        setFechamentoHoje(dataFech);
      }

      // 3. Abastecimentos Pendentes
      const resPend = await fetch('/api/marina/caixa/abastecimentos-pendentes', { headers });
      if (resPend.ok) {
        const dataPend = await resPend.json();
        setAbastecimentosPendentes(Array.isArray(dataPend) ? dataPend : []);
      }
    } catch (err) {
      console.error('Erro ao carregar dados do caixa:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchCaixaData();
  }, [startDate, endDate, filterTipo, filterCategoria, filterFormaPagto, searchTerm]);

  // ���������������������������� Período Preset Handler ����������������������������
  const handleSelectPreset = (preset: typeof periodPreset) => {
    setPeriodPreset(preset);
    const now = new Date();
    const today = getTodayStr();

    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === '7days') {
      const d7 = new Date(now);
      d7.setDate(d7.getDate() - 6);
      const d7Str = `${d7.getFullYear()}-${String(d7.getMonth() + 1).padStart(2, '0')}-${String(d7.getDate()).padStart(2, '0')}`;
      setStartDate(d7Str);
      setEndDate(today);
    } else if (preset === 'this_month') {
      const mStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      setStartDate(mStart);
      setEndDate(today);
    } else if (preset === 'last_month') {
      const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
      const lmStart = `${lm.getFullYear()}-${String(lm.getMonth() + 1).padStart(2, '0')}-01`;
      const lmEnd = `${lm.getFullYear()}-${String(lm.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      setStartDate(lmStart);
      setEndDate(lmEnd);
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  // ���������������������������� Cálculos de Métricas e Totais ����������������������������
  const metrics = useMemo(() => {
    let entradasDinheiro = 0;
    let saidasDinheiro = 0;
    let sangriasDinheiro = 0;
    let suprimentosDinheiro = 0;
    let totalPix = 0;
    let totalCartaoDebito = 0;
    let totalCartaoCredito = 0;
    let totalOutros = 0;
    let totalEntradas = 0;
    let totalSaidas = 0;

    transacoes.forEach(t => {
      const val = Number(t.valor) || 0;
      const fp = (t.formaPagamento || '').toLowerCase();

      if (t.tipo === 'entrada') {
        totalEntradas += val;
        if (fp === 'dinheiro') {
          if (t.categoria === 'suprimento') {
            suprimentosDinheiro += val;
          } else {
            entradasDinheiro += val;
          }
        } else if (fp === 'pix') {
          totalPix += val;
        } else if (fp === 'cartao_debito' || fp === 'debito') {
          totalCartaoDebito += val;
        } else if (fp === 'cartao_credito' || fp === 'credito') {
          totalCartaoCredito += val;
        } else {
          totalOutros += val;
        }
      } else if (t.tipo === 'saida') {
        totalSaidas += val;
        if (fp === 'dinheiro') {
          if (t.categoria === 'saida') {
            sangriasDinheiro += val;
          } else {
            saidasDinheiro += val;
          }
        }
      }
    });

    const fundoTroco = Number(fechamentoHoje?.saldoAberturaDinheiro) || 0;
    const saldoDinheiroGaveta = fundoTroco + entradasDinheiro + suprimentosDinheiro - saidasDinheiro - sangriasDinheiro;
    const saldoLiquidoPeriodo = totalEntradas - totalSaidas;

    return {
      fundoTroco,
      entradasDinheiro,
      saidasDinheiro,
      sangriasDinheiro,
      suprimentosDinheiro,
      saldoDinheiroGaveta,
      totalPix,
      totalCartaoDebito,
      totalCartaoCredito,
      totalCartoes: totalCartaoDebito + totalCartaoCredito,
      totalOutros,
      totalEntradas,
      totalSaidas,
      saldoLiquidoPeriodo
    };
  }, [transacoes, fechamentoHoje]);

  // Lista de coletes em uso
  const coletesEmUso = useMemo(() => {
    return transacoes.filter(t => t.categoria === 'aluguel_coletes' && !t.coletesDevolvidos);
  }, [transacoes]);

  // ���������������������������� Abertura de Modais com Presets Rápidos ����������������������������
  const openPresetModal = (presetKey: string) => {
    setEditingItem(null);
    setModalData(todayStr);
    setModalHora(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    setModalComprovanteUrl(null);
    setModalObservacoes('');
    setModalClienteId('');
    setModalClienteNome('');
    setModalEmbarcacaoId('');
    setModalEmbarcacaoNome('');
    setModalCombustivelLitros('');
    setModalQtdColetes('1');

    if (presetKey === 'descida_jet') {
      setModalType('entrada');
      setModalCategoria('descida_avulsa_jet');
      setModalDescricao('Descida Avulsa de Jet Ski (Rampa)');
      setModalValor('100.00');
      setModalFormaPagto('pix');
      setModalClienteTipo('avulso');
      setIsModalOpen(true);
    } else if (presetKey === 'descida_lancha') {
      setModalType('entrada');
      setModalCategoria('descida_avulsa_lancha');
      setModalDescricao('Descida Avulsa de Lancha (Rampa)');
      setModalValor('150.00');
      setModalFormaPagto('pix');
      setModalClienteTipo('avulso');
      setIsModalOpen(true);
    } else if (presetKey === 'aluguel_coletes') {
      setModalType('entrada');
      setModalCategoria('aluguel_coletes');
      setModalDescricao('Aluguel de Colete Salva-Vidas (1 un)');
      setModalValor('100.00');
      setModalQtdColetes('1');
      setModalFormaPagto('pix');
      setModalClienteTipo('avulso');
      setIsModalOpen(true);
    } else if (presetKey === 'combustivel') {
      setModalType('entrada');
      setModalCategoria('combustivel');
      setModalDescricao('Abastecimento de Combustível');
      setModalValor('');
      setModalFormaPagto('pix');
      setModalClienteTipo('cotista');
      setIsModalOpen(true);
    } else if (presetKey === 'taxa_limpeza') {
      setModalType('entrada');
      setModalCategoria('taxa_limpeza');
      setModalDescricao('Taxa de Limpeza de Embarcação');
      setModalValor('');
      setModalFormaPagto('pix');
      setModalClienteTipo('cotista');
      setIsModalOpen(true);
    } else if (presetKey === 'diarista') {
      setModalType('saida');
      setModalCategoria('diarista');
      setModalDescricao('Pagamento de Diarista');
      setModalValor('');
      setModalDiaristaNome('');
      setModalDiaristaData(todayStr);
      setModalFormaPagto('dinheiro');
      setIsModalOpen(true);
    } else if (presetKey === 'compra_operacional') {
      setModalType('saida');
      setModalCategoria('compra_operacional');
      setModalDescricao('Compra Operacional / Insumos do Píer');
      setModalValor('');
      setModalFormaPagto('dinheiro');
      setIsModalOpen(true);
    } else if (presetKey === 'saida') {
      setModalType('saida');
      setModalCategoria('sangria');
      setModalDescricao('Sangria de Caixa (Retirada de Dinheiro da Gaveta)');
      setModalValor('');
      setModalFormaPagto('dinheiro');
      setIsModalOpen(true);
    } else if (presetKey === 'suprimento') {
      setModalType('entrada');
      setModalCategoria('suprimento');
      setModalDescricao('Suprimento de Caixa (Fundo de Troco Adicional)');
      setModalValor('');
      setModalFormaPagto('dinheiro');
      setIsModalOpen(true);
    } else if (presetKey === 'outra_entrada') {
      setModalType('entrada');
      setModalCategoria('outros_entrada');
      setModalDescricao('');
      setModalValor('');
      setModalFormaPagto('pix');
      setIsModalOpen(true);
    } else if (presetKey === 'outra_saida') {
      setModalType('saida');
      setModalCategoria('outros_saida');
      setModalDescricao('');
      setModalValor('');
      setModalFormaPagto('dinheiro');
      setIsModalOpen(true);
    }
  };

  // Abrir modal para edição de transação existente
  const handleEditItem = (item: TransacaoCaixaMarina) => {
    setEditingItem(item);
    setModalType(item.tipo);
    setModalCategoria(item.categoria);
    setModalDescricao(item.descricao);
    setModalValor(item.valor.toString());
    setModalFormaPagto(item.formaPagamento);
    setModalData(item.data);
    setModalHora(item.hora || '');
    setModalClienteTipo(item.clienteTipo || 'avulso');
    setModalClienteId(item.clienteId || '');
    setModalClienteNome(item.clienteNome || '');
    setModalEmbarcacaoId(item.embarcacaoId || '');
    setModalEmbarcacaoNome(item.embarcacaoNome || '');
    setModalCombustivelLitros(item.combustivelLitros ? item.combustivelLitros.toString() : '');
    setModalQtdColetes(item.quantidadeColetes ? item.quantidadeColetes.toString() : '1');
    setModalObservacoes(item.observacoes || '');
    setModalComprovanteUrl(item.comprovanteUrl || null);
    setIsModalOpen(true);
  };

  // Upload de Comprovante
  const handleUploadComprovante = async (e: React.ChangeEvent<HTMLInputElement>, targetSetter: (url: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/upload/comprovante', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('admin_token')}` },
        body: formData
      });
      const data = await res.json();
      if (data.url) {
        targetSetter(data.url);
      } else {
        toast.error(data.message || 'Erro ao enviar comprovante.');
      }
    } catch (err) {
      toast.error('Erro de conexão ao enviar arquivo.');
    } finally {
      setIsUploading(false);
    }
  };

  // Salvar Transação (Criação / Atualização)
  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const valNum = Number(modalValor);
    if (isNaN(valNum) || valNum <= 0) {
      toast.warning('Por favor, informe um valor válido maior que zero.');
      return;
    }
    if (!modalDescricao.trim()) {
      toast.warning('Por favor, preencha a descrição do lançamento.');
      return;
    }
    if (modalFormaPagto === 'faturado' && !modalClienteId) {
      toast.warning('Para lançamentos "Faturados (Pendurar)" é obrigatório selecionar um cliente.');
      return;
    }

    setIsSubmitting(true);
    let finalDescricao = modalDescricao.trim();
    if (modalCategoria === 'diarista') {
      finalDescricao = `Pagamento de Diarista${modalDiaristaNome ? ` - ${modalDiaristaNome}` : ''}${modalDiaristaData ? ` (Diária: ${formatDisplayDate(modalDiaristaData)})` : ''}`;
    }

    const payload: TransacaoCaixaMarina = {
      id: editingItem ? editingItem.id : `cx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      tipo: modalType,
      categoria: modalCategoria,
      descricao: finalDescricao,
      valor: valNum,
      formaPagamento: modalFormaPagto,
      data: modalData,
      hora: modalHora || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      status: 'confirmado',
      clienteTipo: modalClienteTipo,
      clienteId: modalClienteId || null,
      clienteNome: modalClienteNome ? modalClienteNome.trim() : (modalClienteId ? clients.find(c => c.id === modalClienteId)?.nome : null),
      embarcacaoId: modalEmbarcacaoId || null,
      embarcacaoNome: modalEmbarcacaoNome ? modalEmbarcacaoNome.trim() : (modalEmbarcacaoId ? boats.find(b => b.id === modalEmbarcacaoId)?.nome : null),
      combustivelLitros: modalCombustivelLitros ? Number(modalCombustivelLitros) : null,
      quantidadeColetes: modalCategoria === 'aluguel_coletes' ? (Number(modalQtdColetes) || 1) : null,
      coletesDevolvidos: editingItem ? editingItem.coletesDevolvidos : false,
      comprovanteUrl: modalComprovanteUrl,
      observacoes: modalObservacoes ? modalObservacoes.trim() : null,
      registradoPor: currentOperator,
      createdAt: editingItem ? editingItem.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      const res = await fetch('/api/marina/caixa/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ action: 'upsert', data: payload })
      });

      if (!res.ok) throw new Error('Falha ao salvar lançamento');

      toast.success(editingItem ? 'Lançamento atualizado com sucesso!' : 'Lançamento registrado com sucesso!');
      setIsModalOpen(false);
      fetchCaixaData(true);
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao salvar no caixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Excluir Lançamento
  const handleDeleteTransaction = async (id: string) => {
    const ok = await confirm({
      title: 'Excluir lançamento do caixa?',
      description: 'Tem certeza que deseja excluir este lançamento do caixa? Esta ação ficará registrada.',
      confirmLabel: 'Excluir',
      variant: 'destructive',
    });
    if (!ok) return;

    try {
      const res = await fetch('/api/marina/caixa/transacoes/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ action: 'delete', data: { id } })
      });

      if (!res.ok) throw new Error('Falha ao excluir');
      toast.success('Lançamento excluído.');
      fetchCaixaData(true);
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao excluir lançamento.');
    }
  };

  // Devolver Coletes
  const handleDevolverColetes = async (id: string) => {
    const ok = await confirm({
      title: 'Devolução de coletes',
      description: 'Confirmar a devolução dos coletes salva-vidas?',
      confirmLabel: 'Confirmar Devolução',
    });
    if (!ok) return;
    try {
      const res = await fetch('/api/marina/caixa/transacoes/devolver-coletes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ id, devolvidoPor: currentOperator })
      });
      if (!res.ok) throw new Error('Erro ao registrar devolução');
      toast.success('Devolução dos coletes registrada!');
      fetchCaixaData(true);
    } catch (err: any) {
      toast.error(err.message || 'Erro ao registrar devolução.');
    }
  };

  // Abertura de Caixa
  const handleAbrirCaixa = async (e: React.FormEvent) => {
    e.preventDefault();
    const fundoNum = Number(aberturaValor);
    if (isNaN(fundoNum) || fundoNum < 0) {
      toast.warning('Informe um valor de fundo de troco válido (pode ser R$ 0,00).');
      return;
    }

    setIsSubmitting(true);
    const payload = {
      id: `fech_${todayStr}`,
      data: todayStr,
      saldoAberturaDinheiro: fundoNum,
      totalEntradasDinheiro: 0,
      totalSaidasDinheiro: 0,
      totalSangriasDinheiro: 0,
      saldoEsperadoDinheiro: fundoNum,
      saldoContadoDinheiro: 0,
      diferencaDinheiro: 0,
      totalPix: 0,
      totalCartaoDebito: 0,
      totalCartaoCredito: 0,
      totalGeralEntradas: 0,
      totalGeralSaidas: 0,
      saldoFinalTotal: fundoNum,
      status: 'aberto',
      abertoPor: currentOperator,
      abertoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      createdAt: new Date().toISOString()
    };

    try {
      const res = await fetch('/api/marina/caixa/fechamento/salvar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Erro ao abrir caixa');
      toast.success('Caixa aberto com sucesso!');
      setIsAberturaModalOpen(false);
      fetchCaixaData(true);
    } catch (err: any) {
      toast.error(err.message || 'Erro ao abrir caixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Fechamento Diário de Caixa
  const handleFecharCaixa = async (e: React.FormEvent) => {
    e.preventDefault();
    const contadoNum = Number(fechamentoContado);
    if (isNaN(contadoNum) || contadoNum < 0) {
      toast.warning('Informe o valor total em dinheiro físico contado na gaveta.');
      return;
    }

    setIsSubmitting(true);
    const esperadoDinheiro = metrics.saldoDinheiroGaveta;
    const diferenca = contadoNum - esperadoDinheiro;

    const payload = {
      id: fechamentoHoje ? fechamentoHoje.id : `fech_${todayStr}`,
      data: todayStr,
      saldoAberturaDinheiro: metrics.fundoTroco,
      totalEntradasDinheiro: metrics.entradasDinheiro,
      totalSaidasDinheiro: metrics.saidasDinheiro,
      totalSangriasDinheiro: metrics.sangriasDinheiro,
      saldoEsperadoDinheiro: esperadoDinheiro,
      saldoContadoDinheiro: contadoNum,
      diferencaDinheiro: diferenca,
      totalPix: metrics.totalPix,
      totalCartaoDebito: metrics.totalCartaoDebito,
      totalCartaoCredito: metrics.totalCartaoCredito,
      totalGeralEntradas: metrics.totalEntradas,
      totalGeralSaidas: metrics.totalSaidas,
      saldoFinalTotal: contadoNum + metrics.totalPix + metrics.totalCartoes,
      status: 'fechado',
      abertoPor: fechamentoHoje?.abertoPor || currentOperator,
      abertoEm: fechamentoHoje?.abertoEm || '08:00',
      fechadoPor: currentOperator,
      fechadoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      observacoesFechamento: fechamentoObs.trim() || null,
      createdAt: fechamentoHoje?.createdAt || new Date().toISOString()
    };

    try {
      const res = await fetch('/api/marina/caixa/fechamento/salvar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Erro ao salvar fechamento');
      toast.success('Fechamento de caixa realizado com sucesso!');
      setIsFechamentoModalOpen(false);
      fetchCaixaData(true);
    } catch (err: any) {
      toast.error(err.message || 'Erro ao realizar fechamento do caixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Baixa de Abastecimento do Píer
  const handleBaixarAbastecimento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baixaModalItem) return;

    const valNum = Number(baixaValorTotal);
    if (isNaN(valNum) || valNum <= 0) {
      toast.warning('Informe um valor válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/marina/caixa/abastecimentos-baixar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({
          reservaId: baixaModalItem.reservaId,
          formaPagamento: baixaFormaPagto,
          valorTotal: valNum,
          operadorNome: currentOperator,
          comprovanteUrl: baixaComprovanteUrl
        })
      });

      if (!res.ok) throw new Error('Erro ao dar baixa no abastecimento');

      toast.success('Baixa de abastecimento confirmada!');
      setBaixaModalItem(null);
      fetchCaixaData(true);
      if (reloadData) reloadData();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao processar baixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Helper para badge de forma de pagamento
  const renderPaymentBadge = (fp: string) => {
    const p = (fp || '').toLowerCase();
    if (p === 'dinheiro') {
      return (
        <Badge variant="success" className="gap-1.5 px-2.5 py-0.5">
          <Banknote className="w-3.5 h-3.5" /> Dinheiro (Gaveta)
        </Badge>
      );
    }
    if (p === 'pix') {
      return (
        <Badge
          variant="outline"
          className="gap-1.5 px-2.5 py-0.5 bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/35"
        >
          <QrCode className="w-3.5 h-3.5" /> PIX
        </Badge>
      );
    }
    if (p === 'cartao_debito' || p === 'debito') {
      return (
        <Badge variant="info" className="gap-1.5 px-2.5 py-0.5">
          <CreditCard className="w-3.5 h-3.5" /> Débito
        </Badge>
      );
    }
    if (p === 'cartao_credito' || p === 'credito') {
      return (
        <Badge
          variant="outline"
          className="gap-1.5 px-2.5 py-0.5 bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/35"
        >
          <CreditCard className="w-3.5 h-3.5" /> Crédito
        </Badge>
      );
    }
    return <Badge variant="secondary" className="px-2.5 py-0.5">{fp}</Badge>;
  };

  // Helper para categoria formatada
  const getCategoryLabel = (cat: string) => {
    switch (cat) {
      case 'combustivel':
        return 'Combustível';
      case 'descida_avulsa_jet': return 'Descida Jet (Rampa)';
      case 'descida_avulsa_lancha': return 'Descida Lancha (Rampa)';
      case 'aluguel_coletes': return 'Aluguel de Coletes';
      case 'taxa_limpeza': return 'Taxa de Limpeza';
      case 'diarista': return 'Diarista';
      case 'compra_operacional': return 'Compra Operacional';
      case 'manutencao_equipamentos': return 'Manutenção / Trator';
      case 'limpeza_pier': return 'Limpeza do Píer';
      case 'sangria': return 'Sangria de Gaveta';
      case 'suprimento': return 'Fundo de Troco / Suprimento';
      case 'outros_entrada': return 'Outra Entrada';
      case 'outros_saida': return 'Outra Saída';
      default: return cat;
    }
  };

  return (
    <div className="flex-1 bg-background min-h-screen text-foreground font-sans pb-20">

      {/* HEADER FIXO */}
      <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-xl border-b border-border px-4 py-3 md:px-8 md:py-4 flex flex-col md:flex-row items-center justify-between gap-3 transition-all">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight leading-none mb-1 text-foreground">Caixa da Marina</h1>
            {fechamentoHoje?.status === 'aberto' ? (
              <Badge variant="success" size="sm" className="gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Aberto por {fechamentoHoje.abertoPor || 'Gerente'}
              </Badge>
            ) : fechamentoHoje?.status === 'fechado' ? (
              <Badge variant="secondary" size="sm" className="gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
                Fechado ({fechamentoHoje.fechadoEm})
              </Badge>
            ) : (
              <Badge variant="warning" size="sm" className="gap-1.5">
                <AlertCircle className="w-3 h-3" />
                Aguardando Abertura
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {fechamentoHoje?.status !== 'aberto' ? (
            <Button
              variant="success"
              onClick={() => {
                setAberturaValor('0.00');
                setIsAberturaModalOpen(true);
              }}
              className="rounded-full px-4"
            >
              <CheckCircle2 className="w-4 h-4" /> Abrir Caixa
            </Button>
          ) : (
            <Button
              onClick={() => {
                setFechamentoContado(metrics.saldoDinheiroGaveta.toFixed(2));
                setFechamentoObs('');
                setIsFechamentoModalOpen(true);
              }}
              className="rounded-full px-4"
            >
              <ShieldCheck className="w-4 h-4" /> Fechar Caixa
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            onClick={async () => {
              const periodLabel = startDate && endDate ? `De ${formatDisplayDate(startDate)} até ${formatDisplayDate(endDate)}` : startDate ? formatDisplayDate(startDate) : 'Período Completo';
              await generateMarinaCaixaPDF(
                transacoes,
                metrics,
                fechamentoHoje,
                currentOperator,
                periodLabel
              );
            }}
            className="rounded-full"
            title="Imprimir Relatório (PDF)"
          >
            <Printer className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => fetchCaixaData()}
            disabled={refreshing}
            className="rounded-full"
            title="Atualizar"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 md:p-8 space-y-6">

        {/* Saldo Principal */}
        <section className="flex flex-col items-center justify-center py-4">
          <span className="text-[13px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">
            Dinheiro em Gaveta
          </span>
          <h2 className="text-5xl md:text-6xl font-semibold tracking-[-0.04em] text-foreground flex items-center gap-2 tabular-nums">
            <span className="text-3xl font-medium text-muted-foreground translate-y-1">R$</span>
            {formatCurrency(metrics.saldoDinheiroGaveta).replace('R$', '').trim()}
          </h2>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <div className="px-3.5 py-1.5 bg-muted border border-border rounded-full text-xs font-semibold flex items-center gap-1.5 tabular-nums">
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="text-muted-foreground">Entradas:</span> {formatCurrency(metrics.entradasDinheiro)}
            </div>
            <div className="px-3.5 py-1.5 bg-muted border border-border rounded-full text-xs font-semibold flex items-center gap-1.5 tabular-nums">
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              <span className="text-muted-foreground">Saídas:</span> {formatCurrency(metrics.saidasDinheiro + metrics.sangriasDinheiro)}
            </div>
          </div>
        </section>

        {/* METRICS */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard
            label="Total PIX"
            value={formatCurrency(metrics.totalPix)}
            icon={<QrCode />}
            iconTone="info"
          />
          <KpiCard
            label="Cartões (D/C)"
            value={formatCurrency(metrics.totalCartoes)}
            icon={<CreditCard />}
            iconTone="mx"
          />
          <KpiCard
            label="Total Movido"
            value={formatCurrency(metrics.totalEntradas)}
            icon={<ArrowUpRight />}
            iconTone="success"
          />
          <KpiCard
            label="Líquido"
            value={formatCurrency(metrics.saldoLiquidoPeriodo)}
            icon={<DollarSign />}
            iconTone={metrics.saldoLiquidoPeriodo >= 0 ? 'neutral' : 'destructive'}
          />
        </div>

        {/* QUICK ACTIONS */}
        <Card className="rounded-2xl shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-4 px-1">
              <h3 className="text-[15px] font-semibold tracking-tight flex items-center gap-2 text-foreground">
                <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Ações Rápidas
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2.5 sm:gap-3">
              {[
                { key: 'descida_jet', icon: Ship, color: 'bg-emerald-500', title: 'Descida Jet', sub: 'R$ 100' },
                { key: 'descida_lancha', icon: Ship, color: 'bg-teal-500', title: 'Descida Lancha', sub: 'R$ 150' },
                { key: 'aluguel_coletes', icon: LifeBuoy, color: 'bg-sky-500', title: 'Colete', sub: 'R$ 100' },
                { key: 'combustivel', icon: QrCode, color: 'bg-indigo-500', title: 'Combustível', sub: 'Entrada' },
                { key: 'taxa_limpeza', icon: FileText, color: 'bg-cyan-500', title: 'Limpeza', sub: 'Avulso' },
                { key: 'diarista', icon: Minus, color: 'bg-rose-500', title: 'Diarista', sub: 'Saída' },
                { key: 'compra_operacional', icon: FileText, color: 'bg-amber-500', title: 'Compras', sub: 'Saída' },
                { key: 'sangria', icon: Banknote, color: 'bg-purple-500', title: 'Sangria', sub: 'Retirada' },
                { key: 'outra_entrada', icon: Plus, color: 'bg-muted-foreground', title: 'Livre', sub: 'Outros' }
              ].map(act => (
                <button
                  key={act.key}
                  type="button"
                  onClick={() => openPresetModal(act.key as any)}
                  className="flex flex-col items-center justify-center aspect-square p-2 rounded-2xl bg-muted hover:bg-muted/80 border border-border/50 active:scale-95 transition-all duration-200 cursor-pointer"
                >
                  <div className={`w-10 h-10 rounded-xl text-white flex items-center justify-center mb-1.5 shadow-sm ${act.color}`}>
                    <act.icon className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold text-foreground leading-tight text-center">{act.title}</span>
                  <span className="text-[10px] font-medium text-muted-foreground">{act.sub}</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* ALERTS (Pendentes e Coletes) */}
        {(abastecimentosPendentes.length > 0 || coletesEmUso.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

            {abastecimentosPendentes.length > 0 && (
              <div className="bg-amber-500/10 dark:bg-amber-500/15 rounded-2xl p-5 shadow-sm border border-amber-500/25 dark:border-amber-500/30">
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  <h3 className="text-[15px] font-semibold text-amber-900 dark:text-amber-200 tracking-tight">{abastecimentosPendentes.length} Pendente(s) de Baixa</h3>
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {abastecimentosPendentes.map(item => (
                    <div key={item.reservaId} className="bg-card/90 backdrop-blur-md p-3.5 rounded-xl border border-border/60 shadow-xs flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-semibold text-foreground">{item.embarcacaoNome}</span>
                          {item.semCobrancaNaHora && (
                            <Badge variant="warning" size="sm">
                              Sem cobrança · Conferir
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {item.litros}L • {item.clienteNome}{item.operador ? ` • Por: ${item.operador}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-[13px] text-foreground tabular-nums">{formatCurrency(item.valorTotal)}</span>
                        <Button
                          size="icon-sm"
                          onClick={() => {
                            setBaixaModalItem(item);
                            setBaixaFormaPagto(item.formaPagamentoSugerida || 'pix');
                            setBaixaValorTotal(item.valorTotal.toFixed(2));
                            setBaixaComprovanteUrl(item.comprovanteUrl || null);
                          }}
                          className="rounded-full bg-amber-500 hover:bg-amber-600 text-white"
                          title="Dar baixa no abastecimento"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {coletesEmUso.length > 0 && (
              <div className="bg-sky-500/10 dark:bg-sky-500/15 rounded-2xl p-5 shadow-sm border border-sky-500/25 dark:border-sky-500/30">
                <div className="flex items-center gap-2 mb-3">
                  <LifeBuoy className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                  <h3 className="text-[15px] font-semibold text-sky-900 dark:text-sky-200 tracking-tight">{coletesEmUso.length} Colete(s) em Uso</h3>
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {coletesEmUso.map(c => (
                    <div key={c.id} className="bg-card/90 backdrop-blur-md p-3.5 rounded-xl border border-border/60 shadow-xs flex items-center justify-between">
                      <div>
                        <div className="text-[13px] font-semibold text-foreground">{c.clienteNome || 'Avulso'}</div>
                        <div className="text-[11px] text-muted-foreground">{c.quantidadeColetes || 1} un • {c.hora}</div>
                      </div>
                      <Button
                        size="xs"
                        onClick={() => handleDevolverColetes(c.id)}
                        className="rounded-full bg-sky-600 hover:bg-sky-700 text-white px-3"
                      >
                        Devolver
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

        {/* TRANSACTIONS SECTION */}
        <Card className="rounded-2xl shadow-sm">
          <CardContent className="p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
              <div>
                <h3 className="text-[17px] font-semibold tracking-tight text-foreground">Movimentações</h3>
                <p className="text-xs text-muted-foreground">{transacoes.length} transações no período</p>
              </div>

              {/* Segmented Filter & Search */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-muted p-1 rounded-full text-xs font-medium border border-border/60">
                  {[
                    { key: 'today', label: 'Hoje' },
                    { key: 'yesterday', label: 'Ontem' },
                    { key: '7days', label: '7D' },
                    { key: 'this_month', label: 'Mês' },
                    { key: 'all', label: 'Tudo' }
                  ].map(p => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => handleSelectPreset(p.key as any)}
                      className={`px-3 py-1 rounded-full transition-all duration-200 cursor-pointer ${
                        periodPreset === p.key
                          ? 'bg-card text-foreground shadow-xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:w-48">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Buscar..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="h-8 pl-8 pr-3 text-xs rounded-full bg-muted/60"
                  />
                </div>

                <Button
                  variant={showFiltersPanel ? 'default' : 'outline'}
                  size="icon-sm"
                  onClick={() => setShowFiltersPanel(!showFiltersPanel)}
                  className="rounded-full"
                  title="Filtros Avançados"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Advanced Filter Drawer */}
            {showFiltersPanel && (
              <div className="mb-5 p-4 bg-muted/60 rounded-xl border border-border grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase">Início</Label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={e => {
                      setStartDate(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    className="bg-card"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase">Fim</Label>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={e => {
                      setEndDate(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    className="bg-card"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase">Tipo</Label>
                  <Select
                    value={filterTipo}
                    onValueChange={val => setFilterTipo(val)}
                  >
                    <SelectTrigger className="bg-card">
                      <SelectValue placeholder="Todos os Tipos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os Tipos</SelectItem>
                      <SelectItem value="entrada">Entradas</SelectItem>
                      <SelectItem value="saida">Saídas</SelectItem>
                      <SelectItem value="sangria">Sangrias</SelectItem>
                      <SelectItem value="abertura">Aberturas</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase">Pagamento</Label>
                  <Select
                    value={filterFormaPagto}
                    onValueChange={val => setFilterFormaPagto(val)}
                  >
                    <SelectTrigger className="bg-card">
                      <SelectValue placeholder="Todas as Formas" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todas">Todas as Formas</SelectItem>
                      <SelectItem value="dinheiro">Dinheiro</SelectItem>
                      <SelectItem value="pix">PIX</SelectItem>
                      <SelectItem value="debito">Débito</SelectItem>
                      <SelectItem value="credito">Crédito</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* Activity List */}
            {loading ? (
              <div className="py-16 text-center text-muted-foreground">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-primary/60" />
                <p className="text-xs font-medium">Carregando movimentações...</p>
              </div>
            ) : transacoes.length === 0 ? (
              <EmptyState
                icon={<FileText />}
                title="Nenhuma movimentação"
                description="Nenhum registro encontrado para este período."
                className="border-none bg-transparent py-12"
              />
            ) : (
              <div className="divide-y divide-border/70">
                {transacoes.map((t) => {
                  const isEntrada = t.tipo === 'entrada';

                  return (
                    <div
                      key={t.id}
                      className="py-3.5 px-2 flex items-center justify-between hover:bg-muted/50 rounded-xl transition-colors duration-150 group"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          t.tipo === 'entrada' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                          t.tipo === 'saida' ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400' :
                          isEntrada ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}>
                          {t.categoria === 'descida_avulsa_jet' || t.categoria === 'descida_avulsa_lancha' ? <Ship className="w-5 h-5"/> :
                           t.categoria === 'aluguel_coletes' ? <LifeBuoy className="w-5 h-5"/> :
                           (t.categoria === 'combustivel') ? <QrCode className="w-5 h-5"/> :
                           t.categoria === 'saida' ? <Banknote className="w-5 h-5"/> :
                           isEntrada ? <ArrowUpRight className="w-5 h-5"/> : <ArrowDownRight className="w-5 h-5"/>}
                        </div>

                        <div>
                          <div className="text-[13px] font-semibold text-foreground flex items-center gap-2">
                            <span>{t.descricao}</span>
                            {t.clienteNome && (
                              <span className="text-[11px] font-normal text-muted-foreground">({t.clienteNome})</span>
                            )}
                            {t.comprovanteUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(t.comprovanteUrl || null)}
                                className="text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 p-0.5 cursor-pointer"
                                title="Ver Comprovante"
                              >
                                <LinkIcon className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                            <span className="tabular-nums">{formatDisplayDate(t.data)} • {t.hora}</span>
                            <span>•</span>
                            <span className="uppercase font-medium text-[10px] tracking-wide px-1.5 py-0.5 bg-muted rounded-md text-foreground border border-border/50">
                              {t.formaPagamento}
                            </span>
                            {t.registradoPor && (
                              <>
                                <span>•</span>
                                <span>{t.registradoPor}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className={`text-[14px] font-semibold tracking-tight tabular-nums ${
                            t.tipo === 'entrada' ? 'text-emerald-600 dark:text-emerald-400' :
                            isEntrada ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}>
                            {isEntrada ? '+' : '-'}{formatCurrency(t.valor)}
                          </div>
                          <div className="text-[10px] text-muted-foreground capitalize">
                            {getCategoryLabel(t.categoria)}
                          </div>
                        </div>

                        <div className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => window.print()}
                            className="rounded-full"
                            title="Imprimir Recibo"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleDeleteTransaction(t.id)}
                            className="rounded-full hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

      </main>

      {/* MODAL: ABERTURA DE CAIXA */}
      <Dialog open={isAberturaModalOpen} onOpenChange={setIsAberturaModalOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle>Abertura de Caixa</DialogTitle>
                <DialogDescription>Informe o valor inicial em dinheiro na gaveta.</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleAbrirCaixa} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Fundo de Gaveta Inicial (R$)
              </Label>
              <Input
                type="number"
                step="0.01"
                value={aberturaValor}
                onChange={e => setAberturaValor(e.target.value)}
                placeholder="0.00"
                className="h-12 text-2xl font-semibold tabular-nums"
                autoFocus
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsAberturaModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                {isSubmitting ? 'Abrindo...' : 'Confirmar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: FECHAMENTO DE CAIXA */}
      <Dialog open={isFechamentoModalOpen} onOpenChange={setIsFechamentoModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle>Fechamento de Caixa</DialogTitle>
                <DialogDescription>Confira o valor físico e registre o fechamento do dia.</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleFecharCaixa} className="space-y-4">
            <div className="bg-muted p-4 rounded-xl border border-border/60 space-y-2 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Dinheiro Esperado na Gaveta:</span>
                <span className="font-semibold text-foreground tabular-nums">{formatCurrency(metrics.saldoDinheiroGaveta)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total PIX Registrado:</span>
                <span className="font-semibold text-foreground tabular-nums">{formatCurrency(metrics.totalPix)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total Cartões Registrado:</span>
                <span className="font-semibold text-foreground tabular-nums">{formatCurrency(metrics.totalCartoes)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Valor Contado em Dinheiro (R$)
              </Label>
              <Input
                type="number"
                step="0.01"
                value={fechamentoContado}
                onChange={e => setFechamentoContado(e.target.value)}
                className="h-12 text-2xl font-semibold tabular-nums"
                autoFocus
              />
              {parseFloat(fechamentoContado || '0') !== metrics.saldoDinheiroGaveta && (
                <div className={`text-xs mt-1 font-medium tabular-nums ${parseFloat(fechamentoContado || '0') > metrics.saldoDinheiroGaveta ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  Diferença: {formatCurrency(parseFloat(fechamentoContado || '0') - metrics.saldoDinheiroGaveta)}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Observações do Fechamento
              </Label>
              <Textarea
                value={fechamentoObs}
                onChange={e => setFechamentoObs(e.target.value)}
                placeholder="Opcional..."
                rows={2}
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsFechamentoModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                {isSubmitting ? 'Fechando...' : 'Finalizar Fechamento'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: PRESET / NOVO LAN�!AMENTO */}
      {/* MODAL: PRESET / NOVO LANÇAMENTO */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-md max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-full text-white flex items-center justify-center shrink-0 ${modalType === 'entrada' ? 'bg-emerald-500' : 'bg-rose-500'}`}>
                {modalType === 'entrada' ? <ArrowUpRight className="w-4 h-4"/> : <ArrowDownRight className="w-4 h-4"/>}
              </div>
              <div>
                <DialogTitle>{getCategoryLabel(modalCategoria) || 'Lançamento'}</DialogTitle>
                <DialogDescription className="uppercase font-medium">{modalType}</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleSaveTransaction} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Valor (R$)</Label>
              <Input
                type="number"
                step="0.01"
                value={modalValor}
                onChange={e => setModalValor(e.target.value)}
                placeholder="0.00"
                className="h-12 text-2xl font-semibold tabular-nums"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Forma de Pagamento</Label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { key: 'dinheiro', label: 'Dinheiro' },
                  { key: 'pix', label: 'PIX' },
                  { key: 'debito', label: 'Débito' },
                  { key: 'credito', label: 'Crédito' },
                  { key: 'faturado', label: 'Faturado (Pendurar)' }
                ].map(f => (
                  <Button
                    key={f.key}
                    type="button"
                    size="sm"
                    variant={modalFormaPagto === f.key ? 'default' : 'outline'}
                    onClick={() => setModalFormaPagto(f.key as any)}
                    className="h-auto min-h-8 py-1.5 px-2 whitespace-normal text-center leading-tight"
                  >
                    {f.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Descrição</Label>
              <Input
                type="text"
                value={modalDescricao}
                onChange={e => setModalDescricao(e.target.value)}
              />
            </div>

            {modalCategoria === 'diarista' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Nome do Diarista</Label>
                  <Input
                    type="text"
                    value={modalDiaristaNome}
                    onChange={e => setModalDiaristaNome(e.target.value)}
                    placeholder="Nome"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data da Diária</Label>
                  <Input
                    type="date"
                    value={modalDiaristaData}
                    onChange={e => setModalDiaristaData(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Cliente (Opcional)</Label>
                  <Input
                    type="text"
                    value={modalClienteNome}
                    onChange={e => setModalClienteNome(e.target.value)}
                    placeholder="Nome do cliente"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Embarcação (Opcional)</Label>
                  <Input
                    type="text"
                    value={modalEmbarcacaoNome}
                    onChange={e => setModalEmbarcacaoNome(e.target.value)}
                    placeholder="Nome / vaga"
                  />
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                {isSubmitting ? 'Salvando...' : 'Confirmar Lançamento'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: BAIXA DE ABASTECIMENTO */}
      <Dialog open={!!baixaModalItem} onOpenChange={open => { if (!open) setBaixaModalItem(null); }}>
        <DialogContent className="sm:max-w-md">
          {baixaModalItem && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <QrCode className="w-4 h-4" />
                  </div>
                  <div>
                    <DialogTitle>Baixa de Abastecimento</DialogTitle>
                    <DialogDescription>{baixaModalItem.embarcacaoNome}</DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <form onSubmit={handleBaixarAbastecimento} className="space-y-4">
                <div className="bg-muted p-3.5 rounded-xl border border-border/60 text-xs space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Cliente:</span>
                    <span className="font-medium text-foreground">{baixaModalItem.clienteNome}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Volume:</span>
                    <span className="font-medium text-foreground tabular-nums">{baixaModalItem.litros} Litros</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Valor Total:</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">{formatCurrency(baixaModalItem.valorTotal)}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Forma de Pagamento Confirmada</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      { key: 'dinheiro', label: 'Dinheiro' },
                      { key: 'pix', label: 'PIX' },
                      { key: 'debito', label: 'Débito' },
                      { key: 'credito', label: 'Crédito' },
                      { key: 'faturado', label: 'Faturado (Pendurar)' }
                    ].map(f => (
                      <Button
                        key={f.key}
                        type="button"
                        size="sm"
                        variant={baixaFormaPagto === f.key ? 'default' : 'outline'}
                        onClick={() => {
                          setBaixaFormaPagto(f.key as any);
                          if (baixaModalItem?.litros) {
                            setBaixaValorTotal((Number(baixaModalItem.litros) * getFuelPrice(f.key)).toFixed(2));
                          }
                        }}
                        className="h-auto min-h-8 py-1.5 px-2 whitespace-normal text-center leading-tight"
                      >
                        {f.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Valor Confirmado (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={baixaValorTotal}
                    onChange={e => setBaixaValorTotal(e.target.value)}
                    className="h-11 text-xl font-semibold tabular-nums"
                  />
                </div>

                {baixaModalItem.comprovanteUrl && (
                  <div className="flex items-center justify-between p-3 bg-muted rounded-xl border border-border/60 text-xs">
                    <span className="text-muted-foreground">Comprovante enviado pelo operador:</span>
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(baixaModalItem.comprovanteUrl || null)}
                      className="text-sky-600 dark:text-sky-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <LinkIcon className="w-3.5 h-3.5" /> Ver Arquivo
                    </button>
                  </div>
                )}

                <DialogFooter>
                  <Button variant="outline" onClick={() => setBaixaModalItem(null)}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="success" isLoading={isSubmitting}>
                    {isSubmitting ? 'Confirmando...' : 'Confirmar e Baixar'}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* LIGHTBOX DE COMPROVANTE */}
      <Dialog open={!!lightboxUrl} onOpenChange={open => { if (!open) setLightboxUrl(null); }}>
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0">
          {lightboxUrl && (
            <>
              <DialogHeader className="p-4 border-b border-border pr-12">
                <DialogTitle className="text-sm">Comprovante de Pagamento</DialogTitle>
                <DialogDescription className="sr-only">Visualização do comprovante anexado.</DialogDescription>
              </DialogHeader>
              <div className="p-4 max-h-[70vh] overflow-auto flex items-center justify-center bg-muted">
                {lightboxUrl.endsWith('.pdf') ? (
                  <iframe src={lightboxUrl} className="w-full h-96 rounded-xl border border-border" title="Comprovante PDF" />
                ) : (
                  <img src={lightboxUrl} alt="Comprovante" className="max-w-full rounded-xl object-contain shadow-sm" />
                )}
              </div>
              <div className="p-3 bg-card border-t border-border text-right">
                <a
                  href={lightboxUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  Abrir em nova aba <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {ConfirmDialogElement}
    </div>
  );
};

