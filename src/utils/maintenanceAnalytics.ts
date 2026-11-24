import { Chamado, Embarcacao, Fornecedor, Manutencao, ModalidadeCobrancaOS, OrigemServicoOS } from '../types';
import { getBoatCode } from './boatUtils';

export interface MaintenanceAnalyticsFilters {
  startDate?: string;
  endDate?: string;
  embarcacaoId?: string;
  fornecedorKey?: string;
  origem?: 'todas' | OrigemServicoOS;
  modalidade?: 'todas' | ModalidadeCobrancaOS;
}

export interface MaintenanceKPIs {
  totalOS: number;
  openOS: number;
  concludedOS: number;
  reprovadoOS: number;
  overdueOS: number;
  totalChamados: number;
  openChamados: number;
  revisoesCount: number;
  corretivasCount: number;
  achadosCount: number;
  danoIndividualCount: number;
  garantiaCount: number;
  custoRealConcluido: number;
  valorRepassadoConcluido: number;
  margemConcluida: number;
  margemPercentual: number;
  valorEmAberto: number;
  valorDanoIndividual: number;
  taxaAprovacao: number | null;
  avgDaysOrcamento: number | null;
  avgDaysAprovacao: number | null;
  avgDaysExecucao: number | null;
  avgDaysTotal: number | null;
  onTimeRate: number | null;
  totalBoatDowntimeDays: number;
}

export interface MonthlyMaintenancePoint {
  monthKey: string;
  label: string;
  totalOS: number;
  concludedOS: number;
  custoReal: number;
  valorRepassado: number;
  margem: number;
}

export interface OriginBreakdownItem {
  origem: OrigemServicoOS;
  label: string;
  count: number;
  valorRepassado: number;
  percentage: number;
}

export interface BoatMaintenanceSummary {
  embarcacaoId: string;
  boatCode: string;
  boatName: string;
  modelo: string;
  horasMotor: number;
  totalOS: number;
  openOS: number;
  concludedOS: number;
  openChamados: number;
  revisoesCount: number;
  danoCount: number;
  custoReal: number;
  valorRepassado: number;
  margem: number;
  downtimeDays: number;
  lastServiceDate: string | null;
}

export interface SupplierPerformanceItem {
  key: string;
  nome: string;
  totalOS: number;
  openOS: number;
  concludedOS: number;
  overdueOpenCount: number;
  custoReal: number;
  valorRepassado: number;
  margem: number;
  avgExecDays: number | null;
  onTimeRate: number | null;
}

export interface BoatDossierEntry {
  kind: 'os' | 'chamado';
  id: string;
  codigo: string;
  data: string;
  titulo: string;
  origemLabel: string;
  modalidadeLabel: string;
  fornecedorNome: string;
  status: string;
  prazoEntrega?: string;
  custoReal: number;
  valorRepassado: number;
  margem: number;
  osOrigemCodigo?: string;
}

export interface BoatConsolidatedDossier {
  boat: Embarcacao;
  boatCode: string;
  summary: BoatMaintenanceSummary;
  entries: BoatDossierEntry[];
}

const MONTHS_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractIsoYmd(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const ymdMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymdMatch) return ymdMatch[1];
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getRecordRefDateIso(os: Partial<Manutencao>): string {
  return (
    extractIsoYmd(os.dataConclusao) ||
    extractIsoYmd(os.dataSaida) ||
    extractIsoYmd(os.dataChamado) ||
    extractIsoYmd(os.createdAt)
  );
}

function parseYmdMidnightMs(ymd: string): number | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

export function diffDaysSafe(startIso?: string | null, endIso?: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startTrim = String(startIso).trim();
  const endTrim = String(endIso).trim();
  if (!startTrim || !endTrim) return null;

  if (startTrim.includes('T') && endTrim.includes('T')) {
    const startMs = new Date(startTrim).getTime();
    const endMs = new Date(endTrim).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
      if (endMs < startMs) return null;
      return (endMs - startMs) / (1000 * 60 * 60 * 24);
    }
  }

  const startYmd = extractIsoYmd(startTrim);
  const endYmd = extractIsoYmd(endTrim);
  if (!startYmd || !endYmd) return null;

  const sMid = parseYmdMidnightMs(startYmd);
  const eMid = parseYmdMidnightMs(endYmd);
  if (sMid === null || eMid === null || eMid < sMid) return null;
  return Math.round((eMid - sMid) / (1000 * 60 * 60 * 24));
}

