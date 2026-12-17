import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Key,
  Lock,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Webhook,
  X,
} from 'lucide-react';
import { fetchWithAuth } from '../../utils/apiAuth';

export type AiProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'groq'
  | 'openrouter'
  | 'custom_openai';

export type AgentMode = 'desligado' | 'sandbox' | 'copiloto' | 'automatico';

type ConfigSection = 'operacao' | 'assistente' | 'permissoes' | 'conexoes' | 'consumo';

export interface WaAtendimentoConfigState {
  mode: AgentMode;
  webhookSecret: string;
  instances: string[];
  sandboxNumbers: string[];
  aiProvider: AiProviderType;
  aiModel: string;
  hasAiApiKey: boolean;
  aiApiKeyMasked: string;
  aiBaseUrl: string;
  useMcpGeminiKeyFallback: boolean;
  usingMcpGeminiKey: boolean;
  fallbackProvider: AiProviderType | '';
  fallbackModel: string;
  hasFallbackApiKey: boolean;
  fallbackApiKeyMasked: string;
  fallbackBaseUrl: string;
  personaName: string;
  systemPrompt: string;
  debounceSec: number;
  humanPauseSec: number;
  whatsappFormattingEnabled: boolean;
  historyLimit: number;
  ignoreGroups: boolean;
  businessHours: {
    enabled: boolean;
    start: string;
    end: string;
    days: number[];
  };
  offHoursMessage: string;
  maxTurnsPerContactDay: number;
  maxTurnsGlobalDay: number;
  toolsConfig: Record<string, boolean>;
}

interface LogEntry {
  id: string;
  ticketId: string | null;
  provider: string;
  model: string;
  mode: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  status: string;
  errorMessage?: string | null;
  createdAt: number;
}

interface LogsSummary {
  turnsToday: number;
  turns30d: number;
  inputTokens30d: number;
  outputTokens30d: number;
  estimatedCostUsd30d: number;
  errors30d: number;
}

const PROVIDER_OPTIONS: Array<{ value: AiProviderType; label: string; suggestedModel: string }> = [
  { value: 'gemini', label: 'Google Gemini', suggestedModel: 'gemini-2.5-flash' },
  { value: 'openai', label: 'OpenAI (ChatGPT)', suggestedModel: 'gpt-4o-mini' },
  { value: 'anthropic', label: 'Anthropic (Claude)', suggestedModel: 'claude-3-5-haiku-latest' },
  { value: 'deepseek', label: 'DeepSeek', suggestedModel: 'deepseek-chat' },
  { value: 'groq', label: 'Groq', suggestedModel: 'llama-3.3-70b-versatile' },
  { value: 'openrouter', label: 'OpenRouter', suggestedModel: 'google/gemini-2.5-flash' },
  { value: 'custom_openai', label: 'Custom (OpenAI-compatível)', suggestedModel: 'gpt-4o-mini' },
];

const MODE_CARDS: Array<{ id: AgentMode; title: string; desc: string; dotClass: string }> = [
  {
    id: 'desligado',
    title: 'Desligado',
    desc: 'Apenas registra mensagens na central, sem gerar respostas.',
    dotClass: 'bg-slate-400',
  },
  {
    id: 'sandbox',
    title: 'Sandbox',
    desc: 'Responde apenas aos números de teste cadastrados abaixo.',
    dotClass: 'bg-amber-500',
  },
  {
    id: 'copiloto',
    title: 'Copiloto',
    desc: 'Gera rascunhos na central para revisão antes do envio.',
    dotClass: 'bg-[#186b77]',
  },
  {
    id: 'automatico',
    title: 'Automático',
    desc: 'Responde clientes em produção e pausa se você intervir.',
    dotClass: 'bg-emerald-500',
  },
];

const TOOL_LABELS: Array<{ key: string; label: string; kind: 'consulta' | 'acao' }> = [
  { key: 'consultar_minhas_embarcacoes', label: 'Consultar embarcações e cotas do cliente', kind: 'consulta' },
  { key: 'consultar_disponibilidade_embarcacao', label: 'Consultar agenda e disponibilidade', kind: 'consulta' },
  { key: 'consultar_minhas_reservas', label: 'Consultar reservas agendadas', kind: 'consulta' },
  { key: 'consultar_minhas_faturas', label: 'Consultar faturas e boletos Asaas', kind: 'consulta' },
  { key: 'consultar_manutencoes_embarcacao', label: 'Consultar status de OS e manutenção', kind: 'consulta' },
  { key: 'gerar_link_portal_cliente', label: 'Enviar link do Portal do Cliente', kind: 'consulta' },
  { key: 'criar_reserva_cliente', label: 'Criar reserva em nome do cliente', kind: 'acao' },
  { key: 'cancelar_reserva_cliente', label: 'Cancelar reserva futura do cliente', kind: 'acao' },
  { key: 'abrir_chamado_cliente', label: 'Abrir chamado interno', kind: 'acao' },
  { key: 'registrar_lead_comercial', label: 'Registrar lead comercial (não cadastrado)', kind: 'acao' },
  { key: 'transferir_para_humano', label: 'Transferir atendimento para operador humano', kind: 'acao' },
];

