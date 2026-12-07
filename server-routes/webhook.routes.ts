import { Router } from "express";
import {
  getConfigValue,
  syncMultipleClientsFinancialStatus,
  syncClientFinancialStatus,
  upsertTransacao,
  invalidateDbCache,
  getDbPool
} from "../server-db";
import { resolveCompanyAsaasAccountId } from "../server-asaas";
import { getAsaasRepassesDestinos, classifyTransactionAsaasDestino } from "../server-asaas-repasse";

const router = Router();

export function mapAsaasBillingTypeToDoc(billingType?: string | null): string {
  const bt = String(billingType || "").trim().toUpperCase();
  if (bt === "BOLETO") return "BL";
  if (bt === "CREDIT_CARD") return "CT";
  if (bt === "DEBIT_CARD") return "CD";
  return "PX";
}

function parseMetaSafe(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "object") return { ...raw };
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function makeSlug(val: string, maxLen = 12): string {
  return String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, maxLen);
}

export async function reconcileAsaasPaidPayment(payment: any, event: string = "PAYMENT_RECEIVED", io?: any) {
  const currentPool = getDbPool();
  if (!currentPool || !payment || !payment.id) return { matched: 0 };

  const paymentId = String(payment.id);
  const externalRef = payment.externalReference ? String(payment.externalReference) : "";
  const rawExternalId = externalRef.includes("|") ? externalRef.split("|").slice(1).join("|") : externalRef;
  const todayStr = new Date().toISOString().split("T")[0];
  const rawPaidDate = payment.paymentDate || payment.confirmedDate || payment.creditDate || todayStr;
  const paidDate = String(rawPaidDate).slice(0, 10) || todayStr;

  const registrarTaxaRaw = await getConfigValue("fin_asaas_registrar_taxa_gateway");
  const shouldRegisterFee =
    registrarTaxaRaw === null || registrarTaxaRaw === undefined ? true : registrarTaxaRaw === "1";

  const asaasFee =
    payment.value !== undefined && payment.netValue !== undefined
      ? Math.max(0, Number((Number(payment.value) - Number(payment.netValue)).toFixed(2)))
      : 0;

  // Match all revenue transactions linked to this Asaas payment or batch reference
  const [matchedRows] = await currentPool.query(
    `SELECT tf.*, pc.codigoContabil AS planoContasCodigo, pc.descricao AS planoContasDescricao
     FROM TransacoesFinanceiras tf
     LEFT JOIN PlanosDeContas pc ON pc.id = tf.planoContasId
     WHERE tf.tipo = 'receita'
       AND (
         tf.asaasPaymentId = ?
         OR (? != '' AND tf.asaasBatchId = ?)
         OR (? != '' AND tf.id = ?)
         OR (? != '' AND tf.id = ?)
       )`,
    [paymentId, externalRef, externalRef, externalRef, externalRef, rawExternalId, rawExternalId]
  );

  const allTxs = matchedRows as any[];
  if (allTxs.length === 0) {
    console.warn(`[Asaas Webhook] No matching transaction found for payment ${paymentId} (ref: ${externalRef})`);
    return { matched: 0 };
  }

  const destinos = await getAsaasRepassesDestinos(true);
  const [activeContasRows] = await currentPool.query("SELECT id FROM ContasBancarias WHERE status != 'inativo'");
  const activeContasSet = new Set((activeContasRows as any[]).map((c) => String(c.id)));

  const unpaidTxs = allTxs.filter((t) => t.status !== "pago");
  const isBulk = allTxs.length > 1 || externalRef.startsWith("BULK");
  const tipoDoc = mapAsaasBillingTypeToDoc(payment.billingType);
  const billingLabel = payment.billingType || "PIX";

  const txSettlements: Array<{
    tx: any;
    empresa: string;
    contaBancariaId: string | null;
    itemPaidValue: number;
    itemFee: number;
  }> = [];

  if (!isBulk && allTxs.length === 1) {
    const tx = allTxs[0];
    const meta = parseMetaSafe(tx.metadata);
    const chargeCalc = meta.asaasChargeCalc || null;
    const destino = classifyTransactionAsaasDestino(tx, destinos);
    const resolvedDestinoId = tx.asaasRepasseDestinoId || destino?.id || null;
    const preferredConta =
      !tx.contaBancariaId && destino?.contaBancariaId && activeContasSet.has(String(destino.contaBancariaId))
        ? String(destino.contaBancariaId)
        : tx.contaBancariaId;
    const finalContaId = await resolveCompanyAsaasAccountId(tx.empresa, preferredConta);

    const originalVal =
      tx.valorOriginal !== null && tx.valorOriginal !== undefined
        ? Number(tx.valorOriginal)
        : Number(chargeCalc?.originalValue ?? tx.valor ?? 0);
    const paidValue = Number(payment.value || tx.valor || originalVal);

    let itemMulta = 0;
    let itemJuros = 0;
    let itemDesconto = 0;

    if (chargeCalc && Math.abs(paidValue - Number(chargeCalc.finalValue || 0)) <= 0.05) {
      itemMulta = Number(chargeCalc.fineAmount || 0);
      itemJuros = Number(chargeCalc.interestAmount || 0);
    } else if (paidValue > originalVal) {
      itemMulta = Number(chargeCalc?.fineAmount || 0);
      itemJuros = Math.max(0, Number((paidValue - originalVal - itemMulta).toFixed(2)));
    } else if (paidValue < originalVal) {
      itemDesconto = Number((originalVal - paidValue).toFixed(2));
    }

    const itemFee = asaasFee;
    const itemNet = Number(Math.max(0, paidValue - itemFee).toFixed(2));
    const isGemp =
      String(tx.id).startsWith("gemp_") ||
      tx.origem_empresa === "MEXICANO" ||
      tx.origem_empresa === "VALE_ADMINISTRADORA";
    const nextConc = isGemp ? tx.gempConciliacaoStatus || "pendente_baixa_gemp" : tx.gempConciliacaoStatus || null;

    const updatedMeta = {
      ...meta,
      manualOverride: true,
      paidViaAsaas: true,
      asaasPaidAt: paidDate,
      asaasPaidValue: paidValue,
      asaasNetValue: itemNet,
      asaasFee: itemFee,
      asaasBillingType: billingLabel,
      asaasWebhookEvent: event,
    };

    if (unpaidTxs.length > 0) {
      await currentPool.query(
        `UPDATE TransacoesFinanceiras
         SET status = 'pago',
             dataPagamento = ?,
             valor = ?,
             valorOriginal = ?,
             valorJuros = ?,
             valorMulta = ?,
             valorDesconto = ?,
             valorPago = ?,
             valorSaldo = 0,
             taxaGateway = ?,
             valorLiquido = ?,
             contaBancariaId = ?,
             metodoPagamento = COALESCE(metodoPagamento, ?),
             tipoDocumento = ?,
             origemPagamento = 'ASAAS',
             gempConciliacaoStatus = ?,
             asaasPaymentId = ?,
             asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?),
             metadata = ?
         WHERE id = ?`,
        [
          paidDate,
          paidValue,
          originalVal,
          itemJuros,
          itemMulta,
          itemDesconto,
          paidValue,
          itemFee,
          itemNet,
          finalContaId,
          billingLabel,
          tipoDoc,
          nextConc,
          paymentId,
          resolvedDestinoId,
          JSON.stringify(updatedMeta),
          tx.id,
        ]
      );
      console.log(`[Asaas Webhook] Marked single transaction ${tx.id} as paid (R$ ${paidValue}, liq R$ ${itemNet}).`);
    } else if (tx.origemPagamento !== "ASAAS" || !meta.paidViaAsaas || !meta.manualOverride || !tx.asaasRepasseDestinoId) {
      await currentPool.query(
        `UPDATE TransacoesFinanceiras
         SET origemPagamento = 'ASAAS',
             gempConciliacaoStatus = COALESCE(gempConciliacaoStatus, ?),
             contaBancariaId = COALESCE(contaBancariaId, ?),
             asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?),
             metadata = ?
         WHERE id = ?`,
        [nextConc, finalContaId, resolvedDestinoId, JSON.stringify(updatedMeta), tx.id]
      );
    }

    txSettlements.push({
      tx,
      empresa: tx.empresa || "Mexicano",
      contaBancariaId: finalContaId,
      itemPaidValue: paidValue,
      itemFee,
    });
  } else {
    // Bulk / Multiple transactions linked to the same Asaas charge
    const targetTxs = unpaidTxs.length > 0 ? unpaidTxs : allTxs;
    const expectedValues = targetTxs.map((tx) => {
      const meta = parseMetaSafe(tx.metadata);
      const chargeCalc = meta.asaasChargeCalc || null;
      return chargeCalc?.finalValue ? Number(chargeCalc.finalValue) : Number(tx.valor || 0);
    });
    const sumExpected = expectedValues.reduce((acc, v) => acc + v, 0);
    const paidTotal = Number(payment.value || sumExpected || 0);
    const diffFromExpected = Number((paidTotal - sumExpected).toFixed(2));

    let allocatedPaid = 0;
    let allocatedFee = 0;

    for (let i = 0; i < targetTxs.length; i++) {
      const tx = targetTxs[i];
      const meta = parseMetaSafe(tx.metadata);
      const chargeCalc = meta.asaasChargeCalc || null;
      const destino = classifyTransactionAsaasDestino(tx, destinos);
      const resolvedDestinoId = tx.asaasRepasseDestinoId || destino?.id || null;
      const preferredConta =
        !tx.contaBancariaId && destino?.contaBancariaId && activeContasSet.has(String(destino.contaBancariaId))
          ? String(destino.contaBancariaId)
          : tx.contaBancariaId;
      const finalContaId = await resolveCompanyAsaasAccountId(tx.empresa, preferredConta);

      const originalVal =
        tx.valorOriginal !== null && tx.valorOriginal !== undefined
          ? Number(tx.valorOriginal)
          : Number(chargeCalc?.originalValue ?? tx.valor ?? 0);

      const baseExpected = expectedValues[i];
      const ratio = sumExpected > 0 ? baseExpected / sumExpected : 1 / targetTxs.length;

      let itemPaidValue: number;
      let itemFee: number;

      if (i === targetTxs.length - 1) {
        itemPaidValue = Number(Math.max(0, paidTotal - allocatedPaid).toFixed(2));
        itemFee = Number(Math.max(0, asaasFee - allocatedFee).toFixed(2));
      } else {
        itemPaidValue =
          Math.abs(diffFromExpected) <= 0.01
            ? Number(baseExpected.toFixed(2))
            : Number((paidTotal * ratio).toFixed(2));
        itemFee = Number((asaasFee * ratio).toFixed(2));
        allocatedPaid = Number((allocatedPaid + itemPaidValue).toFixed(2));
        allocatedFee = Number((allocatedFee + itemFee).toFixed(2));
      }

      let itemMulta = Number(chargeCalc?.fineAmount || 0);
      let itemJuros = Number(chargeCalc?.interestAmount || 0);
      let itemDesconto = 0;

      if (itemPaidValue > originalVal) {
        if (itemMulta + itemJuros <= 0.01 || Math.abs(diffFromExpected) > 0.05) {
          itemJuros = Math.max(0, Number((itemPaidValue - originalVal - itemMulta).toFixed(2)));
        }
      } else if (itemPaidValue < originalVal) {
        itemMulta = 0;
        itemJuros = 0;
        itemDesconto = Number((originalVal - itemPaidValue).toFixed(2));
      }

      const itemNet = Number(Math.max(0, itemPaidValue - itemFee).toFixed(2));
      const isGemp =
        String(tx.id).startsWith("gemp_") ||
        tx.origem_empresa === "MEXICANO" ||
        tx.origem_empresa === "VALE_ADMINISTRADORA";
      const nextConc = isGemp ? tx.gempConciliacaoStatus || "pendente_baixa_gemp" : tx.gempConciliacaoStatus || null;

      const updatedMeta = {
        ...meta,
        manualOverride: true,
        paidViaAsaas: true,
        asaasPaidAt: paidDate,
        asaasPaidValue: itemPaidValue,
        asaasNetValue: itemNet,
        asaasFee: itemFee,
        asaasBillingType: billingLabel,
        asaasWebhookEvent: event,
      };

      if (tx.status !== "pago") {
        await currentPool.query(
          `UPDATE TransacoesFinanceiras
           SET status = 'pago',
               dataPagamento = ?,
               valor = ?,
               valorOriginal = ?,
               valorJuros = ?,
               valorMulta = ?,
               valorDesconto = ?,
               valorPago = ?,
               valorSaldo = 0,
               taxaGateway = ?,
               valorLiquido = ?,
               contaBancariaId = ?,
               metodoPagamento = COALESCE(metodoPagamento, ?),
               tipoDocumento = ?,
               origemPagamento = 'ASAAS',
               gempConciliacaoStatus = ?,
               asaasPaymentId = ?,
               asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?),
               metadata = ?
           WHERE id = ?`,
          [
            paidDate,
            itemPaidValue,
            originalVal,
            itemJuros,
            itemMulta,
            itemDesconto,
            itemPaidValue,
            itemFee,
            itemNet,
            finalContaId,
            billingLabel,
            tipoDoc,
            nextConc,
            paymentId,
            resolvedDestinoId,
            JSON.stringify(updatedMeta),
            tx.id,
          ]
        );
      } else if (tx.origemPagamento !== "ASAAS" || !meta.paidViaAsaas || !meta.manualOverride || !tx.asaasRepasseDestinoId) {
        await currentPool.query(
          `UPDATE TransacoesFinanceiras
           SET origemPagamento = 'ASAAS',
               gempConciliacaoStatus = COALESCE(gempConciliacaoStatus, ?),
               contaBancariaId = COALESCE(contaBancariaId, ?),
               asaasRepasseDestinoId = COALESCE(asaasRepasseDestinoId, ?),
               metadata = ?
           WHERE id = ?`,
          [nextConc, finalContaId, resolvedDestinoId, JSON.stringify(updatedMeta), tx.id]
        );
      }

      txSettlements.push({
        tx,
        empresa: tx.empresa || "Mexicano",
        contaBancariaId: finalContaId,
        itemPaidValue,
        itemFee,
      });
    }

    if (unpaidTxs.length > 0) {
      console.log(`[Asaas Webhook] Marked ${unpaidTxs.length} bulk transactions for payment ${paymentId} as paid.`);
    }
  }

  // Idempotent & classified Gateway Fee Registration (grouped by empresa)
  if (shouldRegisterFee && asaasFee > 0 && txSettlements.length > 0) {
    const configuredTaxaPlano = await getConfigValue("fin_asaas_taxa_plano_contas_id");
    const [planoRows]: any = await currentPool.query(
      `SELECT id FROM PlanosDeContas
       WHERE id IN (?, 'gemp_pc_4_10_006', 'gemp_pc_4_10_001') OR codigoContabil IN ('4.10.006', '4.10.001')
       ORDER BY CASE WHEN id = ? THEN 0 WHEN codigoContabil = '4.10.006' THEN 1 ELSE 2 END
       LIMIT 1`,
      [configuredTaxaPlano || "", configuredTaxaPlano || ""]
    );
    const feePlanoId = planoRows?.[0]?.id || null;
    const feeCentroId = (await getConfigValue("fin_asaas_taxa_centro_custo_id")) || null;
    const [fornRows]: any = await currentPool.query("SELECT id FROM Fornecedores WHERE id = 'forn_asaas_gateway' LIMIT 1");
    const feeFornId = fornRows?.[0]?.id || null;

    const feeByEmpresa = new Map<string, { totalFee: number; contaId: string | null; primaryTx: any }>();
    for (const s of txSettlements) {
      const emp = s.empresa || "Mexicano";
      const prev = feeByEmpresa.get(emp);
      if (!prev) {
        feeByEmpresa.set(emp, { totalFee: s.itemFee, contaId: s.contaBancariaId, primaryTx: s.tx });
      } else {
        prev.totalFee = Number((prev.totalFee + s.itemFee).toFixed(2));
        if (!prev.contaId && s.contaBancariaId) prev.contaId = s.contaBancariaId;
      }
    }

    const empEntries = Array.from(feeByEmpresa.entries());
    const cleanPayId = paymentId.replace(/[^a-zA-Z0-9]/g, "");

    for (let idx = 0; idx < empEntries.length; idx++) {
      const [emp, info] = empEntries[idx];
      if (info.totalFee <= 0) continue;

      const empSuffix = empEntries.length > 1 ? `_${makeSlug(emp, 10)}` : "";
      const feePaymentKey = `FEE_${paymentId}${empSuffix}`.slice(0, 100);
      const feeTxId = `tx_fee_${cleanPayId}${empSuffix}`.slice(0, 50);

      const [existingFeeRows] = await currentPool.query(
        `SELECT id FROM TransacoesFinanceiras
         WHERE tipo = 'despesa'
           AND (id = ? OR asaasPaymentId = ? OR ( ? = '' AND asaasPaymentId = ? ))
         LIMIT 1`,
        [feeTxId, feePaymentKey, empSuffix, `FEE_${paymentId}`]
      );

      if ((existingFeeRows as any[]).length === 0) {
        const feeContaId = info.contaId || (await resolveCompanyAsaasAccountId(emp, null));
        const feeDesc = isBulk
          ? `Taxa Asaas (${emp}) - Fatura Consolidada [Ref: ${paymentId}]`
          : `Taxa Asaas - Ref #${info.primaryTx.id} [Ref: ${paymentId}]`;

        await upsertTransacao({
          id: feeTxId,
          tipo: "despesa",
          categoria: "Taxas de Cobranças Bancárias",
          valor: info.totalFee,
          valorOriginal: info.totalFee,
          valorPago: info.totalFee,
          valorSaldo: 0,
          valorLiquido: info.totalFee,
          dataEmissao: paidDate,
          dataVencimento: paidDate,
          dataPagamento: paidDate,
          status: "pago",
          descricao: feeDesc,
          empresa: emp,
          clienteId: info.primaryTx.clienteId || null,
          fornecedorId: feeFornId,
          planoContasId: feePlanoId,
          centroCustoId: feeCentroId,
          contaBancariaId: feeContaId,
          tipoDocumento: "DD",
          metodoPagamento: billingLabel,
          origemPagamento: "ASAAS",
          asaasPaymentId: feePaymentKey,
          metadata: JSON.stringify({ webhookEvent: event, asaasPaymentId: paymentId, empresa: emp }),
        });
      }
    }
  }

  // Sync client financial status
  const clientIds = Array.from(new Set(allTxs.map((r) => r.clienteId).filter(Boolean)));
  if (clientIds.length === 1) {
    await syncClientFinancialStatus(clientIds[0]);
  } else if (clientIds.length > 1) {
    await syncMultipleClientsFinancialStatus(clientIds);
  }

  invalidateDbCache();
  if (io) {
    io.emit("asaas_payment_updated", {
      event,
      paymentId,
      externalReference: externalRef,
      transactionIds: allTxs.map((r) => r.id),
      clientIds,
      status: "pago",
    });
  }

  return { matched: allTxs.length, updated: unpaidTxs.length };
}