function getEffectiveRepasse(os: Partial<Manutencao>): number {
  if (os.modalidadeCobranca === 'garantia_sem_custo') return 0;
  return Number(os.valorRepassado ?? os.orcamento ?? os.custoTotal ?? 0) || 0;
}

function getEffectiveCusto(os: Partial<Manutencao>): number {
  return Number(os.custoReal ?? os.custo ?? 0) || 0;
}

function resolveOrigemServico(os: Partial<Manutencao>): OrigemServicoOS {
  if (os.origemServico) return os.origemServico;
  if (os.categoria === 'revisao_periodica') return 'revisao_periodica';
  if (os.chamadoId) return 'chamado';
  return 'avulso';
}

export function resolveSupplierIdentity(
  os: Partial<Manutencao>,
  fornecedorMap: Map<string, Fornecedor>
): { key: string; nome: string } {
  if (os.fornecedorId) {
    const f = fornecedorMap.get(os.fornecedorId);
    const nome = f?.nomeFantasia || f?.razaoSocial || os.oficinaNome?.trim() || os.fornecedorId;
    return { key: os.fornecedorId, nome };
  }
  const cleanName = os.oficinaNome?.trim();
  if (cleanName) {
    return { key: `name:${cleanName.toLowerCase()}`, nome: cleanName };
  }
  return { key: '__sem_oficina__', nome: 'Sem oficina informada' };
}

function avgRounded(values: number[]): number | null {
  if (values.length === 0) return null;
  const avg = values.reduce((acc, v) => acc + v, 0) / values.length;
  return Number(avg.toFixed(1));
}

export function filterMaintenanceRecords(
  manutencoes: Manutencao[],
  chamados: Chamado[],
  filters: MaintenanceAnalyticsFilters
): { manutencoes: Manutencao[]; chamados: Chamado[] } {
  const start = filters.startDate?.trim() || '';
  const end = filters.endDate?.trim() || '';
  const boatFilter = filters.embarcacaoId && filters.embarcacaoId !== 'todas' ? filters.embarcacaoId : '';
  const fornFilter = filters.fornecedorKey && filters.fornecedorKey !== 'todos' ? filters.fornecedorKey : '';
  const origemFilter = filters.origem && filters.origem !== 'todas' ? filters.origem : '';
  const modFilter = filters.modalidade && filters.modalidade !== 'todas' ? filters.modalidade : '';

  const filteredOS = (manutencoes || []).filter((os) => {
    const refDate = getRecordRefDateIso(os);
    if (start && (!refDate || refDate < start)) return false;
    if (end && (!refDate || refDate > end)) return false;
    if (boatFilter && os.embarcacaoId !== boatFilter) return false;

    if (fornFilter) {
      const osNameKey = os.oficinaNome?.trim() ? `name:${os.oficinaNome.trim().toLowerCase()}` : '__sem_oficina__';
      const matchesId = os.fornecedorId === fornFilter;
      const matchesNameKey = osNameKey === fornFilter;
      const matchesRawName = os.oficinaNome?.trim().toLowerCase() === fornFilter.toLowerCase();
      if (!matchesId && !matchesNameKey && !matchesRawName) return false;
    }

    if (origemFilter && resolveOrigemServico(os) !== origemFilter) return false;
    if (modFilter && (os.modalidadeCobranca || 'rateio_cotistas') !== modFilter) return false;
    return true;
  });

  const filteredChamados = (chamados || []).filter((c) => {
    const refDate = extractIsoYmd(c.dataAbertura) || extractIsoYmd(c.createdAt);
    if (start && (!refDate || refDate < start)) return false;
    if (end && (!refDate || refDate > end)) return false;
    if (boatFilter && c.embarcacaoId !== boatFilter) return false;
    return true;
  });

  return { manutencoes: filteredOS, chamados: filteredChamados };
}

