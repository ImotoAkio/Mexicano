// @ts-nocheck
import { Router } from "express";
import { requireAdminAuth, requireAnyAuth, requireClientAuth, sensitiveLimiter } from "./middlewares";
import {
  getAllTransacoes,
  deleteTransacao,
  deleteTransacoesByIds,
  deleteAllTransacoes,
  deleteTransacoesByClientIds,
  upsertTransacao,
  invalidateDbCache,
  getAllAtividades,
  deleteAtividade,
  upsertAtividade,
  getConfigValue,
  getAllConfigValues,
  syncMultipleClientsFinancialStatus,
  syncClientFinancialStatus,
  getAllContasBancarias,
  upsertContaBancaria,
  deleteContaBancaria,
  getAllPlanosDeContas,
  upsertPlanoDeConta,
  deletePlanoDeConta,
  getAllFornecedores,
  getAllCentrosDeCusto,
  upsertCentroDeCusto,
  deleteCentroDeCusto,
  upsertFornecedor,
  deleteFornecedor
} from "../server-db";
import { triggerFinancialNotification } from "../server-notifications-scheduler";

import {
  asaasFetch,
  getOrRegisterAsaasCustomer,
  createAsaasCharge,
  getPixQrCode,
  createAsaasBulkCharge
} from "../server-asaas";
import { reconcileAsaasPaidPayment } from "./webhook.routes";
import { getDbPool, setConfigValue } from "../server-db";
import {
  fetchGempPreview,
  importGempItemsToDb,
  clearGempImportedItems,
  syncGempDailyIncremental,
  fetchGempStructurePreview,
  syncGempStructuralCatalogs,
  repairAsaasGempProtection,
  getGempConciliacaoQueue,
  marcarConciliadoGemp,
  GempEmpresaKey
} from "../server-gemp";
import { getTransacoesResumo, getTransacoesPaginated, getTransacaoById } from "../server-finance-queries";
import {
  getTodayBrasiliaStr,
  normalizeDueDateYMD,
  isTransactionStrictlyOverdue,
  isBlockingReservationTransaction
} from "../src/utils/financeOverdue";

function getGlobalEmpresaFromRole(role: string): string | null {
  const r = role.toLowerCase().trim();
  if (['admin', 'financeiro'].includes(r)) return null; // global
  if (['pecas_servicos'].includes(r)) return 'Vale Administradora';
  if (['comercial'].includes(r)) return 'Mexicano';
  return 'Marina Velho Chico'; // fallback for all others (marina_gerente, marinheiro operador, etc)
}

const router = Router();

const FINANCEIRO_WHATSAPP_MSG = "Pagamentos online estão temporariamente desativados. Entre em contato com o financeiro pelo WhatsApp +55 87 9122-9333.";
async function isPagamentoOnlineHabilitado(): Promise<boolean> {
  return (await getConfigValue("pagamentos_online_habilitado")) === "1";
}

router.get("/cadastros-basicos", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const [
      [clientesRows],
      [embarcacoesRows],
      contas,
      planos,
      fornecedores,
      centros
    ] = await Promise.all([
      pool.query("SELECT id, nome, telefone, email, cpf, cpf AS cpfCnpj, statusFinanceiro, embarcacaoId, embarcacoes FROM Clientes ORDER BY nome ASC"),
      pool.query("SELECT id, nome, numero, modelo, tipo FROM Embarcacoes ORDER BY nome ASC"),
      getAllContasBancarias(),
      getAllPlanosDeContas(),
      getAllFornecedores(),
      getAllCentrosDeCusto(),
    ]);

    const filterByEmpresa = (arr: any[]) =>
      allowedEmpresa ? arr.filter((item: any) => !item.empresa || item.empresa === allowedEmpresa) : arr;

    const clientes = (clientesRows as any[]).map((c) => {
      let ebs = c.embarcacoes;
      if (typeof ebs === 'string') {
        try { ebs = JSON.parse(ebs); } catch { ebs = []; }
      }
      return { ...c, embarcacoes: Array.isArray(ebs) ? ebs : [] };
    });

    res.json({
      success: true,
      clientes,
      embarcacoes: embarcacoesRows,
      contasBancarias: filterByEmpresa(contas),
      planosContas: filterByEmpresa(planos),
      fornecedores: filterByEmpresa(fornecedores),
      centrosCusto: filterByEmpresa(centros),
    });
  } catch (err: any) {
    console.error("Error fetching cadastros-basicos:", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao carregar cadastros básicos." });
  }
});

router.get("/resumo", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const targetEmpresa = allowedEmpresa || (typeof req.query.empresa === 'string' ? req.query.empresa : undefined);
    const resumo = await getTransacoesResumo(targetEmpresa);
    res.json({ success: true, ...resumo });
  } catch (err: any) {
    console.error("Error fetching financeiro resumo:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch resumo" });
  }
});

router.get("/transacoes/:id", requireAdminAuth, async (req, res) => {
  try {
    const tx = await getTransacaoById(req.params.id);
    if (!tx) return res.status(404).json({ error: true, message: "Transação não encontrada" });
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa && tx.empresa !== allowedEmpresa) {
      return res.status(403).json({ error: true, message: "Acesso negado" });
    }
    res.json(tx);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch transacao" });
  }
});

