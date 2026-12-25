import { Router } from "express";
import {
  getPasseiosValeEmbarcacoes,
  getPasseiosValeEmbarcacaoById,
  upsertPasseiosValeEmbarcacao,
  deletePasseiosValeEmbarcacao,
  getPasseiosValeMarinheiros,
  upsertPasseiosValeMarinheiro,
  deletePasseiosValeMarinheiro,
  getPasseiosValeRotas,
  upsertPasseiosValeRota,
  deletePasseiosValeRota,
  getPasseiosValeAgendamentos,
  getPasseiosValeAgendamentoById,
  checkPasseiosValeConflict,
  upsertPasseiosValeAgendamento,
  deletePasseiosValeAgendamento,
  syncPasseiosValeToReserva,
  getDbPool,
  invalidateDbCache,
  listFaturasCombustivel,
  getPartnerFuelPrices,
} from "../server-db";
import { PASSEIOS_VALE_CLIENT_ID } from "../src/utils/constants";
import { requirePasseiosValeAuth, sensitiveLimiter, writeAuditLog } from "./middlewares";
import { notifyReservationChangeForOperador } from "../server-marina-notifications";

const router = Router();
router.use(requirePasseiosValeAuth);

function getActorInfo(req: any) {
  const user = req.user || {};
  return {
    actorUserId: String(user.id || user.username || ""),
    actorName: String(user.nome || user.username || "Passeios do Vale"),
    role: String(user.role || "passeios_vale"),
  };
}

// 1. Bootstrap (dados iniciais do painel Passeios do Vale)
router.get("/bootstrap", async (_req, res) => {
  try {
    const [embarcacoes, marinheiros, rotas, agendamentos] = await Promise.all([
      getPasseiosValeEmbarcacoes(true),
      getPasseiosValeMarinheiros(true),
      getPasseiosValeRotas(true),
      getPasseiosValeAgendamentos(),
    ]);
    res.json({ success: true, embarcacoes, marinheiros, rotas, agendamentos });
  } catch (err: any) {
    console.error("[PASSEIOS VALE BOOTSTRAP ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao carregar painel Passeios do Vale." });
  }
});

// 2. Embarcações configuráveis
router.get("/embarcacoes", async (_req, res) => {
  try {
    const embarcacoes = await getPasseiosValeEmbarcacoes(true);
    res.json({ success: true, embarcacoes });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao listar embarcações." });
  }
});

router.post("/embarcacoes", sensitiveLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome da embarcação é obrigatório." });
    }
    const embarcacao = await upsertPasseiosValeEmbarcacao(body);
    const actor = getActorInfo(req);
    req.app.locals.io?.emit("passeios_vale_update", { action: "embarcacao_upsert", embarcacao });
    writeAuditLog(actor.actorName, actor.role, "PASSEIOS_VALE_BOAT_SAVE", req.ip, `Embarcação: ${embarcacao?.nome}`);
    res.json({ success: true, embarcacao });
  } catch (err: any) {
    console.error("[PASSEIOS VALE BOAT SAVE ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar embarcação." });
  }
});

router.put("/embarcacoes/:id", sensitiveLimiter, async (req, res) => {
  try {
    const body = { ...(req.body || {}), id: req.params.id };
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome da embarcação é obrigatório." });
    }
    const embarcacao = await upsertPasseiosValeEmbarcacao(body);
    const actor = getActorInfo(req);
    req.app.locals.io?.emit("passeios_vale_update", { action: "embarcacao_upsert", embarcacao });
    writeAuditLog(actor.actorName, actor.role, "PASSEIOS_VALE_BOAT_UPDATE", req.ip, `Embarcação: ${embarcacao?.nome}`);
    res.json({ success: true, embarcacao });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao atualizar embarcação." });
  }
});

router.delete("/embarcacoes/:id", sensitiveLimiter, async (req, res) => {
  try {
    const result = await deletePasseiosValeEmbarcacao(req.params.id);
    const actor = getActorInfo(req);
    req.app.locals.io?.emit("passeios_vale_update", { action: "embarcacao_delete", id: req.params.id });
    writeAuditLog(actor.actorName, actor.role, "PASSEIOS_VALE_BOAT_DELETE", req.ip, `ID: ${req.params.id}`);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao remover embarcação." });
  }
});

