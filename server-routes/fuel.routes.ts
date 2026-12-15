import { Router, Response } from "express";
import { requireFuelAccessAuth, requireFuelManageAuth } from "./middlewares";
import {
  getFuelInventoryFromDb, saveFuelInventoryInDb,
  getFuelHistoryFromDb, saveFuelHistoryInDb,
  consumeFuelAtomicDb, restoreFuelAtomicDb,
  resetFuelDataInDb,
  appendFuelMovementAtomicDb,
  getFuelMovementsByBrasiliaDate,
  getFuelSalesCrossCheckByDate,
  getFuelDailyConferenceByDate,
  getPreviousClosedFuelConference,
  upsertFuelDailyConference,
  listFuelDailyConferences,
} from "../server-db";
import { io } from "../server";
import {
  getBrasiliaDateYMD,
  computeDailyFuelReconciliation,
} from "../src/utils/fuelReconciliation";
import {
  buildTanksExcelBuffer,
  buildRefuelingsExcelBuffer,
  buildConsolidatedFuelExcelBuffer,
} from "./fuel-excel.service";

const router = Router();

// ==========================================
// Fuel Inventory & History Endpoints
// ==========================================

router.get("/inventory", requireFuelAccessAuth, async (req, res) => {
  try {
    const inv = await getFuelInventoryFromDb();
    res.json(inv || {
      tanquePrincipalLitros: 0,
      tanqueCapacidadeMaxima: 1000,
      alertaMinimoTanque: 200,
      galoesPierQuantidade: 0,
      galoesCapacidadeLitros: 20,
      galaoParcialLitros: 0,
      ultimaAtualizacao: new Date().toLocaleDateString('pt-BR')
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/inventory", requireFuelManageAuth, async (req, res) => {
  try {
    const inv = req.body;
    await saveFuelInventoryInDb(inv);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/history", requireFuelAccessAuth, async (req, res) => {
  try {
    const dataInicio = typeof req.query.dataInicio === "string" ? req.query.dataInicio.trim() : undefined;
    const dataFim = typeof req.query.dataFim === "string" ? req.query.dataFim.trim() : undefined;
    const desdeIso = typeof req.query.desdeIso === "string" ? req.query.desdeIso.trim() : undefined;
    const ateIso = typeof req.query.ateIso === "string" ? req.query.ateIso.trim() : undefined;
    const tipo = typeof req.query.tipo === "string" ? req.query.tipo.trim() : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const history = await getFuelHistoryFromDb({ dataInicio, dataFim, desdeIso, ateIso, tipo, limit });
    res.json(history || []);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/export-excel/tanques", requireFuelAccessAuth, async (req, res) => {
  try {
    const dataInicio = typeof req.query.dataInicio === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataInicio.trim())
      ? req.query.dataInicio.trim()
      : undefined;
    const dataFim = typeof req.query.dataFim === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataFim.trim())
      ? req.query.dataFim.trim()
      : undefined;
    const desdeIso = typeof req.query.desdeIso === "string" && req.query.desdeIso.trim() ? req.query.desdeIso.trim() : undefined;
    const ateIso = typeof req.query.ateIso === "string" && req.query.ateIso.trim() ? req.query.ateIso.trim() : undefined;
    const rotuloPeriodo = typeof req.query.rotuloPeriodo === "string" && req.query.rotuloPeriodo.trim() ? req.query.rotuloPeriodo.trim() : undefined;
    const tipo = typeof req.query.tipo === "string" ? req.query.tipo.trim() : undefined;
    const busca = typeof req.query.busca === "string" ? req.query.busca.trim() : undefined;

    const buffer = await buildTanksExcelBuffer({ dataInicio, dataFim, desdeIso, ateIso, rotuloPeriodo, tipo, busca });
    const suffix = dataInicio && dataFim
      ? (dataInicio === dataFim ? dataInicio : `${dataInicio}_a_${dataFim}`)
      : (desdeIso ? `desde_${getBrasiliaDateYMD(desdeIso)}` : getBrasiliaDateYMD());
    const filename = `Relatorio_Tanques_Estoque_${suffix}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err: any) {
    console.error("[Fuel Export Tanks Excel Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao exportar relatório de tanques em Excel." });
  }
});

router.get("/export-excel/abastecimentos", requireFuelAccessAuth, async (req, res) => {
  try {
    const dataInicio = typeof req.query.dataInicio === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataInicio.trim())
      ? req.query.dataInicio.trim()
      : undefined;
    const dataFim = typeof req.query.dataFim === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataFim.trim())
      ? req.query.dataFim.trim()
      : undefined;
    const desdeIso = typeof req.query.desdeIso === "string" && req.query.desdeIso.trim() ? req.query.desdeIso.trim() : undefined;
    const ateIso = typeof req.query.ateIso === "string" && req.query.ateIso.trim() ? req.query.ateIso.trim() : undefined;
    const rotuloPeriodo = typeof req.query.rotuloPeriodo === "string" && req.query.rotuloPeriodo.trim() ? req.query.rotuloPeriodo.trim() : undefined;
    const embarcacaoId = typeof req.query.embarcacaoId === "string" ? req.query.embarcacaoId.trim() : undefined;
    const clienteId = typeof req.query.clienteId === "string" ? req.query.clienteId.trim() : undefined;
    const formaPagamento = typeof req.query.formaPagamento === "string" ? req.query.formaPagamento.trim() : undefined;
    const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;
    const busca = typeof req.query.busca === "string" ? req.query.busca.trim() : undefined;
    const idsRaw = typeof req.query.ids === "string" ? req.query.ids.trim() : "";
    const ids = idsRaw ? idsRaw.split(",").map(s => s.trim()).filter(Boolean) : undefined;
    const incluirGemp = req.query.incluirGemp === "true";

    const { buffer } = await buildRefuelingsExcelBuffer({
      dataInicio,
      dataFim,
      desdeIso,
      ateIso,
      rotuloPeriodo,
      embarcacaoId,
      clienteId,
      formaPagamento,
      status,
      busca,
      ids,
      incluirGemp,
    });
    const suffix = dataInicio && dataFim
      ? (dataInicio === dataFim ? dataInicio : `${dataInicio}_a_${dataFim}`)
      : (desdeIso ? `desde_${getBrasiliaDateYMD(desdeIso)}` : getBrasiliaDateYMD());
    const filename = `Relatorio_Abastecimentos_${suffix}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err: any) {
    console.error("[Fuel Export Refuelings Excel Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao exportar relatório de abastecimentos em Excel." });
  }
});

router.get("/export-excel/consolidado", requireFuelAccessAuth, async (req, res) => {
  try {
    const dataInicio = typeof req.query.dataInicio === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataInicio.trim())
      ? req.query.dataInicio.trim()
      : undefined;
    const dataFim = typeof req.query.dataFim === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataFim.trim())
      ? req.query.dataFim.trim()
      : undefined;
    const desdeIso = typeof req.query.desdeIso === "string" && req.query.desdeIso.trim() ? req.query.desdeIso.trim() : undefined;
    const ateIso = typeof req.query.ateIso === "string" && req.query.ateIso.trim() ? req.query.ateIso.trim() : undefined;
    const rotuloPeriodo = typeof req.query.rotuloPeriodo === "string" && req.query.rotuloPeriodo.trim() ? req.query.rotuloPeriodo.trim() : undefined;
    const incluirGemp = req.query.incluirGemp === "true";

    const { buffer } = await buildConsolidatedFuelExcelBuffer({
      dataInicio,
      dataFim,
      desdeIso,
      ateIso,
      rotuloPeriodo,
      incluirGemp,
    });
    const suffix = dataInicio && dataFim
      ? (dataInicio === dataFim ? dataInicio : `${dataInicio}_a_${dataFim}`)
      : (desdeIso ? `desde_${getBrasiliaDateYMD(desdeIso)}` : getBrasiliaDateYMD());
    const filename = `Relatorio_Consolidado_Combustivel_${suffix}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err: any) {
    console.error("[Fuel Export Consolidated Excel Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao exportar relatório consolidado em Excel." });
  }
});

router.post("/history", requireFuelManageAuth, async (req, res) => {
  try {
    const history = req.body;
    await saveFuelHistoryInDb(history);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/consume", requireFuelAccessAuth, async (req: any, res: Response) => {
  try {
    const { litros, barcoNome, detalhes } = req.body;
    const operador = req.user?.username || req.user?.nome || 'Operador';
    
    if (!litros || litros <= 0) {
      return res.status(400).json({ error: true, message: 'Invalid litros' });
    }
    
    await consumeFuelAtomicDb(litros, barcoNome, operador, detalhes);
    
    // Broadcast the new inventory state automatically
    const novoEstoque = await getFuelInventoryFromDb();
    io.emit('fuel_inventory_updated', novoEstoque);
    
    res.json({ success: true, message: 'Combustível consumido com sucesso (atomic)', novoEstoque });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message });
  }
});

router.post("/restore", requireFuelAccessAuth, async (req: any, res: Response) => {
  try {
    const { litros, motivo } = req.body;
    const operador = req.user?.username || req.user?.nome || 'Operador';
    
    if (!litros || litros <= 0) {
      return res.status(400).json({ error: true, message: 'Invalid litros' });
    }
    
    await restoreFuelAtomicDb(litros, motivo || 'Estorno via UI', operador);
    
    const novoEstoque = await getFuelInventoryFromDb();
    io.emit('fuel_inventory_updated', novoEstoque);
    
    res.json({ success: true, message: 'Combustível estornado com sucesso (atomic)', novoEstoque });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message });
  }
});

router.post("/reset", requireFuelManageAuth, async (req, res) => {
  try {
    await resetFuelDataInDb();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/movement", requireFuelManageAuth, async (req: any, res: Response) => {
  try {
    const { entry, inventory } = req.body || {};
    if (!entry || !entry.tipo) {
      return res.status(400).json({ error: true, message: "Informe o tipo da movimentação." });
    }
    const operador = entry.operador || req.user?.nome || req.user?.username || "Operador";

    if (inventory && typeof inventory === "object") {
      await saveFuelInventoryInDb({
        ...inventory,
        ultimaAtualizacao: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      });
    }

    const savedEntry = await appendFuelMovementAtomicDb({
      ...entry,
      operador,
    });

    const novoEstoque = await getFuelInventoryFromDb();
    io.emit("fuel_inventory_updated", novoEstoque);

    return res.json({ success: true, entry: savedEntry, inventory: novoEstoque });
  } catch (err: any) {
    console.error("[Fuel Movement Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar movimentação." });
  }
});

async function buildFuelDailyState(dataYmd: string, toleranciaOverride?: number) {
  const [inventoryRaw, conference, previousClosure, movRes, salesCrossCheck] = await Promise.all([
    getFuelInventoryFromDb(),
    getFuelDailyConferenceByDate(dataYmd),
    getPreviousClosedFuelConference(dataYmd),
    getFuelMovementsByBrasiliaDate(dataYmd),
    getFuelSalesCrossCheckByDate(dataYmd),
  ]);

  const inventory = inventoryRaw || {
    tanquePrincipalLitros: 0,
    tanqueCapacidadeMaxima: 1000,
    alertaMinimoTanque: 200,
    galoesPierQuantidade: 0,
    galoesCapacidadeLitros: 20,
    galaoParcialLitros: 0,
    ultimaAtualizacao: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  };

  const aberturaInput =
    conference && conference.aberturaTanqueLitros !== null
      ? {
          tanqueLitros: Number(conference.aberturaTanqueLitros),
          galoesCheios: Number(conference.aberturaGaloesCheios || 0),
          galaoParcialLitros: Number(conference.aberturaGalaoParcialLitros || 0),
        }
      : null;

  const fechamentoInput =
    conference && conference.fechamentoTanqueLitros !== null
      ? {
          tanqueLitros: Number(conference.fechamentoTanqueLitros),
          galoesCheios: Number(conference.fechamentoGaloesCheios || 0),
          galaoParcialLitros: Number(conference.fechamentoGalaoParcialLitros || 0),
        }
      : null;

  const prevClosureInput =
    previousClosure && previousClosure.fechamentoTanqueLitros !== null
      ? {
          tanqueLitros: Number(previousClosure.fechamentoTanqueLitros),
          galoesCheios: Number(previousClosure.fechamentoGaloesCheios || 0),
          galaoParcialLitros: Number(previousClosure.fechamentoGalaoParcialLitros || 0),
        }
      : null;

  const reconciliacao = computeDailyFuelReconciliation({
    data: dataYmd,
    galoesCapacidade: Number(inventory.galoesCapacidadeLitros || 20),
    precoMedioLitro: movRes.precoMedioLitro,
    toleranciaLitros: toleranciaOverride ?? conference?.toleranciaLitros ?? 2,
    abertura: aberturaInput,
    fechamento: fechamentoInput,
    fechamentoAnterior: prevClosureInput,
    movements: movRes.movements,
    salesCrossCheck,
  });

  return {
    data: dataYmd,
    inventory,
    conference,
    previousClosure,
    movements: movRes.movements,
    salesCrossCheck,
    precoMedioLitro: movRes.precoMedioLitro,
    reconciliacao,
  };
}

router.get("/conferencia-diaria", requireFuelAccessAuth, async (req, res) => {
  try {
    const rawData = typeof req.query.data === "string" ? req.query.data.trim() : "";
    const dataYmd = rawData && /^\d{4}-\d{2}-\d{2}$/.test(rawData) ? rawData : getBrasiliaDateYMD();
    const state = await buildFuelDailyState(dataYmd);
    return res.json({ success: true, ...state });
  } catch (err: any) {
    console.error("[Fuel Daily Conference Get Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao carregar conferência diária." });
  }
});

router.post("/conferencia-diaria/abertura", requireFuelAccessAuth, async (req: any, res: Response) => {
  try {
    const body = req.body || {};
    const rawData = typeof body.data === "string" ? body.data.trim() : "";
    const dataYmd = rawData && /^\d{4}-\d{2}-\d{2}$/.test(rawData) ? rawData : getBrasiliaDateYMD();
    const todayYmd = getBrasiliaDateYMD();

    const tanqueLitros = Number(body.tanqueLitros);
    const galoesCheios = Number(body.galoesCheios);
    const galaoParcialLitros = Number(body.galaoParcialLitros ?? 0);

    if (
      !Number.isFinite(tanqueLitros) || tanqueLitros < 0 ||
      !Number.isFinite(galoesCheios) || galoesCheios < 0 ||
      !Number.isFinite(galaoParcialLitros) || galaoParcialLitros < 0
    ) {
      return res.status(400).json({ error: true, message: "Informe volumes válidos (maiores ou iguais a zero) para abertura." });
    }

    const [inventoryRaw, existingConf, previousClosure, movRes, salesCrossCheck] = await Promise.all([
      getFuelInventoryFromDb(),
      getFuelDailyConferenceByDate(dataYmd),
      getPreviousClosedFuelConference(dataYmd),
      getFuelMovementsByBrasiliaDate(dataYmd),
      getFuelSalesCrossCheckByDate(dataYmd),
    ]);

    const inventory = inventoryRaw || {
      tanquePrincipalLitros: 0,
      tanqueCapacidadeMaxima: 1000,
      alertaMinimoTanque: 200,
      galoesPierQuantidade: 0,
      galoesCapacidadeLitros: 20,
      galaoParcialLitros: 0,
    };

    const fechamentoInput =
      existingConf && existingConf.fechamentoTanqueLitros !== null
        ? {
            tanqueLitros: Number(existingConf.fechamentoTanqueLitros),
            galoesCheios: Number(existingConf.fechamentoGaloesCheios || 0),
            galaoParcialLitros: Number(existingConf.fechamentoGalaoParcialLitros || 0),
          }
        : null;

    const prevClosureInput =
      previousClosure && previousClosure.fechamentoTanqueLitros !== null
        ? {
            tanqueLitros: Number(previousClosure.fechamentoTanqueLitros),
            galoesCheios: Number(previousClosure.fechamentoGaloesCheios || 0),
            galaoParcialLitros: Number(previousClosure.fechamentoGalaoParcialLitros || 0),
          }
        : null;

    const reconciliacao = computeDailyFuelReconciliation({
      data: dataYmd,
      galoesCapacidade: Number(inventory.galoesCapacidadeLitros || 20),
      precoMedioLitro: movRes.precoMedioLitro,
      toleranciaLitros: existingConf?.toleranciaLitros ?? 2,
      abertura: { tanqueLitros, galoesCheios, galaoParcialLitros },
      fechamento: fechamentoInput,
      fechamentoAnterior: prevClosureInput,
      movements: movRes.movements,
      salesCrossCheck,
    });

    const operador = req.user?.nome || req.user?.username || "Operador";
    const horaAtual = new Date().toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo",
    });

    await upsertFuelDailyConference({
      ...(existingConf || {}),
      data: dataYmd,
      status: fechamentoInput ? "fechada" : "aberta",
      classificacao: reconciliacao.resultado.classificacao,
      aberturaTanqueLitros: reconciliacao.abertura?.tanqueLitros ?? tanqueLitros,
      aberturaGaloesCheios: reconciliacao.abertura?.galoesCheios ?? galoesCheios,
      aberturaGalaoParcialLitros: reconciliacao.abertura?.galaoParcialLitros ?? galaoParcialLitros,
      aberturaPierLitros: reconciliacao.abertura?.pierLitros ?? 0,
      aberturaTotalLitros: reconciliacao.abertura?.totalLitros ?? 0,
      aberturaOperador: operador,
      aberturaHora: horaAtual,
      aberturaObservacao: body.observacao ? String(body.observacao).trim() : (existingConf?.aberturaObservacao || null),
      quebraNoturnaTanqueLitros: reconciliacao.quebraNoturna.tanqueLitros,
      quebraNoturnaPierLitros: reconciliacao.quebraNoturna.pierLitros,
      quebraNoturnaTotalLitros: reconciliacao.quebraNoturna.totalLitros,
      entradasTanqueLitros: reconciliacao.movimentos.entradasTanqueLitros,
      entradasGaloesLitros: reconciliacao.movimentos.entradasGaloesLitros,
      transferenciasTanquePierLitros: reconciliacao.movimentos.transferenciasTanquePierLitros,
      saidasAbastecimentoLitros: reconciliacao.movimentos.saidasAbastecimentoLitros,
      estornosLitros: reconciliacao.movimentos.estornosLitros,
      saidasLiquidasLitros: reconciliacao.movimentos.saidasLiquidasLitros,
      vendasCruzadasLitros: reconciliacao.cruzamentoVendas.totalLitrosFaturados,
      esperadoTanqueLitros: reconciliacao.esperado?.tanqueLitros ?? null,
      esperadoPierLitros: reconciliacao.esperado?.pierLitros ?? null,
      esperadoTotalLitros: reconciliacao.esperado?.totalLitros ?? null,
      diferencaTanqueLitros: reconciliacao.resultado.diferencaTanqueLitros,
      diferencaPierLitros: reconciliacao.resultado.diferencaPierLitros,
      diferencaTotalLitros: reconciliacao.resultado.diferencaTotalLitros,
      perdaLitros: reconciliacao.resultado.perdaLitros,
      sobraLitros: reconciliacao.resultado.sobraLitros,
      percentualDivergencia: reconciliacao.resultado.percentualDivergencia,
      precoMedioLitro: reconciliacao.precoMedioLitro,
      custoEstimadoPerda: reconciliacao.resultado.custoEstimadoPerda,
      localProvavelPerda: reconciliacao.resultado.localProvavel,
      toleranciaLitros: reconciliacao.toleranciaLitros,
      diagnosticos: reconciliacao.diagnosticos,
    });

    if (body.sincronizarEstoque !== false && dataYmd === todayYmd) {
      await saveFuelInventoryInDb({
        ...inventory,
        tanquePrincipalLitros: tanqueLitros,
        galoesPierQuantidade: galoesCheios,
        galaoParcialLitros: galaoParcialLitros,
        ultimaAtualizacao: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      });
    }

    await appendFuelMovementAtomicDb({
      tipo: "abertura_dia",
      litros: reconciliacao.abertura?.totalLitros ?? 0,
      galoes: galoesCheios,
      diferencaLitros: reconciliacao.quebraNoturna.disponivel ? reconciliacao.quebraNoturna.totalLitros : 0,
      operador,
      detalhes: `Abertura do dia (${dataYmd}): Tanque ${tanqueLitros}L + Píer ${reconciliacao.abertura?.pierLitros ?? 0}L = ${reconciliacao.abertura?.totalLitros ?? 0}L${
        reconciliacao.quebraNoturna.temDivergencia
          ? ` | Quebra noturna: ${reconciliacao.quebraNoturna.totalLitros > 0 ? "+" : ""}${reconciliacao.quebraNoturna.totalLitros}L`
          : ""
      }`,
    });

    const updatedState = await buildFuelDailyState(dataYmd);
    io.emit("fuel_inventory_updated", updatedState.inventory);
    io.emit("fuel_conference_updated", { data: dataYmd, action: "abertura" });

    return res.json({ success: true, ...updatedState });
  } catch (err: any) {
    console.error("[Fuel Daily Opening Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar abertura do dia." });
  }
});

router.post("/conferencia-diaria/fechamento", requireFuelAccessAuth, async (req: any, res: Response) => {
  try {
    const body = req.body || {};
    const rawData = typeof body.data === "string" ? body.data.trim() : "";
    const dataYmd = rawData && /^\d{4}-\d{2}-\d{2}$/.test(rawData) ? rawData : getBrasiliaDateYMD();
    const todayYmd = getBrasiliaDateYMD();

    const tanqueLitros = Number(body.tanqueLitros);
    const galoesCheios = Number(body.galoesCheios);
    const galaoParcialLitros = Number(body.galaoParcialLitros ?? 0);

    if (
      !Number.isFinite(tanqueLitros) || tanqueLitros < 0 ||
      !Number.isFinite(galoesCheios) || galoesCheios < 0 ||
      !Number.isFinite(galaoParcialLitros) || galaoParcialLitros < 0
    ) {
      return res.status(400).json({ error: true, message: "Informe volumes físicos válidos para o fechamento do dia." });
    }

    const [inventoryRaw, existingConf, previousClosure, movRes, salesCrossCheck] = await Promise.all([
      getFuelInventoryFromDb(),
      getFuelDailyConferenceByDate(dataYmd),
      getPreviousClosedFuelConference(dataYmd),
      getFuelMovementsByBrasiliaDate(dataYmd),
      getFuelSalesCrossCheckByDate(dataYmd),
    ]);

    const aberturaInput =
      existingConf && existingConf.aberturaTanqueLitros !== null
        ? {
            tanqueLitros: Number(existingConf.aberturaTanqueLitros),
            galoesCheios: Number(existingConf.aberturaGaloesCheios || 0),
            galaoParcialLitros: Number(existingConf.aberturaGalaoParcialLitros || 0),
          }
        : body.aberturaFallback && typeof body.aberturaFallback === "object"
        ? {
            tanqueLitros: Number(body.aberturaFallback.tanqueLitros || 0),
            galoesCheios: Number(body.aberturaFallback.galoesCheios || 0),
            galaoParcialLitros: Number(body.aberturaFallback.galaoParcialLitros || 0),
          }
        : null;

    if (!aberturaInput) {
      return res.status(400).json({
        error: true,
        message: "Registre primeiro a Abertura do Dia antes de concluir o Fechamento do Dia.",
      });
    }

    const inventory = inventoryRaw || {
      tanquePrincipalLitros: 0,
      tanqueCapacidadeMaxima: 1000,
      alertaMinimoTanque: 200,
      galoesPierQuantidade: 0,
      galoesCapacidadeLitros: 20,
      galaoParcialLitros: 0,
    };

    const prevClosureInput =
      previousClosure && previousClosure.fechamentoTanqueLitros !== null
        ? {
            tanqueLitros: Number(previousClosure.fechamentoTanqueLitros),
            galoesCheios: Number(previousClosure.fechamentoGaloesCheios || 0),
            galaoParcialLitros: Number(previousClosure.fechamentoGalaoParcialLitros || 0),
          }
        : null;

    const reconciliacao = computeDailyFuelReconciliation({
      data: dataYmd,
      galoesCapacidade: Number(inventory.galoesCapacidadeLitros || 20),
      precoMedioLitro: movRes.precoMedioLitro,
      toleranciaLitros: body.toleranciaLitros !== undefined ? Number(body.toleranciaLitros) : (existingConf?.toleranciaLitros ?? 2),
      abertura: aberturaInput,
      fechamento: { tanqueLitros, galoesCheios, galaoParcialLitros },
      fechamentoAnterior: prevClosureInput,
      movements: movRes.movements,
      salesCrossCheck,
    });

    const operador = req.user?.nome || req.user?.username || "Operador";
    const horaAtual = new Date().toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo",
    });

    await upsertFuelDailyConference({
      ...(existingConf || {}),
      data: dataYmd,
      status: "fechada",
      classificacao: reconciliacao.resultado.classificacao,
      aberturaTanqueLitros: reconciliacao.abertura?.tanqueLitros ?? aberturaInput.tanqueLitros,
      aberturaGaloesCheios: reconciliacao.abertura?.galoesCheios ?? aberturaInput.galoesCheios,
      aberturaGalaoParcialLitros: reconciliacao.abertura?.galaoParcialLitros ?? aberturaInput.galaoParcialLitros,
      aberturaPierLitros: reconciliacao.abertura?.pierLitros ?? 0,
      aberturaTotalLitros: reconciliacao.abertura?.totalLitros ?? 0,
      aberturaOperador: existingConf?.aberturaOperador || operador,
      aberturaHora: existingConf?.aberturaHora || horaAtual,
      quebraNoturnaTanqueLitros: reconciliacao.quebraNoturna.tanqueLitros,
      quebraNoturnaPierLitros: reconciliacao.quebraNoturna.pierLitros,
      quebraNoturnaTotalLitros: reconciliacao.quebraNoturna.totalLitros,
      entradasTanqueLitros: reconciliacao.movimentos.entradasTanqueLitros,
      entradasGaloesLitros: reconciliacao.movimentos.entradasGaloesLitros,
      transferenciasTanquePierLitros: reconciliacao.movimentos.transferenciasTanquePierLitros,
      saidasAbastecimentoLitros: reconciliacao.movimentos.saidasAbastecimentoLitros,
      estornosLitros: reconciliacao.movimentos.estornosLitros,
      saidasLiquidasLitros: reconciliacao.movimentos.saidasLiquidasLitros,
      vendasCruzadasLitros: reconciliacao.cruzamentoVendas.totalLitrosFaturados,
      esperadoTanqueLitros: reconciliacao.esperado?.tanqueLitros ?? 0,
      esperadoPierLitros: reconciliacao.esperado?.pierLitros ?? 0,
      esperadoTotalLitros: reconciliacao.esperado?.totalLitros ?? 0,
      fechamentoTanqueLitros: reconciliacao.fechamento?.tanqueLitros ?? tanqueLitros,
      fechamentoGaloesCheios: reconciliacao.fechamento?.galoesCheios ?? galoesCheios,
      fechamentoGalaoParcialLitros: reconciliacao.fechamento?.galaoParcialLitros ?? galaoParcialLitros,
      fechamentoPierLitros: reconciliacao.fechamento?.pierLitros ?? 0,
      fechamentoTotalLitros: reconciliacao.fechamento?.totalLitros ?? 0,
      fechamentoOperador: operador,
      fechamentoHora: horaAtual,
      fechamentoObservacao: body.observacao ? String(body.observacao).trim() : null,
      diferencaTanqueLitros: reconciliacao.resultado.diferencaTanqueLitros,
      diferencaPierLitros: reconciliacao.resultado.diferencaPierLitros,
      diferencaTotalLitros: reconciliacao.resultado.diferencaTotalLitros,
      perdaLitros: reconciliacao.resultado.perdaLitros,
      sobraLitros: reconciliacao.resultado.sobraLitros,
      percentualDivergencia: reconciliacao.resultado.percentualDivergencia,
      precoMedioLitro: reconciliacao.precoMedioLitro,
      custoEstimadoPerda: reconciliacao.resultado.custoEstimadoPerda,
      localProvavelPerda: reconciliacao.resultado.localProvavel,
      toleranciaLitros: reconciliacao.toleranciaLitros,
      diagnosticos: reconciliacao.diagnosticos,
    });

    if (body.sincronizarEstoque !== false && dataYmd === todayYmd) {
      await saveFuelInventoryInDb({
        ...inventory,
        tanquePrincipalLitros: tanqueLitros,
        galoesPierQuantidade: galoesCheios,
        galaoParcialLitros: galaoParcialLitros,
        ultimaAtualizacao: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      });
    }

    const difGlobal = reconciliacao.resultado.diferencaTotalLitros;
    await appendFuelMovementAtomicDb({
      tipo: "fechamento_turno",
      litros: reconciliacao.fechamento?.totalLitros ?? 0,
      galoes: galoesCheios,
      diferencaLitros: difGlobal,
      operador,
      detalhes:
        difGlobal === 0
          ? `Fechamento do dia (${dataYmd}) OK: ${reconciliacao.fechamento?.totalLitros ?? 0}L conferidos`
          : `Fechamento (${dataYmd}): ${difGlobal < 0 ? "Perda" : "Sobra"} de ${Math.abs(difGlobal)}L (Tanque: ${reconciliacao.resultado.diferencaTanqueLitros >= 0 ? "+" : ""}${reconciliacao.resultado.diferencaTanqueLitros}L | Píer: ${reconciliacao.resultado.diferencaPierLitros >= 0 ? "+" : ""}${reconciliacao.resultado.diferencaPierLitros}L)`,
    });

    const updatedState = await buildFuelDailyState(dataYmd);
    io.emit("fuel_inventory_updated", updatedState.inventory);
    io.emit("fuel_conference_updated", { data: dataYmd, action: "fechamento" });

    return res.json({ success: true, ...updatedState });
  } catch (err: any) {
    console.error("[Fuel Daily Closure Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar fechamento do dia." });
  }
});

router.get("/conferencia-diaria/relatorio", requireFuelAccessAuth, async (req, res) => {
  try {
    const todayYmd = getBrasiliaDateYMD();
    const d30 = new Date();
    d30.setDate(d30.getDate() - 30);
    const defaultStart = getBrasiliaDateYMD(d30);

    const dataInicio = typeof req.query.dataInicio === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataInicio)
      ? req.query.dataInicio
      : defaultStart;
    const dataFim = typeof req.query.dataFim === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dataFim)
      ? req.query.dataFim
      : todayYmd;

    const itens = await listFuelDailyConferences(dataInicio, dataFim);

    let diasFechados = 0;
    let diasOk = 0;
    let diasAtencao = 0;
    let diasPerdaCritica = 0;
    let diasComQuebraNoturna = 0;
    let totalEntradasLitros = 0;
    let totalAbastecidoLitros = 0;
    let totalPerdasLitros = 0;
    let totalSobrasLitros = 0;
    let saldoDivergenciaLitros = 0;
    let custoTotalPerdasEstimado = 0;
    let maiorPerdaDia: { data: string; perdaLitros: number; localProvavel: string; custoEstimado: number } | null = null;

    const perdasPorLocal = {
      tanque_principal: 0,
      galoes_pier: 0,
      transferencia_nao_registrada: 0,
      ambos: 0,
      noturna: 0,
    };

    for (const item of itens) {
      totalEntradasLitros += Number(item.entradasTanqueLitros || 0) + Number(item.entradasGaloesLitros || 0);
      totalAbastecidoLitros += Number(item.saidasLiquidasLitros || 0);

      if (Math.abs(Number(item.quebraNoturnaTotalLitros || 0)) > Number(item.toleranciaLitros || 2)) {
        diasComQuebraNoturna++;
        if (Number(item.quebraNoturnaTotalLitros || 0) < 0) {
          perdasPorLocal.noturna += Math.abs(Number(item.quebraNoturnaTotalLitros || 0));
        }
      }

      if (item.status === "fechada") {
        diasFechados++;
        if (item.classificacao === "ok" || item.classificacao === "sobra") diasOk++;
        else if (item.classificacao === "atencao") diasAtencao++;
        else if (item.classificacao === "perda_critica") diasPerdaCritica++;

        const perda = Number(item.perdaLitros || 0);
        const sobra = Number(item.sobraLitros || 0);
        totalPerdasLitros += perda;
        totalSobrasLitros += sobra;
        saldoDivergenciaLitros += Number(item.diferencaTotalLitros || 0);
        custoTotalPerdasEstimado += Number(item.custoEstimadoPerda || 0);

        if (perda > 0 && (!maiorPerdaDia || perda > maiorPerdaDia.perdaLitros)) {
          maiorPerdaDia = {
            data: item.data,
            perdaLitros: perda,
            localProvavel: item.localProvavelPerda || "nenhum",
            custoEstimado: Number(item.custoEstimadoPerda || 0),
          };
        }

        const loc = item.localProvavelPerda;
        if (loc === "tanque_principal") perdasPorLocal.tanque_principal += perda;
        else if (loc === "galoes_pier") perdasPorLocal.galoes_pier += perda;
        else if (loc === "transferencia_nao_registrada") perdasPorLocal.transferencia_nao_registrada += Math.abs(Number(item.diferencaTanqueLitros || 0));
        else if (loc === "ambos") perdasPorLocal.ambos += perda;
      }
    }

    const r2 = (n: number) => Math.round(n * 100) / 100;

    return res.json({
      success: true,
      dataInicio,
      dataFim,
      resumo: {
        totalDias: itens.length,
        diasFechados,
        diasOk,
        diasAtencao,
        diasPerdaCritica,
        diasComQuebraNoturna,
        totalEntradasLitros: r2(totalEntradasLitros),
        totalAbastecidoLitros: r2(totalAbastecidoLitros),
        totalPerdasLitros: r2(totalPerdasLitros),
        totalSobrasLitros: r2(totalSobrasLitros),
        saldoDivergenciaLitros: r2(saldoDivergenciaLitros),
        custoTotalPerdasEstimado: r2(custoTotalPerdasEstimado),
        maiorPerdaDia,
        perdasPorLocal: {
          tanque_principal: r2(perdasPorLocal.tanque_principal),
          galoes_pier: r2(perdasPorLocal.galoes_pier),
          transferencia_nao_registrada: r2(perdasPorLocal.transferencia_nao_registrada),
          ambos: r2(perdasPorLocal.ambos),
          noturna: r2(perdasPorLocal.noturna),
        },
      },
      itens,
    });
  } catch (err: any) {
    console.error("[Fuel Daily Report Error]", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao gerar relatório de perdas." });
  }
});

export default router;