router.get("/transacoes", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    const targetEmpresa = allowedEmpresa || (typeof req.query.empresa === 'string' ? req.query.empresa : undefined);
    if (req.query.paginated === '1' || req.query.paginated === 'true') {
      const result = await getTransacoesPaginated({
        empresa: targetEmpresa,
        tipo: typeof req.query.tipo === 'string' ? req.query.tipo : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        clienteId: typeof req.query.clienteId === 'string' ? req.query.clienteId : undefined,
        fornecedorId: typeof req.query.fornecedorId === 'string' ? req.query.fornecedorId : undefined,
        categoria: typeof req.query.categoria === 'string' ? req.query.categoria : undefined,
        origemEmpresa: typeof req.query.origemEmpresa === 'string' ? req.query.origemEmpresa : undefined,
        month: typeof req.query.month === 'string' ? req.query.month : undefined,
        dataInicio: typeof req.query.dataInicio === 'string' ? req.query.dataInicio : undefined,
        dataFim: typeof req.query.dataFim === 'string' ? req.query.dataFim : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        gempConciliacaoStatus: typeof req.query.gempConciliacaoStatus === 'string' ? req.query.gempConciliacaoStatus : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
      });
      return res.json(result);
    }
    let transacoes = await getAllTransacoes(targetEmpresa);
    if (allowedEmpresa) {
      transacoes = transacoes.filter((t: any) => t.empresa === allowedEmpresa);
    } else if (req.query.empresa) {
      transacoes = transacoes.filter((t: any) => t.empresa === req.query.empresa);
    }
    if (req.query.clienteId) {
      transacoes = transacoes.filter((t: any) => t.clienteId === req.query.clienteId);
    }
    if (req.query.status && typeof req.query.status === 'string') {
      transacoes = transacoes.filter((t: any) => t.status === req.query.status);
    }
    if (req.query.categoria && typeof req.query.categoria === 'string') {
      transacoes = transacoes.filter((t: any) => t.categoria === req.query.categoria);
    }
    if (req.query.dataInicio && typeof req.query.dataInicio === 'string') {
      transacoes = transacoes.filter((t: any) => (t.dataVencimento || '') >= req.query.dataInicio!);
    }
    if (req.query.dataFim && typeof req.query.dataFim === 'string') {
      transacoes = transacoes.filter((t: any) => (t.dataVencimento || '') <= req.query.dataFim!);
    }
    if (req.query.limit) {
      const lim = Number(req.query.limit);
      if (Number.isFinite(lim) && lim > 0) {
        transacoes = transacoes.slice(0, lim);
      }
    }
    res.json(transacoes);
  } catch (err: any) {
    console.error("Error fetching transacoes:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch transacoes" });
  }
});

router.post("/transacoes/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      if (Array.isArray(data)) {
        const ids = data.map(item => (typeof item === 'object' && item?.id ? item.id : item)).filter(Boolean);
        await deleteTransacoesByIds(ids);
      } else if (data?.ids && Array.isArray(data.ids)) {
        await deleteTransacoesByIds(data.ids.filter(Boolean));
      } else {
        const targetId = data?.id || data;
        if (targetId) {
          await deleteTransacao(targetId);
        }
      }
    } else if (action === 'delete_all') {
      await deleteAllTransacoes();
    } else if (action === 'delete_by_clients') {
      await deleteTransacoesByClientIds(data.clientIds || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa && !item.empresa) item.empresa = allowedEmpresa;
          await upsertTransacao(item);
          // Dispara notificação financeira automática em background
          triggerFinancialNotification(item).catch(() => {});
        }
      } else {
        if (allowedEmpresa && !data.empresa) data.empresa = allowedEmpresa;
        await upsertTransacao(data);
        // Dispara notificação financeira automática em background
        triggerFinancialNotification(data).catch(() => {});
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Transacao Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save transacao" });
  }
});

// ----------------------------------------------------------------------
// CONTAS BANCARIAS
// ----------------------------------------------------------------------
router.get("/contas-bancarias", requireAdminAuth, async (req, res) => {
  try {
    let contas = await getAllContasBancarias();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      contas = contas.filter((c: any) => c.empresa === allowedEmpresa);
    } else if (req.query.empresa) {
      contas = contas.filter((c: any) => c.empresa === req.query.empresa);
    }
    res.json(contas);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch contas bancarias" });
  }
});

router.post("/contas-bancarias/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deleteContaBancaria(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa) item.empresa = allowedEmpresa;
          await upsertContaBancaria(item);
        }
      } else {
        if (allowedEmpresa) data.empresa = allowedEmpresa;
        await upsertContaBancaria(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save conta bancaria" });
  }
});

// ----------------------------------------------------------------------
// PLANOS DE CONTAS
// ----------------------------------------------------------------------
router.get("/planos-contas", requireAdminAuth, async (req, res) => {
  try {
    let contas = await getAllPlanosDeContas();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      contas = contas.filter((c: any) => c.empresa === allowedEmpresa || c.empresa === 'Todos');
    } else if (req.query.empresa) {
      contas = contas.filter((c: any) => c.empresa === req.query.empresa || c.empresa === 'Todos');
    }
    res.json(contas);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch planos de contas" });
  }
});

router.post("/planos-contas/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deletePlanoDeConta(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa && item.empresa !== 'Todos') item.empresa = allowedEmpresa;
          await upsertPlanoDeConta(item);
        }
      } else {
        if (allowedEmpresa && data.empresa !== 'Todos') data.empresa = allowedEmpresa;
        await upsertPlanoDeConta(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save plano de conta" });
  }
});

// ----------------------------------------------------------------------
// FORNECEDORES
// ----------------------------------------------------------------------
router.get("/fornecedores", requireAdminAuth, async (req, res) => {
  try {
    let fornecedores = await getAllFornecedores();
    const userRole = ((req as any).user?.role || '').toLowerCase().trim();
    // pecas_servicos needs access to all workshop/parts providers regardless of enterprise filter
    if (userRole !== 'pecas_servicos') {
      const allowedEmpresa = getGlobalEmpresaFromRole(userRole);
      if (allowedEmpresa) {
        fornecedores = fornecedores.filter((f: any) =>
          !f.empresaId || f.empresaId === allowedEmpresa || f.empresaId === 'Todos' || f.empresa === allowedEmpresa
        );
      } else if (req.query.empresa && req.query.empresa !== 'Todos') {
        fornecedores = fornecedores.filter((f: any) =>
          !f.empresaId || f.empresaId === req.query.empresa || f.empresaId === 'Todos' || f.empresa === req.query.empresa
        );
      }
    }
    res.json(fornecedores);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch fornecedores" });
  }
});

