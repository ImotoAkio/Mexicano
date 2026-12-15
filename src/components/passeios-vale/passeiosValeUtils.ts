import type { BadgeProps } from "@/components/ui/badge";
import { PasseiosValeAgendamento } from "../../types";

export function getTodayBrasilia(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
}

export function addDays(dateStr: string, delta: number): string {
  const base = new Date(`${dateStr}T12:00:00`);
  if (isNaN(base.getTime())) return dateStr;
  base.setDate(base.getDate() + delta);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateBR(dateStr?: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateLongBR(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "short",
  });
}

export function formatCurrencyBRL(value?: number | null): string {
  const num = Number(value) || 0;
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

export const STATUS_PASSEIO_META: Record<
  PasseiosValeAgendamento["status"],
  {
    label: string;
    variant: BadgeVariant;
    bg: string;
    text: string;
    border: string;
    dot: string;
  }
> = {
  agendado: {
    label: "Agendado",
    variant: "warning",
    bg: "bg-amber-50 dark:bg-amber-500/15",
    text: "text-amber-800 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-500/35",
    dot: "bg-amber-500",
  },
  confirmado: {
    label: "Confirmado",
    variant: "info",
    bg: "bg-sky-50 dark:bg-sky-500/15",
    text: "text-sky-800 dark:text-sky-300",
    border: "border-sky-200 dark:border-sky-500/35",
    dot: "bg-sky-600",
  },
  em_navegacao: {
    label: "Em Navegação",
    variant: "mx",
    bg: "bg-accent",
    text: "text-accent-foreground",
    border: "border-primary/20",
    dot: "bg-primary",
  },
  concluido: {
    label: "Concluído",
    variant: "success",
    bg: "bg-emerald-50 dark:bg-emerald-500/15",
    text: "text-emerald-800 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-500/35",
    dot: "bg-emerald-600",
  },
  cancelado: {
    label: "Cancelado",
    variant: "destructive",
    bg: "bg-red-50 dark:bg-red-500/15",
    text: "text-red-800 dark:text-red-300",
    border: "border-red-200 dark:border-red-500/35",
    dot: "bg-red-500",
  },
};

export const PAGAMENTO_META: Record<
  NonNullable<PasseiosValeAgendamento["statusPagamento"]>,
  { label: string; variant: BadgeVariant; cls: string }
> = {
  pendente: {
    label: "Pendente",
    variant: "secondary",
    cls: "bg-muted text-muted-foreground border-border",
  },
  sinal_pago: {
    label: "Sinal Pago",
    variant: "warning",
    cls: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35",
  },
  pago: {
    label: "Pago",
    variant: "success",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35",
  },
  cortesia: {
    label: "Cortesia",
    variant: "outline",
    cls: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/35",
  },
};

export function getMarinaSyncBadge(ag: PasseiosValeAgendamento): {
  label: string;
  variant: BadgeVariant;
  cls: string;
} | null {
  if (!ag.sincronizarMarina) {
    return {
      label: "Fora da fila da Marina",
      variant: "secondary",
      cls: "bg-muted text-muted-foreground border-border",
    };
  }
  if (ag.status === "cancelado") return null;

  if (ag.marinaHoraSubida || ag.marinaStatusMarina === "guardada") {
    return {
      label: `Marina: Finalizado${
        ag.marinaHoraSubida ? ` (${ag.marinaHoraSubida})` : ""
      }`,
      variant: "success",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35",
    };
  }
  if (ag.marinaHoraChegada || ag.marinaStatusMarina === "chegada") {
    return {
      label: `Marina: Retorno no Píer${
        ag.marinaHoraChegada ? ` (${ag.marinaHoraChegada})` : ""
      }`,
      variant: "warning",
      cls: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35",
    };
  }
  if (ag.marinaHoraSaida || ag.marinaStatusMarina === "saida") {
    return {
      label: `Marina: Saída ${ag.marinaHoraSaida || ""}`.trim(),
      variant: "info",
      cls: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35",
    };
  }
  if (ag.reservaMarinaId) {
    return {
      label: "Na fila da Marina (Na Água)",
      variant: "mx",
      cls: "bg-accent text-accent-foreground border-primary/20",
    };
  }
  return null;
}

export function buildWhatsappShareUrl(
  ag: PasseiosValeAgendamento,
  target: "cliente" | "marinheiro"
): string {
  const rawPhone =
    target === "marinheiro" ? ag.marinheiroTelefone : ag.clienteTelefone;
  const cleanPhone = String(rawPhone || "").replace(/\D/g, "");
  const phonePrefix =
    cleanPhone.length >= 10
      ? cleanPhone.startsWith("55")
        ? cleanPhone
        : `55${cleanPhone}`
      : "";

  const lines = [
    `*Passeios do Vale — Programação de Passeio*`,
    `Data: ${formatDateBR(ag.data)}`,
    `Horário: ${ag.horaInicio} às ${ag.horaFim}`,
    `Embarcação: ${ag.embarcacaoNome}`,
    `Rota: ${ag.rotaNome || "A definir"}`,
    ag.pontosParada ? `Paradas: ${ag.pontosParada}` : "",
    `Embarque: ${ag.pontoEmbarque || "Marina Club Velho Chico"}`,
    `Passageiros: ${ag.pessoasABordo}`,
    target === "marinheiro"
      ? `Contratante: ${ag.clienteNome}${
          ag.clienteTelefone ? ` (${ag.clienteTelefone})` : ""
        }`
      : ag.marinheiroNome
      ? `Marinheiro: ${ag.marinheiroNome}`
      : "",
    ag.observacoesNavegacao
      ? `Info Navegação: ${ag.observacoesNavegacao}`
      : "",
  ].filter(Boolean);

  const text = encodeURIComponent(lines.join("\n"));
  return phonePrefix
    ? `https://wa.me/${phonePrefix}?text=${text}`
    : `https://wa.me/?text=${text}`;
}

export function toPlanoReservation(ag: PasseiosValeAgendamento) {
  return {
    id: ag.reservaMarinaId || ag.id,
    data: ag.data,
    periodo: ag.periodo || "personalizado",
    previsaoSaida: ag.horaInicio,
    previsaoChegada: ag.horaFim,
    destino: ag.rotaNome || "Rio São Francisco",
    pessoasABordo: ag.pessoasABordo,
    status:
      ag.status === "cancelado"
        ? "cancelado"
        : ag.status === "agendado"
        ? "agendado"
        : "confirmado",
    origem: "passeios_vale",
    modeloAvulso: ag.embarcacaoNome,
    tipoAvulso: ag.embarcacaoTipo,
    nomeAvulso: ag.clienteNome,
    telefoneAvulso: ag.clienteTelefone,
    marinheiroPiloto: ag.marinheiroNome,
    observações: [
      ag.pontoEmbarque ? `Embarque: ${ag.pontoEmbarque}` : "",
      ag.pontosParada ? `Paradas: ${ag.pontosParada}` : "",
      ag.observacoesNavegacao || "",
    ]
      .filter(Boolean)
      .join(" · "),
    horaSaida: ag.marinaHoraSaida || undefined,
    horaChegada: ag.marinaHoraChegada || undefined,
    horaSubida: ag.marinaHoraSubida || undefined,
  };
}