// 3. Marinheiros
router.get("/marinheiros", async (_req, res) => {
  try {
    const marinheiros = await getPasseiosValeMarinheiros(true);
    res.json({ success: true, marinheiros });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao listar marinheiros." });
  }
});

router.post("/marinheiros", sensitiveLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome do marinheiro é obrigatório." });
    }
    const marinheiro = await upsertPasseiosValeMarinheiro(body);
    req.app.locals.io?.emit("passeios_vale_update", { action: "marinheiro_upsert", marinheiro });
    res.json({ success: true, marinheiro });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar marinheiro." });
  }
});

router.put("/marinheiros/:id", sensitiveLimiter, async (req, res) => {
  try {
    const body = { ...(req.body || {}), id: req.params.id };
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome do marinheiro é obrigatório." });
    }
    const marinheiro = await upsertPasseiosValeMarinheiro(body);
    req.app.locals.io?.emit("passeios_vale_update", { action: "marinheiro_upsert", marinheiro });
    res.json({ success: true, marinheiro });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao atualizar marinheiro." });
  }
});

router.delete("/marinheiros/:id", sensitiveLimiter, async (req, res) => {
  try {
    await deletePasseiosValeMarinheiro(req.params.id);
    req.app.locals.io?.emit("passeios_vale_update", { action: "marinheiro_delete", id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao remover marinheiro." });
  }
});

// 4. Rotas
router.get("/rotas", async (_req, res) => {
  try {
    const rotas = await getPasseiosValeRotas(true);
    res.json({ success: true, rotas });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao listar rotas." });
  }
});

router.post("/rotas", sensitiveLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome da rota é obrigatório." });
    }
    const rota = await upsertPasseiosValeRota(body);
    req.app.locals.io?.emit("passeios_vale_update", { action: "rota_upsert", rota });
    res.json({ success: true, rota });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar rota." });
  }
});

router.put("/rotas/:id", sensitiveLimiter, async (req, res) => {
  try {
    const body = { ...(req.body || {}), id: req.params.id };
    if (!String(body.nome || "").trim()) {
      return res.status(400).json({ error: true, message: "O nome da rota é obrigatório." });
    }
    const rota = await upsertPasseiosValeRota(body);
    req.app.locals.io?.emit("passeios_vale_update", { action: "rota_upsert", rota });
    res.json({ success: true, rota });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao atualizar rota." });
  }
});