router.post("/fornecedores/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const userRole = ((req as any).user?.role || '').toLowerCase().trim();
    const allowedEmpresa = userRole !== 'pecas_servicos' ? getGlobalEmpresaFromRole(userRole) : null;
    if (action === 'delete') {
      await deleteFornecedor(data.id || data);
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          if (allowedEmpresa && !item.empresaId && !item.empresa) item.empresa = allowedEmpresa;
          await upsertFornecedor(item);
        }
      } else {
        if (allowedEmpresa && !data.empresaId && !data.empresa) data.empresa = allowedEmpresa;
        await upsertFornecedor(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
    }
    invalidateDbCache();
    res.json({ success: true, id: data?.id, data });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save fornecedor" });
  }
});

router.post("/transacoes/:id/gerar-asaas", requireAnyAuth, sensitiveLimiter, async (req, res) => {
  const { id } = req.params;
  const defaultBillingType = (await getConfigValue("fin_asaas_billing_type_padrao")) || "PIX";
  const billingType = req.body?.billingType || defaultBillingType;
  const forceNew = Boolean(req.body?.forceNew);

  if (!["PIX", "BOLETO", "CREDIT_CARD", "UNDEFINED"].includes(billingType)) {
    return res.status(400).json({ error: true, message: "Tipo de cobrança inválido" });
  }

  if ((req as any).user?.role === "client" && !(await isPagamentoOnlineHabilitado())) {
    return res.status(403).json({ error: true, code: "PAYMENTS_DISABLED", message: FINANCEIRO_WHATSAPP_MSG });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const [txRows] = await currentPool.query("SELECT * FROM TransacoesFinanceiras WHERE id = ?", [id]);
    const tx = (txRows as any[])[0];

    if (!tx) {
      return res.status(404).json({ error: true, message: "Transação não encontrada" });
    }

    const user = (req as any).user;
    if (user.role === "client" && tx.clienteId !== user.id) {
      return res.status(403).json({ error: true, message: "Acesso negado: esta transação pertence a outro cliente." });
    }
    if (tx.tipo !== "receita") {
      return res.status(400).json({ error: true, message: "Apenas receitas podem ter cobranças Asaas" });
    }
    if (tx.status === "pago") {
      return res.status(400).json({ error: true, message: "Esta transação já está paga" });
    }
    if (!tx.clienteId) {
      return res.status(400).json({ error: true, message: "Transação não possui cliente vinculado" });
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [tx.clienteId]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente vinculado não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge;
    try {
      charge = await createAsaasCharge(tx, asaasCustomerId, billingType, { forceNew });
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await createAsaasCharge(tx, asaasCustomerId, billingType, { forceNew });
      } else {
        throw chargeErr;
      }
    }

    const chargeMetaPatch = JSON.stringify({
      asaasChargeCalc: (charge as any).itemCalcs?.[tx.id] || null,
      asaasSplitBreakdown: (charge as any).splitBreakdown || null
    });
    await currentPool.query(
      "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = NULL, metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
      [charge.asaasPaymentId, charge.asaasPaymentUrl, chargeMetaPatch, tx.id]
    );
    invalidateDbCache();

    // Notifica cliente com o link gerado se configurado
    triggerFinancialNotification({ ...tx, asaasPaymentUrl: charge.asaasPaymentUrl }).catch(() => {});

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED") {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.finalValue,
      reused: charge.reused,
      qrCode,
      cliente: { id: client.id, nome: client.nome, cpf: client.cpf }
    });
  } catch (err: any) {
    console.error("Error generating Asaas charge:", err);
    res.status(err.status || 400).json({ error: true, message: err.message || "Failed to generate Asaas charge" });
  }
});