export function computeMaintenanceKPIs(
  manutencoes: Manutencao[],
  chamados: Chamado[],
  referenceTodayIso?: string
): MaintenanceKPIs {
  const todayIso = referenceTodayIso || getTodayLocalIso();
  const list = manutencoes || [];
  const chList = chamados || [];

  let openOS = 0;
  let concludedOS = 0;
  let reprovadoOS = 0;
  let overdueOS = 0;
  let revisoesCount = 0;
  let corretivasCount = 0;
  let achadosCount = 0;
  let danoIndividualCount = 0;
  let garantiaCount = 0;

  let custoRealConcluido = 0;
  let valorRepassadoConcluido = 0;
  let valorEmAberto = 0;
  let valorDanoIndividual = 0;

  let approvalEligibleApproved = 0;
  let approvalEligibleRejected = 0;

  const daysOrcamento: number[] = [];
  const daysAprovacao: number[] = [];
  const daysExecucao: number[] = [];
  const daysTotal: number[] = [];

  let onTimeChecked = 0;
  let onTimeMet = 0;
  let totalBoatDowntimeDays = 0;

  for (const os of list) {
    const isConcluded = os.status === 'concluido';
    const isReprovado = os.status === 'reprovado';
    const isOpen = !isConcluded && !isReprovado;

    if (isConcluded) concludedOS++;
    else if (isReprovado) reprovadoOS++;
    else openOS++;

    const prazoStr = extractIsoYmd(os.prazoEntrega || os.previsaoTermino);
    if (isOpen && prazoStr && prazoStr < todayIso) {
      overdueOS++;
    }

    const origem = resolveOrigemServico(os);
    if (origem === 'revisao_periodica' || os.categoria === 'revisao_periodica') revisoesCount++;
    else corretivasCount++;
    if (origem === 'achado_revisao') achadosCount++;

    const mod = os.modalidadeCobranca || 'rateio_cotistas';
    if (mod === 'dano_individual') danoIndividualCount++;
    if (mod === 'garantia_sem_custo') garantiaCount++;

    const repasse = getEffectiveRepasse(os);
    const custo = getEffectiveCusto(os);

    if (isConcluded) {
      custoRealConcluido += custo;
      valorRepassadoConcluido += repasse;
    } else if (isOpen) {
      valorEmAberto += repasse;
    }

    if (!isReprovado && mod === 'dano_individual') {
      valorDanoIndividual += repasse;
    }

    if (os.requerAprovacao !== false) {
      if (isReprovado) {
        approvalEligibleRejected++;
      } else if (
        os.orcamentoAprovado === true ||
        os.orcamentoStatus === 'aprovado' ||
        os.status === 'aguardando_peca' ||
        os.status === 'em_execucao' ||
        isConcluded
      ) {
        approvalEligibleApproved++;
      }
    }

    const startRef = os.createdAt || os.dataChamado || os.dataSaida;
    const dOrc = diffDaysSafe(startRef, os.dataEnvioOrcamento);
    if (dOrc !== null) daysOrcamento.push(dOrc);

    const dApr = diffDaysSafe(os.dataEnvioOrcamento, os.dataAprovacao);
    if (dApr !== null) daysAprovacao.push(dApr);

    const execStart = os.dataInicioServico || os.dataEntradaOficina || os.dataAprovacao;
    const dExec = isConcluded ? diffDaysSafe(execStart, os.dataConclusao) : null;
    if (dExec !== null) daysExecucao.push(dExec);

    const dTot = isConcluded ? diffDaysSafe(startRef, os.dataConclusao) : null;
    if (dTot !== null) daysTotal.push(dTot);

    if (isConcluded && prazoStr && os.dataConclusao) {
      const conclYmd = extractIsoYmd(os.dataConclusao);
      if (conclYmd) {
        onTimeChecked++;
        if (conclYmd <= prazoStr) onTimeMet++;
      }
    }

    const modo = os.modoBloqueio || 'imediato';
    if (!isReprovado && modo !== 'nao_bloqueia') {
      const legacyStart = modo === 'na_execucao'
        ? (os.dataInicioServico || os.dataEntradaOficina || (isOpen && os.status === 'em_execucao' ? os.dataSaida : undefined))
        : (os.dataSaida || os.createdAt);
      const blockStart = os.dataInicioBloqueio || legacyStart;
      const blockEnd = os.dataFimBloqueio || (isConcluded ? os.dataConclusao : todayIso);
      const dDown = diffDaysSafe(blockStart, blockEnd);
      if (dDown !== null) {
        totalBoatDowntimeDays += dDown;
      }
    }
  }

  const margemConcluida = valorRepassadoConcluido - custoRealConcluido;
  const margemPercentual = custoRealConcluido > 0
    ? Number(((margemConcluida / custoRealConcluido) * 100).toFixed(1))
    : 0;

  const approvalDenom = approvalEligibleApproved + approvalEligibleRejected;
  const taxaAprovacao = approvalDenom > 0
    ? Number(((approvalEligibleApproved / approvalDenom) * 100).toFixed(1))
    : null;

  const onTimeRate = onTimeChecked > 0
    ? Number(((onTimeMet / onTimeChecked) * 100).toFixed(1))
    : null;

  const openChamados = chList.filter(c => c.status === 'pendente' || c.status === 'em_analise').length;

  return {
    totalOS: list.length,
    openOS,
    concludedOS,
    reprovadoOS,
    overdueOS,
    totalChamados: chList.length,
    openChamados,
    revisoesCount,
    corretivasCount,
    achadosCount,
    danoIndividualCount,
    garantiaCount,
    custoRealConcluido: Number(custoRealConcluido.toFixed(2)),
    valorRepassadoConcluido: Number(valorRepassadoConcluido.toFixed(2)),
    margemConcluida: Number(margemConcluida.toFixed(2)),
    margemPercentual,
    valorEmAberto: Number(valorEmAberto.toFixed(2)),
    valorDanoIndividual: Number(valorDanoIndividual.toFixed(2)),
    taxaAprovacao,
    avgDaysOrcamento: avgRounded(daysOrcamento),
    avgDaysAprovacao: avgRounded(daysAprovacao),
    avgDaysExecucao: avgRounded(daysExecucao),
    avgDaysTotal: avgRounded(daysTotal),
    onTimeRate,
    totalBoatDowntimeDays: Number(totalBoatDowntimeDays.toFixed(1)),
  };
}