router.delete("/rotas/:id", sensitiveLimiter, async (req, res) => {
  try {
    await deletePasseiosValeRota(req.params.id);
    req.app.locals.io?.emit("passeios_vale_update", { action: "rota_delete", id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao remover rota." });
  }
});

// 5. Agendamentos de Passeios
router.get("/agendamentos", async (req, res) => {
  try {
    const { embarcacaoId, marinheiroId, dataInicio, dataFim, status, search } = req.query;
    const agendamentos = await getPasseiosValeAgendamentos({
      embarcacaoId: typeof embarcacaoId === "string" ? embarcacaoId : undefined,
      marinheiroId: typeof marinheiroId === "string" ? marinheiroId : undefined,
      dataInicio: typeof dataInicio === "string" ? dataInicio : undefined,
      dataFim: typeof dataFim === "string" ? dataFim : undefined,
      status: typeof status === "string" ? status : undefined,
      search: typeof search === "string" ? search : undefined,
    });
    res.json({ success: true, agendamentos });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Erro ao listar agendamentos." });
  }
});

router.post("/agendamentos", sensitiveLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const { embarcacaoId, data, horaInicio, horaFim, clienteNome } = body;

    if (!embarcacaoId || !data || !horaInicio || !horaFim || !String(clienteNome || "").trim()) {
      return res.status(400).json({
        error: true,
        message: "Embarcação, data, horário de início/fim e nome do cliente são obrigatórios.",
      });
    }

    if (horaFim <= horaInicio) {
      return res.status(400).json({
        error: true,
        message: "O horário de término deve ser posterior ao horário de início.",
      });
    }

    const boat = await getPasseiosValeEmbarcacaoById(embarcacaoId);
    if (!boat) {
      return res.status(404).json({ error: true, message: "Embarcação não encontrada." });
    }

    if (body.status !== "cancelado") {
      const conflict = await checkPasseiosValeConflict(embarcacaoId, data, horaInicio, horaFim);
      if (conflict) {
        return res.status(409).json({
          error: true,
          message: `Conflito de horário: ${boat.nome} já possui passeio de ${conflict.horaInicio} às ${conflict.horaFim} (${conflict.clienteNome}).`,
        });
      }
    }

    const actor = getActorInfo(req);
    const saved = await upsertPasseiosValeAgendamento({
      ...body,
      embarcacaoNome: boat.nome,
      embarcacaoTipo: boat.tipo,
      criadoPor: actor.actorName,
      atualizadoPor: actor.actorName,
    });

    const syncedReserva = await syncPasseiosValeToReserva(saved, boat);
    const finalAgendamento = await getPasseiosValeAgendamentoById(saved.id);

    req.app.locals.io?.emit("passeios_vale_update", { action: "new", agendamento: finalAgendamento });
    if (syncedReserva) {
      req.app.locals.io?.emit("marina_update", { action: "new", reservation: syncedReserva });
      void notifyReservationChangeForOperador({
        io: req.app.locals.io,
        action: "new",
        previous: null,
        next: syncedReserva,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
      }).catch(() => {});
    }

    writeAuditLog(
      actor.actorName,
      actor.role,
      "PASSEIOS_VALE_AGENDAMENTO_CREATE",
      req.ip,
      `${boat.nome} em ${data} (${horaInicio}-${horaFim}) - ${clienteNome}`
    );

    res.json({ success: true, agendamento: finalAgendamento, reservation: syncedReserva });
  } catch (err: any) {
    console.error("[PASSEIOS VALE AGENDAMENTO POST ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao criar agendamento." });
  }
});

router.put("/agendamentos/:id", sensitiveLimiter, async (req, res) => {
  try {
    const existing = await getPasseiosValeAgendamentoById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Agendamento não encontrado." });
    }

    const body = req.body || {};
    const embarcacaoId = body.embarcacaoId || existing.embarcacaoId;
    const data = body.data || existing.data;
    const horaInicio = body.horaInicio || existing.horaInicio;
    const horaFim = body.horaFim || existing.horaFim;
    const nextStatus = body.status || existing.status;

    if (horaFim <= horaInicio) {
      return res.status(400).json({
        error: true,
        message: "O horário de término deve ser posterior ao horário de início.",
      });
    }

    const boat = await getPasseiosValeEmbarcacaoById(embarcacaoId);
    if (!boat) {
      return res.status(404).json({ error: true, message: "Embarcação não encontrada." });
    }

    if (nextStatus !== "cancelado") {
      const conflict = await checkPasseiosValeConflict(embarcacaoId, data, horaInicio, horaFim, existing.id);
      if (conflict) {
        return res.status(409).json({
          error: true,
          message: `Conflito de horário: ${boat.nome} já possui passeio de ${conflict.horaInicio} às ${conflict.horaFim} (${conflict.clienteNome}).`,
        });
      }
    }

    const pool = getDbPool();
    let prevReserva: any = null;
    if (pool && existing.reservaMarinaId) {
      const [rRows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [existing.reservaMarinaId]);
      prevReserva = (rRows as any[])[0] || null;
    }

    const actor = getActorInfo(req);
    const saved = await upsertPasseiosValeAgendamento({
      ...existing,
      ...body,
      id: existing.id,
      embarcacaoId: boat.id,
      embarcacaoNome: boat.nome,
      embarcacaoTipo: boat.tipo,
      atualizadoPor: actor.actorName,
    });

    const syncedReserva = await syncPasseiosValeToReserva(saved, boat);
    const finalAgendamento = await getPasseiosValeAgendamentoById(saved.id);

    req.app.locals.io?.emit("passeios_vale_update", { action: "upsert", agendamento: finalAgendamento });
    if (syncedReserva) {
      req.app.locals.io?.emit("marina_update", { action: "upsert", reservation: syncedReserva });
      void notifyReservationChangeForOperador({
        io: req.app.locals.io,
        action: nextStatus === "cancelado" ? "cancel" : "upsert",
        previous: prevReserva,
        next: syncedReserva,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
      }).catch(() => {});
    } else if (existing.reservaMarinaId) {
      req.app.locals.io?.emit("marina_update", { action: "cancel", reservation: { id: existing.reservaMarinaId, status: "cancelado" } });
    }

    writeAuditLog(
      actor.actorName,
      actor.role,
      "PASSEIOS_VALE_AGENDAMENTO_UPDATE",
      req.ip,
      `${boat.nome} em ${data} (${horaInicio}-${horaFim}) - status: ${nextStatus}`
    );

    res.json({ success: true, agendamento: finalAgendamento, reservation: syncedReserva });
  } catch (err: any) {
    console.error("[PASSEIOS VALE AGENDAMENTO PUT ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao atualizar agendamento." });
  }
});

