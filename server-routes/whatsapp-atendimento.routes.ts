import { Router, Request, Response } from "express";
import { requireAdminAuth, requireStrictAdminAuth, whatsappLimiter, writeAuditLog, getClientIp } from "./middlewares";
import { getConfigValue, getDbPool } from "../server-db";
import { evolutionFetch, resolveEvolutionInstance } from "./whatsapp.routes";
import {
  DEFAULT_PROVIDER_MODELS,
  testAiProviderConnection,
  AiProviderType,
} from "../server-ai-provider";
import {
  getWhatsappAtendimentoSettings,
  sanitizeSettingsForAdminResponse,
  saveWhatsappAtendimentoSettings,
  regenerateWebhookSecret,
  validateWebhookSecret,
  handleEvolutionWebhookPayload,
  listKnowledgeBaseArticles,
  createKnowledgeBaseArticle,
  updateKnowledgeBaseArticle,
  deleteKnowledgeBaseArticle,
  runSimulatorTurn,
  listAtendimentoTickets,
  getAtendimentoTicketMessages,
  toggleAtendimentoTicketAi,
  getAtendimentoLogsAndMetrics,
  sendManualReplyForTicket,
  approveCopilotDraft,
  discardCopilotDraft,
  regenerateCopilotDraft,
  updateAtendimentoTicketStatus,
  markAtendimentoTicketRead,
  getAtendimentoTicketXRay,
  confirmPendingTicketAction,
  rejectPendingTicketAction,
  getAtendimentoConnectionHealth,
  restartEvolutionInstance,
  resolveStaleAtendimentoTickets,
} from "../server-whatsapp-atendimento";

const router = Router();

function buildPublicWebhookUrl(req: Request, secret: string): string {
  const rawAppUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  const isLocal =
    !rawAppUrl ||
    rawAppUrl.includes("localhost") ||
    rawAppUrl.includes("127.0.0.1");

  const baseUrl = !isLocal
    ? rawAppUrl
    : `${req.protocol}://${req.get("host") || "mexicano.echo.dev.br"}`;

  return `${baseUrl}/api/webhooks/evolution?secret=${encodeURIComponent(secret)}`;
}

// ─── Webhook Público da Evolution API (Autenticado por Segredo) ──────────────

async function handleEvolutionWebhookRequest(req: Request, res: Response) {
  try {
    const settings = await getWhatsappAtendimentoSettings();
    const providedSecret = String(
      req.headers["x-webhook-secret"] ||
        req.headers["x-evolution-secret"] ||
        req.headers["apikey"] ||
        req.query.secret ||
        ""
    ).trim();

    if (!validateWebhookSecret(providedSecret, settings.webhookSecret)) {
      return res.status(401).json({ ok: false, message: "Segredo do webhook inválido." });
    }

    res.status(200).json({ received: true });

    const evtName = String(req.body?.event || req.body?.type || "unknown");
    const evtInst = String(req.body?.instance || req.body?.instanceName || "unknown");
    console.log(`[WA-ATEND-WEBHOOK] Evento recebido: event=${evtName} instance=${evtInst}`);

    const io = req.app?.locals?.io;
    handleEvolutionWebhookPayload(req.body, io).catch((err) => {
      console.error("[WA-ATEND-WEBHOOK] Erro ao processar evento:", err?.message || err);
    });
  } catch (err: any) {
    console.error("[WA-ATEND-WEBHOOK] Falha na entrada:", err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, message: "Erro interno ao processar webhook." });
    }
  }
}

router.post("/webhooks/evolution", handleEvolutionWebhookRequest);
router.post("/webhook/evolution", handleEvolutionWebhookRequest);

// ─── Configurações & Administração (Strict Admin) ────────────────────────────