router.post("/fatura/gerar-asaas", requireClientAuth, sensitiveLimiter, async (req, res) => {
  const { billingType = "PIX", transacoesIds, forceNew, onlyOverdue, reservaId } = req.body || {};

  if (!["PIX", "BOLETO", "UNDEFINED"].includes(billingType)) {
    return res.status(400).json({ error: true, message: "Tipo de cobrança inválido para fatura." });
  }

  if (!(await isPagamentoOnlineHabilitado())) {
    return res.status(403).json({ error: true, code: "PAYMENTS_DISABLED", message: FINANCEIRO_WHATSAPP_MSG });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const user = (req as any).user;
    const todayStr = getTodayBrasiliaStr();

    const [openTxRows] = await currentPool.query(
      `SELECT * FROM TransacoesFinanceiras
       WHERE clienteId = ? AND tipo = 'receita'
         AND LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')
       ORDER BY dataVencimento ASC`,
      [user.id]
    );
    const allOpenTxs = openTxRows as any[];
    let txs: any[] = [];

    if (Boolean(onlyOverdue)) {
      const overdueEligible = allOpenTxs.filter(
        (t) =>
          isTransactionStrictlyOverdue(t, todayStr) ||
          isBlockingReservationTransaction(t, reservaId, todayStr)
      );
      if (Array.isArray(transacoesIds) && transacoesIds.length > 0 && !reservaId) {
        const idSet = new Set(transacoesIds.map(String));
        txs = overdueEligible.filter((t) => idSet.has(String(t.id)));
      } else {
        txs = overdueEligible;
      }
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          code: "NO_OVERDUE_DEBTS",
          message: "Não há títulos vencidos em aberto para liberação."
        });
      }
    } else if (Array.isArray(transacoesIds) && transacoesIds.length > 0) {
      const idSet = new Set(transacoesIds.map(String));
      txs = allOpenTxs.filter((t) => idSet.has(String(t.id)));
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          message: "Nenhum título elegível encontrado para gerar cobrança."
        });
      }
    } else {
      // Fallback seguro (inclusive para clientes com PWA antigo em cache): cobra APENAS títulos vencidos
      txs = allOpenTxs.filter((t) => isTransactionStrictlyOverdue(t, todayStr));
      if (txs.length === 0) {
        return res.status(400).json({
          error: true,
          code: "NO_OVERDUE_DEBTS",
          message: "Não há títulos vencidos em aberto para gerar cobrança."
        });
      }
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [user.id]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge: any;
    const makeInvoiceCharge = async (customerId: string) => {
      if (txs.length === 1) {
        const single = await createAsaasCharge(txs[0], customerId, billingType, { forceNew: Boolean(forceNew) });
        return { ...single, bulkRef: null, totalFinalValue: single.finalValue };
      }
      return await createAsaasBulkCharge(txs, customerId, billingType, { forceNew: Boolean(forceNew) });
    };

    try {
      charge = await makeInvoiceCharge(asaasCustomerId);
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API for bulk charge. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await makeInvoiceCharge(asaasCustomerId);
      } else {
        throw chargeErr;
      }
    }

    for (const tx of txs) {
      const chargeMetaPatch = JSON.stringify({
        asaasChargeCalc: (charge as any).itemCalcs?.[tx.id] || null,
        asaasSplitBreakdown: (charge as any).splitBreakdown || null
      });
      await currentPool.query(
        "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = ?, metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
        [charge.asaasPaymentId, charge.asaasPaymentUrl, charge.bulkRef || null, chargeMetaPatch, tx.id]
      );
    }
    invalidateDbCache();

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED") {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.totalFinalValue,
      reused: charge.reused,
      transacoesCount: txs.length,
      items: txs.map((tx) => {
        const calc = (charge as any).itemCalcs?.[tx.id];
        return {
          id: tx.id,
          descricao: tx.descricao || tx.categoria || "Cobrança",
          categoria: tx.categoria || "",
          dataVencimento: normalizeDueDateYMD(tx.dataVencimento) || tx.dataVencimento || "",
          valorOriginal: calc?.originalValue ?? Number(tx.valor || 0),
          finalValue: calc?.finalValue ?? Number(tx.valor || 0),
          isOverdue: isTransactionStrictlyOverdue(tx, todayStr),
        };
      }),
      qrCode
    });
  } catch (err: any) {
    console.error("Error generating Asaas bulk charge:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to generate Asaas charge" });
  }
});



router.post("/transacoes/gerar-asaas-lote", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const defaultBillingType = (await getConfigValue("fin_asaas_billing_type_padrao")) || "PIX";
  const { clienteId, transacoesIds, billingType = defaultBillingType, forceNew } = req.body || {};

  if (!clienteId || !transacoesIds || !Array.isArray(transacoesIds) || transacoesIds.length === 0) {
    return res.status(400).json({ error: true, message: "Parâmetros inválidos" });
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Banco de dados offline" });
  }

  try {
    const listPlaceholders = transacoesIds.map(() => '?').join(',');
    const [txRows] = await currentPool.query(
      `SELECT * FROM TransacoesFinanceiras WHERE clienteId = ? AND id IN (${listPlaceholders}) AND tipo = 'receita' AND status NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado')`,
      [clienteId, ...transacoesIds]
    );
    const txs = (txRows as any[]);

    if (txs.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhuma transação elegível encontrada." });
    }

    const [clientRows] = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [clienteId]);
    const client = (clientRows as any[])[0];
    if (!client) {
      return res.status(404).json({ error: true, message: "Cliente não encontrado" });
    }

    let asaasCustomerId = await getOrRegisterAsaasCustomer(client);
    let charge: any;
    const makeCharge = async (customerId: string) => {
      if (txs.length === 1) {
        const single = await createAsaasCharge(txs[0], customerId, billingType || "PIX", { forceNew: Boolean(forceNew) });
        return { ...single, bulkRef: null, totalFinalValue: single.finalValue };
      } else {
        return await createAsaasBulkCharge(txs, customerId, billingType || "PIX", { forceNew: Boolean(forceNew) });
      }
    };

    try {
      charge = await makeCharge(asaasCustomerId);
    } catch (chargeErr: any) {
      if (chargeErr.message && (chargeErr.message.toLowerCase().includes("customer") || chargeErr.message.toLowerCase().includes("cliente"))) {
        console.warn("[Asaas] Customer ID rejected by Asaas API. Clearing cached ID and retrying...");
        await currentPool.query("UPDATE Clientes SET asaasCustomerId = NULL WHERE id = ?", [client.id]);
        client.asaasCustomerId = null;
        asaasCustomerId = await getOrRegisterAsaasCustomer(client);
        charge = await makeCharge(asaasCustomerId);
      } else {
        throw chargeErr;
      }
    }

    // Associa o ID, a URL e o BatchId (se lote) a todas as transações incluídas
    for (const tx of txs) {
      const chargeMetaPatch = JSON.stringify({
        asaasChargeCalc: (charge as any).itemCalcs?.[tx.id] || null,
        asaasSplitBreakdown: (charge as any).splitBreakdown || null
      });
      await currentPool.query(
        "UPDATE TransacoesFinanceiras SET asaasPaymentId = ?, asaasPaymentUrl = ?, asaasBatchId = ?, metadata = JSON_MERGE_PATCH(COALESCE(NULLIF(metadata, ''), '{}'), ?) WHERE id = ?",
        [charge.asaasPaymentId, charge.asaasPaymentUrl, charge.bulkRef || null, chargeMetaPatch, tx.id]
      );
    }
    invalidateDbCache();

    let qrCode = null;
    if (billingType === "PIX" || billingType === "UNDEFINED" || !billingType) {
      try {
        qrCode = await getPixQrCode(charge.asaasPaymentId);
      } catch (qrErr: any) {
        console.error("Failed to fetch Pix QR Code from Asaas:", qrErr);
      }
    }

    res.json({
      success: true,
      asaasPaymentId: charge.asaasPaymentId,
      asaasPaymentUrl: charge.asaasPaymentUrl,
      finalValue: charge.totalFinalValue,
      reused: charge.reused,
      qrCode,
      cliente: { id: client.id, nome: client.nome, cpf: client.cpf },
      transacoes: txs
    });
  } catch (err: any) {
    console.error("Error generating Asaas batch charge:", err);
    res.status(err.status || 400).json({ error: true, message: err.message || "Failed to generate Asaas batch charge" });
  }
});


