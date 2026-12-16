import React, { useState, useEffect } from 'react';
import {
  Bot, Shield, Key, Copy, Check, RefreshCw, Play, Save,
  AlertTriangle, CheckCircle2, Webhook, Cpu, Clock, Activity,
  Plus, X, Eye, EyeOff, Sliders, Lock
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

const MODE_CARDS: Array<{ id: AgentMode; title: string; desc: string; badgeClass: string }> = [
  {
    id: 'desligado',
    title: 'Desligado',
    desc: 'Apenas registra mensagens no painel, sem acionar IA.',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  {
    id: 'sandbox',
    title: 'Sandbox (Seguro)',
    desc: 'IA responde somente para os números de teste abaixo.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  {
    id: 'copiloto',
    title: 'Copiloto (Aprovação)',
    desc: 'IA gera rascunho na Central de Atendimento para você revisar, editar e aprovar o envio.',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
  },
  {
    id: 'automatico',
    title: 'Automático',
    desc: 'IA responde clientes em produção (pausa se você responder).',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
];

const TOOL_LABELS: Array<{ key: string; label: string; kind: 'consulta' | 'acao' }> = [
  { key: 'consultar_minhas_embarcacoes', label: 'Consultar embarcações/cotas do cliente', kind: 'consulta' },
  { key: 'consultar_disponibilidade_embarcacao', label: 'Consultar agenda e disponibilidade', kind: 'consulta' },
  { key: 'consultar_minhas_reservas', label: 'Consultar reservas agendadas', kind: 'consulta' },
  { key: 'consultar_minhas_faturas', label: 'Consultar faturas/boletos Asaas', kind: 'consulta' },
  { key: 'consultar_manutencoes_embarcacao', label: 'Consultar status de OS / manutenção', kind: 'consulta' },
  { key: 'gerar_link_portal_cliente', label: 'Enviar link do Portal do Cliente', kind: 'consulta' },
  { key: 'criar_reserva_cliente', label: 'Criar reserva em nome do cliente', kind: 'acao' },
  { key: 'cancelar_reserva_cliente', label: 'Cancelar reserva futura do cliente', kind: 'acao' },
  { key: 'abrir_chamado_cliente', label: 'Abrir chamado interno', kind: 'acao' },
  { key: 'registrar_lead_comercial', label: 'Registrar lead comercial (não cadastrado)', kind: 'acao' },
  { key: 'transferir_para_humano', label: 'Transferir ticket para atendimento humano', kind: 'acao' },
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

interface Props {
  onModeChanged?: (mode: AgentMode) => void;
}

export default function AtendimentoConfigView({ onModeChanged }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [config, setConfig] = useState<WaAtendimentoConfigState | null>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [evolutionInstances, setEvolutionInstances] = useState<Array<{ instanceName: string; status: string }>>([]);
  const [notifSandboxAtiva, setNotifSandboxAtiva] = useState(false);

  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [fallbackApiKeyInput, setFallbackApiKeyInput] = useState('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [newSandboxNumber, setNewSandboxNumber] = useState('');

  const [testingPrimary, setTestingPrimary] = useState(false);
  const [testingFallback, setTestingFallback] = useState(false);
  const [testResult, setTestResult] = useState<{ target: string; ok: boolean; message: string } | null>(null);

  const [settingUpWebhook, setSettingUpWebhook] = useState(false);
  const [logsSummary, setLogsSummary] = useState<LogsSummary | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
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
      setWebhookUrl(data.webhookUrl || webhookUrl);
      setAiApiKeyInput('');
      setFallbackApiKeyInput('');
      onModeChanged?.(data.config.mode);
      showToast('Configurações salvas com sucesso!');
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
        showToast(data.message || 'Webhook configurado na Evolution API!');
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
        setConfig({ ...config, webhookSecret: data.webhookSecret });
        setWebhookUrl(data.webhookUrl);
        showToast('Segredo regenerado. Clique em "Configurar Webhook" para atualizar na Evolution.');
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

  if (loading || !config) {
    return (
      <div className="p-8 flex items-center justify-center text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Carregando configurações...
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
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

      {/* Barra de salvar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
        <div className="text-sm text-slate-600">
          {notifSandboxAtiva ? (
            <span className="inline-flex items-center gap-1.5 text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg font-medium">
              <Shield className="w-4 h-4" /> Robô de Notificações está em Sandbox (independente deste atendimento)
            </span>
          ) : (
            <span>Configure o modo de operação, provedores de IA, webhook e travas de segurança.</span>
          )}
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Salvando...' : 'Salvar Configurações'}
        </button>
      </div>

      {/* 1. Modo de Operação & Sandbox */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-slate-700" />
          <h3 className="font-bold text-slate-900">1. Modo de Operação & Whitelist Sandbox</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MODE_CARDS.map((card) => {
            const active = config.mode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setConfig({ ...config, mode: card.id })}
                className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                  active
                    ? 'border-slate-900 bg-slate-50 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-md border ${card.badgeClass}`}>
                    {card.title}
                  </span>
                  {active && <CheckCircle2 className="w-4 h-4 text-slate-900" />}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
            Números autorizados no Modo Sandbox (com DDD)
          </label>
          <div className="flex flex-wrap gap-2">
            {config.sandboxNumbers.length === 0 && (
              <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                Nenhum número adicionado ainda — no Modo Sandbox nenhuma mensagem será processada até adicionar seu número de teste.
              </span>
            )}
            {config.sandboxNumbers.map((num) => (
              <span
                key={num}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold"
              >
                +{num}
                <button
                  type="button"
                  onClick={() => removeSandboxNumber(num)}
                  className="hover:text-rose-700"
                  title="Remover"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 max-w-md pt-1">
            <input
              type="text"
              value={newSandboxNumber}
              onChange={(e) => setNewSandboxNumber(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSandboxNumber())}
              placeholder="Ex: 87999998888"
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              type="button"
              onClick={addSandboxNumber}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Adicionar
            </button>
          </div>
        </div>
      </section>

      {/* 2. Webhook da Evolution API */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Webhook className="w-5 h-5 text-slate-700" />
            <h3 className="font-bold text-slate-900">2. Webhook da Evolution API</h3>
          </div>
          <button
            type="button"
            onClick={handleSetupWebhook}
            disabled={settingUpWebhook}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {settingUpWebhook ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Webhook className="w-4 h-4" />}
            Configurar Webhook na Evolution automaticamente
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">URL do Webhook (com segredo)</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={webhookUrl}
                className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
              />
              <button
                type="button"
                onClick={() => handleCopy(webhookUrl, 'url')}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
                title="Copiar URL"
              >
                {copiedField === 'url' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Segredo (Header x-webhook-secret)</label>
            <div className="flex gap-2">
              <input
                type={showWebhookSecret ? 'text' : 'password'}
                readOnly
                value={config.webhookSecret}
                className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
              />
              <button
                type="button"
                onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
              >
                {showWebhookSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => handleCopy(config.webhookSecret, 'secret')}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
              >
                {copiedField === 'secret' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleRegenerateSecret}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium"
                title="Gerar novo segredo"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Instâncias monitoradas</label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => toggleInstance('*')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                config.instances.includes('*')
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              Todas (*)
            </button>
            {evolutionInstances.map((inst) => {
              const active = !config.instances.includes('*') && config.instances.includes(inst.instanceName);
              return (
                <button
                  key={inst.instanceName}
                  type="button"
                  onClick={() => toggleInstance(inst.instanceName)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      inst.status === 'open' || inst.status === 'connected' ? 'bg-emerald-400' : 'bg-slate-400'
                    }`}
                  />
                  {inst.instanceName}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Provedores de IA */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-5">
        <div className="flex items-center gap-2">
          <Cpu className="w-5 h-5 text-slate-700" />
          <h3 className="font-bold text-slate-900">3. Provedor de IA (Principal + Reserva)</h3>
        </div>

        {testResult && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>
              <strong>[{testResult.target === 'primary' ? 'Principal' : 'Reserva'}]</strong> {testResult.message}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Principal */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <Bot className="w-4 h-4" /> Provedor Principal
              </span>
              <button
                type="button"
                onClick={() => handleTestAi('primary')}
                disabled={testingPrimary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {testingPrimary ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Testar Conexão
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Provedor</label>
                <select
                  value={config.aiProvider}
                  onChange={(e) => {
                    const p = e.target.value as AiProviderType;
                    const suggested = PROVIDER_OPTIONS.find((o) => o.value === p)?.suggestedModel || '';
                    setConfig({ ...config, aiProvider: p, aiModel: suggested });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Modelo</label>
                <input
                  type="text"
                  value={config.aiModel}
                  onChange={(e) => setConfig({ ...config, aiModel: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Chave API{' '}
                {config.hasAiApiKey && (
                  <span className="text-emerald-700 font-normal">
                    (Salva: {config.aiApiKeyMasked}
                    {config.usingMcpGeminiKey ? ' · herdada do MCP' : ''})
                  </span>
                )}
              </label>
              <div className="relative">
                <Key className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  value={aiApiKeyInput}
                  onChange={(e) => setAiApiKeyInput(e.target.value)}
                  placeholder={config.hasAiApiKey ? 'Digite para substituir a chave atual...' : 'Cole sua API Key aqui...'}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            {config.aiProvider === 'gemini' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.useMcpGeminiKeyFallback}
                  onChange={(e) => setConfig({ ...config, useMcpGeminiKeyFallback: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Aproveitar chave Gemini já configurada no Servidor MCP quando este campo estiver vazio
              </label>
            )}

            {(config.aiProvider === 'custom_openai' || config.aiProvider === 'openrouter') && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Base URL (opcional)</label>
                <input
                  type="text"
                  value={config.aiBaseUrl}
                  onChange={(e) => setConfig({ ...config, aiBaseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            )}
          </div>

          {/* Reserva / Fallback */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-800">Provedor Reserva (Fallback automático)</span>
              {config.fallbackProvider && (
                <button
                  type="button"
                  onClick={() => handleTestAi('fallback')}
                  disabled={testingFallback}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {testingFallback ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Testar Reserva
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Provedor</label>
                <select
                  value={config.fallbackProvider}
                  onChange={(e) => {
                    const val = e.target.value as AiProviderType | '';
                    const suggested = val
                      ? PROVIDER_OPTIONS.find((o) => o.value === val)?.suggestedModel || ''
                      : '';
                    setConfig({ ...config, fallbackProvider: val, fallbackModel: suggested });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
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
                <label className="block text-xs font-semibold text-slate-600 mb-1">Modelo Reserva</label>
                <input
                  type="text"
                  disabled={!config.fallbackProvider}
                  value={config.fallbackModel}
                  onChange={(e) => setConfig({ ...config, fallbackModel: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
                />
              </div>
            </div>

            {config.fallbackProvider && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Chave API Reserva{' '}
                  {config.hasFallbackApiKey && (
                    <span className="text-emerald-700 font-normal">(Salva: {config.fallbackApiKeyMasked})</span>
                  )}
                </label>
                <input
                  type="password"
                  value={fallbackApiKeyInput}
                  onChange={(e) => setFallbackApiKeyInput(e.target.value)}
                  placeholder={config.hasFallbackApiKey ? 'Digite para substituir...' : 'Cole a chave reserva...'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. Comportamento, Horários & Travas */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-slate-700" />
          <h3 className="font-bold text-slate-900">4. Persona, Prompt-Base, Horários e Travas</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Nome da Persona</label>
            <input
              type="text"
              value={config.personaName}
              onChange={(e) => setConfig({ ...config, personaName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.ignoreGroups}
                onChange={(e) => setConfig({ ...config, ignoreGroups: e.target.checked })}
                className="rounded border-slate-300"
              />
              Ignorar mensagens de grupos (@g.us)
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.whatsappFormattingEnabled}
                onChange={(e) =>
                  setConfig({ ...config, whatsappFormattingEnabled: e.target.checked })
                }
                className="rounded border-slate-300"
              />
              Formatação nativa do WhatsApp (*negrito*, _itálico_, listas curtas)
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Prompt-Base (Tom de voz e instruções gerais)</label>
          <textarea
            rows={5}
            value={config.systemPrompt}
            onChange={(e) => setConfig({ ...config, systemPrompt: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-sans"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Debounce (seg)</label>
            <input
              type="number"
              min={0}
              max={30}
              value={config.debounceSec}
              onChange={(e) => setConfig({ ...config, debounceSec: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Pausa humana (seg)</label>
            <input
              type="number"
              min={0}
              max={86400}
              value={config.humanPauseSec}
              onChange={(e) => setConfig({ ...config, humanPauseSec: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
            <div className="flex flex-wrap gap-1 mt-1">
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
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    config.humanPauseSec === preset.sec
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Histórico (msgs)</label>
            <input
              type="number"
              min={2}
              max={40}
              value={config.historyLimit}
              onChange={(e) => setConfig({ ...config, historyLimit: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Máx turnos/contato/dia</label>
            <input
              type="number"
              min={1}
              max={500}
              value={config.maxTurnsPerContactDay}
              onChange={(e) => setConfig({ ...config, maxTurnsPerContactDay: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Máx turnos global/dia</label>
            <input
              type="number"
              min={1}
              max={10000}
              value={config.maxTurnsGlobalDay}
              onChange={(e) => setConfig({ ...config, maxTurnsGlobalDay: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
        </div>

        {/* Horário de atendimento */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={config.businessHours.enabled}
              onChange={(e) =>
                setConfig({
                  ...config,
                  businessHours: { ...config.businessHours, enabled: e.target.checked },
                })
              }
              className="rounded border-slate-300"
            />
            <Clock className="w-4 h-4 text-slate-600" /> Restringir atendimento da IA por horário (Brasília)
          </label>

          {config.businessHours.enabled && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pl-6">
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
                  className="px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl"
                />
                <span className="text-xs text-slate-500">até</span>
                <input
                  type="time"
                  value={config.businessHours.end}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      businessHours: { ...config.businessHours, end: e.target.value },
                    })
                  }
                  className="px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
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
                      className={`px-2 py-1 rounded-lg text-xs font-semibold border ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={config.offHoursMessage}
                onChange={(e) => setConfig({ ...config, offHoursMessage: e.target.value })}
                placeholder="Mensagem automática fora do horário (opcional)"
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          )}
        </div>
      </section>

      {/* 5. Permissões de Consultas e Ações (Fase 3) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-slate-700" />
            <h3 className="font-bold text-slate-900">5. Permissões de Consultas & Ações no Sistema</h3>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
            Execução conectada na Fase 3 (escopo isolado por telefone)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {TOOL_LABELS.map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                    item.kind === 'consulta'
                      ? 'bg-sky-50 text-sky-700'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {item.kind}
                </span>
                <span className="text-xs font-medium text-slate-800">{item.label}</span>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.toolsConfig?.[item.key])}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    toolsConfig: {
                      ...config.toolsConfig,
                      [item.key]: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300"
              />
            </label>
          ))}
        </div>
      </section>

      {/* 6. Consumo & Logs */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-slate-700" />
            <h3 className="font-bold text-slate-900">6. Consumo de Tokens & Logs Recentes</h3>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Atualizar
          </button>
        </div>

        {logsSummary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Turnos Hoje</div>
              <div className="text-lg font-bold text-slate-900">{logsSummary.turnsToday}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Turnos (30d)</div>
              <div className="text-lg font-bold text-slate-900">{logsSummary.turns30d}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Tokens Entrada (30d)</div>
              <div className="text-lg font-bold text-slate-900">{logsSummary.inputTokens30d.toLocaleString('pt-BR')}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Tokens Saída (30d)</div>
              <div className="text-lg font-bold text-slate-900">{logsSummary.outputTokens30d.toLocaleString('pt-BR')}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-xs text-emerald-700">Custo Estimado (30d)</div>
              <div className="text-lg font-bold text-emerald-900">US$ {logsSummary.estimatedCostUsd30d.toFixed(4)}</div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-3 py-2">Hora</th>
                <th className="px-3 py-2">Modo</th>
                <th className="px-3 py-2">Provedor / Modelo</th>
                <th className="px-3 py-2">Tokens (In/Out)</th>
                <th className="px-3 py-2">Latência</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                    Nenhuma execução registrada ainda.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 15).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-slate-600">
                      {new Date(log.createdAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2 font-medium">{log.mode}</td>
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {log.provider}/{log.model}
                    </td>
                    <td className="px-3 py-2">
                      {log.inputTokens} / {log.outputTokens}
                    </td>
                    <td className="px-3 py-2">{log.latencyMs}ms</td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          log.status === 'ok'
                            ? 'bg-emerald-100 text-emerald-800'
                            : log.status === 'fallback'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {log.status}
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
      </section>
    </div>
  );
}
