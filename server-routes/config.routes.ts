import { Router } from "express";
import { JWT } from "google-auth-library";
import { requireAdminAuth, requireAnyAuth, requireMarinaManagerOrAdminAuth, sensitiveLimiter, writeAuditLog } from "./middlewares";
import { getConfigValue, setConfigValue } from "../server-db";

const router = Router();

export let cachedAuthClient: JWT | null = null;
let lastUsedSAJson: string | null = null;

// Helper to load credentials and initialize standard Google Auth Client
export async function getGoogleAuthClient(): Promise<JWT | null> {
  const saJsonString = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || await getConfigValue("google_service_account_json") || "";
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL;
  let privateKey = process.env.GOOGLE_PRIVATE_KEY;

  if (cachedAuthClient && lastUsedSAJson === saJsonString && !clientEmail && !privateKey) {
    return cachedAuthClient;
  }

  let credentials: { client_email?: string; private_key?: string } = {};

  if (saJsonString) {
    try {
      credentials = JSON.parse(saJsonString);
    } catch (e1: any) {
      try {
        const cleaned = saJsonString.replace(/\\"/g, '"');
        credentials = JSON.parse(cleaned);
      } catch (e2: any) {
        console.warn("Could not parse GOOGLE_SERVICE_ACCOUNT_JSON on server load:", e1.message || e1);
      }
    }
  }

  const email = clientEmail || credentials.client_email;
  let key = privateKey || credentials.private_key;

  if (!email || !key) {
    cachedAuthClient = null;
    lastUsedSAJson = saJsonString;
    return null;
  }

  key = key.trim();
  if (key.startsWith('"') && key.endsWith('"')) {
    key = key.substring(1, key.length - 1).trim();
  }
  if (key.startsWith("'") && key.endsWith("'")) {
    key = key.substring(1, key.length - 1).trim();
  }
  key = key.replace(/\\n/g, "\n");

  const lines = key.split("\n");
  const cleanedLines = lines.map(line => {
    if (line.includes("-----BEGIN") || line.includes("-----END")) {
      return line.trim();
    }
    return line.replace(/[^a-zA-Z0-9+/= ]/g, "").trim();
  });
  key = cleanedLines.filter(line => line.length > 0).join("\n");

  const client = new JWT({
    email,
    key,
    scopes: [
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.events"
    ]
  });

  cachedAuthClient = client;
  lastUsedSAJson = saJsonString;
  return client;
}

router.get("/calendar/config", requireAnyAuth, async (req, res) => {
  try {
    const client = await getGoogleAuthClient();
    res.json({
      configured: client !== null,
      email: client?.email || null,
      msg: client 
        ? "Google Service Account is successfully configured and active."
        : "Google Service Account credentials missing (configure GOOGLE_SERVICE_ACCOUNT_JSON inside environment or paste via Calendar settings)."
    });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Unknown config read error." });
  }
});

// Route: Save calendar configuration and mappings
router.post("/calendar/config", requireAdminAuth, async (req, res) => {
  try {
    const { calendar_mappings } = req.body;
    if (calendar_mappings !== undefined) {
      await setConfigValue("calendar_mappings", JSON.stringify(calendar_mappings));
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Failed to save calendar config." });
  }
});

// Route: Save an activity log (Audit)

// Route: Public config (only safe/cosmetic keys, no auth required)
const PUBLIC_CONFIG_KEYS = new Set(["custom_sidebar_logo", "marina_checkin_saida", "marina_checkin_chegada", "marina_checkin_antecedencia", "marina_abertura", "marina_fechamento", "marina_horarios_semana", "marina_datas_fechadas", "pagamentos_online_habilitado", "checklist_global_config"]);
router.get("/config/public", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const chaves = (req.query.chaves as string || "").split(",").filter(k => PUBLIC_CONFIG_KEYS.has(k));
    if (!chaves.length) return res.json({ configs: {} });
    const configs: Record<string, string | null> = {};
    for (const chave of chaves) {
      configs[chave] = await getConfigValue(chave);
    }
    res.json({ configs });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Falha ao buscar configurações públicas." });
  }
});