router.post("/asaas", async (req, res) => {
  const token = req.headers["asaas-access-token"];
  const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN || (await getConfigValue("asaas_webhook_token"));
  if (expectedToken && token !== expectedToken) {
    console.warn("[Asaas Webhook] Invalid webhook token received.");
    return res.status(401).json({ error: true, message: "Unauthorized token" });
  }

  const { id: webhookEventId, event, payment } = req.body || {};
  if (!event || !payment || !payment.id) {
    return res.status(400).json({ error: true, message: "Invalid payload" });
  }

  const paymentId = String(payment.id);
  const externalRef = payment.externalReference ? String(payment.externalReference) : "";

  console.log(`[Asaas Webhook] Event received: ${event} for payment: ${paymentId} (ref: ${externalRef})`);

  const currentPool = getDbPool();
  if (!currentPool) {
    return res.status(500).json({ error: true, message: "Database offline" });
  }

  // Idempotency check via AsaasWebhookEvents
  if (webhookEventId) {
    try {
      const [insRes]: any = await currentPool.query(
        `INSERT IGNORE INTO AsaasWebhookEvents (eventId, eventType, paymentId, externalReference, status, payload, processedAt)
         VALUES (?, ?, ?, ?, 'processed', ?, ?)`,
        [
          String(webhookEventId).slice(0, 120),
          String(event).slice(0, 60),
          paymentId.slice(0, 100),
          externalRef.slice(0, 120) || null,
          JSON.stringify(req.body),
          new Date().toISOString(),
        ]
      );
      if (insRes && insRes.affectedRows === 0) {
        console.log(`[Asaas Webhook] Duplicate event ignored: ${webhookEventId}`);
        return res.status(200).json({ received: true, duplicate: true });
      }
    } catch (idempErr) {
      console.warn("[Asaas Webhook] Idempotency log warning:", idempErr);
    }
  }

  try {
    // 1. Handle PAYMENT_RECEIVED / PAYMENT_CONFIRMED
    if (event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") {
      const io = (req.app as any)?.locals?.io;
      const result = await reconcileAsaasPaidPayment(payment, event, io);
      if (result.matched === 0) {
        return res.status(200).json({ received: true, matched: 0 });
      }
    }

    // 2. Handle PAYMENT_DELETED (clean up orphaned payment references on unpaid transactions)
    else if (event === "PAYMENT_DELETED") {
      await currentPool.query(
        `UPDATE TransacoesFinanceiras
         SET asaasPaymentId = NULL, asaasPaymentUrl = NULL, asaasBatchId = NULL
         WHERE asaasPaymentId = ? AND status != 'pago'`,
        [paymentId]
      );
      invalidateDbCache();
      console.log(`[Asaas Webhook] Cleared deleted payment reference ${paymentId} from unpaid transactions.`);
    }

    // 3. Handle PAYMENT_REFUNDED (revert paid status, restore original values, and remove gateway fee)
    else if (event === "PAYMENT_REFUNDED" || event === "PAYMENT_CHARGEBACK_REQUESTED") {
      const [affectedRows] = await currentPool.query(
        "SELECT id, clienteId, dataVencimento, valor, valorOriginal, metadata FROM TransacoesFinanceiras WHERE asaasPaymentId = ? AND tipo = 'receita'",
        [paymentId]
      );
      const txs = affectedRows as any[];
      const todayStr = new Date().toISOString().split("T")[0];

      for (const tx of txs) {
        const newStatus = tx.dataVencimento && tx.dataVencimento < todayStr ? "vencido" : "lancado";
        const restoredVal =
          tx.valorOriginal !== null && tx.valorOriginal !== undefined ? Number(tx.valorOriginal) : Number(tx.valor || 0);
        const meta = parseMetaSafe(tx.metadata);
        delete meta.paidViaAsaas;
        delete meta.manualOverride;
        delete meta.asaasPaidAt;
        delete meta.asaasPaidValue;
        delete meta.asaasNetValue;
        delete meta.asaasFee;

        await currentPool.query(
          `UPDATE TransacoesFinanceiras
           SET status = ?,
               dataPagamento = NULL,
               valor = ?,
               valorPago = 0,
               valorSaldo = ?,
               valorJuros = 0,
               valorMulta = 0,
               taxaGateway = 0,
               valorLiquido = NULL,
               gempConciliacaoStatus = NULL,
               origemPagamento = NULL,
               metadata = ?
           WHERE id = ?`,
          [newStatus, restoredVal, restoredVal, JSON.stringify(meta), tx.id]
        );
      }

      // Remove associated gateway fee(s) if registered
      await currentPool.query(
        "DELETE FROM TransacoesFinanceiras WHERE tipo = 'despesa' AND (asaasPaymentId LIKE ? OR descricao LIKE ?)",
        [`FEE_${paymentId}%`, `%${paymentId}%`]
      );

      const clientIds = Array.from(new Set(txs.map((r) => r.clienteId).filter(Boolean)));
      if (clientIds.length > 0) {
        await syncMultipleClientsFinancialStatus(clientIds);
      }

      invalidateDbCache();
      const io = (req.app as any)?.locals?.io;
      if (io) {
        io.emit("asaas_payment_updated", { event, paymentId, status: "estornado" });
      }
      console.log(`[Asaas Webhook] Reverted ${txs.length} transactions for refunded payment ${paymentId}.`);
    }
  } catch (err: any) {
    console.error("[Asaas Webhook] Error processing webhook database update:", err);
  }

  return res.status(200).json({ received: true });
});

export default router;
