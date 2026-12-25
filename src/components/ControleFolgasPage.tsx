import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit,
  Grid3X3,
  List,
  Plus,
  Printer,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { folgaDB, funcionarioDB, getAdminToken, isDbLoaded, onDbUpdate, syncWithRemote } from '../db';
import { DPConfig, Folga, Funcionario } from '../types';
import {
  buildMonthlyScaleWhatsAppText,
  DEFAULT_DP_CONFIG,
  dpApi,
  FOLGA_TIPO_META,
  formatDateBR,
  getTodayLocalISO,
  isDateCoveredByFolga,
  normalizeText,
  parseLocalDate,
  validateFolgaAgainstRules,
} from '../utils/dpUtils';
import {
  Button,
  Dialog,
  DialogContent,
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
  useConfirm,
} from './ui';

interface ControleFolgasPageProps {
  embedded?: boolean;
  dpConfig?: DPConfig;
  onOpenConfig?: () => void;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const DAY_NAMES_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export default function ControleFolgasPage({
  embedded = false,
  dpConfig: externalConfig,
  onOpenConfig,
}: ControleFolgasPageProps = {}) {
  const { confirm, ConfirmDialogElement } = useConfirm();
  const [viewMode, setViewMode] = useState<'calendar' | 'matrix' | 'list'>('calendar');
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [folgas, setFolgas] = useState<Folga[]>([]);
  const [config, setConfig] = useState<DPConfig>(externalConfig || DEFAULT_DP_CONFIG);

  // Navegação mensal e filtros
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [setorFilter, setSetorFilter] = useState('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | Folga['status']>('todos');
  const [tipoFilter, setTipoFilter] = useState<'todos' | Folga['tipo']>('todos');

  // Modal de Folga (simples ou lote)
  const [isFolgaModalOpen, setIsFolgaModalOpen] = useState(false);
  const [folgaId, setFolgaId] = useState('');
  const [folgaFuncId, setFolgaFuncId] = useState('');
  const [folgaData, setFolgaData] = useState('');
  const [folgaDataFim, setFolgaDataFim] = useState('');
  const [folgaBatchDates, setFolgaBatchDates] = useState<string[]>([]);
  const [batchDateInput, setBatchDateInput] = useState('');
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [folgaTipo, setFolgaTipo] = useState<Folga['tipo']>('semana');
  const [folgaStatus, setFolgaStatus] = useState<Folga['status']>('aprovada');
  const [folgaObs, setFolgaObs] = useState('');
  const [folgaFeriado, setFolgaFeriado] = useState('');

  const showToast = (message: string, type: 'success' | 'error' | 'warning' = 'success') => {
    if (type === 'error') toast.error(message);
    else if (type === 'warning') toast.warning(message);
    else toast.success(message);
  };

  const loadData = () => {
    setFuncionarios(funcionarioDB.getAll());
    setFolgas(folgaDB.getAll());
  };

  useEffect(() => {
    if (externalConfig) setConfig(externalConfig);
  }, [externalConfig]);

  useEffect(() => {
    let mounted = true;
    loadData();
    if (!externalConfig) {
      dpApi.getConfig().then(cfg => {
        if (mounted) setConfig(cfg);
      });
    }

    const token = getAdminToken();
    if (token) {
      fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    }

    const unsub = onDbUpdate(() => {
      if (mounted) loadData();
    });

    if (!isDbLoaded) {
      syncWithRemote()
        .then(() => {
          if (mounted) loadData();
        })
        .catch(() => {});
    }

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const todayISO = getTodayLocalISO();

  const availableSetores = useMemo(() => {
    const s = new Set<string>(config.setores || []);
    funcionarios.forEach(f => {
      if (f.setor) s.add(f.setor);
    });
    return Array.from(s);
  }, [config.setores, funcionarios]);

  const funcMap = useMemo(() => {
    const map = new Map<string, Funcionario>();
    funcionarios.forEach(f => map.set(f.id, f));
    return map;
  }, [funcionarios]);

  const activeFuncionarios = useMemo(
    () => funcionarios.filter(f => f.status !== 'desligado'),
    [funcionarios]
  );

  const filteredFuncionarios = useMemo(() => {
    const q = normalizeText(searchTerm);
    return activeFuncionarios.filter(f => {
      if (setorFilter !== 'todos' && f.setor !== setorFilter) return false;
      if (q && !normalizeText(f.nome).includes(q) && !normalizeText(f.cargo).includes(q)) return false;
      return true;
    });
  }, [activeFuncionarios, setorFilter, searchTerm]);

  const filteredFolgas = useMemo(() => {
    const q = normalizeText(searchTerm);
    return folgas.filter(fl => {
      const fn = funcMap.get(fl.funcionarioId);
      if (setorFilter !== 'todos' && fn?.setor !== setorFilter) return false;
      if (statusFilter !== 'todos' && fl.status !== statusFilter) return false;
      if (tipoFilter !== 'todos' && fl.tipo !== tipoFilter) return false;
      if (q) {
        const matchName = normalizeText(fn?.nome).includes(q);
        const matchObs = normalizeText(fl.observacao).includes(q);
        if (!matchName && !matchObs) return false;
      }
      return true;
    });
  }, [folgas, funcMap, setorFilter, statusFilter, tipoFilter, searchTerm]);

  const monthFolgas = useMemo(() => {
    return filteredFolgas.filter(fl => {
      const dt = parseLocalDate(fl.data);
      return dt && dt.getFullYear() === year && dt.getMonth() === month;
    });
  }, [filteredFolgas, year, month]);

  // Alertas de cobertura por dia no mês atual
  const sectorAlertsByDate = useMemo(() => {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const map = new Map<string, Array<{ setor: string; count: number; max: number }>>();
    if (!config.alertarCoberturaPorSetor) return map;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const countsBySetor = new Map<string, number>();
      folgas.forEach(fl => {
        if (!isDateCoveredByFolga(fl, dateStr)) return;
        const fn = funcMap.get(fl.funcionarioId);
        if (!fn || fn.status === 'desligado') return;
        const setor = fn.setor || 'Geral';
        countsBySetor.set(setor, (countsBySetor.get(setor) || 0) + 1);
      });

      const alertsForDay: Array<{ setor: string; count: number; max: number }> = [];
      countsBySetor.forEach((count, setor) => {
        const max = config.maxAusentesPorSetor?.[setor];
        if (max !== undefined && count > max) {
          alertsForDay.push({ setor, count, max });
        }
      });
      if (alertsForDay.length > 0) map.set(dateStr, alertsForDay);
    }
    return map;
  }, [folgas, funcMap, config, year, month]);

  const monthKpis = useMemo(() => {
    const validasMes = monthFolgas.filter(f => f.status !== 'rejeitada').length;
    const pendentesGeral = folgas.filter(f => f.status === 'pendente').length;
    const hojeCount = folgas.filter(f => isDateCoveredByFolga(f, todayISO)).length;
    return {
      validasMes,
      pendentesGeral,
      hojeCount,
      diasComAlerta: sectorAlertsByDate.size,
    };
  }, [monthFolgas, folgas, todayISO, sectorAlertsByDate]);

  // Validação em tempo real do modal
  const validation = useMemo(() => {
    if (!isFolgaModalOpen || !folgaFuncId) return null;
    const targetDate = isBatchMode ? folgaBatchDates[0] || batchDateInput : folgaData;
    if (!targetDate) return null;
    return validateFolgaAgainstRules({
      funcionario: funcMap.get(folgaFuncId),
      funcionarios,
      folgas,
      config,
      data: targetDate,
      tipo: folgaTipo,
      status: folgaStatus,
      editingFolgaId: folgaId || undefined,
    });
  }, [
    isFolgaModalOpen,
    folgaFuncId,
    isBatchMode,
    folgaBatchDates,
    batchDateInput,
    folgaData,
    funcMap,
    funcionarios,
    folgas,
    config,
    folgaTipo,
    folgaStatus,
    folgaId,
  ]);

  const openFolgaModal = (folga?: Folga, initialDate?: string, initialFuncId?: string) => {
    if (folga) {
      setFolgaId(folga.id);
      setFolgaFuncId(folga.funcionarioId);
      setFolgaData(folga.data);
      setFolgaDataFim(folga.dataFim || '');
      setFolgaTipo(folga.tipo);
      setFolgaStatus(folga.status);
      setFolgaObs(folga.observacao || '');
      setFolgaFeriado(folga.feriadoTrabalhado || '');
      setIsBatchMode(false);
      setFolgaBatchDates([]);
    } else {
      const baseDate = initialDate || todayISO;
      const parsed = parseLocalDate(baseDate);
      setFolgaId('');
      setFolgaFuncId(initialFuncId || '');
      setFolgaData(baseDate);
      setFolgaDataFim('');
      setFolgaTipo(parsed && parsed.getDay() === 0 ? 'domingo' : 'semana');
      setFolgaStatus('aprovada');
      setFolgaObs('');
      setFolgaFeriado('');
      setIsBatchMode(false);
      setFolgaBatchDates([baseDate]);
      setBatchDateInput(baseDate);
    }
    setIsFolgaModalOpen(true);
  };

  const addBatchDate = (dateStr: string) => {
    if (!dateStr) return;
    setFolgaBatchDates(prev => (prev.includes(dateStr) ? prev : [...prev, dateStr].sort()));
  };

  const handleSaveFolga = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folgaFuncId) {
      showToast('Selecione um colaborador.', 'error');
      return;
    }
    if (folgaTipo === 'compensacao_feriado' && !folgaFeriado) {
      showToast('Informe a data do feriado trabalhado.', 'error');
      return;
    }

    if (isBatchMode && !folgaId) {
      if (folgaBatchDates.length === 0) {
        showToast('Adicione pelo menos uma data ao lote.', 'error');
        return;
      }
      const fn = funcMap.get(folgaFuncId);
      if (config.bloquearDuplicidadeMesmaData && folgaStatus !== 'rejeitada') {
        for (const d of folgaBatchDates) {
          const dup = folgas.find(f => f.funcionarioId === folgaFuncId && isDateCoveredByFolga(f, d));
          if (dup) {
            showToast(`${fn?.nome || 'Colaborador'} já possui folga em ${formatDateBR(d)}.`, 'error');
            return;
          }
        }
      }
      try {
        await folgaDB.createBatch(
          folgaBatchDates.map(d => ({
            funcionarioId: folgaFuncId,
            data: d,
            tipo: folgaTipo,
            status: folgaStatus,
            observacao: folgaObs || undefined,
            feriadoTrabalhado: folgaTipo === 'compensacao_feriado' ? folgaFeriado : undefined,
          }))
        );
        showToast(`${folgaBatchDates.length} folga(s) registrada(s) em lote.`);
        setIsFolgaModalOpen(false);
        loadData();
      } catch {
        showToast('Erro ao salvar folgas em lote.', 'error');
      }
      return;
    }

    if (validation?.blockingError) {
      showToast(validation.blockingError, 'error');
      return;
    }

    try {
      const data = {
        funcionarioId: folgaFuncId,
        data: folgaData,
        dataFim: folgaDataFim || undefined,
        tipo: folgaTipo,
        status: folgaStatus,
        observacao: folgaObs || undefined,
        feriadoTrabalhado: folgaTipo === 'compensacao_feriado' ? folgaFeriado : undefined,
      };
      if (folgaId) {
        folgaDB.update(folgaId, data);
        showToast('Folga atualizada.');
      } else {
        folgaDB.create(data);
        showToast('Folga registrada com sucesso.');
      }
      setIsFolgaModalOpen(false);
      loadData();
    } catch {
      showToast('Erro ao salvar folga.', 'error');
    }
  };

  const handleDeleteFolga = async (id: string) => {
    const ok = await confirm({
      title: 'Remover registro de folga?',
      description: 'Deseja realmente remover este registro de folga? Esta ação não pode ser desfeita.',
      confirmLabel: 'Remover',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });
    if (ok) {
      folgaDB.delete(id);
      showToast('Registro removido.');
      loadData();
    }
  };

  const handleUpdateFolgaStatus = (id: string, status: 'aprovada' | 'rejeitada') => {
    folgaDB.update(id, { status });
    showToast(`Folga ${status === 'aprovada' ? 'aprovada' : 'rejeitada'}.`);
    loadData();
  };

  const handleCopyWhatsApp = async () => {
    const text = buildMonthlyScaleWhatsAppText(year, month, funcionarios, folgas, setorFilter);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Escala do mês copiada para o WhatsApp.');
    } catch {
      showToast('Não foi possível copiar automaticamente.', 'warning');
    }
  };