// Route: Get central configuration details from database
router.get("/config", requireAdminAuth, async (req, res) => {
  try {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");

    const chavesStr = req.query.chaves as string | undefined;
    if (chavesStr) {
      const keys = chavesStr.split(",").map(k => k.trim()).filter(Boolean);
      const configs: Record<string, string | null> = {};
      for (const k of keys) {
        configs[k] = await getConfigValue(k);
      }
      return res.json({ configs, ...configs });
    }

    const google_client_id = await getConfigValue("google_client_id");
    const mappingsStr = await getConfigValue("calendar_mappings");
    let calendar_mappings = null;
    if (mappingsStr) {
      try {
        calendar_mappings = JSON.parse(mappingsStr);
      } catch {
        calendar_mappings = {};
      }
    }

    // WhatsApp templates & configs
    const whatsapp_conf_template1 = await getConfigValue("whatsapp_conf_template1");
    const whatsapp_conf_template2 = await getConfigValue("whatsapp_conf_template2");
    const whatsapp_cal_template = await getConfigValue("whatsapp_cal_template");
    const whatsapp_client_reserva_template = await getConfigValue("whatsapp_client_reserva_template");
    const whatsapp_admin_reserva_template = await getConfigValue("whatsapp_admin_reserva_template");
    const finance_whatsapp_instance = await getConfigValue("finance_whatsapp_instance");
    const finance_whatsapp_custom_templates_str = await getConfigValue("finance_whatsapp_custom_templates");
    let finance_whatsapp_custom_templates = null;
    if (finance_whatsapp_custom_templates_str) {
      try { finance_whatsapp_custom_templates = JSON.parse(finance_whatsapp_custom_templates_str); } catch { finance_whatsapp_custom_templates = []; }
    }
    const dbAsaasApiKey = await getConfigValue("asaas_api_key");
    const dbAsaasApiUrl = await getConfigValue("asaas_api_url");
    const dbAsaasWebhookToken = await getConfigValue("asaas_webhook_token");
    const pagamentos_online_habilitado = (await getConfigValue("pagamentos_online_habilitado")) === "1";

    const nautical_csv_mapping_str = await getConfigValue("nautical_csv_mapping");
    let nautical_csv_mapping = null;
    if (nautical_csv_mapping_str) {
      try { nautical_csv_mapping = JSON.parse(nautical_csv_mapping_str); } catch { nautical_csv_mapping = {}; }
    }

    const marina_checkin_saida = await getConfigValue("marina_checkin_saida") || "09:00";
    const marina_checkin_chegada = await getConfigValue("marina_checkin_chegada") || "17:00";
    const marina_checkin_antecedencia = await getConfigValue("marina_checkin_antecedencia") || "40";
    const marina_abertura = await getConfigValue("marina_abertura") || "08:00";
    const marina_fechamento = await getConfigValue("marina_fechamento") || "18:00";

    // Per-day-of-week schedule (JSON). Keys 0-6 map to JS Date.getDay() (0=Sunday)
    const marina_horarios_semana_str = await getConfigValue("marina_horarios_semana");
    let marina_horarios_semana = null;
    if (marina_horarios_semana_str) {
      try { marina_horarios_semana = JSON.parse(marina_horarios_semana_str); } catch { marina_horarios_semana = null; }
    }

    // Special closed dates / holidays set by admin (JSON array of { data: 'YYYY-MM-DD', motivo: string })
    const marina_datas_fechadas_str = await getConfigValue("marina_datas_fechadas");
    let marina_datas_fechadas = [];
    if (marina_datas_fechadas_str) {
      try { marina_datas_fechadas = JSON.parse(marina_datas_fechadas_str); } catch { marina_datas_fechadas = []; }
    }

    const checklist_global_config_str = await getConfigValue("checklist_global_config");
    let checklist_global_config = null;
    if (checklist_global_config_str) {
      try { checklist_global_config = JSON.parse(checklist_global_config_str); } catch { checklist_global_config = null; }
    }

    const client = await getGoogleAuthClient();
    res.json({
      google_client_id,
      calendar_mappings,
      has_service_account: client !== null,
      service_account_email: client?.email || null,
      marina_checkin_saida,
      marina_checkin_chegada,
      marina_checkin_antecedencia,
      marina_abertura,
      marina_fechamento,
      marina_horarios_semana,
      marina_datas_fechadas,
      checklist_global_config,
      whatsapp_conf_template1,
      whatsapp_conf_template2,
      whatsapp_cal_template,
      whatsapp_client_reserva_template,
      whatsapp_admin_reserva_template,
      finance_whatsapp_instance,
      finance_whatsapp_custom_templates,
      nautical_csv_mapping,
      has_asaas_api_key: !!dbAsaasApiKey || !!process.env.ASAAS_API_KEY,
      asaas_api_url: dbAsaasApiUrl || process.env.ASAAS_API_URL || "https://api-sandbox.asaas.com/v3",
      asaas_webhook_token: dbAsaasWebhookToken || process.env.ASAAS_WEBHOOK_TOKEN || "",
      pagamentos_online_habilitado
    });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Could not retrieve central configurations from database." });
  }
});