export function buildMonthlyTrend(manutencoes: Manutencao[], maxMonths = 12): MonthlyMaintenancePoint[] {
  const map = new Map<string, { totalOS: number; concludedOS: number; custoReal: number; valorRepassado: number }>();

  for (const os of manutencoes || []) {
    if (os.status === 'reprovado') continue;
    const ref = getRecordRefDateIso(os);
    if (!ref || ref.length < 7) continue;
    const monthKey = ref.slice(0, 7);
    const current = map.get(monthKey) || { totalOS: 0, concludedOS: 0, custoReal: 0, valorRepassado: 0 };
    current.totalOS++;
    if (os.status === 'concluido') current.concludedOS++;
    current.custoReal += getEffectiveCusto(os);
    current.valorRepassado += getEffectiveRepasse(os);
    map.set(monthKey, current);
  }

  const keys = Array.from(map.keys()).sort();
  const slicedKeys = maxMonths > 0 ? keys.slice(-maxMonths) : keys;

  return slicedKeys.map((monthKey) => {
    const [y, m] = monthKey.split('-');
    const monthIdx = Math.max(0, Math.min(11, (parseInt(m, 10) || 1) - 1));
    const entry = map.get(monthKey)!;
    const custoReal = Number(entry.custoReal.toFixed(2));
    const valorRepassado = Number(entry.valorRepassado.toFixed(2));
    return {
      monthKey,
      label: `${MONTHS_PT[monthIdx]}/${y.slice(2)}`,
      totalOS: entry.totalOS,
      concludedOS: entry.concludedOS,
      custoReal,
      valorRepassado,
      margem: Number((valorRepassado - custoReal).toFixed(2)),
    };
  });
}