router.patch("/agendamentos/:id/status", sensitiveLimiter, async (req, res) => {
  try {
    const existing = await getPasseiosValeAgendamentoById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Agendamento não encontrado." });
    }

    const nextStatus = String(req.body?.status || "").trim();
    const validStatuses = ["agendado", "confirmado", "em_navegacao", "concluido", "cancelado"];
    if (!validStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: true, message: "Status inválido." });
    }

    const boat = await getPasseiosValeEmbarcacaoById(existing.embarcacaoId);
    const pool = getDbPool();
    let prevReserva: any = null;
    if (pool && existing.reservaMarinaId) {
      const [rRows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [existing.reservaMarinaId]);
      prevReserva = (rRows as any[])[0] || null;
    }

    const actor = getActorInfo(req);
    const saved = await upsertPasseiosValeAgendamento({
      ...existing,
      status: nextStatus,
      atualizadoPor: actor.actorName,
    });

    const syncedReserva = boat ? await syncPasseiosValeToReserva(saved, boat) : null;
    const finalAgendamento = await getPasseiosValeAgendamentoById(saved.id);

    req.app.locals.io?.emit("passeios_vale_update", { action: "status", agendamento: finalAgendamento });
    if (syncedReserva) {
      const socketAction = nextStatus === "cancelado" ? "cancel" : "upsert";
      req.app.locals.io?.emit("marina_update", { action: socketAction, reservation: syncedReserva });
      void notifyReservationChangeForOperador({
        io: req.app.locals.io,
        action: socketAction,
        previous: prevReserva,
        next: syncedReserva,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
      }).catch(() => {});
    }

    writeAuditLog(
      actor.actorName,
      actor.role,
      "PASSEIOS_VALE_STATUS_CHANGE",
      req.ip,
      `${existing.embarcacaoNome} (${existing.data}) -> ${nextStatus}`
    );

    res.json({ success: true, agendamento: finalAgendamento, reservation: syncedReserva });
  } catch (err: any) {
    console.error("[PASSEIOS VALE STATUS PATCH ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao alterar status." });
  }
});

router.delete("/agendamentos/:id", sensitiveLimiter, async (req, res) => {
  try {
    const existing = await getPasseiosValeAgendamentoById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Agendamento não encontrado." });
    }

    const actor = getActorInfo(req);
    const pool = getDbPool();
    let prevReserva: any = null;
    if (pool && existing.reservaMarinaId) {
      const [rRows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [existing.reservaMarinaId]);
      prevReserva = (rRows as any[])[0] || null;
      await pool.query("DELETE FROM Reservas WHERE id = ?", [existing.reservaMarinaId]);
      invalidateDbCache();
    }

    await deletePasseiosValeAgendamento(existing.id);

    req.app.locals.io?.emit("passeios_vale_update", { action: "delete", id: existing.id });
    if (existing.reservaMarinaId) {
      req.app.locals.io?.emit("marina_update", { action: "delete", reservation: { id: existing.reservaMarinaId } });
      if (prevReserva) {
        void notifyReservationChangeForOperador({
          io: req.app.locals.io,
          action: "delete",
          previous: prevReserva,
          next: prevReserva,
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
        }).catch(() => {});
      }
    }

    writeAuditLog(
      actor.actorName,
      actor.role,
      "PASSEIOS_VALE_AGENDAMENTO_DELETE",
      req.ip,
      `Excluiu passeio ${existing.embarcacaoNome} em ${existing.data}`
    );

    res.json({ success: true });
  } catch (err: any) {
    console.error("[PASSEIOS VALE AGENDAMENTO DELETE ERROR]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao excluir agendamento." });
  }
});