// Route: Save central configuration details to database
router.post("/config", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const { google_client_id, calendar_mappings, google_service_account_json,
            whatsapp_conf_template1, whatsapp_conf_template2, whatsapp_cal_template,
            whatsapp_client_reserva_template, whatsapp_admin_reserva_template,
            finance_whatsapp_instance, finance_whatsapp_custom_templates,
            nautical_csv_mapping, asaas_api_key, asaas_api_url, asaas_webhook_token,
            marina_checkin_saida, marina_checkin_chegada, marina_checkin_antecedencia,
            marina_abertura, marina_fechamento, marina_horarios_semana,
            marina_datas_fechadas,
            pagamentos_online_habilitado } = req.body;

    if (google_client_id !== undefined) {
      await setConfigValue("google_client_id", google_client_id);
    }
    
    if (calendar_mappings !== undefined) {
      await setConfigValue("calendar_mappings", JSON.stringify(calendar_mappings));
    }

    if (google_service_account_json !== undefined) {
      const trimmed = google_service_account_json.trim();
      if (trimmed) {
        try {
          JSON.parse(trimmed);
        } catch {
          return res.status(400).json({ error: true, message: "A credencial da Conta de Serviço fornecida não é um JSON válido." });
        }
      }
      await setConfigValue("google_service_account_json", trimmed);
    }

    // WhatsApp templates
    if (whatsapp_conf_template1 !== undefined) {
      await setConfigValue("whatsapp_conf_template1", whatsapp_conf_template1);
    }
    if (whatsapp_conf_template2 !== undefined) {
      await setConfigValue("whatsapp_conf_template2", whatsapp_conf_template2);
    }
    if (whatsapp_cal_template !== undefined) {
      await setConfigValue("whatsapp_cal_template", whatsapp_cal_template);
    }
    if (whatsapp_client_reserva_template !== undefined) {
      await setConfigValue("whatsapp_client_reserva_template", whatsapp_client_reserva_template);
    }
    if (whatsapp_admin_reserva_template !== undefined) {
      await setConfigValue("whatsapp_admin_reserva_template", whatsapp_admin_reserva_template);
    }

    // Finance WhatsApp instance
    if (finance_whatsapp_instance !== undefined) {
      await setConfigValue("finance_whatsapp_instance", finance_whatsapp_instance);
    }
    if (finance_whatsapp_custom_templates !== undefined) {
      await setConfigValue("finance_whatsapp_custom_templates", JSON.stringify(finance_whatsapp_custom_templates));
    }

    // CSV import mapping
    if (nautical_csv_mapping !== undefined) {
      await setConfigValue("nautical_csv_mapping", JSON.stringify(nautical_csv_mapping));
    }

    // Configurações de Checkin
    if (marina_checkin_saida !== undefined) {
      await setConfigValue("marina_checkin_saida", marina_checkin_saida);
    }
    if (marina_checkin_chegada !== undefined) {
      await setConfigValue("marina_checkin_chegada", marina_checkin_chegada);
    }
    if (marina_checkin_antecedencia !== undefined) {
      await setConfigValue("marina_checkin_antecedencia", marina_checkin_antecedencia.toString());
    }
    if (marina_abertura !== undefined) {
      await setConfigValue("marina_abertura", marina_abertura);
    }
    if (marina_fechamento !== undefined) {
      await setConfigValue("marina_fechamento", marina_fechamento);
    }
    if (marina_horarios_semana !== undefined) {
      await setConfigValue("marina_horarios_semana", JSON.stringify(marina_horarios_semana));
    }
    if (marina_datas_fechadas !== undefined) {
      const serialized = typeof marina_datas_fechadas === 'string'
        ? marina_datas_fechadas
        : JSON.stringify(marina_datas_fechadas);
      await setConfigValue("marina_datas_fechadas", serialized);

      const io = (req.app as any).locals?.io;
      if (io) {
        io.emit('config_updated', {
          marina_datas_fechadas: typeof marina_datas_fechadas === 'string'
            ? JSON.parse(marina_datas_fechadas)
            : marina_datas_fechadas
        });
      }
    }

    // Asaas integration settings
    if (asaas_api_key !== undefined) {
      if (asaas_api_key !== "__UNCHANGED__" && asaas_api_key !== "") {
        await setConfigValue("asaas_api_key", asaas_api_key.trim());
      }
    }
    if (asaas_api_url !== undefined) {
      await setConfigValue("asaas_api_url", asaas_api_url.trim());
    }
    if (asaas_webhook_token !== undefined) {
      await setConfigValue("asaas_webhook_token", asaas_webhook_token.trim());
    }
    let updatedPagamentosOnline: boolean | undefined = undefined;
    if (pagamentos_online_habilitado !== undefined) {
      const enabled = pagamentos_online_habilitado === true || pagamentos_online_habilitado === "1";
      await setConfigValue("pagamentos_online_habilitado", enabled ? "1" : "0");
      updatedPagamentosOnline = enabled;

      const io = (req.app as any).locals?.io;
      if (io) {
        io.emit('config_updated', {
          pagamentos_online_habilitado: enabled
        });
      }

      const user = (req as any).user;
      writeAuditLog(
        user?.username || user?.id || "admin",
        user?.role || "admin",
        "ALTERAR_STATUS_PAGAMENTOS_ONLINE",
        req.ip || "unknown",
        `Status alterado para: ${enabled ? "HABILITADO (PIX Portal)" : "DESABILITADO (WhatsApp Financeiro)"}`
      );
    }

    res.json({ success: true, pagamentos_online_habilitado: updatedPagamentosOnline });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Could not save central configurations to database." });
  }
});

