import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  ClipboardList, 
  Plus, 
  Search, 
  Filter, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  Ship, 
  User, 
  Wrench, 
  FileText,
  X,
  ChevronRight,
  RefreshCw,
  Trash2,
  Check,
  Info,
  Activity,
  ShieldCheck
} from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  Button, Input, Label, Textarea, Checkbox, Badge, KpiCard, EmptyState,
  Combobox, toast, useConfirm,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  type ComboboxOption
} from '@/components/ui';
import { Chamado, Embarcacao, Cliente, Manutencao } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { chamadoDB, boatDB, clientDB, maintenanceDB } from '../db';
import PhotoGalleryUploader from './pecas/PhotoGalleryUploader';

interface MarinaChamadosViewProps {
  operadorNome?: string;
  showToast?: (msg: string, type?: 'info' | 'success' | 'warning') => void;
}

export default function MarinaChamadosView({ operadorNome, showToast }: MarinaChamadosViewProps) {
  const [chamados, setChamados] = useState<Chamado[]>([]);
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [manutencoes, setManutencoes] = useState<Manutencao[]>([]);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'aguardando' | 'os_gerada' | 'concluido' | 'descartado'>('todos');
  const [solicitanteFilter, setSolicitanteFilter] = useState<'marina_todos' | 'gerente' | 'operador' | 'todos_sistema'>('marina_todos');
  const [urgenciaFilter, setUrgenciaFilter] = useState<string>('todos');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedChamadoDetails, setSelectedChamadoDetails] = useState<Chamado | null>(null);

  // New Chamado Form State
  const [newChamadoForm, setNewChamadoForm] = useState({
    embarcacaoId: '',
    solicitanteTipo: 'gerente' as 'gerente' | 'operador',
    solicitanteNome: operadorNome || '',
    titulo: '',
    descricaoAvaria: '',
    urgencia: 'media' as Chamado['urgencia'],
    possivelDanoCliente: false,
    fotos: [] as string[],
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const { confirm, ConfirmDialogElement } = useConfirm();

  const loadData = useCallback(() => {
    setChamados(chamadoDB.getAll());
    setEmbarcacoes(boatDB.getAll());
    setClientes(clientDB.getAll());
    setManutencoes(maintenanceDB.getAll());
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  // Set default manager name when prop is available
  useEffect(() => {
    if (operadorNome && !newChamadoForm.solicitanteNome) {
      setNewChamadoForm(prev => ({
        ...prev,
        solicitanteNome: operadorNome
      }));
    }
  }, [operadorNome]);

  // Filtered Chamados List
  const filteredChamados = useMemo(() => {
    return chamados.filter(c => {
      const boat = embarcacoes.find(b => b.id === c.embarcacaoId);
      const client = clientes.find(cli => cli.id === (c.clienteId || boat?.clienteId));
      
      const matchesSearch =
        (c.codigoChamado || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.titulo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.descricaoAvaria || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.solicitanteNome || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (boat && (
          (boat.nome && boat.nome.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (boat.numero && String(boat.numero).toLowerCase().includes(searchTerm.toLowerCase())) ||
          (getBoatCode(boat).toLowerCase().includes(searchTerm.toLowerCase()))
        )) ||
        (client && (client.nome || '').toLowerCase().includes(searchTerm.toLowerCase()));

      // Status filter
      let matchesStatus = true;
      if (statusFilter === 'aguardando') {
        matchesStatus = c.status === 'pendente' || c.status === 'em_analise';
      } else if (statusFilter === 'os_gerada') {
        matchesStatus = c.status === 'os_gerada';
      } else if (statusFilter === 'concluido') {
        matchesStatus = c.status === 'concluido';
      } else if (statusFilter === 'descartado') {
        matchesStatus = c.status === 'descartado' || c.status === 'rejeitado';
      }

      // Solicitante filter
      let matchesSolicitante = true;
      if (solicitanteFilter === 'marina_todos') {
        matchesSolicitante = c.solicitanteTipo === 'gerente' || c.solicitanteTipo === 'operador';
      } else if (solicitanteFilter === 'gerente') {
        matchesSolicitante = c.solicitanteTipo === 'gerente';
      } else if (solicitanteFilter === 'operador') {
        matchesSolicitante = c.solicitanteTipo === 'operador';
      }

      // Urgency filter
      const matchesUrgencia = urgenciaFilter === 'todos' || c.urgencia === urgenciaFilter;

      return matchesSearch && matchesStatus && matchesSolicitante && matchesUrgencia;
    });
  }, [chamados, embarcacoes, clientes, searchTerm, statusFilter, solicitanteFilter, urgenciaFilter]);

  // Metrics for Marina Team
  const marinaChamados = useMemo(() => {
    return chamados.filter(c => c.solicitanteTipo === 'gerente' || c.solicitanteTipo === 'operador');
  }, [chamados]);

  const metrics = useMemo(() => {
    return {
      totalMarina: marinaChamados.length,
      aguardando: marinaChamados.filter(c => c.status === 'pendente' || c.status === 'em_analise').length,
      osAtivas: marinaChamados.filter(c => c.status === 'os_gerada').length,
      concluidos: marinaChamados.filter(c => c.status === 'concluido').length,
      descartados: marinaChamados.filter(c => c.status === 'descartado' || c.status === 'rejeitado').length,
      criadosGerente: chamados.filter(c => c.solicitanteTipo === 'gerente').length,
      criadosOperador: chamados.filter(c => c.solicitanteTipo === 'operador').length
    };
  }, [chamados, marinaChamados]);

  // Boat Options for Combobox
  const boatOptions = useMemo<ComboboxOption[]>(() => {
    return embarcacoes.map(b => {
      const client = clientes.find(c => c.id === b.clienteId);
      const code = getBoatCode(b);
      return {
        value: b.id,
        label: `${code} - ${b.nome || 'Sem Nome'}`,
        sublabel: `${b.modelo || (b.tipo === 'jet' ? 'Jet Ski' : 'Lancha')}${client ? ` • ${client.nome}` : ''}`,
        keywords: `${code} ${b.nome || ''} ${b.modelo || ''} ${b.vaga || ''} ${client?.nome || ''}`,
      };
    });
  }, [embarcacoes, clientes]);

  // Create Chamado Handler
  const handleCreateChamado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChamadoForm.embarcacaoId) {
      if (showToast) showToast('Selecione uma embarcação.', 'warning');
      else toast.warning('Selecione uma embarcação.');
      return;
    }
    if (!newChamadoForm.titulo.trim()) {
      if (showToast) showToast('Informe o título da avaria/serviço.', 'warning');
      else toast.warning('Informe o título da avaria/serviço.');
      return;
    }

    try {
      setIsSubmitting(true);
      const selectedBoat = embarcacoes.find(b => b.id === newChamadoForm.embarcacaoId);
      const requesterName = newChamadoForm.solicitanteNome.trim() || 
        (newChamadoForm.solicitanteTipo === 'gerente' ? (operadorNome || 'Gerência da Marina') : 'Operador do Píer');

      const created = await chamadoDB.create({
        embarcacaoId: newChamadoForm.embarcacaoId,
        solicitanteTipo: newChamadoForm.solicitanteTipo,
        solicitanteNome: requesterName,
        clienteId: selectedBoat?.clienteId,
        titulo: newChamadoForm.titulo.trim(),
        descricaoAvaria: newChamadoForm.descricaoAvaria.trim() || 'Solicitação aberta pela gerência da marina.',
        urgencia: newChamadoForm.urgencia,
        possivelDanoCliente: newChamadoForm.possivelDanoCliente || undefined,
        fotos: newChamadoForm.fotos.length > 0 ? newChamadoForm.fotos : undefined,
        status: 'pendente',
        dataAbertura: new Date().toISOString().split('T')[0]
      });

      if (showToast) {
        showToast(`Chamado ${created.codigoChamado} enviado para Peças & Serviços!`, 'success');
      } else {
        toast.success(`Chamado ${created.codigoChamado} enviado para Peças & Serviços!`);
      }

      // Reset form
      setNewChamadoForm({
        embarcacaoId: '',
        solicitanteTipo: 'gerente',
        solicitanteNome: operadorNome || '',
        titulo: '',
        descricaoAvaria: '',
        urgencia: 'media',
        possivelDanoCliente: false,
        fotos: [],
      });
      setShowCreateModal(false);
      loadData();
    } catch (err: any) {
      if (showToast) showToast(`Erro ao criar chamado: ${err.message || 'Erro inesperado'}`, 'warning');
      else toast.error(`Erro ao criar chamado: ${err.message || 'Erro inesperado'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Apagar / Excluir Chamado Permanentemente
  const handleDeleteChamado = async (chamado: Chamado) => {
    const linkedOS = manutencoes.find(m => m.chamadoId === chamado.id || m.id === chamado.osId);
    
    const description = linkedOS
      ? `Deseja realmente apagar o chamado ${chamado.codigoChamado} (${chamado.titulo})? Atenção: Este chamado possui uma Ordem de Serviço vinculada (${linkedOS.codigoOS || linkedOS.id}). A exclusão removerá o registro do chamado do sistema.`
      : `Deseja realmente apagar o chamado ${chamado.codigoChamado} (${chamado.titulo})?`;

    const ok = await confirm({
      title: 'Apagar Chamado',
      description,
      confirmLabel: 'Apagar Chamado',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });

    if (ok) {
      try {
        chamadoDB.delete(chamado.id);
        
        if (linkedOS) {
          maintenanceDB.update(linkedOS.id, {
            chamadoId: undefined
          });
        }

        if (showToast) {
          showToast(`Chamado ${chamado.codigoChamado} apagado com sucesso!`, 'info');
        } else {
          toast.info(`Chamado ${chamado.codigoChamado} apagado com sucesso!`);
        }

        setSelectedChamadoDetails(null);
        loadData();
      } catch (err: any) {
        if (showToast) {
          showToast(`Erro ao apagar chamado: ${err.message || 'Erro inesperado'}`, 'warning');
        } else {
          toast.error(`Erro ao apagar chamado: ${err.message || 'Erro inesperado'}`);
        }
      }
    }
  };

  // Helper to format date
  const formatDateDisplay = (dateStr?: string) => {
    if (!dateStr) return 'N/A';
    try {
      const parts = dateStr.split('T')[0].split('-');
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  // Helper for Status Badge Details
  const getStatusBadge = (status: Chamado['status']) => {
    switch (status) {
      case 'pendente':
        return {
          label: 'Aguardando Oficina',
          bg: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
          dot: 'bg-amber-500',
          icon: Clock,
          desc: 'Enviado para Peças & Serviços. Aguardando triagem da oficina.'
        };
      case 'em_analise':
        return {
          label: 'Em Triagem / Análise',
          bg: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30',
          dot: 'bg-orange-500',
          icon: Activity,
          desc: 'A equipe mecânica está analisando a avaria e avaliando serviço.'
        };
      case 'os_gerada':
        return {
          label: 'Em Manutenção (OS Aberta)',
          bg: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
          dot: 'bg-sky-600 dark:bg-sky-400',
          icon: Wrench,
          desc: 'Convertido em Ordem de Serviço. Em execução no pátio/oficina.'
        };
      case 'concluido':
        return {
          label: 'Serviço Concluído',
          bg: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
          dot: 'bg-emerald-500',
          icon: CheckCircle2,
          desc: 'Manutenção finalizada pela oficina de Peças & Serviços.'
        };
      case 'descartado':
      case 'rejeitado':
        return {
          label: 'Cancelado / Descartado',
          bg: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
          dot: 'bg-rose-500',
          icon: X,
          desc: 'Chamado cancelado ou recusado sem geração de Ordem de Serviço.'
        };
      default:
        return {
          label: status,
          bg: 'bg-muted text-foreground border-border',
          dot: 'bg-muted-foreground',
          icon: Info,
          desc: ''
        };
    }
  };

  // Helper for Urgency Badge
  const getUrgencyBadge = (urgencia: Chamado['urgencia']) => {
    switch (urgencia) {
      case 'critica':
        return {
          label: 'Crítica',
          bg: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30',
          badgeBg: 'bg-rose-600 text-white'
        };
      case 'alta':
        return {
          label: 'Alta',
          bg: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-500/30',
          badgeBg: 'bg-orange-600 text-white'
        };
      case 'media':
        return {
          label: 'Média',
          bg: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30',
          badgeBg: 'bg-amber-600 text-white'
        };
      case 'baixa':
      default:
        return {
          label: 'Baixa',
          bg: 'bg-muted text-muted-foreground border-border',
          badgeBg: 'bg-muted-foreground text-background'
        };
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      {ConfirmDialogElement}
      
      {/* ── Top Header Section ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
              <Wrench className="w-3 h-3" />
              Peças & Serviços ↔ Marina
            </Badge>
            <span className="text-xs font-semibold text-muted-foreground">• Painel de Chamados</span>
          </div>
          <h1 className="text-2xl font-black text-foreground tracking-tight mt-1">
            Chamados de Serviços e Manutenção
          </h1>
          <p className="text-xs text-muted-foreground font-medium">
            Envie solicitações de reparos diretamente para a oficina e acompanhe o andamento dos chamados gerados pela Gerência e Operadores.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start md:self-auto">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={loadData}
            title="Atualizar lista de chamados"
          >
            <RefreshCw className="w-4 h-4" />
          </Button>

          <Button
            type="button"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Novo Chamado de Serviço</span>
          </Button>
        </div>
      </div>

      {/* ── KPI Metric Cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <KpiCard
          label="Total Enviados (Marina)"
          value={metrics.totalMarina}
          sublabel={`${metrics.criadosGerente} Gerente • ${metrics.criadosOperador} Op.`}
          icon={<ClipboardList />}
          iconTone="mx"
          onClick={() => { setStatusFilter('todos'); setSolicitanteFilter('marina_todos'); }}
          className={statusFilter === 'todos' && solicitanteFilter === 'marina_todos' ? 'ring-2 ring-primary border-primary' : ''}
        />
        <KpiCard
          label="Aguardando Oficina"
          value={metrics.aguardando}
          sublabel="Pendente de triagem"
          icon={<Clock />}
          iconTone="warning"
          onClick={() => setStatusFilter('aguardando')}
          className={statusFilter === 'aguardando' ? 'ring-2 ring-amber-500 border-amber-500' : ''}
        />
        <KpiCard
          label="Em Manutenção"
          value={metrics.osAtivas}
          sublabel="OS em execução"
          icon={<Wrench />}
          iconTone="info"
          onClick={() => setStatusFilter('os_gerada')}
          className={statusFilter === 'os_gerada' ? 'ring-2 ring-sky-500 border-sky-500' : ''}
        />
        <KpiCard
          label="Finalizados"
          value={metrics.concluidos}
          sublabel="Baixa efetuada"
          icon={<CheckCircle2 />}
          iconTone="success"
          onClick={() => setStatusFilter('concluido')}
          className={statusFilter === 'concluido' ? 'ring-2 ring-emerald-500 border-emerald-500' : ''}
        />
      </div>

      {/* ── Filters and Search Toolbar ── */}
      <div className="bg-card p-4 rounded-2xl border border-border shadow-xs space-y-3.5">
        
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          
          {/* Search Bar */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar por código (CHM-...), embarcação, cliente, avaria..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-8 text-xs font-medium bg-muted/40 focus-visible:bg-card"
            />
            {searchTerm && (
              <button 
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Solicitante / Origem Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            <span className="text-xs font-bold text-muted-foreground shrink-0 flex items-center gap-1">
              <User className="w-3.5 h-3.5" /> Origem:
            </span>
            {[
              { id: 'marina_todos', label: 'Toda Marina' },
              { id: 'gerente', label: 'Gerência' },
              { id: 'operador', label: 'Operadores' },
              { id: 'todos_sistema', label: 'Todos do Sistema' }
            ].map(sol => (
              <Button
                key={sol.id}
                type="button"
                size="xs"
                variant={solicitanteFilter === sol.id ? 'default' : 'secondary'}
                onClick={() => setSolicitanteFilter(sol.id as any)}
                className="shrink-0"
              >
                {sol.label}
              </Button>
            ))}
          </div>

        </div>

        {/* Status & Urgency Pills Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-border">
          
          {/* Status Filter */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-muted-foreground mr-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Status:
            </span>
            {[
              { id: 'todos', label: 'Todos' },
              { id: 'aguardando', label: 'Aguardando Oficina' },
              { id: 'os_gerada', label: 'Em Manutenção (OS)' },
              { id: 'concluido', label: 'Concluídos' },
              { id: 'descartado', label: 'Cancelados' }
            ].map(st => (
              <Button
                key={st.id}
                type="button"
                size="xs"
                variant={statusFilter === st.id ? (st.id === 'descartado' ? 'destructive' : st.id === 'concluido' ? 'success' : 'default') : 'secondary'}
                onClick={() => setStatusFilter(st.id as any)}
              >
                {st.label}
              </Button>
            ))}
          </div>

          {/* Urgency Filter */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-muted-foreground mr-1">Urgência:</span>
            {['todos', 'critica', 'alta', 'media', 'baixa'].map(urg => (
              <Button
                key={urg}
                type="button"
                size="xs"
                variant={urgenciaFilter === urg ? (urg === 'critica' || urg === 'alta' ? 'destructive' : 'default') : 'secondary'}
                onClick={() => setUrgenciaFilter(urg)}
                className="capitalize"
              >
                {urg === 'todos' ? 'Todas' : urg}
              </Button>
            ))}
          </div>

        </div>

      </div>

      {/* ── Chamados List / Grid ── */}
      {filteredChamados.length === 0 ? (
        <EmptyState
          icon={<ClipboardList />}
          title="Nenhum chamado encontrado"
          description="Não há solicitações de serviços correspondentes aos filtros selecionados ou nenhum chamado foi aberto recentemente."
          action={
            <Button type="button" size="sm" onClick={() => setShowCreateModal(true)}>
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Abrir Primeiro Chamado</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredChamados.map(chamado => {
            const boat = embarcacoes.find(b => b.id === chamado.embarcacaoId);
            const client = clientes.find(c => c.id === (chamado.clienteId || boat?.clienteId));
            const statusInfo = getStatusBadge(chamado.status);
            const urgencyInfo = getUrgencyBadge(chamado.urgencia);
            const isMarinaOrigin = chamado.solicitanteTipo === 'gerente' || chamado.solicitanteTipo === 'operador';

            return (
              <div
                key={chamado.id}
                className="bg-card rounded-2xl p-5 border border-border shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4 group relative"
              >
                {/* Card Top: Code + Origin Badge + Urgency */}
                <div>
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-border">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-black text-foreground bg-muted px-2 py-0.5 rounded-md">
                          {chamado.codigoChamado}
                        </span>
                        {isMarinaOrigin && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                            chamado.solicitanteTipo === 'gerente' 
                              ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30' 
                              : 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30'
                          }`}>
                            {chamado.solicitanteTipo === 'gerente' ? 'Gerência' : 'Operador'}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground font-medium block">
                        Aberto em {formatDateDisplay(chamado.dataAbertura)}
                      </span>
                    </div>

                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border shrink-0 ${urgencyInfo.bg}`}>
                      {chamado.urgencia}
                    </span>
                  </div>

                  {/* Embarcação & Cliente Box */}
                  <div className="bg-muted/40 p-3 rounded-xl border border-border space-y-2 mt-3 text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 border border-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30 flex items-center justify-center shrink-0 font-black text-xs">
                        <Ship className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-foreground flex items-center gap-1.5 truncate">
                          <span className="text-sky-700 dark:text-sky-400 font-extrabold">{getBoatCode(boat)}</span>
                          <span className="text-muted-foreground">•</span>
                          <span className="truncate">{boat?.nome || 'Embarcação'}</span>
                        </div>
                        <span className="text-[10px] text-muted-foreground font-medium truncate block">
                          {boat?.modelo || (boat?.tipo === 'jet' ? 'Jet Ski' : 'Lancha')}
                          {client ? ` • ${client.nome}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <User className="w-3 h-3" /> Solicitante:
                      </span>
                      <strong className="text-foreground font-semibold truncate max-w-[140px]">
                        {chamado.solicitanteNome}
                      </strong>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div className="mt-3 space-y-1">
                    <h3 className="font-bold text-foreground text-sm leading-snug line-clamp-1">
                      {chamado.titulo}
                    </h3>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed bg-muted/30 p-2 rounded-lg border border-border/80">
                      "{chamado.descricaoAvaria}"
                    </p>
                  </div>

                  {/* Feedback / Workshop Observations alert if present */}
                  {chamado.observacoesAnalise && (
                    <div className="mt-2.5 p-2 bg-amber-50/70 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/30 rounded-xl text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                      <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <strong className="font-bold block text-amber-800 dark:text-amber-300">Parecer da Oficina:</strong>
                        <p className="line-clamp-2 opacity-90">{chamado.observacoesAnalise}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Footer: Status Badge + Actions */}
                <div className="pt-3 border-t border-border flex items-center justify-between gap-2 flex-wrap">
                  <div className={`px-2.5 py-1 rounded-full text-[11px] font-bold border flex items-center gap-1.5 shrink-0 ${statusInfo.bg}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot}`} />
                    <span>{statusInfo.label}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteChamado(chamado);
                      }}
                      className="hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 dark:hover:border-rose-500/30"
                      title="Apagar chamado permanentemente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => setSelectedChamadoDetails(chamado)}
                    >
                      <span>Detalhes</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: ABERTURA DE NOVO CHAMADO ── */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showCreateModal} onOpenChange={(open) => { if (!open && !isSubmitting) setShowCreateModal(false); }}>
        <DialogContent
          showCloseButton={false}
          className="w-[calc(100%-1.5rem)] max-w-xl max-h-[92vh] flex flex-col gap-0 p-0 overflow-hidden bg-card border-border text-foreground"
        >
            {/* Modal Header */}
            <DialogHeader className="px-6 py-4 sm:py-5 border-b border-border flex flex-row items-center justify-between gap-3 bg-muted/40 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center font-bold shadow-sm shrink-0">
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-lg font-bold text-foreground leading-tight">
                    Abrir Chamado de Serviço
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    Envio direto para triagem e atendimento da equipe de Peças & Serviços
                  </DialogDescription>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowCreateModal(false)}
                disabled={isSubmitting}
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </Button>
            </DialogHeader>

            {/* Modal Form */}
            <form onSubmit={handleCreateChamado} className="p-6 space-y-4 overflow-y-auto custom-scrollbar flex-1">
              
              {/* Combobox Embarcação */}
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                  Embarcação / Vaga <span className="text-rose-500">*</span>
                </Label>
                <Combobox
                  options={boatOptions}
                  value={newChamadoForm.embarcacaoId}
                  onValueChange={(val) => {
                    setNewChamadoForm(prev => ({
                      ...prev,
                      embarcacaoId: val
                    }));
                  }}
                  placeholder="Pesquise por código (M01), nome da lancha, modelo ou proprietário..."
                  searchPlaceholder="Filtrar embarcação por código, nome ou cliente..."
                  emptyText="Nenhuma embarcação encontrada."
                  clearable
                />
              </div>

              {/* Solicitante & Urgência */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                
                <div className="space-y-1.5">
                  <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                    Perfil Solicitante <span className="text-rose-500">*</span>
                  </Label>
                  <Select
                    value={newChamadoForm.solicitanteTipo}
                    onValueChange={(val) => setNewChamadoForm(prev => ({ 
                      ...prev, 
                      solicitanteTipo: val as 'gerente' | 'operador' 
                    }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione o perfil" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gerente">Gerência da Marina (Gerente)</SelectItem>
                      <SelectItem value="operador">Operador do Píer / Marinheiro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                    Urgência do Serviço <span className="text-rose-500">*</span>
                  </Label>
                  <Select
                    value={newChamadoForm.urgencia}
                    onValueChange={(val) => setNewChamadoForm(prev => ({
                      ...prev,
                      urgencia: val as Chamado['urgencia']
                    }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a urgência" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="baixa">Baixa</SelectItem>
                      <SelectItem value="media">Média</SelectItem>
                      <SelectItem value="alta">Alta</SelectItem>
                      <SelectItem value="critica">Crítica</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

              </div>

              {/* Nome do Solicitante Responsável */}
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                  Nome do Solicitante Responsável
                </Label>
                <Input
                  type="text"
                  placeholder="Ex: Carlos (Gerente) ou Nome do Operador..."
                  value={newChamadoForm.solicitanteNome}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, solicitanteNome: e.target.value }))}
                  className="text-xs font-semibold"
                />
              </div>

              {/* Título do Problema / Serviço */}
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                  Título da Solicitação / Avaria <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="text"
                  placeholder="Ex: Vazamento de óleo no motor, Bateria sem carga, Troca de hélice..."
                  value={newChamadoForm.titulo}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, titulo: e.target.value }))}
                  className="text-xs font-bold"
                  required
                />
              </div>

              {/* Descrição Detalhada */}
              <div className="space-y-1.5">
                <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                  Descrição da Avaria & Observações para a Oficina
                </Label>
                <Textarea
                  rows={4}
                  placeholder="Descreva detalhadamente o sintoma, barulho, anomalia detectada ou pedido do proprietário para auxiliar na triagem mecânica..."
                  value={newChamadoForm.descricaoAvaria}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, descricaoAvaria: e.target.value }))}
                  className="text-xs font-medium resize-none leading-relaxed"
                />
              </div>

              {/* Sinalização de Dano de Uso */}
              <label className="flex items-center gap-2.5 p-3 bg-amber-50/70 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 rounded-xl text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer select-none">
                <Checkbox
                  checked={newChamadoForm.possivelDanoCliente}
                  onCheckedChange={(val) => setNewChamadoForm(prev => ({ ...prev, possivelDanoCliente: Boolean(val) }))}
                />
                <span>Possível dano durante uso / causado por cliente (sinalizar na triagem)</span>
              </label>

              {/* Upload de Fotos da Avaria */}
              <PhotoGalleryUploader
                photos={newChamadoForm.fotos}
                onChange={(fotos) => setNewChamadoForm(prev => ({ ...prev, fotos }))}
                label="Fotos da Avaria (opcional, até 5)"
              />

              {/* Informative Note */}
              <div className="p-3 bg-sky-50/70 dark:bg-sky-500/15 border border-sky-200/80 dark:border-sky-500/30 rounded-2xl text-[11px] text-sky-900 dark:text-sky-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <p>
                  Ao enviar, este chamado entrará em tempo real na fila de triagem da oficina mecânica de <strong>Peças & Serviços</strong> para avaliação e abertura da Ordem de Serviço (OS).
                </p>
              </div>

              {/* Modal Buttons */}
              <div className="pt-3 border-t border-border flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isSubmitting}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  isLoading={isSubmitting}
                >
                  {!isSubmitting && <Plus className="w-4 h-4 stroke-[3]" />}
                  <span>{isSubmitting ? 'Enviando...' : 'Enviar Chamado para Oficina'}</span>
                </Button>
              </div>

            </form>
        </DialogContent>
      </Dialog>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: DETALHES & HISTÓRICO DO CHAMADO ── */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={!!selectedChamadoDetails} onOpenChange={(open) => { if (!open) setSelectedChamadoDetails(null); }}>
        <DialogContent
          showCloseButton={false}
          className="w-[calc(100%-1.5rem)] max-w-2xl max-h-[92vh] flex flex-col gap-0 p-0 overflow-hidden bg-card border-border text-foreground"
        >
        {selectedChamadoDetails && (() => {
          const boat = embarcacoes.find(b => b.id === selectedChamadoDetails.embarcacaoId);
          const client = clientes.find(c => c.id === (selectedChamadoDetails.clienteId || boat?.clienteId));
          const statusInfo = getStatusBadge(selectedChamadoDetails.status);
          const urgencyInfo = getUrgencyBadge(selectedChamadoDetails.urgencia);
          const linkedOS = manutencoes.find(m => m.chamadoId === selectedChamadoDetails.id || m.id === selectedChamadoDetails.osId);

          return (
            <>
              {/* Header */}
              <DialogHeader className="px-6 py-4 sm:py-5 border-b border-border flex flex-row items-center justify-between gap-3 bg-muted/40 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center font-bold shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <DialogTitle className="font-mono text-sm font-black text-foreground">
                        {selectedChamadoDetails.codigoChamado}
                      </DialogTitle>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${urgencyInfo.bg}`}>
                        Urgência: {selectedChamadoDetails.urgencia}
                      </span>
                    </div>
                    <DialogDescription className="text-xs text-muted-foreground font-medium">
                      Aberto em {formatDateDisplay(selectedChamadoDetails.dataAbertura)} por {selectedChamadoDetails.solicitanteNome}
                    </DialogDescription>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setSelectedChamadoDetails(null)}
                  aria-label="Fechar"
                >
                  <X className="w-4 h-4" />
                </Button>
              </DialogHeader>

              {/* Body */}
              <div className="p-6 space-y-5 overflow-y-auto custom-scrollbar flex-1">
                
                {/* ── Status Flow Stepper ── */}
                <div className="bg-muted/40 p-4 rounded-2xl border border-border space-y-3">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground block">
                    Fluxo do Chamado na Oficina
                  </span>
                  
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    
                    {/* Step 1: Aberto */}
                    <div className="space-y-1.5">
                      <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto text-xs font-bold shadow-xs">
                        <Check className="w-4 h-4" />
                      </div>
                      <span className="font-bold text-foreground block text-[11px]">1. Aberto</span>
                      <span className="text-[9px] text-muted-foreground font-medium block">Pela Marina</span>
                    </div>

                    {/* Step 2: Triagem */}
                    <div className="space-y-1.5">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center mx-auto text-xs font-bold shadow-xs ${
                        selectedChamadoDetails.status === 'pendente'
                          ? 'bg-amber-500 text-white animate-pulse'
                          : selectedChamadoDetails.status === 'descartado' || selectedChamadoDetails.status === 'rejeitado'
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-emerald-600 text-white'
                      }`}>
                        {selectedChamadoDetails.status === 'pendente' ? <Clock className="w-3.5 h-3.5" /> : <Check className="w-4 h-4" />}
                      </div>
                      <span className="font-bold text-foreground block text-[11px]">2. Triagem</span>
                      <span className="text-[9px] text-muted-foreground font-medium block">Peças & Serv.</span>
                    </div>

                    {/* Step 3: Ordem de Serviço */}
                    <div className="space-y-1.5">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center mx-auto text-xs font-bold shadow-xs ${
                        selectedChamadoDetails.status === 'os_gerada'
                          ? 'bg-sky-600 text-white ring-4 ring-sky-200 dark:ring-sky-500/30'
                          : selectedChamadoDetails.status === 'concluido'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        {selectedChamadoDetails.status === 'concluido' ? <Check className="w-4 h-4" /> : <Wrench className="w-3.5 h-3.5" />}
                      </div>
                      <span className="font-bold text-foreground block text-[11px]">3. Em Manutenção</span>
                      <span className="text-[9px] text-muted-foreground font-medium block">OS no Kanban</span>
                    </div>

                    {/* Step 4: Concluído */}
                    <div className="space-y-1.5">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center mx-auto text-xs font-bold shadow-xs ${
                        selectedChamadoDetails.status === 'concluido'
                          ? 'bg-emerald-600 text-white ring-4 ring-emerald-200 dark:ring-emerald-500/30'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <span className="font-bold text-foreground block text-[11px]">4. Concluído</span>
                      <span className="text-[9px] text-muted-foreground font-medium block">Baixa Efetuada</span>
                    </div>

                  </div>
                </div>

                {/* Status Callout Card */}
                <div className={`p-4 rounded-2xl border flex items-start gap-3 ${statusInfo.bg}`}>
                  <statusInfo.icon className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-extrabold text-sm">{statusInfo.label}</h4>
                    <p className="text-xs opacity-90 mt-0.5">{statusInfo.desc}</p>
                    {linkedOS && (
                      <p className="text-xs font-bold mt-2">
                        OS Vinculada: <span className="font-mono">{linkedOS.codigoOS || linkedOS.id}</span> ({linkedOS.tituloChamado || 'Manutenção Geral'})
                      </p>
                    )}
                  </div>
                </div>

                {/* Embarcação & Cliente Specs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 bg-muted/40 rounded-2xl border border-border space-y-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                      <Ship className="w-3.5 h-3.5 text-primary" /> Embarcação
                    </span>
                    <p className="text-sm font-black text-foreground">
                      {getBoatCode(boat)} - {boat?.nome || 'N/A'}
                    </p>
                    <p className="text-xs text-muted-foreground font-medium">
                      Modelo: {boat?.modelo || (boat?.tipo === 'jet' ? 'Jet Ski' : 'Lancha')}
                    </p>
                  </div>

                  <div className="p-3.5 bg-muted/40 rounded-2xl border border-border space-y-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-primary" /> Proprietário / Cliente
                    </span>
                    <p className="text-sm font-black text-foreground">
                      {client?.nome || 'Não associado'}
                    </p>
                    <p className="text-xs text-muted-foreground font-medium">
                      {client?.telefone ? `Tel: ${client.telefone}` : 'Sem telefone informado'}
                    </p>
                  </div>
                </div>

                {/* Título & Descrição Completa */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    Título da Avaria
                  </h4>
                  <p className="text-sm font-extrabold text-foreground p-3 bg-muted/40 rounded-xl border border-border">
                    {selectedChamadoDetails.titulo}
                  </p>

                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider pt-2">
                    Descrição Detalhada do Problema
                  </h4>
                  <p className="text-xs text-foreground p-3.5 bg-muted/40 rounded-xl border border-border whitespace-pre-wrap leading-relaxed">
                    {selectedChamadoDetails.descricaoAvaria}
                  </p>
                </div>

                {selectedChamadoDetails.possivelDanoCliente && (
                  <div className="p-3 bg-amber-50/80 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 rounded-xl text-xs text-amber-900 dark:text-amber-200 font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    Sinalizado como possível dano durante uso / causado por cliente
                  </div>
                )}

                {selectedChamadoDetails.fotos && selectedChamadoDetails.fotos.length > 0 && (
                  <div className="p-3.5 bg-muted/40 rounded-xl border border-border">
                    <PhotoGalleryUploader
                      photos={selectedChamadoDetails.fotos}
                      readOnly
                      label="Fotos da Avaria"
                    />
                  </div>
                )}

                {/* Parecer Técnico da Oficina */}
                {selectedChamadoDetails.observacoesAnalise && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider flex items-center gap-1">
                      <Wrench className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Parecer Técnico de Peças & Serviços
                    </h4>
                    <div className="p-3.5 bg-amber-50/80 dark:bg-amber-500/15 border border-amber-200/90 dark:border-amber-500/30 rounded-xl text-xs text-amber-900 dark:text-amber-200 font-medium leading-relaxed">
                      {selectedChamadoDetails.observacoesAnalise}
                    </div>
                  </div>
                )}

              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-border flex items-center justify-between gap-2 bg-muted/40 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleDeleteChamado(selectedChamadoDetails)}
                  className="bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:border-rose-500/30 dark:text-rose-300"
                  title="Apagar este chamado permanentemente"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Apagar Chamado</span>
                </Button>

                <div className="ml-auto flex items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => setSelectedChamadoDetails(null)}
                  >
                    Fechar
                  </Button>
                </div>
              </div>
            </>
          );
        })()}
        </DialogContent>
      </Dialog>

    </div>
  );
}
