import React, { useState, useEffect, useCallback } from 'react';
import {
  Bot, Settings, BookOpen, MessageSquare, RefreshCw,
  Pause, Play, Search, UserCheck, Smartphone
} from 'lucide-react';
import { io } from 'socket.io-client';
import { fetchWithAuth, getAdminToken } from '../utils/apiAuth';
import AtendimentoConfigView, { AgentMode } from './wa-atendimento/AtendimentoConfigView';
import KnowledgeBaseView from './wa-atendimento/KnowledgeBaseView';

interface TicketItem {
  id: string;
  instanceName: string;
  remoteJid: string;
  phoneDigits: string;
  canonicalPhoneKey: string;
  contactName: string | null;
  clienteId: string | null;
  status: 'bot' | 'aguardando_humano' | 'em_atendimento' | 'resolvido';
  aiEnabled: number | boolean;
  aiPausedUntil: number | null;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: number;
}

interface TicketMessage {
  id: string;
  direction: 'in' | 'out';
  senderType: 'client' | 'ai' | 'human' | 'system';
  senderName: string | null;
  messageType: string;
  body: string | null;
  createdAt: number;
}

const MODE_BADGES: Record<AgentMode, { label: string; cls: string }> = {
  desligado: { label: 'Desligado', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  sandbox: { label: 'Modo Sandbox', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  copiloto: { label: 'Modo Copiloto', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  automatico: { label: 'Automático (Produção)', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
};

export default function WhatsAppAtendimentoPage() {
  const [subTab, setSubTab] = useState<'config' | 'kb' | 'monitor'>('config');
  const [currentMode, setCurrentMode] = useState<AgentMode>('sandbox');

  // Monitor Sandbox / Tickets state
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketSearch, setTicketSearch] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const qs = new URLSearchParams();
      if (ticketSearch.trim()) qs.set('search', ticketSearch.trim());
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets?${qs.toString()}`);
      const data = await res.json();
      if (data.success) setTickets(data.tickets || []);
    } catch {}
    setLoadingTickets(false);
  }, [ticketSearch]);

  const loadMessages = useCallback(async (tktId: string) => {
    setLoadingMsgs(true);
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${tktId}/messages`);
      const data = await res.json();
      if (data.success) {
        setSelectedTicket(data.ticket || null);
        setMessages(data.messages || []);
      }
    } catch {}
    setLoadingMsgs(false);
  }, []);

  useEffect(() => {
    if (subTab === 'monitor') {
      loadTickets();
    }
  }, [subTab, loadTickets]);

  useEffect(() => {
    if (subTab === 'monitor' && selectedTicketId) {
      loadMessages(selectedTicketId);
    }
  }, [subTab, selectedTicketId, loadMessages]);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    const socket = io('/', { path: '/socket.io', auth: { token } });

    socket.on('wa_atendimento:ticket_updated', () => {
      if (subTab === 'monitor') {
        loadTickets();
      }
    });
    socket.on('wa_atendimento:message_created', (evt: { ticketId?: string }) => {
      if (subTab === 'monitor' && evt?.ticketId && evt.ticketId === selectedTicketId) {
        loadMessages(evt.ticketId);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [subTab, selectedTicketId, loadTickets, loadMessages]);

  const handleToggleAi = async (tkt: TicketItem) => {
    try {
      const next = !Boolean(tkt.aiEnabled);
      const res = await fetchWithAuth(`/api/wa-atendimento/tickets/${tkt.id}/ai-toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiEnabled: next }),
      });
      const data = await res.json();
      if (data.success && data.ticket) {
        setSelectedTicket(data.ticket);
        setTickets((prev) => prev.map((x) => (x.id === tkt.id ? data.ticket : x)));
      }
    } catch {}
  };

  const modeBadge = MODE_BADGES[currentMode] || MODE_BADGES.sandbox;

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Cabeçalho */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900">
                  Atendimento IA (WhatsApp)
                </h1>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${modeBadge.cls}`}>
                  {modeBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Central própria integrada à Evolution API, multi-provedor de IA e Base de Conhecimento
              </p>
            </div>
          </div>

          {/* Sub-abas */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('config')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'config'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-3.5 h-3.5" /> Configurações & IA
            </button>
            <button
              type="button"
              onClick={() => setSubTab('kb')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'kb'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Base de Conhecimento & Simulador
            </button>
            <button
              type="button"
              onClick={() => setSubTab('monitor')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'monitor'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Monitor Sandbox / Tickets
            </button>
          </div>
        </div>
      </div>

      {/* Conteúdo */}
      <div className="flex-1 overflow-y-auto subtle-scrollbar p-4 sm:p-6">
        <div className="max-w-7xl mx-auto">
          {subTab === 'config' && (
            <AtendimentoConfigView onModeChanged={(mode) => setCurrentMode(mode)} />
          )}

          {subTab === 'kb' && <KnowledgeBaseView />}

          {subTab === 'monitor' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[680px]">
              {/* Lista de Tickets */}
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden shadow-sm">
                <div className="p-3 border-b border-slate-100 flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={ticketSearch}
                      onChange={(e) => setTicketSearch(e.target.value)}
                      placeholder="Buscar contato ou número..."
                      className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-xl"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={loadTickets}
                    className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
                    title="Atualizar"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingTickets ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {tickets.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Nenhuma conversa capturada ainda. Em Modo Sandbox, envie uma mensagem do número autorizado para testar.
                    </div>
                  ) : (
                    tickets.map((t) => {
                      const active = t.id === selectedTicketId;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedTicketId(t.id)}
                          className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors ${
                            active ? 'bg-slate-100' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-slate-900 truncate flex items-center gap-1">
                              {t.clienteId && <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                              {t.contactName || t.phoneDigits}
                            </span>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {new Date(t.lastMessageAt).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <span className="text-[11px] text-slate-500 truncate">
                              {t.lastMessagePreview || '...'}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                t.aiEnabled
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {t.aiEnabled ? 'IA Ativa' : 'IA Pausada'}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Chat do Ticket Selecionado */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden shadow-sm">
                {!selectedTicket ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs p-6 text-center">
                    <Smartphone className="w-8 h-8 mb-2 opacity-50" />
                    Selecione uma conversa ao lado para visualizar o histórico capturado pelo webhook.
                    <span className="mt-1 text-[11px] text-slate-400">
                      (Na Fase 2 esta área evolui para o painel completo 3 colunas estilo Whaticket com envio manual, Copiloto e Raio-X.)
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
                      <div>
                        <div className="font-bold text-sm text-slate-900">
                          {selectedTicket.contactName || selectedTicket.phoneDigits}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          +{selectedTicket.phoneDigits} · Instância: {selectedTicket.instanceName} ·{' '}
                          {selectedTicket.clienteId ? 'Cotista vinculado' : 'Visitante'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleAi(selectedTicket)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          selectedTicket.aiEnabled
                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {selectedTicket.aiEnabled ? (
                          <>
                            <Pause className="w-3.5 h-3.5" /> Pausar IA neste ticket
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" /> Reativar IA neste ticket
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
                      {loadingMsgs ? (
                        <div className="text-center text-xs text-slate-400 py-8">Carregando mensagens...</div>
                      ) : (
                        messages.map((m) => (
                          <div
                            key={m.id}
                            className={`flex flex-col ${m.direction === 'out' ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[78%] px-3.5 py-2.5 rounded-2xl text-xs whitespace-pre-wrap leading-relaxed shadow-sm ${
                                m.direction === 'in'
                                  ? 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                                  : m.senderType === 'ai'
                                    ? 'bg-indigo-600 text-white rounded-br-sm'
                                    : 'bg-slate-900 text-white rounded-br-sm'
                              }`}
                            >
                              {m.body}
                            </div>
                            <span className="text-[10px] text-slate-400 mt-1">
                              {m.senderType === 'ai'
                                ? 'IA'
                                : m.senderType === 'human'
                                  ? 'Você (WhatsApp)'
                                  : 'Cliente'}{' '}
                              ·{' '}
                              {new Date(m.createdAt).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
