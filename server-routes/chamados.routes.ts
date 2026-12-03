import { Router } from "express";
import { requireAnyAuth } from "./middlewares";
import {
  getDbPool, getNextChamadoCode, upsertChamado, deleteChamado, getClientPortalData
} from "../server-db";
import { dispatchMarinaOperadorEvent, getTodayBrasilia, formatStrictBoatCode } from "../server-marina-notifications";

const router = Router();

router.get("/next-code", requireAnyAuth, async (req, res) => {
  try {
    const code = await getNextChamadoCode();
    res.json({ code });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to generate chamado code" });
  }
});

router.post("/save", requireAnyAuth, async (req, res) => {
  try {
    const { action, data } = req.body;
    const user = (req as any).user;
    const isClient = (user?.role || "").toLowerCase().trim() === "client";

    if (isClient) {
      if (action !== "upsert") {
        return res.status(403).json({ error: true, message: "Acesso negado para esta operação." });
      }
      if (!data?.embarcacaoId || typeof data.embarcacaoId !== "string") {
        return res.status(400).json({ error: true, message: "Embarcação inválida." });
      }

      const portalData = await getClientPortalData(user.id);
      const client = portalData.client;
      if (!client) {
        return res.status(404).json({ error: true, message: "Cliente não encontrado." });
      }

      const clientBoatIds = (
        Array.isArray(client.embarcacoes) && client.embarcacoes.length > 0
          ? client.embarcacoes.map((eb: any) => eb.embarcacaoId)
          : [client.embarcacaoId]
      ).filter(Boolean);

      if (!clientBoatIds.includes(data.embarcacaoId)) {
        return res.status(403).json({ error: true, message: "Acesso negado à embarcação informada." });
      }

      const safeFotos = Array.isArray(data.fotos)
        ? data.fotos
            .filter((u: any) => typeof u === 'string' && (u.startsWith('/uploads/') || u.startsWith('http://') || u.startsWith('https://')))
            .slice(0, 8)
        : undefined;

      const sanitizedData = {
        ...data,
        clienteId: user.id,
        solicitanteTipo: "cliente",
        solicitanteNome: user.nome || client.nome || data.solicitanteNome,
        status: "pendente",
        fotos: safeFotos && safeFotos.length > 0 ? safeFotos : undefined,
      };

      let isNewChamado = true;
      const pool = getDbPool();
      if (pool && sanitizedData.id) {
        const [exRows] = await pool.query("SELECT id FROM Chamados WHERE id = ? LIMIT 1", [sanitizedData.id]);
        isNewChamado = (exRows as any[]).length === 0;
      }

      await upsertChamado(sanitizedData);
      if (req.app.locals.io) {
        req.app.locals.io.emit("chamado_update", { action: "upsert", chamado: sanitizedData });
      }
      if (isNewChamado) {
        const boatCode = formatStrictBoatCode(null, { embarcacaoId: sanitizedData.embarcacaoId });
        void dispatchMarinaOperadorEvent({
          io: req.app.locals.io,
          eventDate: getTodayBrasilia(),
          type: "info",
          severity: "warning",
          operacao: "Novo Chamado",
          boatCode,
          clientName: sanitizedData.solicitanteNome,
          customTitle: `Novo Chamado • ${boatCode}`,
          customMessage: `${sanitizedData.titulo || "Solicitação"} (${sanitizedData.solicitanteNome || "Cliente"})`,
          dedupeKey: `chamado:${sanitizedData.id}`,
        }).catch(() => {});
      }
      return res.json({ success: true });
    }

    if (action === "upsert") {
      let isNewChamado = true;
      const pool = getDbPool();
      if (pool && data?.id) {
        const [exRows] = await pool.query("SELECT id FROM Chamados WHERE id = ? LIMIT 1", [data.id]);
        isNewChamado = (exRows as any[]).length === 0;
      }
      await upsertChamado(data);
      // broadcast change
      if (req.app.locals.io) {
        req.app.locals.io.emit("chamado_update", { action: "upsert", chamado: data });
      }
      if (isNewChamado) {
        const boatCode = data?.embarcacaoId ? formatStrictBoatCode(null, { embarcacaoId: data.embarcacaoId }) : undefined;
        void dispatchMarinaOperadorEvent({
          io: req.app.locals.io,
          eventDate: getTodayBrasilia(),
          type: "info",
          severity: "warning",
          operacao: "Novo Chamado",
          boatCode,
          customTitle: boatCode ? `Novo Chamado • ${boatCode}` : "Novo Chamado da Marina",
          customMessage: `${data?.titulo || "Chamado"}: ${data?.descricao || ""}`.slice(0, 200),
          actorUserId: String(user?.id || user?.username || ""),
          actorName: user?.nome || user?.username,
          dedupeKey: data?.id ? `chamado:${data.id}` : undefined,
        }).catch(() => {});
      }
      res.json({ success: true });
    } else if (action === "delete") {
      await deleteChamado(data.id);
      if (req.app.locals.io) {
        req.app.locals.io.emit("chamado_update", { action: "delete", chamado: { id: data.id } });
      }
      res.json({ success: true });
    } else {
      res.status(400).json({ error: true, message: "Ação inválida" });
    }
  } catch(err: any) {
    console.error("[CHAMADOS SAVE ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao salvar chamado" });
  }
});

export default router;