// 6. Combustível & Faturas da Passeios do Vale (somente leitura para o parceiro)
router.get("/combustivel", async (_req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const [embarcacoes, prices, faturas, [txRows]] = await Promise.all([
      getPasseiosValeEmbarcacoes(true),
      getPartnerFuelPrices(),
      listFaturasCombustivel({ parceiro: "passeios_vale", includeTransacoes: true }),
      pool.query(
        `SELECT * FROM TransacoesFinanceiras
         WHERE status != 'cancelado'
           AND (categoria IN ('combustivel', 'Combustível', 'Abastecimento Marina') OR LOWER(descricao) LIKE '%abastecimento%')
           AND (
             clienteId = ?
             OR metodoPagamento = 'fatura_passeios_vale'
             OR embarcacaoId LIKE 'pv_boat_%'
             OR CAST(COALESCE(metadata, '') AS CHAR) LIKE '%passeios_vale%'
           )
         ORDER BY COALESCE(NULLIF(dataEmissao, ''), dataVencimento) DESC, createdAt DESC`,
        [PASSEIOS_VALE_CLIENT_ID]
      ) as any,
    ]);

    const boatMap = new Map<string, string>();
    for (const b of embarcacoes || []) {
      boatMap.set(String(b.id), b.nome);
    }

    const abastecimentos = (txRows || []).map((row: any) => {
      let meta: any = row.metadata;
      if (typeof meta === "string") {
        try { meta = JSON.parse(meta); } catch { meta = {}; }
      }
      if (!meta || typeof meta !== "object") meta = {};
      const litros = Number(meta.litros || 0);
      const valor = Number(row.valor || 0);
      return {
        id: row.id,
        data: row.dataEmissao || meta.dataAbastecimento || row.dataVencimento || row.createdAt?.slice(0, 10),
        dataVencimento: row.dataVencimento,
        dataPagamento: row.dataPagamento,
        embarcacaoId: row.embarcacaoId,
        embarcacaoNome: boatMap.get(String(row.embarcacaoId || "")) || "Passeios do Vale",
        litros,
        precoPorLitro: Number(meta.precoPorLitro || (litros > 0 ? valor / litros : prices.passeios_vale)),
        valor,
        status: row.status,
        observacao: meta.observacao || "",
        operador: row.operador || "",
        faturaId: meta.faturaId || null,
        faturaNumero: meta.faturaNumero || null,
        faturaStatus: meta.faturaStatus || null,
        comprovanteUrl: row.comprovante || null,
        descricao: row.descricao || "",
      };
    });

    let totalLitros = 0;
    let totalAberto = 0;
    let totalPago = 0;
    let litrosAberto = 0;
    let litrosPago = 0;

    for (const a of abastecimentos) {
      totalLitros += a.litros;
      const isPaid = ["pago", "realizado"].includes(String(a.status || "").toLowerCase());
      if (isPaid) {
        totalPago += a.valor;
        litrosPago += a.litros;
      } else {
        totalAberto += a.valor;
        litrosAberto += a.litros;
      }
    }

    return res.json({
      success: true,
      precoPadraoLitro: prices.passeios_vale,
      embarcacoes: embarcacoes || [],
      abastecimentos,
      faturas: faturas || [],
      resumo: {
        totalLitros: Math.round(totalLitros * 100) / 100,
        litrosAberto: Math.round(litrosAberto * 100) / 100,
        litrosPago: Math.round(litrosPago * 100) / 100,
        totalAberto: Math.round(totalAberto * 100) / 100,
        totalPago: Math.round(totalPago * 100) / 100,
        qtdRegistros: abastecimentos.length,
        qtdFaturasAbertas: (faturas || []).filter((f: any) => f.status === "aberta").length,
      },
    });
  } catch (err: any) {
    console.error("[PASSEIOS VALE COMBUSTIVEL ERROR]", err);
    return res.status(500).json({ error: true, message: err.message || "Erro ao carregar abastecimentos." });
  }
});

export default router;
