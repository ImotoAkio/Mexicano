import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  Anchor,
  Bot,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { fetchWithAuth, getAdminToken } from '../../utils/apiAuth';

export type TicketFilterKey = 'todos' | 'aguardando' | 'bot' | 'em_atendimento' | 'resolvido';

interface TicketCounts {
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
  clienteId: string | null;
  clienteStatusFinanceiro?: string | null;
  status: 'bot' | 'aguardando_humano' | 'em_atendimento' | 'resolvido' | string;
  aiEnabled: number | boolean;
  aiPausedUntil: number | null;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: number;
  pendingDraftText: string | null;
  assignedTo: string | null;
  handoffReason: string | null;
}

interface AtendimentoMessage {
  id: string;
  ticketId: string;
  direction: 'in' | 'out';
  senderType: 'client' | 'ai' | 'human';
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

function formatCurrencyBr(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function renderInlineWhatsappTokens(line: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex = /(https?:\/\/[^\s]+)|(\*[^*\n]+\*)|(_[^_\n]+_)|(~[^~\n]+~)|(`[^`\n]+`)/g;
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
          className="underline text-sky-600 dark:text-sky-300 break-all"
        >
          {full}
        </a>
      );
    } else if (match[2]) {
      parts.push(
        <strong key={key} className="font-semibold">
          {full.slice(1, -1)}
        </strong>
      );
    } else if (match[3]) {
      parts.push(
        <em key={key} className="italic">
          {full.slice(1, -1)}
        </em>
      );
    } else if (match[4]) {
      parts.push(
        <del key={key} className="line-through opacity-75">
          {full.slice(1, -1)}
        </del>
      );
    } else if (match[5]) {
      parts.push(
        <code key={key} className="px-1 py-0.5 rounded bg-black/10 font-mono text-[0.85em]">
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

function renderWhatsappText(text: string): React.ReactNode {
  const lines = String(text || '').split('\n');
  return lines.map((line, i) => (
    <React.Fragment key={i}>
      {renderInlineWhatsappTokens(line, `l${i}`)}
      {i < lines.length - 1 && <br />}
    </React.Fragment>
  ));
}

export const WhaticketInboxView: React.FC = () => {
  const [filter, setFilter] = useState<TicketFilterKey>('todos');
  const [search, setSearch] = useState('');
  const [tickets, setTickets] = useState<AtendimentoTicket[]>([]);
  const [counts, setCounts] = useState<TicketCounts>({
    todos: 0,
    aguardando: 0,
    bot: 0,
    em_atendimento: 0,
    resolvido: 0,
  });
  const [loadingTickets, setLoadingTickets] = useState(false);

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<AtendimentoTicket | null>(null);
  const [messages, setMessages] = useState<AtendimentoMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [xray, setXray] = useState<TicketXRayData | null>(null);
  const [loadingXray, setLoadingXray] = useState(false);
  const [showXray, setShowXray] = useState(true);

  const [draftEditMode, setDraftEditMode] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [customInstruction, setCustomInstruction] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);

  const [manualText, setManualText] = useState('');
  const [pauseOnManualSend, setPauseOnManualSend] = useState(true);
  const [sendingManual, setSendingManual] = useState(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedTicketId;

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    window.setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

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
        if (res.ok && data.success && data.ticket) {
          setSelectedTicket(data.ticket);
          setMessages(data.messages || []);
          if (data.ticket.pendingDraftText !== undefined) {
            setDraftText(data.ticket.pendingDraftText || '');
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
        if (!silent) setLoadingMessages(false);
      }
    },
    []
  );

  const loadTicketXRay = useCallback(async (ticketId: string, silent = false) => {
    if (!silent) setLoadingXray(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${ticketId}/xray`);
      const data = await res.json();
      if (res.ok && data.success) {
        setXray(data);
      }
    } catch (err) {
      console.error('[WhaticketInbox] Erro ao carregar Raio-X:', err);
    } finally {
      if (!silent) setLoadingXray(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (!selectedTicketId) {
      setSelectedTicket(null);
      setMessages([]);
      setXray(null);
      setDraftText('');
      setDraftEditMode(false);
      return;
    }
    loadTicketThread(selectedTicketId);
    loadTicketXRay(selectedTicketId);
  }, [selectedTicketId, loadTicketThread, loadTicketXRay]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedTicketId]);

  // Socket.io tempo real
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

    socket.on('wa_atendimento:ticket_updated', handleTicketEvent);
    socket.on('wa_atendimento:message_created', handleTicketEvent);
    socket.on('wa_atendimento:draft_ready', handleTicketEvent);

    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      socket.off('wa_atendimento:ticket_updated', handleTicketEvent);
      socket.off('wa_atendimento:message_created', handleTicketEvent);
      socket.off('wa_atendimento:draft_ready', handleTicketEvent);
      socket.disconnect();
    };
  }, [loadTickets, loadTicketThread, loadTicketXRay]);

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
        throw new Error(data.message || 'Falha ao alternar IA.');
      }
      setSelectedTicket(data.ticket);
      loadTickets(true);
      notify(
        'success',
        nextEnabled ? 'IA reativada neste atendimento.' : 'IA pausada — modo manual ativo.'
      );
    } catch (err: any) {
      notify('error', err.message || 'Erro ao atualizar IA.');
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
        bot: 'Atendimento devolvido para a IA.',
        em_atendimento: 'Atendimento assumido por você.',
        resolvido: 'Atendimento marcado como resolvido.',
        aguardando_humano: 'Movido para fila aguardando humano.',
      };
      notify('success', labels[nextStatus] || 'Status atualizado.');
    } catch (err: any) {
      notify('error', err.message || 'Erro ao alterar status.');
    }
  };

  const handleApproveDraft = async () => {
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
        body: JSON.stringify({ text: textToSend }),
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
      notify('success', 'Rascunho aprovado e enviado no WhatsApp.');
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
        throw new Error(data.message || 'Falha ao gerar sugestão IA.');
      }
      if (instructionOverride === undefined) setCustomInstruction('');
      setDraftText(data.draftText || '');
      setSelectedTicket(data.ticket);
      loadTicketXRay(selectedTicket.id, true);
      loadTickets(true);
      notify('success', `Sugestão gerada (${data.model}, ${data.latencyMs}ms).`);
    } catch (err: any) {
      notify('error', err.message || 'Erro ao gerar sugestão do Copiloto.');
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
      await Promise.all([
        loadTicketThread(selectedTicket.id, true),
        loadTickets(true),
      ]);
    } catch (err: any) {
      notify('error', err.message || 'Erro ao enviar mensagem.');
    } finally {
      setSendingManual(false);
    }
  };

  const filterTabs: Array<{ key: TicketFilterKey; label: string; count: number; highlight?: boolean }> =
    useMemo(
      () => [
        { key: 'todos', label: 'Todos', count: counts.todos },
        {
          key: 'aguardando',
          label: 'Aprovar / Fila',
          count: counts.aguardando,
          highlight: counts.aguardando > 0,
        },
        { key: 'bot', label: 'IA', count: counts.bot },
        { key: 'em_atendimento', label: 'Atendendo', count: counts.em_atendimento },
        { key: 'resolvido', label: 'Resolvidos', count: counts.resolvido },
      ],
      [counts]
    );

  const isPausedNow = Boolean(
    selectedTicket?.aiPausedUntil && Number(selectedTicket.aiPausedUntil) > Date.now()
  );

  const activeDraft = selectedTicket?.pendingDraftText || '';

  return (
    <div className="flex flex-col flex-1 h-full min-h-[520px] bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {banner && (
        <div
          className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b ${
            banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="p-0.5 hover:opacity-70">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* COLUNA 1: FILA DE TICKETS */}
        <div className="lg:col-span-3 border-r border-slate-200 flex flex-col min-h-0 bg-slate-50/40">
          <div className="p-3 border-b border-slate-200 space-y-2.5 bg-white">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar contato ou número..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                />
              </div>
              <button
                onClick={() => loadTickets()}
                disabled={loadingTickets}
                title="Atualizar fila"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingTickets ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {filterTabs.map((t) => {
                const active = filter === t.key;
                return (
                  <button
                    key={t.key}
                    onClick={() => setFilter(t.key)}
                    className={`shrink-0 px-2 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 ${
                      active
                        ? 'bg-teal-600 text-white shadow-sm'
                        : t.highlight
                          ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span
                      className={`px-1 rounded text-[10px] ${
                        active ? 'bg-white/20 text-white' : 'bg-white/80 text-slate-700'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {tickets.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nenhum atendimento encontrado nesta fila.
              </div>
            ) : (
              tickets.map((t) => {
                const selected = t.id === selectedTicketId;
                const hasDraft = Boolean(t.pendingDraftText && t.pendingDraftText.trim());
                const paused = Boolean(t.aiPausedUntil && Number(t.aiPausedUntil) > Date.now());

                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTicketId(t.id)}
                    className={`w-full text-left px-3 py-2.5 transition-colors flex flex-col gap-1 ${
                      selected
                        ? 'bg-teal-50/90 border-l-4 border-l-teal-600'
                        : 'hover:bg-white bg-transparent border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-slate-800 truncate">
                        {t.contactName || t.phoneDigits || t.remoteJid}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatTimeShort(t.lastMessageAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 truncate">
                        {t.lastMessagePreview || 'Sem mensagens'}
                      </span>
                      {Number(t.unreadCount || 0) > 0 && (
                        <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {t.unreadCount}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                      {hasDraft && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          <Sparkles className="w-2.5 h-2.5" />
                          Rascunho IA
                        </span>
                      )}
                      {t.status === 'resolvido' ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-medium">
                          Resolvido
                        </span>
                      ) : !t.aiEnabled || t.status === 'em_atendimento' ? (
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-medium">
                          {paused ? 'IA Pausada' : 'Humano'}
                        </span>
                      ) : t.status === 'aguardando_humano' ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-medium">
                          Aguardando
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-medium">
                          IA Ativa
                        </span>
                      )}

                      {t.clienteId && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            t.clienteStatusFinanceiro === 'inadimplente'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-teal-100 text-teal-800'
                          }`}
                        >
                          {t.clienteStatusFinanceiro === 'inadimplente' ? 'Inadimplente' : 'Cotista'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* COLUNA 2: CHAT + COPILOTO */}
        <div
          className={`${
            showXray ? 'lg:col-span-6' : 'lg:col-span-9'
          } flex flex-col min-h-0 bg-slate-100/70`}
        >
          {!selectedTicket ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
              <Bot className="w-10 h-10 mb-3 text-slate-300" />
              <p className="text-sm font-semibold text-slate-600">Selecione uma conversa na fila</p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                Aqui você acompanha o histórico em tempo real, aprova ou edita rascunhos do Copiloto IA e
                responde diretamente pelo WhatsApp.
              </p>
            </div>
          ) : (
            <>
              {/* Header do Ticket */}
              <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm text-slate-800 truncate">
                      {selectedTicket.contactName || selectedTicket.phoneDigits}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono">
                      {selectedTicket.instanceName}
                    </span>
                    {isPausedNow && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">
                        <Clock className="w-2.5 h-2.5" />
                        IA pausada até {formatTimeShort(selectedTicket.aiPausedUntil)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 flex items-center gap-2">
                    <span>+{selectedTicket.phoneDigits || selectedTicket.canonicalPhoneKey}</span>
                    {selectedTicket.assignedTo && (
                      <span className="text-sky-700">• Responsável: {selectedTicket.assignedTo}</span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => handleRegenerateDraft('')}
                    disabled={draftBusy}
                    title="Gerar sugestão de resposta com a IA para revisar antes de enviar"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-medium disabled:opacity-50"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${draftBusy ? 'animate-spin' : ''}`} />
                    Sugerir IA
                  </button>

                  <button
                    onClick={handleToggleAi}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                      selectedTicket.aiEnabled
                        ? 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {selectedTicket.aiEnabled ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pausar IA
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Reativar IA
                      </>
                    )}
                  </button>

                  {selectedTicket.status !== 'em_atendimento' && (
                    <button
                      onClick={() => handleStatusChange('em_atendimento')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-medium"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Assumir
                    </button>
                  )}

                  {selectedTicket.status !== 'resolvido' ? (
                    <button
                      onClick={() => handleStatusChange('resolvido')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      Resolver
                    </button>
                  ) : (
                    <button
                      onClick={() => handleStatusChange('bot')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reabrir
                    </button>
                  )}

                  <button
                    onClick={() => setShowXray((v) => !v)}
                    title={showXray ? 'Ocultar Raio-X do Cliente' : 'Mostrar Raio-X do Cliente'}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                  >
                    {showXray ? (
                      <PanelRightClose className="w-4 h-4" />
                    ) : (
                      <PanelRightOpen className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Lista de mensagens */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {loadingMessages && messages.length === 0 ? (
                  <div className="text-center text-xs text-slate-400 py-8">Carregando mensagens...</div>
                ) : messages.length === 0 ? (
                  <div className="text-center text-xs text-slate-400 py-8">
                    Nenhuma mensagem registrada ainda.
                  </div>
                ) : (
                  messages.map((m) => {
                    const isOut = m.direction === 'out';
                    const isAi = m.senderType === 'ai';
                    const textBody = m.body || m.transcript || `[${m.messageType}]`;

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                            !isOut
                              ? 'bg-white text-slate-800 border border-slate-200 rounded-tl-sm'
                              : isAi
                                ? 'bg-indigo-600 text-white rounded-tr-sm'
                                : 'bg-teal-700 text-white rounded-tr-sm'
                          }`}
                        >
                          {m.quotedText && (
                            <div
                              className={`mb-1.5 px-2 py-1 rounded border-l-2 text-[11px] opacity-85 ${
                                isOut
                                  ? 'bg-black/15 border-white/60'
                                  : 'bg-slate-100 border-teal-500 text-slate-600'
                              }`}
                            >
                              {m.quotedText}
                            </div>
                          )}
                          <div className="whitespace-pre-wrap break-words">
                            {renderWhatsappText(textBody)}
                          </div>
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-slate-400">
                          {isOut ? (isAi ? m.senderName || 'IA' : m.senderName || 'Você') : m.senderName || 'Cliente'}{' '}
                          • {formatTimeShort(m.createdAt)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* CARD COPILOTO IA */}
              {activeDraft && (
                <div className="mx-3 mb-2 rounded-xl border-2 border-amber-300 bg-amber-50/95 shadow-sm overflow-hidden">
                  <div className="px-3 py-2 bg-amber-100/80 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>Copiloto IA — Rascunho para aprovação</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          if (!draftEditMode) setDraftText(activeDraft);
                          setDraftEditMode((v) => !v);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium"
                      >
                        {draftEditMode ? (
                          <>
                            <Eye className="w-3 h-3" />
                            Prévia
                          </>
                        ) : (
                          <>
                            <Edit3 className="w-3 h-3" />
                            Editar
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => handleRegenerateDraft('Reescreva de forma mais curta e direta, mantendo formatação WhatsApp.')}
                        disabled={draftBusy}
                        className="px-2 py-1 rounded bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium disabled:opacity-50"
                      >
                        Mais curto
                      </button>
                      <button
                        onClick={() => handleRegenerateDraft('Reescreva em tom mais formal e institucional, mantendo formatação WhatsApp.')}
                        disabled={draftBusy}
                        className="px-2 py-1 rounded bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium disabled:opacity-50"
                      >
                        Mais formal
                      </button>
                      <button
                        onClick={() => handleRegenerateDraft('')}
                        disabled={draftBusy}
                        title="Gerar outra opção"
                        className="p-1 rounded bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${draftBusy ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        onClick={handleDiscardDraft}
                        disabled={draftBusy}
                        title="Descartar rascunho"
                        className="p-1 rounded bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-3 space-y-2.5">
                    {draftEditMode ? (
                      <textarea
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        rows={4}
                        className="w-full p-2.5 text-xs bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    ) : (
                      <div className="p-2.5 rounded-lg bg-white border border-amber-200 text-xs text-slate-800 max-h-40 overflow-y-auto leading-relaxed">
                        {renderWhatsappText(draftText || activeDraft)}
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
                        placeholder="Instrução rápida para a IA ajustar (ex: peça o horário da saída)..."
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-white border border-amber-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                      />
                      {customInstruction.trim() && (
                        <button
                          onClick={() => handleRegenerateDraft()}
                          disabled={draftBusy}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium disabled:opacity-50"
                        >
                          Ajustar IA
                        </button>
                      )}
                      <button
                        onClick={handleApproveDraft}
                        disabled={draftBusy}
                        className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aprovar e Enviar
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* COMPOSER MANUAL */}
              <form
                onSubmit={handleSendManual}
                className="p-3 bg-white border-t border-slate-200 space-y-2"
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
                    placeholder="Escreva uma resposta manual para o WhatsApp (Enter envia, Shift+Enter quebra linha)..."
                    className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                  <button
                    type="submit"
                    disabled={sendingManual || !manualText.trim()}
                    className="h-[52px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Enviar
                  </button>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pauseOnManualSend}
                    onChange={(e) => setPauseOnManualSend(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Pausar IA automaticamente pelo tempo configurado ao enviar manualmente
                </label>
              </form>
            </>
          )}
        </div>

        {/* COLUNA 3: RAIO-X DO CLIENTE */}
        {showXray && (
          <div className="lg:col-span-3 border-l border-slate-200 bg-white flex flex-col min-h-0 overflow-y-auto">
            <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Raio-X do Cliente
              </span>
              {selectedTicketId && (
                <button
                  onClick={() => loadTicketXRay(selectedTicketId)}
                  disabled={loadingXray}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                  title="Recarregar Raio-X"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingXray ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {!selectedTicket ? (
              <div className="p-5 text-center text-xs text-slate-400">
                Selecione um ticket para ver ficha do cotista, embarcações, reservas e financeiro.
              </div>
            ) : !xray ? (
              <div className="p-5 text-center text-xs text-slate-400">Carregando dados...</div>
            ) : (
              <div className="p-3.5 space-y-4 text-xs">
                {/* Ficha Cliente */}
                {xray.cliente ? (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-teal-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                          {xray.cliente.nome.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{xray.cliente.nome}</p>
                          <p className="text-[11px] text-slate-500">
                            {xray.cliente.plano || 'Plano padrão'} • {xray.cliente.status || 'ativo'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          xray.cliente.statusFinanceiro === 'inadimplente'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {xray.cliente.statusFinanceiro === 'inadimplente' ? 'Inadimplente' : 'Em dia'}
                      </span>
                    </div>

                    <div className="pt-1 space-y-1 text-[11px] text-slate-600">
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{xray.cliente.telefone || selectedTicket.phoneDigits}</span>
                      </div>
                      {xray.cliente.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <User className="w-3 h-3 text-slate-400" />
                          <span className="truncate">{xray.cliente.email}</span>
                        </div>
                      )}
                      {xray.cliente.observacoesFinanceiras && (
                        <div className="mt-1.5 p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                          {xray.cliente.observacoesFinanceiras}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-500 space-y-1">
                    <p className="font-semibold text-slate-700">Visitante / Sem cadastro</p>
                    <p className="text-[11px]">
                      Número +{selectedTicket.phoneDigits || selectedTicket.canonicalPhoneKey} não
                      vinculado a um cotista no cadastro.
                    </p>
                  </div>
                )}

                {/* Embarcações */}
                <div>
                  <h4 className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                    <Anchor className="w-3.5 h-3.5 text-teal-600" />
                    Embarcações ({xray.embarcacoes.length})
                  </h4>
                  {xray.embarcacoes.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Nenhuma embarcação vinculada.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {xray.embarcacoes.map((b) => (
                        <div
                          key={`${b.id}-${b.cota}`}
                          className="p-2 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">{b.nome}</p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {b.tipo} {b.cota ? `• Cota ${b.cota}` : ''}
                            </p>
                          </div>
                          {b.emManutencao && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium shrink-0">
                              <Wrench className="w-2.5 h-2.5" />
                              Manutenção
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Próximas Reservas */}
                <div>
                  <h4 className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                    <Calendar className="w-3.5 h-3.5 text-teal-600" />
                    Próximas Reservas ({xray.proximasReservas.length})
                  </h4>
                  {xray.proximasReservas.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Sem reservas futuras.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {xray.proximasReservas.map((r) => (
                        <div
                          key={r.id}
                          className="p-2 rounded-lg border border-slate-200 bg-white space-y-0.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">
                              {r.data} ({r.periodo})
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-medium">
                              {r.statusMarina || r.status}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {r.embarcacaoNome || 'Embarcação'}
                            {r.previsaoSaida ? ` • Saída ${r.previsaoSaida}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Financeiro */}
                <div>
                  <h4 className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                    <CreditCard className="w-3.5 h-3.5 text-teal-600" />
                    Financeiro em Aberto
                  </h4>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 mb-2 flex items-center justify-between">
                    <div>
                      <p className="text-[10px] text-slate-500">Total pendente/atrasado</p>
                      <p className="font-bold text-sm text-slate-800">
                        {formatCurrencyBr(xray.financeiro.totalEmAberto)}
                      </p>
                    </div>
                    <div className="text-right text-[10px]">
                      <p className="text-slate-600">{xray.financeiro.qtdEmAberto} título(s)</p>
                      {xray.financeiro.qtdAtrasado > 0 && (
                        <p className="text-rose-600 font-semibold">
                          {xray.financeiro.qtdAtrasado} atrasado(s)
                        </p>
                      )}
                    </div>
                  </div>
                  {xray.financeiro.itens.length > 0 && (
                    <div className="space-y-1.5">
                      {xray.financeiro.itens.map((tx) => (
                        <div
                          key={tx.id}
                          className="p-2 rounded-lg border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">
                              {tx.descricao || tx.categoria}
                            </p>
                            <p className="text-[10px] text-slate-500">Venc: {tx.dataVencimento}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-semibold text-slate-800">{formatCurrencyBr(tx.valor)}</p>
                            <span
                              className={`text-[10px] font-medium ${
                                tx.status === 'atrasado' ? 'text-rose-600' : 'text-amber-700'
                              }`}
                            >
                              {tx.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Logs recentes de IA */}
                <div>
                  <h4 className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                    <Bot className="w-3.5 h-3.5 text-teal-600" />
                    Logs recentes da IA ({xray.logs.length})
                  </h4>
                  {xray.logs.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Nenhuma execução registrada.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {xray.logs.map((l) => (
                        <div
                          key={l.id}
                          className={`p-2 rounded-lg border text-[10px] ${
                            l.status === 'error'
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span className="truncate">{l.model}</span>
                            <span className="uppercase">{l.status}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-500 mt-0.5">
                            <span>
                              {l.inputTokens + l.outputTokens} tok • {l.latencyMs}ms
                            </span>
                            <span>{formatDateTimeShort(l.createdAt)}</span>
                          </div>
                          {l.errorMessage && (
                            <p className="mt-1 flex items-start gap-1 text-rose-700">
                              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                              <span className="break-words">{l.errorMessage}</span>
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
