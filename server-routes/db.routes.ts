import { Router } from "express";
import { requireAdminAuth, requireAnyAuth } from "./middlewares";
import { triggerSameDayReservationNotification } from "../server-notifications-scheduler";
import {
  getDbPool,
  getDbStatus,
  pullDatabase,
  deleteClient, upsertClient,
  deleteBoat, upsertBoat,
  deleteReservation, upsertReservation,
  bulkSyncDatabase,
  getControlesSom, upsertControleSom,
  upsertRegistroAtividade,
  standardizeClientCotasInDatabase,
  reconcileBoatCotasWithMexicano,
  reorganizeBoatCotasInDatabase,
  upsertChecklistDraftDb,
  listChecklistDraftsDb,
  findChecklistDraftDb,
  deleteChecklistDraftDb,
  syncReservaToPasseiosVale,
  syncReservationFuelToFinance,
  getConfigValue,
  MEXICANO_INTERNAL_CLIENT_ID,
  isInternalMexicanoEntity,
  ensureInternalMexicanoClient,
  getBoatMexicanoQuotaInfo
} from "../server-db";
import { io } from "../server";
import { notifyReservationChangeForOperador } from "../server-marina-notifications";
import { LAUNCH_MARINA_STATES, checkMarinaBoatBlock } from "./marina-agendamentos.routes";

const router = Router();

function extractRequestOrigin(req: any): string | undefined {
  if (req?.headers?.origin) return String(req.headers.origin);
  if (req?.headers?.referer) {
    try {
      return new URL(String(req.headers.referer)).origin;
    } catch {}
  }
  return undefined;
}

// ==========================================
// DB Connection and Status Endpoints
// ==========================================

router.get("/status", async (req, res) => {
  try {
    const status = await getDbStatus();
    res.json(status);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Unknown db status error." });
  }
});

router.get("/controles_som", requireAdminAuth, async (req, res) => {
  try {
    const data = await getControlesSom();
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch controles som." });
  }
});

router.get("/pull", requireAdminAuth, async (req, res) => {
  try {
    const forceRefresh = req.query.forceRefresh === 'true';
    const data = await pullDatabase(forceRefresh);
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to pull remote database." });
  }
});

