import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  Info,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PenLine,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  User,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { fetchWithAuth, getAdminToken } from '../../utils/apiAuth';

export type TicketFilterKey = 'abertos' | 'aguardando' | 'em_atendimento' | 'resolvido' | 'todos';

interface TicketCounts {
  abertos: number;
  todos: number;
  aguardando: number;
  bot: number;
  em_atendimento: number;
  resolvido: number;
}

interface AtendimentoTicket {
  id: string;
  instanceName: string;
  remoteJid: string;
  phoneDigits: string;
  canonicalPhoneKey: string;
  contactName: string | null;
  whatsappPushName?: string | null;
  clienteId: string | null;
  clienteStatusFinanceiro?: string | null;
  status: 'bot' | 'aguardando_humano' | 'em_atendimento' | 'resolvido' | string;
  aiEnabled: number | boolean;
  aiPausedUntil: number | null;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: number;
  pendingDraftText: string | null;
  pendingActionJson?: string | null;
  assignedTo: string | null;
  handoffReason: string | null;
}

interface PendingSystemAction {
  type:
    | 'criar_reserva_cliente'
    | 'cancelar_reserva_cliente'
    | 'abrir_chamado_cliente'
    | 'registrar_lead_comercial'
    | string;
  summary?: string;
  payload?: Record<string, any>;
}

function safeParseAction(raw?: string | null): PendingSystemAction | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
      return parsed as PendingSystemAction;
    }
    return null;
  } catch {
    return null;
  }
}

const ACTION_TYPE_LABELS: Record<string, string> = {
  criar_reserva_cliente: 'Criar reserva',
  cancelar_reserva_cliente: 'Cancelar reserva',
  abrir_chamado_cliente: 'Abrir chamado técnico',
  registrar_lead_comercial: 'Registrar lead comercial',
};

interface AtendimentoMessage {
  id: string;
  ticketId: string;
  direction: 'in' | 'out';
  senderType: 'client' | 'ai' | 'human' | 'system';
  senderName: string | null;
  messageType: string;
  body: string | null;
  transcript: string | null;
  quotedText: string | null;
  createdAt: number;
}

interface TicketXRayData {
  ticket: AtendimentoTicket;
  cliente: {
    id: string;
    nome: string;
    telefone: string | null;
    email: string | null;
    plano: string | null;
    status: string | null;
    statusFinanceiro: string | null;
    observacoesFinanceiras: string | null;
  } | null;
  embarcacoes: Array<{
    id: string;
    nome: string;
    tipo: string;
    numero: string;
    modelo: string;
    fabricante: string;
    emManutencao: boolean;
    cota: string;
  }>;
  proximasReservas: Array<{
    id: string;
    data: string;
    periodo: string;
    status: string;
    statusMarina: string | null;
    previsaoSaida: string | null;
    destino: string | null;
    embarcacaoNome: string | null;
  }>;
  financeiro: {
    totalEmAberto: number;
    qtdEmAberto: number;
    qtdAtrasado: number;
    itens: Array<{
      id: string;
      descricao: string | null;
      categoria: string;
      valor: number;
      dataVencimento: string;
      status: string;
      asaasPaymentUrl: string | null;
    }>;
  };
  logs: Array<{
    id: string;
    provider: string;
    model: string;
    mode: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    latencyMs: number;
    status: string;
    errorMessage: string | null;
    createdAt: number;
  }>;
}