  const inputCls =
    'w-full h-9 px-3 text-xs bg-muted/50 border border-border rounded-lg text-foreground';

  return (
    <div className={embedded ? 'space-y-4' : 'min-h-full flex flex-col p-3 sm:p-6 space-y-4'}>
      {/* Header quando standalone */}
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-4 sm:p-5 rounded-xl border border-border print:hidden">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <Calendar className="w-5 h-5 text-primary" />
              Controle de Folgas & Escala
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Programação mensal, matriz por colaborador, validação de cobertura e aprovações.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => openFolgaModal()}
            className="h-9 px-4 rounded-lg text-xs font-semibold self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            Lançar Folga
          </Button>
        </div>
      )}

      {/* KPIs do Mês */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print:hidden">
        <div className="bg-card rounded-xl border border-border p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Folgas no Mês</div>
          <div className="mt-1 text-xl font-bold text-foreground tabular-nums">{monthKpis.validasMes}</div>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Pendentes de Aprovação</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              monthKpis.pendentesGeral > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
            }`}
          >
            {monthKpis.pendentesGeral}
          </div>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">De Folga Hoje</div>
          <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{monthKpis.hojeCount}</div>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Dias com Alerta de Setor</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              monthKpis.diasComAlerta > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
            }`}
          >
            {monthKpis.diasComAlerta}
          </div>
        </div>
      </div>

      {/* Barra de Controles, Navegação e Filtros */}
      <div className="bg-card rounded-xl border border-border p-3.5 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Navegação do Mês */}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
              className="h-9 w-9 rounded-lg"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-[155px] text-center">
              <span className="text-sm font-bold text-foreground">{MONTH_NAMES[month]}</span>{' '}
              <span className="text-sm text-muted-foreground tabular-nums">{year}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
              className="h-9 w-9 rounded-lg"
              title="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCurrentDate(new Date())}
              className="h-9 px-3 rounded-lg text-xs font-semibold"
            >
              Hoje
            </Button>
          </div>

          {/* Seletor de Visão */}
          <div className="flex bg-muted p-1 rounded-lg border border-border">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'calendar' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Calendário
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'matrix' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              Matriz Mensal
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'list' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Lista & Aprovações
            </button>
          </div>

          {/* Ações */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyWhatsApp}
              className="h-9 px-3 rounded-lg border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
              title="Copiar escala formatada para enviar no WhatsApp"
            >
              <Copy className="w-3.5 h-3.5" />
              WhatsApp
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="h-9 px-3 rounded-lg text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </Button>
            {onOpenConfig && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenConfig}
                className="h-9 px-3 rounded-lg text-xs font-semibold"
                title="Regras de Folgas"
              >
                <Settings className="w-3.5 h-3.5" />
                Regras
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => openFolgaModal()}
              className="h-9 px-4 rounded-lg text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Lançar Folga
            </Button>
          </div>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/70">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <Input
              type="text"
              placeholder="Filtrar colaborador ou observação..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="h-9 pl-8 pr-3 rounded-lg bg-muted/50 text-xs"
            />
          </div>
          <Select value={setorFilter} onValueChange={setSetorFilter}>
            <SelectTrigger className="w-auto min-w-[160px] h-9 rounded-lg bg-muted/50 text-xs font-medium">
              <SelectValue placeholder="Todos os setores" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os setores</SelectItem>
              {availableSetores.map(s => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={v => setStatusFilter(v as any)}>
            <SelectTrigger className="w-auto min-w-[145px] h-9 rounded-lg bg-muted/50 text-xs font-medium">
              <SelectValue placeholder="Todas situações" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas situações</SelectItem>
              <SelectItem value="aprovada">Aprovadas</SelectItem>
              <SelectItem value="pendente">Pendentes</SelectItem>
              <SelectItem value="rejeitada">Rejeitadas</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tipoFilter} onValueChange={v => setTipoFilter(v as any)}>
            <SelectTrigger className="w-auto min-w-[155px] h-9 rounded-lg bg-muted/50 text-xs font-medium">
              <SelectValue placeholder="Todos os tipos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os tipos</SelectItem>
              <SelectItem value="semana">Folga Semanal</SelectItem>
              <SelectItem value="domingo">Folga de Domingo</SelectItem>
              <SelectItem value="compensacao_feriado">Troca de Feriado</SelectItem>
              <SelectItem value="ferias">Férias</SelectItem>
              <SelectItem value="atestado">Atestado / Licença</SelectItem>
              <SelectItem value="outro">Outro</SelectItem>
            </SelectContent>
          </Select>

          {/* Legenda compacta */}
          <div className="hidden xl:flex items-center gap-3 ml-auto text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Semana</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-indigo-500" /> Domingo</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500" /> Feriado</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Férias</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Atestado</span>
          </div>
        </div>
      </div>

      {/* Área Principal */}
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        {viewMode === 'calendar' && (
          <CalendarView
            year={year}
            month={month}
            todayISO={todayISO}
            folgas={filteredFolgas}
            funcMap={funcMap}
            sectorAlertsByDate={sectorAlertsByDate}
            onEditFolga={f => openFolgaModal(f)}
            onAddFolgaForDate={dateStr => openFolgaModal(undefined, dateStr)}
            onDeleteFolga={handleDeleteFolga}
          />
        )}

        {viewMode === 'matrix' && (
          <MatrixView
            year={year}
            month={month}
            todayISO={todayISO}
            funcionarios={filteredFuncionarios}
            folgas={filteredFolgas}
            config={config}
            sectorAlertsByDate={sectorAlertsByDate}
            onCellClick={(funcId, dateStr, existing) => {
              if (existing) openFolgaModal(existing);
              else openFolgaModal(undefined, dateStr, funcId);
            }}
          />
        )}

        {viewMode === 'list' && (
          <div className="p-4 space-y-3">
            {monthFolgas.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-semibold text-foreground">
                  Nenhuma folga encontrada para {MONTH_NAMES[month]} / {year}
                </p>
                <p className="text-xs text-muted-foreground">
                  Ajuste os filtros ou lance uma nova folga para iniciar a programação.
                </p>
              </div>
            ) : (
              monthFolgas.map(folga => {
                const func = funcMap.get(folga.funcionarioId);
                const meta = FOLGA_TIPO_META[folga.tipo] || FOLGA_TIPO_META.outro;
                return (
                  <div
                    key={folga.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl border border-border hover:border-foreground/25 transition-colors gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border ${
                          folga.status === 'rejeitada'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                            : folga.status === 'pendente'
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {folga.status === 'aprovada' ? (
                          <CheckCircle className="w-4 h-4" />
                        ) : folga.status === 'rejeitada' ? (
                          <X className="w-4 h-4" />
                        ) : (
                          <Clock className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-foreground text-xs">{func?.nome || 'Desconhecido'}</span>
                          <span className="text-[11px] text-muted-foreground">{func?.setor || 'Geral'}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          {folga.status === 'pendente' && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-semibold">
                              Pendente
                            </span>
                          )}
                          {folga.status === 'rejeitada' && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold">
                              Rejeitada
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-1 flex flex-wrap items-center gap-3 tabular-nums">
                          <span>
                            Data: {formatDateBR(folga.data)}
                            {folga.dataFim ? ` até ${formatDateBR(folga.dataFim)}` : ''}
                          </span>
                          {folga.feriadoTrabalhado && (
                            <span className="text-orange-700 dark:text-orange-400 font-medium">
                              Feriado trab.: {formatDateBR(folga.feriadoTrabalhado)}
                            </span>
                          )}
                        </div>
                        {folga.observacao && (
                          <div className="text-[11px] text-muted-foreground mt-0.5">Obs: {folga.observacao}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                      {folga.status === 'pendente' && (
                        <>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => handleUpdateFolgaStatus(folga.id, 'aprovada')}
                            className="h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Aprovar
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => handleUpdateFolgaStatus(folga.id, 'rejeitada')}
                            className="h-8 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 text-[11px] font-semibold"
                          >
                            <X className="w-3.5 h-3.5" />
                            Rejeitar
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openFolgaModal(folga)}
                        title="Editar"
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeleteFolga(folga.id)}
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        title="Excluir"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* MODAL DE FOLGA */}
      <Dialog open={isFolgaModalOpen} onOpenChange={setIsFolgaModalOpen}>
        <DialogContent className="max-w-lg w-[calc(100%-2rem)] max-h-[92dvh] p-0 gap-0 flex flex-col overflow-hidden rounded-2xl">
          <DialogHeader className="px-5 py-4 border-b border-border bg-muted/50 shrink-0 pr-12">
            <DialogTitle className="text-sm font-bold text-foreground">
              {folgaId ? 'Editar Registro de Folga' : 'Lançar Folga / Ausência'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveFolga} className="p-5 space-y-4 overflow-y-auto flex-1 subtle-scrollbar">
            {validation?.blockingError && (
              <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 p-3 rounded-xl flex items-start gap-2 text-xs font-semibold">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{validation.blockingError}</span>
              </div>
            )}

            {validation && !validation.blockingError && validation.warnings.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 p-3 rounded-xl space-y-1 text-xs font-medium">
                {validation.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1">
              <Label className="block text-[11px] font-semibold text-muted-foreground">Colaborador *</Label>
              <Select
                value={folgaFuncId || '__none__'}
                onValueChange={v => setFolgaFuncId(v === '__none__' ? '' : v)}
              >
                <SelectTrigger className={inputCls}>
                  <SelectValue placeholder="Selecione o colaborador..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Selecione o colaborador...</SelectItem>
                  {activeFuncionarios.map(f => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome} — {f.setor} ({f.cargo})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!folgaId && (
              <div className="flex items-center gap-2 bg-muted p-1 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setIsBatchMode(false)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    !isBatchMode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                  }`}
                >
                  Data Única
                </button>
                <button
                  type="button"
                  onClick={() => setIsBatchMode(true)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    isBatchMode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                  }`}
                >
                  Várias Datas (Lote)
                </button>
              </div>
            )}

            {!isBatchMode ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="block text-[11px] font-semibold text-muted-foreground">Data *</Label>
                  <Input
                    type="date"
                    required
                    value={folgaData}
                    onChange={e => setFolgaData(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="block text-[11px] font-semibold text-muted-foreground">Situação</Label>
                  <Select
                    value={folgaStatus}
                    onValueChange={v => setFolgaStatus(v as Folga['status'])}
                  >
                    <SelectTrigger className={inputCls}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="aprovada">Aprovada</SelectItem>
                      <SelectItem value="pendente">Pendente de Aprovação</SelectItem>
                      <SelectItem value="rejeitada">Rejeitada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 p-3 rounded-xl border border-border bg-muted/40">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="block text-[11px] font-semibold text-muted-foreground">Adicionar Data</Label>
                    <div className="flex gap-1.5">
                      <Input
                        type="date"
                        value={batchDateInput}
                        onChange={e => setBatchDateInput(e.target.value)}
                        className={inputCls}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => addBatchDate(batchDateInput)}
                        className="h-9 px-3 rounded-lg text-xs font-semibold shrink-0"
                      >
                        Add
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="block text-[11px] font-semibold text-muted-foreground">Situação do Lote</Label>
                    <Select
                      value={folgaStatus === 'rejeitada' ? 'pendente' : folgaStatus}
                      onValueChange={v => setFolgaStatus(v as Folga['status'])}
                    >
                      <SelectTrigger className={inputCls}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="aprovada">Aprovada</SelectItem>
                        <SelectItem value="pendente">Pendente</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {folgaBatchDates.map(d => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-card border border-border text-[11px] font-semibold text-foreground tabular-nums"
                    >
                      {formatDateBR(d)}
                      <button
                        type="button"
                        onClick={() => setFolgaBatchDates(prev => prev.filter(x => x !== d))}
                        className="text-muted-foreground hover:text-destructive cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="block text-[11px] font-semibold text-muted-foreground">Tipo</Label>
                <Select
                  value={folgaTipo}
                  onValueChange={v => setFolgaTipo(v as Folga['tipo'])}
                >
                  <SelectTrigger className={inputCls}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="semana">Folga Semanal Padrão</SelectItem>
                    <SelectItem value="domingo">Folga de Domingo</SelectItem>
                    <SelectItem value="compensacao_feriado">Troca de Feriado Trabalhado</SelectItem>
                    <SelectItem value="ferias">Férias</SelectItem>
                    <SelectItem value="atestado">Atestado / Licença</SelectItem>
                    <SelectItem value="outro">Outro / Exceção</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {!isBatchMode && (folgaTipo === 'ferias' || folgaTipo === 'atestado') && (
                <div className="space-y-1">
                  <Label className="block text-[11px] font-semibold text-muted-foreground">Data Fim (Período)</Label>
                  <Input
                    type="date"
                    value={folgaDataFim}
                    onChange={e => setFolgaDataFim(e.target.value)}
                    className={inputCls}
                  />
                </div>
              )}

              {folgaTipo === 'compensacao_feriado' && (
                <div className="space-y-1">
                  <Label className="block text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                    Feriado Trabalhado *
                  </Label>
                  <Input
                    type="date"
                    required
                    value={folgaFeriado}
                    onChange={e => setFolgaFeriado(e.target.value)}
                    className={inputCls}
                  />
                </div>
              )}
            </div>

            {validation && (
              <div className="text-[11px] text-muted-foreground flex flex-wrap gap-3 tabular-nums">
                <span>
                  Domingos no mês: <strong className="text-foreground">{validation.domingosNoMes}/{validation.maxDomingos}</strong>
                </span>
                <span>
                  Semana no mês: <strong className="text-foreground">{validation.semanasNoMes}/{validation.maxSemanas}</strong>
                </span>
                {validation.maxSetorNoDia !== null && (
                  <span>
                    Ausentes no setor nessa data: <strong className="text-foreground">{validation.ausentesSetorNoDia}/{validation.maxSetorNoDia}</strong>
                  </span>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label className="block text-[11px] font-semibold text-muted-foreground">Observações (Opcional)</Label>
              <Textarea
                rows={2}
                value={folgaObs}
                onChange={e => setFolgaObs(e.target.value)}
                className="text-xs bg-muted/50 resize-none"
              />
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-border/70">
              {folgaId ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const targetId = folgaId;
                    setIsFolgaModalOpen(false);
                    void handleDeleteFolga(targetId);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 font-semibold text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </Button>
              ) : (
                <div />
              )}
              <Button
                type="submit"
                size="sm"
                disabled={!isBatchMode && Boolean(validation?.blockingError)}
                className="h-9 px-5 rounded-lg font-semibold text-xs"
              >
                <Check className="w-4 h-4" />
                {isBatchMode ? `Registrar (${folgaBatchDates.length})` : 'Salvar Folga'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {ConfirmDialogElement}
    </div>
  );
}

// ======================================================
// SUBCOMPONENTE: CALENDÁRIO MENSAL
// ======================================================
function CalendarView({
  year,
  month,
  todayISO,
  folgas,
  funcMap,
  sectorAlertsByDate,
  onEditFolga,
  onAddFolgaForDate,
  onDeleteFolga,
}: {
  year: number;
  month: number;
  todayISO: string;
  folgas: Folga[];
  funcMap: Map<string, Funcionario>;
  sectorAlertsByDate: Map<string, Array<{ setor: string; count: number; max: number }>>;
  onEditFolga: (f: Folga) => void;
  onAddFolgaForDate: (dateStr: string) => void;
  onDeleteFolga: (id: string) => void;
}) {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay();

  const blanks = Array.from({ length: firstDayOfMonth }, (_, i) => (
    <div key={`blank-${i}`} className="p-2 border-r border-b border-border/60 bg-muted/30" />
  ));

  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayFolgas = folgas.filter(f => isDateCoveredByFolga(f, dateStr));
    const isToday = dateStr === todayISO;
    const isSunday = new Date(year, month, d).getDay() === 0;
    const sectorAlerts = sectorAlertsByDate.get(dateStr);

    return (
      <div
        key={d}
        onClick={() => onAddFolgaForDate(dateStr)}
        className={`p-2 border-r border-b border-border/60 min-h-[112px] flex flex-col cursor-pointer transition-colors hover:bg-muted/50 group relative ${
          isToday ? 'bg-primary/5 dark:bg-primary/10' : isSunday ? 'bg-muted/40' : 'bg-card'
        }`}
      >
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-xs font-bold tabular-nums ${
                isToday
                  ? 'bg-primary text-primary-foreground px-2 py-0.5 rounded-md'
                  : isSunday
                  ? 'text-indigo-700 dark:text-indigo-400'
                  : 'text-muted-foreground'
              }`}
            >
              {d}
            </span>
            {sectorAlerts && sectorAlerts.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[9px] font-bold"
                title={sectorAlerts.map(a => `${a.setor}: ${a.count}/${a.max}`).join(', ')}
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                Setor
              </span>
            )}
          </div>
          <span className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-0.5 rounded bg-muted text-foreground">
            <Plus className="w-3 h-3" />
          </span>
        </div>

        <div className="flex-1 flex flex-col gap-1 overflow-y-auto max-h-[115px] pr-0.5">
          {dayFolgas.map(f => {
            const func = funcMap.get(f.funcionarioId);
            const meta = FOLGA_TIPO_META[f.tipo] || FOLGA_TIPO_META.outro;
            const pendingBorder = f.status === 'pendente' ? 'border-dashed' : '';
            return (
              <div
                key={f.id}
                onClick={e => {
                  e.stopPropagation();
                  onEditFolga(f);
                }}
                className={`group/badge text-[10px] px-2 py-1 rounded-md cursor-pointer border transition-colors flex items-center justify-between gap-1 ${meta.cellClass} ${pendingBorder}`}
                title={`${func?.nome || 'Desconhecido'} (${meta.shortLabel}) — ${f.status}`}
              >
                <span className="font-semibold truncate block flex-1">
                  {func?.nome?.split(' ').slice(0, 2).join(' ') || 'Desc.'}
                </span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDeleteFolga(f.id);
                  }}
                  className="opacity-100 sm:opacity-0 sm:group-hover/badge:opacity-100 p-0.5 hover:bg-rose-200/80 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 rounded shrink-0 cursor-pointer"
                  title="Remover folga"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  });

  return (
    <div className="overflow-x-auto subtle-scrollbar">
      <div className="min-w-[680px]">
        <div className="grid grid-cols-7 bg-muted/50 border-b border-border">
          {DAY_NAMES_SHORT.map((name, idx) => (
            <div
              key={name}
              className={`py-2.5 text-center text-[11px] font-bold uppercase tracking-wider ${
                idx === 0 ? 'text-indigo-700 dark:text-indigo-400' : 'text-muted-foreground'
              }`}
            >
              {name}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 auto-rows-fr">
          {blanks}
          {days}
        </div>
      </div>
    </div>
  );
}

// ======================================================
// SUBCOMPONENTE: MATRIZ DA ESCALA (COLABORADOR × DIAS)
// ======================================================
function MatrixView({
  year,
  month,
  todayISO,
  funcionarios,
  folgas,
  config,
  sectorAlertsByDate,
  onCellClick,
}: {
  year: number;
  month: number;
  todayISO: string;
  funcionarios: Funcionario[];
  folgas: Folga[];
  config: DPConfig;
  sectorAlertsByDate: Map<string, Array<{ setor: string; count: number; max: number }>>;
  onCellClick: (funcId: string, dateStr: string, existing?: Folga) => void;
}) {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysArr = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayOfWeek = new Date(year, month, d).getDay();
    return { d, dateStr, isSunday: dayOfWeek === 0, isToday: dateStr === todayISO };
  });

  if (funcionarios.length === 0) {
    return (
      <div className="p-10 text-center text-xs text-muted-foreground">
        Nenhum colaborador ativo encontrado para exibir na matriz.
      </div>
    );
  }

  return (
    <Table className="border-collapse text-[11px]">
      <TableHeader>
        <TableRow className="bg-muted/50 border-b border-border hover:bg-muted/50">
          <TableHead className="sticky left-0 z-10 bg-muted p-2.5 text-left font-bold text-foreground normal-case tracking-normal min-w-[190px] border-r border-border">
            Colaborador
          </TableHead>
          {daysArr.map(day => (
            <TableHead
              key={day.d}
              className={`p-1.5 text-center font-bold min-w-[32px] border-r border-border/50 tabular-nums normal-case tracking-normal ${
                day.isToday
                  ? 'bg-primary text-primary-foreground'
                  : day.isSunday
                  ? 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                  : 'text-muted-foreground'
              }`}
            >
              {day.d}
            </TableHead>
          ))}
          <TableHead className="p-2 text-center font-bold text-foreground normal-case tracking-normal min-w-[90px] bg-muted">
            Saldo Mês
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {funcionarios.map(fn => {
          const maxDom =
            fn.limiteDomingosMes !== null && fn.limiteDomingosMes !== undefined
              ? fn.limiteDomingosMes
              : config.maxDomingosMes;
          const maxSem =
            fn.limiteSemanasMes !== null && fn.limiteSemanasMes !== undefined
              ? fn.limiteSemanasMes
              : config.maxSemanasMes;

          const monthItems = folgas.filter(fl => {
            if (fl.funcionarioId !== fn.id || fl.status === 'rejeitada') return false;
            const dt = parseLocalDate(fl.data);
            return dt && dt.getFullYear() === year && dt.getMonth() === month;
          });
          const domCount = monthItems.filter(fl => fl.tipo === 'domingo').length;
          const semCount = monthItems.filter(fl => fl.tipo === 'semana').length;
          const exceeded = domCount > maxDom || semCount > maxSem;

          return (
            <TableRow key={fn.id}>
              <TableCell className="sticky left-0 z-10 bg-card p-2.5 border-r border-border">
                <div className="font-semibold text-foreground text-[11px] truncate max-w-[175px]">{fn.nome}</div>
                <div className="text-[10px] text-muted-foreground truncate max-w-[175px]">{fn.setor}</div>
              </TableCell>
              {daysArr.map(day => {
                const hit = folgas.find(
                  fl => fl.funcionarioId === fn.id && isDateCoveredByFolga(fl, day.dateStr)
                );
                const meta = hit ? FOLGA_TIPO_META[hit.tipo] || FOLGA_TIPO_META.outro : null;
                return (
                  <TableCell
                    key={day.d}
                    onClick={() => onCellClick(fn.id, day.dateStr, hit)}
                    className={`p-1 text-center border-r border-border/50 cursor-pointer transition-colors ${
                      day.isSunday && !hit ? 'bg-indigo-50/25 dark:bg-indigo-950/20' : ''
                    } hover:bg-muted`}
                    title={
                      hit
                        ? `${fn.nome} — ${meta?.label} (${hit.status})`
                        : `Lançar folga para ${fn.nome} em ${formatDateBR(day.dateStr)}`
                    }
                  >
                    {hit && meta && (
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-md border text-[10px] font-bold ${
                          meta.cellClass
                        } ${hit.status === 'pendente' ? 'border-dashed opacity-80' : ''}`}
                      >
                        {meta.matrixCode}
                      </span>
                    )}
                  </TableCell>
                );
              })}
              <TableCell className="p-2 text-center tabular-nums">
                <span
                  className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    exceeded
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      : 'bg-muted text-foreground'
                  }`}
                >
                  D {domCount}/{maxDom} · S {semCount}/{maxSem}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow className="bg-muted/50 border-t border-border hover:bg-muted/50">
          <TableCell className="sticky left-0 z-10 bg-muted p-2.5 text-[10px] font-bold text-muted-foreground border-r border-border">
            Total ausentes / dia
          </TableCell>
          {daysArr.map(day => {
            const count = funcionarios.filter(fn =>
              folgas.some(fl => fl.funcionarioId === fn.id && isDateCoveredByFolga(fl, day.dateStr))
            ).length;
            const hasAlert = sectorAlertsByDate.has(day.dateStr);
            return (
              <TableCell
                key={day.d}
                className={`p-1.5 text-center text-[10px] font-bold tabular-nums border-r border-border/50 ${
                  hasAlert ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300' : 'text-muted-foreground'
                }`}
              >
                {count > 0 ? count : '·'}
              </TableCell>
            );
          })}
          <TableCell className="p-2" />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