router.post("/save", requireAdminAuth, async (req, res) => {
  const { type, action, data } = req.body;
  
  if (!type || !action || !data) {
    return res.status(400).json({ error: "Missing required parameters: type, action, or data." });
  }

  try {
    if (type === "clients") {
      const socketIo = (req.app?.locals?.io || io);
      if (action === "delete") {
        await deleteClient(data.id || data);
        socketIo?.emit("marina_update", { action: 'delete_client', client: data });
      } else {
        await upsertClient(data);
        socketIo?.emit("marina_update", { action: 'upsert_client', client: data });
      }
    } else if (type === "boats") {
      const user = (req as any).user;
      const userRole = (user?.role || "").toLowerCase().trim();

      if (userRole === "marina_gerente") {
        if (action === "delete") {
          const boatId = data.id || data;
          const currentPool = getDbPool();
          if (currentPool) {
            const [empRows] = await currentPool.query("SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?", [boatId]);
            const empList = (empRows as any[]).map(r => r.empresa);
            const isVale = empList.includes("VALE") || empList.length === 0;
            if (isVale) {
              return res.status(403).json({ error: true, message: "Acesso negado: O Gerente da Marina não tem permissão para excluir embarcações vinculadas à Vale Náutica." });
            }
          }
        } else {
          // Upsert
          const empresas = Array.isArray(data.empresas) ? data.empresas : [];
          if (empresas.includes("VALE")) {
            return res.status(403).json({ error: true, message: "Acesso negado: O Gerente da Marina não tem permissão para vincular embarcações à Vale Náutica." });
          }
          if (data.id) {
            const currentPool = getDbPool();
            if (currentPool) {
              const [empRows] = await currentPool.query("SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?", [data.id]);
              const empList = (empRows as any[]).map(r => r.empresa);
              if (empList.includes("VALE") || (empList.length === 0 && !data.id.startsWith("boat_"))) {
                return res.status(403).json({ error: true, message: "Acesso negado: O Gerente da Marina não tem permissão para editar embarcações vinculadas à Vale Náutica." });
              }
            }
          }
          if (!empresas.includes("MARINA")) {
            data.empresas = [...empresas, "MARINA"];
          }
        }
      }

      const socketIo = (req.app?.locals?.io || io);
      if (action === "delete") {
        await deleteBoat(data.id || data);
        socketIo?.emit("marina_update", { action: 'delete', boat: data });
      } else {
        await upsertBoat(data);
        socketIo?.emit("marina_update", { action: 'upsert', boat: data });
      }
    } else if (type === "reservations") {
      const socketIo = (req.app?.locals?.io || io);
      const user = (req as any).user;
      const userRole = String(user?.role || "").toLowerCase().trim();
      const actorUserId = String(user?.id || user?.username || "");
      const actorName = user?.nome || user?.username;
      const currentPoolForPrev = getDbPool();
      let existingRes: any = null;
      const targetId = data?.id || data;
      if (currentPoolForPrev && targetId) {
        try {
          const [prevRows] = await currentPoolForPrev.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [targetId]);
          existingRes = (prevRows as any[])[0] || null;
        } catch {}
      }

      if (action === "delete") {
        if (userRole === "comercial") {
          const isExistingComercial = Boolean(
            existingRes &&
            (isInternalMexicanoEntity(existingRes.clienteId) ||
              String(existingRes.origem || "").toLowerCase() === "comercial")
          );
          if (!isExistingComercial) {
            return res.status(403).json({
              error: true,
              message: "Usuário comercial só pode excluir reservas comerciais da El Mexicano."
            });
          }
        }
        await deleteReservation(targetId);
        socketIo?.emit("marina_update", { action: 'delete', reservation: data });
        if (existingRes) {
          const syncedPv = await syncReservaToPasseiosVale({ ...existingRes, status: 'cancelado' }).catch(() => null);
          if (syncedPv) socketIo?.emit("passeios_vale_update", { action: "sync", agendamento: syncedPv });
        }
        void notifyReservationChangeForOperador({
          io: socketIo,
          action: "delete",
          previous: existingRes,
          next: existingRes || data,
          actorUserId,
          actorName,
        }).catch(() => {});
      } else {
        if (userRole === "comercial") {
          if (existingRes) {
            const isExistingComercial =
              isInternalMexicanoEntity(existingRes.clienteId) ||
              String(existingRes.origem || "").toLowerCase() === "comercial";
            if (!isExistingComercial) {
              return res.status(403).json({
                error: true,
                message: "Usuário comercial não tem permissão para alterar reservas de cotistas."
              });
            }
          }

          if (!data.embarcacaoId || data.embarcacaoId === "embarcacao_avulsa") {
            return res.status(400).json({
              error: true,
              message: "Embarcação obrigatória para reserva comercial."
            });
          }

          if (currentPoolForPrev) {
            const quotaInfo = await getBoatMexicanoQuotaInfo(currentPoolForPrev, data.embarcacaoId);
            if (!quotaInfo.exists) {
              return res.status(404).json({
                error: true,
                message: "Embarcação não encontrada."
              });
            }

            if (data.status !== "cancelado" && (!quotaInfo.isVale || quotaInfo.mexicanoAllowance <= 0)) {
              return res.status(403).json({
                error: true,
                message: "Apenas embarcações que possuem cota da El Mexicano podem ser reservadas pelo usuário comercial."
              });
            }

            data.clienteId = MEXICANO_INTERNAL_CLIENT_ID;
            data.origem = "comercial";
            await ensureInternalMexicanoClient(currentPoolForPrev);

            if (data.status !== "cancelado") {
              const dateStr = String(data.data || "").slice(0, 10);
              if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                return res.status(400).json({
                  error: true,
                  message: "Data da reserva inválida."
                });
              }
              data.data = dateStr;

              const datasFechadasRaw = await getConfigValue("marina_datas_fechadas");
              if (datasFechadasRaw) {
                try {
                  const datasFechadas: Array<{ data: string; motivo?: string }> = JSON.parse(datasFechadasRaw);
                  const fechamento = Array.isArray(datasFechadas)
                    ? datasFechadas.find(item => String(item?.data || "").slice(0, 10) === dateStr)
                    : null;
                  if (fechamento) {
                    const motivoStr = fechamento.motivo ? ` (${fechamento.motivo})` : "";
                    return res.status(400).json({
                      error: true,
                      message: `A Marina estará fechada nesta data${motivoStr}. Agendamentos não permitidos.`
                    });
                  }
                } catch {}
              }

              const [overlapRows]: any = await currentPoolForPrev.query(
                "SELECT id, clienteId, origem FROM Reservas WHERE embarcacaoId = ? AND data = ? AND status != 'cancelado' AND id != ? LIMIT 1",
                [data.embarcacaoId, dateStr, data.id || ""]
              );
              if (Array.isArray(overlapRows) && overlapRows.length > 0) {
                return res.status(409).json({
                  error: true,
                  message: "Esta embarcação já possui uma reserva ativa nesta data."
                });
              }

              const normalizedCota = String(data.cotaUtilizada || "").trim().toUpperCase();
              if (!normalizedCota || !quotaInfo.availableMexicanoCotas.includes(normalizedCota)) {
                data.cotaUtilizada = quotaInfo.availableMexicanoCotas[0] || "C1";
              } else {
                data.cotaUtilizada = normalizedCota;
              }

              const validFinalidades = new Set(["sea_trial", "evento", "midia", "institucional"]);
              if (!data.finalidadeComercial || !validFinalidades.has(String(data.finalidadeComercial))) {
                data.finalidadeComercial = "sea_trial";
              }
            }
          }
        }

        if (
          currentPoolForPrev &&
          data.origem !== "avulso" &&
          data.embarcacaoId &&
          data.embarcacaoId !== "embarcacao_avulsa" &&
          data.status !== "cancelado"
        ) {
          const normClientId = String(data.clienteId || "").toLowerCase().trim();
          const isInternalOrCommercial =
            data.origem === "comercial" ||
            data.origem === "passeios_vale" ||
            normClientId === "cli_112" ||
            normClientId === "cliente_passeios_vale" ||
            normClientId === "mexicano" ||
            normClientId.startsWith("mexicano_");
          const nextSt = String(data.statusMarina || "").toLowerCase().trim();
          const prevSt = String(existingRes?.statusMarina || "").toLowerCase().trim();
          const isNewReservation = !existingRes;
          const isEnteringLaunch =
            (LAUNCH_MARINA_STATES.has(nextSt) && !LAUNCH_MARINA_STATES.has(prevSt)) ||
            (!existingRes?.horaDescida && Boolean(data.horaDescida)) ||
            (!existingRes?.horaSaida && Boolean(data.horaSaida));

          const isStaffOperationalBypass =
            userRole === "admin" ||
            userRole === "marina_gerente" ||
            userRole === "marina_operador" ||
            data.origem === "checklist_avulso" ||
            Boolean(req.body?.bypassFinancialBlock || data?.bypassFinancialBlock);

          if (!isInternalOrCommercial && !isStaffOperationalBypass && (isNewReservation || isEnteringLaunch)) {
            const blockInfo = await checkMarinaBoatBlock(currentPoolForPrev, data.embarcacaoId, data.clienteId);
            if (blockInfo) {
              return res.status(403).json({
                error: true,
                code: "BOAT_FINANCIAL_BLOCK",
                message: blockInfo.motivo,
                blockInfo,
              });
            }
          }
        }

        const savedMeta = await upsertReservation(data);
        const syncedPv = await syncReservaToPasseiosVale({ ...data, origem: savedMeta.origem }).catch(() => null);
        if (syncedPv) {
          socketIo?.emit("passeios_vale_update", { action: "sync", agendamento: syncedPv });
        }

        let syncedFuelResult: { transaction: any | null; queuedForConference: boolean } = {
          transaction: null,
          queuedForConference: false,
        };
        const skipAutoFuelTransaction = Boolean(req.body?.skipAutoFuelTransaction || data?.skipAutoFuelTransaction);
        const hasFuelLiters = Number(String(data.abastecimentoLitros ?? 0).replace(',', '.')) > 0;
        if (!skipAutoFuelTransaction && hasFuelLiters && data.status !== 'cancelado') {
          try {
            syncedFuelResult = await syncReservationFuelToFinance({ ...data, origem: savedMeta.origem }, actorName);
            if (syncedFuelResult.queuedForConference) {
              socketIo?.emit("finance_conferencia_updated", { action: "queued", count: 1, source: "reserva_combustivel" });
            }
            if (syncedFuelResult.transaction) {
              socketIo?.emit("finance_updated", { source: "reserva_combustivel", id: syncedFuelResult.transaction.id });
            }
          } catch (fuelSyncErr: any) {
            console.error("[Reserva Fuel Sync Error]", fuelSyncErr?.message || fuelSyncErr);
          }
        }

        let boat: any = null;
        let client: any = null;
        const currentPool = getDbPool();
        if (currentPool) {
          const [boatRes, clientRes] = await Promise.all([
            data.embarcacaoId && data.embarcacaoId !== 'embarcacao_avulsa'
              ? currentPool.query("SELECT * FROM Embarcacoes WHERE id = ? LIMIT 1", [data.embarcacaoId]).catch(() => [[]])
              : Promise.resolve([[]]),
            data.clienteId && data.clienteId !== 'cliente_avulso' && data.clienteId !== 'cliente_marina'
              ? currentPool.query("SELECT * FROM Clientes WHERE id = ? LIMIT 1", [data.clienteId]).catch(() => [[]])
              : Promise.resolve([[]])
          ]);
          boat = (boatRes[0] as any[])[0] || null;
          client = (clientRes[0] as any[])[0] || null;
        }

        const enrichedRes = {
          ...data,
          posicaoFila: savedMeta.posicaoFila,
          statusMarina: savedMeta.statusMarina,
          origem: savedMeta.origem,
          embarcacaoNome: boat?.nome || data.modeloAvulso || data.embarcacaoNome || 'Embarcação',
          embarcacaoVaga: boat?.vaga || data.embarcacaoVaga || null,
          embarcacaoTipo: boat?.tipo || data.tipoAvulso || 'lancha',
          clienteNome: client?.nome || data.nomeAvulso || data.clienteNome || 'Cliente',
          clienteTelefone: client?.telefone || data.telefoneAvulso || null
        };

        const socketAction =
          savedMeta.wasNew || action === 'create'
            ? 'new'
            : savedMeta.previousStatus !== 'confirmado' && enrichedRes.status === 'confirmado'
            ? 'checkin'
            : 'upsert';

        socketIo?.emit("marina_update", { action: socketAction, reservation: enrichedRes });
        void notifyReservationChangeForOperador({
          io: socketIo,
          action: socketAction,
          previous: existingRes,
          next: { ...enrichedRes, embarcacao: boat, cliente: client },
          actorUserId,
          actorName,
        }).catch(() => {});

        const isCommercialNotificationSkip =
          enrichedRes.origem === "comercial" || isInternalMexicanoEntity(enrichedRes.clienteId);
        if (
          !isCommercialNotificationSkip &&
          (savedMeta.wasNew || action === 'create') &&
          enrichedRes.status !== 'cancelado' &&
          enrichedRes.status !== 'confirmado'
        ) {
          void triggerSameDayReservationNotification({
            reserva: enrichedRes,
            client,
            boat,
            origin: extractRequestOrigin(req)
          }).catch((notifErr: any) => {
            console.error("[Admin Reserva Mesmo Dia] Erro ao enviar notificação imediata:", notifErr?.message || notifErr);
          });
        }

        return res.json({
          success: true,
          reservation: enrichedRes,
          fuelTransaction: syncedFuelResult.transaction,
          queuedForConference: syncedFuelResult.queuedForConference,
        });
      }
    } else if (type === "controles_som") {
      if (action === "upsert") {
        await upsertControleSom(data);
      }
    } else {
      return res.status(400).json({ error: `Unsupported table type: ${type}` });
    }

    res.json({ success: true });
  } catch (err: any) {
    console.error(`Error saving db item type=${type} action=${action}:`, err);
    res.status(err?.statusCode || 500).json({ error: true, message: err.message || "Failed to save record to remote database." });
  }
});

