import { Router } from "express";
import { getDbPool, pullDatabase, upsertReservation, deleteReservation, parseReservationRow, invalidateDbCache, syncReservaToPasseiosVale, isTransientDbNetworkError } from "../server-db";
import { requireAdminAuth, requireMarinaManagerOrAdminAuth, requireMarinaStaffOrAdminAuth, writeAuditLog } from "./middlewares";
import {
  getVapidKeys,
  saveStaffPushSubscription,
  removeStaffPushSubscription,
  sendPushToStaffRoles
} from "../server-push";
import {
  getTodayBrasilia,
  notifyReservationChangeForOperador,
  listTodayOperadorNotifications,
  markOperadorNotificationsRead
} from "../server-marina-notifications";
import {
  getTodayBrasiliaStr,
  getBoatFinancialBlockInfo,
  buildAllBoatsFinancialBlocksMap,
  type BoatFinancialBlockInfo
} from "../src/utils/financeOverdue";

const router = Router();

export const LAUNCH_MARINA_STATES = new Set([
  "descida",
  "pier",
  "no_pier",
  "preparando",
  "pronta",
  "saida",
  "navegando",
  "na_agua"
]);

async function fetchOpenReceitaTransactions(pool: any) {
  const [rows] = await pool.query(
    `SELECT id, tipo, categoria, valor, valorPago, valorSaldo, dataVencimento, status, descricao,
            clienteId, embarcacaoId, empresa, origem_empresa,
            planoContasId, grupoParcelamentoId, asaasRepasseDestinoId, metadata
     FROM TransacoesFinanceiras
     WHERE tipo = 'receita'
       AND LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')`
  );
  return (rows as any[]) || [];
}

export async function checkMarinaBoatBlock(
  pool: any,
  embarcacaoId?: string | null,
  clienteId?: string | null
): Promise<BoatFinancialBlockInfo | null> {
  if (!embarcacaoId || embarcacaoId === "embarcacao_avulsa") return null;
  const normClient = String(clienteId || "").toLowerCase().trim();
  if (
    normClient === "cli_112" ||
    normClient === "cliente_passeios_vale" ||
    normClient === "mexicano" ||
    normClient.startsWith("mexicano_")
  ) {
    return null;
  }
  const dbData = await pullDatabase();
  const openTxs = await fetchOpenReceitaTransactions(pool);
  const boat = (dbData.boats || []).find((b: any) => String(b.id) === String(embarcacaoId));
  if (!boat) return null;
  const hasSpecificClient = Boolean(
    clienteId && clienteId !== "cliente_avulso" && clienteId !== "cliente_marina"
  );
  const info = getBoatFinancialBlockInfo({
    boat,
    clienteId: hasSpecificClient ? clienteId : undefined,
    clients: dbData.clients || [],
    boats: dbData.boats || [],
    transacoes: openTxs,
    todayStr: getTodayBrasiliaStr(),
  });
  if (!info.blocked || (!hasSpecificClient && !info.isBoatWideBlock)) {
    return null;
  }
  return info;
}

function sanitizeBlockEntryForStaff(entry: any) {
  return {
    blocked: Boolean(entry?.blocked),
    isBoatWideBlock: Boolean(entry?.isBoatWideBlock),
    blockedOwnerIds: Array.isArray(entry?.blockedOwnerIds) ? entry.blockedOwnerIds : [],
    totalVencido: 0,
    qtdTitulosVencidos: 0,
    oldestDueDate: null,
    needsBoatAttribution: false,
    titulos: [],
    motivo: "Cliente bloqueado.",
  };
}

function sanitizeBloqueiosPayloadForStaff(payload: any) {
  const byBoatId: Record<string, any> = {};
  const byBoatClient: Record<string, any> = {};

  for (const [k, v] of Object.entries(payload?.byBoatId || {})) {
    byBoatId[k] = sanitizeBlockEntryForStaff(v);
  }
  for (const [k, v] of Object.entries(payload?.byBoatClient || {})) {
    byBoatClient[k] = sanitizeBlockEntryForStaff(v);
  }

  return {
    ...payload,
    byBoatId,
    byBoatClient,
  };
}

async function getBoatAndClientById(pool: any, embarcacaoId?: string, clienteId?: string) {
  const [boatRes, clientRes] = await Promise.all([
    embarcacaoId && embarcacaoId !== "embarcacao_avulsa"
      ? pool.query("SELECT * FROM Embarcacoes WHERE id = ? LIMIT 1", [embarcacaoId])
      : Promise.resolve([[]]),
    clienteId && clienteId !== "cliente_avulso" && clienteId !== "cliente_marina"
      ? pool.query("SELECT * FROM Clientes WHERE id = ? LIMIT 1", [clienteId])
      : Promise.resolve([[]])
  ]);
  return {
    boat: (boatRes[0] as any[])[0] || null,
    client: (clientRes[0] as any[])[0] || null
  };
}

