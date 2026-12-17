import {
  AtividadeOperacional,
  ClasseFuncionarioAtividade,
  EtapaAtividadeItem,
  ExigenciaFotoAtividade,
  FotoAtividadeItem,
} from '../types';

export const MOTIVOS_PAUSA_PRESETS = [
  'Atendimento no píer',
  'Descida/Subida urgente',
  'Intervalo / Almoço',
  'Falta de material',
  'Outro',
] as const;

export interface ProcessPreset {
  id: string;
  label: string;
  titulo: string;
  descricao: string;
  classeDestino: ClasseFuncionarioAtividade;
  setorLocal: string;
  tempoEstimadoMinutos: number;
  exigenciaFoto: ExigenciaFotoAtividade;
  etapasPadrao: string[];
}

export const PROCESS_PRESETS: ProcessPreset[] = [
  {
    id: 'lavagem_embarcacao',
    label: 'Lavagem de Embarcação',
    titulo: 'Lavagem completa de embarcação',
    descricao: 'Higienização externa do casco, convés, estofados, vidros e enxágue com água doce.',
    classeDestino: 'marinheiro',
    setorLocal: 'Embarcação',
    tempoEstimadoMinutos: 45,
    exigenciaFoto: 'antes_e_depois',
    etapasPadrao: [
      'Retirar tapetes e almofadas soltas',
      'Lavar casco e linha d’água',
      'Higienizar convés, bancos e painel',
      'Secar vidros, metais e guardar capa',
    ],
  },
  {
    id: 'limpeza_pier',
    label: 'Limpeza do Píer',
    titulo: 'Lavagem e organização do píer flutuante',
    descricao: 'Remoção de resíduos, lavagem do piso, conferência de cabos e defensas do píer.',
    classeDestino: 'marinheiro',
    setorLocal: 'Píer Principal',
    tempoEstimadoMinutos: 40,
    exigenciaFoto: 'antes_e_depois',
    etapasPadrao: [
      'Recolher lixo e resíduos das passarelas',
      'Lavar piso e bordas do píer',
      'Organizar mangueiras e cabos de energia',
    ],
  },
  {
    id: 'higienizacao_banheiros',
    label: 'Banheiros & Vestiários',
    titulo: 'Higienização completa de banheiros e vestiários',
    descricao: 'Limpeza de sanitários, pias, espelhos, pisos e reposição de insumos.',
    classeDestino: 'servicos_gerais',
    setorLocal: 'Banheiros & Vestiários',
    tempoEstimadoMinutos: 35,
    exigenciaFoto: 'antes_e_depois',
    etapasPadrao: [
      'Recolher lixos e trocar sacos',
      'Higienizar vasos, pias e espelhos',
      'Lavar piso e repor papel/sabonete',
    ],
  },
  {
    id: 'organizacao_hangar',
    label: 'Hangar / Galpão',
    titulo: 'Organização e varrição do galpão seco',
    descricao: 'Limpeza de corredor central, organização de berços, ferramentas e carrinhos.',
    classeDestino: 'marinheiro',
    setorLocal: 'Galpão Seco / Hangar',
    tempoEstimadoMinutos: 30,
    exigenciaFoto: 'antes_e_depois',
    etapasPadrao: [
      'Varrer corredor e área de manobra',
      'Alinhar equipamentos e carrinhos de apoio',
      'Conferir iluminação e drenagem',
    ],
  },
  {
    id: 'conferencia_amarras',
    label: 'Amarras & Defensas',
    titulo: 'Conferência de amarras, cabos e defensas',
    descricao: 'Inspeção de segurança nas embarcações atracadas na água.',
    classeDestino: 'marinheiro',
    setorLocal: 'Píer Principal',
    tempoEstimadoMinutos: 20,
    exigenciaFoto: 'depois',
    etapasPadrao: [
      'Verificar tensão de cabos de proa e popa',
      'Ajustar altura das defensas',
      'Checar bombas de porão / tomada de cais',
    ],
  },
  {
    id: 'area_gourmet',
    label: 'Área Gourmet / Convivência',
    titulo: 'Limpeza da área de convivência e gourmet',
    descricao: 'Higienização de mesas, bancadas, churrasqueira e retirada de resíduos.',
    classeDestino: 'servicos_gerais',
    setorLocal: 'Área de Convivência / Gourmet',
    tempoEstimadoMinutos: 30,
    exigenciaFoto: 'antes_e_depois',
    etapasPadrao: [
      'Limpar bancadas, mesas e cadeiras',
      'Higienizar pia e churrasqueira',
      'Lavar piso e esvaziar lixeiras',
    ],
  },
];

