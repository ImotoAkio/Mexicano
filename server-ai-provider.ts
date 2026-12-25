import { GoogleGenAI } from "@google/genai";

export type AiProviderType =
  | "gemini"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "groq"
  | "openrouter"
  | "custom_openai";

export interface AiProviderConfig {
  provider: AiProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface AiMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: AiToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface AiToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface AiMediaPart {
  mimeType: string;
  dataBase64: string;
}

export interface AiCompletionRequest {
  systemPrompt: string;
  messages: AiMessage[];
  tools?: AiToolDeclaration[];
  mediaParts?: AiMediaPart[];
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface AiCompletionResult {
  text: string;
  toolCalls: AiToolCall[];
  usage: AiUsage;
  provider: AiProviderType;
  model: string;
  latencyMs: number;
  finishReason?: string;
  usedFallback?: boolean;
}

export const DEFAULT_PROVIDER_MODELS: Record<AiProviderType, string> = {
  gemini: "gemini-2.5-flash",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  deepseek: "deepseek-chat",
  groq: "llama-3.3-70b-versatile",
  openrouter: "google/gemini-2.5-flash",
  custom_openai: "gpt-4o-mini",
};

export const DEFAULT_PROVIDER_BASE_URLS: Partial<Record<AiProviderType, string>> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

const MODEL_PRICING_PER_1M: Array<{ match: RegExp; inputUsd: number; outputUsd: number }> = [
  { match: /flash-lite/i, inputUsd: 0.1, outputUsd: 0.4 },
  { match: /gemini-2\.5-flash|gemini-2\.0-flash|gemini-3\.\d-flash/i, inputUsd: 0.3, outputUsd: 2.5 },
  { match: /gemini/i, inputUsd: 1.25, outputUsd: 5.0 },
  { match: /gpt-4o-mini|gpt-4\.1-mini|gpt-4\.1-nano|gpt-5-nano|gpt-5-mini/i, inputUsd: 0.15, outputUsd: 0.6 },
  { match: /gpt-4o|gpt-4\.1|gpt-5/i, inputUsd: 2.5, outputUsd: 10.0 },
  { match: /haiku/i, inputUsd: 0.8, outputUsd: 4.0 },
  { match: /sonnet|claude/i, inputUsd: 3.0, outputUsd: 15.0 },
  { match: /deepseek/i, inputUsd: 0.27, outputUsd: 1.1 },
  { match: /groq|llama|mixtral/i, inputUsd: 0.59, outputUsd: 0.79 },
];

export function estimateAiCostUsd(
  provider: AiProviderType,
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing =
    MODEL_PRICING_PER_1M.find((p) => p.match.test(model)) ||
    MODEL_PRICING_PER_1M.find((p) => p.match.test(provider)) || {
      inputUsd: 0.5,
      outputUsd: 1.5,
    };

  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputUsd +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputUsd;
  return Number(cost.toFixed(6));
}

function normalizeOpenAiBaseUrl(provider: AiProviderType, customBaseUrl?: string): string {
  const raw = (customBaseUrl || DEFAULT_PROVIDER_BASE_URLS[provider] || "").trim().replace(/\/+$/, "");
  if (!raw) {
    throw new Error(`Base URL não configurada para o provedor ${provider}.`);
  }
  return raw;
}

function buildErrorWithStatus(message: string, status: number): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

function isRetryableProviderError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  if (status === 408 || status === 429 || (status >= 500 && status <= 599)) {
    return true;
  }
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("aborted") ||
    msg.includes("network") ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("429") ||
    msg.includes("tool use") ||
    msg.includes("support tool") ||
    msg.includes("tool_calls")
  );
}

function parseToolResultObject(raw: string): Record<string, any> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
    return { result: parsed };
  } catch {
    return { result: String(raw || "") };
  }
}