const BLOQUEIOS_CACHE_TTL_MS = 15_000;
let bloqueiosCache: { payload: any; timestamp: number } | null = null;
let inFlightBloqueiosPromise: Promise<any> | null = null;
let lastBloqueiosErrorLogAt = 0;

// 0. Bloqueios financeiros por embarcação e dono vinculado
router.get("/bloqueios-financeiros", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const forceRefresh = req.query.forceRefresh === "true" || req.query.forceRefresh === "1";
    const userRole = String((req as any).user?.role || "").toLowerCase().trim();
    const stripFinancialDetails = userRole !== "admin" && userRole !== "financeiro";

    if (!forceRefresh && bloqueiosCache && Date.now() - bloqueiosCache.timestamp < BLOQUEIOS_CACHE_TTL_MS) {
      return res.json(stripFinancialDetails ? sanitizeBloqueiosPayloadForStaff(bloqueiosCache.payload) : bloqueiosCache.payload);
    }

    const computeBloqueiosPayload = async () => {
      const dbData = await pullDatabase();
      const openTxs = await fetchOpenReceitaTransactions(pool);
      const todayStr = getTodayBrasiliaStr();
      const { byBoatId, byBoatClient } = buildAllBoatsFinancialBlocksMap({
        boats: dbData.boats || [],
        clients: dbData.clients || [],
        transacoes: openTxs,
        todayStr,
      });
      const payload = {
        generatedAt: new Date().toISOString(),
        todayStr,
        byBoatId,
        byBoatClient,
      };
      bloqueiosCache = { payload, timestamp: Date.now() };
      return payload;
    };

    if (forceRefresh) {
      inFlightBloqueiosPromise = null;
    }

    if (!inFlightBloqueiosPromise) {
      inFlightBloqueiosPromise = computeBloqueiosPayload().finally(() => {
        inFlightBloqueiosPromise = null;
      });
    }

    const payload = await inFlightBloqueiosPromise;
    res.json(stripFinancialDetails ? sanitizeBloqueiosPayloadForStaff(payload) : payload);
  } catch (err: any) {
    if (isTransientDbNetworkError(err)) {
      const now = Date.now();
      if (now - lastBloqueiosErrorLogAt > 30_000) {
        lastBloqueiosErrorLogAt = now;
        console.warn(`[MARINA BLOQUEIOS FINANCEIROS] Banco inacessível (${err.code || err.message}).`);
      }
      if (bloqueiosCache?.payload) {
        const userRole = String((req as any).user?.role || "").toLowerCase().trim();
        const stripFinancialDetails = userRole !== "admin" && userRole !== "financeiro";
        const basePayload = stripFinancialDetails ? sanitizeBloqueiosPayloadForStaff(bloqueiosCache.payload) : bloqueiosCache.payload;
        return res.json({ ...basePayload, stale: true });
      }
      return res.status(503).json({
        error: true,
        transient: true,
        code: err.code || "DB_UNREACHABLE",
        message: "Banco de dados temporariamente inacessível. Verifique a conexão com a internet/VPS.",
      });
    }
    console.error("[MARINA BLOQUEIOS FINANCEIROS ERROR]", err?.message || err);
    res.status(500).json({ error: true, message: "Erro ao verificar bloqueios financeiros das embarcações." });
  }
});

// 1. Listar Agendamentos da Marina
router.get("/agendamentos", requireAdminAuth, async (req, res) => {
  try {
    const { dataInicio, dataFim, status, origem, search } = req.query;
    const dbData = await pullDatabase();

    let list = dbData.reservations || [];

    // Filtro por origem (marina, avulso, cota ou todas)
    if (origem && origem !== "todas") {
      list = list.filter((r: any) => {
        if (origem === "cota") return !r.origem || r.origem === "cota";
        return r.origem === origem;
      });
    }

    // Filtro por status
    if (status && status !== "todos") {
      list = list.filter((r: any) => r.status === status);
    }

    // Filtro por intervalo de datas
    if (dataInicio && typeof dataInicio === "string") {
      list = list.filter((r: any) => r.data >= dataInicio);
    }
    if (dataFim && typeof dataFim === "string") {
      list = list.filter((r: any) => r.data <= dataFim);
    }

    // Filtro de busca textual
    if (search && typeof search === "string" && search.trim()) {
      const term = search.toLowerCase().trim();
      list = list.filter((r: any) => {
        const boat = dbData.boats.find((b: any) => b.id === r.embarcacaoId);
        const client = dbData.clients.find((c: any) => c.id === r.clienteId);
        const boatName = (boat?.nome || r.modeloAvulso || "").toLowerCase();
        const clientName = (client?.nome || r.nomeAvulso || "").toLowerCase();
        const vaga = (boat?.vaga || "").toLowerCase();
        return boatName.includes(term) || clientName.includes(term) || vaga.includes(term);
      });
    }

    // Enriquecer dados dos agendamentos
    const enriched = list.map((r: any) => {
      const boat = dbData.boats.find((b: any) => b.id === r.embarcacaoId);
      const client = dbData.clients.find((c: any) => c.id === r.clienteId);
      return {
        ...r,
        embarcacaoNome: boat?.nome || r.modeloAvulso || "Embarcação Avulsa",
        embarcacaoVaga: boat?.vaga || null,
        embarcacaoTipo: boat?.tipo || r.tipoAvulso || "lancha",
        clienteNome: client?.nome || r.nomeAvulso || "Visitante Avulso",
        clienteTelefone: client?.telefone || r.telefoneAvulso || null,
        clienteStatusFinanceiro: client?.statusFinanceiro || null
      };
    });

    res.json(enriched);
  } catch (err: any) {
    console.error("[MARINA AGENDAMENTOS GET ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao buscar agendamentos da marina." });
  }
});