export function getTodayYmd(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function formatDateBR(ymd?: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return ymd || '--';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function formatWeekdayDateBR(ymd?: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '--';
  try {
    const dt = new Date(`${ymd}T12:00:00`);
    return dt.toLocaleDateString('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
  } catch {
    return formatDateBR(ymd);
  }
}

export function normalizeName(s?: string | null): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || seconds < 0) return '--';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function formatStopwatch(seconds?: number | null): string {
  if (seconds == null || seconds < 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeTimestamp(iso?: string | null): string {
  if (!iso) return '--:--:--';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '--:--:--';
    return d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '--:--';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

export function getExigenciaFoto(atv?: Partial<AtividadeOperacional> | null): ExigenciaFotoAtividade {
  if (
    atv?.exigenciaFoto === 'antes_e_depois' ||
    atv?.exigenciaFoto === 'depois' ||
    atv?.exigenciaFoto === 'nenhuma'
  ) {
    return atv.exigenciaFoto;
  }
  return atv?.fotoObrigatoria ? 'depois' : 'nenhuma';
}

export function getExigenciaFotoLabel(exigencia: ExigenciaFotoAtividade): string {
  switch (exigencia) {
    case 'antes_e_depois':
      return 'Antes e Depois';
    case 'depois':
      return 'Somente Depois';
    default:
      return 'Foto Opcional';
  }
}

export function getFotosAntes(atv?: Partial<AtividadeOperacional> | null): FotoAtividadeItem[] {
  return Array.isArray(atv?.fotosAntes) ? atv!.fotosAntes! : [];
}

export function getFotosDepois(atv?: Partial<AtividadeOperacional> | null): FotoAtividadeItem[] {
  if (Array.isArray(atv?.fotosDepois) && atv!.fotosDepois!.length > 0) {
    return atv!.fotosDepois!;
  }
  if (atv?.fotoConferenciaUrl) {
    return [
      {
        id: 'legacy_after',
        url: atv.fotoConferenciaUrl,
        capturadaEm: atv.concluidoEm || atv.updatedAt || atv.createdAt || '',
        capturadaPor: atv.executadoPorNome || null,
      },
    ];
  }
  return [];
}

export function getEtapasProgress(etapas?: EtapaAtividadeItem[] | null) {
  const list = Array.isArray(etapas) ? etapas : [];
  const total = list.length;
  const done = list.filter((e) => e.concluida).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, done, pct };
}

export function getTotalPausedSeconds(atv: AtividadeOperacional, nowMs: number): number {
  const basePaused = Number(atv.tempoPausadoSegundos || 0);
  if (atv.status === 'pausada' && atv.pausadoEm) {
    const pausedMs = new Date(atv.pausadoEm).getTime();
    if (!isNaN(pausedMs)) {
      return basePaused + Math.max(0, Math.floor((nowMs - pausedMs) / 1000));
    }
  }
  return basePaused;
}

export function getActiveElapsedSeconds(atv: AtividadeOperacional, nowMs: number): number {
  if (atv.status === 'concluida') {
    return Number(atv.duracaoSegundos || 0);
  }
  if (!atv.iniciadoEm) return 0;
  const startMs = new Date(atv.iniciadoEm).getTime();
  if (isNaN(startMs)) return 0;

  const refEndMs =
    atv.status === 'pausada' && atv.pausadoEm
      ? new Date(atv.pausadoEm).getTime() || nowMs
      : nowMs;

  const gross = Math.max(0, Math.floor((refEndMs - startMs) / 1000));
  const paused = Number(atv.tempoPausadoSegundos || 0);
  return Math.max(0, gross - paused);
}

export interface SlaEvaluation {
  state: 'sem_meta' | 'no_prazo' | 'atencao' | 'excedido';
  pctUsed: number | null;
  estimatedSeconds: number | null;
  netSeconds: number;
  deltaSeconds: number | null;
  isDeadlineOverdue: boolean;
}

export function getSlaStatus(atv: AtividadeOperacional, nowMs: number): SlaEvaluation {
  const netSeconds = getActiveElapsedSeconds(atv, nowMs);
  const estMin = atv.tempoEstimadoMinutos ? Number(atv.tempoEstimadoMinutos) : 0;
  const estimatedSeconds = estMin > 0 ? estMin * 60 : null;

  let isDeadlineOverdue = false;
  if (atv.status !== 'concluida' && atv.dataProgramada) {
    const today = getTodayYmd();
    if (atv.dataProgramada < today) {
      isDeadlineOverdue = true;
    } else if (
      atv.dataProgramada === today &&
      atv.horarioLimite &&
      /^\d{2}:\d{2}/.test(atv.horarioLimite)
    ) {
      const nowD = new Date(nowMs);
      const hhmm = `${String(nowD.getHours()).padStart(2, '0')}:${String(nowD.getMinutes()).padStart(2, '0')}`;
      isDeadlineOverdue = hhmm > atv.horarioLimite.slice(0, 5);
    }
  }

  if (!estimatedSeconds) {
    return {
      state: 'sem_meta',
      pctUsed: null,
      estimatedSeconds: null,
      netSeconds,
      deltaSeconds: null,
      isDeadlineOverdue,
    };
  }

  const pctUsed = Math.round((netSeconds / estimatedSeconds) * 100);
  const deltaSeconds = netSeconds - estimatedSeconds;
  let state: SlaEvaluation['state'] = 'no_prazo';
  if (netSeconds > estimatedSeconds) state = 'excedido';
  else if (pctUsed >= 85) state = 'atencao';

  return {
    state,
    pctUsed,
    estimatedSeconds,
    netSeconds,
    deltaSeconds,
    isDeadlineOverdue,
  };
}
