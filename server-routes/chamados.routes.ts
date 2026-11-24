import { Router } from "express";
import { requireAnyAuth } from "./middlewares";
import {
  getNextChamadoCode, upsertChamado, deleteChamado, getClientPortalData
} from "../server-db";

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

      await upsertChamado(sanitizedData);
      if (req.app.locals.io) {
        req.app.locals.io.emit("chamado_update", { action: "upsert", chamado: sanitizedData });
      }
      return res.json({ success: true });
    }

    if (action === "upsert") {
      await upsertChamado(data);
      // broadcast change
      if (req.app.locals.io) {
        req.app.locals.io.emit("chamado_update", { action: "upsert", chamado: data });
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