// ----------------------------------------------------------------------
// CENTROS DE CUSTO
// ----------------------------------------------------------------------
router.get("/centros-custo", requireAdminAuth, async (req, res) => {
  try {
    let centros = await getAllCentrosDeCusto();
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (allowedEmpresa) {
      centros = centros.filter((c: any) => c.empresa === allowedEmpresa || c.empresa === 'Todos');
    } else if (req.query.empresa) {
      centros = centros.filter((c: any) => c.empresa === req.query.empresa || c.empresa === 'Todos');
    }
    res.json(centros);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch centros de custo" });
  }
});

router.post("/centros-custo/save", requireAdminAuth, async (req, res) => {
  const { action, data } = req.body;
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || '');
    if (action === 'delete') {
      await deleteCentroDeCusto(data.id || data);
      res.json({ success: true, message: "Centro de Custo deleted" });
    } else {
      if (allowedEmpresa && data.empresa !== allowedEmpresa) {
        data.empresa = allowedEmpresa;
      }
      await upsertCentroDeCusto(data);
      res.json({ success: true, message: "Centro de Custo saved successfully" });
    }
  } catch (err: any) {
    console.error("Error saving Centro de Custo:", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save Centro de Custo" });
  }
});

// ----------------------------------------------------------------------
// CONFIGURAÇÕES GLOBAIS (TAXA DE JUROS + INTEGRAÇÃO ASAAS + LANÇAMENTOS PADRÃO)
// ----------------------------------------------------------------------
router.get("/configuracoes", requireAdminAuth, async (req, res) => {
  try {
    const allConfigs = await getAllConfigValues();
    const rawJuros = allConfigs.get('fin_taxa_juros_mensal');
    const rawMulta = allConfigs.get('fin_taxa_multa_atraso');
    const taxaJurosMensal = rawJuros !== null && rawJuros !== undefined && rawJuros.trim() !== '' ? rawJuros : '2.2';
    const taxaMultaAtraso = rawMulta !== null && rawMulta !== undefined && rawMulta.trim() !== '' ? rawMulta : '0';
    const asaasContaBancariaId = allConfigs.get('fin_asaas_conta_bancaria_id') || '';
    const asaasContaMexicanoId = allConfigs.get('fin_asaas_conta_mexicano') || '';
    const asaasContaValeId = allConfigs.get('fin_asaas_conta_vale') || '';
    const asaasContaMarinaId = allConfigs.get('fin_asaas_conta_marina') || '';
    const asaasTaxaPlanoContasId = allConfigs.get('fin_asaas_taxa_plano_contas_id') || '';
    const asaasTaxaCentroCustoId = allConfigs.get('fin_asaas_taxa_centro_custo_id') || '';
    const fin_asaas_split_enabled = allConfigs.get('fin_asaas_split_enabled') === '1';
    const diasFaturaAtual = allConfigs.get('fin_asaas_dias_fatura_atual') || '30';
    const billingTypePadrao = allConfigs.get('fin_asaas_billing_type_padrao') || 'PIX';
    const registrarTaxaGatewayRaw = allConfigs.get('fin_asaas_registrar_taxa_gateway');
    const registrarTaxaGateway = registrarTaxaGatewayRaw === null || registrarTaxaGatewayRaw === undefined
      ? true
      : registrarTaxaGatewayRaw === '1';

    // Padrão de Lançamento de Venda (Mexicano)
    const vendaPadraoEmpresa = allConfigs.get('venda_padrao_empresa') || 'Mexicano';
    const vendaPadraoPlanoContasId = allConfigs.get('venda_padrao_plano_contas_id') || '';
    const vendaPadraoCentroCustoId = allConfigs.get('venda_padrao_centro_custo_id') || '';
    const vendaPadraoContaBancariaId = allConfigs.get('venda_padrao_conta_bancaria_id') || '';
    const vendaPadraoCategoria = allConfigs.get('venda_padrao_categoria') || 'Venda de Cota';

    // Padrão de Lançamento de Taxa de Administração
    const taxaAdmPadraoEmpresa = allConfigs.get('taxa_adm_padrao_empresa') || 'Vale Administradora';
    const taxaAdmPadraoPlanoContasId = allConfigs.get('taxa_adm_padrao_plano_contas_id') || '';
    const taxaAdmPadraoCentroCustoId = allConfigs.get('taxa_adm_padrao_centro_custo_id') || '';
    const taxaAdmPadraoContaBancariaId = allConfigs.get('taxa_adm_padrao_conta_bancaria_id') || '';
    const taxaAdmPadraoCategoria = allConfigs.get('taxa_adm_padrao_categoria') || 'Taxa de Administração';
    const taxaAdmPadraoValor = allConfigs.get('taxa_adm_padrao_valor') || '850.00';

    res.json({
      success: true,
      configuracoes: {
        taxaJurosMensal,
        taxaMultaAtraso,
        asaasContaBancariaId,
        asaasContaMexicanoId,
        asaasContaValeId,
        asaasContaMarinaId,
        asaasTaxaPlanoContasId,
        asaasTaxaCentroCustoId,
        fin_asaas_split_enabled,
        diasFaturaAtual,
        billingTypePadrao,
        registrarTaxaGateway,
        vendaPadraoEmpresa,
        vendaPadraoPlanoContasId,
        vendaPadraoCentroCustoId,
        vendaPadraoContaBancariaId,
        vendaPadraoCategoria,
        taxaAdmPadraoEmpresa,
        taxaAdmPadraoPlanoContasId,
        taxaAdmPadraoCentroCustoId,
        taxaAdmPadraoContaBancariaId,
        taxaAdmPadraoCategoria,
        taxaAdmPadraoValor
      }
    });
  } catch (err: any) {
    console.error("[Configuracoes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to fetch configuracoes" });
  }
});