// Route: Save global checklist template configuration (Lancha & Jet Ski)
router.post("/config/checklist", requireMarinaManagerOrAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const incoming = req.body?.config ?? req.body;
    if (
      !incoming ||
      typeof incoming !== "object" ||
      !incoming.lancha ||
      typeof incoming.lancha !== "object" ||
      !Array.isArray(incoming.lancha.angles) ||
      !Array.isArray(incoming.lancha.itensSeguranca) ||
      !Array.isArray(incoming.lancha.acessorios) ||
      !incoming.jet ||
      typeof incoming.jet !== "object" ||
      !Array.isArray(incoming.jet.angles) ||
      !Array.isArray(incoming.jet.itensSeguranca) ||
      !Array.isArray(incoming.jet.acessorios)
    ) {
      return res.status(400).json({
        error: true,
        message: "Estrutura de configuração de checklist inválida. Informe os templates de Lancha e Jet Ski."
      });
    }

    const user = (req as any).user;
    const payload = {
      version: 2 as const,
      lancha: incoming.lancha,
      jet: incoming.jet,
      updatedAt: new Date().toISOString(),
      updatedBy: user?.nome || user?.username || "admin"
    };

    await setConfigValue("checklist_global_config", JSON.stringify(payload));

    const io = (req.app as any).locals?.io;
    if (io) {
      io.emit("config_updated", {
        checklist_global_config: payload
      });
    }

    writeAuditLog(
      user?.username || user?.id || "admin",
      user?.role || "admin",
      "ATUALIZAR_CONFIG_CHECKLIST",
      req.ip || "unknown",
      "Configuração global de checklist atualizada"
    );

    res.json({ success: true, config: payload });
  } catch (error: any) {
    res.status(500).json({ error: true, message: error.message || "Falha ao salvar configuração global do checklist." });
  }
});