// 2. Criar Agendamento da Marina / Avulso
router.post("/agendamentos", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const {
      embarcacaoId,
      clienteId,
      data,
      periodo = "dia_inteiro",
      previsaoSaida,
      previsaoChegada,
      origem = "marina",
      nomeAvulso,
      telefoneAvulso,
      modeloAvulso,
      tipoAvulso = "lancha",
      combustivelInicial,
      litrosAbastecerPrevio,
      marinheiroPiloto,
      destino,
      pessoasABordo,
      acessoriosSolicitados,
      observacoesDescida,
      observacoes
    } = req.body;

    if (!data) {
      return res.status(400).json({ error: true, message: "A data do agendamento é obrigatória." });
    }

    const isAvulso = origem === "avulso";
    if (isAvulso) {
      if (!nomeAvulso || !modeloAvulso) {
        return res.status(400).json({ error: true, message: "Nome do cliente e modelo da embarcação são obrigatórios para agendamentos avulsos." });
      }
    } else {
      if (!embarcacaoId) {
        return res.status(400).json({ error: true, message: "Selecione uma embarcação cadastrada da marina." });
      }
    }

    // Calcula próxima posição na fila para a data
    const [maxRows] = await pool.query(
      "SELECT MAX(posicaoFila) as maxPos FROM Reservas WHERE data = ? AND status != 'cancelado'",
      [data]
    );
    const nextPos = ((maxRows as any[])[0]?.maxPos || 0) + 1;

    const id = `res_marina_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const finalEmbarcacaoId = isAvulso ? "embarcacao_avulsa" : embarcacaoId;
    const finalClienteId = isAvulso ? "cliente_avulso" : (clienteId || "cliente_marina");

    const newRes: any = {
      id,
      embarcacaoId: finalEmbarcacaoId,
      clienteId: finalClienteId,
      data,
      periodo,
      previsaoSaida: previsaoSaida || null,
      previsaoChegada: previsaoChegada || null,
      status: "agendado",
      statusMarina: "agendado",
      origem,
      nomeAvulso: isAvulso ? nomeAvulso : null,
      telefoneAvulso: isAvulso ? telefoneAvulso : null,
      modeloAvulso: isAvulso ? modeloAvulso : null,
      tipoAvulso: isAvulso ? tipoAvulso : null,
      posicaoFila: nextPos,
      combustivelInicial: combustivelInicial || null,
      litrosAbastecerPrevio: litrosAbastecerPrevio || null,
      marinheiroPiloto: marinheiroPiloto || null,
      destino: destino || null,
      pessoasABordo: pessoasABordo || null,
      acessoriosSolicitados: acessoriosSolicitados || null,
      observacoesDescida: observacoesDescida || null,
      observacoes: observacoes || null,
      createdAt: new Date().toISOString()
    };

    await upsertReservation(newRes);

    const { boat, client } = await getBoatAndClientById(pool, finalEmbarcacaoId, finalClienteId);

    const enrichedRes = {
      ...newRes,
      embarcacaoNome: boat?.nome || newRes.modeloAvulso || "Embarcação Avulsa",
      embarcacaoVaga: boat?.vaga || null,
      embarcacaoTipo: boat?.tipo || newRes.tipoAvulso || "lancha",
      clienteNome: client?.nome || newRes.nomeAvulso || "Visitante Avulso"
    };

    req.app.locals.io?.emit("marina_update", { action: "new", reservation: enrichedRes });
    writeAuditLog((req as any).user?.nome || "Admin", "admin", "CREATE_MARINA_AGENDAMENTO", req.ip, `Agendamento Marina: ${data} - ${enrichedRes.embarcacaoNome}`);
    const actorUser = (req as any).user;
    void notifyReservationChangeForOperador({
      io: req.app.locals.io,
      action: "new",
      previous: null,
      next: enrichedRes,
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
    }).catch(() => {});

    res.json({ success: true, reservation: enrichedRes });
  } catch (err: any) {
    console.error("[MARINA AGENDAMENTOS POST ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao criar agendamento da marina." });
  }
});

// 3. Atualizar Agendamento / Plano de Navegação
router.put("/agendamentos/:id", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const { id } = req.params;
    const [rows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [id]);
    const existing = (rows as any[])[0];
    if (!existing) {
      return res.status(404).json({ error: true, message: "Agendamento não encontrado." });
    }

    const parsedExisting = parseReservationRow(existing);
    const userRole = String((req as any).user?.role || "").toLowerCase().trim();
    const isMarinaOrAvulso =
      parsedExisting.origem === "marina" ||
      parsedExisting.origem === "avulso" ||
      String(id).startsWith("res_fila_") ||
      String(id).startsWith("res_marina_");
    const canChangeIdentity = userRole === "admin" || isMarinaOrAvulso;

    const {
      data,
      origem,
      embarcacaoId,
      clienteId,
      previsaoSaida,
      previsaoChegada,
      nomeAvulso,
      telefoneAvulso,
      modeloAvulso,
      tipoAvulso,
      combustivelInicial,
      litrosAbastecerPrevio,
      marinheiroPiloto,
      destino,
      pessoasABordo,
      acessoriosSolicitados,
      observacoesDescida,
      observacoes,
      observações,
      status
    } = req.body;

    const hasObsUpdate =
      observacoes !== undefined ||
      observacoesDescida !== undefined ||
      observações !== undefined;
    const nextObs = hasObsUpdate
      ? (observacoes !== undefined
          ? observacoes
          : observações !== undefined
          ? observações
          : observacoesDescida) || null
      : parsedExisting.observacoes || null;

    const validStatuses = ["agendado", "confirmado", "cancelado"];
    const resolvedStatus =
      typeof status === "string" && validStatuses.includes(status)
        ? status
        : parsedExisting.status;

    const resolvedOrigem =
      canChangeIdentity && (origem === "marina" || origem === "avulso")
        ? origem
        : parsedExisting.origem;

    let resolvedEmbarcacaoId = parsedExisting.embarcacaoId;
    let resolvedClienteId = parsedExisting.clienteId;
    let resolvedNomeAvulso = parsedExisting.nomeAvulso ?? null;
    let resolvedTelefoneAvulso = parsedExisting.telefoneAvulso ?? null;
    let resolvedModeloAvulso = parsedExisting.modeloAvulso ?? null;
    let resolvedTipoAvulso = parsedExisting.tipoAvulso ?? null;

    if (canChangeIdentity) {
      if (resolvedOrigem === "avulso") {
        const nextNome = nomeAvulso !== undefined ? String(nomeAvulso || "").trim() : String(resolvedNomeAvulso || "").trim();
        const nextModelo = modeloAvulso !== undefined ? String(modeloAvulso || "").trim() : String(resolvedModeloAvulso || "").trim();
        if (!nextNome || !nextModelo) {
          return res.status(400).json({ error: true, message: "Nome do cliente e modelo da embarcação são obrigatórios para visitantes avulsos." });
        }
        resolvedEmbarcacaoId = "embarcacao_avulsa";
        resolvedClienteId = "cliente_avulso";
        resolvedNomeAvulso = nextNome;
        resolvedTelefoneAvulso = telefoneAvulso !== undefined ? (telefoneAvulso ? String(telefoneAvulso).trim() : null) : resolvedTelefoneAvulso;
        resolvedModeloAvulso = nextModelo;
        resolvedTipoAvulso = tipoAvulso !== undefined ? (tipoAvulso || "lancha") : (resolvedTipoAvulso || "lancha");
      } else {
        const nextBoatId = embarcacaoId !== undefined ? String(embarcacaoId || "").trim() : resolvedEmbarcacaoId;
        if (!nextBoatId || nextBoatId === "embarcacao_avulsa") {
          return res.status(400).json({ error: true, message: "Selecione uma embarcação cadastrada da marina." });
        }
        resolvedEmbarcacaoId = nextBoatId;
        resolvedClienteId =
          clienteId !== undefined
            ? (clienteId ? String(clienteId).trim() : "cliente_marina")
            : (resolvedClienteId === "cliente_avulso" ? "cliente_marina" : resolvedClienteId);
        resolvedNomeAvulso = null;
        resolvedTelefoneAvulso = null;
        resolvedModeloAvulso = null;
        resolvedTipoAvulso = tipoAvulso !== undefined ? tipoAvulso : null;
      }
    }

    const resolvedData =
      canChangeIdentity && typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)
        ? data
        : parsedExisting.data;

    const resolvedPessoasABordo =
      pessoasABordo !== undefined
        ? (pessoasABordo !== null && pessoasABordo !== "" && !Number.isNaN(Number(pessoasABordo))
            ? Number(pessoasABordo)
            : null)
        : parsedExisting.pessoasABordo ?? null;

    const updatedRes: any = {
      ...parsedExisting,
      data: resolvedData,
      origem: resolvedOrigem,
      embarcacaoId: resolvedEmbarcacaoId,
      clienteId: resolvedClienteId,
      previsaoSaida: previsaoSaida !== undefined ? (previsaoSaida || null) : parsedExisting.previsaoSaida,
      previsaoChegada: previsaoChegada !== undefined ? (previsaoChegada || null) : parsedExisting.previsaoChegada,
      nomeAvulso: resolvedNomeAvulso,
      telefoneAvulso: resolvedTelefoneAvulso,
      modeloAvulso: resolvedModeloAvulso,
      tipoAvulso: resolvedTipoAvulso,
      combustivelInicial: combustivelInicial !== undefined ? (combustivelInicial || null) : parsedExisting.combustivelInicial,
      litrosAbastecerPrevio: litrosAbastecerPrevio !== undefined ? (litrosAbastecerPrevio || null) : parsedExisting.litrosAbastecerPrevio,
      marinheiroPiloto: marinheiroPiloto !== undefined ? (marinheiroPiloto || null) : parsedExisting.marinheiroPiloto,
      destino: destino !== undefined ? (destino || null) : parsedExisting.destino,
      pessoasABordo: resolvedPessoasABordo,
      acessoriosSolicitados: acessoriosSolicitados !== undefined ? acessoriosSolicitados : (parsedExisting.acessoriosSolicitados ?? null),
      observacoesDescida: hasObsUpdate ? nextObs : (parsedExisting.observacoesDescida ?? null),
      observacoes: nextObs,
      status: resolvedStatus
    };

    const savedMeta = await upsertReservation(updatedRes);

    const { boat, client } = await getBoatAndClientById(pool, updatedRes.embarcacaoId, updatedRes.clienteId);

    const enrichedRes = {
      ...updatedRes,
      observações: updatedRes.observacoes || "",
      posicaoFila: savedMeta.posicaoFila,
      statusMarina: savedMeta.statusMarina,
      origem: savedMeta.origem,
      embarcacaoNome: boat?.nome || updatedRes.modeloAvulso || "Embarcação Avulsa",
      embarcacaoVaga: boat?.vaga || null,
      embarcacaoTipo: boat?.tipo || updatedRes.tipoAvulso || "lancha",
      clienteNome: client?.nome || updatedRes.nomeAvulso || "Visitante Avulso",
      clienteTelefone: client?.telefone || updatedRes.telefoneAvulso || null
    };

    req.app.locals.io?.emit("marina_update", { action: "upsert", reservation: enrichedRes });
    const syncedPv = await syncReservaToPasseiosVale(enrichedRes).catch(() => null);
    if (syncedPv) {
      req.app.locals.io?.emit("passeios_vale_update", { action: "sync", agendamento: syncedPv });
    }
    const actorUser = (req as any).user;
    writeAuditLog(
      actorUser?.nome || actorUser?.username || "Admin",
      userRole || "admin",
      "UPDATE_MARINA_PLANO",
      req.ip || "",
      `Atualizou plano/reserva ${id}: ${enrichedRes.embarcacaoNome} (${enrichedRes.data})`
    );
    void notifyReservationChangeForOperador({
      io: req.app.locals.io,
      action: "upsert",
      previous: parsedExisting,
      next: { ...enrichedRes, embarcacao: boat, cliente: client },
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
    }).catch(() => {});
    res.json({ success: true, reservation: enrichedRes });
  } catch (err: any) {
    console.error("[MARINA AGENDAMENTOS PUT ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao atualizar agendamento." });
  }
});

// 4. Cancelar / Deletar Agendamento
router.delete("/agendamentos/:id", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const { id } = req.params;
    const [existingRows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [id]);
    const existing = (existingRows as any[])[0] || null;
    if (!existing) {
      return res.status(404).json({ error: true, message: "Agendamento não encontrado." });
    }

    const parsedExisting = parseReservationRow(existing);
    const permanent =
      req.query.permanent === "true" ||
      req.query.permanent === "1" ||
      req.body?.permanent === true;
    const actorUser = (req as any).user;
    const userRole = String(actorUser?.role || "").toLowerCase().trim();
    const isMarinaOrAvulso =
      parsedExisting.origem === "marina" ||
      parsedExisting.origem === "avulso" ||
      String(id).startsWith("res_fila_") ||
      String(id).startsWith("res_marina_");

    if (permanent) {
      if (userRole !== "admin" && !isMarinaOrAvulso) {
        return res.status(403).json({
          error: true,
          message: "Apenas registros da Marina ou avulsos podem ser excluídos permanentemente. Utilize a opção de cancelar saída."
        });
      }

      await deleteReservation(id);
      req.app.locals.io?.emit("marina_update", { action: "delete", reservation: { ...parsedExisting, id } });
      const syncedPv = await syncReservaToPasseiosVale({ ...parsedExisting, status: "cancelado" }).catch(() => null);
      if (syncedPv) {
        req.app.locals.io?.emit("passeios_vale_update", { action: "sync", agendamento: syncedPv });
      }
      writeAuditLog(
        actorUser?.nome || actorUser?.username || "Admin",
        userRole || "admin",
        "DELETE_MARINA_AGENDAMENTO",
        req.ip || "",
        `Excluiu permanentemente agendamento: ${id}`
      );
      void notifyReservationChangeForOperador({
        io: req.app.locals.io,
        action: "delete",
        previous: parsedExisting,
        next: { ...parsedExisting, id },
        actorUserId: String(actorUser?.id || actorUser?.username || ""),
        actorName: actorUser?.nome || actorUser?.username,
      }).catch(() => {});

      return res.json({ success: true, deleted: true, id });
    }

    await pool.query("UPDATE Reservas SET status = 'cancelado' WHERE id = ?", [id]);
    invalidateDbCache();

    req.app.locals.io?.emit("marina_update", { action: "cancel", reservation: { ...parsedExisting, id, status: "cancelado" } });
    const syncedPv = await syncReservaToPasseiosVale({ ...parsedExisting, status: "cancelado" }).catch(() => null);
    if (syncedPv) {
      req.app.locals.io?.emit("passeios_vale_update", { action: "sync", agendamento: syncedPv });
    }
    writeAuditLog(
      actorUser?.nome || actorUser?.username || "Admin",
      userRole || "admin",
      "CANCEL_MARINA_AGENDAMENTO",
      req.ip || "",
      `Cancelou agendamento: ${id}`
    );
    void notifyReservationChangeForOperador({
      io: req.app.locals.io,
      action: "cancel",
      previous: parsedExisting,
      next: { ...parsedExisting, status: "cancelado" },
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
    }).catch(() => {});

    res.json({ success: true, cancelled: true, id });
  } catch (err: any) {
    console.error("[MARINA AGENDAMENTOS DELETE ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao cancelar agendamento." });
  }
});

// 5. Inclusão Imediata na Fila de Descida de Hoje
router.post("/fila/adicionar-imediato", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const {
      embarcacaoId,
      clienteId,
      origem = "marina",
      data: requestedData,
      nomeAvulso,
      telefoneAvulso,
      modeloAvulso,
      tipoAvulso = "lancha",
      previsaoSaida,
      previsaoChegada,
      combustivelInicial,
      litrosAbastecerPrevio,
      marinheiroPiloto,
      destino,
      pessoasABordo,
      acessoriosSolicitados,
      observacoesDescida,
      observacoes
    } = req.body;

    const todayBrasilia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const targetDate = typeof requestedData === "string" && /^\d{4}-\d{2}-\d{2}$/.test(requestedData)
      ? requestedData
      : todayBrasilia;
    const isAvulso = origem === "avulso";

    if (isAvulso) {
      if (!nomeAvulso || !modeloAvulso) {
        return res.status(400).json({ error: true, message: "Nome e modelo são obrigatórios para visitantes avulsos." });
      }
    } else {
      if (!embarcacaoId) {
        return res.status(400).json({ error: true, message: "Selecione a embarcação cadastrada." });
      }
    }

    // Calcula próxima posição na fila para a data selecionada
    const [maxRows] = await pool.query(
      "SELECT MAX(posicaoFila) as maxPos FROM Reservas WHERE data = ? AND status != 'cancelado'",
      [targetDate]
    );
    const nextPos = ((maxRows as any[])[0]?.maxPos || 0) + 1;

    const id = `res_fila_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const finalEmbarcacaoId = isAvulso ? "embarcacao_avulsa" : embarcacaoId;
    const finalClienteId = isAvulso ? "cliente_avulso" : (clienteId || "cliente_marina");

    const newRes: any = {
      id,
      embarcacaoId: finalEmbarcacaoId,
      clienteId: finalClienteId,
      data: targetDate,
      periodo: "dia_inteiro",
      previsaoSaida: previsaoSaida || new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      previsaoChegada: previsaoChegada || null,
      status: "confirmado",
      statusMarina: "agendado",
      origem,
      nomeAvulso: isAvulso ? nomeAvulso : null,
      telefoneAvulso: isAvulso ? telefoneAvulso : null,
      modeloAvulso: isAvulso ? modeloAvulso : null,
      tipoAvulso: isAvulso ? tipoAvulso : null,
      posicaoFila: nextPos,
      combustivelInicial: combustivelInicial || null,
      litrosAbastecerPrevio: litrosAbastecerPrevio || null,
      marinheiroPiloto: marinheiroPiloto || null,
      destino: destino || null,
      pessoasABordo: pessoasABordo ? Number(pessoasABordo) : null,
      acessoriosSolicitados: acessoriosSolicitados || null,
      observacoesDescida: observacoesDescida || observacoes || null,
      observacoes: observacoes || observacoesDescida || null,
      createdAt: new Date().toISOString()
    };

    await upsertReservation(newRes);

    const { boat, client } = await getBoatAndClientById(pool, finalEmbarcacaoId, finalClienteId);

    const enrichedRes = {
      ...newRes,
      embarcacaoNome: boat?.nome || newRes.modeloAvulso || "Embarcação Avulsa",
      embarcacaoVaga: boat?.vaga || null,
      embarcacaoTipo: boat?.tipo || newRes.tipoAvulso || "lancha",
      embarcacaoDocumento: boat?.inscricaoCapitania || boat?.documento || null,
      clienteNome: client?.nome || newRes.nomeAvulso || "Visitante Avulso",
      clienteTelefone: client?.telefone || newRes.telefoneAvulso || null,
      clienteCpf: client?.cpf || null,
      clienteEmail: client?.email || null,
      embarcacao: boat || null,
      cliente: client || null
    };

    req.app.locals.io?.emit("marina_update", { action: "new", reservation: enrichedRes });
    writeAuditLog((req as any).user?.nome || "Admin", "admin", "ADD_FILA_DESCIDA", req.ip, `Adicionou na fila: ${enrichedRes.embarcacaoNome} (#${nextPos})`);
    const actorUser = (req as any).user;
    void notifyReservationChangeForOperador({
      io: req.app.locals.io,
      action: "fila",
      previous: null,
      next: enrichedRes,
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
    }).catch(() => {});

    res.json({ success: true, reservation: enrichedRes });
  } catch (err: any) {
    console.error("[MARINA FILA ADICIONAR ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao incluir barco na fila de descida." });
  }
});

