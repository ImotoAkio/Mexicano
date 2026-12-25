import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Printer, 
  Download, 
  Trash2, 
  Upload, 
  Image as ImageIcon, 
  FileText, 
  RefreshCw,
  Compass,
  Search,
  Calendar,
  Eye,
  CheckCircle2,
  Clock,
  Users,
  Edit3,
  Ship,
  User,
  LayoutList,
  LayoutGrid,
  ChevronRight,
  ArrowUpRight,
  Check,
  MapPin,
  X
} from 'lucide-react';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import { getBoatCode } from '../utils/boatUtils';
import PlanoNavegacaoModal from './PlanoNavegacaoModal';
import EditarPlanoNavegacaoModal from './EditarPlanoNavegacaoModal';
import RemoverFilaConfirmModal from './RemoverFilaConfirmModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast
} from './ui';
// @ts-ignore
import logoSrc from '../assets/images/vale_nauticos_logo_1780256879963.png';
import logoMarinaSrc from '../../logos/logo_marina.svg';

interface AvisosSaidaPageProps {
  reservations?: any[];
  boats?: any[];
  clients?: any[];
  onReservationUpdated?: (updated: any) => void;
  onReservationRemoved?: (id: string, mode: 'cancel' | 'delete') => void;
}

export default function AvisosSaidaPage({
  reservations: propsReservations,
  boats: propsBoats,
  clients: propsClients,
  onReservationUpdated,
  onReservationRemoved
}: AvisosSaidaPageProps) {
  // Navigation: 'clientes' (Planos dos Clientes) vs 'gerador' (Gerador Manual / Em Branco)
  const [activeSection, setActiveSection] = useState<'clientes' | 'gerador'>('clientes');
  
  // View mode for client plans: 'tabela' (default, highly scanable) or 'cards' (clean flat cards)
  const [viewMode, setViewMode] = useState<'tabela' | 'cards'>('tabela');

  // Form fields (Gerador Manual)
  const [data, setData] = useState('');
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState('');
  const [nomeEmbarcacao, setNomeEmbarcacao] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState('');
  const [destino, setDestino] = useState('');
  const [previsaoSaida, setPrevisaoSaida] = useState('');
  const [previsaoChegada, setPrevisaoChegada] = useState('');
  const [observacao, setObservacao] = useState('');

  const userRole = (localStorage.getItem('admin_role') || '').toLowerCase().trim();
  const isGerente = userRole === 'marina_gerente';
  const canManagePlanos = isGerente || userRole === 'admin';

  // Logo and Header options
  const [logoOption, setLogoOption] = useState<'default' | 'empty' | 'custom'>(() => {
    return (isGerente && localStorage.getItem('avisos_saida_logoOption')) 
      ? (localStorage.getItem('avisos_saida_logoOption') as 'default' | 'empty' | 'custom') 
      : 'default';
  });
  const [customLogoBase64, setCustomLogoBase64] = useState<string>(() => {
    return (isGerente && localStorage.getItem('avisos_saida_customLogo')) || '';
  });
  const [customLogoName, setCustomLogoName] = useState<string>(() => {
    return (isGerente && localStorage.getItem('avisos_saida_customLogoName')) || '';
  });
  const [bannerText, setBannerText] = useState(() => {
    if (isGerente) {
      const saved = localStorage.getItem('avisos_saida_bannerText');
      if (saved && saved !== 'VILA NÁUTICA') return saved;
      return 'MARINA CLUB VELHO CHICO';
    }
    return 'VILA NÁUTICA';
  });

  // Save preferences for Gerente Marina
  useEffect(() => {
    if (isGerente) {
      localStorage.setItem('avisos_saida_logoOption', logoOption);
      localStorage.setItem('avisos_saida_customLogo', customLogoBase64);
      localStorage.setItem('avisos_saida_customLogoName', customLogoName);
      localStorage.setItem('avisos_saida_bannerText', bannerText);
    }
  }, [isGerente, logoOption, customLogoBase64, customLogoName, bannerText]);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Client Navigation Plans Data
  const [liveReservas, setLiveReservas] = useState<any[]>(propsReservations || []);
  const [liveBoats, setLiveBoats] = useState<any[]>(propsBoats || []);
  const [liveClients, setLiveClients] = useState<any[]>(propsClients || []);

  // Selected date filter (YYYY-MM-DD)
  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'confirmados' | 'pendentes'>('todos');

  // Modal de Detalhes, Edição e Remoção do Plano
  const [modalReserva, setModalReserva] = useState<any | null>(null);
  const [editingPlanoReserva, setEditingPlanoReserva] = useState<any | null>(null);
  const [removingReserva, setRemovingReserva] = useState<any | null>(null);

  // Sync props data or fetch from API
  useEffect(() => {
    if (propsReservations && propsReservations.length > 0) setLiveReservas(propsReservations);
    if (propsBoats && propsBoats.length > 0) setLiveBoats(propsBoats);
    if (propsClients && propsClients.length > 0) setLiveClients(propsClients);

    if (!propsReservations || propsReservations.length === 0) {
      const token = localStorage.getItem('admin_token');
      fetch('/api/marina/agendamentos', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      })
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) setLiveReservas(data);
        })
        .catch(() => {});
    }
  }, [propsReservations, propsBoats, propsClients]);

  // Helpers
  const getEmbarcacao = (id: string, r?: any) => {
    if (liveBoats.length > 0) {
      const b = liveBoats.find(item => item.id === id);
      if (b) return b;
    }
    return {
      id,
      nome: r?.embarcacaoNome || r?.modeloAvulso || 'Embarcação',
      tipo: r?.embarcacaoTipo || r?.tipoAvulso || 'lancha',
      vaga: r?.embarcacaoVaga
    };
  };

  const getCliente = (id: string, r?: any) => {
    if (liveClients.length > 0) {
      const c = liveClients.find(item => item.id === id);
      if (c) return c;
    }
    return {
      id,
      nome: r?.clienteNome || r?.nomeAvulso || 'Cliente',
      telefone: r?.clienteTelefone || r?.telefoneAvulso
    };
  };

  // Filtered reservations
  const filteredReservas = useMemo(() => {
    return liveReservas.filter((r: any) => {
      if (selectedDate && r.data !== selectedDate) return false;
      if (r.status === 'cancelado') return false;

      const isConfirmed = r.status === 'confirmado' || r.statusMarina === 'confirmada' || !!r.destino;
      if (statusFilter === 'confirmados' && !isConfirmed) return false;
      if (statusFilter === 'pendentes' && isConfirmed) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const b = getEmbarcacao(r.embarcacaoId, r);
        const c = getCliente(r.clienteId, r);
        const bNome = (b?.nome || r.modeloAvulso || '').toLowerCase();
        const cNome = (c?.nome || r.nomeAvulso || '').toLowerCase();
        const dest = (r.destino || '').toLowerCase();
        const vaga = (b?.vaga || r.embarcacaoVaga || '').toLowerCase();
        if (!bNome.includes(q) && !cNome.includes(q) && !dest.includes(q) && !vaga.includes(q)) {
          return false;
        }
      }

      return true;
    }).sort((a: any, b: any) => {
      const horaA = a.previsaoSaida || a.horaSaida || '99:99';
      const horaB = b.previsaoSaida || b.horaSaida || '99:99';
      return horaA.localeCompare(horaB);
    });
  }, [liveReservas, selectedDate, statusFilter, searchQuery, liveBoats, liveClients]);

  // Handle custom logo upload
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setCustomLogoName(file.name);
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setCustomLogoBase64(event.target.result as string);
          setLogoOption('custom');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const clearLogoUpload = () => {
    setCustomLogoBase64('');
    setCustomLogoName('');
    setLogoOption('default');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Set mock data
  const handleLoadMockData = () => {
    const today = new Date();
    const formattedDate = today.toLocaleDateString('pt-BR');
    
    setData(formattedDate);
    setNome('MARCOS SILVA');
    setTipo('LANCHA');
    setNomeEmbarcacao('FALCON 320');
    setPessoasABordo('06');
    setDestino('ILHA DO RODEADOURO');
    setPrevisaoSaida('10:00');
    setPrevisaoChegada('18:00');
    setObservacao('NENHUMA');
  };

  // Clear all fields
  const handleClearAll = () => {
    setData('');
    setNome('');
    setTipo('');
    setNomeEmbarcacao('');
    setPessoasABordo('');
    setDestino('');
    setPrevisaoSaida('');
    setPrevisaoChegada('');
    setObservacao('');
  };

  // Carregar dados de uma reserva específica no gerador manual
  const handleLoadReservaToForm = (reserva: any) => {
    const boat = getEmbarcacao(reserva.embarcacaoId, reserva);
    const client = getCliente(reserva.clienteId, reserva);

    let formattedDate = reserva.data || '';
    if (formattedDate.includes('-')) {
      const parts = formattedDate.split('-');
      if (parts.length === 3) formattedDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
    }

    setData(formattedDate);
    setNome(client?.nome || reserva.nomeAvulso || reserva.clienteNome || '');
    setTipo((boat?.tipo === 'jet' || reserva.tipoAvulso === 'jet') ? 'JET SKI' : 'LANCHA');
    setNomeEmbarcacao(boat ? getBoatCode(boat) : (reserva.modeloAvulso || ''));
    setPessoasABordo(String(reserva.pessoasABordo || '2'));
    setDestino(reserva.destino || 'ILHA DO RODEADOURO');
    setPrevisaoSaida(reserva.previsaoSaida || '09:00');
    setPrevisaoChegada(reserva.previsaoChegada || '17:00');
    setObservacao(reserva.observações || reserva.observacoes || reserva.observacoesDescida || 'NENHUMA');

    setActiveSection('gerador');
  };

  const handlePlanoUpdated = (updated: any) => {
    if (!updated?.id) return;
    setLiveReservas(prev => prev.map(r => (r.id === updated.id ? { ...r, ...updated } : r)));
    if (modalReserva?.id === updated.id) {
      setModalReserva((prev: any) => (prev ? { ...prev, ...updated } : updated));
    }
    onReservationUpdated?.(updated);
  };

  const handleCancelPlano = async (reserva: any) => {
    const token = localStorage.getItem('admin_token');
    const res = await fetch(`/api/marina/agendamentos/${reserva.id}`, {
      method: 'DELETE',
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao cancelar plano.');
    }
    setLiveReservas(prev => prev.map(r => (r.id === reserva.id ? { ...r, status: 'cancelado' } : r)));
    if (modalReserva?.id === reserva.id) setModalReserva(null);
    onReservationRemoved?.(reserva.id, 'cancel');
  };

  const handleDeletePlanoPermanent = async (reserva: any) => {
    const token = localStorage.getItem('admin_token');
    const res = await fetch(`/api/marina/agendamentos/${reserva.id}?permanent=true`, {
      method: 'DELETE',
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.message || 'Erro ao excluir registro.');
    }
    setLiveReservas(prev => prev.filter(r => r.id !== reserva.id));
    if (modalReserva?.id === reserva.id) setModalReserva(null);
    onReservationRemoved?.(reserva.id, 'delete');
  };

  // Impressão rápida de uma reserva
  const handleQuickPrintReserva = async (reserva: any, action: 'print' | 'download') => {
    const boat = getEmbarcacao(reserva.embarcacaoId, reserva);
    const client = getCliente(reserva.clienteId, reserva);

    let formattedDate = reserva.data || '';
    if (formattedDate.includes('-')) {
      const parts = formattedDate.split('-');
      if (parts.length === 3) formattedDate = `${parts[2]} / ${parts[1]} / ${parts[0]}`;
    }

    let effectiveLogo: string | undefined = undefined;
    if (logoOption === 'empty') {
      effectiveLogo = 'empty';
    } else if (logoOption === 'custom') {
      effectiveLogo = customLogoBase64;
    } else if (isGerente && logoOption === 'default') {
      effectiveLogo = logoMarinaSrc;
    }

    try {
      await generateAvisoSaidaPDF({
        data: formattedDate || ' ',
        nome: client?.nome || reserva.nomeAvulso || reserva.clienteNome || ' ',
        tipo: (boat?.tipo === 'jet' || reserva.tipoAvulso === 'jet') ? 'Jetski' : 'Lancha',
        nomeEmbarcacao: boat ? getBoatCode(boat) : (reserva.modeloAvulso || 'Embarcação'),
        pessoasABordo: String(reserva.pessoasABordo || '02'),
        destino: reserva.destino || 'Não informado',
        previsaoSaida: reserva.previsaoSaida || (reserva.periodo === 'tarde' ? '13:00' : '09:00'),
        previsaoChegada: reserva.previsaoChegada || (reserva.periodo === 'manha' ? '13:00' : '17:00'),
        observacao: reserva.observações || reserva.observacoes || reserva.observacoesDescida || 'Nenhuma'
      }, {
        autoPrint: action === 'print',
        download: action === 'download',
        logoUrl: effectiveLogo,
        bannerText: bannerText || (isGerente ? 'MARINA CLUB VELHO CHICO' : 'VILA NÁUTICA')
      });
    } catch (err) {
      console.error('Erro ao gerar PDF:', err);
      toast.error('Erro ao gerar documento.');
    }
  };

  // Generate PDF from manual form
  const handleGeneratePDF = async (action: 'print' | 'download') => {
    let logoUrl: string | undefined = undefined;
    if (logoOption === 'empty') {
      logoUrl = 'empty';
    } else if (logoOption === 'custom') {
      logoUrl = customLogoBase64;
    } else if (isGerente && logoOption === 'default') {
      logoUrl = logoMarinaSrc;
    }

    const pdfData = {
      data: data || ' ',
      nome: nome || ' ',
      tipo: tipo || ' ',
      nomeEmbarcacao: nomeEmbarcacao || ' ',
      pessoasABordo: pessoasABordo || ' ',
      destino: destino || ' ',
      previsaoSaida: previsaoSaida || ' ',
      previsaoChegada: previsaoChegada || ' ',
      observacao: observacao || ' '
    };

    try {
      await generateAvisoSaidaPDF(pdfData, {
        autoPrint: action === 'print',
        download: action === 'download',
        logoUrl,
        bannerText: bannerText || (isGerente ? 'MARINA CLUB VELHO CHICO' : 'VILA NÁUTICA')
      });
    } catch (err) {
      console.error('Erro ao gerar o PDF:', err);
      toast.error('Ocorreu um erro ao gerar o PDF. Verifique se o logotipo carregado é válido.');
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      
      {/* Refined Executive Header */}
      <PageHeader
        title="Planos de Navegação"
        badge={
          <Badge variant="outline" className="text-[11px] font-medium text-muted-foreground">
            NORMAM-211 / ANEXO 4-A
          </Badge>
        }
        subtitle="Acompanhe as confirmações de saída dos clientes e emita avisos oficiais."
        actions={
          <div className="flex items-center p-1 bg-muted rounded-xl border border-border max-w-full overflow-x-auto hide-scrollbar">
            <Button
              type="button"
              size="sm"
              variant={activeSection === 'clientes' ? 'secondary' : 'ghost'}
              onClick={() => setActiveSection('clientes')}
              className={`h-8 px-3.5 rounded-lg gap-2 ${
                activeSection === 'clientes'
                  ? 'bg-card text-foreground shadow-xs hover:bg-card'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>Planos dos Clientes</span>
              {filteredReservas.length > 0 && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-semibold">
                  {filteredReservas.length}
                </Badge>
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              variant={activeSection === 'gerador' ? 'secondary' : 'ghost'}
              onClick={() => setActiveSection('gerador')}
              className={`h-8 px-3.5 rounded-lg gap-1.5 ${
                activeSection === 'gerador'
                  ? 'bg-card text-foreground shadow-xs hover:bg-card'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Gerador Manual</span>
            </Button>
          </div>
        }
      />

      {/* SECTION 1: PLANOS DOS CLIENTES */}
      {activeSection === 'clientes' && (
        <div className="space-y-4">
          
          {/* Calm, Unified Filter Bar */}
          <Card className="bg-card p-3 sm:p-3.5 border-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
              <Input
                type="text"
                placeholder="Buscar cliente, barco, vaga ou destino..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-9 pr-8 text-xs bg-muted/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Controls: Date, Status, View Switcher */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Date Input */}
              <div className="flex items-center gap-1.5 h-9 bg-muted/40 border border-border rounded-lg px-2.5 text-xs text-foreground">
                <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent text-xs text-foreground font-medium focus:outline-none cursor-pointer"
                />
                {selectedDate !== todayStr && (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => setSelectedDate(todayStr)}
                    className="h-auto p-0 ml-1 text-[11px] font-semibold text-primary"
                  >
                    Hoje
                  </Button>
                )}
                {selectedDate && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setSelectedDate('')}
                    className="h-auto px-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Todas
                  </Button>
                )}
              </div>

              {/* Status Segmented Control */}
              <div className="flex items-center bg-muted border border-border rounded-lg p-0.5 text-xs h-9">
                {(
                  [
                    { id: 'todos', label: 'Todos' },
                    { id: 'confirmados', label: 'Confirmados' },
                    { id: 'pendentes', label: 'Pendentes' }
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="xs"
                    variant={statusFilter === item.id ? 'secondary' : 'ghost'}
                    onClick={() => setStatusFilter(item.id)}
                    className={`h-8 px-2.5 rounded-md ${
                      statusFilter === item.id
                        ? 'bg-card text-foreground shadow-xs hover:bg-card'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>

              {/* Layout Switcher (Table vs Cards) */}
              <div className="flex items-center bg-muted border border-border rounded-lg p-0.5 h-9">
                <Button
                  type="button"
                  size="icon-sm"
                  variant={viewMode === 'tabela' ? 'secondary' : 'ghost'}
                  onClick={() => setViewMode('tabela')}
                  className={`h-8 w-8 rounded-md ${
                    viewMode === 'tabela'
                      ? 'bg-card text-foreground shadow-xs hover:bg-card'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title="Visualização em Tabela (Limpa)"
                  aria-label="Visualização em Tabela"
                >
                  <LayoutList className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant={viewMode === 'cards' ? 'secondary' : 'ghost'}
                  onClick={() => setViewMode('cards')}
                  className={`h-8 w-8 rounded-md ${
                    viewMode === 'cards'
                      ? 'bg-card text-foreground shadow-xs hover:bg-card'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title="Visualização em Cards"
                  aria-label="Visualização em Cards"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </Card>

          {/* Empty State */}
          {filteredReservas.length === 0 ? (
            <Card className="bg-card border-border p-6 shadow-xs">
              <EmptyState
                icon={<Compass />}
                title="Nenhum plano de navegação encontrado"
                description="Não há confirmações ou reservas com os filtros selecionados."
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => { setSelectedDate(''); setStatusFilter('todos'); setSearchQuery(''); }}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            </Card>
          ) : viewMode === 'tabela' ? (
            
            /* TABELA EXECUTIVA */
            <Card className="bg-card border-border overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60 hover:bg-muted/60 border-b border-border text-[11px]">
                      <TableHead className="py-2.5 px-4 font-semibold">Horários</TableHead>
                      <TableHead className="py-2.5 px-4 font-semibold">Embarcação</TableHead>
                      <TableHead className="py-2.5 px-4 font-semibold">Cliente / Comandante</TableHead>
                      <TableHead className="py-2.5 px-4 font-semibold">Destino Pretendido</TableHead>
                      <TableHead className="py-2.5 px-4 font-semibold">A Bordo</TableHead>
                      <TableHead className="py-2.5 px-4 font-semibold">Status</TableHead>
                      <TableHead className="py-2.5 px-4 text-right font-semibold">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {filteredReservas.map((reserva: any) => {
                      const boat = getEmbarcacao(reserva.embarcacaoId, reserva);
                      const client = getCliente(reserva.clienteId, reserva);
                      const isConfirmed = reserva.status === 'confirmado' || reserva.statusMarina === 'confirmada' || !!reserva.destino;

                      return (
                        <TableRow 
                          key={reserva.id}
                          className="hover:bg-muted/40 transition-colors cursor-pointer group"
                          onClick={() => setModalReserva(reserva)}
                        >
                          {/* Horários */}
                          <TableCell className="py-3 px-4 whitespace-nowrap">
                            <div className="flex flex-col">
                              <span className="font-mono font-semibold text-foreground">
                                {reserva.previsaoSaida || '09:00'}
                              </span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                Ret: {reserva.previsaoChegada || '17:00'}
                              </span>
                            </div>
                          </TableCell>

                          {/* Embarcação */}
                          <TableCell className="py-3 px-4">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-foreground">
                                  {boat ? getBoatCode(boat) : (reserva.modeloAvulso || 'Embarcação')}
                                </span>
                                {boat?.vaga && (
                                  <span className="text-[10px] text-muted-foreground font-mono">
                                    • Vaga {boat.vaga}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-muted-foreground capitalize">
                                {boat?.tipo || reserva.embarcacaoTipo || 'Lancha'}
                              </span>
                            </div>
                          </TableCell>

                          {/* Cliente */}
                          <TableCell className="py-3 px-4">
                            <div className="flex flex-col">
                              <span className="font-medium text-foreground truncate max-w-[180px]">
                                {client?.nome || reserva.nomeAvulso || 'Cliente'}
                              </span>
                              {client?.telefone && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {client.telefone}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          {/* Destino */}
                          <TableCell className="py-3 px-4">
                            {reserva.destino ? (
                              <span className="font-medium text-foreground flex items-center gap-1 truncate max-w-[220px]">
                                <MapPin className="w-3 h-3 text-muted-foreground shrink-0" />
                                <span className="truncate">{reserva.destino}</span>
                              </span>
                            ) : (
                              <span className="text-muted-foreground italic">Não informado</span>
                            )}
                          </TableCell>

                          {/* A Bordo */}
                          <TableCell className="py-3 px-4 whitespace-nowrap">
                            <span className="font-medium text-foreground/85 flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-muted-foreground" />
                              <span>{reserva.pessoasABordo || '2'}</span>
                            </span>
                          </TableCell>

                          {/* Status */}
                          <TableCell className="py-3 px-4 whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`gap-1.5 text-[11px] font-medium ${
                                isConfirmed
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60'
                                  : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60'
                              }`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${isConfirmed ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                              <span>{isConfirmed ? 'Confirmado' : 'Aguardando'}</span>
                            </Badge>
                          </TableCell>

                          {/* Ações */}
                          <TableCell className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                onClick={() => setModalReserva(reserva)}
                                title="Ver Detalhes do Plano"
                              >
                                Ver Plano
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleQuickPrintReserva(reserva, 'print')}
                                title="Imprimir NORMAM"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleQuickPrintReserva(reserva, 'download')}
                                title="Baixar PDF"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </Button>

                              {canManagePlanos && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => setEditingPlanoReserva(reserva)}
                                  title="Editar Plano de Navegação"
                                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </Button>
                              )}

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleLoadReservaToForm(reserva)}
                                title="Abrir no Gerador Manual"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </Button>

                              {canManagePlanos && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => setRemovingReserva(reserva)}
                                  title="Cancelar ou excluir da fila"
                                  className="h-7 w-7 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Card>
          ) : (

            /* CARDS MINIMALISTAS */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredReservas.map((reserva: any) => {
                const boat = getEmbarcacao(reserva.embarcacaoId, reserva);
                const client = getCliente(reserva.clienteId, reserva);
                const isConfirmed = reserva.status === 'confirmado' || reserva.statusMarina === 'confirmada' || !!reserva.destino;

                let acessorios: any = reserva.acessoriosSolicitados;
                if (typeof acessorios === 'string') {
                  try { acessorios = JSON.parse(acessorios); } catch {}
                }

                return (
                  <Card
                    key={reserva.id}
                    className="bg-card border-border p-4 hover:border-foreground/25 transition-all flex flex-col justify-between space-y-3 shadow-xs"
                  >
                    {/* Header: boat & status */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-foreground text-sm">
                            {boat ? getBoatCode(boat) : (reserva.modeloAvulso || 'Embarcação')}
                          </span>
                          {boat?.vaga && (
                            <span className="text-[10px] text-muted-foreground font-mono">
                              Vaga {boat.vaga}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-[200px]">
                          {client?.nome || reserva.nomeAvulso || 'Cliente'}
                        </p>
                      </div>

                      <Badge
                        variant="outline"
                        className={`gap-1 text-[11px] shrink-0 ${
                          isConfirmed
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/60'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isConfirmed ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                        <span>{isConfirmed ? 'Confirmado' : 'Aguardando'}</span>
                      </Badge>
                    </div>

                    {/* Navigation details */}
                    <div className="space-y-1.5 text-xs text-muted-foreground pt-2 border-t border-border">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px]">Destino:</span>
                        <span className="font-medium text-foreground truncate max-w-[180px]">
                          {reserva.destino || 'Não informado'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[11px]">Horários:</span>
                        <span className="font-mono text-foreground font-medium">
                          {reserva.previsaoSaida || '09:00'} → {reserva.previsaoChegada || '17:00'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[11px]">Lotação:</span>
                        <span className="font-medium text-foreground">
                          {reserva.pessoasABordo || '2'} pessoas
                        </span>
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="pt-2 border-t border-border flex items-center justify-between gap-1">
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => setModalReserva(reserva)}
                        className="flex-1"
                      >
                        Ver Detalhes
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleQuickPrintReserva(reserva, 'print')}
                        title="Imprimir NORMAM"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleQuickPrintReserva(reserva, 'download')}
                        title="Baixar PDF"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </Button>

                      {canManagePlanos && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setEditingPlanoReserva(reserva)}
                          title="Editar Plano de Navegação"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleLoadReservaToForm(reserva)}
                        title="Abrir no Gerador Manual"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </Button>

                      {canManagePlanos && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setRemovingReserva(reserva)}
                          title="Cancelar ou excluir da fila"
                          className="h-7 w-7 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: GERADOR MANUAL & CONFIGURAÇÃO */}
      {activeSection === 'gerador' && (
        <div className="space-y-6">
          
          {/* Quick bar */}
          <Card className="flex flex-wrap items-center justify-between gap-2 bg-card p-3 border-border text-xs shadow-xs">
            <span className="text-muted-foreground font-medium">
              Gere formulários personalizados ou imprima modelos em branco.
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={handleLoadMockData}
              >
                Exemplo
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleClearAll}
                className="text-muted-foreground hover:text-rose-600"
              >
                Limpar
              </Button>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Form Column */}
            <div className="lg:col-span-5 space-y-4">
              
              {/* Identity Settings */}
              <Card className="bg-card border-border p-4 space-y-3 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  Identidade do Documento
                </span>
                
                <div className="space-y-1">
                  <Label htmlFor="aviso-banner" className="text-[11px] font-medium text-muted-foreground">
                    Cabeçalho
                  </Label>
                  <Input
                    id="aviso-banner"
                    type="text"
                    value={bannerText}
                    onChange={(e) => setBannerText(e.target.value)}
                    placeholder={isGerente ? 'Ex: MARINA CLUB VELHO CHICO' : 'Ex: VILA NÁUTICA'}
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[11px] font-medium text-muted-foreground">
                    Logotipo
                  </Label>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    <Button
                      type="button"
                      size="xs"
                      variant={logoOption === 'default' ? 'default' : 'outline'}
                      onClick={() => setLogoOption('default')}
                    >
                      Marina
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={logoOption === 'empty' ? 'default' : 'outline'}
                      onClick={() => setLogoOption('empty')}
                    >
                      Sem Logo
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={logoOption === 'custom' ? 'default' : 'outline'}
                      onClick={() => {
                        if (customLogoBase64) setLogoOption('custom');
                        else fileInputRef.current?.click();
                      }}
                    >
                      Upload
                    </Button>
                  </div>

                  {logoOption === 'custom' && (
                    <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground pt-2 border-t border-border">
                      <span className="truncate max-w-[180px]">{customLogoName || 'Logo carregado'}</span>
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        onClick={clearLogoUpload}
                        className="h-auto p-0 text-rose-600 text-[11px]"
                      >
                        Remover
                      </Button>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </div>
              </Card>

              {/* Form Data */}
              <Card className="bg-card border-border p-4 space-y-3 shadow-xs">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  Dados do Formulário
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label htmlFor="aviso-data" className="text-[11px] text-muted-foreground">Data</Label>
                    <Input
                      id="aviso-data"
                      type="text"
                      placeholder="DD/MM/AAAA"
                      value={data}
                      onChange={(e) => setData(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="aviso-tipo" className="text-[11px] text-muted-foreground">Tipo</Label>
                    <Input
                      id="aviso-tipo"
                      type="text"
                      placeholder="Lancha / Jetski"
                      value={tipo}
                      onChange={(e) => setTipo(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label htmlFor="aviso-cliente" className="text-[11px] text-muted-foreground">Cliente</Label>
                    <Input
                      id="aviso-cliente"
                      type="text"
                      placeholder="Nome completo"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="aviso-embarcacao" className="text-[11px] text-muted-foreground">Embarcação</Label>
                    <Input
                      id="aviso-embarcacao"
                      type="text"
                      placeholder="Nome ou código"
                      value={nomeEmbarcacao}
                      onChange={(e) => setNomeEmbarcacao(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="aviso-pessoas" className="text-[11px] text-muted-foreground">A Bordo</Label>
                    <Input
                      id="aviso-pessoas"
                      type="text"
                      placeholder="02"
                      value={pessoasABordo}
                      onChange={(e) => setPessoasABordo(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="aviso-saida" className="text-[11px] text-muted-foreground">Saída</Label>
                    <Input
                      id="aviso-saida"
                      type="text"
                      placeholder="09:00"
                      value={previsaoSaida}
                      onChange={(e) => setPrevisaoSaida(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="aviso-retorno" className="text-[11px] text-muted-foreground">Retorno</Label>
                    <Input
                      id="aviso-retorno"
                      type="text"
                      placeholder="17:00"
                      value={previsaoChegada}
                      onChange={(e) => setPrevisaoChegada(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="aviso-destino" className="text-[11px] text-muted-foreground">Destino</Label>
                    <span className="text-[9px] text-muted-foreground">Atalhos</span>
                  </div>
                  <Input
                    id="aviso-destino"
                    type="text"
                    placeholder="Ex: Ilha do Rodeadouro"
                    value={destino}
                    onChange={(e) => setDestino(e.target.value)}
                    className="h-9 text-xs"
                  />
                  <div className="flex flex-wrap gap-1 pt-1">
                    {['Ilha do Maroto', 'Ilha do Rodeadouro', 'Ponte Presidente Dutra', 'Orla (Petrolina / Juazeiro)'].map(sug => (
                      <Button
                        key={sug}
                        type="button"
                        size="xs"
                        variant={destino === sug ? 'default' : 'secondary'}
                        onClick={() => setDestino(sug)}
                        className="h-6 px-2 text-[10px]"
                      >
                        {sug}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="aviso-obs" className="text-[11px] text-muted-foreground">Observações</Label>
                  <Input
                    id="aviso-obs"
                    type="text"
                    placeholder="Opcional"
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>

                {/* Primary Actions */}
                <div className="pt-2 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleGeneratePDF('print')}
                    className="flex-1 gap-2"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir Documento</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleGeneratePDF('download')}
                    className="gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar</span>
                  </Button>
                </div>
              </Card>

            </div>

            {/* Document Preview (Preserves crisp white print-paper surface inside semantic Card) */}
            <div className="lg:col-span-7">
              <Card className="bg-card border-border p-4 sm:p-6 shadow-xs font-sans">
                <div className="flex items-center justify-between pb-3 mb-4 border-b border-border text-xs">
                  <span className="text-muted-foreground font-medium">Pré-visualização do Formato Oficial</span>
                  <Badge variant="outline" className="font-mono text-[11px]">NORMAM-211/DPC</Badge>
                </div>

                <div className="bg-white text-slate-900 border border-slate-300 rounded-lg p-5 shadow-xs">
                  <div className="text-center mb-4">
                    <h4 className="text-xs font-semibold text-slate-500 tracking-wider">ANEXO 4-A</h4>
                    <h3 className="text-sm font-bold tracking-widest text-slate-900 mt-0.5">AVISO DE SAÍDA</h3>
                  </div>

                  {/* Form Outline */}
                  <div className="border border-slate-300 rounded-lg overflow-hidden text-xs text-slate-800">
                    <div className="grid grid-cols-2 border-b border-slate-300">
                      <div className="p-2 border-r border-slate-300">
                        <span className="text-[10px] text-slate-400 font-medium block">DATA</span>
                        <span className="font-medium">{data || '—'}</span>
                      </div>
                      <div className="p-2 bg-slate-50">
                        <span className="text-[10px] text-slate-400 font-medium block">MARINA / CLUBE</span>
                        <span className="font-semibold">{bannerText || '—'}</span>
                      </div>
                    </div>

                    <div className="p-2 border-b border-slate-300">
                      <span className="text-[10px] text-slate-400 font-medium block">NOME DO COMANDANTE</span>
                      <span className="font-medium uppercase">{nome || '—'}</span>
                    </div>

                    <div className="grid grid-cols-2 border-b border-slate-300">
                      <div className="p-2 border-r border-slate-300">
                        <span className="text-[10px] text-slate-400 font-medium block">TIPO</span>
                        <span className="font-medium uppercase">{tipo || '—'}</span>
                      </div>
                      <div className="p-2">
                        <span className="text-[10px] text-slate-400 font-medium block">PESSOAS A BORDO</span>
                        <span className="font-medium">{pessoasABordo || '—'}</span>
                      </div>
                    </div>

                    <div className="p-2 border-b border-slate-300">
                      <span className="text-[10px] text-slate-400 font-medium block">EMBARCAÇÃO</span>
                      <span className="font-medium uppercase">{nomeEmbarcacao || '—'}</span>
                    </div>

                    <div className="p-2 border-b border-slate-300">
                      <span className="text-[10px] text-slate-400 font-medium block">DESTINO</span>
                      <span className="font-medium uppercase">{destino || '—'}</span>
                    </div>

                    <div className="grid grid-cols-2 border-b border-slate-300">
                      <div className="p-2 border-r border-slate-300">
                        <span className="text-[10px] text-slate-400 font-medium block">PREVISÃO DE SAÍDA</span>
                        <span className="font-medium">{previsaoSaida || '—'}</span>
                      </div>
                      <div className="p-2">
                        <span className="text-[10px] text-slate-400 font-medium block">PREVISÃO DE CHEGADA</span>
                        <span className="font-medium">{previsaoChegada || '—'}</span>
                      </div>
                    </div>

                    <div className="p-2 min-h-[36px]">
                      <span className="text-[10px] text-slate-400 font-medium block">OBSERVAÇÕES</span>
                      <span className="text-slate-600">{observacao || 'Nenhuma'}</span>
                    </div>
                  </div>

                  <p className="mt-4 text-[10px] text-slate-500 leading-relaxed text-justify">
                    É responsabilidade do comandante da embarcação ter a bordo o material de navegação e de salvatagem compatível com a singradura que irá realizar e o número de pessoas a bordo.
                  </p>

                  <div className="mt-8 text-center">
                    <div className="w-48 mx-auto border-t border-slate-300 pt-1 text-[10px] text-slate-500">
                      Comandante da Embarcação
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhes do Plano */}
      {modalReserva && (
        <PlanoNavegacaoModal
          isOpen={!!modalReserva}
          onClose={() => setModalReserva(null)}
          reservation={modalReserva}
          boat={getEmbarcacao(modalReserva.embarcacaoId, modalReserva)}
          client={getCliente(modalReserva.clienteId, modalReserva)}
          bannerText={bannerText}
          onEdit={canManagePlanos ? (res) => {
            setModalReserva(null);
            setEditingPlanoReserva(res);
          } : undefined}
          onDelete={canManagePlanos ? (res) => {
            setModalReserva(null);
            setRemovingReserva(res);
          } : undefined}
        />
      )}

      {/* Modal de Edição do Plano de Navegação */}
      <EditarPlanoNavegacaoModal
        isOpen={!!editingPlanoReserva}
        onClose={() => setEditingPlanoReserva(null)}
        reservation={editingPlanoReserva}
        boats={liveBoats}
        clients={liveClients}
        onSaved={handlePlanoUpdated}
        onRequestDelete={canManagePlanos ? (res) => setRemovingReserva(res) : undefined}
      />

      {/* Modal de Confirmação para Cancelar ou Excluir */}
      <RemoverFilaConfirmModal
        isOpen={!!removingReserva}
        reservation={removingReserva}
        boatTitle={removingReserva ? (() => {
          const b = getEmbarcacao(removingReserva.embarcacaoId, removingReserva);
          return b ? getBoatCode(b) : (removingReserva.modeloAvulso || 'Embarcação');
        })() : ''}
        clientTitle={removingReserva ? (() => {
          const c = getCliente(removingReserva.clienteId, removingReserva);
          return c?.nome || removingReserva.nomeAvulso || 'Cliente';
        })() : ''}
        onClose={() => setRemovingReserva(null)}
        onConfirmCancel={handleCancelPlano}
        onConfirmDeletePermanent={handleDeletePlanoPermanent}
      />
    </div>
  );
}