// Endpoint to test connection with Asaas API
router.post("/config/test-asaas", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    let { apiKey, apiUrl } = req.body;
    if (!apiKey || apiKey === "__UNCHANGED__") {
      apiKey = (await getConfigValue("asaas_api_key")) || process.env.ASAAS_API_KEY;
    }
    if (!apiUrl) {
      apiUrl = (await getConfigValue("asaas_api_url")) || process.env.ASAAS_API_URL || "https://api.asaas.com/v3";
    }

    if (!apiKey) {
      return res.status(400).json({ success: false, message: "Nenhuma chave de API (access_token) fornecida ou salva no sistema." });
    }

    // Auto-detect environment if prefix matches
    if (apiKey.startsWith("$aact_prod_")) {
      apiUrl = "https://api.asaas.com/v3";
    } else if (apiKey.startsWith("$aact_hmlg_")) {
      apiUrl = "https://api-sandbox.asaas.com/v3";
    }

    const testUrl = `${apiUrl.replace(/\/+$/, '')}/finance/getCurrentBalance`;
    const response = await fetch(testUrl, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "access_token": apiKey.trim(),
        "User-Agent": "GestaoNauticaMexicano"
      }
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const errMsg = errJson.errors?.[0]?.description || `Erro HTTP ${response.status}: ${response.statusText}`;
      return res.status(400).json({ success: false, message: errMsg });
    }

    const data = await response.json();
    return res.json({
      success: true,
      message: `Conexão bem sucedida com o Asaas! Saldo disponível: R$ ${Number(data.totalBalance || 0).toFixed(2)}`,
      environment: apiUrl.includes("sandbox") ? "Sandbox (Testes)" : "Produção",
      balance: data.totalBalance
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || "Erro ao conectar com a API do Asaas." });
  }
});

// Endpoint to auto-register / update Webhook directly via Asaas API
router.post("/config/setup-asaas-webhook", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    let { apiKey, apiUrl, webhookUrl, authToken, email } = req.body;
    if (!apiKey || apiKey === "__UNCHANGED__") {
      apiKey = (await getConfigValue("asaas_api_key")) || process.env.ASAAS_API_KEY;
    }
    if (!apiUrl) {
      apiUrl = (await getConfigValue("asaas_api_url")) || process.env.ASAAS_API_URL || "https://api.asaas.com/v3";
    }
    if (!authToken) {
      authToken = (await getConfigValue("asaas_webhook_token")) || process.env.ASAAS_WEBHOOK_TOKEN;
    }

    if (!apiKey) {
      return res.status(400).json({ success: false, message: "A API Key do Asaas precisa estar preenchida ou salva." });
    }

    if (apiKey.startsWith("$aact_prod_")) {
      apiUrl = "https://api.asaas.com/v3";
    } else if (apiKey.startsWith("$aact_hmlg_")) {
      apiUrl = "https://api-sandbox.asaas.com/v3";
    }
    if (!webhookUrl) {
      return res.status(400).json({ success: false, message: "A URL do Webhook é obrigatória." });
    }

    const cleanBaseUrl = apiUrl.replace(/\/+$/, '');
    const headers = {
      "Content-Type": "application/json",
      "access_token": apiKey.trim(),
      "User-Agent": "GestaoNauticaMexicano"
    };

    const webhookPayload = {
      name: "Mexicano Gestão Náutica Webhook",
      url: webhookUrl.trim(),
      email: email || "contato@vilanautica.com",
      enabled: true,
      interrupted: false,
      apiVersion: 3,
      authToken: authToken ? authToken.trim() : undefined,
      events: [
        "PAYMENT_RECEIVED",
        "PAYMENT_CONFIRMED",
        "PAYMENT_OVERDUE",
        "PAYMENT_DELETED",
        "PAYMENT_RESTORED",
        "PAYMENT_REFUNDED"
      ],
      sendType: "SEQUENTIALLY"
    };

    let response = await fetch(`${cleanBaseUrl}/webhooks`, {
      method: "POST",
      headers,
      body: JSON.stringify(webhookPayload)
    });

    if (!response.ok) {
      const responseFallback = await fetch(`${cleanBaseUrl}/webhook`, {
        method: "POST",
        headers,
        body: JSON.stringify(webhookPayload)
      });
      if (!responseFallback.ok) {
        const errJson = await response.json().catch(() => ({}));
        const errMsg = errJson.errors?.[0]?.description || `Erro HTTP ${response.status}: ${response.statusText}`;
        return res.status(400).json({ success: false, message: `Asaas rejeitou: ${errMsg}` });
      }
      response = responseFallback;
    }

    const data = await response.json();
    
    if (authToken) {
      await setConfigValue("asaas_webhook_token", authToken.trim());
    }

    return res.json({
      success: true,
      message: "Webhook cadastrado e ativado com sucesso no Asaas!",
      webhookId: data.id || data.data?.id
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || "Erro ao cadastrar webhook no Asaas." });
  }
});