// 6. Reordenar Prioridade na Fila do Trator/Rampa
router.post("/fila/reordenar", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const { ordenacao } = req.body; // Array de { id: string, posicaoFila: number }
    if (!Array.isArray(ordenacao) || ordenacao.length === 0) {
      return res.status(400).json({ error: true, message: "Formato de ordenação inválido." });
    }

    for (const item of ordenacao) {
      if (item.id && typeof item.posicaoFila === "number") {
        await pool.query("UPDATE Reservas SET posicaoFila = ? WHERE id = ?", [item.posicaoFila, item.id]);
      }
    }

    invalidateDbCache();
    req.app.locals.io?.emit("marina_update", { action: "reorder", ordenacao });
    res.json({ success: true });
  } catch (err: any) {
    console.error("[MARINA FILA REORDENAR ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao reordenar fila." });
  }
});

// 7. Atualizar Status Operacional da Fila
router.patch("/fila/status", requireAdminAuth, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados indisponível." });

    const { id, statusMarina, horaDescida, horaSaida, horaChegada, horaSubida, operador } = req.body;
    if (!id || !statusMarina) {
      return res.status(400).json({ error: true, message: "ID e statusMarina são obrigatórios." });
    }

    const updates: string[] = ["statusMarina = ?"];
    const params: any[] = [statusMarina];

    if (horaDescida !== undefined) {
      updates.push("horaDescida = ?");
      params.push(horaDescida);
    }
    if (horaSaida !== undefined) {
      updates.push("horaSaida = ?");
      params.push(horaSaida);
    }
    if (horaChegada !== undefined) {
      updates.push("horaChegada = ?");
      params.push(horaChegada);
    }
    if (horaSubida !== undefined) {
      updates.push("horaSubida = ?");
      params.push(horaSubida);
    }
    if (operador) {
      if (statusMarina === "descida" || statusMarina === "pier") {
        updates.push("operadorDescida = ?");
        params.push(operador);
      } else if (statusMarina === "saida") {
        updates.push("operadorSaida = ?");
        params.push(operador);
      } else if (statusMarina === "chegada") {
        updates.push("operadorChegada = ?");
        params.push(operador);
      } else if (statusMarina === "guardada") {
        updates.push("operadorSubida = ?");
        params.push(operador);
      }
    }

    const [prevRows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [id]);
    const previousRes = (prevRows as any[])[0] || null;

    params.push(id);
    await pool.query(`UPDATE Reservas SET ${updates.join(", ")} WHERE id = ?`, params);
    invalidateDbCache();

    const [rows] = await pool.query("SELECT * FROM Reservas WHERE id = ?", [id]);
    const updated = (rows as any[])[0];

    req.app.locals.io?.emit("marina_update", { action: "status", reservation: updated });
    const actorUser = (req as any).user;
    void notifyReservationChangeForOperador({
      io: req.app.locals.io,
      action: "status",
      previous: previousRes,
      next: updated,
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
    }).catch(() => {});
    res.json({ success: true, reservation: updated });
  } catch (err: any) {
    console.error("[MARINA FILA STATUS ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao atualizar status na fila." });
  }
});