router.post("/bulk-save", requireAdminAuth, async (req, res) => {
  try {
    const { clients, boats, reservations } = req.body;
    await bulkSyncDatabase({ 
      clients: clients || [], 
      boats: boats || [], 
      reservations: reservations || [] 
    });
    res.json({ success: true, message: "Bulk database synchronization completed successfully." });
  } catch (err: any) {
    console.error("Failed bulk sync database route:", err);
    res.status(500).json({ error: true, message: err.message || "Bulk sync failure." });
  }
});

router.post("/standardize-cotas", requireAdminAuth, async (req, res) => {
  try {
    const currentPool = getDbPool();
    if (!currentPool) return res.status(503).json({ error: true, message: "Banco de dados indisponível." });
    await standardizeClientCotasInDatabase(currentPool);
    await reconcileBoatCotasWithMexicano(currentPool);
    res.json({ success: true, message: "Cotas padronizadas e reconciliadas com sucesso no banco de dados." });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao padronizar cotas." });
  }
});

router.post("/boats/:id/reorganize-cotas", requireAdminAuth, async (req, res) => {
  try {
    const currentPool = getDbPool();
    if (!currentPool) return res.status(503).json({ error: true, message: "Banco de dados indisponível." });
    const result = await reorganizeBoatCotasInDatabase(currentPool, req.params.id);
    const socketIo = (req.app?.locals?.io || io);
    socketIo?.emit("marina_update", { action: 'reorganize_cotas', boatId: req.params.id });
    res.json(result);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: true, message: err.message || "Erro ao reorganizar cotas da embarcação." });
  }
});