export function buildOriginBreakdown(manutencoes: Manutencao[]): OriginBreakdownItem[] {
  const labels: Record<OrigemServicoOS, string> = {
    chamado: 'Chamados (Avaria / Solicitação)',
    revisao_periodica: 'Revisões Periódicas (Horímetro)',
    achado_revisao: 'Achados / Serviços Extras',
    avulso: 'OS Diretas / Avulsas',
  };
  const order: OrigemServicoOS[] = ['chamado', 'revisao_periodica', 'achado_revisao', 'avulso'];
  const counts = new Map<OrigemServicoOS, { count: number; valorRepassado: number }>();
  order.forEach(o => counts.set(o, { count: 0, valorRepassado: 0 }));

  const validList = (manutencoes || []).filter(m => m.status !== 'reprovado');
  for (const os of validList) {
    const orig = resolveOrigemServico(os);
    const cur = counts.get(orig) || { count: 0, valorRepassado: 0 };
    cur.count++;
    cur.valorRepassado += getEffectiveRepasse(os);
    counts.set(orig, cur);
  }

  const total = validList.length;
  return order.map((origem) => {
    const item = counts.get(origem)!;
    return {
      origem,
      label: labels[origem],
      count: item.count,
      valorRepassado: Number(item.valorRepassado.toFixed(2)),
      percentage: total > 0 ? Number(((item.count / total) * 100).toFixed(1)) : 0,
    };
  });
}

export function buildBoatRanking(
  manutencoes: Manutencao[],
  chamados: Chamado[],
  embarcacoes: Embarcacao[],
  referenceTodayIso?: string
): BoatMaintenanceSummary[] {
  const todayIso = referenceTodayIso || getTodayLocalIso();
  const boatMap = new Map<string, Embarcacao>();
  for (const b of embarcacoes || []) {
    boatMap.set(b.id, b);
  }

  const allBoatIds = new Set<string>();
  (embarcacoes || []).forEach(b => allBoatIds.add(b.id));
  (manutencoes || []).forEach(m => m.embarcacaoId && allBoatIds.add(m.embarcacaoId));
  (chamados || []).forEach(c => c.embarcacaoId && allBoatIds.add(c.embarcacaoId));

  const summaries: BoatMaintenanceSummary[] = [];

  for (const boatId of allBoatIds) {
    const boat = boatMap.get(boatId);
    const boatOS = (manutencoes || []).filter(m => m.embarcacaoId === boatId);
    const boatChamados = (chamados || []).filter(c => c.embarcacaoId === boatId);
    if (boatOS.length === 0 && boatChamados.length === 0) continue;

    let openOS = 0;
    let concludedOS = 0;
    let revisoesCount = 0;
    let danoCount = 0;
    let custoReal = 0;
    let valorRepassado = 0;
    let downtimeDays = 0;
    let lastServiceDate: string | null = null;

    for (const os of boatOS) {
      if (os.status === 'concluido') concludedOS++;
      else if (os.status !== 'reprovado') openOS++;

      if (resolveOrigemServico(os) === 'revisao_periodica' || os.categoria === 'revisao_periodica') {
        revisoesCount++;
      }
      if (os.modalidadeCobranca === 'dano_individual') {
        danoCount++;
      }
      if (os.status !== 'reprovado') {
        custoReal += getEffectiveCusto(os);
        valorRepassado += getEffectiveRepasse(os);

        const modo = os.modoBloqueio || 'imediato';
        if (modo !== 'nao_bloqueia') {
          const legacyStart = modo === 'na_execucao'
            ? (os.dataInicioServico || os.dataEntradaOficina)
            : (os.dataSaida || os.createdAt);
          const bStart = os.dataInicioBloqueio || legacyStart;
          const bEnd = os.dataFimBloqueio || (os.status === 'concluido' ? os.dataConclusao : todayIso);
          const dDown = diffDaysSafe(bStart, bEnd);
          if (dDown !== null) downtimeDays += dDown;
        }
      }

      const ref = getRecordRefDateIso(os);
      if (ref && (!lastServiceDate || ref > lastServiceDate)) {
        lastServiceDate = ref;
      }
    }

    const openChamados = boatChamados.filter(c => c.status === 'pendente' || c.status === 'em_analise').length;

    summaries.push({
      embarcacaoId: boatId,
      boatCode: boat ? getBoatCode(boat) : boatId,
      boatName: boat?.nome || boatId,
      modelo: boat?.modelo || (boat?.tipo === 'jet' ? 'Jet Ski' : 'Lancha'),
      horasMotor: Number(boat?.horasMotor) || 0,
      totalOS: boatOS.length,
      openOS,
      concludedOS,
      openChamados,
      revisoesCount,
      danoCount,
      custoReal: Number(custoReal.toFixed(2)),
      valorRepassado: Number(valorRepassado.toFixed(2)),
      margem: Number((valorRepassado - custoReal).toFixed(2)),
      downtimeDays: Number(downtimeDays.toFixed(1)),
      lastServiceDate,
    });
  }

  return summaries.sort((a, b) => {
    if (b.valorRepassado !== a.valorRepassado) return b.valorRepassado - a.valorRepassado;
    return b.totalOS - a.totalOS;
  });
}