function formatTimeShort(ts?: number | null): string {
  if (!ts) return '';
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeShort(ts?: number | null): string {
  if (!ts) return '';
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDayDivider(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86400000);
  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function getDayKey(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatCurrencyBr(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getInitials(name?: string | null, fallback = 'C'): string {
  const cleaned = String(name || '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function hasDistinctPushName(contactName?: string | null, pushName?: string | null): boolean {
  const cleanPush = String(pushName || '').trim();
  const cleanContact = String(contactName || '').trim();
  if (!cleanPush || !cleanContact) return false;
  const firstPush = cleanPush.toLowerCase().split(/\s+/)[0];
  return Boolean(firstPush) && !cleanContact.toLowerCase().includes(firstPush);
}

function renderInlineWhatsappTokens(
  line: string,
  keyPrefix: string,
  isDarkBubble: boolean
): React.ReactNode[] {
  const tokenRegex =
    /(https?:\/\/[^\s]+)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(_[^_\n]+_)|(~[^~\n]+~)|(`[^`\n]+`)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const full = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (match[1]) {
      parts.push(
        <a
          key={key}
          href={full}
          target="_blank"
          rel="noopener noreferrer"
          className={`underline underline-offset-2 break-all ${
            isDarkBubble ? 'text-white/95 hover:text-white' : 'text-[#186b77] hover:text-[#135660]'
          }`}
        >
          {full}
        </a>
      );
    } else if (match[2]) {
      parts.push(
        <strong key={key} className="font-semibold">
          {full.slice(2, -2)}
        </strong>
      );
    } else if (match[3]) {
      parts.push(
        <strong key={key} className="font-semibold">
          {full.slice(1, -1)}
        </strong>
      );
    } else if (match[4]) {
      parts.push(
        <em key={key} className="italic">
          {full.slice(1, -1)}
        </em>
      );
    } else if (match[5]) {
      parts.push(
        <del key={key} className="line-through opacity-75">
          {full.slice(1, -1)}
        </del>
      );
    } else if (match[6]) {
      parts.push(
        <code
          key={key}
          className={`px-1 py-0.5 rounded font-mono text-[0.85em] ${
            isDarkBubble ? 'bg-white/15' : 'bg-slate-100 text-slate-800'
          }`}
        >
          {full.slice(1, -1)}
        </code>
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

function renderWhatsappText(text: string, isDarkBubble = false): React.ReactNode {
  const lines = String(text || '').split('\n');
  return lines.map((line, i) => (
    <React.Fragment key={i}>
      {renderInlineWhatsappTokens(line, `l${i}`, isDarkBubble)}
      {i < lines.length - 1 && <br />}
    </React.Fragment>
  ));
}

function getTicketStatusMeta(t: AtendimentoTicket): { label: string; dotClass: string } {
  const paused = Boolean(t.aiPausedUntil && Number(t.aiPausedUntil) > Date.now());
  if (t.status === 'resolvido') {
    return { label: 'Resolvido', dotClass: 'bg-slate-400' };
  }
  if (!t.aiEnabled || t.status === 'em_atendimento') {
    return { label: paused ? 'Pausado' : 'Em atendimento', dotClass: 'bg-[#186b77]' };
  }
  const hasPending =
    Boolean(t.pendingDraftText && t.pendingDraftText.trim()) ||
    Boolean(t.pendingActionJson && t.pendingActionJson.trim());
  if (t.status === 'aguardando_humano' || hasPending) {
    return { label: 'Aprovar', dotClass: 'bg-amber-500' };
  }
  return { label: 'Em andamento', dotClass: 'bg-emerald-500' };
}

export const WhaticketInboxView: React.FC = () => {
  const [filter, setFilter] = useState<TicketFilterKey>('abertos');
  const [search, setSearch] = useState('');
  const [tickets, setTickets] = useState<AtendimentoTicket[]>([]);
  const [counts, setCounts] = useState<TicketCounts>({
    abertos: 0,
    todos: 0,
    aguardando: 0,
    bot: 0,
    em_atendimento: 0,
    resolvido: 0,
  });
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [resolvingStale, setResolvingStale] = useState(false);

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<AtendimentoTicket | null>(null);
  const [messages, setMessages] = useState<AtendimentoMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [xray, setXray] = useState<TicketXRayData | null>(null);
  const [loadingXray, setLoadingXray] = useState(false);
  const [showXray, setShowXray] = useState(true);
  const [xrayTab, setXrayTab] = useState<'resumo' | 'registros'>('resumo');
  const [mobilePane, setMobilePane] = useState<'list' | 'chat' | 'info'>('list');

  const [draftEditMode, setDraftEditMode] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [customInstruction, setCustomInstruction] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);

  const [actionPayload, setActionPayload] = useState<Record<string, any>>({});
  const [sendActionWhatsapp, setSendActionWhatsapp] = useState(true);
  const [actionWhatsappText, setActionWhatsappText] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [manualText, setManualText] = useState('');
  const [pauseOnManualSend, setPauseOnManualSend] = useState(true);
  const [sendingManual, setSendingManual] = useState(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [connectionHealth, setConnectionHealth] = useState<{
    evolutionState: string;
    lastIncomingAt: number | null;
    lastWebhookAt: number | null;
    lastClientMessageAt: number | null;
    stale: boolean;
    staleReason: string | null;
  } | null>(null);
  const [restartingEvolution, setRestartingEvolution] = useState(false);
  const [canRestartEvolution, setCanRestartEvolution] = useState(true);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedTicketId;
  const draftEditModeRef = useRef<boolean>(false);
  draftEditModeRef.current = draftEditMode;

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    window.setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadConnectionHealth = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/health');
      const data = await res.json();
      if (res.ok && data?.success) {
        setConnectionHealth({
          evolutionState: String(data.evolutionState || 'unknown'),
          lastIncomingAt: data.lastIncomingAt ? Number(data.lastIncomingAt) : null,
          lastWebhookAt: data.lastWebhookAt ? Number(data.lastWebhookAt) : null,
          lastClientMessageAt: data.lastClientMessageAt ? Number(data.lastClientMessageAt) : null,
          stale: Boolean(data.stale),
          staleReason: data.staleReason ? String(data.staleReason) : null,
        });
      }
    } catch {
      // Silencioso para não poluir a tela em falhas transitórias de rede
    }
  }, []);

  const handleRestartEvolution = useCallback(async () => {
    if (restartingEvolution) return;
    setRestartingEvolution(true);
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/evolution/restart', {
        method: 'POST',
      });
      if (res.status === 403) {
        setCanRestartEvolution(false);
        notify('error', 'Apenas administradores principais podem reiniciar a conexão.');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || 'Não foi possível reiniciar a conexão.');
      }
      notify('success', data.message || 'Conexão Evolution reiniciada.');
      await loadConnectionHealth();
    } catch (err: any) {
      notify('error', err?.message || 'Erro ao reiniciar a conexão Evolution.');
    } finally {
      setRestartingEvolution(false);
    }
  }, [restartingEvolution, loadConnectionHealth, notify]);

  const loadTickets = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingTickets(true);
      try {
        const qs = new URLSearchParams();
        qs.set('status', filter);
        if (search.trim()) qs.set('search', search.trim());
        qs.set('limit', '100');
        const res = await fetchWithAuth(`/api/wa-atendimento/tickets?${qs.toString()}`);
        const data = await res.json();
        if (res.ok && data.success) {
          setTickets(data.tickets || []);
          if (data.counts) setCounts(data.counts);
        }
      } catch (err) {
        console.error('[WhaticketInbox] Erro ao listar tickets:', err);
      } finally {
        if (!silent) setLoadingTickets(false);
      }
    },
    [filter, search]
  );

  const loadTicketThread = useCallback(
    async (ticketId: string, silent = false) => {
      if (!silent) setLoadingMessages(true);
      try {
        const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${ticketId}/messages`);
        const data = await res.json();
        if (selectedIdRef.current !== ticketId) return;
        if (res.ok && data.success && data.ticket) {
          setSelectedTicket(data.ticket);
          setMessages(data.messages || []);
          if (data.ticket.pendingDraftText !== undefined) {
            if (!silent || !draftEditModeRef.current) {
              setDraftText(data.ticket.pendingDraftText || '');
            }
            if (!data.ticket.pendingDraftText) {
              setDraftEditMode(false);
            }
          }
          if (Number(data.ticket.unreadCount || 0) > 0) {
            fetchWithAuth(`/api/wa-atendimento/tickets/${ticketId}/read`, { method: 'POST' }).catch(
              () => {}
            );
          }
        }
      } catch (err) {
        console.error('[WhaticketInbox] Erro ao carregar conversa:', err);
      } finally {
        if (!silent && selectedIdRef.current === ticketId) {
          setLoadingMessages(false);
        }
      }
    },
    []
  );

  const loadTicketXRay = useCallback(async (ticketId: string, silent = false) => {
    if (!silent) setLoadingXray(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${ticketId}/xray`);
      const data = await res.json();
      if (selectedIdRef.current !== ticketId) return;
      if (res.ok && data.success) {
        setXray(data);
      }
    } catch (err) {
      console.error('[WhaticketInbox] Erro ao carregar Raio-X:', err);
    } finally {
      if (!silent && selectedIdRef.current === ticketId) {
        setLoadingXray(false);
      }
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    loadConnectionHealth();
    const timer = window.setInterval(() => {
      loadConnectionHealth();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadConnectionHealth]);

  useEffect(() => {
    if (!selectedTicketId) {
      setSelectedTicket(null);
      setMessages([]);
      setXray(null);
      setDraftText('');
      setDraftEditMode(false);
      return;
    }
    setXrayTab('resumo');
    loadTicketThread(selectedTicketId);
    loadTicketXRay(selectedTicketId);
  }, [selectedTicketId, loadTicketThread, loadTicketXRay]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedTicketId]);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;

    const socket = io('/', { path: '/socket.io', auth: { token } });
    let refreshTimer: number | null = null;

    const scheduleTicketsRefresh = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        loadTickets(true);
      }, 220);
    };

    const handleTicketEvent = (payload: { ticketId?: string; draftText?: string }) => {
      scheduleTicketsRefresh();
      if (payload?.ticketId && payload.ticketId === selectedIdRef.current) {
        loadTicketThread(payload.ticketId, true);
        loadTicketXRay(payload.ticketId, true);
      }
    };

    const handleDraftFailed = (payload: { ticketId?: string; message?: string }) => {
      const detail = payload?.message ? String(payload.message) : 'Erro inesperado ao gerar resposta.';
      if (!payload?.ticketId || payload.ticketId === selectedIdRef.current) {
        notify('error', `Não foi possível gerar a sugestão: ${detail}`);
      } else {
        notify('error', `Não foi possível gerar a sugestão em uma conversa: ${detail}`);
      }
    };

    socket.on('wa_atendimento:ticket_updated', handleTicketEvent);
    socket.on('wa_atendimento:message_created', handleTicketEvent);
    socket.on('wa_atendimento:draft_ready', handleTicketEvent);
    socket.on('wa_atendimento:draft_failed', handleDraftFailed);

    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      socket.off('wa_atendimento:ticket_updated', handleTicketEvent);
      socket.off('wa_atendimento:message_created', handleTicketEvent);
      socket.off('wa_atendimento:draft_ready', handleTicketEvent);
      socket.off('wa_atendimento:draft_failed', handleDraftFailed);
      socket.disconnect();
    };
  }, [loadTickets, loadTicketThread, loadTicketXRay, notify]);

  const handleSelectTicket = (ticketId: string) => {
    if (ticketId !== selectedTicketId) {
      selectedIdRef.current = ticketId;
      const previewTicket = tickets.find((t) => t.id === ticketId) || null;
      setSelectedTicket(previewTicket);
      setMessages([]);
      setXray(null);
      setDraftText(previewTicket?.pendingDraftText || '');
      setDraftEditMode(false);
      setCustomInstruction('');
      setManualText('');
    }
    setSelectedTicketId(ticketId);
    setMobilePane('chat');
  };

  const handleResolveStale = async () => {
    if (resolvingStale) return;
    setResolvingStale(true);
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/tickets/resolve-stale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inactiveHours: 12 }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao limpar conversas.');
      }
      await loadTickets(true);
      notify(
        'success',
        data.resolvedCount > 0
          ? `${data.resolvedCount} conversa(s) inativa(s) movida(s) para Resolvidos.`
          : 'Nenhuma conversa inativa sem pendência para encerrar.'
      );
    } catch (err: any) {
      notify('error', err.message || 'Erro ao limpar conversas inativas.');
    } finally {
      setResolvingStale(false);
    }
  };

  const handleToggleAi = async () => {
    if (!selectedTicket) return;
    const nextEnabled = !Boolean(selectedTicket.aiEnabled);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${selectedTicket.id}/ai-toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiEnabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao alternar automação.');
      }
      setSelectedTicket(data.ticket);
      loadTickets(true);
      notify(
        'success',
        nextEnabled ? 'Automação reativada neste atendimento.' : 'Automação pausada. Modo manual ativo.'
      );
    } catch (err: any) {
      notify('error', err.message || 'Erro ao atualizar automação.');
    }
  };

  const handleStatusChange = async (
    nextStatus: 'bot' | 'aguardando_humano' | 'em_atendimento' | 'resolvido'
  ) => {
    if (!selectedTicket) return;
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${selectedTicket.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao atualizar status.');
      }
      setSelectedTicket(data.ticket);
      loadTickets(true);
      const labels: Record<string, string> = {
        bot: 'Atendimento reaberto.',
        em_atendimento: 'Atendimento assumido por você.',
        resolvido: 'Atendimento marcado como resolvido.',
        aguardando_humano: 'Movido para fila aguardando atendimento.',
      };
      notify('success', labels[nextStatus] || 'Status atualizado.');
    } catch (err: any) {
      notify('error', err.message || 'Erro ao alterar status.');
    }
  };

  const handleApproveDraft = async (resolveAfterSend = false) => {
    if (!selectedTicket) return;
    const textToSend = (draftEditMode ? draftText : selectedTicket.pendingDraftText || draftText).trim();
    if (!textToSend) {
      notify('error', 'O rascunho está vazio.');
      return;
    }
    setDraftBusy(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${selectedTicket.id}/draft/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToSend, resolveAfterSend }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Erro ao aprovar e enviar rascunho.');
      }
      setDraftEditMode(false);
      setDraftText('');
      await Promise.all([
        loadTicketThread(selectedTicket.id, true),
        loadTicketXRay(selectedTicket.id, true),
        loadTickets(true),
      ]);
      notify(
        'success',
        resolveAfterSend ? 'Resposta enviada e atendimento resolvido.' : 'Resposta enviada no WhatsApp.'
      );
    } catch (err: any) {
      notify('error', err.message || 'Falha ao enviar rascunho.');
    } finally {
      setDraftBusy(false);
    }
  };

  const handleDiscardDraft = async () => {
    if (!selectedTicket) return;
    setDraftBusy(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${selectedTicket.id}/draft/discard`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao descartar rascunho.');
      }
      setDraftEditMode(false);
      setDraftText('');
      setSelectedTicket(data.ticket);
      loadTickets(true);
      notify('success', 'Rascunho descartado.');
    } catch (err: any) {
      notify('error', err.message || 'Erro ao descartar.');
    } finally {
      setDraftBusy(false);
    }
  };

  const handleRegenerateDraft = async (instructionOverride?: string) => {
    if (!selectedTicket) return;
    setDraftBusy(true);
    try {
      const instructionToUse =
        instructionOverride !== undefined ? instructionOverride : customInstruction.trim();
      const res = await fetchWithAuth(
        `/api/wa-atendimento/tickets/${selectedTicket.id}/draft/regenerate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instruction: instructionToUse || undefined,
            currentDraft: draftText || selectedTicket.pendingDraftText || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao gerar sugestão.');
      }
      if (instructionOverride === undefined) setCustomInstruction('');
      setDraftText(data.draftText || '');
      setSelectedTicket(data.ticket);
      loadTicketXRay(selectedTicket.id, true);
      loadTickets(true);
      notify('success', `Sugestão gerada em ${data.latencyMs}ms.`);
    } catch (err: any) {
      notify('error', err.message || 'Erro ao gerar sugestão de resposta.');
    } finally {
      setDraftBusy(false);
    }
  };

  const handleSendManual = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedTicket) return;
    const text = manualText.trim();
    if (!text) return;

    setSendingManual(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${selectedTicket.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, pauseAi: pauseOnManualSend }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao enviar mensagem.');
      }
      setManualText('');
      await Promise.all([loadTicketThread(selectedTicket.id, true), loadTickets(true)]);
    } catch (err: any) {
      notify('error', err.message || 'Erro ao enviar mensagem.');
    } finally {
      setSendingManual(false);
    }
  };

  const pendingAction = useMemo(
    () => safeParseAction(selectedTicket?.pendingActionJson),
    [selectedTicket?.pendingActionJson]
  );

  useEffect(() => {
    if (!pendingAction) {
      setActionPayload({});
      setActionWhatsappText('');
      return;
    }
    setActionPayload({ ...(pendingAction.payload || {}) });
    const draftFallback = selectedTicket?.pendingDraftText?.trim();
    if (draftFallback) {
      setActionWhatsappText(draftFallback);
    } else if (pendingAction.type === 'criar_reserva_cliente') {
      setActionWhatsappText(
        `✅ Reserva confirmada para *${pendingAction.payload?.data || ''}* na embarcação *${pendingAction.payload?.embarcacaoNome || ''}*. Qualquer ajuste, conte com a gente!`
      );
    } else if (pendingAction.type === 'cancelar_reserva_cliente') {
      setActionWhatsappText(
        `✅ Sua reserva do dia *${pendingAction.payload?.data || ''}* foi cancelada conforme solicitado.`
      );
    } else if (pendingAction.type === 'abrir_chamado_cliente') {
      setActionWhatsappText(
        `✅ Chamado técnico registrado para *${pendingAction.payload?.embarcacaoNome || ''}* (*${pendingAction.payload?.titulo || ''}*). Nossa equipe já está acompanhando.`
      );
    } else {
      setActionWhatsappText(
        `✅ Seus dados foram registrados com sucesso. Nossa equipe comercial dará continuidade por aqui!`
      );
    }
  }, [pendingAction, selectedTicket?.pendingDraftText]);

  const handleConfirmAction = async () => {
    if (!selectedTicket || !pendingAction) return;
    setActionBusy(true);
    try {
      const res = await fetchWithAuth(
        `/api/wa-atendimento/tickets/${selectedTicket.id}/action/confirm`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            payload: actionPayload,
            sendWhatsappConfirmation: sendActionWhatsapp,
            confirmationMessage: actionWhatsappText,
            clearDraft: true,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao confirmar ação no sistema.');
      }
      await Promise.all([
        loadTicketThread(selectedTicket.id, true),
        loadTicketXRay(selectedTicket.id, true),
        loadTickets(true),
      ]);
      notify('success', data.resultSummary || 'Ação executada no sistema.');
    } catch (err: any) {
      notify('error', err.message || 'Erro ao executar ação.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRejectAction = async () => {
    if (!selectedTicket || !pendingAction) return;
    setActionBusy(true);
    try {
      const res = await fetchWithAuth(
        `/api/wa-atendimento/tickets/${selectedTicket.id}/action/reject`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao recusar ação.');
      }
      await Promise.all([
        loadTicketThread(selectedTicket.id, true),
        loadTickets(true),
      ]);
      notify('success', 'Ação pendente descartada.');
    } catch (err: any) {
      notify('error', err.message || 'Erro ao recusar ação.');
    } finally {
      setActionBusy(false);
    }
  };

  const filterTabs: Array<{ key: TicketFilterKey; label: string; count: number; hasAlert?: boolean }> =
    useMemo(
      () => [
        { key: 'abertos', label: 'Ativos', count: counts.abertos },
        {
          key: 'aguardando',
          label: 'Aprovar',
          count: counts.aguardando,
          hasAlert: counts.aguardando > 0,
        },
        { key: 'em_atendimento', label: 'Atendendo', count: counts.em_atendimento },
        { key: 'resolvido', label: 'Resolvidos', count: counts.resolvido },
        { key: 'todos', label: 'Todos', count: counts.todos },
      ],
      [counts]
    );

  const isPausedNow = Boolean(
    selectedTicket?.aiPausedUntil && Number(selectedTicket.aiPausedUntil) > Date.now()
  );

  const activeDraft = selectedTicket?.pendingDraftText || '';

  const staleHours = useMemo(() => {
    const refTs = connectionHealth?.lastIncomingAt || connectionHealth?.lastClientMessageAt || null;
    if (!refTs) return null;
    return Math.max(1, Math.floor((Date.now() - refTs) / (60 * 60 * 1000)));
  }, [connectionHealth]);

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full bg-white overflow-hidden">
      {connectionHealth?.stale && (
        <div className="px-4 py-1.5 text-xs bg-amber-50 text-amber-900 border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {connectionHealth.evolutionState !== 'open'
                ? `Recebimento do WhatsApp parado (conexão: ${connectionHealth.evolutionState}). Reconecte o QR em Configurações.`
                : `Recebimento do WhatsApp parado: nenhuma mensagem recebida há ${staleHours ?? '?'}h (conexão: ${connectionHealth.evolutionState}).`}
            </span>
          </div>
          {canRestartEvolution && (
            <button
              type="button"
              onClick={handleRestartEvolution}
              disabled={restartingEvolution}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white border border-amber-300 text-amber-900 hover:bg-amber-100/70 disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw
                className={`w-3 h-3 ${restartingEvolution ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              <span>{restartingEvolution ? 'Reiniciando...' : 'Reiniciar conexão'}</span>
            </button>
          )}
        </div>
      )}

      {banner && (
        <div
          className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b shrink-0 ${
            banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
              : 'bg-rose-50 text-rose-800 border-rose-200/80'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-0.5 rounded hover:bg-black/5 transition-colors"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* COLUNA 1: FILA DE CONVERSAS */}
        <aside
          className={`${
            mobilePane === 'list' ? 'flex' : 'hidden lg:flex'
          } w-full lg:w-[320px] xl:w-[340px] shrink-0 border-r border-slate-200/80 flex-col min-h-0 bg-white`}
        >
          <div className="p-3 border-b border-slate-200/80 space-y-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome ou telefone"
                  className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77] transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={() => loadTickets()}
                disabled={loadingTickets}
                title="Atualizar fila"
                className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 inline-flex items-center justify-center disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loadingTickets ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                />
              </button>
              {counts.abertos > 0 && (
                <button
                  type="button"
                  onClick={handleResolveStale}
                  disabled={resolvingStale}
                  title="Encerrar conversas inativas (+12h) sem pendências"
                  className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 inline-flex items-center justify-center disabled:opacity-50 transition-colors"
                >
                  <CheckCheck
                    className={`w-4 h-4 ${resolvingStale ? 'opacity-50' : ''}`}
                    strokeWidth={1.5}
                  />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
              {filterTabs.map((t) => {
                const active = filter === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setFilter(t.key)}
                    className={`shrink-0 h-7 px-2.5 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                      active
                        ? 'bg-[#186b77]/10 text-[#186b77]'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {t.hasAlert && !active && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                    )}
                    <span>{t.label}</span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        active ? 'text-[#186b77]/80' : 'text-slate-400'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto light-scrollbar divide-y divide-slate-100">
            {loadingTickets && tickets.length === 0 ? (
              <div className="p-3 space-y-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-slate-50 animate-pulse space-y-2">
                    <div className="flex justify-between">
                      <div className="h-3.5 w-32 bg-slate-200 rounded" />
                      <div className="h-3 w-10 bg-slate-200 rounded" />
                    </div>
                    <div className="h-3 w-48 bg-slate-200/80 rounded" />
                    <div className="h-3 w-24 bg-slate-200/60 rounded" />
                  </div>
                ))}
              </div>
            ) : tickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhuma conversa encontrada nesta fila.
              </div>
            ) : (
              tickets.map((t) => {
                const selected = t.id === selectedTicketId;
                const hasDraft = Boolean(t.pendingDraftText && t.pendingDraftText.trim());
                const statusMeta = getTicketStatusMeta(t);

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTicket(t.id)}
                    className={`w-full text-left px-4 py-3 transition-colors flex flex-col gap-1 focus:outline-none focus-visible:bg-slate-50 ${
                      selected ? 'bg-[#186b77]/[0.07]' : 'hover:bg-slate-50/80 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[13px] truncate ${
                          selected ? 'font-semibold text-slate-900' : 'font-medium text-slate-900'
                        }`}
                      >
                        {t.contactName || t.phoneDigits || t.remoteJid}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {formatTimeShort(t.lastMessageAt)}
                      </span>
                    </div>

                    {hasDistinctPushName(t.contactName, t.whatsappPushName) && (
                      <span className="text-[11px] text-slate-400 truncate">
                        WhatsApp: {t.whatsappPushName}
                      </span>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 truncate">
                        {t.lastMessagePreview || 'Sem mensagens'}
                      </span>
                      {Number(t.unreadCount || 0) > 0 && (
                        <span className="shrink-0 min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#186b77] text-white text-[11px] font-medium tabular-nums inline-flex items-center justify-center">
                          {t.unreadCount}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 truncate">
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                        <span>{statusMeta.label}</span>
                      </span>

                      {hasDraft && (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium shrink-0">
                          <span aria-hidden="true">·</span>
                          <span>Rascunho</span>
                        </span>
                      )}

                      {t.clienteId && (
                        <span
                          className={`inline-flex items-center gap-1 shrink-0 ${
                            t.clienteStatusFinanceiro === 'inadimplente'
                              ? 'text-rose-600 font-medium'
                              : 'text-slate-500'
                          }`}
                        >
                          <span aria-hidden="true">·</span>
                          <span>
                            {t.clienteStatusFinanceiro === 'inadimplente' ? 'Inadimplente' : 'Cotista'}
                          </span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* COLUNA 2: CONVERSA E RESPOSTA */}
        <section
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden lg:flex'
          } flex-1 min-w-0 flex-col min-h-0 bg-[#f6f8f9]`}
        >
          {!selectedTicket ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-11 h-11 rounded-full bg-white border border-slate-200/80 flex items-center justify-center text-slate-400 mb-3">
                <MessageSquare className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <p className="text-sm font-medium text-slate-800">Selecione uma conversa</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">
                Escolha um atendimento na lista ao lado para ler o histórico, revisar rascunhos
                sugeridos ou responder pelo WhatsApp.
              </p>
            </div>
          ) : (
            <>
              {/* Cabeçalho da conversa */}
              <div className="px-4 py-3 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobilePane('list')}
                    className="lg:hidden h-8 w-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center shrink-0"
                    aria-label="Voltar para lista"
                  >
                    <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200/70 text-slate-700 flex items-center justify-center text-xs font-medium shrink-0">
                    {getInitials(selectedTicket.contactName || selectedTicket.phoneDigits)}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-semibold text-sm text-slate-900 truncate">
                      {selectedTicket.contactName || selectedTicket.phoneDigits}
                    </h2>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums">
                        +{selectedTicket.phoneDigits || selectedTicket.canonicalPhoneKey}
                      </span>
                      {hasDistinctPushName(selectedTicket.contactName, selectedTicket.whatsappPushName) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600">
                            WhatsApp: {selectedTicket.whatsappPushName}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{selectedTicket.instanceName}</span>
                      {isPausedNow && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium tabular-nums">
                            <Clock className="w-3 h-3" strokeWidth={1.5} />
                            Pausado até {formatTimeShort(selectedTicket.aiPausedUntil)}
                          </span>
                        </>
                      )}
                      {selectedTicket.assignedTo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600">{selectedTicket.assignedTo}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRegenerateDraft('')}
                    disabled={draftBusy}
                    title="Gerar sugestão de resposta para revisar antes de enviar"
                    className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium disabled:opacity-50 transition-colors"
                  >
                    <PenLine
                      className={`w-3.5 h-3.5 ${draftBusy ? 'opacity-50' : ''}`}
                      strokeWidth={1.5}
                    />
                    <span>Sugerir resposta</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleAi}
                    className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium transition-colors"
                  >
                    {selectedTicket.aiEnabled ? (
                      <>
                        <Pause className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                        <span>Pausar automação</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                        <span>Reativar automação</span>
                      </>
                    )}
                  </button>

                  {selectedTicket.status !== 'em_atendimento' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('em_atendimento')}
                      className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium transition-colors"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                      <span>Assumir</span>
                    </button>
                  )}

                  {selectedTicket.status !== 'resolvido' ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('resolvido')}
                      className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium transition-colors"
                    >
                      <CheckCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Resolver</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('bot')}
                      className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                      <span>Reabrir</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setMobilePane('info')}
                    className="lg:hidden h-8 w-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center"
                    title="Detalhes do cliente"
                    aria-label="Detalhes do cliente"
                  >
                    <Info className="w-4 h-4" strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowXray((v) => !v)}
                    title={showXray ? 'Ocultar detalhes do cliente' : 'Mostrar detalhes do cliente'}
                    className="hidden lg:inline-flex h-8 w-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 items-center justify-center transition-colors"
                  >
                    {showXray ? (
                      <PanelRightClose className="w-4 h-4" strokeWidth={1.5} />
                    ) : (
                      <PanelRightOpen className="w-4 h-4" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
              </div>

              {/* Lista de mensagens */}
              <div className="flex-1 overflow-y-auto light-scrollbar px-4 sm:px-6 py-4 space-y-3">
                {loadingMessages && messages.length === 0 ? (
                  <div className="space-y-3 py-4">
                    <div className="h-12 w-60 bg-white border border-slate-200/70 rounded-2xl animate-pulse" />
                    <div className="h-14 w-72 bg-slate-200/70 rounded-2xl ml-auto animate-pulse" />
                    <div className="h-10 w-52 bg-white border border-slate-200/70 rounded-2xl animate-pulse" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-center text-xs text-slate-500 py-10">
                    Nenhuma mensagem registrada nesta conversa.
                  </div>
                ) : (
                  messages.map((m, idx) => {
                    const isSystem = m.senderType === 'system';
                    const isOut = m.direction === 'out';
                    const isAi = m.senderType === 'ai';
                    const isDarkBubble = isOut && !isAi && !isSystem;
                    const textBody = m.body || m.transcript || `[${m.messageType}]`;

                    const currentDayKey = getDayKey(m.createdAt);
                    const prevDayKey = idx > 0 ? getDayKey(messages[idx - 1].createdAt) : '';
                    const showDaySeparator = idx === 0 || currentDayKey !== prevDayKey;

                    return (
                      <React.Fragment key={m.id}>
                        {showDaySeparator && (
                          <div className="flex justify-center py-1">
                            <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200/80 text-[11px] text-slate-500 tabular-nums">
                              {formatDayDivider(m.createdAt)}
                            </span>
                          </div>
                        )}

                        {isSystem ? (
                          <div className="flex justify-center py-0.5">
                            <div className="max-w-[90%] px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200/80 text-[11px] text-slate-600 text-center">
                              {textBody} · <span className="tabular-nums">{formatTimeShort(m.createdAt)}</span>
                            </div>
                          </div>
                        ) : (
                          <div className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[82%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                              !isOut
                                ? 'bg-white text-slate-800 border border-slate-200/80 rounded-tl-sm shadow-[0_1px_1px_rgba(0,0,0,0.02)]'
                                : isAi
                                  ? 'bg-[#eaf1f2] text-slate-900 border border-[#d5e3e5] rounded-tr-sm'
                                  : 'bg-[#186b77] text-white rounded-tr-sm'
                            }`}
                          >
                            {m.quotedText && (
                              <div
                                className={`mb-2 px-2.5 py-1.5 rounded-lg text-xs ${
                                  isDarkBubble
                                    ? 'bg-white/15 text-white/90'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {m.quotedText}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap break-words">
                              {renderWhatsappText(textBody, isDarkBubble)}
                            </div>
                          </div>
                          <span className="mt-1 px-1 text-[11px] text-slate-400 tabular-nums">
                            {isOut
                              ? isAi
                                ? m.senderName || 'Assistente automático'
                                : m.senderName || 'Você'
                              : m.senderName || 'Cliente'}{' '}
                            · {formatTimeShort(m.createdAt)}
                          </span>
                        </div>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Painel de confirmação de ação no sistema */}
              {pendingAction && (
                <div className="mx-4 mb-3 rounded-xl border border-[#186b77]/30 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
                  <div className="px-3.5 py-2 bg-[#186b77]/[0.06] border-b border-[#186b77]/15 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-900">
                      <span className="w-2 h-2 rounded-full bg-[#186b77] shrink-0" />
                      <span>
                        Ação para {selectedTicket.contactName || selectedTicket.phoneDigits} ·{' '}
                        {ACTION_TYPE_LABELS[pendingAction.type] || pendingAction.type}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRejectAction}
                      disabled={actionBusy}
                      className="h-7 px-2 rounded-md bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 text-[11px] font-medium disabled:opacity-50 transition-colors"
                    >
                      Descartar
                    </button>
                  </div>

                  <div className="p-3 space-y-2.5 text-xs">
                    {pendingAction.summary && (
                      <p className="text-slate-700 leading-relaxed">{pendingAction.summary}</p>
                    )}

                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sendActionWhatsapp}
                        onChange={(e) => setSendActionWhatsapp(e.target.checked)}
                        className="rounded border-slate-300 text-[#186b77] focus:ring-[#186b77]"
                      />
                      <span>Enviar mensagem de confirmação ao cliente no WhatsApp</span>
                    </label>

                    {sendActionWhatsapp && (
                      <textarea
                        value={actionWhatsappText}
                        onChange={(e) => setActionWhatsappText(e.target.value)}
                        rows={2}
                        className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                      />
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleConfirmAction}
                        disabled={actionBusy}
                        className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium disabled:opacity-50 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>{actionBusy ? 'Executando...' : 'Confirmar e executar'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Painel de revisão de rascunho */}
              {activeDraft && (
                <div className="mx-4 mb-3 rounded-xl border border-amber-200/90 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
                  <div className="px-3.5 py-2 bg-amber-50/60 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-900">
                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                      <span>
                        Rascunho para {selectedTicket.contactName || selectedTicket.phoneDigits}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (!draftEditMode) setDraftText(activeDraft);
                          setDraftEditMode((v) => !v);
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium transition-colors"
                      >
                        {draftEditMode ? (
                          <>
                            <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>Prévia</span>
                          </>
                        ) : (
                          <>
                            <Edit3 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>Editar</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRegenerateDraft(
                            'Reescreva de forma mais curta e direta, mantendo formatação WhatsApp.'
                          )
                        }
                        disabled={draftBusy}
                        className="h-7 px-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium disabled:opacity-50 transition-colors"
                      >
                        Mais curto
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRegenerateDraft(
                            'Reescreva em tom mais formal e institucional, mantendo formatação WhatsApp.'
                          )
                        }
                        disabled={draftBusy}
                        className="h-7 px-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium disabled:opacity-50 transition-colors"
                      >
                        Mais formal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRegenerateDraft('')}
                        disabled={draftBusy}
                        title="Gerar nova sugestão"
                        className="h-7 w-7 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 inline-flex items-center justify-center disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${draftBusy ? 'animate-spin' : ''}`}
                          strokeWidth={1.5}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={handleDiscardDraft}
                        disabled={draftBusy}
                        title="Descartar rascunho"
                        className="h-7 w-7 rounded-md bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 inline-flex items-center justify-center disabled:opacity-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  <div className="p-3 space-y-2.5">
                    {draftEditMode ? (
                      <textarea
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        rows={4}
                        className="w-full p-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                      />
                    ) : (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-[13px] text-slate-800 max-h-36 overflow-y-auto light-scrollbar leading-relaxed">
                        {renderWhatsappText(draftText || activeDraft, false)}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={customInstruction}
                        onChange={(e) => setCustomInstruction(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customInstruction.trim()) {
                            e.preventDefault();
                            handleRegenerateDraft();
                          }
                        }}
                        placeholder="Instrução rápida para ajustar (ex: peça o horário da saída)"
                        className="flex-1 min-w-[200px] h-8 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                      />
                      {customInstruction.trim() && (
                        <button
                          type="button"
                          onClick={() => handleRegenerateDraft()}
                          disabled={draftBusy}
                          className="h-8 px-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium disabled:opacity-50 transition-colors"
                        >
                          Aplicar
                        </button>
                      )}
                      <div className="ml-auto flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApproveDraft(true)}
                          disabled={draftBusy}
                          title="Enviar resposta e já mover atendimento para Resolvidos"
                          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium disabled:opacity-50 transition-colors"
                        >
                          <CheckCheck className="w-3.5 h-3.5 text-[#186b77]" strokeWidth={1.5} />
                          <span>Enviar e resolver</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveDraft(false)}
                          disabled={draftBusy}
                          className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium disabled:opacity-50 transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>Aprovar e enviar</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Campo de resposta manual */}
              <form
                onSubmit={handleSendManual}
                className="px-4 py-3 bg-white border-t border-slate-200/80 space-y-2 shrink-0"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendManual();
                      }
                    }}
                    rows={2}
                    placeholder="Escreva uma mensagem para o WhatsApp"
                    className="flex-1 px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg resize-none text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={sendingManual || !manualText.trim()}
                    className="h-[54px] px-4 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Enviar</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pauseOnManualSend}
                      onChange={(e) => setPauseOnManualSend(e.target.checked)}
                      className="rounded border-slate-300 text-[#186b77] focus:ring-[#186b77]"
                    />
                    <span>Pausar automação ao enviar manualmente</span>
                  </label>
                  <span className="hidden sm:inline text-slate-400">
                    Enter envia · Shift+Enter quebra linha
                  </span>
                </div>
              </form>
            </>
          )}
        </section>

        {/* COLUNA 3: DETALHES DO CLIENTE */}
        {(showXray || mobilePane === 'info') && (
          <aside
            className={`${
              mobilePane === 'info' ? 'flex' : showXray ? 'hidden lg:flex' : 'hidden'
            } w-full lg:w-[310px] xl:w-[336px] shrink-0 border-l border-slate-200/80 bg-white flex-col min-h-0`}
          >
            <div className="px-4 py-3 border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobilePane('chat')}
                  className="lg:hidden h-7 w-7 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center"
                  aria-label="Voltar para conversa"
                >
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <span className="text-xs font-semibold text-slate-900">Detalhes do cliente</span>
              </div>

              {selectedTicketId && (
                <button
                  type="button"
                  onClick={() => loadTicketXRay(selectedTicketId)}
                  disabled={loadingXray}
                  className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-500 inline-flex items-center justify-center transition-colors"
                  title="Atualizar dados"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingXray ? 'animate-spin' : ''}`}
                    strokeWidth={1.5}
                  />
                </button>
              )}
            </div>

            {selectedTicket && (
              <div className="px-4 pt-2 border-b border-slate-200/80 flex items-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={() => setXrayTab('resumo')}
                  className={`pb-2 text-xs font-medium border-b-2 transition-colors ${
                    xrayTab === 'resumo'
                      ? 'border-[#186b77] text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Resumo
                </button>
                <button
                  type="button"
                  onClick={() => setXrayTab('registros')}
                  className={`pb-2 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    xrayTab === 'registros'
                      ? 'border-[#186b77] text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span>Registros</span>
                  {xray && (
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {xray.logs.length}
                    </span>
                  )}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto light-scrollbar">
              {!selectedTicket ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Selecione uma conversa para consultar ficha do cotista, embarcações, reservas e
                  títulos em aberto.
                </div>
              ) : !xray ? (
                <div className="p-4 space-y-3">
                  <div className="h-24 rounded-xl bg-slate-50 animate-pulse" />
                  <div className="h-20 rounded-xl bg-slate-50 animate-pulse" />
                  <div className="h-20 rounded-xl bg-slate-50 animate-pulse" />
                </div>
              ) : xrayTab === 'resumo' ? (
                <div className="p-4 space-y-5 text-xs">
                  {/* Ficha do cliente */}
                  {xray.cliente ? (
                    <div className="space-y-3 pb-4 border-b border-slate-100">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200/80 text-slate-700 flex items-center justify-center font-semibold text-xs shrink-0">
                            {getInitials(xray.cliente.nome)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {xray.cliente.nome}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {xray.cliente.plano || 'Plano padrão'} · {xray.cliente.status || 'ativo'}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium shrink-0 ${
                            xray.cliente.statusFinanceiro === 'inadimplente'
                              ? 'text-rose-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              xray.cliente.statusFinanceiro === 'inadimplente'
                                ? 'bg-rose-500'
                                : 'bg-emerald-500'
                            }`}
                          />
                          {xray.cliente.statusFinanceiro === 'inadimplente'
                            ? 'Inadimplente'
                            : 'Em dia'}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-[11px] text-slate-600">
                        <div className="flex items-center gap-2">
                          <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.5} />
                          <span className="tabular-nums">
                            {xray.cliente.telefone || selectedTicket.phoneDigits}
                          </span>
                        </div>
                        {xray.cliente.email && (
                          <div className="flex items-center gap-2 min-w-0">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.5} />
                            <span className="truncate">{xray.cliente.email}</span>
                          </div>
                        )}
                        {xray.cliente.observacoesFinanceiras && (
                          <div className="mt-2 p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/80 text-[11px] text-amber-900 leading-relaxed">
                            {xray.cliente.observacoesFinanceiras}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-slate-600 space-y-1">
                      <p className="font-medium text-slate-800">Visitante sem cadastro</p>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Número{' '}
                        <span className="tabular-nums">
                          +{selectedTicket.phoneDigits || selectedTicket.canonicalPhoneKey}
                        </span>{' '}
                        não vinculado a um cotista.
                      </p>
                    </div>
                  )}

                  {/* Embarcações */}
                  <div className="space-y-2">
                    <h4 className="font-semibold text-slate-900 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Anchor className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                        <span>Embarcações</span>
                      </span>
                      <span className="text-[11px] font-normal text-slate-400 tabular-nums">
                        {xray.embarcacoes.length}
                      </span>
                    </h4>
                    {xray.embarcacoes.length === 0 ? (
                      <p className="text-[11px] text-slate-400">Nenhuma embarcação vinculada.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg overflow-hidden">
                        {xray.embarcacoes.map((b) => (
                          <div
                            key={`${b.id}-${b.cota}`}
                            className="px-3 py-2 bg-white flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 truncate">{b.nome}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {b.tipo} {b.cota ? `· Cota ${b.cota}` : ''}
                              </p>
                            </div>
                            {b.emManutencao && (
                              <span className="inline-flex items-center gap-1 text-amber-700 text-[11px] font-medium shrink-0">
                                <Wrench className="w-3 h-3" strokeWidth={1.5} />
                                Manutenção
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Próximas reservas */}
                  <div className="space-y-2">
                    <h4 className="font-semibold text-slate-900 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                        <span>Próximas reservas</span>
                      </span>
                      <span className="text-[11px] font-normal text-slate-400 tabular-nums">
                        {xray.proximasReservas.length}
                      </span>
                    </h4>
                    {xray.proximasReservas.length === 0 ? (
                      <p className="text-[11px] text-slate-400">Sem reservas futuras.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg overflow-hidden">
                        {xray.proximasReservas.map((r) => (
                          <div key={r.id} className="px-3 py-2 bg-white space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-800 tabular-nums">
                                {r.data} ({r.periodo})
                              </span>
                              <span className="text-[11px] font-medium text-[#186b77]">
                                {r.statusMarina || r.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {r.embarcacaoNome || 'Embarcação'}
                              {r.previsaoSaida ? ` · Saída ${r.previsaoSaida}` : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Financeiro */}
                  <div className="space-y-2">
                    <h4 className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} />
                      <span>Financeiro em aberto</span>
                    </h4>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                      <div>
                        <p className="text-[11px] text-slate-500">Total em aberto</p>
                        <p className="font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
                          {formatCurrencyBr(xray.financeiro.totalEmAberto)}
                        </p>
                      </div>
                      <div className="text-right text-[11px] tabular-nums">
                        <p className="text-slate-600">{xray.financeiro.qtdEmAberto} título(s)</p>
                        {xray.financeiro.qtdAtrasado > 0 && (
                          <p className="text-rose-600 font-medium">
                            {xray.financeiro.qtdAtrasado} atrasado(s)
                          </p>
                        )}
                      </div>
                    </div>
                    {xray.financeiro.itens.length > 0 && (
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg overflow-hidden">
                        {xray.financeiro.itens.map((tx) => (
                          <div
                            key={tx.id}
                            className="px-3 py-2 bg-white flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 truncate">
                                {tx.descricao || tx.categoria}
                              </p>
                              <p className="text-slate-500 tabular-nums">Venc: {tx.dataVencimento}</p>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <p className="font-medium text-slate-900">
                                {formatCurrencyBr(tx.valor)}
                              </p>
                              <span
                                className={
                                  tx.status === 'atrasado' ? 'text-rose-600 font-medium' : 'text-amber-700'
                                }
                              >
                                {tx.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 space-y-2">
                  {xray.logs.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-6">
                      Nenhuma execução registrada nesta conversa.
                    </p>
                  ) : (
                    xray.logs.map((l) => (
                      <div
                        key={l.id}
                        className={`p-2.5 rounded-lg border text-[11px] ${
                          l.status === 'error'
                            ? 'bg-rose-50/70 border-rose-200 text-rose-800'
                            : 'bg-slate-50 border-slate-200/80 text-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-medium text-slate-800">
                          <span className="truncate font-mono text-[11px]">{l.model}</span>
                          <span
                            className={`text-[11px] ${
                              l.status === 'error'
                                ? 'text-rose-600'
                                : l.status === 'fallback'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {l.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500 mt-1 tabular-nums">
                          <span>
                            {l.inputTokens + l.outputTokens} tok · {l.latencyMs}ms
                          </span>
                          <span>{formatDateTimeShort(l.createdAt)}</span>
                        </div>
                        {l.errorMessage && (
                          <p className="mt-1.5 flex items-start gap-1 text-rose-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                            <span className="break-words">{l.errorMessage}</span>
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
