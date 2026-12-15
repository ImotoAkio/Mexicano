import {
  DPConfig,
  Folga,
  Funcionario,
  FuncionarioDocumento,
  FuncionarioOcorrencia,
  Turno,
} from '../types';
import { getAdminToken } from '../db';

export const DEFAULT_DP_CONFIG: DPConfig = {
  maxDomingosMes: 1,
  maxSemanasMes: 2,
  bloquearDuplicidadeMesmaData: true,
  alertarCoberturaPorSetor: true,
  maxAusentesPorSetor: {
    Administrativo: 1,
    Operacional: 2,
    Marina: 2,
    Manutenção: 1,
    Atendimento: 1,
    'Serviços Gerais': 1,
    Comercial: 1,
    Financeiro: 1,
  },
  diasAvisoExperiencia: 15,
  diasAvisoDocumentos: 30,
  setores: [
    'Administrativo',
    'Operacional',
    'Marina',
    'Manutenção',
    'Atendimento',
    'Serviços Gerais',
    'Comercial',
    'Financeiro',
  ],
};

export const STATUS_FUNCIONARIO_META: Record<
  NonNullable<Funcionario['status']>,
  { label: string; pillClass: string; dotClass: string }
> = {
  ativo: {
    label: 'Ativo',
    pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  experiencia: {
    label: 'Experiência',
    pillClass: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  ferias: {
    label: 'Férias',
    pillClass: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  afastado: {
    label: 'Afastado',
    pillClass: 'bg-orange-50 text-orange-700 border-orange-200',
    dotClass: 'bg-orange-500',
  },
  desligado: {
    label: 'Desligado',
    pillClass: 'bg-stone-100 text-stone-600 border-stone-200',
    dotClass: 'bg-stone-400',
  },
};

export const FOLGA_TIPO_META: Record<
  Folga['tipo'],
  { label: string; shortLabel: string; matrixCode: string; badgeClass: string; cellClass: string }
> = {
  semana: {
    label: 'Folga Semanal',
    shortLabel: 'Semana',
    matrixCode: 'S',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    cellClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
  },
  domingo: {
    label: 'Folga de Domingo',
    shortLabel: 'Domingo',
    matrixCode: 'D',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    cellClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100',
  },
  compensacao_feriado: {
    label: 'Troca de Feriado',
    shortLabel: 'Feriado',
    matrixCode: 'F',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
    cellClass: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100',
  },
  ferias: {
    label: 'Férias',
    shortLabel: 'Férias',
    matrixCode: 'FE',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    cellClass: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
  },
  atestado: {
    label: 'Atestado / Licença',
    shortLabel: 'Atestado',
    matrixCode: 'AT',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    cellClass: 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100',
  },
  outro: {
    label: 'Outro / Exceção',
    shortLabel: 'Outro',
    matrixCode: 'O',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
    cellClass: 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200',
  },
};

export const DOCUMENTO_CATEGORIAS = [
  'RG / CPF',
  'CNH',
  'CHA / Arrais',
  'ASO / Exame Médico',
  'Contrato de Trabalho',
  'Comprovante de Residência',
  'Atestado Médico',
  'Certificado / Curso',
  'Outros',
];

export const OCORRENCIA_TIPOS: Array<{
  value: FuncionarioOcorrencia['tipo'];
  label: string;
  pillClass: string;
}> = [
  { value: 'admissao', label: 'Admissão / Integração', pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'ferias', label: 'Férias', pillClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  { value: 'atestado', label: 'Atestado / Licença', pillClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  { value: 'elogio', label: 'Elogio / Reconhecimento', pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { value: 'reajuste', label: 'Reajuste Salarial', pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'promocao', label: 'Promoção / Mudança de Cargo', pillClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'advertencia', label: 'Advertência / Alinhamento', pillClass: 'bg-red-50 text-red-700 border-red-200' },
  { value: 'afastamento', label: 'Afastamento', pillClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  { value: 'desligamento', label: 'Desligamento', pillClass: 'bg-stone-200 text-stone-800 border-stone-300' },
  { value: 'anotacao', label: 'Anotação Geral', pillClass: 'bg-stone-100 text-stone-700 border-stone-200' },
];

export const DIAS_SEMANA_TURNOS = [
  { dia: 1, short: 'Seg', label: 'Segunda-feira' },
  { dia: 2, short: 'Ter', label: 'Terça-feira' },
  { dia: 3, short: 'Qua', label: 'Quarta-feira' },
  { dia: 4, short: 'Qui', label: 'Quinta-feira' },
  { dia: 5, short: 'Sex', label: 'Sexta-feira' },
  { dia: 6, short: 'Sáb', label: 'Sábado' },
  { dia: 0, short: 'Dom', label: 'Domingo' },
];

// ---- Datas locais sem bug de fuso horário ----
export function parseLocalDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const clean = String(dateStr).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m, d, 0, 0, 0, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(clean);
  return isNaN(dt.getTime()) ? null : dt;
}

export function formatDateBR(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const dt = parseLocalDate(dateStr);
  if (!dt) return dateStr;
  return dt.toLocaleDateString('pt-BR');
}

export function getTodayLocalISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function toLocalISODate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function daysUntil(dateStr?: string | null): number | null {
  const dt = parseLocalDate(dateStr);
  if (!dt) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = dt.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getExpiryStatus(
  dateStr?: string | null,
  warningDays = 30
): { state: 'ok' | 'warning' | 'expired' | 'none'; days: number | null; label: string } {
  const diff = daysUntil(dateStr);
  if (diff === null) return { state: 'none', days: null, label: 'Sem validade' };
  if (diff < 0) return { state: 'expired', days: diff, label: `Vencido há ${Math.abs(diff)}d` };
  if (diff === 0) return { state: 'warning', days: 0, label: 'Vence hoje' };
  if (diff <= warningDays) return { state: 'warning', days: diff, label: `Vence em ${diff}d` };
  return { state: 'ok', days: diff, label: 'Válido' };
}

export function calcTempoCasa(admissaoStr?: string | null): string {
  const start = parseLocalDate(admissaoStr);
  if (!start) return '—';
  const now = new Date();
  let years = now.getFullYear() - start.getFullYear();
  let months = now.getMonth() - start.getMonth();
  if (now.getDate() < start.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return 'Admissão futura';
  if (years === 0 && months === 0) {
    const days = Math.max(0, Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    return `${days} dia${days === 1 ? '' : 's'}`;
  }
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ano${years > 1 ? 's' : ''}`);
  if (months > 0) parts.push(`${months} ${months > 1 ? 'meses' : 'mês'}`);
  return parts.join(' e ');
}

// ---- Texto, Máscaras e Formatação ----
export function normalizeText(text?: string | null): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function formatCPF(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
}

export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 10) {
    return digits
      .replace(/^(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '($1) $2')
    .replace(/(\d{5})(\d)/, '$1-$2');
}

export function formatCEP(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.replace(/^(\d{5})(\d)/, '$1-$2');
}

export function normalizeSalaryDisplay(raw?: string | null): string {
  if (!raw) return '—';
  const cleaned = String(raw).trim();
  if (!cleaned) return '—';
  // Remove prefixos R$ repetidos
  const noPrefix = cleaned.replace(/^(R\$\s*)+/i, '').trim();
  if (!noPrefix) return '—';
  // Se já está no formato brasileiro (1.234,56 ou 2500,00)
  if (/^\d{1,3}(\.\d{3})*(,\d{2})?$/.test(noPrefix) || /^\d+(,\d{1,2})$/.test(noPrefix)) {
    return `R$ ${noPrefix}`;
  }
  const numeric = Number(noPrefix.replace(/[^\d.-]/g, ''));
  if (!isNaN(numeric) && numeric > 0) {
    return numeric.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  return `R$ ${noPrefix}`;
}

export function getWhatsAppLink(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}`;
}

// ---- Presets de Escala / Turnos ----
export function getTurnosPreset(escalaTipo: Funcionario['escalaTipo']): Turno[] {
  if (escalaTipo === '5x2') {
    return [1, 2, 3, 4, 5].map(dia => ({
      dia,
      entrada: '08:00',
      pausaInicio: '12:00',
      pausaFim: '13:00',
      saida: '17:48',
    }));
  }
  if (escalaTipo === '6x1') {
    return [1, 2, 3, 4, 5, 6].map(dia => ({
      dia,
      entrada: '08:00',
      pausaInicio: '12:00',
      pausaFim: '13:00',
      saida: dia === 6 ? '12:00' : '17:00',
    }));
  }
  if (escalaTipo === '12x36') {
    return [1, 3, 5, 0].map(dia => ({
      dia,
      entrada: '07:00',
      pausaInicio: '12:00',
      pausaFim: '13:00',
      saida: '19:00',
    }));
  }
  return [];
}

// ---- Validação de Regras de Folga ----
export interface FolgaValidationResult {
  blockingError: string | null;
  warnings: string[];
  domingosNoMes: number;
  semanasNoMes: number;
  maxDomingos: number;
  maxSemanas: number;
  ausentesSetorNoDia: number;
  maxSetorNoDia: number | null;
}

export function isDateCoveredByFolga(folga: Folga, dateStr: string): boolean {
  if (folga.status === 'rejeitada') return false;
  if (folga.data === dateStr) return true;
  if (folga.dataFim && folga.data <= dateStr && dateStr <= folga.dataFim) return true;
  return false;
}

export function validateFolgaAgainstRules(params: {
  funcionario: Funcionario | undefined;
  funcionarios: Funcionario[];
  folgas: Folga[];
  config: DPConfig;
  data: string;
  tipo: Folga['tipo'];
  status: Folga['status'];
  editingFolgaId?: string;
}): FolgaValidationResult {
  const { funcionario, funcionarios, folgas, config, data, tipo, status, editingFolgaId } = params;
  const warnings: string[] = [];
  let blockingError: string | null = null;

  const maxDomingos =
    funcionario?.limiteDomingosMes !== null && funcionario?.limiteDomingosMes !== undefined
      ? funcionario.limiteDomingosMes
      : config.maxDomingosMes;
  const maxSemanas =
    funcionario?.limiteSemanasMes !== null && funcionario?.limiteSemanasMes !== undefined
      ? funcionario.limiteSemanasMes
      : config.maxSemanasMes;

  const dateObj = parseLocalDate(data);
  if (!funcionario || !dateObj || status === 'rejeitada') {
    return {
      blockingError: null,
      warnings: [],
      domingosNoMes: 0,
      semanasNoMes: 0,
      maxDomingos,
      maxSemanas,
      ausentesSetorNoDia: 0,
      maxSetorNoDia: null,
    };
  }

  const mes = dateObj.getMonth();
  const ano = dateObj.getFullYear();
  const isSunday = dateObj.getDay() === 0;

  // 1. Duplicidade na mesma data
  const sameDayDup = folgas.find(
    f => f.id !== editingFolgaId && f.funcionarioId === funcionario.id && isDateCoveredByFolga(f, data)
  );
  if (sameDayDup) {
    const msg = `${funcionario.nome} já possui uma folga/ausência registrada em ${formatDateBR(data)}.`;
    if (config.bloquearDuplicidadeMesmaData) {
      blockingError = msg;
    } else {
      warnings.push(msg);
    }
  }

  // 2. Domingo em dia útil
  if (tipo === 'domingo' && !isSunday) {
    warnings.push('A data selecionada não cai em um Domingo.');
  }

  // 3. Limite mensal (Domingos / Semana)
  const folgasMesFunc = folgas.filter(f => {
    if (f.id === editingFolgaId) return false;
    if (f.funcionarioId !== funcionario.id) return false;
    if (f.status === 'rejeitada') return false;
    const fDate = parseLocalDate(f.data);
    return fDate && fDate.getMonth() === mes && fDate.getFullYear() === ano;
  });

  const domingosNoMes = folgasMesFunc.filter(f => f.tipo === 'domingo').length;
  const semanasNoMes = folgasMesFunc.filter(f => f.tipo === 'semana').length;

  if (tipo === 'domingo' && domingosNoMes >= maxDomingos) {
    warnings.push(
      `Limite mensal de domingos atingido: ${domingosNoMes}/${maxDomingos} folga(s) de domingo neste mês.`
    );
  }
  if (tipo === 'semana' && semanasNoMes >= maxSemanas) {
    warnings.push(
      `Limite mensal de folgas semanais atingido: ${semanasNoMes}/${maxSemanas} folga(s) na semana neste mês.`
    );
  }

  // 4. Cobertura mínima por setor
  const setor = funcionario.setor || 'Geral';
  const maxSetor = config.maxAusentesPorSetor?.[setor] ?? null;
  const funcSetorIds = new Set(
    funcionarios.filter(fn => fn.setor === setor && fn.status !== 'desligado').map(fn => fn.id)
  );
  const ausentesSetorNoDia = folgas.filter(
    f =>
      f.id !== editingFolgaId &&
      f.funcionarioId !== funcionario.id &&
      funcSetorIds.has(f.funcionarioId) &&
      isDateCoveredByFolga(f, data)
  ).length;

  if (config.alertarCoberturaPorSetor && maxSetor !== null && ausentesSetorNoDia + 1 > maxSetor) {
    warnings.push(
      `Alerta de cobertura no setor "${setor}": com este registro serão ${ausentesSetorNoDia + 1} ausentes em ${formatDateBR(data)} (limite configurado: ${maxSetor}).`
    );
  }

  return {
    blockingError,
    warnings,
    domingosNoMes,
    semanasNoMes,
    maxDomingos,
    maxSemanas,
    ausentesSetorNoDia,
    maxSetorNoDia: maxSetor,
  };
}

// ---- Alertas Consolidados do DP ----
export interface DPAlertItem {
  id: string;
  funcionarioId: string;
  funcionarioNome: string;
  setor: string;
  tipo: 'experiencia' | 'aso' | 'cnh' | 'cha' | 'documento';
  titulo: string;
  detalhe: string;
  dataVencimento: string;
  daysRemaining: number;
  severity: 'critical' | 'warning';
}

export function computeEmployeeAlerts(
  func: Funcionario,
  docs: FuncionarioDocumento[],
  config: DPConfig
): DPAlertItem[] {
  if (func.status === 'desligado') return [];
  const alerts: DPAlertItem[] = [];

  const checkDate = (
    dateStr: string | undefined,
    warningDays: number,
    tipo: DPAlertItem['tipo'],
    titulo: string,
    extraId: string
  ) => {
    if (!dateStr) return;
    const status = getExpiryStatus(dateStr, warningDays);
    if (status.state === 'expired' || status.state === 'warning') {
      alerts.push({
        id: `${func.id}_${tipo}_${extraId}`,
        funcionarioId: func.id,
        funcionarioNome: func.nome,
        setor: func.setor || 'Geral',
        tipo,
        titulo,
        detalhe: status.label,
        dataVencimento: dateStr,
        daysRemaining: status.days ?? 0,
        severity: status.state === 'expired' || (status.days ?? 99) <= 5 ? 'critical' : 'warning',
      });
    }
  };

  checkDate(
    func.contratoExperiencia,
    config.diasAvisoExperiencia,
    'experiencia',
    'Fim do Contrato de Experiência',
    'exp'
  );
  checkDate(func.asoValidade, config.diasAvisoDocumentos, 'aso', 'Validade do ASO', 'aso');
  checkDate(func.cnhValidade, config.diasAvisoDocumentos, 'cnh', 'Validade da CNH', 'cnh');
  checkDate(func.chaValidade, config.diasAvisoDocumentos, 'cha', 'Validade CHA / Arrais', 'cha');

  docs
    .filter(d => d.funcionarioId === func.id && d.dataValidade)
    .forEach(d => {
      checkDate(d.dataValidade, config.diasAvisoDocumentos, 'documento', `Documento: ${d.titulo}`, d.id);
    });

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function computeAllDPAlerts(
  funcionarios: Funcionario[],
  docs: FuncionarioDocumento[],
  config: DPConfig
): DPAlertItem[] {
  return funcionarios
    .flatMap(f => computeEmployeeAlerts(f, docs, config))
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}

// ---- Exportação CSV e WhatsApp ----
export function exportFuncionariosCSV(funcionarios: Funcionario[]) {
  const headers = [
    'Nome',
    'Status',
    'Tipo Contrato',
    'Setor',
    'Cargo',
    'CPF',
    'Admissão',
    'Experiência Até',
    'Telefone',
    'E-mail',
    'Salário Base',
    'Chave PIX',
    'ASO Validade',
    'CNH Validade',
    'CHA Validade',
  ];
  const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = funcionarios.map(f =>
    [
      f.nome,
      STATUS_FUNCIONARIO_META[f.status || 'ativo']?.label || 'Ativo',
      f.tipoContrato || 'CLT',
      f.setor || '',
      f.cargo || '',
      f.cpf || '',
      formatDateBR(f.admissao),
      formatDateBR(f.contratoExperiencia),
      f.telefone || '',
      f.email || '',
      normalizeSalaryDisplay(f.salarioBase),
      f.chavePix || '',
      formatDateBR(f.asoValidade),
      formatDateBR(f.cnhValidade),
      formatDateBR(f.chaValidade),
    ]
      .map(escape)
      .join(';')
  );
  const csvContent = '\uFEFF' + [headers.map(escape).join(';'), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `colaboradores_dp_${getTodayLocalISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildMonthlyScaleWhatsAppText(
  year: number,
  month: number,
  funcionarios: Funcionario[],
  folgas: Folga[],
  setorFilter?: string
): string {
  const monthNames = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
  ];
  const daysShort = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  const activeFuncMap = new Map<string, Funcionario>();
  funcionarios.forEach(f => {
    if (!setorFilter || setorFilter === 'todos' || f.setor === setorFilter) {
      activeFuncMap.set(f.id, f);
    }
  });

  const filtered = folgas
    .filter(f => {
      if (f.status === 'rejeitada') return false;
      if (!activeFuncMap.has(f.funcionarioId)) return false;
      const dt = parseLocalDate(f.data);
      return dt && dt.getFullYear() === year && dt.getMonth() === month;
    })
    .sort((a, b) => a.data.localeCompare(b.data));

  const titleSetor = setorFilter && setorFilter !== 'todos' ? ` • ${setorFilter}` : '';
  const lines: string[] = [
    `📅 *ESCALA DE FOLGAS — ${monthNames[month].toUpperCase()} / ${year}${titleSetor}*`,
    '',
  ];

  if (filtered.length === 0) {
    lines.push('Nenhuma folga programada para o período selecionado.');
    return lines.join('\n');
  }

  const byDate = new Map<string, Folga[]>();
  filtered.forEach(f => {
    const arr = byDate.get(f.data) || [];
    arr.push(f);
    byDate.set(f.data, arr);
  });

  byDate.forEach((items, dateStr) => {
    const dt = parseLocalDate(dateStr);
    const dayLabel = dt ? `${formatDateBR(dateStr)} (${daysShort[dt.getDay()]})` : dateStr;
    lines.push(`*${dayLabel}*`);
    items.forEach(item => {
      const fn = activeFuncMap.get(item.funcionarioId);
      const tipoLabel = FOLGA_TIPO_META[item.tipo]?.shortLabel || item.tipo;
      const pend = item.status === 'pendente' ? ' _[Pendente]_' : '';
      lines.push(`• ${fn?.nome || 'Colaborador'} (${fn?.setor || 'Geral'}) — ${tipoLabel}${pend}`);
    });
    lines.push('');
  });

  return lines.join('\n').trim();
}

// ---- API Client Autenticado do DP ----
function authHeaders(isJson = true): Record<string, string> {
  const token = getAdminToken();
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

export const dpApi = {
  async getConfig(): Promise<DPConfig> {
    try {
      const res = await fetch('/api/dp/config', { headers: authHeaders(false) });
      if (!res.ok) return DEFAULT_DP_CONFIG;
      const data = await res.json();
      return { ...DEFAULT_DP_CONFIG, ...data };
    } catch {
      return DEFAULT_DP_CONFIG;
    }
  },

  async saveConfig(config: DPConfig): Promise<DPConfig> {
    const res = await fetch('/api/dp/config', {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(config),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Erro ao salvar configurações do DP');
    return data.config || config;
  },

  async getAllDocumentos(): Promise<FuncionarioDocumento[]> {
    try {
      const res = await fetch('/api/dp/documentos', { headers: authHeaders(false) });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  async getDocumentos(funcionarioId: string): Promise<FuncionarioDocumento[]> {
    const res = await fetch(`/api/funcionarios/${funcionarioId}/documentos`, {
      headers: authHeaders(false),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  },

  async saveDocumento(
    funcionarioId: string,
    doc: Omit<FuncionarioDocumento, 'id' | 'funcionarioId' | 'createdAt'> & { id?: string }
  ): Promise<FuncionarioDocumento> {
    const res = await fetch(`/api/funcionarios/${funcionarioId}/documentos`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(doc),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Erro ao salvar documento');
    return data.documento;
  },

  async deleteDocumento(docId: string): Promise<void> {
    const res = await fetch(`/api/funcionarios/documentos/${docId}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (!res.ok) throw new Error('Erro ao remover documento');
  },

  async getAllOcorrencias(): Promise<FuncionarioOcorrencia[]> {
    try {
      const res = await fetch('/api/dp/ocorrencias', { headers: authHeaders(false) });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  async getOcorrencias(funcionarioId: string): Promise<FuncionarioOcorrencia[]> {
    const res = await fetch(`/api/funcionarios/${funcionarioId}/ocorrencias`, {
      headers: authHeaders(false),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  },

  async saveOcorrencia(
    funcionarioId: string,
    oco: Omit<FuncionarioOcorrencia, 'id' | 'funcionarioId' | 'createdAt'> & { id?: string }
  ): Promise<FuncionarioOcorrencia> {
    const res = await fetch(`/api/funcionarios/${funcionarioId}/ocorrencias`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(oco),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Erro ao salvar ocorrência');
    return data.ocorrencia;
  },

  async deleteOcorrencia(ocoId: string): Promise<void> {
    const res = await fetch(`/api/funcionarios/ocorrencias/${ocoId}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (!res.ok) throw new Error('Erro ao remover ocorrência');
  },

  async uploadFile(file: File): Promise<{ url: string; fileName: string; mimeType: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const token = getAdminToken();
    const res = await fetch('/api/upload/dp-file', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Erro ao enviar arquivo');
    return {
      url: data.url,
      fileName: data.fileName || file.name,
      mimeType: data.mimeType || file.type,
    };
  },
};