const WEEKDAYS = [
  { id: 0, label: 'Dom' },
  { id: 1, label: 'Seg' },
  { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' },
  { id: 4, label: 'Qui' },
  { id: 5, label: 'Sex' },
  { id: 6, label: 'Sáb' },
];

const NAV_SECTIONS: Array<{
  id: ConfigSection;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'operacao', label: 'Operação', desc: 'Modo, instâncias e horários', icon: Radio },
  { id: 'assistente', label: 'Assistente e regras', desc: 'Persona, texto e limites', icon: SlidersHorizontal },
  { id: 'permissoes', label: 'Permissões', desc: 'Consultas e ações', icon: Lock },
  { id: 'conexoes', label: 'Conexões e modelos', desc: 'Provedores e webhook', icon: Cpu },
  { id: 'consumo', label: 'Consumo e logs', desc: 'Métricas e histórico', icon: Activity },
];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}

function ToggleSwitch({ checked, onChange, ariaLabel }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#186b77]/30 ${
        checked ? 'bg-[#186b77]' : 'bg-slate-200'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-2xs transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

interface Props {
  onModeChanged?: (mode: AgentMode) => void;
}

export default function AtendimentoConfigView({ onModeChanged }: Props) {
  const [activeSection, setActiveSection] = useState<ConfigSection>('operacao');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [config, setConfig] = useState<WaAtendimentoConfigState | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [evolutionInstances, setEvolutionInstances] = useState<Array<{ instanceName: string; status: string }>>([]);
  const [notifSandboxAtiva, setNotifSandboxAtiva] = useState(false);

  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [fallbackApiKeyInput, setFallbackApiKeyInput] = useState('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [newSandboxNumber, setNewSandboxNumber] = useState('');
  const [showSandboxWhenInactive, setShowSandboxWhenInactive] = useState(false);

  const [testingPrimary, setTestingPrimary] = useState(false);
  const [testingFallback, setTestingFallback] = useState(false);
  const [testResult, setTestResult] = useState<{ target: string; ok: boolean; message: string } | null>(null);

  const [settingUpWebhook, setSettingUpWebhook] = useState(false);
  const [logsSummary, setLogsSummary] = useState<LogsSummary | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'ok' | 'fallback' | 'error'>('all');

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const serializeConfig = (cfg: WaAtendimentoConfigState | null): string => {
    if (!cfg) return '';
    return JSON.stringify(cfg);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [cfgRes, logsRes] = await Promise.all([
        fetchWithAuth('/api/wa-atendimento/config'),
        fetchWithAuth('/api/wa-atendimento/logs'),
      ]);
      const cfgData = await cfgRes.json();
      if (cfgData.success && cfgData.config) {
        setConfig(cfgData.config);
        setSavedSnapshot(serializeConfig(cfgData.config));
        setWebhookUrl(cfgData.webhookUrl || '');
        setEvolutionInstances(cfgData.evolutionInstances || []);
        setNotifSandboxAtiva(Boolean(cfgData.notifSandboxAtiva));
        onModeChanged?.(cfgData.config.mode);
      }
      const logsData = await logsRes.json();
      if (logsData.success) {
        setLogsSummary(logsData.summary || null);
        setLogs(logsData.logs || []);
      }
    } catch (err: any) {
      showToast(err?.message || 'Erro ao carregar configurações.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const hasUnsavedChanges = useMemo(() => {
    if (!config || !savedSnapshot) return false;
    return (
      serializeConfig(config) !== savedSnapshot ||
      Boolean(aiApiKeyInput.trim()) ||
      Boolean(fallbackApiKeyInput.trim())
    );
  }, [config, savedSnapshot, aiApiKeyInput, fallbackApiKeyInput]);

  const handleCopy = (value: string, field: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        mode: config.mode,
        instances: config.instances,
        sandboxNumbers: config.sandboxNumbers,
        aiProvider: config.aiProvider,
        aiModel: config.aiModel,
        aiBaseUrl: config.aiBaseUrl,
        useMcpGeminiKeyFallback: config.useMcpGeminiKeyFallback,
        fallbackProvider: config.fallbackProvider,
        fallbackModel: config.fallbackModel,
        fallbackBaseUrl: config.fallbackBaseUrl,
        personaName: config.personaName,
        systemPrompt: config.systemPrompt,
        debounceSec: config.debounceSec,
        humanPauseSec: config.humanPauseSec,
        whatsappFormattingEnabled: config.whatsappFormattingEnabled,
        historyLimit: config.historyLimit,
        ignoreGroups: config.ignoreGroups,
        businessHours: config.businessHours,
        offHoursMessage: config.offHoursMessage,
        maxTurnsPerContactDay: config.maxTurnsPerContactDay,
        maxTurnsGlobalDay: config.maxTurnsGlobalDay,
        toolsConfig: config.toolsConfig,
      };
      if (aiApiKeyInput.trim()) payload.aiApiKey = aiApiKeyInput.trim();
      if (fallbackApiKeyInput.trim()) payload.fallbackApiKey = fallbackApiKeyInput.trim();

      const res = await fetchWithAuth('/api/wa-atendimento/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Falha ao salvar.');
      }
      setConfig(data.config);
      setSavedSnapshot(serializeConfig(data.config));
      setWebhookUrl(data.webhookUrl || webhookUrl);
      setAiApiKeyInput('');
      setFallbackApiKeyInput('');
      onModeChanged?.(data.config.mode);
      showToast('Configurações salvas.');
    } catch (err: any) {
      showToast(err?.message || 'Erro ao salvar configurações.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAi = async (target: 'primary' | 'fallback') => {
    if (!config) return;
    if (target === 'primary') setTestingPrimary(true);
    else setTestingFallback(true);
    setTestResult(null);

    try {
      const body =
        target === 'primary'
          ? {
              target: 'primary',
              provider: config.aiProvider,
              model: config.aiModel,
              apiKey: aiApiKeyInput.trim() || undefined,
              baseUrl: config.aiBaseUrl || undefined,
            }
          : {
              target: 'fallback',
              provider: config.fallbackProvider || 'openai',
              model: config.fallbackModel,
              apiKey: fallbackApiKeyInput.trim() || undefined,
              baseUrl: config.fallbackBaseUrl || undefined,
            };

      const res = await fetchWithAuth('/api/wa-atendimento/config/test-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.ok) {
        setTestResult({
          target,
          ok: true,
          message: `Conectado (${data.provider}/${data.model}) em ${data.latencyMs}ms · Resposta: "${data.replyPreview}"`,
        });
      } else {
        setTestResult({
          target,
          ok: false,
          message: data.error || 'Falha na conexão.',
        });
      }
    } catch (err: any) {
      setTestResult({
        target,
        ok: false,
        message: err?.message || 'Erro ao testar provedor.',
      });
    } finally {
      setTestingPrimary(false);
      setTestingFallback(false);
    }
  };

  const handleSetupWebhook = async () => {
    setSettingUpWebhook(true);
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/config/setup-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Webhook configurado.');
      } else {
        const details = Array.isArray(data.results)
          ? data.results.map((r: any) => `${r.instance}: ${r.detail || r.status}`).join(' | ')
          : data.message;
        showToast(details || 'Erro ao configurar webhook.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erro ao configurar webhook.', 'error');
    } finally {
      setSettingUpWebhook(false);
    }
  };

  const handleRegenerateSecret = async () => {
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/config/regenerate-secret', {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success && config) {
        const updated = { ...config, webhookSecret: data.webhookSecret };
        setConfig(updated);
        setSavedSnapshot(serializeConfig(updated));
        setWebhookUrl(data.webhookUrl);
        showToast('Segredo regenerado. Clique em configurar webhook para atualizar.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erro ao regenerar segredo.', 'error');
    }
  };

  const addSandboxNumber = () => {
    if (!config) return;
    const digits = newSandboxNumber.replace(/\D/g, '');
    if (digits.length < 8) {
      showToast('Digite um número válido com DDD (ex: 87999999999).', 'error');
      return;
    }
    const normalized =
      digits.length >= 10 && digits.length <= 11 && !digits.startsWith('55')
        ? `55${digits}`
        : digits;
    if (!config.sandboxNumbers.includes(normalized)) {
      setConfig({ ...config, sandboxNumbers: [...config.sandboxNumbers, normalized] });
    }
    setNewSandboxNumber('');
  };

  const removeSandboxNumber = (num: string) => {
    if (!config) return;
    setConfig({
      ...config,
      sandboxNumbers: config.sandboxNumbers.filter((n) => n !== num),
    });
  };

  const toggleInstance = (name: string) => {
    if (!config) return;
    const current = config.instances;
    if (name === '*') {
      setConfig({ ...config, instances: ['*'] });
      return;
    }
    const withoutWildcard = current.filter((i) => i !== '*');
    const exists = withoutWildcard.includes(name);
    const next = exists ? withoutWildcard.filter((i) => i !== name) : [...withoutWildcard, name];
    setConfig({ ...config, instances: next.length ? next : ['*'] });
  };

  const filteredLogs = useMemo(() => {
    if (logStatusFilter === 'all') return logs;
    return logs.filter((l) => l.status === logStatusFilter);
  }, [logs, logStatusFilter]);

  const readTools = useMemo(() => TOOL_LABELS.filter((t) => t.kind === 'consulta'), []);
  const actionTools = useMemo(() => TOOL_LABELS.filter((t) => t.kind === 'acao'), []);

  if (loading || !config) {
    return (
      <div className="py-16 flex items-center justify-center text-xs text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin mr-2" strokeWidth={1.5} />
        <span>Carregando configurações...</span>
      </div>
    );
  }

  const currentNav = NAV_SECTIONS.find((s) => s.id === activeSection) || NAV_SECTIONS[0];

  const renderSandboxBlock = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {config.sandboxNumbers.length === 0 ? (
          <p className="text-xs text-amber-800 bg-amber-50/80 border border-amber-200/80 px-3 py-2 rounded-lg">
            Nenhum número adicionado. No modo Sandbox nenhuma mensagem será processada até incluir
            um número de teste.
          </p>
        ) : (
          config.sandboxNumbers.map((num) => (
            <span
              key={num}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 text-xs font-medium tabular-nums"
            >
              +{num}
              <button
                type="button"
                onClick={() => removeSandboxNumber(num)}
                className="text-slate-400 hover:text-rose-600 transition-colors"
                title="Remover número"
                aria-label={`Remover ${num}`}
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </span>
          ))
        )}
      </div>

      <div className="flex gap-2 max-w-md">
        <input
          type="text"
          value={newSandboxNumber}
          onChange={(e) => setNewSandboxNumber(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSandboxNumber())}
          placeholder="Número com DDD (ex: 87999998888)"
          className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
        />
        <button
          type="button"
          onClick={addSandboxNumber}
          className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Adicionar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5 pb-12">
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

      {/* Barra superior de ações */}
      <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{currentNav.label}</h2>
            <p className="text-xs text-slate-500">{currentNav.desc}</p>
          </div>
          {notifSandboxAtiva && (
            <span className="inline-flex items-center gap-1.5 text-amber-800 bg-amber-50/80 border border-amber-200/80 px-2.5 py-1 rounded-md text-[11px] font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
              Robô de notificações em Sandbox (independente)
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 ml-auto">
          {hasUnsavedChanges && (
            <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              Alterações não salvas
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !hasUnsavedChanges}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#186b77] hover:bg-[#135660] text-white text-xs font-medium disabled:opacity-45 transition-colors"
          >
            {saving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            <span>{saving ? 'Salvando...' : 'Salvar alterações'}</span>
          </button>
        </div>
      </div>

      {/* Layout de configurações com navegação lateral */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        <nav
          aria-label="Categorias de configuração"
          className="w-full lg:w-56 shrink-0 flex lg:flex-col gap-1 overflow-x-auto hide-scrollbar pb-1 lg:pb-0"
        >
          {NAV_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-left transition-colors ${
                  active
                    ? 'bg-white text-slate-900 border border-slate-200/80 shadow-2xs'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#186b77]' : 'text-slate-400'}`}
                  strokeWidth={1.5}
                />
                <span className="truncate">{sec.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex-1 min-w-0 w-full space-y-5">
          {/* SEÇÃO 1: OPERAÇÃO */}
          {activeSection === 'operacao' && (
            <>
              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Modo de operação</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Define como novas mensagens recebidas no WhatsApp serão tratadas.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {MODE_CARDS.map((card) => {
                    const active = config.mode === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => setConfig({ ...config, mode: card.id })}
                        className={`text-left p-3.5 rounded-xl border transition-colors flex flex-col gap-1.5 ${
                          active
                            ? 'border-[#186b77] bg-[#186b77]/[0.04] ring-1 ring-[#186b77]'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                            <span className={`w-2 h-2 rounded-full ${card.dotClass}`} />
                            {card.title}
                          </span>
                          {active && (
                            <CheckCircle2 className="w-4 h-4 text-[#186b77] shrink-0" strokeWidth={1.5} />
                          )}
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {config.mode === 'sandbox' ? (
                  <div className="pt-4 border-t border-slate-100 space-y-2.5">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900">
                        Números autorizados no modo Sandbox
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Apenas estes números receberão respostas automáticas enquanto o Sandbox
                        estiver ativo.
                      </p>
                    </div>
                    {renderSandboxBlock()}
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowSandboxWhenInactive((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showSandboxWhenInactive ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.5}
                      />
                      <span>
                        Lista de números de teste (Sandbox) ·{' '}
                        <span className="tabular-nums">{config.sandboxNumbers.length}</span>
                      </span>
                    </button>
                    {showSandboxWhenInactive && <div className="mt-3">{renderSandboxBlock()}</div>}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Instâncias monitoradas</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Escolha quais conexões WhatsApp entram na fila deste painel.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleInstance('*')}
                    className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                      config.instances.includes('*')
                        ? 'bg-[#186b77] text-white border-[#186b77]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Todas as instâncias
                  </button>
                  {evolutionInstances.map((inst) => {
                    const active =
                      !config.instances.includes('*') &&
                      config.instances.includes(inst.instanceName);
                    const isOnline = inst.status === 'open' || inst.status === 'connected';
                    return (
                      <button
                        key={inst.instanceName}
                        type="button"
                        onClick={() => toggleInstance(inst.instanceName)}
                        className={`h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-2 transition-colors ${
                          active
                            ? 'bg-[#186b77] text-white border-[#186b77]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isOnline
                              ? active
                                ? 'bg-emerald-300'
                                : 'bg-emerald-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span>{inst.instanceName}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" strokeWidth={1.5} />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Restringir por horário de atendimento
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Define janela de dias e horário (Brasília) para respostas automáticas.
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={config.businessHours.enabled}
                    onChange={(enabled) =>
                      setConfig({
                        ...config,
                        businessHours: { ...config.businessHours, enabled },
                      })
                    }
                    ariaLabel="Restringir por horário de atendimento"
                  />
                </div>

                {config.businessHours.enabled && (
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Janela de horário
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={config.businessHours.start}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              businessHours: { ...config.businessHours, start: e.target.value },
                            })
                          }
                          className="h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                        />
                        <span className="text-xs text-slate-400">até</span>
                        <input
                          type="time"
                          value={config.businessHours.end}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              businessHours: { ...config.businessHours, end: e.target.value },
                            })
                          }
                          className="h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Dias ativos
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {WEEKDAYS.map((d) => {
                          const active = config.businessHours.days.includes(d.id);
                          return (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? config.businessHours.days.filter((x) => x !== d.id)
                                  : [...config.businessHours.days, d.id];
                                setConfig({
                                  ...config,
                                  businessHours: { ...config.businessHours, days: next },
                                });
                              }}
                              className={`h-8 px-2.5 rounded-md text-xs font-medium border transition-colors ${
                                active
                                  ? 'bg-[#186b77] text-white border-[#186b77]'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Mensagem fora do horário (opcional)
                      </label>
                      <input
                        type="text"
                        value={config.offHoursMessage}
                        onChange={(e) => setConfig({ ...config, offHoursMessage: e.target.value })}
                        placeholder="Ex: Retornaremos no próximo dia útil"
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#186b77]"
                      />
                    </div>
                  </div>
                )}
              </section>
            </>
          )}

          {/* SEÇÃO 2: ASSISTENTE E REGRAS */}
          {activeSection === 'assistente' && (
            <>
              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Identidade e instruções</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Define nome exibido, tom de voz e regras gerais aplicadas às respostas.
                  </p>
                </div>

                <div className="max-w-md">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    Nome do atendente
                  </label>
                  <input
                    type="text"
                    value={config.personaName}
                    onChange={(e) => setConfig({ ...config, personaName: e.target.value })}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    Instruções gerais (prompt-base)
                  </label>
                  <textarea
                    rows={6}
                    value={config.systemPrompt}
                    onChange={(e) => setConfig({ ...config, systemPrompt: e.target.value })}
                    className="w-full p-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 leading-relaxed focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#186b77]/20 focus:border-[#186b77]"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 divide-y divide-slate-100">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-900">
                        Ignorar mensagens de grupos (@g.us)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Evita responder conversas em grupos de WhatsApp.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={config.ignoreGroups}
                      onChange={(ignoreGroups) => setConfig({ ...config, ignoreGroups })}
                      ariaLabel="Ignorar mensagens de grupos"
                    />
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-900">
                        Formatação nativa do WhatsApp
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Usa *negrito*, _itálico_ e listas curtas legíveis no celular.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={config.whatsappFormattingEnabled}
                      onChange={(whatsappFormattingEnabled) =>
                        setConfig({ ...config, whatsappFormattingEnabled })
                      }
                      ariaLabel="Formatação nativa do WhatsApp"
                    />
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Ritmo e limites de uso</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Controla o tempo de espera para agrupar mensagens seguidas e travas diárias.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Agrupamento / Debounce (seg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={config.debounceSec}
                      onChange={(e) => setConfig({ ...config, debounceSec: Number(e.target.value) })}
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Aguarda mensagens consecutivas antes de responder.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Histórico considerado (msgs)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={40}
                      value={config.historyLimit}
                      onChange={(e) =>
                        setConfig({ ...config, historyLimit: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Quantidade de mensagens recentes incluídas no contexto.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Pausa após resposta humana (seg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      value={config.humanPauseSec}
                      onChange={(e) =>
                        setConfig({ ...config, humanPauseSec: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {[
                        { label: '0s', sec: 0 },
                        { label: '15s', sec: 15 },
                        { label: '30s', sec: 30 },
                        { label: '60s', sec: 60 },
                        { label: '5m', sec: 300 },
                        { label: '30m', sec: 1800 },
                      ].map((preset) => (
                        <button
                          key={preset.sec}
                          type="button"
                          onClick={() => setConfig({ ...config, humanPauseSec: preset.sec })}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border tabular-nums transition-colors ${
                            config.humanPauseSec === preset.sec
                              ? 'bg-[#186b77] text-white border-[#186b77]'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Máximo de turnos por contato / dia
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={config.maxTurnsPerContactDay}
                      onChange={(e) =>
                        setConfig({ ...config, maxTurnsPerContactDay: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Máximo de turnos global / dia
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={config.maxTurnsGlobalDay}
                      onChange={(e) =>
                        setConfig({ ...config, maxTurnsGlobalDay: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 tabular-nums focus:outline-none focus:bg-white focus:border-[#186b77]"
                    />
                  </div>
                </div>
              </section>
            </>
          )}

          {/* SEÇÃO 3: PERMISSÕES */}
          {activeSection === 'permissoes' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Consultas ao sistema</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cada consulta opera apenas sobre os dados vinculados ao telefone do cliente.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg">
                  {readTools.map((item) => {
                    const enabled = Boolean(config.toolsConfig?.[item.key]);
                    return (
                      <div
                        key={item.key}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-4"
                      >
                        <span className="text-xs font-medium text-slate-800">{item.label}</span>
                        <ToggleSwitch
                          checked={enabled}
                          onChange={(checked) =>
                            setConfig({
                              ...config,
                              toolsConfig: {
                                ...config.toolsConfig,
                                [item.key]: checked,
                              },
                            })
                          }
                          ariaLabel={item.label}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Ações executáveis</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Habilite apenas as ações que o atendimento automático tem permissão para
                    registrar no sistema.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg">
                  {actionTools.map((item) => {
                    const enabled = Boolean(config.toolsConfig?.[item.key]);
                    return (
                      <div
                        key={item.key}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-4"
                      >
                        <span className="text-xs font-medium text-slate-800">{item.label}</span>
                        <ToggleSwitch
                          checked={enabled}
                          onChange={(checked) =>
                            setConfig({
                              ...config,
                              toolsConfig: {
                                ...config.toolsConfig,
                                [item.key]: checked,
                              },
                            })
                          }
                          ariaLabel={item.label}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* SEÇÃO 4: CONEXÕES E MODELOS */}
          {activeSection === 'conexoes' && (
            <>
              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Provedores de resposta (principal e reserva)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    O provedor reserva assume automaticamente caso o principal apresente falha.
                  </p>
                </div>

                {testResult && (
                  <div
                    className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                      testResult.ok
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50/70 border-rose-200 text-rose-800'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    )}
                    <span>
                      <strong>{testResult.target === 'primary' ? 'Principal:' : 'Reserva:'}</strong>{' '}
                      {testResult.message}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Principal */}
                  <div className="border border-slate-200/80 rounded-xl p-4 space-y-3 bg-slate-50/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        Provedor principal
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTestAi('primary')}
                        disabled={testingPrimary}
                        className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium disabled:opacity-50 transition-colors"
                      >
                        {testingPrimary ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                        ) : (
                          <Play className="w-3.5 h-3.5 text-[#186b77]" strokeWidth={1.5} />
                        )}
                        <span>Testar conexão</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Provedor
                        </label>
                        <select
                          value={config.aiProvider}
                          onChange={(e) => {
                            const p = e.target.value as AiProviderType;
                            const suggested =
                              PROVIDER_OPTIONS.find((o) => o.value === p)?.suggestedModel || '';
                            setConfig({ ...config, aiProvider: p, aiModel: suggested });
                          }}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#186b77]"
                        >
                          {PROVIDER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Modelo
                        </label>
                        <input
                          type="text"
                          value={config.aiModel}
                          onChange={(e) => setConfig({ ...config, aiModel: e.target.value })}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#186b77]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Chave API{' '}
                        {config.hasAiApiKey && (
                          <span className="text-emerald-700 font-normal">
                            (salva: {config.aiApiKeyMasked}
                            {config.usingMcpGeminiKey ? ' · herdada do MCP' : ''})
                          </span>
                        )}
                      </label>
                      <div className="relative">
                        <Key
                          className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                          strokeWidth={1.5}
                        />
                        <input
                          type="password"
                          value={aiApiKeyInput}
                          onChange={(e) => setAiApiKeyInput(e.target.value)}
                          placeholder={
                            config.hasAiApiKey
                              ? 'Digite apenas para substituir a chave atual'
                              : 'Cole a chave de API'
                          }
                          className="w-full h-9 pl-9 pr-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#186b77]"
                        />
                      </div>
                    </div>

                    {config.aiProvider === 'gemini' && (
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={config.useMcpGeminiKeyFallback}
                          onChange={(e) =>
                            setConfig({ ...config, useMcpGeminiKeyFallback: e.target.checked })
                          }
                          className="rounded border-slate-300 text-[#186b77] focus:ring-[#186b77]"
                        />
                        <span>
                          Reaproveitar chave Gemini configurada no Servidor MCP quando vazio
                        </span>
                      </label>
                    )}

                    {(config.aiProvider === 'custom_openai' ||
                      config.aiProvider === 'openrouter') && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Base URL (opcional)
                        </label>
                        <input
                          type="text"
                          value={config.aiBaseUrl}
                          onChange={(e) => setConfig({ ...config, aiBaseUrl: e.target.value })}
                          placeholder="https://api.openai.com/v1"
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#186b77]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Reserva */}
                  <div className="border border-slate-200/80 rounded-xl p-4 space-y-3 bg-slate-50/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        Provedor reserva (fallback)
                      </span>
                      {config.fallbackProvider && (
                        <button
                          type="button"
                          onClick={() => handleTestAi('fallback')}
                          disabled={testingFallback}
                          className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium disabled:opacity-50 transition-colors"
                        >
                          {testingFallback ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                          ) : (
                            <Play className="w-3.5 h-3.5 text-[#186b77]" strokeWidth={1.5} />
                          )}
                          <span>Testar reserva</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Provedor
                        </label>
                        <select
                          value={config.fallbackProvider}
                          onChange={(e) => {
                            const val = e.target.value as AiProviderType | '';
                            const suggested = val
                              ? PROVIDER_OPTIONS.find((o) => o.value === val)?.suggestedModel || ''
                              : '';
                            setConfig({
                              ...config,
                              fallbackProvider: val,
                              fallbackModel: suggested,
                            });
                          }}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-[#186b77]"
                        >
                          <option value="">Desativado</option>
                          {PROVIDER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Modelo reserva
                        </label>
                        <input
                          type="text"
                          disabled={!config.fallbackProvider}
                          value={config.fallbackModel}
                          onChange={(e) => setConfig({ ...config, fallbackModel: e.target.value })}
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-[#186b77]"
                        />
                      </div>
                    </div>

                    {config.fallbackProvider && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Chave API reserva{' '}
                          {config.hasFallbackApiKey && (
                            <span className="text-emerald-700 font-normal">
                              (salva: {config.fallbackApiKeyMasked})
                            </span>
                          )}
                        </label>
                        <input
                          type="password"
                          value={fallbackApiKeyInput}
                          onChange={(e) => setFallbackApiKeyInput(e.target.value)}
                          placeholder={
                            config.hasFallbackApiKey
                              ? 'Digite apenas para substituir'
                              : 'Cole a chave reserva'
                          }
                          className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#186b77]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Webhook de recebimento
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Endpoint utilizado pela Evolution API para encaminhar mensagens recebidas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSetupWebhook}
                    disabled={settingUpWebhook}
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium disabled:opacity-50 transition-colors"
                  >
                    {settingUpWebhook ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Webhook className="w-3.5 h-3.5 text-[#186b77]" strokeWidth={1.5} />
                    )}
                    <span>Configurar webhook automaticamente</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      URL do webhook
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={webhookUrl}
                        className="flex-1 h-9 px-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopy(webhookUrl, 'url')}
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors"
                        title="Copiar URL"
                        aria-label="Copiar URL"
                      >
                        {copiedField === 'url' ? (
                          <Check className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                        ) : (
                          <Copy className="w-4 h-4" strokeWidth={1.5} />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Segredo (header x-webhook-secret)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type={showWebhookSecret ? 'text' : 'password'}
                        readOnly
                        value={config.webhookSecret}
                        className="flex-1 h-9 px-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors"
                        title={showWebhookSecret ? 'Ocultar segredo' : 'Mostrar segredo'}
                        aria-label="Alternar visibilidade do segredo"
                      >
                        {showWebhookSecret ? (
                          <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                        ) : (
                          <Eye className="w-4 h-4" strokeWidth={1.5} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(config.webhookSecret, 'secret')}
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors"
                        title="Copiar segredo"
                        aria-label="Copiar segredo"
                      >
                        {copiedField === 'secret' ? (
                          <Check className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                        ) : (
                          <Copy className="w-4 h-4" strokeWidth={1.5} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleRegenerateSecret}
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors"
                        title="Gerar novo segredo"
                        aria-label="Gerar novo segredo"
                      >
                        <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* SEÇÃO 5: CONSUMO E LOGS */}
          {activeSection === 'consumo' && (
            <section className="space-y-4">
              {logsSummary && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                    <div className="text-xs text-slate-500">Turnos hoje</div>
                    <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                      {logsSummary.turnsToday}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                    <div className="text-xs text-slate-500">Turnos (30d)</div>
                    <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                      {logsSummary.turns30d}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                    <div className="text-xs text-slate-500">Tokens entrada (30d)</div>
                    <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                      {logsSummary.inputTokens30d.toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                    <div className="text-xs text-slate-500">Tokens saída (30d)</div>
                    <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                      {logsSummary.outputTokens30d.toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-white border border-slate-200/80 col-span-2 sm:col-span-1">
                    <div className="text-xs text-slate-500">Custo estimado (30d)</div>
                    <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                      US$ {logsSummary.estimatedCostUsd30d.toFixed(4)}
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'ok', label: 'Sucesso' },
                        { id: 'fallback', label: 'Fallback' },
                        { id: 'error', label: 'Erro' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLogStatusFilter(f.id)}
                        className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                          logStatusFilter === f.id
                            ? 'bg-[#186b77]/10 text-[#186b77]'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={loadData}
                    className="h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Atualizar</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50/80 text-slate-600 border-b border-slate-200/80">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Data e hora</th>
                        <th className="px-4 py-2.5 font-medium">Modo</th>
                        <th className="px-4 py-2.5 font-medium">Provedor e modelo</th>
                        <th className="px-4 py-2.5 font-medium text-right">Tokens (in/out)</th>
                        <th className="px-4 py-2.5 font-medium text-right">Latência</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLogs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            Nenhuma execução registrada para este filtro.
                          </td>
                        </tr>
                      ) : (
                        filteredLogs.slice(0, 20).map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString('pt-BR')}
                            </td>
                            <td className="px-4 py-2.5 text-slate-800 font-medium">{log.mode}</td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                              {log.provider}/{log.model}
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                              {log.inputTokens} / {log.outputTokens}
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                              {log.latencyMs}ms
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center gap-1.5 font-medium ${
                                  log.status === 'ok'
                                    ? 'text-emerald-700'
                                    : log.status === 'fallback'
                                      ? 'text-amber-700'
                                      : 'text-rose-600'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    log.status === 'ok'
                                      ? 'bg-emerald-500'
                                      : log.status === 'fallback'
                                        ? 'bg-amber-500'
                                        : 'bg-rose-500'
                                  }`}
                                />
                                <span>{log.status}</span>
                              </span>
                              {log.errorMessage && (
                                <span className="ml-2 text-rose-600 truncate max-w-xs inline-block align-bottom">
                                  {log.errorMessage}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