router.post("/configuracoes", requireAdminAuth, async (req, res) => {
  try {
    const {
      taxaJurosMensal,
      taxaMultaAtraso,
      asaasContaBancariaId,
      asaasContaMexicanoId,
      asaasContaValeId,
      asaasContaMarinaId,
      asaasTaxaPlanoContasId,
      asaasTaxaCentroCustoId,
      fin_asaas_split_enabled,
      diasFaturaAtual,
      billingTypePadrao,
      registrarTaxaGateway,
      vendaPadraoEmpresa,
      vendaPadraoPlanoContasId,
      vendaPadraoCentroCustoId,
      vendaPadraoContaBancariaId,
      vendaPadraoCategoria,
      taxaAdmPadraoEmpresa,
      taxaAdmPadraoPlanoContasId,
      taxaAdmPadraoCentroCustoId,
      taxaAdmPadraoContaBancariaId,
      taxaAdmPadraoCategoria,
      taxaAdmPadraoValor
    } = req.body;

    if (taxaJurosMensal !== undefined) {
      await setConfigValue('fin_taxa_juros_mensal', String(taxaJurosMensal));
    }
    if (taxaMultaAtraso !== undefined) {
      await setConfigValue('fin_taxa_multa_atraso', String(taxaMultaAtraso));
    }
    if (asaasContaBancariaId !== undefined) {
      await setConfigValue('fin_asaas_conta_bancaria_id', String(asaasContaBancariaId));
    }
    if (asaasContaMexicanoId !== undefined) {
      await setConfigValue('fin_asaas_conta_mexicano', String(asaasContaMexicanoId));
    }
    if (asaasContaValeId !== undefined) {
      await setConfigValue('fin_asaas_conta_vale', String(asaasContaValeId));
    }
    if (asaasContaMarinaId !== undefined) {
      await setConfigValue('fin_asaas_conta_marina', String(asaasContaMarinaId));
    }
    if (asaasTaxaPlanoContasId !== undefined) {
      await setConfigValue('fin_asaas_taxa_plano_contas_id', String(asaasTaxaPlanoContasId));
    }
    if (asaasTaxaCentroCustoId !== undefined) {
      await setConfigValue('fin_asaas_taxa_centro_custo_id', String(asaasTaxaCentroCustoId));
    }
    if (fin_asaas_split_enabled !== undefined) {
      await setConfigValue('fin_asaas_split_enabled', fin_asaas_split_enabled === '1' || fin_asaas_split_enabled === true ? '1' : '0');
    }
    if (diasFaturaAtual !== undefined) {
      await setConfigValue('fin_asaas_dias_fatura_atual', String(Math.max(1, Number(diasFaturaAtual) || 30)));
    }
    if (billingTypePadrao !== undefined) {
      await setConfigValue('fin_asaas_billing_type_padrao', String(billingTypePadrao));
    }
    if (registrarTaxaGateway !== undefined) {
      await setConfigValue('fin_asaas_registrar_taxa_gateway', registrarTaxaGateway === '1' || registrarTaxaGateway === true ? '1' : '0');
    }

    // Salvar padrão de lançamento de Venda
    if (vendaPadraoEmpresa !== undefined) await setConfigValue('venda_padrao_empresa', String(vendaPadraoEmpresa));
    if (vendaPadraoPlanoContasId !== undefined) await setConfigValue('venda_padrao_plano_contas_id', String(vendaPadraoPlanoContasId));
    if (vendaPadraoCentroCustoId !== undefined) await setConfigValue('venda_padrao_centro_custo_id', String(vendaPadraoCentroCustoId));
    if (vendaPadraoContaBancariaId !== undefined) await setConfigValue('venda_padrao_conta_bancaria_id', String(vendaPadraoContaBancariaId));
    if (vendaPadraoCategoria !== undefined) await setConfigValue('venda_padrao_categoria', String(vendaPadraoCategoria));

    // Salvar padrão de lançamento de Taxa de Administração
    if (taxaAdmPadraoEmpresa !== undefined) await setConfigValue('taxa_adm_padrao_empresa', String(taxaAdmPadraoEmpresa));
    if (taxaAdmPadraoPlanoContasId !== undefined) await setConfigValue('taxa_adm_padrao_plano_contas_id', String(taxaAdmPadraoPlanoContasId));
    if (taxaAdmPadraoCentroCustoId !== undefined) await setConfigValue('taxa_adm_padrao_centro_custo_id', String(taxaAdmPadraoCentroCustoId));
    if (taxaAdmPadraoContaBancariaId !== undefined) await setConfigValue('taxa_adm_padrao_conta_bancaria_id', String(taxaAdmPadraoContaBancariaId));
    if (taxaAdmPadraoCategoria !== undefined) await setConfigValue('taxa_adm_padrao_categoria', String(taxaAdmPadraoCategoria));
    if (taxaAdmPadraoValor !== undefined) await setConfigValue('taxa_adm_padrao_valor', String(taxaAdmPadraoValor));

    invalidateDbCache();
    const io = (req.app as any).locals.io;
    if (io) io.emit('finance_config_update', req.body);

    res.json({ success: true });
  } catch (err: any) {
    console.error("[Post Configuracoes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save configuracoes" });
  }
});