router.get("/wa-atendimento/config", requireStrictAdminAuth, async (req, res) => {
  try {
    const settings = await getWhatsappAtendimentoSettings();
    const notifSandboxAtiva = (await getConfigValue("notif_sandbox_ativa")) === "1";

    let evolutionInstances: Array<{ instanceName: string; status: string }> = [];
    const apiUrl = process.env.EVOLUTION_API_URL;
    const apiKey = process.env.EVOLUTION_API_KEY;
    if (apiUrl && apiKey) {
      try {
        const instRes = await evolutionFetch(`${apiUrl}/instance/fetchInstances`, {
          method: "GET",
          headers: { apikey: apiKey },
          signal: AbortSignal.timeout(8000),
        });
        if (instRes.ok) {
          const data: any = await instRes.json();
          const list = Array.isArray(data) ? data : [];
          evolutionInstances = list
            .map((item: any) => ({
              instanceName: String(
                item?.instance?.instanceName || item?.name || item?.instanceName || ""
              ).trim(),
              status: String(
                item?.instance?.status || item?.connectionStatus || item?.status || "unknown"
              ),
            }))
            .filter((i) => Boolean(i.instanceName));
        }
      } catch {}
    }

    res.json({
      success: true,
      config: sanitizeSettingsForAdminResponse(settings),
      webhookUrl: buildPublicWebhookUrl(req, settings.webhookSecret),
      webhookBaseUrl: buildPublicWebhookUrl(req, settings.webhookSecret).split("?")[0],
      evolutionInstances,
      notifSandboxAtiva,
      defaultModels: DEFAULT_PROVIDER_MODELS,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Erro ao carregar configurações." });
  }
});

router.put("/wa-atendimento/config", requireStrictAdminAuth, async (req, res) => {
  try {
    const updated = await saveWhatsappAtendimentoSettings(req.body || {});
    const user = (req as any).user;
    writeAuditLog(
      user?.username || "admin",
      "admin",
      "UPDATE_WA_ATENDIMENTO_CONFIG",
      getClientIp(req),
      `Modo: ${updated.mode} | Provedor: ${updated.aiProvider}/${updated.aiModel}`
    );

    res.json({
      success: true,
      message: "Configurações salvas com sucesso.",
      config: sanitizeSettingsForAdminResponse(updated),
      webhookUrl: buildPublicWebhookUrl(req, updated.webhookSecret),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Erro ao salvar configurações." });
  }
});

router.post("/wa-atendimento/config/regenerate-secret", requireStrictAdminAuth, async (req, res) => {
  try {
    const secret = await regenerateWebhookSecret();
    const user = (req as any).user;
    writeAuditLog(
      user?.username || "admin",
      "admin",
      "REGENERATE_WA_WEBHOOK_SECRET",
      getClientIp(req),
      "Segredo do webhook Evolution regenerado"
    );
    res.json({
      success: true,
      webhookSecret: secret,
      webhookUrl: buildPublicWebhookUrl(req, secret),
      message: "Novo segredo gerado. Reconfigure o webhook na Evolution API.",
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/config/test-ai", requireStrictAdminAuth, async (req, res) => {
  try {
    const settings = await getWhatsappAtendimentoSettings();
    const target = req.body?.target === "fallback" ? "fallback" : "primary";

    const provider = (
      req.body?.provider ||
      (target === "fallback" ? settings.fallbackProvider : settings.aiProvider) ||
      "gemini"
    ) as AiProviderType;

    const model = String(
      req.body?.model ||
        (target === "fallback" ? settings.fallbackModel : settings.aiModel) ||
        DEFAULT_PROVIDER_MODELS[provider]
    ).trim();

    const apiKey = String(
      req.body?.apiKey ||
        (target === "fallback" ? settings.fallbackApiKey : settings.aiApiKey) ||
        ""
    ).trim();

    const baseUrl = String(
      req.body?.baseUrl ??
        (target === "fallback" ? settings.fallbackBaseUrl : settings.aiBaseUrl) ??
        ""
    ).trim();

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        ok: false,
        error: "Informe ou salve uma chave API antes de testar.",
      });
    }

    const result = await testAiProviderConnection({
      provider,
      model,
      apiKey,
      baseUrl: baseUrl || undefined,
    });

    res.json({ success: result.ok, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, ok: false, error: err.message });
  }
});

router.post("/wa-atendimento/config/setup-webhook", requireStrictAdminAuth, async (req, res) => {
  try {
    const apiUrl = process.env.EVOLUTION_API_URL;
    const apiKey = process.env.EVOLUTION_API_KEY;
    if (!apiUrl || !apiKey) {
      return res.status(500).json({
        success: false,
        message: "EVOLUTION_API_URL / EVOLUTION_API_KEY não configuradas no servidor.",
      });
    }

    const settings = await getWhatsappAtendimentoSettings();
    const requestedInstance = req.body?.instance;
    const targets = requestedInstance
      ? [resolveEvolutionInstance(requestedInstance)]
      : settings.instances.includes("*")
        ? [resolveEvolutionInstance()]
        : settings.instances;

    const webhookUrl = buildPublicWebhookUrl(req, settings.webhookSecret);
    const results: Array<{ instance: string; ok: boolean; status: number; detail?: string }> = [];

    for (const instance of targets) {
      const v2Payload = {
        webhook: {
          enabled: true,
          url: webhookUrl,
          webhookByEvents: false,
          webhookBase64: false,
          headers: {
            "x-webhook-secret": settings.webhookSecret,
          },
          events: ["MESSAGES_UPSERT"],
        },
      };

      let response = await evolutionFetch(`${apiUrl}/webhook/set/${instance}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: apiKey,
        },
        body: JSON.stringify(v2Payload),
        signal: AbortSignal.timeout(12000),
      });

      if (response.status === 400) {
        const v1Payload = {
          enabled: true,
          url: webhookUrl,
          webhook_by_events: false,
          events: ["MESSAGES_UPSERT"],
        };
        response = await evolutionFetch(`${apiUrl}/webhook/set/${instance}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: apiKey,
          },
          body: JSON.stringify(v1Payload),
          signal: AbortSignal.timeout(12000),
        });
      }

      const bodyText = await response.text().catch(() => "");
      results.push({
        instance,
        ok: response.ok,
        status: response.status,
        detail: response.ok ? "Webhook configurado" : bodyText.slice(0, 250),
      });
    }

    const allOk = results.every((r) => r.ok);
    const user = (req as any).user;
    writeAuditLog(
      user?.username || "admin",
      "admin",
      "SETUP_WA_EVOLUTION_WEBHOOK",
      getClientIp(req),
      `Instâncias: ${results.map((r) => `${r.instance}:${r.ok ? "OK" : r.status}`).join(", ")}`
    );

    res.status(allOk ? 200 : 207).json({
      success: allOk,
      webhookUrl,
      results,
      message: allOk
        ? "Webhook configurado na Evolution API com sucesso!"
        : "Algumas instâncias retornaram erro ao configurar o webhook.",
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Falha ao configurar webhook." });
  }
});

// ─── Base de Conhecimento (KB) ────────────────────────────────────────────────

router.get("/wa-atendimento/kb", requireAdminAuth, async (_req, res) => {
  try {
    const articles = await listKnowledgeBaseArticles();
    res.json({ success: true, articles });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/kb", requireAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const article = await createKnowledgeBaseArticle(req.body || {}, user?.username || "admin");
    res.json({ success: true, article });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put("/wa-atendimento/kb/:id", requireAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const article = await updateKnowledgeBaseArticle(
      req.params.id,
      req.body || {},
      user?.username || "admin"
    );
    res.json({ success: true, article });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete("/wa-atendimento/kb/:id", requireAdminAuth, async (req, res) => {
  try {
    await deleteKnowledgeBaseArticle(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Simulador & Logs ─────────────────────────────────────────────────────────

router.post("/wa-atendimento/simulator", requireStrictAdminAuth, async (req, res) => {
  try {
    const { message, history, clienteId } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ success: false, message: "Digite uma mensagem para simular." });
    }
    const result = await runSimulatorTurn({
      message: String(message),
      history: Array.isArray(history) ? history : [],
      clienteId: clienteId ? String(clienteId) : null,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message || "Falha no simulador." });
  }
});

router.get("/wa-atendimento/clients-sample", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.json({ success: true, clients: [] });
    const search = String(req.query.search || "").trim();
    const sql = search
      ? `SELECT id, nome, telefone, statusFinanceiro FROM Clientes WHERE nome LIKE ? OR telefone LIKE ? ORDER BY nome ASC LIMIT 30`
      : `SELECT id, nome, telefone, statusFinanceiro FROM Clientes ORDER BY nome ASC LIMIT 30`;
    const params = search ? [`%${search}%`, `%${search}%`] : [];
    const [rows]: any = await pool.query(sql, params);
    res.json({ success: true, clients: rows });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get("/wa-atendimento/logs", requireStrictAdminAuth, async (_req, res) => {
  try {
    const data = await getAtendimentoLogsAndMetrics();
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Monitor de Tickets (Base da Fase 1 / Sandbox) ────────────────────────────

router.get("/wa-atendimento/tickets", requireAdminAuth, async (req, res) => {
  try {
    const result = await listAtendimentoTickets({
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 80,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/tickets/resolve-stale", requireAdminAuth, async (req, res) => {
  try {
    const inactiveHours = req.body?.inactiveHours ? Number(req.body.inactiveHours) : 12;
    const io = req.app?.locals?.io;
    const result = await resolveStaleAtendimentoTickets({ inactiveHours, io });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Erro ao limpar conversas inativas." });
  }
});

router.get("/wa-atendimento/tickets/:id/messages", requireAdminAuth, async (req, res) => {
  try {
    const data = await getAtendimentoTicketMessages(req.params.id);
    if (!data.ticket) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.patch("/wa-atendimento/tickets/:id/ai-toggle", requireAdminAuth, async (req, res) => {
  try {
    const aiEnabled = Boolean(req.body?.aiEnabled);
    const ticket = await toggleAtendimentoTicketAi(req.params.id, aiEnabled);
    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    const io = req.app?.locals?.io;
    io?.to("staff").emit("wa_atendimento:ticket_updated", { ticketId: ticket.id });
    res.json({ success: true, ticket });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Fase 2: Whaticket Inbox, Copiloto & Raio-X ──────────────────────────────

router.post("/wa-atendimento/tickets/:id/messages", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    const text = String(req.body?.text || "");
    const pauseAi = req.body?.pauseAi !== false;
    const io = req.app?.locals?.io;
    const result = await sendManualReplyForTicket({
      ticketId: req.params.id,
      text,
      operatorName: user?.nome || user?.username || "Operador",
      pauseAi,
      io,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/tickets/:id/draft/approve", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    const text = req.body?.text !== undefined ? String(req.body.text) : undefined;
    const resolveAfterSend = Boolean(req.body?.resolveAfterSend);
    const io = req.app?.locals?.io;
    const result = await approveCopilotDraft({
      ticketId: req.params.id,
      text,
      resolveAfterSend,
      operatorName: user?.nome || user?.username || "Operador",
      io,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/tickets/:id/draft/discard", requireAdminAuth, async (req, res) => {
  try {
    const io = req.app?.locals?.io;
    const ticket = await discardCopilotDraft(req.params.id, io);
    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    res.json({ success: true, ticket });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/tickets/:id/draft/regenerate", requireAdminAuth, async (req, res) => {
  try {
    const io = req.app?.locals?.io;
    const result = await regenerateCopilotDraft({
      ticketId: req.params.id,
      instruction: req.body?.instruction ? String(req.body.instruction) : undefined,
      currentDraft: req.body?.currentDraft !== undefined ? String(req.body.currentDraft) : undefined,
      io,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.patch("/wa-atendimento/tickets/:id/status", requireAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const status = String(req.body?.status || "");
    const io = req.app?.locals?.io;
    const ticket = await updateAtendimentoTicketStatus(
      req.params.id,
      status as any,
      io,
      user?.nome || user?.username
    );
    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    res.json({ success: true, ticket });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post("/wa-atendimento/tickets/:id/read", requireAdminAuth, async (req, res) => {
  try {
    const io = req.app?.locals?.io;
    await markAtendimentoTicketRead(req.params.id, io);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get("/wa-atendimento/tickets/:id/xray", requireAdminAuth, async (req, res) => {
  try {
    const data = await getAtendimentoTicketXRay(req.params.id);
    if (!data) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Fase 3: Caixa de Confirmação de Ações no Sistema ─────────────────────────

router.post("/wa-atendimento/tickets/:id/action/confirm", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const user = (req as any).user;
    const io = req.app?.locals?.io;
    const result = await confirmPendingTicketAction({
      ticketId: req.params.id,
      editedPayload: req.body?.payload && typeof req.body.payload === "object" ? req.body.payload : undefined,
      sendWhatsappConfirmation: Boolean(req.body?.sendWhatsappConfirmation),
      confirmationMessage: req.body?.confirmationMessage ? String(req.body.confirmationMessage) : undefined,
      clearDraft: req.body?.clearDraft !== false,
      operatorName: user?.nome || user?.username || "Operador",
      io,
    });
    writeAuditLog(
      user?.username || "admin",
      "admin",
      "CONFIRM_WA_AI_SYSTEM_ACTION",
      getClientIp(req),
      `Ticket ${req.params.id} | ${result.resultSummary}`
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message || "Falha ao executar ação." });
  }
});

router.post("/wa-atendimento/tickets/:id/action/reject", requireAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const io = req.app?.locals?.io;
    const ticket = await rejectPendingTicketAction(
      req.params.id,
      user?.nome || user?.username || "Operador",
      io
    );
    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket não encontrado." });
    }
    res.json({ success: true, ticket });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Monitoramento de Saúde e Reinício da Instância Evolution ─────────────────

router.get("/wa-atendimento/health", requireAdminAuth, async (_req, res) => {
  try {
    const health = await getAtendimentoConnectionHealth();
    res.json({ success: true, ...health });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Erro ao verificar saúde da conexão." });
  }
});

router.post("/wa-atendimento/evolution/restart", requireStrictAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const result = await restartEvolutionInstance(
      typeof req.body?.instance === "string" ? req.body.instance : undefined
    );
    writeAuditLog(
      user?.username || "admin",
      "admin",
      "RESTART_WA_EVOLUTION_INSTANCE",
      getClientIp(req),
      result.success ? `Instância Evolution reiniciada (state=${result.state || "unknown"})` : `Falha ao reiniciar: ${result.message}`
    );
    if (!result.success) {
      return res.status(502).json(result);
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Erro ao reiniciar instância Evolution." });
  }
});

export default router;