// 8. Notificações Push & Histórico do Operador (Marinheiro) — apenas do dia e não lidas
router.get("/operador/push/public-key", requireMarinaStaffOrAdminAuth, async (_req, res) => {
  const keys = await getVapidKeys();
  if (!keys) {
    return res.status(503).json({ error: true, message: "Notificações Push indisponíveis no momento." });
  }
  res.json({ success: true, publicKey: keys.publicKey });
});

router.post("/operador/push/subscribe", requireMarinaStaffOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const subscription = req.body?.subscription;
    if (
      !subscription ||
      typeof subscription.endpoint !== "string" ||
      !subscription.endpoint.startsWith("https://") ||
      typeof subscription.keys?.p256dh !== "string" ||
      typeof subscription.keys?.auth !== "string"
    ) {
      return res.status(400).json({ error: true, message: "Inscrição de notificação inválida." });
    }
    const adminUserId = String(user?.id || user?.username || "");
    await saveStaffPushSubscription(
      { id: adminUserId, username: user?.username, role: user?.role || "marina_operador" },
      subscription,
      req.headers["user-agent"] as string
    );
    res.json({ success: true });
  } catch (err: any) {
    console.error("[OPERADOR PUSH SUBSCRIBE ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao ativar notificações Push." });
  }
});