router.get("/asaas-status/:paymentId", requireAnyAuth, async (req, res) => {
  try {
    const rawId = String(req.params.paymentId || "").trim();
    const user = (req as any).user;
    const clienteId = user?.role === "client" 
      ? String(user.id || "").trim() 
      : String(req.query.clienteId || user?.id || "").trim();
    if (!rawId) {
      return res.status(400).json({ error: true, message: "paymentId ausente" });
    }

    let resolvedPaymentId = rawId.startsWith("pay_") ? rawId : "";
    const currentPool = getDbPool();

    if (currentPool) {
      if (resolvedPaymentId) {
        let query = "SELECT status, clienteId FROM TransacoesFinanceiras WHERE asaasPaymentId = ? AND tipo = 'receita'";
        const params: any[] = [resolvedPaymentId];
        if (user?.role === "client") {
          query += " AND clienteId = ?";
          params.push(user.id);
        }
        const [rows] = await currentPool.query(query, params);
        const txs = rows as any[];
        if (user?.role === "client" && txs.length === 0) {
          return res.status(403).json({ error: true, message: "Acesso negado a este pagamento." });
        }
        if (txs.length > 0 && txs.every((t) => t.status === "pago")) {
          invalidateDbCache();
          return res.json({ success: true, paid: true, status: "RECEIVED" });
        }
      } else if (rawId === "bulk" && clienteId) {
        const [rows] = await currentPool.query(
          "SELECT asaasPaymentId, status FROM TransacoesFinanceiras WHERE clienteId = ? AND tipo = 'receita' AND asaasPaymentId IS NOT NULL ORDER BY dataVencimento ASC",
          [clienteId]
        );
        const txs = rows as any[];
        const openWithPayId = txs.find((t) => t.status !== "pago" && t.asaasPaymentId);
        if (openWithPayId) {
          resolvedPaymentId = openWithPayId.asaasPaymentId;
        } else if (txs.length > 0 && txs.every((t) => t.status === "pago")) {
          invalidateDbCache();
          return res.json({ success: true, paid: true, status: "RECEIVED" });
        }
      } else {
        const [rows] = await currentPool.query(
          "SELECT asaasPaymentId, status, clienteId FROM TransacoesFinanceiras WHERE id = ? LIMIT 1",
          [rawId]
        );
        const tx = (rows as any[])[0];
        if (tx) {
          if (user?.role === "client" && tx.clienteId !== user.id) {
            return res.status(403).json({ error: true, message: "Acesso negado a esta transação." });
          }
          if (tx.status === "pago") {
            invalidateDbCache();
            return res.json({ success: true, paid: true, status: "RECEIVED" });
          }
          if (tx.asaasPaymentId) {
            resolvedPaymentId = tx.asaasPaymentId;
          }
        }
      }
    }

    if (!resolvedPaymentId) {
      return res.json({ success: true, paid: false, status: "PENDING" });
    }

    // Check directly on Asaas API in case webhook has not arrived yet (e.g., localhost or delay)
    const payment = await asaasFetch(`/payments/${resolvedPaymentId}`);
    const paidStatuses = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
    const isPaid = paidStatuses.includes(String(payment?.status || ""));

    if (isPaid) {
      const io = (req.app as any)?.locals?.io;
      await reconcileAsaasPaidPayment(payment, "PAYMENT_RECEIVED", io);
    }

    return res.json({
      success: true,
      paid: isPaid,
      status: payment?.status || "PENDING"
    });
  } catch (err: any) {
    return res.json({ success: false, paid: false, message: err.message });
  }
});

// ----------------------------------------------------------------------
// INTEGRAÇÃO ERP GEMP (FIREBIRD 5.0 - READ ONLY PREVIEW & IMPORT)
// ----------------------------------------------------------------------
router.get("/gemp/auto-sync", requireAdminAuth, async (_req, res) => {
  try {
    const val = await getConfigValue("gemp_auto_sync_ativa");
    res.json({ success: true, autoSyncAtiva: val === "1" });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Falha ao consultar config GEMP." });
  }
});

router.post("/gemp/auto-sync", requireAdminAuth, async (req, res) => {
  try {
    const ativa = Boolean(req.body?.autoSyncAtiva);
    await setConfigValue("gemp_auto_sync_ativa", ativa ? "1" : "0");
    res.json({ success: true, autoSyncAtiva: ativa });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar config GEMP." });
  }
});