async function runGeminiCompletion(
  config: AiProviderConfig,
  req: AiCompletionRequest,
  startedAt: number
): Promise<AiCompletionResult> {
  const ai = new GoogleGenAI({ apiKey: config.apiKey });
  let lastUserIdx = -1;
  for (let i = req.messages.length - 1; i >= 0; i--) {
    if (req.messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  const contents: any[] = [];
  for (let i = 0; i < req.messages.length; i++) {
    const m = req.messages[i];
    if (m.role === "tool") {
      const toolParts: any[] = [];
      while (i < req.messages.length && req.messages[i].role === "tool") {
        const tm = req.messages[i];
        toolParts.push({
          functionResponse: {
            name: tm.toolName || "tool",
            response: parseToolResultObject(tm.content),
          },
        });
        i++;
      }
      i--;
      contents.push({ role: "user", parts: toolParts });
      continue;
    }

    if (m.role === "assistant") {
      const parts: any[] = [];
      if (m.content && m.content.trim()) {
        parts.push({ text: m.content });
      }
      if (m.toolCalls?.length) {
        for (const tc of m.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.args || {},
            },
          });
        }
      }
      if (parts.length === 0) parts.push({ text: "" });
      contents.push({ role: "model", parts });
      continue;
    }

    const parts: any[] = [{ text: m.content }];
    if (i === lastUserIdx && req.mediaParts?.length) {
      for (const media of req.mediaParts) {
        parts.push({
          inlineData: {
            mimeType: media.mimeType,
            data: media.dataBase64,
          },
        });
      }
    }
    contents.push({ role: "user", parts });
  }

  const functionDeclarations =
    req.tools && req.tools.length > 0
      ? req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters as any,
        }))
      : undefined;

  const response = await ai.models.generateContent({
    model: config.model || DEFAULT_PROVIDER_MODELS.gemini,
    contents,
    config: {
      systemInstruction: req.systemPrompt,
      temperature: config.temperature ?? 0.4,
      maxOutputTokens: config.maxTokens ?? 1024,
      ...(functionDeclarations ? { tools: [{ functionDeclarations }] } : {}),
    },
  });

  const usageMeta: any = (response as any).usageMetadata || {};
  const inputTokens = Number(usageMeta.promptTokenCount || 0);
  const outputTokens = Number(usageMeta.candidatesTokenCount || 0);
  const toolCalls: AiToolCall[] = (response.functionCalls || []).map((fc: any, idx: number) => ({
    id: fc.id || `gemini_call_${Date.now()}_${idx}`,
    name: String(fc.name || ""),
    args: (fc.args && typeof fc.args === "object" ? fc.args : {}) as Record<string, any>,
  }));

  return {
    text: String(response.text || "").trim(),
    toolCalls,
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateAiCostUsd("gemini", config.model, inputTokens, outputTokens),
    },
    provider: "gemini",
    model: config.model,
    latencyMs: Date.now() - startedAt,
    finishReason: (response as any)?.candidates?.[0]?.finishReason
      ? String((response as any).candidates[0].finishReason)
      : undefined,
  };
}