// ==========================================
// Logs (Auditing) Endpoints
// ==========================================
// /logs/action -> needs to also have /api/logs handled from main server
const logsRouter = Router();

logsRouter.post("/action", requireAdminAuth, async (req, res) => {
  const { operadorNome, acao, detalhes, embarcacaoId } = req.body;
  
  if (!acao) {
    return res.status(400).json({ error: "Missing required parameter: acao" });
  }

  try {
    await upsertRegistroAtividade({
      operadorNome,
      acao,
      detalhes,
      embarcacaoId,
      createdAt: new Date().toISOString()
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Error saving action log:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save action log." });
  }
});

// ==========================================
// Checklist Drafts Persistence Endpoints
// ==========================================

router.get("/checklist-drafts", requireAdminAuth, async (_req, res) => {
  try {
    const drafts = await listChecklistDraftsDb();
    res.json({ success: true, drafts });
  } catch (err: any) {
    console.error("Error listing checklist drafts:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao listar rascunhos de checklist." });
  }
});

router.get("/checklist-drafts/find", requireAdminAuth, async (req, res) => {
  try {
    const draft = await findChecklistDraftDb({
      draftKey: typeof req.query.draftKey === "string" ? req.query.draftKey : undefined,
      tipo: typeof req.query.tipo === "string" ? req.query.tipo : undefined,
      reservaId: typeof req.query.reservaId === "string" ? req.query.reservaId : undefined,
      embarcacaoId: typeof req.query.embarcacaoId === "string" ? req.query.embarcacaoId : undefined,
      selectedDate: typeof req.query.selectedDate === "string" ? req.query.selectedDate : undefined,
    });
    res.json({ success: true, draft });
  } catch (err: any) {
    console.error("Error finding checklist draft:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao buscar rascunho de checklist." });
  }
});