router.get("/gemp/preview", requireAdminAuth, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let empresas: GempEmpresaKey[] = ["MEXICANO", "VALE_ADMINISTRADORA"];

    if (allowedEmpresa === "Mexicano") {
      empresas = ["MEXICANO"];
    } else if (allowedEmpresa === "Vale Administradora") {
      empresas = ["VALE_ADMINISTRADORA"];
    } else if (req.query.empresas) {
      const raw = String(req.query.empresas)
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is GempEmpresaKey => s === "MEXICANO" || s === "VALE_ADMINISTRADORA");
      if (raw.length > 0) empresas = raw;
    }

    let tipos: ("receita" | "despesa")[] = ["receita", "despesa"];
    if (req.query.tipos) {
      const rawTipos = String(req.query.tipos)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is "receita" | "despesa" => s === "receita" || s === "despesa");
      if (rawTipos.length > 0) tipos = rawTipos;
    }

    const escopoRaw = String(req.query.escopo || "abertos_e_quitados_corte");
    const escopo = ["abertos_e_quitados_corte", "apenas_abertos", "todo_historico"].includes(escopoRaw)
      ? (escopoRaw as "abertos_e_quitados_corte" | "apenas_abertos" | "todo_historico")
      : "abertos_e_quitados_corte";

    const dataCorteQuitados = req.query.dataCorteQuitados ? String(req.query.dataCorteQuitados) : undefined;
    const lastSyncAt = await getConfigValue("gemp_last_sync_at");

    const result = await fetchGempPreview({
      empresas,
      tipos,
      escopo,
      dataCorteQuitados,
    });

    return res.json({
      ...result,
      lastSyncAt: lastSyncAt || null,
    });
  } catch (err: any) {
    console.error("[GEMP Preview Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao consultar o banco de dados do ERP GEMP.",
    });
  }
});

router.post("/gemp/import", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const {
      items,
      contaBancariaIdPadrao,
      planoContasReceitaIdPadrao,
      planoContasDespesaIdPadrao,
      centroCustoIdPadrao,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhum lançamento selecionado para importação." });
    }

    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    const filteredItems = allowedEmpresa
      ? items.filter((item: any) => item.empresa === allowedEmpresa)
      : items;

    const result = await importGempItemsToDb({
      items: filteredItems,
      contaBancariaIdPadrao: contaBancariaIdPadrao || null,
      planoContasReceitaIdPadrao: planoContasReceitaIdPadrao || null,
      planoContasDespesaIdPadrao: planoContasDespesaIdPadrao || null,
      centroCustoIdPadrao: centroCustoIdPadrao || null,
    });

    const syncTimestamp = new Date().toISOString();
    await setConfigValue("gemp_last_sync_at", syncTimestamp);

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_import", count: result.insertedOrUpdated });
    }

    return res.json({
      success: true,
      ...result,
      lastSyncAt: syncTimestamp,
    });
  } catch (err: any) {
    console.error("[GEMP Import Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao importar lançamentos do ERP GEMP.",
    });
  }
});

router.post("/gemp/sync-incremental", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const result = await syncGempDailyIncremental();
    const io = (req.app as any)?.locals?.io;
    if (io && result.insertedOrUpdated > 0) {
      io.emit("finance_updated", { source: "gemp_incremental_sync", count: result.insertedOrUpdated });
    }

    return res.json({
      success: true,
      ...result,
      lastSyncAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[GEMP Sync Incremental Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha na sincronização diária com o ERP GEMP.",
    });
  }
});

router.post("/gemp/clear", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const allowedEmpresa = getGlobalEmpresaFromRole((req as any).user?.role || "");
    let target: GempEmpresaKey | "TODOS" = "TODOS";
    if (allowedEmpresa === "Mexicano") {
      target = "MEXICANO";
    } else if (allowedEmpresa === "Vale Administradora") {
      target = "VALE_ADMINISTRADORA";
    } else if (req.body?.origemEmpresa === "MEXICANO" || req.body?.origemEmpresa === "VALE_ADMINISTRADORA") {
      target = req.body.origemEmpresa;
    }

    const result = await clearGempImportedItems(target);

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_clear", count: result.deletedCount });
    }

    return res.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error("[GEMP Clear Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao remover lançamentos migrados do GEMP.",
    });
  }
});

// ----------------------------------------------------------------------
// GEMP ESTRUTURA & CONCILIAÇÃO ASAAS <-> GEMP
// ----------------------------------------------------------------------
router.get("/gemp/estrutura-preview", requireAdminAuth, async (req, res) => {
  try {
    const result = await fetchGempStructurePreview();
    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Estrutura Preview Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao consultar estrutura no ERP GEMP."
    });
  }
});

router.post("/gemp/sync-estrutura", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const structResult = await syncGempStructuralCatalogs();
    const repairResult = await repairAsaasGempProtection();
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", {
        source: "gemp_sync_estrutura",
        planos: structResult.planosSincronizados,
        contas: structResult.contasSincronizadas,
        centros: structResult.centrosSincronizados,
        fornecedores: structResult.fornecedoresSincronizados
      });
    }

    return res.json({
      ...structResult,
      ...repairResult
    });
  } catch (err: any) {
    console.error("[GEMP Sync Estrutura Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao sincronizar cadastros estruturais do GEMP."
    });
  }
});

router.get("/gemp/conciliacao", requireAdminAuth, async (req, res) => {
  try {
    const result = await getGempConciliacaoQueue();
    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Conciliacao Queue Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao carregar fila de conciliação Asaas <-> GEMP."
    });
  }
});

router.post("/gemp/conciliacao/:id/marcar-conciliado", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const observacao = typeof req.body?.observacao === "string" ? req.body.observacao : undefined;
    const user = (req as any).user;
    const operador = user?.name || user?.username || user?.email || user?.role || "Admin";

    const result = await marcarConciliadoGemp(id, observacao, operador);
    invalidateDbCache();

    const io = (req.app as any)?.locals?.io;
    if (io) {
      io.emit("finance_updated", { source: "gemp_marcar_conciliado", id });
    }

    return res.json(result);
  } catch (err: any) {
    console.error("[GEMP Marcar Conciliado Error]", err);
    return res.status(500).json({
      error: true,
      message: err.message || "Falha ao marcar título como conciliado no GEMP."
    });
  }
});

export default router;
