import React, { useState, useEffect, useMemo } from 'react';
import {
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Search,
  ArrowDownToLine,
  Building2,
  Trash2,
  Eye,
  Clock,
  FileCode2,
  X,
  Check,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowLeftRight,
  Filter,
  Layers,
  Landmark,
  FolderTree,
  Users,
  Copy,
  Wrench
} from 'lucide-react';

export default function FinanceGempMigrationPage() {
  // Parâmetros de extração do Firebird
  const [empresaQuery, setEmpresaQuery] = useState<string>('TODAS');
  const [tipoQuery, setTipoQuery] = useState<string>('AMBOS');
  const [escopoQuery, setEscopoQuery] = useState<
    'abertos_e_quitados_corte' | 'apenas_abertos' | 'todo_historico'
  >('abertos_e_quitados_corte');

  const [dataCorteQuitados, setDataCorteQuitados] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().split('T')[0];
  });

  // Catálogos auxiliares do MySQL para classificação padrão
  const [contasBancarias, setContasBancarias] = useState<any[]>([]);
  const [planosContas, setPlanosContas] = useState<any[]>([]);
  const [centrosDeCusto, setCentrosDeCusto] = useState<any[]>([]);

  // Defaults opcionais para fallback contábil
  const [contaBancariaIdPadrao, setContaBancariaIdPadrao] = useState<string>('');
  const [planoContasReceitaIdPadrao, setPlanoContasReceitaIdPadrao] = useState<string>('');
  const [planoContasDespesaIdPadrao, setPlanoContasDespesaIdPadrao] = useState<string>('');
  const [centroCustoIdPadrao, setCentroCustoIdPadrao] = useState<string>('');
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);

  // Estados de consulta e processamento
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncingDaily, setSyncingDaily] = useState(false);
  const [syncingClientsOnly, setSyncingClientsOnly] = useState(false);
  const [autoSyncAtiva, setAutoSyncAtiva] = useState(false);
  const [togglingAutoSync, setTogglingAutoSync] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filtros locais da tabela
  const [searchTerm, setSearchTerm] = useState('');
  const [acaoFilter, setAcaoFilter] = useState<string>('pendentes');
  const [empresaLocalFilter, setEmpresaLocalFilter] = useState<string>('todas');
  const [tipoLocalFilter, setTipoLocalFilter] = useState<string>('todos');
  const [situacaoFilter, setSituacaoFilter] = useState<string>('todos');
  const [vinculoFilter, setVinculoFilter] = useState<
    'todos' | 'apenas_clientes' | 'clientes_vinculados' | 'clientes_sem_vinculo' | 'com_embarcacao' | 'apenas_fornecedores'
  >('todos');
  const [categoriaFilter, setCategoriaFilter] = useState<string>('todas');
  const [tipoDocFilter, setTipoDocFilter] = useState<string>('todos');
  const [clienteLocalFilter, setClienteLocalFilter] = useState<string>('todos');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Abas principais do módulo GEMP
  const [activeTab, setActiveTab] = useState<'estrutura' | 'clientes' | 'titulos' | 'conciliacao'>('estrutura');

  // Estado Aba 1: Estrutura & Cadastros GEMP
  const [structureData, setStructureData] = useState<any | null>(null);
  const [loadingStructure, setLoadingStructure] = useState(false);
  const [syncingStructure, setSyncingStructure] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);

  // Estado Aba Clientes GEMP (Importação Seletiva)
  const [clientesEmpresaKey, setClientesEmpresaKey] = useState<'MARINA' | 'VALE_ADMINISTRADORA' | 'MEXICANO'>('MARINA');
  const [clientesData, setClientesData] = useState<any | null>(null);
  const [loadingClientes, setLoadingClientes] = useState(false);
  const [importingClientes, setImportingClientes] = useState(false);
  const [clienteSearch, setClienteSearch] = useState('');
  const [clienteFilter, setClienteFilter] = useState<'com_taxa' | 'com_abertos' | 'com_embarcacao' | 'existe_outra_empresa' | 'novo' | 'ja_vinculado' | 'todos'>('com_taxa');
  const [selectedClientCodes, setSelectedClientCodes] = useState<Set<number>>(new Set());
  const [importClientBoats, setImportClientBoats] = useState<boolean>(true);

  // Estado Aba 3: Fila de Conciliação Asaas <-> GEMP
  const [conciliacaoData, setConciliacaoData] = useState<any | null>(null);
  const [loadingConciliacao, setLoadingConciliacao] = useState(false);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  // Auditoria e inspeção detalhada
  const [showSchemaAudit, setShowSchemaAudit] = useState(false);
  const [inspectingItem, setInspectingItem] = useState<any | null>(null);

  const handleFetchStructurePreview = async () => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setLoadingStructure(true);
    try {
      const res = await fetch('/api/financeiro/gemp/estrutura-preview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && !data.error) {
        setStructureData(data);
      }
    } catch (e) {
      console.error('Erro ao buscar estrutura GEMP:', e);
    } finally {
      setLoadingStructure(false);
    }
  };

  const handleFetchClientesPreview = async (overrideEmp?: 'MARINA' | 'VALE_ADMINISTRADORA' | 'MEXICANO') => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    const emp = overrideEmp || clientesEmpresaKey;
    setLoadingClientes(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/financeiro/gemp/clientes-preview?empresa=${emp}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao consultar clientes no ERP GEMP.');
      }
      setClientesData(data);
      setSelectedClientCodes(new Set());
    } catch (e: any) {
      setErrorMsg(e?.message || 'Erro ao buscar clientes do GEMP.');
    } finally {
      setLoadingClientes(false);
    }
  };

  const handleImportSelectedClientes = async () => {
    if (!clientesData?.clientes || selectedClientCodes.size === 0) return;
    setImportingClientes(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      const selectedItems = (clientesData.clientes || [])
        .filter((c: any) => selectedClientCodes.has(c.gempCodigo))
        .map((c: any) => ({
          gempCodigo: c.gempCodigo,
          action: c.localClientId ? 'link_existing' : 'import_new',
          existingClientId: c.localClientId || null,
          importBoats: importClientBoats,
        }));

      const res = await fetch('/api/financeiro/gemp/clientes-import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          empresaKey: clientesEmpresaKey,
          items: selectedItems,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao importar clientes selecionados.');
      }
      setSuccessMsg(
        `Clientes processados: ${data.importedCount || 0} novos importados, ${data.linkedCount || 0} vinculados à empresa, ${data.boatsCreated || 0} embarcações criadas e ${data.txLinked || 0} lançamentos vinculados.`
      );
      setSelectedClientCodes(new Set());
      window.dispatchEvent(new CustomEvent('db_updated'));
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await Promise.all([handleFetchClientesPreview(), handleFetchPreview()]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao importar clientes selecionados.');
    } finally {
      setImportingClientes(false);
    }
  };

  const handleFetchConciliacao = async () => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setLoadingConciliacao(true);
    try {
      const res = await fetch('/api/financeiro/gemp/conciliacao', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && !data.error) {
        setConciliacaoData(data);
      }
    } catch (e) {
      console.error('Erro ao buscar fila de conciliação:', e);
    } finally {
      setLoadingConciliacao(false);
    }
  };

  // Carregar dados contábeis locais
  const loadLocalCatalogs = () => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;

    Promise.all([
      fetch('/api/financeiro/contas-bancarias', { headers: { Authorization: `Bearer ${token}` } }),
      fetch('/api/financeiro/planos-contas', { headers: { Authorization: `Bearer ${token}` } }),
      fetch('/api/financeiro/centros-custo', { headers: { Authorization: `Bearer ${token}` } }),
    ])
      .then(async ([rContas, rPlanos, rCentros]) => {
        if (rContas.ok) setContasBancarias(await rContas.json());
        if (rPlanos.ok) setPlanosContas(await rPlanos.json());
        if (rCentros.ok) setCentrosDeCusto(await rCentros.json());
      })
      .catch(console.error);
  };

  useEffect(() => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;

    loadLocalCatalogs();
    handleFetchStructurePreview();
    handleFetchConciliacao();
    handleFetchPreview();

    fetch('/api/financeiro/gemp/auto-sync', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && typeof d.autoSyncAtiva === 'boolean') setAutoSyncAtiva(d.autoSyncAtiva); })
      .catch(() => {});
  }, []);


  const handleToggleAutoSync = async () => {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setTogglingAutoSync(true);
    try {
      const nextVal = !autoSyncAtiva;
      const res = await fetch('/api/financeiro/gemp/auto-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ autoSyncAtiva: nextVal }),
      });
      if (res.ok) {
        const d = await res.json();
        setAutoSyncAtiva(Boolean(d.autoSyncAtiva));
        setSuccessMsg(d.autoSyncAtiva ? 'Sincronização automática ativada (a cada 15 min).' : 'Sincronização automática desativada. Agora as importações são 100% manuais.');
      }
    } catch (e) {
      console.error(e);
    } finally {
      setTogglingAutoSync(false);
    }
  };




  const handleFetchPreview = async (
    overrideEscopo?: 'abertos_e_quitados_corte' | 'apenas_abertos' | 'todo_historico'
  ) => {
    setLoadingPreview(true);
    setErrorMsg(null);

    try {
      const token = localStorage.getItem('admin_token');
      const params = new URLSearchParams();
      const targetEscopo = overrideEscopo || escopoQuery;
      if (overrideEscopo) setEscopoQuery(overrideEscopo);

      if (empresaQuery === 'MEXICANO') params.set('empresas', 'MEXICANO');
      else if (empresaQuery === 'VALE_ADMINISTRADORA') params.set('empresas', 'VALE_ADMINISTRADORA');
      else if (empresaQuery === 'MARINA') params.set('empresas', 'MARINA');
      else params.set('empresas', 'MEXICANO,VALE_ADMINISTRADORA,MARINA');

      if (tipoQuery === 'RECEITA') params.set('tipos', 'receita');
      else if (tipoQuery === 'DESPESA') params.set('tipos', 'despesa');
      else params.set('tipos', 'receita,despesa');

      params.set('escopo', targetEscopo);
      if (targetEscopo === 'abertos_e_quitados_corte' && dataCorteQuitados) {
        params.set('dataCorteQuitados', dataCorteQuitados);
      }

      const res = await fetch(`/api/financeiro/gemp/preview?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        await res.text();
        throw new Error(`O servidor respondeu com HTML em vez de JSON. Reinicie o backend ou verifique suas credenciais de administrador.`);
      }

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Erro ao consultar o banco Firebird do ERP GEMP.');
      }

      setPreviewData(data);

      const autoSelected = new Set<string>();
      (data.items || []).forEach((item: any) => {
        if (
          item.acaoSincronizacao === 'novo' ||
          item.acaoSincronizacao === 'atualizar' ||
          item.acaoSincronizacao === 'conciliar_gemp'
        ) {
          autoSelected.add(item.id);
        }
      });
      setSelectedIds(autoSelected);

      if (autoSelected.size === 0 && (data.items || []).length > 0) {
        setAcaoFilter('todos');
      } else {
        setAcaoFilter('pendentes');
      }
      return data;
    } catch (err: any) {
      setErrorMsg(err.message || 'Falha de conexão com o servidor Firebird.');
      return null;
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSyncEstrutura = async () => {
    setSyncingStructure(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/gemp/sync-estrutura', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao sincronizar cadastros estruturais do GEMP.');
      }
      setSuccessMsg(
        `Estrutura GEMP sincronizada: ${data.planosSincronizados} planos, ${data.contasSincronizadas} bancos, ${data.centrosSincronizados} centros de custo, ${data.fornecedoresSincronizados} fornecedores (${data.mapeamentosGravados} mapeamentos). Proteção Asaas: ${data.protectedTransactionsFixed || 0} títulos protegidos e ${data.gatewayFeesFixed || 0} taxas corrigidas.`
      );
      window.dispatchEvent(new CustomEvent('finance_updated'));
      loadLocalCatalogs();
      await Promise.all([handleFetchStructurePreview(), handleFetchConciliacao(), handleFetchPreview()]);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao sincronizar estrutura do GEMP.');
    } finally {
      setSyncingStructure(false);
    }
  };

  const handleReclassificarExistentes = async () => {
    setReclassifying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      setEmpresaQuery('TODAS');
      setTipoQuery('AMBOS');
      const params = new URLSearchParams({
        empresas: 'MEXICANO,VALE_ADMINISTRADORA,MARINA',
        tipos: 'receita,despesa',
        escopo: 'todo_historico',
      });
      const prevRes = await fetch(`/api/financeiro/gemp/preview?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const prevData = await prevRes.json();
      if (!prevRes.ok || prevData.error) {
        throw new Error(prevData.message || 'Falha ao carregar prévia completa do GEMP.');
      }
      setPreviewData(prevData);
      setEscopoQuery('todo_historico');

      // Seleciona títulos não protegidos que precisam de atualização/reclassificação ou conciliação,
      // além de títulos protegidos que ainda possuem descrição legada confusa para reparo de texto/categoria
      const toReclassify = (prevData.items || []).filter(
        (i: any) =>
          i.acaoSincronizacao === 'atualizar' ||
          i.acaoSincronizacao === 'conciliar_gemp' ||
          i.needsDescriptionRepair === true
      );

      if (toReclassify.length === 0) {
        setSuccessMsg('Nenhum título existente pendente de reclassificação ou conciliação no histórico GEMP.');
        return;
      }

      const impRes = await fetch('/api/financeiro/gemp/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: toReclassify,
          contaBancariaIdPadrao: contaBancariaIdPadrao || null,
          planoContasReceitaIdPadrao: planoContasReceitaIdPadrao || null,
          planoContasDespesaIdPadrao: planoContasDespesaIdPadrao || null,
          centroCustoIdPadrao: centroCustoIdPadrao || null,
        }),
      });
      const impData = await impRes.json();
      if (!impRes.ok || impData.error) {
        throw new Error(impData.message || 'Falha ao reclassificar lançamentos existentes.');
      }

      setSuccessMsg(
        `Reclassificação concluída: ${impData.insertedOrUpdated} lançamentos existentes atualizados com descrições padronizadas, categorias canônicas, Plano de Contas, Conta Bancária, Centro de Custo, Tipo de Documento e Status Negociado (pagamentos Asaas permaneceram protegidos).`
      );
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await Promise.all([handleFetchStructurePreview(), handleFetchConciliacao(), handleFetchPreview('todo_historico')]);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao reclassificar títulos existentes.');
    } finally {
      setReclassifying(false);
    }
  };

  const handleMarcarConciliado = async (item: any) => {
    const observacao = window.prompt(
      `Confirmar baixa/conciliação no GEMP para "${item.clienteNome || item.descricao}" (${formatBRL(item.valorPago || item.valor)})?\nOpcionalmente informe uma observação (ex: número da baixa no GEMP):`,
      item.gempCodRec ? `Baixa confirmada no GEMP (CODREC ${item.gempCodRec})` : 'Baixa confirmada no GEMP'
    );
    if (observacao === null) return;

    setReconcilingId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch(`/api/financeiro/gemp/conciliacao/${encodeURIComponent(item.id)}/marcar-conciliado`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ observacao }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao marcar título como conciliado.');
      }
      setSuccessMsg(`Título "${item.descricao}" marcado como conciliado com o GEMP.`);
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await Promise.all([handleFetchConciliacao(), handleFetchStructurePreview()]);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao marcar título como conciliado.');
    } finally {
      setReconcilingId(null);
    }
  };

  const handleVerificarNoGempAgora = async () => {
    await handleSyncDailyIncremental();
    await Promise.all([handleFetchConciliacao(), handleFetchStructurePreview()]);
  };

  const handleCopyGempBaixa = async (item: any) => {
    const resumo = [
      `EMPRESA: ${item.empresa}`,
      `CODREC GEMP: ${item.gempCodRec || item.id}`,
      `CLIENTE: ${item.clienteNome || 'N/I'} (${item.clienteCpf || 'S/DOC'})`,
      `VENCIMENTO: ${item.dataVencimento || '-'}`,
      `DATA PGTO ASAAS: ${item.dataPagamento || '-'}`,
      `ORIGINAL: ${formatBRL(item.valorOriginal)} | JUROS/MULTA: ${formatBRL((item.valorJuros || 0) + (item.valorMulta || 0))} | PAGO: ${formatBRL(item.valorPago || item.valor)}`,
      `TAXA ASAAS: ${formatBRL(item.taxaGateway || 0)} | LIQUIDO: ${formatBRL(item.valorLiquido ?? ((item.valorPago || item.valor) - (item.taxaGateway || 0)))}`,
      `ASAAS ID: ${item.asaasPaymentId || '-'}`,
    ].join(' | ');
    try {
      await navigator.clipboard.writeText(resumo);
      setSuccessMsg('Dados de pagamento copiados para lançar baixa no GEMP!');
    } catch {
      setErrorMsg('Não foi possível acessar a área de transferência.');
    }
  };

  const filteredClientes = useMemo(() => {
    const list = clientesData?.clientes || [];
    const q = clienteSearch.toLowerCase().trim();
    return list.filter((c: any) => {
      if (clienteFilter === 'com_taxa' && !c.temTaxaAdm) return false;
      if (clienteFilter === 'com_abertos' && !(c.titulosAbertos > 0)) return false;
      if (clienteFilter === 'com_embarcacao' && !(c.embarcacoesGemp?.length > 0)) return false;
      if (clienteFilter === 'existe_outra_empresa' && c.statusLocal !== 'existe_outra_empresa') return false;
      if (clienteFilter === 'novo' && c.statusLocal !== 'novo') return false;
      if (clienteFilter === 'ja_vinculado' && c.statusLocal !== 'ja_vinculado') return false;

      if (q) {
        const embs = (c.embarcacoesGemp || []).map((e: any) => `${e.nome} ${e.modelo} ${e.inscricao}`).join(' ');
        const hay = `${c.nome} ${c.cpfCnpj} ${c.telefone} ${c.email} ${c.gempCodigo} ${embs}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clientesData, clienteSearch, clienteFilter]);

  const allFilteredClientesSelected = useMemo(() => {
    if (filteredClientes.length === 0) return false;
    return filteredClientes.every((c: any) => selectedClientCodes.has(c.gempCodigo));
  }, [filteredClientes, selectedClientCodes]);

  const toggleSelectAllClientes = () => {
    const next = new Set(selectedClientCodes);
    if (allFilteredClientesSelected) {
      filteredClientes.forEach((c: any) => next.delete(c.gempCodigo));
    } else {
      filteredClientes.forEach((c: any) => next.add(c.gempCodigo));
    }
    setSelectedClientCodes(next);
  };

  const toggleSelectCliente = (gempCodigo: number) => {
    const next = new Set(selectedClientCodes);
    if (next.has(gempCodigo)) next.delete(gempCodigo);
    else next.add(gempCodigo);
    setSelectedClientCodes(next);
  };

  const availableCategorias = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of previewData?.items || []) {
      const cat = (item.categoria || 'Sem Categoria').trim();
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value.localeCompare(b.value, 'pt-BR'));
  }, [previewData]);

  const availableTiposDoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of previewData?.items || []) {
      const doc = (item.tipoDocumento || 'Sem Tipo').trim();
      map.set(doc, (map.get(doc) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value.localeCompare(b.value, 'pt-BR'));
  }, [previewData]);

  const availableClientes = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number; linked: boolean }>();
    for (const item of previewData?.items || []) {
      if (item.tipo !== 'receita') continue;
      const key = item.clienteId || item.gempFavorecidoNome || '';
      if (!key) continue;
      const label = item.clienteNomeLocal || item.gempFavorecidoNome || 'Cliente sem nome';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label, count: 1, linked: Boolean(item.clienteId) });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [previewData]);

  const filteredItems = useMemo(() => {
    if (!previewData?.items) return [];
    const q = searchTerm.toLowerCase().trim();

    return previewData.items.filter((item: any) => {
      if (acaoFilter === 'pendentes') {
        if (
          item.acaoSincronizacao !== 'novo' &&
          item.acaoSincronizacao !== 'atualizar' &&
          item.acaoSincronizacao !== 'conciliar_gemp'
        ) {
          return false;
        }
      } else if (acaoFilter !== 'todos' && item.acaoSincronizacao !== acaoFilter) {
        return false;
      }

      if (empresaLocalFilter !== 'todas' && item.origemEmpresa !== empresaLocalFilter) return false;
      if (tipoLocalFilter !== 'todos' && item.tipo !== tipoLocalFilter) return false;

      if (situacaoFilter === 'aberto' && (item.status === 'pago' || item.status === 'negociado')) return false;
      if (situacaoFilter === 'pago' && item.status !== 'pago') return false;
      if (situacaoFilter === 'negociado' && item.status !== 'negociado') return false;

      if (vinculoFilter === 'apenas_clientes' && item.tipo !== 'receita') return false;
      if (vinculoFilter === 'clientes_vinculados' && !(item.tipo === 'receita' && item.clienteId)) return false;
      if (vinculoFilter === 'clientes_sem_vinculo' && !(item.tipo === 'receita' && !item.clienteId)) return false;
      if (vinculoFilter === 'com_embarcacao' && !(item.embarcacaoId || item.gempEmbarcacaoVaga)) return false;
      if (vinculoFilter === 'apenas_fornecedores' && item.tipo !== 'despesa') return false;

      if (categoriaFilter !== 'todas' && (item.categoria || 'Sem Categoria').trim() !== categoriaFilter) return false;
      if (tipoDocFilter !== 'todos' && (item.tipoDocumento || 'Sem Tipo').trim() !== tipoDocFilter) return false;
      if (clienteLocalFilter !== 'todos') {
        const cliKey = item.clienteId || item.gempFavorecidoNome || '';
        if (item.tipo !== 'receita' || cliKey !== clienteLocalFilter) return false;
      }

      if (q) {
        const hay = `${item.gempFavorecidoNome} ${item.gempFavorecidoDoc} ${item.clienteNomeLocal || ''} ${
          item.fornecedorNomeLocal || ''
        } ${item.descricao} ${item.gempDescricaoOriginal || ''} ${item.documento} ${item.gempId ?? ''} ${
          item.id || ''
        } ${item.embarcacaoNomeLocal || ''} ${item.gempEmbarcacaoVaga || ''} ${item.gempServicosItens || ''} ${
          item.categoria || ''
        } ${item.tipoDocumento || ''} ${item.planoContasCodigoLocal || ''} ${item.planoContasNomeLocal || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    previewData,
    searchTerm,
    acaoFilter,
    empresaLocalFilter,
    tipoLocalFilter,
    situacaoFilter,
    vinculoFilter,
    categoriaFilter,
    tipoDocFilter,
    clienteLocalFilter,
  ]);

  const selectableFilteredItems = useMemo(
    () => filteredItems.filter((item: any) => item.acaoSincronizacao !== 'protegido_asaas'),
    [filteredItems]
  );

  const selectedInFilteredCount = useMemo(
    () => filteredItems.filter((item: any) => selectedIds.has(item.id)).length,
    [filteredItems, selectedIds]
  );

  const hasActiveLocalFilters = Boolean(
    searchTerm.trim() ||
      acaoFilter !== 'pendentes' ||
      empresaLocalFilter !== 'todas' ||
      tipoLocalFilter !== 'todos' ||
      situacaoFilter !== 'todos' ||
      vinculoFilter !== 'todos' ||
      categoriaFilter !== 'todas' ||
      tipoDocFilter !== 'todos' ||
      clienteLocalFilter !== 'todos'
  );

  const handleResetLocalFilters = () => {
    setSearchTerm('');
    setAcaoFilter('pendentes');
    setEmpresaLocalFilter('todas');
    setTipoLocalFilter('todos');
    setSituacaoFilter('todos');
    setVinculoFilter('todos');
    setCategoriaFilter('todas');
    setTipoDocFilter('todos');
    setClienteLocalFilter('todos');
  };

  const handleSelectOnlyFiltered = () => {
    const next = new Set<string>();
    selectableFilteredItems.forEach((i: any) => next.add(i.id));
    setSelectedIds(next);
  };

  const pendingClientTitlesFromView = useMemo(() => {
    if (!previewData?.items) return [];
    const baseList = hasActiveLocalFilters ? filteredItems : previewData.items;
    return baseList.filter(
      (item: any) =>
        item.tipo === 'receita' &&
        (item.acaoSincronizacao === 'novo' ||
          item.acaoSincronizacao === 'atualizar' ||
          item.acaoSincronizacao === 'conciliar_gemp')
    );
  }, [previewData, filteredItems, hasActiveLocalFilters]);

  const allFilteredSelected = useMemo(() => {
    if (selectableFilteredItems.length === 0) return false;
    return selectableFilteredItems.every((item: any) => selectedIds.has(item.id));
  }, [selectableFilteredItems, selectedIds]);

  const toggleSelectAllFiltered = () => {
    const next = new Set(selectedIds);
    if (allFilteredSelected) {
      selectableFilteredItems.forEach((i: any) => next.delete(i.id));
    } else {
      selectableFilteredItems.forEach((i: any) => next.add(i.id));
    }
    setSelectedIds(next);
  };

  const toggleSelectItem = (item: any) => {
    if (item.acaoSincronizacao === 'protegido_asaas') return;
    const next = new Set(selectedIds);
    if (next.has(item.id)) next.delete(item.id);
    else next.add(item.id);
    setSelectedIds(next);
  };

  const handleConfirmImport = async () => {
    if (!previewData?.items || selectedIds.size === 0) return;
    setImporting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const itemsToImport = previewData.items.filter((i: any) => selectedIds.has(i.id));
      const token = localStorage.getItem('admin_token');

      const res = await fetch('/api/financeiro/gemp/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: itemsToImport,
          contaBancariaIdPadrao: contaBancariaIdPadrao || null,
          planoContasReceitaIdPadrao: planoContasReceitaIdPadrao || null,
          planoContasDespesaIdPadrao: planoContasDespesaIdPadrao || null,
          centroCustoIdPadrao: centroCustoIdPadrao || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao gravar lançamentos importados.');
      }

      setSuccessMsg(
        `Migração realizada com sucesso: ${data.insertedOrUpdated} lançamentos sincronizados e ${data.affectedClients} clientes atualizados!`
      );
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await handleFetchPreview();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro durante a importação.');
    } finally {
      setImporting(false);
    }
  };

  const handleSyncDailyIncremental = async () => {
    setSyncingDaily(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/gemp/sync-incremental', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao sincronizar com o ERP GEMP.');
      }

      const syncErrors = Array.isArray(data.errors) ? data.errors : [];
      if (syncErrors.length > 0) {
        const formattedErrors = syncErrors
          .map((e: any) =>
            typeof e === 'string'
              ? e
              : `${e.empresa || 'GEMP'}${e.tipo ? ` (${e.tipo})` : ''}: ${e.message || String(e)}`
          )
          .join(' | ');
        setErrorMsg(`Erros durante a sincronização com o GEMP: ${formattedErrors}`);
      }

      if (data.insertedOrUpdated > 0) {
        setSuccessMsg(
          `Sincronização concluída: ${data.novos} novos títulos adicionados e ${data.atualizados} títulos atualizados/baixados com sucesso!`
        );
      } else if (syncErrors.length === 0) {
        setSuccessMsg('Tudo atualizado! Nenhum novo lançamento ou alteração pendente no ERP GEMP.');
      }

      window.dispatchEvent(new CustomEvent('finance_updated'));
      await handleFetchPreview();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro durante a sincronização incremental.');
    } finally {
      setSyncingDaily(false);
    }
  };

  const handleSyncClientesOnly = async () => {
    setSyncingClientsOnly(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/gemp/sync-incremental', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          apenasClientes: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao sincronizar títulos de clientes do ERP GEMP.');
      }

      const syncErrors = Array.isArray(data.errors) ? data.errors : [];
      if (syncErrors.length > 0) {
        const formattedErrors = syncErrors
          .map((e: any) =>
            typeof e === 'string'
              ? e
              : `${e.empresa || 'GEMP'}${e.tipo ? ` (${e.tipo})` : ''}: ${e.message || String(e)}`
          )
          .join(' | ');
        setErrorMsg(`Erros durante a sincronização de clientes: ${formattedErrors}`);
      }

      if (data.insertedOrUpdated > 0) {
        setSuccessMsg(
          `Títulos de clientes atualizados: ${data.novos} novos e ${data.atualizados} atualizados/baixados (${data.affectedClients} clientes afetados). Despesas e fornecedores não foram alterados.`
        );
      } else if (syncErrors.length === 0) {
        setSuccessMsg('Títulos de clientes já estão 100% atualizados nos últimos 90 dias + abertos!');
      }

      window.dispatchEvent(new CustomEvent('finance_updated'));
      await handleFetchPreview();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao sincronizar títulos de clientes.');
    } finally {
      setSyncingClientsOnly(false);
    }
  };

  const handleUpdateClientTitlesOnly = async () => {
    if (pendingClientTitlesFromView.length === 0) {
      setSuccessMsg('Nenhum título de cliente pendente de importação ou atualização nos filtros atuais.');
      return;
    }

    const escopoTexto = hasActiveLocalFilters
      ? 'nos filtros aplicados atualmente'
      : 'na pré-visualização carregada';

    if (
      !window.confirm(
        `Deseja atualizar/importar APENAS os ${pendingClientTitlesFromView.length} títulos de clientes encontrados ${escopoTexto}? Despesas e fornecedores não serão alterados.`
      )
    ) {
      return;
    }

    setImporting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/gemp/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: pendingClientTitlesFromView,
          contaBancariaIdPadrao: contaBancariaIdPadrao || null,
          planoContasReceitaIdPadrao: planoContasReceitaIdPadrao || null,
          planoContasDespesaIdPadrao: planoContasDespesaIdPadrao || null,
          centroCustoIdPadrao: centroCustoIdPadrao || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao atualizar títulos de clientes.');
      }

      setSuccessMsg(
        `Apenas títulos de clientes atualizados: ${data.insertedOrUpdated} lançamento(s) sincronizado(s) e ${data.affectedClients} cliente(s) atualizado(s)!`
      );
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await handleFetchPreview();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao atualizar títulos de clientes.');
    } finally {
      setImporting(false);
    }
  };

  const handleInspectClientTitles = (client: any) => {
    setActiveTab('titulos');
    setVinculoFilter('apenas_clientes');
    setTipoLocalFilter('receita');
    setAcaoFilter('todos');
    if (client?.localClientId) {
      setClienteLocalFilter(client.localClientId);
      setSearchTerm('');
    } else if (client?.nome) {
      setClienteLocalFilter('todos');
      setSearchTerm(client.nome);
    }
  };

  const handleClearImported = async (target: 'TODOS' | 'MEXICANO' | 'VALE_ADMINISTRADORA' | 'MARINA') => {
    const label =
      target === 'MEXICANO'
        ? 'da Mexicano Lanchas'
        : target === 'VALE_ADMINISTRADORA'
        ? 'da Vale Administradora'
        : target === 'MARINA'
        ? 'da Marina Velho Chico'
        : 'de todas as empresas';

    if (
      !window.confirm(
        `Deseja realmente remover os lançamentos migrados do GEMP ${label}? Apenas registros importados serão removidos, sem alterar o Firebird original nem lançamentos manuais.`
      )
    ) {
      return;
    }

    setClearing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/gemp/clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ origemEmpresa: target }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao limpar lançamentos migrados.');
      }
      setSuccessMsg(`${data.deletedCount} lançamentos migrados do GEMP foram removidos com sucesso.`);
      window.dispatchEvent(new CustomEvent('finance_updated'));
      await handleFetchPreview();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao limpar lançamentos.');
    } finally {
      setClearing(false);
    }
  };

  const formatBRL = (val: number) =>
    `R$ ${(Number(val) || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const importedStats = previewData?.summary?.alreadyImportedStats || {
    totalImported: 0,
    mexicanoRec: 0,
    mexicanoPag: 0,
    valeRec: 0,
    valePag: 0,
    marinaRec: 0,
    marinaPag: 0,
  };

  return (
    <div className="w-full space-y-6 pb-12">
      {/* 1. Header Minimalista & Executivo */}
      <div className="bg-white rounded-2xl border border-stone-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-stone-900 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Database className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-stone-900 tracking-tight">
                Migração Financeira ERP GEMP
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5" /> Read-Only
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-1">
              Conexão com Firebird 5.0 (<code className="text-stone-700 font-mono">200.150.193.41:3050</code>) • Vínculo automático de Clientes, Embarcações e Fornecedores
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-start md:self-center flex-wrap">
          <button
            type="button"
            disabled={togglingAutoSync}
            onClick={handleToggleAutoSync}
            className={`h-9 px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              autoSyncAtiva
                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
            }`}
            title="Controla se o sistema importa atualizações do GEMP automaticamente em segundo plano"
          >
            <span className={`w-2 h-2 rounded-full ${autoSyncAtiva ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
            <span>{autoSyncAtiva ? 'Auto-Sync: ATIVO (15m)' : 'Auto-Sync: DESATIVADO (Manual)'}</span>
          </button>
          <button
            type="button"
            disabled={syncingDaily || syncingClientsOnly}
            onClick={handleSyncDailyIncremental}
            className="h-9 px-3.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
            title="Verifica títulos novos e atualizações/baixas dos últimos 90 dias em 1 clique"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingDaily ? 'animate-spin' : ''}`} />
            <span>{syncingDaily ? 'Sincronizando...' : 'Sincronizar Agora'}</span>
          </button>

          <button
            type="button"
            disabled={syncingClientsOnly || syncingDaily}
            onClick={handleSyncClientesOnly}
            className="h-9 px-3.5 rounded-xl border border-cyan-200 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            title="Atualiza apenas títulos a receber de clientes (últimos 90 dias + abertos), sem mexer em despesas ou fornecedores"
          >
            <Users className={`w-3.5 h-3.5 ${syncingClientsOnly ? 'animate-pulse' : ''}`} />
            <span>{syncingClientsOnly ? 'Atualizando Clientes...' : 'Só Títulos de Clientes'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSchemaAudit(!showSchemaAudit)}
            className="h-9 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <FileCode2 className="w-4 h-4 text-stone-500" />
            <span>{showSchemaAudit ? 'Ocultar De → Para' : 'Mapeamento de Campos'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowConfigDrawer(!showConfigDrawer)}
            className="h-9 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 text-stone-500" />
            <span>Padrões Contábeis</span>
          </button>

          {importedStats.totalImported > 0 && (
            <button
              type="button"
              disabled={clearing}
              onClick={() => handleClearImported('TODOS')}
              className="h-9 px-3.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Remove do banco os registros que vieram da integração GEMP"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar ({importedStats.totalImported})</span>
            </button>
          )}
        </div>
      </div>

      {/* Drawer / Card Retrátil de Padrões Contábeis (Fallback) */}
      {showConfigDrawer && (
        <div className="bg-stone-50 border border-stone-200 rounded-2xl p-5 animate-fade-in space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200/80 pb-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900">Configuração de Vínculos Contábeis Padrão (Opcional)</h3>
              <p className="text-xs text-stone-500">
                Se um lançamento no GEMP não tiver plano de contas ou conta bancária identificados, estes valores serão atribuídos automaticamente.
              </p>
            </div>
            <button
              onClick={() => setShowConfigDrawer(false)}
              className="text-stone-400 hover:text-stone-700 text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1.5">Plano de Receita Padrão</label>
              <select
                value={planoContasReceitaIdPadrao}
                onChange={(e) => setPlanoContasReceitaIdPadrao(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
              >
                <option value="">Automático por Categoria</option>
                {planosContas
                  .filter((p) => p.tipo === 'receita')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.descricao} ({p.empresa})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1.5">Plano de Despesa Padrão</label>
              <select
                value={planoContasDespesaIdPadrao}
                onChange={(e) => setPlanoContasDespesaIdPadrao(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
              >
                <option value="">Automático por Categoria</option>
                {planosContas
                  .filter((p) => p.tipo === 'despesa')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.descricao} ({p.empresa})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1.5">Conta Bancária Padrão</label>
              <select
                value={contaBancariaIdPadrao}
                onChange={(e) => setContaBancariaIdPadrao(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
              >
                <option value="">Automático por Empresa</option>
                {contasBancarias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome} ({c.empresa})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1.5">Centro de Custo Padrão</label>
              <select
                value={centroCustoIdPadrao}
                onChange={(e) => setCentroCustoIdPadrao(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
              >
                <option value="">Automático por Categoria</option>
                {centrosDeCusto.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.nome} ({cc.empresa})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Mapeamento de Campos (Auditoria De -> Para) */}
      {showSchemaAudit && (
        <div className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-xs space-y-4 animate-fade-in">
          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900">
                Auditoria de Campos: ERP GEMP (Firebird) → TransacoesFinanceiras (MySQL)
              </h3>
              <p className="text-xs text-stone-500">
                Cada registro migrado alimenta com fidelidade todas as 23 colunas da nossa modelagem financeira.
              </p>
            </div>
            <button
              onClick={() => setShowSchemaAudit(false)}
              className="text-stone-400 hover:text-stone-700 text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              {
                col: 'id (PK)',
                src: 'RECEBER.CODREC / PAGAR.CODPAG',
                desc: 'ID único idempotente (ex: gemp_rec_mex_4751) evitando duplicações.',
              },
              {
                col: 'empresa & origem_empresa',
                src: 'VTDADOS.FDB / VTDADOS2.FDB',
                desc: 'Mexicano ou Vale Administradora para visão consolidada e relatórios filtrados.',
              },
              {
                col: 'tipo & status',
                src: "RECEBER/PAGAR + SIT ('A', 'Q')",
                desc: 'RECEITA ou DESPESA; status quitado (pago), atrasado (vencido) ou em aberto.',
              },
              {
                col: 'valor & valorPago',
                src: 'VALOR / VALORPAG',
                desc: 'Conversão precisa com dupla precisão decimal, preservando ambos.',
              },
              {
                col: 'Datas (Venc., Pagto, Emissão)',
                src: 'DATAVENC, DTPAG, DATAEMIS',
                desc: 'Preserva data de emissão original em createdAt e data de pagamento quando quitado.',
              },
              {
                col: 'clienteId & fornecedorId',
                src: 'CLIENTE.CPFCNPJ / FORNECEDOR.CNPJ',
                desc: 'Cruza por CPF/CNPJ (apenas dígitos) ou Razão Social com nosso cadastro existente.',
              },
              {
                col: 'embarcacaoId',
                src: 'EMBARCACAO.NOME_EMBARCACAO',
                desc: 'Vincula à lancha/jet correspondente no cadastro de embarcações.',
              },
              {
                col: 'planoContasId & centroCustoId',
                src: 'CODPLANO / Itens e Serviços',
                desc: 'Identifica categoria (Combustível, Venda de Cota, Mensalidade) e centro de custo.',
              },
              {
                col: 'Parcelas & Metadados',
                src: 'PRC, BL_OBS, DOC',
                desc: 'Número e total de parcelas, grupo de parcelamento e metadados JSON completos.',
              },
            ].map((field, i) => (
              <div key={i} className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/70 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-xs text-stone-900">{field.col}</span>
                  <span className="text-[10px] uppercase font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                    Firebird
                  </span>
                </div>
                <div className="text-xs text-stone-700 font-medium">{field.src}</div>
                <div className="text-[11px] text-stone-500 leading-relaxed">{field.desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Abas do Módulo GEMP */}
      <div className="bg-white rounded-2xl border border-stone-200/80 p-1.5 shadow-xs flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('estrutura')}
          className={`flex-1 min-w-[200px] h-10 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'estrutura'
              ? 'bg-stone-900 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>1. Estrutura & Cadastros GEMP</span>
          {structureData?.local?.mapCount > 0 && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeTab === 'estrutura' ? 'bg-amber-400 text-stone-950' : 'bg-stone-200 text-stone-700'
            }`}>
              {structureData.local.mapCount} mapas
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('clientes');
            if (!clientesData) handleFetchClientesPreview();
          }}
          className={`flex-1 min-w-[180px] h-10 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'clientes'
              ? 'bg-stone-900 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>2. Clientes GEMP (Seletivo)</span>
          {clientesData?.summary && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeTab === 'clientes' ? 'bg-amber-400 text-stone-950' : 'bg-stone-200 text-stone-700'
            }`}>
              {clientesData.summary.total}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('titulos')}
          className={`flex-1 min-w-[180px] h-10 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'titulos'
              ? 'bg-stone-900 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>3. Títulos (Receber & Pagar)</span>
          {previewData?.summary && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeTab === 'titulos' ? 'bg-amber-400 text-stone-950' : 'bg-stone-200 text-stone-700'
            }`}>
              {previewData.summary.total}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('conciliacao');
            handleFetchConciliacao();
          }}
          className={`flex-1 min-w-[200px] h-10 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeTab === 'conciliacao'
              ? 'bg-stone-900 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>4. Conciliação Asaas ↔ GEMP</span>
          {(conciliacaoData?.summary?.pendentes > 0 || conciliacaoData?.summary?.divergentes > 0 || structureData?.local?.conciliacaoPendentes > 0) && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
              {(conciliacaoData?.summary
                ? (conciliacaoData.summary.pendentes || 0) + (conciliacaoData.summary.divergentes || 0)
                : structureData?.local?.conciliacaoPendentes) || 0}
            </span>
          )}
        </button>
      </div>

      {/* Feedback Global */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2 animate-fade-in">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2 animate-fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-500 hover:text-emerald-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {previewData?.errors?.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 animate-fade-in">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              Algumas consultas no Firebird retornaram erro parcial na pré-visualização:
            </div>
            {previewData.errors.map((e: any, idx: number) => (
              <div key={idx}>
                <strong>{e.empresa}{e.tipo ? ` (${e.tipo})` : ''}:</strong> {e.message || String(e)}
              </div>
            ))}
          </div>
        </div>
      )}

      {structureData?.errors?.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 animate-fade-in">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              Falha ao consultar cadastros estruturais no Firebird:
            </div>
            {structureData.errors.map((errItem: any, idx: number) => (
              <div key={idx}>
                {typeof errItem === 'string' ? errItem : errItem?.message || JSON.stringify(errItem)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ABA 1: ESTRUTURA & CADASTROS GEMP */}
      {activeTab === 'estrutura' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-amber-600" />
                Espelho Estrutural do ERP GEMP (Firebird → Web)
              </h2>
              <p className="text-xs text-stone-500 mt-1">
                Sincroniza em modo somente-leitura o Plano de Contas hierárquico (3 níveis), Contas Bancárias/Caixas, Centros de Custo e Fornecedores das bases Mexicano, Vale Administradora e Marina Velho Chico, mantendo isolamento Asaas por empresa.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleFetchStructurePreview}
                disabled={loadingStructure}
                className="h-9 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStructure ? 'animate-spin' : ''}`} />
                <span>Atualizar Diagnóstico</span>
              </button>

              <button
                type="button"
                onClick={handleSyncEstrutura}
                disabled={syncingStructure}
                className="h-9 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <Wrench className={`w-3.5 h-3.5 ${syncingStructure ? 'animate-spin' : ''}`} />
                <span>{syncingStructure ? 'Sincronizando...' : 'Sincronizar Cadastros + Proteger Asaas'}</span>
              </button>

              <button
                type="button"
                onClick={handleReclassificarExistentes}
                disabled={reclassifying}
                className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <ArrowDownToLine className={`w-3.5 h-3.5 ${reclassifying ? 'animate-bounce' : ''}`} />
                <span>{reclassifying ? 'Reclassificando...' : 'Reclassificar Títulos Existentes'}</span>
              </button>
            </div>
          </div>

          {/* Cards Comparativos Firebird vs MySQL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">Plano de Contas</span>
                <FolderTree className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold text-stone-900">
                {structureData?.local?.planosCount ?? 0}
                <span className="text-xs font-medium text-stone-400 ml-1.5">locais ({structureData?.local?.planosGempCount ?? 0} GEMP)</span>
              </div>
              <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-100 flex flex-wrap justify-between gap-1">
                <span>Mex: {structureData?.firebird?.MEXICANO?.planos ?? '—'}</span>
                <span>Vale: {structureData?.firebird?.VALE_ADMINISTRADORA?.planos ?? '—'}</span>
                <span className="text-cyan-700 font-semibold">Marina: {structureData?.firebird?.MARINA?.planos ?? '—'}</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">Bancos & Caixas</span>
                <Landmark className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-bold text-stone-900">
                {structureData?.local?.contasCount ?? 0}
                <span className="text-xs font-medium text-stone-400 ml-1.5">locais ({structureData?.local?.contasGempCount ?? 0} GEMP)</span>
              </div>
              <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-100 flex flex-wrap justify-between gap-1">
                <span>Mex: {structureData?.firebird?.MEXICANO?.bancos ?? '—'}</span>
                <span>Vale: {structureData?.firebird?.VALE_ADMINISTRADORA?.bancos ?? '—'}</span>
                <span className="text-cyan-700 font-semibold">Marina: {structureData?.firebird?.MARINA?.bancos ?? '—'}</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">Centros de Custo</span>
                <Building2 className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-stone-900">
                {structureData?.local?.centrosCount ?? 0}
                <span className="text-xs font-medium text-stone-400 ml-1.5">locais ({structureData?.local?.centrosGempCount ?? 0} GEMP)</span>
              </div>
              <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-100 flex flex-wrap justify-between gap-1">
                <span>Mex: {structureData?.firebird?.MEXICANO?.centros ?? '—'}</span>
                <span>Vale: {structureData?.firebird?.VALE_ADMINISTRADORA?.centros ?? '—'}</span>
                <span className="text-cyan-700 font-semibold">Marina: {structureData?.firebird?.MARINA?.centros ?? '—'}</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">Fornecedores & Asaas</span>
                <Users className="w-4 h-4 text-purple-600" />
              </div>
              <div className="text-2xl font-bold text-stone-900">
                {structureData?.local?.fornecedoresCount ?? 0}
                <span className="text-xs font-medium text-stone-400 ml-1.5">fornec. ({structureData?.local?.fornecedoresGempCount ?? 0} GEMP)</span>
              </div>
              <div className="text-[11px] text-stone-500 pt-1 border-t border-stone-100 flex justify-between">
                <span className="text-emerald-700 font-semibold">Protegidos Asaas: {structureData?.local?.protectedAsaasCount ?? 0}</span>
                <span className="text-amber-700 font-semibold">Fila GEMP: {structureData?.local?.conciliacaoPendentes ?? 0}</span>
              </div>
            </div>
          </div>

          {/* Tabela de Bancos / Caixas detectados nas duas bases Firebird */}
          {structureData?.amostraBancos && (
            <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs overflow-hidden">
              <div className="p-4 border-b border-stone-200/80 bg-stone-50/60 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                    Contas Bancárias & Caixas Mapeados do GEMP (Firebird)
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Ao sincronizar, configurações de Wallet Asaas e saldo inicial já cadastrados localmente são preservados.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-stone-500">
                  Mapeamentos gravados: {structureData.local?.mapCount ?? 0}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold text-stone-500 uppercase">
                      <th className="py-2.5 px-4">Base Firebird</th>
                      <th className="py-2.5 px-3">CODBANCO</th>
                      <th className="py-2.5 px-3">Nome / Banco</th>
                      <th className="py-2.5 px-3">Agência / Conta</th>
                      <th className="py-2.5 px-3">Titular</th>
                      <th className="py-2.5 px-4">Empresa Local Inferida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {[
                      ...(structureData.amostraBancos.MEXICANO || []).map((b: any) => ({ ...b, base: 'MEXICANO' })),
                      ...(structureData.amostraBancos.VALE_ADMINISTRADORA || []).map((b: any) => ({ ...b, base: 'VALE_ADMINISTRADORA' })),
                      ...(structureData.amostraBancos.MARINA || []).map((b: any) => ({ ...b, base: 'MARINA' })),
                    ].map((b: any, idx: number) => (
                      <tr key={`${b.base}_${b.codigo}_${idx}`} className="hover:bg-stone-50/70">
                        <td className="py-2.5 px-4">
                          <span className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                            b.base === 'MARINA' ? 'bg-cyan-50 text-cyan-800 border border-cyan-200' : 'bg-stone-100 text-stone-700'
                          }`}>
                            {b.base === 'MEXICANO' ? 'Mexicano' : b.base === 'MARINA' ? 'Marina Velho Chico' : 'Vale Adm.'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-stone-700">#{b.codigo}</td>
                        <td className="py-2.5 px-3 font-semibold text-stone-900">{b.banco}</td>
                        <td className="py-2.5 px-3 text-stone-600 font-mono text-[11px]">
                          {b.agencia || '—'} / {b.conta || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-stone-600">{b.titular || '—'}</td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            {b.empresaInferida}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ABA CLIENTES GEMP (IMPORTAÇÃO SELETIVA) */}
      {activeTab === 'clientes' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-cyan-600" />
                  Importação Seletiva de Clientes do ERP GEMP
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Escolha exatamente quais clientes da Marina (ou de outra base) deseja importar para o sistema ou vincular a um cadastro já existente na Vale Administradora (clientes de ambas empresas).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={clientesEmpresaKey}
                  onChange={(e) => {
                    const nextEmp = e.target.value as 'MARINA' | 'VALE_ADMINISTRADORA' | 'MEXICANO';
                    setClientesEmpresaKey(nextEmp);
                    handleFetchClientesPreview(nextEmp);
                  }}
                  className="h-9 px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-800"
                >
                  <option value="MARINA">Marina Velho Chico (VTDADOS1.FDB)</option>
                  <option value="VALE_ADMINISTRADORA">Vale Administradora (VTDADOS2.FDB)</option>
                  <option value="MEXICANO">Mexicano Lanchas (VTDADOS.FDB)</option>
                </select>

                <button
                  type="button"
                  onClick={() => handleFetchClientesPreview()}
                  disabled={loadingClientes}
                  className="h-9 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingClientes ? 'animate-spin' : ''}`} />
                  <span>{loadingClientes ? 'Consultando...' : 'Atualizar Lista'}</span>
                </button>
              </div>
            </div>

            {clientesData?.summary && (
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'com_taxa', label: 'Com Taxa Adm.', count: clientesData.summary.comTaxaAdm },
                  { id: 'com_abertos', label: 'Com Títulos em Aberto', count: clientesData.summary.comAbertos },
                  { id: 'com_embarcacao', label: 'Com Embarcação', count: clientesData.summary.comEmbarcacao },
                  { id: 'existe_outra_empresa', label: 'Já na Vale (Vincular Ambas)', count: clientesData.summary.existeOutraEmpresa },
                  { id: 'novo', label: 'Novos', count: clientesData.summary.novos },
                  { id: 'ja_vinculado', label: 'Já Vinculados', count: clientesData.summary.jaVinculados },
                  { id: 'todos', label: 'Todos', count: clientesData.summary.total },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setClienteFilter(chip.id as any)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      clienteFilter === chip.id
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      clienteFilter === chip.id ? 'bg-amber-400 text-stone-950' : 'bg-white text-stone-600'
                    }`}>
                      {chip.count ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-stone-200/80 bg-stone-50/50 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <div className="relative min-w-[220px] flex-1 max-w-md">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={clienteSearch}
                    onChange={(e) => setClienteSearch(e.target.value)}
                    placeholder="Buscar por nome, CPF/CNPJ, telefone ou embarcação..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-stone-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={importClientBoats}
                    onChange={(e) => setImportClientBoats(e.target.checked)}
                    className="rounded border-stone-300 text-stone-900 focus:ring-0 cursor-pointer"
                  />
                  <span>Importar/vincular embarcações do GEMP junto</span>
                </label>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs text-stone-500">
                  Marcados: <strong className="text-stone-900">{selectedClientCodes.size}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleImportSelectedClientes}
                  disabled={importingClientes || selectedClientCodes.size === 0}
                  className="h-9 px-4 rounded-xl bg-mx-ink hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  <span>
                    {importingClientes ? 'Importando...' : `Importar / Vincular (${selectedClientCodes.size})`}
                  </span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-stone-200/80 bg-stone-50 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    <th className="py-3 px-4 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredClientesSelected}
                        onChange={toggleSelectAllClientes}
                        className="rounded border-stone-300 text-stone-900 focus:ring-0 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3">Cliente (GEMP)</th>
                    <th className="py-3 px-3">Contato</th>
                    <th className="py-3 px-3">Embarcações no GEMP</th>
                    <th className="py-3 px-3 text-right">Financeiro GEMP</th>
                    <th className="py-3 px-4 text-center">Situação no Sistema</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredClientes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-xs text-stone-400">
                        {loadingClientes ? 'Consultando clientes no Firebird...' : 'Nenhum cliente encontrado neste filtro.'}
                      </td>
                    </tr>
                  ) : (
                    filteredClientes.map((c: any) => {
                      const isChecked = selectedClientCodes.has(c.gempCodigo);
                      return (
                        <tr key={c.gempCodigo} className={`hover:bg-stone-50/70 ${isChecked ? 'bg-amber-50/20' : ''}`}>
                          <td className="py-3 px-4 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectCliente(c.gempCodigo)}
                              className="rounded border-stone-300 text-stone-900 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-stone-900 flex items-center gap-1.5">
                              <span>{c.nome}</span>
                              {c.temTaxaAdm && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-800 border border-cyan-200 text-[9px] font-bold uppercase">
                                  Taxa Adm.
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-stone-500 font-mono">
                              Cód #{c.gempCodigo} • {c.cpfCnpj || 'Sem CPF/CNPJ'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] text-stone-600">
                            <div>{c.telefone || '—'}</div>
                            <div className="text-stone-400 truncate max-w-[180px]">{c.email || '—'}</div>
                          </td>
                          <td className="py-3 px-3">
                            {c.embarcacoesGemp && c.embarcacoesGemp.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {c.embarcacoesGemp.map((eb: any) => (
                                  <span
                                    key={eb.gempCodigo}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200 text-[10px] font-medium"
                                    title={`Modelo: ${eb.modelo || '-'} | Inscrição: ${eb.inscricao || '-'}`}
                                  >
                                    <span>{eb.nome}</span>
                                    {eb.modelo ? <span className="text-stone-400">({eb.modelo})</span> : null}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-stone-400 text-[11px]">Sem embarcação no GEMP</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            <div className="font-semibold text-stone-800">
                              {c.titulosAbertos > 0 ? `${c.titulosAbertos} aberto(s): ${formatBRL(c.valorEmAberto)}` : `${c.totalTitulos} título(s) quitado(s)`}
                            </div>
                            {c.titulosVencidos > 0 && (
                              <div className="text-[11px] font-bold text-rose-600">
                                {c.titulosVencidos} vencido(s): {formatBRL(c.valorVencido)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex flex-col items-center gap-1.5">
                              {c.statusLocal === 'ja_vinculado' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <Check className="w-3 h-3" /> Já vinculado ({c.localClientEmpresas.join(' + ')})
                                </span>
                              ) : c.statusLocal === 'existe_outra_empresa' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  Já existe na {c.localClientEmpresas.join(', ')} → Vincular Ambas
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                  Novo Cliente
                                </span>
                              )}
                              {c.totalTitulos > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleInspectClientTitles(c)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-stone-600 hover:text-stone-900 bg-stone-100 hover:bg-stone-200 border border-stone-200 transition-colors cursor-pointer"
                                  title="Filtrar títulos deste cliente na aba Títulos"
                                >
                                  <Eye className="w-3 h-3" /> Ver Títulos ({c.totalTitulos})
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: TÍTULOS (RECEBER & PAGAR) */}
      {activeTab === 'titulos' && (
        <>
          {/* 2. Filtros de Consulta do Servidor Firebird */}
      <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Banco / Empresa</label>
              <select
                value={empresaQuery}
                onChange={(e) => setEmpresaQuery(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 focus:bg-white focus:outline-none focus:border-stone-400 transition-colors"
              >
                <option value="TODAS">Todas as Empresas (Mexicano, Vale e Marina)</option>
                <option value="MARINA">Marina Velho Chico (C L S de Castro)</option>
                <option value="MEXICANO">Mexicano Lanchas Ltda</option>
                <option value="VALE_ADMINISTRADORA">Vale Administradora de Bens</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Módulo Financeiro</label>
              <select
                value={tipoQuery}
                onChange={(e) => setTipoQuery(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 focus:bg-white focus:outline-none focus:border-stone-400 transition-colors"
              >
                <option value="AMBOS">Receber + Pagar (Completo)</option>
                <option value="RECEITA">Contas a Receber (RECEBER)</option>
                <option value="DESPESA">Contas a Pagar (PAGAR)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Escopo de Títulos</label>
              <select
                value={escopoQuery}
                onChange={(e) => setEscopoQuery(e.target.value as any)}
                className="w-full h-10 px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 focus:bg-white focus:outline-none focus:border-stone-400 transition-colors"
              >
                <option value="abertos_e_quitados_corte">Abertos + Quitados Recentes</option>
                <option value="apenas_abertos">Apenas Títulos em Aberto</option>
                <option value="todo_historico">Todo o Histórico</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Data de Corte (Quitados)</label>
              <input
                type="date"
                disabled={escopoQuery !== 'abertos_e_quitados_corte'}
                value={dataCorteQuitados}
                onChange={(e) => setDataCorteQuitados(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 focus:bg-white focus:outline-none focus:border-stone-400 disabled:opacity-40 transition-colors"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleFetchPreview()}
              disabled={loadingPreview}
              className="h-10 px-5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loadingPreview ? 'animate-spin' : ''}`} />
              <span>{loadingPreview ? 'Conectando Firebird...' : 'Atualizar Pré-Visualização'}</span>
            </button>
          </div>
        </div>

        {(empresaQuery === 'MARINA' || empresaQuery === 'TODAS') && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Regra Marina Velho Chico:</strong> receitas de abastecimento/combustível do GEMP da Marina são ignoradas automaticamente na importação (mantendo taxas de administração e demais lançamentos).
            </span>
          </div>
        )}
      </div>

      {/* 3. Indicadores Resumidos dos Títulos */}
      {previewData?.summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider">Extraídos</span>
            <div className="text-2xl font-bold text-stone-900 mt-1">{previewData.summary.total}</div>
            <span className="text-[11px] text-stone-500 mt-0.5 block">
              {previewData.summary.receitasCount} rec • {previewData.summary.despesasCount} desp
            </span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-blue-600 uppercase tracking-wider">Para Sincronizar</span>
            <div className="text-2xl font-bold text-blue-700 mt-1">
              {(previewData.summary.novos || 0) + (previewData.summary.atualizacoes || 0) + (previewData.summary.conciliarGemp || 0)}
            </div>
            <span className="text-[11px] text-blue-600/80 mt-0.5 block">
              {previewData.summary.novos} novos • {previewData.summary.atualizacoes} atualiz. • {previewData.summary.conciliarGemp || 0} concil.
            </span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider">Total Receitas</span>
            <div className="text-lg font-bold text-emerald-700 mt-1 tabular-nums">
              {formatBRL(previewData.summary.valorTotalReceitas)}
            </div>
            <span className="text-[11px] text-emerald-600/80 mt-0.5 block">
              {previewData.summary.clientesVinculados} clientes vinculados
            </span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-rose-600 uppercase tracking-wider">Total Despesas</span>
            <div className="text-lg font-bold text-rose-700 mt-1 tabular-nums">
              {formatBRL(previewData.summary.valorTotalDespesas)}
            </div>
            <span className="text-[11px] text-rose-600/80 mt-0.5 block">
              {previewData.summary.fornecedoresVinculados} fornec. vinculados
            </span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider">Classificação GEMP</span>
            <div className="text-2xl font-bold text-amber-700 mt-1">
              {previewData.summary.planosVinculados ?? previewData.summary.embarcacoesVinculadas}
            </div>
            <span className="text-[11px] text-amber-600/80 mt-0.5 block">
              {previewData.summary.contasVinculadas ?? 0} bancos • {previewData.summary.embarcacoesVinculadas} barcos
            </span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
            <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Asaas / Banco</span>
            <div className="text-2xl font-bold text-stone-800 mt-1">
              {importedStats.totalImported}
            </div>
            <span className="text-[11px] text-emerald-700 font-medium mt-0.5 block">
              {previewData.summary.protegidosAsaas || 0} protegidos Asaas
            </span>
          </div>
        </div>
      )}

      {/* 4. Tabela de Pré-Visualização e Seleção para Importação */}
      <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs overflow-hidden">
        {/* Barra Superior da Tabela: Ações em Lote e Filtros Locais */}
        <div className="p-4 border-b border-stone-200/80 space-y-3 bg-stone-50/50">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-sm">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar cliente, CODREC/DOC, serviço, barco..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-800 focus:outline-none focus:border-stone-400"
                />
              </div>

              <select
                value={acaoFilter}
                onChange={(e) => setAcaoFilter(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-700"
              >
                <option value="pendentes">Pendentes de Importação</option>
                <option value="novo">Apenas Novos</option>
                <option value="atualizar">Apenas Atualizações</option>
                <option value="conciliar_gemp">Conciliar GEMP</option>
                <option value="protegido_asaas">Protegidos Asaas</option>
                <option value="inalterado">Já Importados</option>
                <option value="todos">Todos os Registros</option>
              </select>

              <select
                value={empresaLocalFilter}
                onChange={(e) => setEmpresaLocalFilter(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-700"
              >
                <option value="todas">Todas as Origens</option>
                <option value="MARINA">Marina Velho Chico</option>
                <option value="VALE_ADMINISTRADORA">Vale Administradora</option>
                <option value="MEXICANO">Mexicano</option>
              </select>

              <select
                value={tipoLocalFilter}
                onChange={(e) => setTipoLocalFilter(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-700"
              >
                <option value="todos">Receitas e Despesas</option>
                <option value="receita">Apenas Receitas</option>
                <option value="despesa">Apenas Despesas</option>
              </select>

              <select
                value={situacaoFilter}
                onChange={(e) => setSituacaoFilter(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-700"
              >
                <option value="todos">Todas as Situações</option>
                <option value="aberto">Em Aberto</option>
                <option value="pago">Quitados</option>
                <option value="negociado">Negociados (N)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="text-xs text-stone-500 flex items-center gap-1.5">
                <span>
                  Marcados: <strong className="text-stone-900">{selectedInFilteredCount}</strong>/{filteredItems.length}
                </span>
                {selectedIds.size > selectedInFilteredCount && (
                  <button
                    type="button"
                    onClick={handleSelectOnlyFiltered}
                    className="px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold cursor-pointer"
                    title="Há itens selecionados fora do filtro atual. Clique para selecionar apenas os itens visíveis."
                  >
                    +{selectedIds.size - selectedInFilteredCount} ocultos • Focar só nos filtrados
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleUpdateClientTitlesOnly}
                disabled={importing || pendingClientTitlesFromView.length === 0}
                className="h-9 px-3.5 rounded-xl border border-cyan-200 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                title="Atualiza/importa apenas os títulos de clientes (Receitas) visíveis/pendentes, ignorando despesas e fornecedores"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Atualizar Só Clientes ({pendingClientTitlesFromView.length})</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing || selectedIds.size === 0}
                className="h-9 px-4 rounded-xl bg-mx-ink hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <ArrowDownToLine className="w-4 h-4" />
                <span>{importing ? 'Sincronizando...' : `Importar Selecionados (${selectedIds.size})`}</span>
              </button>
            </div>
          </div>

          {/* Segunda linha de filtros: Público/Vínculo, Categoria/Tipo, Tipo Documento e Cliente Específico */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/70">
            <span className="text-[11px] font-semibold text-stone-500 flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5" /> Filtros avançados:
            </span>

            <select
              value={vinculoFilter}
              onChange={(e) => setVinculoFilter(e.target.value as any)}
              className="h-8 px-2.5 rounded-lg bg-white border border-stone-200 text-xs text-stone-700"
            >
              <option value="todos">Público: Todos (Clientes + Fornec.)</option>
              <option value="apenas_clientes">Apenas Títulos de Clientes (Receber)</option>
              <option value="clientes_vinculados">Clientes Já Cadastrados/Vinculados</option>
              <option value="clientes_sem_vinculo">Clientes Sem Cadastro Local</option>
              <option value="com_embarcacao">Com Embarcação Vinculada</option>
              <option value="apenas_fornecedores">Apenas Fornecedores (Pagar)</option>
            </select>

            <select
              value={categoriaFilter}
              onChange={(e) => setCategoriaFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-white border border-stone-200 text-xs text-stone-700 max-w-[220px]"
            >
              <option value="todas">Todos os Tipos / Categorias</option>
              {availableCategorias.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value} ({c.count})
                </option>
              ))}
            </select>

            <select
              value={tipoDocFilter}
              onChange={(e) => setTipoDocFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-white border border-stone-200 text-xs text-stone-700 max-w-[190px]"
            >
              <option value="todos">Todos os Tipos Doc.</option>
              {availableTiposDoc.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.value} ({d.count})
                </option>
              ))}
            </select>

            <select
              value={clienteLocalFilter}
              onChange={(e) => setClienteLocalFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-white border border-stone-200 text-xs text-stone-700 max-w-[240px]"
            >
              <option value="todos">Todos os Clientes ({availableClientes.length})</option>
              {availableClientes.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label} ({c.count}){c.linked ? '' : ' • sem vínculo'}
                </option>
              ))}
            </select>

            {hasActiveLocalFilters && (
              <button
                type="button"
                onClick={handleResetLocalFilters}
                className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpar Filtros</span>
              </button>
            )}

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 text-xs font-medium cursor-pointer ml-auto"
              >
                Desmarcar Todos ({selectedIds.size})
              </button>
            )}
          </div>
        </div>

        {/* Listagem em Tabela */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-stone-200/80 bg-stone-50 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="rounded border-stone-300 text-stone-900 focus:ring-0 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3">Origem</th>
                <th className="py-3 px-3">Tipo / Doc</th>
                <th className="py-3 px-3">Favorecido (Cliente / Fornecedor)</th>
                <th className="py-3 px-3">Classificação Contábil</th>
                <th className="py-3 px-3">Embarcação / Itens</th>
                <th className="py-3 px-3">Vencimento</th>
                <th className="py-3 px-3 text-right">Valor</th>
                <th className="py-3 px-3 text-center">Situação</th>
                <th className="py-3 px-3 text-center">Ação</th>
                <th className="py-3 px-4 text-center w-12">Ver</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-xs text-stone-400">
                    {loadingPreview
                      ? 'Consultando banco Firebird 5.0...'
                      : 'Nenhum lançamento encontrado para os filtros selecionados.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item: any) => {
                  const isSelected = selectedIds.has(item.id);
                  const isReceita = item.tipo === 'receita';
                  const isQuitado = item.status === 'pago';

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-stone-50/70 transition-colors ${
                        isSelected ? 'bg-amber-50/20' : ''
                      }`}
                    >
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={item.acaoSincronizacao === 'protegido_asaas'}
                          onChange={() => toggleSelectItem(item)}
                          title={
                            item.acaoSincronizacao === 'protegido_asaas'
                              ? 'Título quitado via Asaas/Portal — protegido contra sobrescrita do GEMP'
                              : ''
                          }
                          className="rounded border-stone-300 text-stone-900 focus:ring-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </td>

                      <td className="py-3 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                          item.origemEmpresa === 'MARINA'
                            ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                            : 'bg-stone-100 text-stone-700 border-stone-200'
                        }`}>
                          {item.origemEmpresa === 'MEXICANO'
                            ? 'Mexicano'
                            : item.origemEmpresa === 'MARINA'
                            ? 'Marina'
                            : 'Vale Adm.'}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 font-medium text-stone-900">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isReceita ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          <span>{isReceita ? 'Receber' : 'Pagar'}</span>
                          {item.tipoDocumento && (
                            <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 font-mono text-[9px] font-bold border border-stone-200">
                              {item.tipoDocumento}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-400 font-mono mt-0.5">
                          Doc #{item.documento || item.gempId}
                          {item.numeroParcela ? ` (Prc ${item.numeroParcela}/${item.totalParcelas})` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[220px]">
                        <div className="font-semibold text-stone-900 truncate" title={item.gempFavorecidoNome}>
                          {item.gempFavorecidoNome}
                        </div>
                        <div className="text-[11px] text-stone-500 flex items-center gap-1">
                          {item.clienteNomeLocal || item.fornecedorNomeLocal ? (
                            <span className="text-emerald-700 font-medium flex items-center gap-1">
                              <Check className="w-3 h-3" /> Vinculado ao cadastro
                            </span>
                          ) : (
                            <span className="text-stone-400">
                              Doc: {item.gempFavorecidoDoc || 'Sem CPF/CNPJ'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[220px]">
                        <div
                          className="font-medium text-stone-800 truncate"
                          title={
                            item.planoContasCodigoLocal
                              ? `${item.planoContasCodigoLocal} - ${item.planoContasNomeLocal}`
                              : ''
                          }
                        >
                          {item.planoContasCodigoLocal ? (
                            <span className="text-indigo-700 font-semibold">
                              <span className="font-mono">{item.planoContasCodigoLocal}</span> - {item.planoContasNomeLocal}
                            </span>
                          ) : item.gempCodPlano ? (
                            <span className="text-amber-700">Plano GEMP #{item.gempCodPlano}</span>
                          ) : (
                            <span className="text-stone-400">Sem plano</span>
                          )}
                        </div>
                        <div className="text-[10px] text-stone-500 truncate mt-0.5">
                          {item.contaBancariaNomeLocal || item.gempNomeBanco || 'Sem banco'}
                          {item.centroCustoNomeLocal ? ` • ${item.centroCustoNomeLocal}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[240px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.categoria && (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200 text-[10px] font-semibold">
                              {item.categoria}
                            </span>
                          )}
                          {item.embarcacaoNomeLocal ? (
                            <span className="text-[11px] text-amber-700 font-bold truncate">{item.embarcacaoNomeLocal}</span>
                          ) : item.gempEmbarcacaoVaga ? (
                            <span className="text-[10px] text-stone-500 truncate">{item.gempEmbarcacaoVaga}</span>
                          ) : null}
                        </div>
                        <div className="font-medium text-stone-800 truncate mt-0.5" title={item.descricao}>
                          {item.descricao}
                        </div>
                        {item.gempDescricaoOriginal &&
                          item.gempDescricaoOriginal.trim().toLowerCase() !== String(item.descricao || '').trim().toLowerCase() && (
                            <div
                              className="text-[10px] text-stone-400 truncate"
                              title={`Original GEMP: ${item.gempDescricaoOriginal}${item.gempServicosItens ? ` • ${item.gempServicosItens}` : ''}`}
                            >
                              GEMP: {item.gempDescricaoOriginal}
                            </div>
                          )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="text-stone-800 font-medium">
                          {item.dataVencimento ? item.dataVencimento.split('-').reverse().join('/') : '—'}
                        </div>
                        <div className="text-[10px] text-stone-400">
                          Emissão: {item.dataEmissao ? item.dataEmissao.split('-').reverse().join('/') : '—'}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div
                          className={`font-bold tabular-nums ${
                            isReceita ? 'text-emerald-700' : 'text-stone-900'
                          }`}
                        >
                          {formatBRL(item.valor)}
                        </div>
                        <div className="text-[10px] text-stone-400 tabular-nums space-y-0.5 mt-0.5">
                          {Number(item.valorOriginal) > 0 && Math.abs(Number(item.valorOriginal) - Number(item.valor)) > 0.01 && (
                            <div>Orig: {formatBRL(item.valorOriginal)}</div>
                          )}
                          {(Number(item.valorJuros || 0) + Number(item.valorMulta || 0)) > 0 && (
                            <div className="text-rose-600">
                              +J/M: {formatBRL(Number(item.valorJuros || 0) + Number(item.valorMulta || 0))}
                            </div>
                          )}
                          {Number(item.valorDesconto || 0) > 0 && (
                            <div className="text-emerald-600">-Desc: {formatBRL(item.valorDesconto)}</div>
                          )}
                          {Number(item.valorPago || 0) > 0 && (
                            <div className="text-stone-500">Pago: {formatBRL(item.valorPago)}</div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isQuitado
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : item.status === 'negociado'
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {item.status === 'negociado'
                            ? 'NEGOCIADO (N)'
                            : item.situacaoGemp || (isQuitado ? 'QUITADO' : 'ABERTO')}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                            item.acaoSincronizacao === 'novo'
                              ? 'bg-blue-50 text-blue-700'
                              : item.acaoSincronizacao === 'atualizar'
                              ? 'bg-purple-50 text-purple-700'
                              : item.acaoSincronizacao === 'protegido_asaas'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : item.acaoSincronizacao === 'conciliar_gemp'
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {item.acaoSincronizacao === 'novo'
                            ? 'Novo'
                            : item.acaoSincronizacao === 'atualizar'
                            ? 'Atualizar'
                            : item.acaoSincronizacao === 'protegido_asaas'
                            ? 'Protegido Asaas'
                            : item.acaoSincronizacao === 'conciliar_gemp'
                            ? 'Conciliar GEMP'
                            : 'Já Importado'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => setInspectingItem(item)}
                          className="w-7 h-7 rounded-lg hover:bg-stone-200/60 text-stone-500 hover:text-stone-800 flex items-center justify-center transition-colors cursor-pointer"
                          title="Inspecionar campos que serão gravados no banco"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* ABA 3: FILA DE CONCILIAÇÃO ASAAS <-> GEMP */}
      {activeTab === 'conciliacao' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                Fila de Conciliação Asaas ↔ GEMP
              </h2>
              <p className="text-xs text-stone-500 mt-1">
                Títulos originados no GEMP que foram quitados via Asaas/Portal (ou apresentam diferença de juros/desconto/valores). Como o Firebird é somente-leitura, confirme a baixa no ERP GEMP e marque como conciliado abaixo.
              </p>
              {conciliacaoData?.summary && (
                <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[11px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                    {conciliacaoData.summary.pendentes || 0} Pendentes de Baixa no GEMP
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 font-bold">
                    {conciliacaoData.summary.divergentes || 0} Divergentes
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                    {conciliacaoData.summary.conciliados || 0} Já Conciliados
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleFetchConciliacao}
                disabled={loadingConciliacao}
                className="h-9 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingConciliacao ? 'animate-spin' : ''}`} />
                <span>Atualizar Fila</span>
              </button>

              <button
                type="button"
                onClick={handleVerificarNoGempAgora}
                disabled={syncingDaily || loadingConciliacao}
                className="h-9 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <Database className={`w-3.5 h-3.5 ${syncingDaily ? 'animate-spin' : ''}`} />
                <span>{syncingDaily ? 'Verificando no GEMP...' : 'Verificar no GEMP Agora'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-stone-200/80 bg-stone-50 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Empresa / CODREC</th>
                    <th className="py-3 px-3">Cliente / Descrição</th>
                    <th className="py-3 px-3 text-center">Status Conciliação</th>
                    <th className="py-3 px-3 text-right">Valores (Asaas)</th>
                    <th className="py-3 px-3">Data Pgto / Conta</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {(!conciliacaoData?.items || conciliacaoData.items.length === 0) ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-xs text-stone-400">
                        {loadingConciliacao
                          ? 'Carregando fila de conciliação...'
                          : 'Nenhum título pendente de baixa ou divergente entre Asaas e GEMP no momento.'}
                      </td>
                    </tr>
                  ) : (
                    conciliacaoData.items.map((item: any) => (
                      <tr key={item.id} className="hover:bg-stone-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-stone-800">{item.empresa}</div>
                          <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                            CODREC: {item.gempCodRec || item.id}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[260px]">
                          <div className="font-semibold text-stone-900 truncate">
                            {item.clienteNome || 'Cliente não vinculado'}
                          </div>
                          <div className="text-[11px] text-stone-500 truncate" title={item.descricao}>
                            {item.descricao}
                          </div>
                          {item.asaasPaymentId && (
                            <div className="text-[10px] font-mono text-stone-400 mt-0.5">
                              Asaas: {item.asaasPaymentId}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              item.gempConciliacaoStatus === 'divergente_gemp'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {item.gempConciliacaoStatus === 'divergente_gemp'
                              ? 'Divergente no GEMP'
                              : 'Pendente Baixa no GEMP'}
                          </span>
                          {item.gempDivergencia && (
                            <div className="text-[10px] text-rose-600 mt-1 max-w-[220px] mx-auto leading-snug">
                              {item.gempDivergencia}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className="font-bold text-emerald-700">
                            Pago: {formatBRL(item.valorPago || item.valor)}
                          </div>
                          <div className="text-[10px] text-stone-500 space-y-0.5 mt-0.5">
                            <div>
                              Orig: {formatBRL(item.valorOriginal)}
                              {(Number(item.valorJuros || 0) + Number(item.valorMulta || 0)) > 0 && (
                                <span className="text-rose-600 ml-1">
                                  (+J/M {formatBRL((item.valorJuros || 0) + (item.valorMulta || 0))})
                                </span>
                              )}
                            </div>
                            <div>
                              Taxa: {formatBRL(item.taxaGateway || 0)} • Líq:{' '}
                              <strong>
                                {formatBRL(
                                  item.valorLiquido ?? (item.valorPago || item.valor) - (item.taxaGateway || 0)
                                )}
                              </strong>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-stone-800">
                            {item.dataPagamento ? item.dataPagamento.split('-').reverse().join('/') : '—'}
                          </div>
                          <div className="text-[10px] text-stone-500 mt-0.5">
                            {item.contaBancariaNome || 'Conta Asaas'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopyGempBaixa(item)}
                              className="h-8 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Copiar resumo para lançar baixa manual no ERP GEMP"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar p/ GEMP</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarcarConciliado(item)}
                              disabled={reconcilingId === item.id}
                              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{reconcilingId === item.id ? 'Salvando...' : 'Marcar Conciliado'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Inspeção Detalhada da Linha */}
      {inspectingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-stone-200 shadow-xl overflow-hidden flex flex-col max-h-[85vh] animate-fade-in">
            <div className="p-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  Inspeção de Campos — Doc #{inspectingItem.documento || inspectingItem.gempId}
                </h3>
                <p className="text-xs text-stone-500">
                  Prévia exata de como este título será gravado em `TransacoesFinanceiras`.
                </p>
              </div>
              <button
                onClick={() => setInspectingItem(null)}
                className="w-8 h-8 rounded-lg hover:bg-stone-100 text-stone-400 hover:text-stone-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Identificador no Sistema</span>
                  <div className="font-mono font-bold text-stone-800 mt-0.5">{inspectingItem.id}</div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Empresa / Origem</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.empresa} ({inspectingItem.origemEmpresa})
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Favorecido Vinculado</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.clienteNomeLocal || inspectingItem.fornecedorNomeLocal || inspectingItem.gempFavorecidoNome}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {inspectingItem.clienteId ? `ID Cliente: ${inspectingItem.clienteId}` : inspectingItem.fornecedorId ? `ID Fornec: ${inspectingItem.fornecedorId}` : 'Não vinculado no cadastro local'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Embarcação Vinculada</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.embarcacaoNomeLocal || inspectingItem.gempEmbarcacaoVaga || 'Nenhuma'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {inspectingItem.embarcacaoId ? `ID Barco: ${inspectingItem.embarcacaoId}` : 'Sem vínculo direto'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Plano de Contas</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.planoContasCodigoLocal
                      ? `${inspectingItem.planoContasCodigoLocal} - ${inspectingItem.planoContasNomeLocal}`
                      : inspectingItem.gempCodPlano
                      ? `Plano GEMP #${inspectingItem.gempCodPlano}`
                      : 'Sem plano vinculado'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Conta Bancária / Centro de Custo</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.contaBancariaNomeLocal || inspectingItem.gempNomeBanco || 'Sem conta'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    CC: {inspectingItem.centroCustoNomeLocal || 'Sem centro de custo'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Documento / Pagamento</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    Tipo Doc: {inspectingItem.tipoDocumento || '—'} • Método: {inspectingItem.metodoPagamento || '—'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    Origem Pgto: {inspectingItem.origemPagamento || '—'} • Conciliação: {inspectingItem.gempConciliacaoStatus || '—'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Decomposição Financeira</span>
                  <div className="font-bold text-stone-800 mt-0.5 tabular-nums">
                    Final: {formatBRL(inspectingItem.valor)} • Orig: {formatBRL(inspectingItem.valorOriginal)}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                    Juros: {formatBRL(inspectingItem.valorJuros || 0)} • Multa: {formatBRL(inspectingItem.valorMulta || 0)} • Desc: {formatBRL(inspectingItem.valorDesconto || 0)} • Pago: {formatBRL(inspectingItem.valorPago || 0)} • Saldo: {formatBRL(inspectingItem.valorSaldo || 0)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Vencimento / Emissão</span>
                  <div className="font-bold text-stone-800 mt-0.5">
                    {inspectingItem.dataVencimento} (Emissão: {inspectingItem.dataEmissao})
                  </div>
                  {inspectingItem.dataPagamento && (
                    <div className="text-[11px] text-emerald-700 mt-0.5">
                      Pago em: {inspectingItem.dataPagamento}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <span className="text-[10px] text-stone-400 uppercase font-semibold block mb-1">
                    Descrição Formatada (Cliente / Sistema)
                  </span>
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-stone-900 leading-relaxed font-medium text-xs">
                    {inspectingItem.descricao}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                    <span className="text-[10px] text-stone-400 uppercase font-semibold block mb-0.5">
                      Categoria Canônica
                    </span>
                    <div className="font-bold text-stone-800">{inspectingItem.categoria || '—'}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                    <span className="text-[10px] text-stone-400 uppercase font-semibold block mb-0.5">
                      Descrição Original no GEMP
                    </span>
                    <div className="text-stone-700 font-mono text-[11px] break-words">
                      {inspectingItem.gempDescricaoOriginal || '— (vazia no GEMP)'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/70">
                    <span className="text-[10px] text-stone-400 uppercase font-semibold block mb-0.5">
                      Itens / Serviços GEMP
                    </span>
                    <div className="text-stone-700 font-mono text-[11px] break-words">
                      {inspectingItem.gempServicosItens || '—'}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <span className="text-[10px] text-stone-400 uppercase font-semibold block mb-1">Metadados Técnicos (JSON)</span>
                <pre className="p-3 rounded-xl bg-stone-900 text-stone-100 text-[11px] font-mono overflow-x-auto max-h-40">
                  {JSON.stringify(inspectingItem.metadata, null, 2)}
                </pre>
              </div>
            </div>

            <div className="p-4 border-t border-stone-200 bg-stone-50 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectingItem(null)}
                className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
              >
                Fechar Inspeção
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