router.post("/checklist-drafts", requireAdminAuth, async (req, res) => {
  try {
    const draft = req.body?.draft || req.body;
    if (!draft || !draft.draftKey || !draft.tipo) {
      return res.status(400).json({ error: true, message: "draftKey e tipo são obrigatórios." });
    }
    const user = (req as any).user;
    await upsertChecklistDraftDb(draft, user?.nome || user?.username);
    res.json({ success: true });
  } catch (err: any) {
    console.error("Error saving checklist draft:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar rascunho de checklist." });
  }
});

router.delete("/checklist-drafts", requireAdminAuth, async (req, res) => {
  try {
    const source = (req.body && Object.keys(req.body).length > 0 ? req.body : req.query) as any;
    await deleteChecklistDraftDb({
      draftKey: typeof source.draftKey === "string" ? source.draftKey : undefined,
      tipo: typeof source.tipo === "string" ? source.tipo : undefined,
      reservaId: typeof source.reservaId === "string" ? source.reservaId : undefined,
      embarcacaoId: typeof source.embarcacaoId === "string" ? source.embarcacaoId : undefined,
      selectedDate: typeof source.selectedDate === "string" ? source.selectedDate : undefined,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Error deleting checklist draft:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao excluir rascunho de checklist." });
  }
});

router.post("/checklist-drafts/delete", requireAdminAuth, async (req, res) => {
  try {
    const source = (req.body && Object.keys(req.body).length > 0 ? req.body : req.query) as any;
    await deleteChecklistDraftDb({
      draftKey: typeof source.draftKey === "string" ? source.draftKey : undefined,
      tipo: typeof source.tipo === "string" ? source.tipo : undefined,
      reservaId: typeof source.reservaId === "string" ? source.reservaId : undefined,
      embarcacaoId: typeof source.embarcacaoId === "string" ? source.embarcacaoId : undefined,
      selectedDate: typeof source.selectedDate === "string" ? source.selectedDate : undefined,
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("Error deleting checklist draft:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao excluir rascunho de checklist." });
  }
});

export { router as dbRoutes, logsRouter };