// ---------------- Fuel Inventory & History Endpoints ----------------



// ---------------- Google Calendar Proxy ----------------
// Permite que chamadas à API do Google feitas no frontend utilizem a credencial
// da Service Account carregada de forma centralizada pelo backend, sem expor a chave
router.all("/calendar-proxy/*", requireAdminAuth, async (req, res) => {
  const authClient = await getGoogleAuthClient();
  if (!authClient) {
    return res.status(503).json({
      error: "Google Service Account not configured.",
      message: "Please configure GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_CLIENT_EMAIL and GOOGLE_PRIVATE_KEY in your env secrets."
    });
  }

  const prefix = "/calendar-proxy/";
  let relativePath = req.url.startsWith(prefix) ? req.url.substring(prefix.length) : req.url;
  
  if (relativePath.startsWith("/")) {
    relativePath = relativePath.substring(1);
  }

  if (!relativePath.startsWith('calendar/v3/')) {
    return res.status(403).json({ error: "Apenas Calendar API é permitida." });
  }

  const googleApiUrl = `https://www.googleapis.com/${relativePath}`;

  try {
    const tokenInfo = await authClient.getAccessToken();
    const token = tokenInfo.token;

    if (!token) {
      throw new Error("Failed to retrieve a valid bearer token for Google Calendar Service Account.");
    }

    const fetchHeaders: Record<string, string> = {
      "Authorization": `Bearer ${token}`
    };

    if (["POST", "PUT", "PATCH"].includes(req.method)) {
      fetchHeaders["Content-Type"] = "application/json";
    }

    const isBodyRequest = ["POST", "PUT", "PATCH"].includes(req.method) && req.body;
    
    const response = await fetch(googleApiUrl, {
      method: req.method,
      headers: fetchHeaders,
      body: isBodyRequest ? JSON.stringify(req.body) : undefined
    });

    const isJson = response.headers.get("content-type")?.includes("application/json");

    if (response.status === 404 && relativePath.includes("/events")) {
      res.status(200).json({
        items: [],
        error: {
          code: 404,
          message: `Google Calendar not shared or not found. Please ensure the calendar is shared with the Service Account email: ${authClient?.email || 'configured email'}`
        }
      });
      return;
    }

    res.status(response.status);

    if (!response.ok && response.status !== 404) {
      console.warn(`[PROXY] [${req.method}] ${response.status} from ${googleApiUrl}`);
    }

    if (isJson) {
      const data = await response.json();
      res.json(data);
    } else {
      const data = await response.text();
      res.send(data);
    }
  } catch (error: any) {
    console.error(`Google API Proxy failure on [${req.method}] ${googleApiUrl}:`, error);
    res.status(500).json({
      error: "Proxy Connection Error",
      message: error.message || "An unexpected error occurred while proxying call to Google API."
    });
  }
});

export default router;
