import React, { useState, useEffect, useMemo } from 'react';
import { 
  ClipboardList, 
  Plus, 
  Search, 
  Filter, 
  AlertTriangle, 
  CheckCircle, 
  Clock, 
  Ship, 
  User, 
  Wrench, 
  ArrowRight, 
  FileText,
  X,
  Sparkles,
  ChevronRight,
  RefreshCw,
  Tag,
  Trash2
} from 'lucide-react';
import Select from 'react-select';
import { Chamado, Embarcacao, Cliente, Manutencao, Mecanico } from '../types';
import { getBoatCode, isAdministradoraClient } from '../utils/boatUtils';
import { chamadoDB, boatDB, clientDB, maintenanceDB, mecanicoDB, syncWithRemote } from '../db';
import ServicoDetalhesModal from './pecas/ServicoDetalhesModal';
import PhotoGalleryUploader from './pecas/PhotoGalleryUploader';
import UserAvatarMenu from './header/UserAvatarMenu';

interface ChamadosPageProps {
  onNavigateToOS?: () => void;
}

export default function ChamadosPage({ onNavigateToOS }: ChamadosPageProps) {
  const [chamados, setChamados] = useState<Chamado[]>([]);
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [manutencoes, setManutencoes] = useState<Manutencao[]>([]);
  const [mecanicos, setMecanicos] = useState<Mecanico[]>([]);
  
  // Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ativos');
  const [urgenciaFilter, setUrgenciaFilter] = useState<string>('todos');

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedChamadoForAnalysis, setSelectedChamadoForAnalysis] = useState<Chamado | null>(null);
  const [analiseNotes, setAnaliseNotes] = useState<string>('');
  const [analiseMecanicoId, setAnaliseMecanicoId] = useState<string>('');

  // OS Generation Modal State
  const [showOSModal, setShowOSModal] = useState(false);
  const [prefilledOSId, setPrefilledOSId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const activeLinkedOS = useMemo(
    () => (prefilledOSId ? manutencoes.find(m => m.id === prefilledOSId) || null : null),
    [prefilledOSId, manutencoes]
  );

  // New Chamado Form State
  const [newChamadoForm, setNewChamadoForm] = useState({
    embarcacaoId: '',
    solicitanteTipo: 'gerente' as Chamado['solicitanteTipo'],
    solicitanteNome: '',
    titulo: '',
    descricaoAvaria: '',
    urgencia: 'media' as Chamado['urgencia'],
    possivelDanoCliente: false,
    clienteCausadorId: '',
    fotos: [] as string[],
  });

  const loadData = () => {
    setChamados(chamadoDB.getAll());
    setEmbarcacoes(boatDB.getAll());
    setClientes(clientDB.getAll());
    setManutencoes(maintenanceDB.getAll());
    setMecanicos(mecanicoDB.getAll());
  };

  const handleRefresh = async () => {
    setIsSyncing(true);
    try {
      await syncWithRemote(true);
      loadData();
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 4000);
    return () => clearInterval(interval);
  }, []);

  // Filtered Chamados
  const filteredChamados = useMemo(() => {
    return chamados.filter(c => {
      const boat = embarcacoes.find(b => b.id === c.embarcacaoId);
      const matchesSearch =
        (c.codigoChamado || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.titulo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.descricaoAvaria || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.solicitanteNome || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (boat && (boat.nome || '').toLowerCase().includes(searchTerm.toLowerCase())) ||
        (boat && (boat.numero || '').toLowerCase().includes(searchTerm.toLowerCase()));

      let matchesStatus = true;
      if (statusFilter === 'ativos') {
        matchesStatus = c.status !== 'descartado';
      } else if (statusFilter === 'todos') {
        matchesStatus = true;
      } else if (statusFilter === 'pendente') {
        matchesStatus = c.status === 'pendente' || c.status === 'em_analise';
      } else {
        matchesStatus = c.status === statusFilter;
      }

      const matchesUrgencia = urgenciaFilter === 'todos' || c.urgencia === urgenciaFilter;

      return matchesSearch && matchesStatus && matchesUrgencia;
    });
  }, [chamados, embarcacoes, searchTerm, statusFilter, urgenciaFilter]);

  // Metrics
  const metrics = useMemo(() => {
    return {
      ativos: chamados.filter(c => c.status !== 'descartado').length,
      pendentes: chamados.filter(c => c.status === 'pendente' || c.status === 'em_analise').length,
      osGeradas: chamados.filter(c => c.status === 'os_gerada').length,
      concluidos: chamados.filter(c => c.status === 'concluido').length,
      descartados: chamados.filter(c => c.status === 'descartado').length,
    };
  }, [chamados]);

  const boatOptions = useMemo(() => {
    return embarcacoes.map(b => ({
      value: b.id,
      label: `${getBoatCode(b)} (${b.modelo || (b.tipo === 'jet' ? 'Jet Ski' : 'Lancha')})`,
      boat: b
    }));
  }, [embarcacoes]);

  const handleCreateChamado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChamadoForm.embarcacaoId || !newChamadoForm.titulo) {
      alert("Por favor, selecione a embarcação e informe o título da avaria.");
      return;
    }

    const defaultSolicitante = newChamadoForm.solicitanteNome ||
      (newChamadoForm.solicitanteTipo === 'gerente' ? 'Gerência da Marina' :
       newChamadoForm.solicitanteTipo === 'operador' ? 'Operador da Marina' :
       newChamadoForm.solicitanteTipo === 'administrador' ? 'Administração' :
       newChamadoForm.solicitanteTipo === 'pecas_servicos' ? 'Peças & Serviços' : 'Cliente Proprietário');

    try {
      await chamadoDB.create({
        embarcacaoId: newChamadoForm.embarcacaoId,
        solicitanteTipo: newChamadoForm.solicitanteTipo,
        solicitanteNome: defaultSolicitante,
        titulo: newChamadoForm.titulo,
        descricaoAvaria: newChamadoForm.descricaoAvaria,
        urgencia: newChamadoForm.urgencia,
        possivelDanoCliente: newChamadoForm.possivelDanoCliente || undefined,
        clienteCausadorId: newChamadoForm.possivelDanoCliente && newChamadoForm.clienteCausadorId ? newChamadoForm.clienteCausadorId : undefined,
        fotos: newChamadoForm.fotos.length > 0 ? newChamadoForm.fotos : undefined,
        status: 'pendente',
        dataAbertura: new Date().toISOString().split('T')[0]
      });

      setShowCreateModal(false);
      setNewChamadoForm({
        embarcacaoId: '',
        solicitanteTipo: 'gerente',
        solicitanteNome: '',
        titulo: '',
        descricaoAvaria: '',
        urgencia: 'media',
        possivelDanoCliente: false,
        clienteCausadorId: '',
        fotos: [],
      });
      loadData();
    } catch(err) {
      alert("Erro ao criar o chamado.");
    }
  };

  const handleOpenLinkedOS = (osArg: Manutencao) => {
    setPrefilledOSId(osArg.id);
    setSelectedChamadoForAnalysis(null);
    setShowOSModal(true);
  };

  const handleConvertChamadoToOS = async (chamado: Chamado) => {
    const boat = embarcacoes.find(b => b.id === chamado.embarcacaoId);

    const newOSData: Partial<Manutencao> = {
      embarcacaoId: chamado.embarcacaoId,
      tituloChamado: `[${chamado.codigoChamado}] ${chamado.titulo}`,
      descricaoServico: `Chamado de Origem: ${chamado.codigoChamado}\nSolicitante: ${chamado.solicitanteNome}\n\nDescrição da Avaria:\n${chamado.descricaoAvaria}${analiseNotes ? `\n\nObservações da Análise:\n${analiseNotes}` : ''}`,
      chamadoId: chamado.id,
      status: 'aguardando_orcamento',
      urgencia: chamado.urgencia,
      gerarFinanceiro: false,
      mecanico: analiseMecanicoId, // Pass assigned mechanic if any
      dataSaida: new Date().toISOString().split('T')[0], // Map to dataSaida
      horasMotorAtual: boat?.horasMotor || 0,
    };

    try {
      const createdOS = await maintenanceDB.createAsync(newOSData as Omit<Manutencao, 'id' | 'createdAt'>);
      const updatedOsIds = Array.from(new Set([...(chamado.osIds || []), createdOS.id]));

      await chamadoDB.updateAsync(chamado.id, {
        status: 'os_gerada',
        observacoesAnalise: analiseNotes || chamado.observacoesAnalise,
        osId: createdOS.id,
        osIds: updatedOsIds,
        bloqueouEmbarcacao: true,
        dataBloqueio: new Date().toISOString(),
      });

      boatDB.update(chamado.embarcacaoId, {
        statusOperacional: 'em_manutencao',
        motivoStatus: `Manutenção OS ${createdOS.codigoOS} — ${chamado.titulo}`,
        dataAlteracaoStatus: new Date().toISOString(),
        emManutencao: true,
      });

      alert(`✅ Ordem de Serviço gerada com sucesso!\n\nCódigo: ${createdOS.codigoOS}\nStatus: Aguardando Orçamento\n\nVá até o painel de peças e serviços para acompanhá-la.`);

      setSelectedChamadoForAnalysis(null);
      loadData();
    } catch (err: any) {
      console.error('Erro ao gerar OS:', err);
      alert(err?.message || 'Erro ao gerar Ordem de Serviço.');
    }
  };

  const handleDescartarChamado = async (chamado: Chamado) => {
    if (!window.confirm(`Deseja realmente descartar o chamado ${chamado.codigoChamado}?`)) return;
    try {
      await chamadoDB.updateAsync(chamado.id, { status: 'descartado' });
      setSelectedChamadoForAnalysis(null);
      loadData();
    } catch (err: any) {
      alert(err?.message || 'Erro ao descartar chamado.');
    }
  };

  const handleDeleteChamado = (chamado: Chamado) => {
    const linkedOSs = manutencoes.filter(m => m.chamadoId === chamado.id || (chamado.osIds || []).includes(m.id));
    let confirmMsg = `Deseja realmente apagar o chamado ${chamado.codigoChamado} (${chamado.titulo})?`;
    if (linkedOSs.length > 0) {
      confirmMsg += `\n\n⚠️ Atenção: Este chamado possui ${linkedOSs.length} Ordem(ns) de Serviço vinculada(s). A exclusão removerá o registro do chamado do sistema, mas as OS continuarão existindo e ficarão orfãs. Deseja continuar?`;
    }

    if (window.confirm(confirmMsg)) {
      chamadoDB.delete(chamado.id);
      linkedOSs.forEach(os => {
        maintenanceDB.update(os.id, { chamadoId: undefined });
      });
      setSelectedChamadoForAnalysis(null);
      loadData();
    }
  };

  const handleConcluirChamadoDireto = async (chamado: Chamado) => {
    const linkedOSs = manutencoes.filter(m => m.chamadoId === chamado.id || (chamado.osIds || []).includes(m.id));
    const msg = linkedOSs.length > 0
      ? `Deseja encerrar o chamado ${chamado.codigoChamado}? (Foram geradas ${linkedOSs.length} OS)`
      : `Deseja concluir o chamado ${chamado.codigoChamado} diretamente sem gerar OS (resolução pontual)?`;

    if (!window.confirm(msg)) return;
    try {
      await chamadoDB.updateAsync(chamado.id, {
        status: 'concluido',
        dataResolucao: new Date().toISOString(),
        observacoesAnalise: analiseNotes || chamado.observacoesAnalise,
      });
      setSelectedChamadoForAnalysis(null);
      loadData();
    } catch (err: any) {
      alert(err?.message || 'Erro ao concluir chamado.');
    }
  };

  const handleSaveAnalysisNotes = async () => {
    if (!selectedChamadoForAnalysis) return;
    try {
      await chamadoDB.updateAsync(selectedChamadoForAnalysis.id, { observacoesAnalise: analiseNotes });
      setSelectedChamadoForAnalysis(prev => prev ? ({ ...prev, observacoesAnalise: analiseNotes }) : null);
      loadData();
      alert("Observações da análise salvas!");
    } catch (err: any) {
      alert(err?.message || 'Erro ao salvar observações.');
    }
  };

  return (
    <div className="flex min-h-full w-full bg-slate-50 flex-col font-sans">
      
      {/* Header Monocromático & Limpo */}
      <header className="bg-white border-b border-slate-200 p-4 sm:p-5 shrink-0 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <nav className="text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
              <span>Peças & Serviços</span>
              <span>/</span>
              <span className="text-slate-800 font-semibold">Chamados</span>
            </nav>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
              Chamados & Triagem Técnica
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Solicitações de reparo e avarias relatadas pela marina e cotistas.
            </p>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              onClick={() => {
                const input = document.querySelector('input[placeholder*="Pesquisar"]') as HTMLInputElement;
                if (input) input.focus();
              }}
              className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Buscar"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              onClick={handleRefresh}
              disabled={isSyncing}
              className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
              title="Atualizar Chamados"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>

            <UserAvatarMenu />
          </div>
        </div>

      </header>

      {/* Main Body */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 custom-scrollbar">
        
        {/* KPI Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            onClick={() => setStatusFilter('ativos')}
            className={`p-3.5 bg-white rounded-xl border transition-all text-left cursor-pointer ${
              statusFilter === 'ativos' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1.5">
              <span className="text-xs font-semibold">Chamados Ativos</span>
              <ClipboardList className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.ativos}</div>
            <span className="text-[11px] text-slate-400 mt-1 block truncate">Exclui descartados</span>
          </button>

          <button
            onClick={() => setStatusFilter('pendente')}
            className={`p-3.5 bg-white rounded-xl border transition-all text-left cursor-pointer ${
              statusFilter === 'pendente' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1.5">
              <span className="text-xs font-semibold">Aguardando Análise</span>
              <Clock className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.pendentes}</div>
            <span className="text-[11px] text-slate-400 mt-1 block truncate">Necessita triagem</span>
          </button>

          <button
            onClick={() => setStatusFilter('os_gerada')}
            className={`p-3.5 bg-white rounded-xl border transition-all text-left cursor-pointer ${
              statusFilter === 'os_gerada' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1.5">
              <span className="text-xs font-semibold">Convertidos em OS</span>
              <Wrench className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.osGeradas}</div>
            <span className="text-[11px] text-slate-400 mt-1 block truncate">Ordem de Serviço ativa</span>
          </button>

          <button
            onClick={() => setStatusFilter('concluido')}
            className={`p-3.5 bg-white rounded-xl border transition-all text-left cursor-pointer ${
              statusFilter === 'concluido' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1.5">
              <span className="text-xs font-semibold">Concluídos</span>
              <CheckCircle className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.concluidos}</div>
            <span className="text-[11px] text-slate-400 mt-1 block truncate">Baixa efetuada</span>
          </button>

          <button
            onClick={() => setStatusFilter('descartado')}
            className={`p-3.5 bg-white rounded-xl border transition-all text-left cursor-pointer ${
              statusFilter === 'descartado' ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1.5">
              <span className="text-xs font-semibold">Descartados</span>
              <Trash2 className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">{metrics.descartados}</div>
            <span className="text-[11px] text-slate-400 mt-1 block truncate">Sem conversão</span>
          </button>
        </div>

        {/* Filters Toolbar */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
          
          {/* Search Input */}
          <div className="relative flex-1 w-full sm:w-auto min-w-0 sm:min-w-[220px] max-w-sm">
            <input
              type="text"
              placeholder="Pesquisar chamado (CHM-001), embarcação..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-lg text-xs font-medium focus:ring-1 focus:ring-slate-900 outline-none transition-all"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap w-full sm:w-auto">
            {/* Status Filter Pills */}
            <div className="flex items-center gap-1.5 max-w-full min-w-0">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1 shrink-0">
                <Filter className="w-3.5 h-3.5 text-slate-400" /> Status:
              </span>
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 overflow-x-auto hide-scrollbar">
                {[
                  { id: 'ativos', label: 'Ativos' },
                  { id: 'pendente', label: 'Análise' },
                  { id: 'os_gerada', label: 'Em OS' },
                  { id: 'concluido', label: 'Concluídos' },
                  { id: 'descartado', label: 'Descartados' },
                  { id: 'todos', label: 'Todos' },
                ].map((st) => (
                  <button
                    key={st.id}
                    onClick={() => setStatusFilter(st.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      statusFilter === st.id 
                        ? 'bg-slate-900 text-white font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Urgency Filter Dropdown/Pills */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">Urgência:</span>
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                {['todos', 'baixa', 'media', 'alta', 'critica'].map((urg) => (
                  <button
                    key={urg}
                    onClick={() => setUrgenciaFilter(urg)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-all cursor-pointer ${
                      urgenciaFilter === urg
                        ? 'bg-slate-900 text-white font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {urg === 'todos' ? 'Todas' : urg}
                  </button>
                ))}
              </div>
            </div>

            {/* Botão Novo Chamado */}
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Chamado</span>
            </button>
          </div>

        </div>

        {/* Chamados Grid / Card List */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredChamados.map(chamado => {
            const boat = embarcacoes.find(b => b.id === chamado.embarcacaoId);

            return (
              <div 
                key={chamado.id}
                className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-300 hover:shadow-xs transition-all flex flex-col justify-between space-y-3 relative group"
              >
                {/* Header: Código + Urgência Badge */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-semibold text-xs text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        {chamado.codigoChamado}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {new Date(chamado.dataAbertura).toLocaleDateString('pt-BR')}
                      </span>
                    </div>

                    <span className={`px-2 py-0.5 rounded text-[10px] font-medium capitalize border ${
                      chamado.urgencia === 'critica' ? 'bg-red-50 text-red-700 border-red-200' :
                      chamado.urgencia === 'alta' ? 'bg-red-50 text-red-600 border-red-100' :
                      'bg-slate-100 text-slate-700 border-slate-200'
                    }`}>
                      {chamado.urgencia}
                    </span>
                  </div>

                  <h3 className="font-semibold text-slate-900 text-xs line-clamp-2">
                    {chamado.titulo}
                  </h3>
                </div>

                {/* Embarcação & Solicitante Info */}
                <div className="py-2.5 px-3 bg-slate-50 rounded-lg border border-slate-100 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                      <Ship className="w-3 h-3" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                        <span>{getBoatCode(boat)}</span>
                      </div>
                      <span className="text-[10px] text-slate-400">
                        {boat?.modelo || boat?.tipo}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Solicitante:</span>
                    <span className="text-slate-700 font-medium truncate max-w-[150px]">
                      {chamado.solicitanteNome}
                    </span>
                  </div>
                </div>

                {/* Descrição Curta */}
                {chamado.descricaoAvaria && (
                  <p className="text-xs text-slate-600 line-clamp-3 bg-slate-50/50 p-2 rounded-lg border border-slate-100">
                    "{chamado.descricaoAvaria}"
                  </p>
                )}

                {/* Status Badge & Conversion Action */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div>
                    {chamado.status === 'pendente' && (
                      <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-medium">
                        <Clock className="w-3 h-3 text-slate-500" /> Pendente
                      </span>
                    )}
                    {chamado.status === 'em_analise' && (
                      <span className="inline-flex items-center gap-1 text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-medium">
                        <Wrench className="w-3 h-3 text-slate-500" /> Em Análise
                      </span>
                    )}
                    {chamado.status === 'os_gerada' && (
                      <span className="inline-flex items-center gap-1 text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-medium">
                        <FileText className="w-3 h-3 text-slate-500" /> OS Criada
                      </span>
                    )}
                    {chamado.status === 'concluido' && (
                      <span className="inline-flex items-center gap-1 text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-medium">
                        <CheckCircle className="w-3 h-3 text-slate-500" /> Concluído
                      </span>
                    )}
                    {chamado.status === 'descartado' && (
                      <span className="inline-flex items-center gap-1 text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded text-[10px] font-medium">
                        <Trash2 className="w-3 h-3 text-red-500" /> Descartado
                      </span>
                    )}
                  </div>

                  <button
                    onClick={() => {
                      setSelectedChamadoForAnalysis(chamado);
                      setAnaliseNotes(chamado.observacoesAnalise || '');
                      setAnaliseMecanicoId('');
                    }}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>{chamado.status === 'os_gerada' ? 'Ver OS' : 'Analisar'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

              </div>
            );
          })}

          {filteredChamados.length === 0 && (
            <div className="col-span-full py-16 text-center text-slate-500 bg-white rounded-xl border border-slate-200">
              <ClipboardList className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <h3 className="font-bold text-slate-800 text-sm">Nenhum chamado encontrado</h3>
              <p className="text-xs text-slate-400 mt-0.5 max-w-sm mx-auto">
                Utilize o botão "+ Novo Chamado" para registrar uma nova avaria ou ajuste os filtros de busca acima.
              </p>
            </div>
          )}
        </div>

      </main>

      {/* Modal 1: Criar Novo Chamado */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden font-sans">
            
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50/50 text-slate-900 flex items-center justify-between border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">Registrar Novo Chamado</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Informe a avaria constatada para análise técnica</p>
                </div>
              </div>
              <button 
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateChamado} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              
              {/* Embarcação Select */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Embarcação Afetada
                </label>
                <Select
                  options={boatOptions}
                  value={boatOptions.find(o => o.value === newChamadoForm.embarcacaoId) || null}
                  onChange={(option) => {
                    if (option?.value) {
                      setNewChamadoForm(prev => ({ ...prev, embarcacaoId: option.value }));
                    }
                  }}
                  placeholder="Selecione a embarcação por código ou nome..."
                  isSearchable={true}
                  className="text-xs font-medium"
                  classNamePrefix="react-select"
                  styles={{
                    control: (base, state) => ({
                      ...base,
                      borderRadius: '0.5rem',
                      borderColor: state.isFocused ? '#0f172a' : '#cbd5e1',
                      backgroundColor: '#ffffff',
                      fontSize: '0.75rem',
                      boxShadow: 'none'
                    })
                  }}
                />
              </div>

              {/* Solicitante & Urgência Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Solicitante / Origem
                  </label>
                  <select
                    value={newChamadoForm.solicitanteTipo}
                    onChange={(e) => setNewChamadoForm(prev => ({ ...prev, solicitanteTipo: e.target.value as any }))}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none"
                  >
                    <option value="gerente">Gerente da Marina</option>
                    <option value="operador">Operador da Marina</option>
                    <option value="administrador">Administrador</option>
                    <option value="cliente">Cliente / Proprietário</option>
                    <option value="pecas_servicos">Peças & Serviços</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Urgência
                  </label>
                  <select
                    value={newChamadoForm.urgencia}
                    onChange={(e) => setNewChamadoForm(prev => ({ ...prev, urgencia: e.target.value as any }))}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none"
                  >
                    <option value="baixa">Baixa</option>
                    <option value="media">Média</option>
                    <option value="alta">Alta</option>
                    <option value="critica">Crítica</option>
                  </select>
                </div>
              </div>

              {/* Nome do Solicitante */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Nome do Solicitante
                </label>
                <input
                  type="text"
                  placeholder="Ex: Carlos Gerência ou Nome do Cliente..."
                  value={newChamadoForm.solicitanteNome}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, solicitanteNome: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none"
                />
              </div>

              {/* Título */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Título Curto da Avaria
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Vazamento no motor de popa, Ruído na bomba de porão..."
                  value={newChamadoForm.titulo}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, titulo: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none"
                />
              </div>

              {/* Descrição Detalhada */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Descrição Detalhada do Problema
                </label>
                <textarea
                  rows={3}
                  placeholder="Descreva detalhadamente o sintoma constatado, fotos disponíveis ou observações..."
                  value={newChamadoForm.descricaoAvaria}
                  onChange={(e) => setNewChamadoForm(prev => ({ ...prev, descricaoAvaria: e.target.value }))}
                  className="w-full p-3 bg-white border border-slate-200 rounded-lg text-xs font-normal text-slate-800 outline-none resize-none"
                />
              </div>

              {/* Possível Dano Causado por Cliente */}
              <div className="p-3 bg-amber-50/60 border border-amber-200/80 rounded-lg space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-amber-950 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newChamadoForm.possivelDanoCliente}
                    onChange={(e) => setNewChamadoForm(prev => ({ ...prev, possivelDanoCliente: e.target.checked }))}
                    className="w-4 h-4 rounded border-amber-300 text-slate-900 focus:ring-slate-900"
                  />
                  Possível dano causado por cliente (indicar cobrança individual)
                </label>
                {newChamadoForm.possivelDanoCliente && (
                  <select
                    value={newChamadoForm.clienteCausadorId}
                    onChange={(e) => setNewChamadoForm(prev => ({ ...prev, clienteCausadorId: e.target.value }))}
                    className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-xs text-slate-900 outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="">(Opcional) Indicar cliente envolvido...</option>
                    {clientes.filter(c => !isAdministradoraClient(c)).map(c => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Fotos da Avaria */}
              <PhotoGalleryUploader
                photos={newChamadoForm.fotos}
                onChange={(fotos) => setNewChamadoForm(prev => ({ ...prev, fotos }))}
                label="Fotos da Avaria / Evidências (opcional)"
              />

              {/* Footer Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Abrir Chamado</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Analisar Chamado & Converter em OS */}
      {selectedChamadoForAnalysis && (() => {
        const linkedOSs = manutencoes.filter(m => (selectedChamadoForAnalysis.osIds || []).includes(m.id) || m.chamadoId === selectedChamadoForAnalysis.id);
        const boat = embarcacoes.find(b => b.id === selectedChamadoForAnalysis.embarcacaoId);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden font-sans flex flex-col max-h-[92dvh]">

              <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50/50 text-slate-900 flex items-center justify-between border-b border-slate-100 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
                    <Wrench className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm text-slate-900">Análise do Chamado</h3>
                      <span className="font-mono text-xs font-semibold bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                        {selectedChamadoForAnalysis.codigoChamado}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">Triagem técnica por Peças & Serviços</p>
                  </div>
                </div>
                <button 
                  onClick={() => setSelectedChamadoForAnalysis(null)}
                  className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-4 text-xs flex-1 overflow-y-auto">
                
                {/* Detailed Summary Box */}
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 text-xs">Embarcação:</span>
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Ship className="w-3.5 h-3.5 text-slate-600" />
                      {getBoatCode(boat)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 text-xs">Solicitante:</span>
                    <span className="font-medium text-slate-800">{selectedChamadoForAnalysis.solicitanteNome}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 text-xs">Urgência:</span>
                    <span className="capitalize font-medium text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200 text-[10px]">
                      {selectedChamadoForAnalysis.urgencia}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 text-xs">Status:</span>
                    <span className="capitalize font-medium text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200 text-[10px]">
                      {selectedChamadoForAnalysis.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>

                {/* Title & Damage Description */}
                <div className="space-y-1 bg-slate-50/50 p-3 rounded-lg border border-slate-100">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Título da Avaria</span>
                  <p className="font-semibold text-slate-900 text-xs">{selectedChamadoForAnalysis.titulo}</p>
                </div>

                <div className="space-y-1 bg-slate-50/50 p-3 rounded-lg border border-slate-100">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Descrição Detalhada</span>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{selectedChamadoForAnalysis.descricaoAvaria}</p>
                </div>

                {selectedChamadoForAnalysis.possivelDanoCliente && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2 font-medium">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      Possível dano causado por cliente
                      {selectedChamadoForAnalysis.clienteCausadorId
                        ? `: ${clientes.find(c => c.id === selectedChamadoForAnalysis.clienteCausadorId)?.nome || selectedChamadoForAnalysis.clienteCausadorId}`
                        : ' (definir responsável ao gerar OS)'}
                    </span>
                  </div>
                )}

                {selectedChamadoForAnalysis.fotos && selectedChamadoForAnalysis.fotos.length > 0 && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-white">
                    <PhotoGalleryUploader
                      photos={selectedChamadoForAnalysis.fotos}
                      readOnly
                      label="Fotos Anexadas ao Chamado"
                    />
                  </div>
                )}

                {/* Cards OS Vinculadas */}
                {linkedOSs.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="font-semibold text-xs text-slate-800 flex items-center gap-1.5 pt-1">
                      <FileText className="w-3.5 h-3.5 text-slate-600" />
                      Ordens de Serviço Vinculadas ({linkedOSs.length})
                    </h4>
                    {linkedOSs.map(os => (
                      <div key={os.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {os.codigoOS || ('OS-' + os.id.substring(0, 6).toUpperCase())}
                          </span>
                          <span className="text-[10px] font-medium text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200 capitalize">
                            {os.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>Orçamento:</span>
                          <span className="font-mono font-medium text-slate-900">
                            {(os.orcamento || os.custoTotal || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenLinkedOS(os)}
                          className="w-full mt-1.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>Abrir OS</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Always allow creating MORE OSs from a Chamado (1:N), or adding notes if not fully concluded/discarded */}
                {selectedChamadoForAnalysis.status !== 'descartado' && selectedChamadoForAnalysis.status !== 'concluido' && (
                  <>
                    <div className="pt-2 border-t border-slate-100 mt-4 space-y-3">
                      {/* Technical Analysis Notes Input */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">Observações Técnicas</span>
                          <button
                            type="button"
                            onClick={handleSaveAnalysisNotes}
                            className="text-[11px] font-semibold text-slate-700 hover:text-slate-900 underline cursor-pointer"
                          >
                            Salvar anotações
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Observações do técnico sobre a avaria ou instruções para a oficina..."
                          value={analiseNotes}
                          onChange={(e) => setAnaliseNotes(e.target.value)}
                          className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900"
                        />
                      </div>

                      {/* Atribuição Antecipada de Mecânico */}
                      <div className="space-y-1">
                        <span className="text-xs font-semibold text-slate-700 block">Mecânico / Oficina</span>
                        <select
                          value={analiseMecanicoId}
                          onChange={(e) => setAnaliseMecanicoId(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-900"
                        >
                          <option value="">(Opcional) Selecione um mecânico...</option>
                          {mecanicos.map(m => (
                            <option key={m.id} value={m.id}>{m.nome}</option>
                          ))}
                        </select>
                      </div>

                      {/* Status Action Notice */}
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 text-xs flex items-start gap-2">
                        <Wrench className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block font-semibold text-slate-800">Ordem de Serviço (OS)</strong>
                          Um chamado pode gerar múltiplas OSs (ex: mecânica, tapeçaria, elétrica).
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Actions Footer */}
                <div className="pt-4 mt-2 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDeleteChamado(selectedChamadoForAnalysis)}
                      className="px-3 py-1.5 bg-white hover:bg-red-50 text-red-600 font-semibold rounded-lg text-xs border border-slate-200 transition-colors cursor-pointer flex items-center gap-1.5"
                      title="Apagar este chamado permanentemente"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      <span>Apagar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedChamadoForAnalysis(null)}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition-colors cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>

                  {selectedChamadoForAnalysis.status !== 'descartado' && selectedChamadoForAnalysis.status !== 'concluido' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleConcluirChamadoDireto(selectedChamadoForAnalysis)}
                        className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold rounded-lg text-xs border border-slate-200 transition-colors cursor-pointer"
                        title={linkedOSs.length > 0 ? "Marcar este chamado como concluído (OS(s) já gerada(s))" : "Concluir sem necessidade de OS"}
                      >
                        {linkedOSs.length > 0 ? 'Concluir Chamado' : 'Concluir s/ OS'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleConvertChamadoToOS(selectedChamadoForAnalysis)}
                        className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>Gerar {linkedOSs.length > 0 ? 'Outra OS' : 'OS'}</span>
                      </button>
                    </div>
                  )}
                </div>

              </div>

            </div>
          </div>
        );
      })()}

      {/* Detalhes da OS vinculada ao Chamado */}
      {showOSModal && activeLinkedOS && (
        <ServicoDetalhesModal
          chamado={null}
          os={activeLinkedOS}
          embarcacoes={embarcacoes}
          clientes={clientes}
          chamados={chamados}
          manutencoes={manutencoes}
          mecanicos={mecanicos}
          onClose={() => {
            setShowOSModal(false);
            setPrefilledOSId(null);
            loadData();
          }}
          onRefresh={loadData}
        />
      )}

    </div>
  );
}