async function runOpenAiCompatibleCompletion(
  config: AiProviderConfig,
  req: AiCompletionRequest,
  startedAt: number
): Promise<AiCompletionResult> {
  const baseUrl = normalizeOpenAiBaseUrl(config.provider, config.baseUrl);
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;

  const messages: any[] = [
    { role: "system", content: req.systemPrompt },
    ...req.messages.map((m) => {
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.args || {}),
            },
          })),
        };
      }
      if (m.role === "tool") {
        return {
          role: "tool",
          tool_call_id: m.toolCallId || "call_0",
          ...(m.toolName ? { name: m.toolName } : {}),
          content: m.content,
        };
      }
      return { role: m.role, content: m.content };
    }),
  ];

  const payload: any = {
    model: config.model || DEFAULT_PROVIDER_MODELS[config.provider],
    messages,
    temperature: config.temperature ?? 0.4,
    max_tokens: config.maxTokens ?? 1024,
  };

  if (req.tools && req.tools.length > 0) {
    payload.tools = req.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    payload.tool_choice = "auto";
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${config.apiKey}`,
  };
  if (config.provider === "openrouter") {
    headers["HTTP-Referer"] = process.env.APP_URL || "https://mexicano.echo.dev.br";
    headers["X-Title"] = "Mexicano Marina Atendimento IA";
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw buildErrorWithStatus(
      `Erro ${config.provider} (${response.status}): ${errText.slice(0, 350)}`,
      response.status
    );
  }

  const data: any = await response.json();
  const choice = data?.choices?.[0]?.message || {};
  const rawCalls = Array.isArray(choice.tool_calls) ? choice.tool_calls : [];
  const toolCalls: AiToolCall[] = rawCalls.map((tc: any, idx: number) => {
    let parsedArgs: Record<string, any> = {};
    try {
      parsedArgs =
        typeof tc?.function?.arguments === "string"
          ? JSON.parse(tc.function.arguments || "{}")
          : tc?.function?.arguments || {};
    } catch {
      parsedArgs = {};
    }
    return {
      id: String(tc.id || `openai_call_${Date.now()}_${idx}`),
      name: String(tc?.function?.name || ""),
      args: parsedArgs,
    };
  });

  const inputTokens = Number(data?.usage?.prompt_tokens || 0);
  const outputTokens = Number(data?.usage?.completion_tokens || 0);

  let rawText = "";
  if (typeof choice.content === "string") {
    rawText = choice.content;
  } else if (Array.isArray(choice.content)) {
    rawText = choice.content
      .map((part: any) => (typeof part === "string" ? part : part?.text || part?.content || ""))
      .join("");
  }

  return {
    text: rawText.trim(),
    toolCalls,
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateAiCostUsd(config.provider, config.model, inputTokens, outputTokens),
    },
    provider: config.provider,
    model: config.model,
    latencyMs: Date.now() - startedAt,
    finishReason: data?.choices?.[0]?.finish_reason ? String(data.choices[0].finish_reason) : undefined,
  };
}

async function runAnthropicCompletion(
  config: AiProviderConfig,
  req: AiCompletionRequest,
  startedAt: number
): Promise<AiCompletionResult> {
  const baseUrl = (config.baseUrl || "https://api.anthropic.com/v1").trim().replace(/\/+$/, "");
  const endpoint = baseUrl.endsWith("/messages") ? baseUrl : `${baseUrl}/messages`;

  const anthropicMessages: any[] = [];
  for (let i = 0; i < req.messages.length; i++) {
    const m = req.messages[i];
    if (m.role === "tool") {
      const blocks: any[] = [];
      while (i < req.messages.length && req.messages[i].role === "tool") {
        const tm = req.messages[i];
        blocks.push({
          type: "tool_result",
          tool_use_id: tm.toolCallId || "tool_0",
          content: tm.content,
        });
        i++;
      }
      i--;
      anthropicMessages.push({ role: "user", content: blocks });
      continue;
    }

    if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
      const blocks: any[] = [];
      if (m.content && m.content.trim()) {
        blocks.push({ type: "text", text: m.content });
      }
      for (const tc of m.toolCalls) {
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: tc.args || {},
        });
      }
      anthropicMessages.push({ role: "assistant", content: blocks });
      continue;
    }

    anthropicMessages.push({ role: m.role, content: m.content });
  }

  const payload: any = {
    model: config.model || DEFAULT_PROVIDER_MODELS.anthropic,
    system: req.systemPrompt,
    max_tokens: config.maxTokens ?? 1024,
    temperature: config.temperature ?? 0.4,
    messages: anthropicMessages,
  };

  if (req.tools && req.tools.length > 0) {
    payload.tools = req.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw buildErrorWithStatus(
      `Erro Anthropic (${response.status}): ${errText.slice(0, 350)}`,
      response.status
    );
  }

  const data: any = await response.json();
  const blocks = Array.isArray(data?.content) ? data.content : [];
  const textParts: string[] = [];
  const toolCalls: AiToolCall[] = [];

  for (const block of blocks) {
    if (block?.type === "text" && block.text) {
      textParts.push(String(block.text));
    } else if (block?.type === "tool_use") {
      toolCalls.push({
        id: String(block.id || `claude_call_${Date.now()}`),
        name: String(block.name || ""),
        args: (block.input && typeof block.input === "object" ? block.input : {}) as Record<string, any>,
      });
    }
  }

  const inputTokens = Number(data?.usage?.input_tokens || 0);
  const outputTokens = Number(data?.usage?.output_tokens || 0);

  return {
    text: textParts.join("\n").trim(),
    toolCalls,
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateAiCostUsd("anthropic", config.model, inputTokens, outputTokens),
    },
    provider: "anthropic",
    model: config.model,
    latencyMs: Date.now() - startedAt,
    finishReason: data?.stop_reason ? String(data.stop_reason) : undefined,
  };
}

export async function runAiCompletion(
  config: AiProviderConfig,
  req: AiCompletionRequest
): Promise<AiCompletionResult> {
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new Error(`Chave API não configurada para o provedor ${config.provider}.`);
  }
  const cleanConfig: AiProviderConfig = {
    ...config,
    apiKey: config.apiKey.trim(),
    model: (config.model || DEFAULT_PROVIDER_MODELS[config.provider] || "").trim(),
  };

  const startedAt = Date.now();
  if (cleanConfig.provider === "gemini") {
    return runGeminiCompletion(cleanConfig, req, startedAt);
  }
  if (cleanConfig.provider === "anthropic") {
    return runAnthropicCompletion(cleanConfig, req, startedAt);
  }
  return runOpenAiCompatibleCompletion(cleanConfig, req, startedAt);
}

export async function runAiWithFallback(
  primary: AiProviderConfig,
  fallback: AiProviderConfig | null | undefined,
  req: AiCompletionRequest
): Promise<AiCompletionResult> {
  try {
    return await runAiCompletion(primary, req);
  } catch (primaryErr: any) {
    const canFallback =
      fallback &&
      fallback.apiKey &&
      fallback.apiKey.trim().length > 0 &&
      isRetryableProviderError(primaryErr);

    if (!canFallback) {
      throw primaryErr;
    }

    console.warn(
      `[AI-PROVIDER] Falha no provedor principal (${primary.provider}/${primary.model}): ${primaryErr?.message}. Tentando fallback (${fallback.provider}/${fallback.model})...`
    );
    const result = await runAiCompletion(fallback, req);
    return {
      ...result,
      usedFallback: true,
    };
  }
}

export async function testAiProviderConnection(config: AiProviderConfig): Promise<{
  ok: boolean;
  provider: AiProviderType;
  model: string;
  latencyMs: number;
  replyPreview?: string;
  usage?: AiUsage;
  error?: string;
}> {
  const startedAt = Date.now();
  const model = (config.model || DEFAULT_PROVIDER_MODELS[config.provider] || "").trim();
  try {
    const result = await runAiCompletion(
      { ...config, model, maxTokens: 64, temperature: 0 },
      {
        systemPrompt: "Você é um verificador de conectividade. Seja conciso.",
        messages: [{ role: "user", content: "Responda apenas: OK" }],
      }
    );
    return {
      ok: true,
      provider: config.provider,
      model,
      latencyMs: result.latencyMs,
      replyPreview: result.text || "OK",
      usage: result.usage,
    };
  } catch (err: any) {
    return {
      ok: false,
      provider: config.provider,
      model,
      latencyMs: Date.now() - startedAt,
      error: err?.message || "Falha ao conectar ao provedor de IA.",
    };
  }
}
