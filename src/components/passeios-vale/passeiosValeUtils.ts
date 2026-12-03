import { PasseiosValeAgendamento } from '../../types';

export function getTodayBrasilia(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

export function addDays(dateStr: string, delta: number): string {
  const base = new Date(`${dateStr}T12:00:00`);
  if (isNaN(base.getTime())) return dateStr;
  base.setDate(base.getDate() + delta);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateBR(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateLongBR(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
  });
}

export function formatCurrencyBRL(value?: number | null): string {
  const num = Number(value) || 0;
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const STATUS_PASSEIO_META: Record<
  PasseiosValeAgendamento['status'],
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  agendado: {
    label: 'Agendado',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
  },
  confirmado: {
    label: 'Confirmado',
    bg: 'bg-sky-50',
    text: 'text-sky-800',
    border: 'border-sky-200',
    dot: 'bg-sky-600',
  },
  em_navegacao: {
    label: 'Em Navegação',
    bg: 'bg-teal-50',
    text: 'text-teal-800',
    border: 'border-teal-200',
    dot: 'bg-teal-600',
  },
  concluido: {
    label: 'Concluído',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    dot: 'bg-emerald-600',
  },
  cancelado: {
    label: 'Cancelado',
    bg: 'bg-rose-50',
    text: 'text-rose-800',
    border: 'border-rose-200',
    dot: 'bg-rose-500',
  },
};

export const PAGAMENTO_META: Record<
  NonNullable<PasseiosValeAgendamento['statusPagamento']>,
  { label: string; cls: string }
> = {
  pendente: { label: 'Pendente', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  sinal_pago: { label: 'Sinal Pago', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  pago: { label: 'Pago', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cortesia: { label: 'Cortesia', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

export function getMarinaSyncBadge(ag: PasseiosValeAgendamento): {
  label: string;
  cls: string;
} | null {
  if (!ag.sincronizarMarina) {
    return {
      label: 'Fora da fila da Marina',
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  if (ag.status === 'cancelado') return null;

  if (ag.marinaHoraSubida || ag.marinaStatusMarina === 'guardada') {
    return {
      label: `Marina: Finalizado${ag.marinaHoraSubida ? ` (${ag.marinaHoraSubida})` : ''}`,
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (ag.marinaHoraChegada || ag.marinaStatusMarina === 'chegada') {
    return {
      label: `Marina: Retorno no Píer${ag.marinaHoraChegada ? ` (${ag.marinaHoraChegada})` : ''}`,
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (ag.marinaHoraSaida || ag.marinaStatusMarina === 'saida') {
    return {
      label: `Marina: Saída ${ag.marinaHoraSaida || ''}`.trim(),
      cls: 'bg-blue-50 text-blue-800 border-blue-200',
    };
  }
  if (ag.reservaMarinaId) {
    return {
      label: 'Na fila da Marina (Na Água)',
      cls: 'bg-teal-50 text-teal-800 border-teal-200',
    };
  }
  return null;
}

export function buildWhatsappShareUrl(ag: PasseiosValeAgendamento, target: 'cliente' | 'marinheiro'): string {
  const rawPhone = target === 'marinheiro' ? ag.marinheiroTelefone : ag.clienteTelefone;
  const cleanPhone = String(rawPhone || '').replace(/\D/g, '');
  const phonePrefix = cleanPhone.length >= 10
    ? (cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`)
    : '';

  const lines = [
    `*Passeios do Vale — Programação de Passeio*`,
    `Data: ${formatDateBR(ag.data)}`,
    `Horário: ${ag.horaInicio} às ${ag.horaFim}`,
    `Embarcação: ${ag.embarcacaoNome}`,
    `Rota: ${ag.rotaNome || 'A definir'}`,
    ag.pontosParada ? `Paradas: ${ag.pontosParada}` : '',
    `Embarque: ${ag.pontoEmbarque || 'Marina Club Velho Chico'}`,
    `Passageiros: ${ag.pessoasABordo}`,
    target === 'marinheiro'
      ? `Contratante: ${ag.clienteNome}${ag.clienteTelefone ? ` (${ag.clienteTelefone})` : ''}`
      : ag.marinheiroNome
      ? `Marinheiro: ${ag.marinheiroNome}`
      : '',
    ag.observacoesNavegacao ? `Info Navegação: ${ag.observacoesNavegacao}` : '',
  ].filter(Boolean);

  const text = encodeURIComponent(lines.join('\n'));
  return phonePrefix
    ? `https://wa.me/${phonePrefix}?text=${text}`
    : `https://wa.me/?text=${text}`;
}

export function toPlanoReservation(ag: PasseiosValeAgendamento) {
  return {
    id: ag.reservaMarinaId || ag.id,
    data: ag.data,
    periodo: ag.periodo || 'personalizado',
    previsaoSaida: ag.horaInicio,
    previsaoChegada: ag.horaFim,
    destino: ag.rotaNome || 'Rio São Francisco',
    pessoasABordo: ag.pessoasABordo,
    status: ag.status === 'cancelado' ? 'cancelado' : ag.status === 'agendado' ? 'agendado' : 'confirmado',
    origem: 'passeios_vale',
    modeloAvulso: ag.embarcacaoNome,
    tipoAvulso: ag.embarcacaoTipo,
    nomeAvulso: ag.clienteNome,
    telefoneAvulso: ag.clienteTelefone,
    marinheiroPiloto: ag.marinheiroNome,
    observações: [
      ag.pontoEmbarque ? `Embarque: ${ag.pontoEmbarque}` : '',
      ag.pontosParada ? `Paradas: ${ag.pontosParada}` : '',
      ag.observacoesNavegacao || '',
    ]
      .filter(Boolean)
      .join(' · '),
    horaSaida: ag.marinaHoraSaida || undefined,
    horaChegada: ag.marinaHoraChegada || undefined,
    horaSubida: ag.marinaHoraSubida || undefined,
  };
}
