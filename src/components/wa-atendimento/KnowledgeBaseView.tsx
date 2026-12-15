import React, { useState, useEffect } from 'react';
import {
  BookOpen, Plus, Edit3, Trash2, Search, Send, Bot,
  RefreshCw, Sparkles, CheckCircle2, AlertTriangle, X, User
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
  { value: 'reservas', label: 'Políticas de Reserva' },
  { value: 'financeiro', label: 'Financeiro & Boletos' },
  { value: 'comercial', label: 'Comercial / Cotas' },
  { value: 'faq', label: 'Perguntas Frequentes (FAQ)' },
  { value: 'outros', label: 'Outros' },
];

export default function KnowledgeBaseView() {
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('todas');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Editor state
  const [editing, setEditing] = useState<Partial<KbArticle> | null>(null);
  const [savingArticle, setSavingArticle] = useState(false);

  // Simulator state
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
      showToast(err?.message || 'Erro ao carregar Base de Conhecimento.', 'error');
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
      showToast(isEdit ? 'Artigo atualizado!' : 'Artigo criado!');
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
    if (!window.confirm('Excluir este artigo da Base de Conhecimento?')) return;
    try {
      const res = await fetchWithAuth(`/api/wa-atendimento/kb/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setArticles((prev) => prev.filter((a) => a.id !== id));
        showToast('Artigo removido.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erro ao remover.', 'error');
    }
  };

  const handleSendSim = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = simInput.trim();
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

      const meta = `${data.provider}/${data.model}${data.usedFallback ? ' (fallback)' : ''} · ${data.latencyMs}ms · ${data.usage?.inputTokens || 0}/${data.usage?.outputTokens || 0} tok · ${data.kbArticlesCount} artigos KB`;
      setSimMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.reply || '(sem texto)',
          meta,
        },
      ]);
    } catch (err: any) {
      setSimMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `Erro: ${err?.message || 'Falha ao consultar IA.'}`,
        },
      ]);
    } finally {
      setSimSending(false);
    }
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-8">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Coluna Esquerda: Base de Conhecimento */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-slate-700" />
            <h3 className="font-bold text-slate-900">Base de Conhecimento ({articles.length})</h3>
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> Novo Artigo
          </button>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar na base de conhecimento..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
          >
            <option value="todas">Todas categorias</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {/* Formulário Criar/Editar */}
        {editing && (
          <form onSubmit={handleSaveArticle} className="border-2 border-slate-900 rounded-xl p-4 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">
                {editing.id ? 'Editar Artigo' : 'Novo Artigo'}
              </span>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Categoria</label>
                <select
                  value={editing.categoria || 'faq'}
                  onChange={(e) => setEditing({ ...editing, categoria: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Visibilidade</label>
                <select
                  value={editing.visibilidade || 'publico'}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      visibilidade: e.target.value === 'somente_cotistas' ? 'somente_cotistas' : 'publico',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="publico">Público (todos)</option>
                  <option value="somente_cotistas">Somente Cotistas</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Prioridade</label>
                <input
                  type="number"
                  value={editing.prioridade ?? 0}
                  onChange={(e) => setEditing({ ...editing, prioridade: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Título</label>
              <input
                type="text"
                required
                value={editing.titulo || ''}
                onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
                placeholder="Ex: Horário de funcionamento e descida de embarcações"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Conteúdo / Regra oficial</label>
              <textarea
                rows={4}
                required
                value={editing.conteudo || ''}
                onChange={(e) => setEditing({ ...editing, conteudo: e.target.value })}
                placeholder="Descreva com clareza as regras, horários, taxas ou orientações que a IA deve responder..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={editing.palavrasChave || ''}
                onChange={(e) => setEditing({ ...editing, palavrasChave: e.target.value })}
                placeholder="Palavras-chave (opcional, ex: horario, domingo, rampa)"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              />
              <button
                type="submit"
                disabled={savingArticle}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingArticle ? 'Salvando...' : 'Salvar Artigo'}
              </button>
            </div>
          </form>
        )}

        {/* Lista de artigos */}
        <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-400">
              <RefreshCw className="w-4 h-4 animate-spin inline mr-1.5" /> Carregando...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Nenhum artigo encontrado. Clique em <strong>Novo Artigo</strong> para ensinar o agente sobre a marina.
            </div>
          ) : (
            filtered.map((art) => (
              <div
                key={art.id}
                className={`p-3.5 rounded-xl border transition-colors ${
                  art.ativo ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {CATEGORIES.find((c) => c.value === art.categoria)?.label || art.categoria}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                          art.visibilidade === 'somente_cotistas'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {art.visibilidade === 'somente_cotistas' ? 'Somente Cotistas' : 'Público'}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">{art.titulo}</h4>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(art)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                        art.ativo
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-300'
                      }`}
                    >
                      {art.ativo ? 'Ativo' : 'Inativo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(art)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                      title="Editar"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteArticle(art.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 whitespace-pre-line line-clamp-3">{art.conteudo}</p>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Coluna Direita: Simulador ao vivo */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col h-[680px]">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Simulador de Atendimento</h3>
              <p className="text-[11px] text-slate-500">Testa IA + Base de Conhecimento sem enviar WhatsApp</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSimMessages([])}
            className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg border border-slate-200"
          >
            Limpar
          </button>
        </div>

        <div className="py-2.5 border-b border-slate-100">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
            <User className="w-3.5 h-3.5" /> Simular como:
          </label>
          <select
            value={simClienteId}
            onChange={(e) => setSimClienteId(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
          >
            <option value="">Visitante / Lead (não cadastrado — vê só artigos Públicos)</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                Cotista: {c.nome} {c.telefone ? `(${c.telefone})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-3">
          {simMessages.length === 0 && (
            <div className="text-center text-xs text-slate-400 mt-12 px-4">
              Envie uma pergunta de teste (ex.: <em>"Qual o horário de funcionamento da marina?"</em>) para validar como o agente responde com a Base de Conhecimento.
            </div>
          )}
          {simMessages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-slate-900 text-white rounded-br-sm'
                    : 'bg-slate-100 text-slate-800 rounded-bl-sm border border-slate-200'
                }`}
              >
                {m.content}
              </div>
              {m.meta && (
                <span className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                  <Bot className="w-3 h-3" /> {m.meta}
                </span>
              )}
            </div>
          ))}
          {simSending && (
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Pensando...
            </div>
          )}
        </div>

        <form onSubmit={handleSendSim} className="pt-3 border-t border-slate-100 flex gap-2">
          <input
            type="text"
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            placeholder="Digite uma mensagem como cliente..."
            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          <button
            type="submit"
            disabled={simSending || !simInput.trim()}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