export function buildSupplierPerformance(
  manutencoes: Manutencao[],
  fornecedores: Fornecedor[],
  referenceTodayIso?: string
): SupplierPerformanceItem[] {
  const todayIso = referenceTodayIso || getTodayLocalIso();
  const fornMap = new Map<string, Fornecedor>();
  for (const f of fornecedores || []) {
    fornMap.set(f.id, f);
  }

  const acc = new Map<string, {
    key: string;
    nome: string;
    totalOS: number;
    openOS: number;
    concludedOS: number;
    overdueOpenCount: number;
    custoReal: number;
    valorRepassado: number;
    execDays: number[];
    onTimeTotal: number;
    onTimeMet: number;
  }>();

  for (const os of manutencoes || []) {
    const { key, nome } = resolveSupplierIdentity(os, fornMap);
    const cur = acc.get(key) || {
      key,
      nome,
      totalOS: 0,
      openOS: 0,
      concludedOS: 0,
      overdueOpenCount: 0,
      custoReal: 0,
      valorRepassado: 0,
      execDays: [],
      onTimeTotal: 0,
      onTimeMet: 0,
    };

    cur.totalOS++;
    const isConcluded = os.status === 'concluido';
    const isReprovado = os.status === 'reprovado';
    const isOpen = !isConcluded && !isReprovado;

    if (isConcluded) cur.concludedOS++;
    else if (isOpen) cur.openOS++;

    const prazo = extractIsoYmd(os.prazoEntrega || os.previsaoTermino);
    if (isOpen && prazo && prazo < todayIso) {
      cur.overdueOpenCount++;
    }

    if (!isReprovado) {
      cur.custoReal += getEffectiveCusto(os);
      cur.valorRepassado += getEffectiveRepasse(os);
    }

    if (isConcluded) {
      const execStart = os.dataInicioServico || os.dataEntradaOficina || os.dataAprovacao;
      const dExec = diffDaysSafe(execStart, os.dataConclusao);
      if (dExec !== null) cur.execDays.push(dExec);

      if (prazo && os.dataConclusao) {
        const concl = extractIsoYmd(os.dataConclusao);
        if (concl) {
          cur.onTimeTotal++;
          if (concl <= prazo) cur.onTimeMet++;
        }
      }
    }

    acc.set(key, cur);
  }

  return Array.from(acc.values())
    .map((item) => ({
      key: item.key,
      nome: item.nome,
      totalOS: item.totalOS,
      openOS: item.openOS,
      concludedOS: item.concludedOS,
      overdueOpenCount: item.overdueOpenCount,
      custoReal: Number(item.custoReal.toFixed(2)),
      valorRepassado: Number(item.valorRepassado.toFixed(2)),
      margem: Number((item.valorRepassado - item.custoReal).toFixed(2)),
      avgExecDays: avgRounded(item.execDays),
      onTimeRate: item.onTimeTotal > 0 ? Number(((item.onTimeMet / item.onTimeTotal) * 100).toFixed(1)) : null,
    }))
    .sort((a, b) => b.totalOS - a.totalOS || b.valorRepassado - a.valorRepassado);
}

