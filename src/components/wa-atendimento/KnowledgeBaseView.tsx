import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Edit3,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { fetchWithAuth } from '../../utils/apiAuth';

interface KbArticle {
  id: string;
  categoria: string;
  titulo: string;
  conteudo: string;
  palavrasChave: string;
  visibilidade: 'publico' | 'somente_cotistas';
  ativo: boolean;
  prioridade: number;
  updatedAt: number;
}

interface SimMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
}

interface ClientOption {
  id: string;
  nome: string;
  telefone?: string;
}

const CATEGORIES = [
  { value: 'regras_marina', label: 'Regras da Marina' },
  { value: 'horarios', label: 'Horários' },
  { value: 'reservas', label: 'Políticas de reserva' },
  { value: 'financeiro', label: 'Financeiro e boletos' },
  { value: 'comercial', label: 'Comercial e cotas' },
  { value: 'faq', label: 'Perguntas frequentes' },
  { value: 'outros', label: 'Outros' },
];

const QUICK_PROMPTS = [
  'Qual o horário de funcionamento da marina?',
  'Como faço para reservar minha embarcação?',
  'Quais formas de pagamento estão disponíveis?',
];

export default function KnowledgeBaseView() {
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('todas');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [editing, setEditing] = useState<Partial<KbArticle> | null>(null);
  const [savingArticle, setSavingArticle] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [clients, setClients] = useState<ClientOption[]>([]);
  const [simClienteId, setSimClienteId] = useState<string>('');
  const [simMessages, setSimMessages] = useState<SimMessage[]>([]);
  const [simInput, setSimInput] = useState('');
  const [simSending, setSimSending] = useState(false);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadArticles = async () => {
    setLoading(true);
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/kb');
      const data = await res.json();
      if (data.success) setArticles(data.articles || []);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao carregar base de conhecimento.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadClients = async () => {
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/clients-sample');
      const data = await res.json();
      if (data.success) setClients(data.clients || []);
    } catch {}
  };

  useEffect(() => {
    loadArticles();
    loadClients();
  }, []);

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.titulo?.trim() || !editing?.conteudo?.trim()) {
      showToast('Preencha título e conteúdo.', 'error');
      return;
    }
    setSavingArticle(true);
    try {
      const isEdit = Boolean(editing.id);
      const url = isEdit
        ? `/api/wa-atendimento/kb/${editing.id}`
        : '/api/wa-atendimento/kb';
      const res = await fetchWithAuth(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Erro ao salvar artigo.');
      }
      setEditing(null);
      await loadArticles();
      showToast(isEdit ? 'Artigo atualizado.' : 'Artigo criado.');
    } catch (err: any) {
      showToast(err?.message || 'Erro ao salvar artigo.', 'error');
    } finally {
      setSavingArticle(false);
    }
  };

  const handleToggleActive = async (art: KbArticle) => {
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/kb/${art.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ativo: !art.ativo }),
      });
      const data = await res.json();
      if (data.success) {
        setArticles((prev) => prev.map((a) => (a.id === art.id ? data.article : a)));
      }
    } catch {}
  };

  const handleDeleteArticle = async (id: string) => {
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/kb/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setArticles((prev) => prev.filter((a) => a.id !== id));
        setConfirmDeleteId(null);
        showToast('Artigo removido.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erro ao remover artigo.', 'error');
    }
  };

  const sendSimText = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || simSending) return;

    const userMsg: SimMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
    };
    const nextHistory = [...simMessages, userMsg];
    setSimMessages(nextHistory);
    setSimInput('');
    setSimSending(true);

    try {
      const res = await fetchWithAuth('/api/wa-atendimento/simulator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          clienteId: simClienteId || null,
          history: simMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha no simulador.');
      }

      const meta = `${data.provider}/${data.model}${data.usedFallback ? ' (reserva)' : ''} · ${data.latencyMs}ms · ${data.usage?.inputTokens || 0}/${data.usage?.outputTokens || 0} tok · ${data.kbArticlesCount} artigos`;
      setSimMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.reply || '(sem resposta)',
          meta,
        },
      ]);
    } catch (err: any) {
      setSimMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `Erro: ${err?.message || 'Falha ao gerar resposta.'}`,
        },
      ]);
    } finally {
      setSimSending(false);
    }
  };

  const handleSendSim = (e: React.FormEvent) => {
    e.preventDefault();
    sendSimText(simInput);
  };

  const filtered = articles.filter((a) => {
    if (filterCat !== 'todas' && a.categoria !== filterCat) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        a.titulo.toLowerCase().includes(q) ||
        a.conteudo.toLowerCase().includes(q) ||
        a.palavrasChave.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-white">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.12)] border text-xs font-medium flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-slate-900 text-white border-slate-800'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" strokeWidth={1.5} />
          ) : (
            <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Coluna Esquerda: Base de conhecimento */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-white lg:border-r border-slate-200/80">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-slate-500" strokeWidth={1.5} />
            <h2 className="text-sm font-semibold text-slate-900">Base de conhecimento</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {articles.length} {articles.length === 1 ? 'artigo' : 'artigos'}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              setEditing({
                categoria: 'faq',
                titulo: '',
                conteudo: '',
                palavrasChave: '',
                visibilidade: 'publico',
                ativo: true,
                prioridade: 0,
              })
            }
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium transition-colors"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            <span>Novo artigo</span>
          </button>
        </div>

        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200/80 flex flex-wrap items-center gap-2 bg-slate-50/50 shrink-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por título, regra ou palavra-chave"
              className="w-full h-9 pl-9 pr-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
            />
          </div>
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
          >
            <option value="todas">Todas as categorias</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto light-scrollbar">
          {/* Formulário Criar/Editar */}
          {editing && (
            <form
              onSubmit={handleSaveArticle}
              className="m-4 sm:mx-6 border border-slate-200 rounded-xl p-4 bg-slate-50/80 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  {editing.id ? 'Editar artigo' : 'Novo artigo'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
                  aria-label="Fechar formulário"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Categoria</label>
                  <select
                    value={editing.categoria || 'faq'}
                    onChange={(e) => setEditing({ ...editing, categoria: e.target.value })}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Visibilidade
                  </label>
                  <select
                    value={editing.visibilidade || 'publico'}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        visibilidade:
                          e.target.value === 'somente_cotistas' ? 'somente_cotistas' : 'publico',
                      })
                    }
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                  >
                    <option value="publico">Público (todos)</option>
                    <option value="somente_cotistas">Somente cotistas</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Prioridade</label>
                  <input
                    type="number"
                    value={editing.prioridade ?? 0}
                    onChange={(e) => setEditing({ ...editing, prioridade: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Título</label>
                <input
                  type="text"
                  required
                  value={editing.titulo || ''}
                  onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
                  placeholder="Ex: Horário de funcionamento e descida de embarcações"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Conteúdo oficial
                </label>
                <textarea
                  rows={4}
                  required
                  value={editing.conteudo || ''}
                  onChange={(e) => setEditing({ ...editing, conteudo: e.target.value })}
                  placeholder="Descreva regras, horários, taxas ou orientações que devem ser respondidas"
                  className="w-full p-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <input
                  type="text"
                  value={editing.palavrasChave || ''}
                  onChange={(e) => setEditing({ ...editing, palavrasChave: e.target.value })}
                  placeholder="Palavras-chave opcionais (ex: horário, domingo, rampa)"
                  className="flex-1 min-w-[200px] h-8 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingArticle}
                    className="h-8 px-3.5 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium disabled:opacity-50 transition-colors"
                  >
                    {savingArticle ? 'Salvando...' : 'Salvar artigo'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Lista de artigos */}
          {loading ? (
            <div className="p-4 sm:px-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="p-3 rounded-lg bg-slate-50 animate-pulse space-y-2">
                  <div className="h-3.5 w-48 bg-slate-200 rounded" />
                  <div className="h-3 w-full bg-slate-200/70 rounded" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="m-4 sm:mx-6 py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              Nenhum artigo encontrado. Clique em Novo artigo para cadastrar orientações da marina.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((art) => {
                const catLabel =
                  CATEGORIES.find((c) => c.value === art.categoria)?.label || art.categoria;
                const confirmingDelete = confirmDeleteId === art.id;

                return (
                  <div
                    key={art.id}
                    className={`px-4 sm:px-6 py-3.5 transition-colors hover:bg-slate-50/70 ${
                      art.ativo ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mb-1">
                          <span className="font-medium text-slate-700">{catLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              art.visibilidade === 'somente_cotistas'
                                ? 'text-[#186b77] font-medium'
                                : 'text-slate-500'
                            }
                          >
                            {art.visibilidade === 'somente_cotistas'
                              ? 'Somente cotistas'
                              : 'Público'}
                          </span>
                          {!art.ativo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400">Inativo</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-[13px] font-medium text-slate-900">{art.titulo}</h3>
                        <p className="text-xs text-slate-600 mt-1 whitespace-pre-line line-clamp-2 leading-relaxed">
                          {art.conteudo}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={art.ativo}
                          aria-label={art.ativo ? 'Desativar artigo' : 'Ativar artigo'}
                          onClick={() => handleToggleActive(art)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#186b77]/30 ${
                            art.ativo ? 'bg-[#186b77]' : 'bg-slate-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-2xs transition-transform ${
                              art.ativo ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setEditing(art);
                          }}
                          className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-500 hover:text-slate-800 inline-flex items-center justify-center transition-colors"
                          title="Editar"
                        >
                          <Edit3 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>

                        {confirmingDelete ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteArticle(art.id)}
                              className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-medium transition-colors"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-medium transition-colors"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(art.id)}
                            className="h-7 w-7 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 inline-flex items-center justify-center transition-colors"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Coluna Direita: Simulador de respostas */}
      <aside className="w-full lg:w-[400px] xl:w-[440px] shrink-0 flex flex-col min-h-0 h-[440px] lg:h-auto border-t lg:border-t-0 border-slate-200/80 bg-[#f6f8f9]">
        <div className="px-4 py-3 bg-white border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Simulador de respostas</h2>
            <p className="text-[11px] text-slate-500">
              Testa a base de conhecimento sem enviar mensagens reais
            </p>
          </div>
          {simMessages.length > 0 && (
            <button
              type="button"
              onClick={() => setSimMessages([])}
              className="h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 transition-colors"
            >
              Limpar
            </button>
          )}
        </div>

        <div className="px-4 py-2.5 bg-white border-b border-slate-200/80 shrink-0">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 mb-1">
            <User className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
            <span>Simular como</span>
          </label>
          <select
            value={simClienteId}
            onChange={(e) => setSimClienteId(e.target.value)}
            className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
          >
            <option value="">Visitante sem cadastro (apenas artigos públicos)</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                Cotista: {c.nome} {c.telefone ? `(${c.telefone})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto light-scrollbar p-4 space-y-3">
          {simMessages.length === 0 ? (
            <div className="py-6 space-y-3">
              <div className="flex items-center gap-2 text-xs text-slate-500 justify-center">
                <MessageSquare className="w-4 h-4 text-slate-400" strokeWidth={1.5} />
                <span>Escolha um exemplo ou digite uma pergunta abaixo</span>
              </div>
              <div className="space-y-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendSimText(prompt)}
                    className="w-full text-left px-3 py-2 rounded-lg bg-white border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50 text-xs text-slate-700 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            simMessages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-[13px] whitespace-pre-wrap leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#186b77] text-white rounded-tr-sm'
                      : 'bg-white text-slate-800 rounded-tl-sm border border-slate-200/80'
                  }`}
                >
                  {m.content}
                </div>
                {m.meta && (
                  <span className="text-[11px] text-slate-400 mt-1 px-1 tabular-nums">
                    {m.meta}
                  </span>
                )}
              </div>
            ))
          )}
          {simSending && (
            <div className="text-xs text-slate-500 flex items-center gap-1.5 px-1">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              <span>Consultando base de conhecimento...</span>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSendSim}
          className="p-3 bg-white border-t border-slate-200/80 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            placeholder="Escreva uma pergunta como cliente"
            className="flex-1 h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
          />
          <button
            type="submit"
            disabled={simSending || !simInput.trim()}
            aria-label="Enviar teste"
            className="h-9 px-3.5 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors"
          >
            <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Testar</span>
          </button>
        </form>
      </aside>
    </div>
  );
}