router.post("/operador/push/unsubscribe", requireMarinaStaffOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const endpoint = req.body?.endpoint;
    const adminUserId = String(user?.id || user?.username || "");
    if (typeof endpoint === "string" && endpoint) {
      await removeStaffPushSubscription(endpoint, adminUserId);
    }
    res.json({ success: true });
  } catch (err: any) {
    console.error("[OPERADOR PUSH UNSUBSCRIBE ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao desativar notificações Push." });
  }
});

router.post("/operador/push/test", requireMarinaStaffOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const adminUserId = String(user?.id || user?.username || "");
    const delivered = await sendPushToStaffRoles(
      [user?.role || "marina_operador"],
      {
        title: "Teste de Alerta • Marina Op.",
        body: "Notificações em segundo plano ativas neste aparelho!",
        url: "/admin",
        tag: `marina-op-test-${Date.now()}`,
        suppressIfFocused: false,
        renotify: true,
      },
      { onlyUserId: adminUserId }
    );
    res.json({ success: true, delivered });
  } catch (err: any) {
    console.error("[OPERADOR PUSH TEST ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao disparar notificação Push de teste." });
  }
});

router.get("/operador/notifications", requireMarinaStaffOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const adminUserId = String(user?.id || user?.username || "");
    const onlyUnread = req.query.onlyUnread === "1" || req.query.onlyUnread === "true";
    const result = await listTodayOperadorNotifications(adminUserId, onlyUnread);
    res.json({
      success: true,
      date: result.date,
      currentUserId: adminUserId,
      notifications: result.notifications,
      unreadCount: result.unreadCount,
    });
  } catch (err: any) {
    console.error("[OPERADOR NOTIFICATIONS GET ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao carregar notificações de hoje." });
  }
});

router.post("/operador/notifications/read", requireMarinaStaffOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const adminUserId = String(user?.id || user?.username || "");
    const { id, reservationId, all } = req.body || {};
    const result = await markOperadorNotificationsRead(adminUserId, {
      id: typeof id === "string" ? id : undefined,
      reservationId: typeof reservationId === "string" ? reservationId : undefined,
      all: Boolean(all),
    });
    res.json({ success: true, unreadCount: result.unreadCount });
  } catch (err: any) {
    console.error("[OPERADOR NOTIFICATIONS READ ERROR]", err);
    res.status(500).json({ error: true, message: "Erro ao marcar notificações como lidas." });
  }
});

export default router;