export function buildBoatConsolidatedDossier(
  embarcacaoId: string,
  manutencoes: Manutencao[],
  chamados: Chamado[],
  embarcacoes: Embarcacao[],
  fornecedores: Fornecedor[],
  referenceTodayIso?: string
): BoatConsolidatedDossier | null {
  const boat = (embarcacoes || []).find(b => b.id === embarcacaoId);
  if (!boat) return null;

  const fornMap = new Map<string, Fornecedor>();
  (fornecedores || []).forEach(f => fornMap.set(f.id, f));

  const osMap = new Map<string, Manutencao>();
  (manutencoes || []).forEach(m => osMap.set(m.id, m));

  const ranking = buildBoatRanking(manutencoes, chamados, [boat], referenceTodayIso);
  const summary: BoatMaintenanceSummary = ranking[0] || {
    embarcacaoId: boat.id,
    boatCode: getBoatCode(boat),
    boatName: boat.nome,
    modelo: boat.modelo || (boat.tipo === 'jet' ? 'Jet Ski' : 'Lancha'),
    horasMotor: Number(boat.horasMotor) || 0,
    totalOS: 0,
    openOS: 0,
    concludedOS: 0,
    openChamados: 0,
    revisoesCount: 0,
    danoCount: 0,
    custoReal: 0,
    valorRepassado: 0,
    margem: 0,
    downtimeDays: 0,
    lastServiceDate: null,
  };

  const origemLabels: Record<OrigemServicoOS, string> = {
    chamado: 'Chamado',
    revisao_periodica: 'Revisão Periódica',
    achado_revisao: 'Achado / Extra',
    avulso: 'OS Direta',
  };

  const modLabels: Record<ModalidadeCobrancaOS, string> = {
    rateio_cotistas: 'Rateio Cotistas',
    dano_individual: 'Dano Individual',
    garantia_sem_custo: 'Garantia / Sem Custo',
  };

  const entries: BoatDossierEntry[] = [];

  for (const os of (manutencoes || []).filter(m => m.embarcacaoId === embarcacaoId)) {
    const { nome: fornecedorNome } = resolveSupplierIdentity(os, fornMap);
    const orig = resolveOrigemServico(os);
    const mod = os.modalidadeCobranca || 'rateio_cotistas';
    const custoReal = os.status === 'reprovado' ? 0 : getEffectiveCusto(os);
    const valorRepassado = os.status === 'reprovado' ? 0 : getEffectiveRepasse(os);
    const parent = os.osOrigemId ? osMap.get(os.osOrigemId) : undefined;

    entries.push({
      kind: 'os',
      id: os.id,
      codigo: os.codigoOS || os.id.slice(0, 8),
      data: getRecordRefDateIso(os),
      titulo: os.tituloChamado || os.titulo || 'Serviço de Manutenção',
      origemLabel: origemLabels[orig],
      modalidadeLabel: modLabels[mod],
      fornecedorNome,
      status: os.status,
      prazoEntrega: extractIsoYmd(os.prazoEntrega || os.previsaoTermino) || undefined,
      custoReal,
      valorRepassado,
      margem: Number((valorRepassado - custoReal).toFixed(2)),
      osOrigemCodigo: parent?.codigoOS,
    });
  }

  for (const ch of (chamados || []).filter(c => c.embarcacaoId === embarcacaoId && !c.osId && (!c.osIds || c.osIds.length === 0))) {
    entries.push({
      kind: 'chamado',
      id: ch.id,
      codigo: ch.codigoChamado || ch.id.slice(0, 8),
      data: extractIsoYmd(ch.dataAbertura) || extractIsoYmd(ch.createdAt),
      titulo: ch.titulo,
      origemLabel: `Chamado (${ch.solicitanteNome || ch.solicitanteTipo})`,
      modalidadeLabel: ch.possivelDanoCliente ? 'Possível Dano' : 'Triagem',
      fornecedorNome: '—',
      status: ch.status,
      custoReal: 0,
      valorRepassado: 0,
      margem: 0,
    });
  }

  entries.sort((a, b) => (b.data || '').localeCompare(a.data || ''));

  return {
    boat,
    boatCode: getBoatCode(boat),
    summary,
    entries,
  };
}
