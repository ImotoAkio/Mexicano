import crypto from "crypto";
import { Router } from "express";
import { requireAdminAuth, sensitiveLimiter, whatsappLimiter } from "./middlewares";
import {
  getNextCodigoOS,
  deleteManutencao,
  upsertManutencao,
  upsertTransacao,
  syncMultipleClientsFinancialStatus,
  getDbPool,
  invalidateDbCache,
  MEXICANO_INTERNAL_CLIENT_ID,
  parseManutencaoRow,
  logNotificacao,
  getConfigValue,
  updateBoatMaintenanceStatus
} from "../server-db";
import { generateClientMagicLink } from "../server-notifications-scheduler";
import { sendPushToClient } from "../server-push";
import { sendEvolutionText } from "./whatsapp.routes";
import { applyVoteToOS, ApprovalHttpError } from "../server-maintenance-approval";
import { getBoatCode, isAdministradoraClient } from "../src/utils/boatUtils";
import { getEligibleVotersForOS, getEffectiveQuorum, getPerQuotaEstimate } from "../src/utils/maintenanceApproval";
import { getOSBlockDuration } from "../src/utils/maintenanceFollowup";

function formatDateBR(iso?: string | null): string {
  if (!iso || typeof iso !== 'string') return '—';
  const ymdMatch = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('pt-BR');
}

function extractRequestOrigin(req: any): string | undefined {
  if (req?.headers?.origin) return String(req.headers.origin);
  if (req?.headers?.referer) {
    try {
      return new URL(String(req.headers.referer)).origin;
    } catch {}
  }
  return undefined;
}

function formatFirstName(fullName?: string | null): string {
  if (!fullName || typeof fullName !== 'string') return 'Cotista';
  const first = fullName.trim().split(/\s+/)[0];
  if (!first) return 'Cotista';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

function formatMoneyBR(val: number | string | null | undefined): string {
  return (Number(val) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function loadOSWithBoat(pool: any, osId: string) {
  const [osRows]: any = await pool.query("SELECT * FROM Manutencoes WHERE id = ? LIMIT 1", [osId]);
  if (!Array.isArray(osRows) || osRows.length === 0) return null;
  const os = parseManutencaoRow(osRows[0]);
  const [boatRows]: any = await pool.query(
    "SELECT id, nome, numero, modelo, tipo, donos FROM Embarcacoes WHERE id = ? LIMIT 1",
    [os.embarcacaoId]
  );
  const boat = Array.isArray(boatRows) && boatRows.length > 0 ? boatRows[0] : null;
  let boatDonos: string[] = [];
  if (boat?.donos) {
    try {
      const parsed = typeof boat.donos === 'string' ? JSON.parse(boat.donos) : boat.donos;
      if (Array.isArray(parsed)) boatDonos = parsed.filter(Boolean);
    } catch {}
  }
  return { os, boat, boatDonos };
}

const router = Router();

// Route: Operacional/Financeiro - Manutencoes
router.get("/next-code", requireAdminAuth, async (req, res) => {
  try {
    const code = await getNextCodigoOS();
    res.json({ success: true, code });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to generate OS code" });
  }
});

router.post("/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      await deleteManutencao(data.id);
      req.app.locals.io?.emit("manutencao_update", { action: "delete", id: data.id });
      return res.json({ success: true });
    }

    if (action === 'upsert') {
      const pool = getDbPool();
      if (!pool) throw new Error("MySQL Connection pool is offline.");

      const [prevRows]: any = await pool.query(
        "SELECT status FROM Manutencoes WHERE id = ? LIMIT 1",
        [data.id]
      );
      const previousStatus = Array.isArray(prevRows) && prevRows.length > 0 ? prevRows[0].status : null;

      await upsertManutencao(data);

      const [existingTrans] = await pool.query(
        "SELECT id, clienteId, status, asaasPaymentId, planoContasId, centroCustoId, contaBancariaId, empresa FROM TransacoesFinanceiras WHERE id LIKE ?",
        [`fin_manut_${data.id}%`]
      );
      const existingList = existingTrans as any[];
      const hasExisting = existingList.length > 0;
      const firstExisting = hasExisting ? existingList[0] : null;
      const hasPaidOrBoleto = existingList.some(t => t.status === 'pago' || Boolean(t.asaasPaymentId));

      const isConcluded = data.status === 'concluido';
      const isCancelledOrRejected = data.status === 'reprovado' || data.status === 'cancelado';
      const modalidade = data.modalidadeCobranca || 'rateio_cotistas';
      const isNoCost = modalidade === 'garantia_sem_custo';
      const shouldGenerate = isConcluded && !isNoCost && data.gerarFinanceiro !== false;
      let generatedTxIds: string[] = [];

      if (isCancelledOrRejected && hasExisting) {
        const clientsToSync = new Set<string>();
        const remainingIds: string[] = [];
        for (const t of existingList) {
          if (t.clienteId) clientsToSync.add(t.clienteId);
          if (t.status === 'pago' || Boolean(t.asaasPaymentId)) {
            remainingIds.push(t.id);
          }
        }

        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          await connection.query(
            "DELETE FROM TransacoesFinanceiras WHERE id LIKE ? AND status != 'pago' AND (asaasPaymentId IS NULL OR asaasPaymentId = '')",
            [`fin_manut_${data.id}%`]
          );
          await connection.query(
            "UPDATE Manutencoes SET transacoesGeradas = ? WHERE id = ?",
            [remainingIds.length > 0 ? JSON.stringify(remainingIds) : null, data.id]
          );
          await connection.commit();
        } catch (txErr) {
          await connection.rollback();
          throw txErr;
        } finally {
          connection.release();
        }

        generatedTxIds = remainingIds;
        if (clientsToSync.size > 0) {
          await syncMultipleClientsFinancialStatus(Array.from(clientsToSync));
        }
        invalidateDbCache();
      } else if (((!isConcluded && !isCancelledOrRejected && data.gerarFinanceiro === false) || (isConcluded && isNoCost)) && hasExisting && !hasPaidOrBoleto) {
        const clientsToSync = new Set<string>();
        for (const t of existingList) {
          if (t.clienteId) clientsToSync.add(t.clienteId);
        }

        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          await connection.query(
            "DELETE FROM TransacoesFinanceiras WHERE id LIKE ? AND status != 'pago' AND (asaasPaymentId IS NULL OR asaasPaymentId = '')",
            [`fin_manut_${data.id}%`]
          );
          await connection.query(
            "UPDATE Manutencoes SET transacoesGeradas = NULL WHERE id = ?",
            [data.id]
          );
          await connection.commit();
        } catch (txErr) {
          await connection.rollback();
          throw txErr;
        } finally {
          connection.release();
        }

        if (clientsToSync.size > 0) {
          await syncMultipleClientsFinancialStatus(Array.from(clientsToSync));
        }
        invalidateDbCache();
      } else if (shouldGenerate) {
        if (hasPaidOrBoleto || (previousStatus === 'concluido' && hasExisting)) {
          generatedTxIds = existingList.map(t => t.id);
          await pool.query(
            "UPDATE Manutencoes SET transacoesGeradas = ? WHERE id = ?",
            [generatedTxIds.length > 0 ? JSON.stringify(generatedTxIds) : null, data.id]
          );
          invalidateDbCache();
        } else {
          const baseValor = Number(data.valorRepassado) || Number(data.orcamento) || Number(data.custo) || 0;
          const custoDespesa = Number(data.custo) || 0;

          if (baseValor > 0 || (data.mecanico && custoDespesa > 0)) {
            const clientsToSync = new Set<string>();
            for (const t of existingList) {
              if (t.clienteId) clientsToSync.add(t.clienteId);
            }

            const [boatRows]: any = await pool.query(
              "SELECT * FROM Embarcacoes WHERE id = ? LIMIT 1",
              [data.embarcacaoId]
            );
            const boat = Array.isArray(boatRows) && boatRows.length > 0 ? boatRows[0] : null;
            let boatDonos: string[] = [];
            if (boat?.donos) {
              try {
                const parsed = typeof boat.donos === 'string' ? JSON.parse(boat.donos) : boat.donos;
                if (Array.isArray(parsed)) boatDonos = parsed.filter(Boolean);
              } catch {}
            }

            const boatLabel = boat ? (boat.numero || boat.nome || '') : '';
            const dueDate = data.dataConclusao
              ? String(data.dataConclusao).split('T')[0]
              : new Date().toISOString().split('T')[0];

            // ─── Transação SQL: garante atomicidade entre DELETE, INSERTs e vínculo na OS ───
            const connection = await pool.getConnection();
            try {
              await connection.beginTransaction();

              await connection.query(
                "DELETE FROM TransacoesFinanceiras WHERE id LIKE ? AND status != 'pago' AND (asaasPaymentId IS NULL OR asaasPaymentId = '')",
                [`fin_manut_${data.id}%`]
              );

              const transacaoBaseId = `fin_manut_${data.id}`;
              const finalPlano = data.planoContasId || (firstExisting ? firstExisting.planoContasId : undefined);
              const finalCentro = data.centroCustoId || (firstExisting ? firstExisting.centroCustoId : undefined);
              const finalConta = data.contaBancariaId || (firstExisting ? firstExisting.contaBancariaId : undefined);
              const finalEmpresa = data.empresa || (firstExisting ? firstExisting.empresa : 'Marina');
              const osTitle = data.tituloChamado || data.titulo || 'Serviço Náutico';
              const osCode = data.codigoOS || String(data.id).substring(0, 6);
              const cleanDesc = `Manutenção ${osCode} — ${osTitle}${boatLabel ? ` (${boatLabel})` : ''}`;

              const transacaoBase = {
                id: transacaoBaseId,
                tipo: 'receita',
                categoria: 'Serviços/Manutenção',
                valor: baseValor,
                dataVencimento: dueDate,
                status: 'lancado',
                descricao: cleanDesc,
                embarcacaoId: data.embarcacaoId,
                planoContasId: finalPlano,
                centroCustoId: finalCentro,
                contaBancariaId: finalConta,
                createdAt: new Date().toISOString(),
                empresa: finalEmpresa
              };

              if (baseValor > 0) {
                if (modalidade === 'dano_individual') {
                  const responsibleId =
                    data.clienteResponsavelDanoId ||
                    (Array.isArray(data.cotistasSelecionados) && data.cotistasSelecionados.length > 0
                      ? data.cotistasSelecionados[0]
                      : null) ||
                    boat?.clienteId ||
                    data.clienteId ||
                    null;

                  if (responsibleId) {
                    const rawSplitId = `${transacaoBaseId}_${responsibleId}`;
                    const splitId = rawSplitId.length <= 120
                      ? rawSplitId
                      : `${transacaoBaseId}_${crypto.createHash("sha1").update(String(responsibleId)).digest("hex").slice(0, 12)}`.slice(0, 120);
                    const splitData = {
                      ...transacaoBase,
                      id: splitId,
                      clienteId: responsibleId,
                      valor: Number(baseValor.toFixed(2)),
                      descricao: `${transacaoBase.descricao} | Ressarcimento Individual (Dano/Avaria)`
                    };
                    await upsertTransacao(splitData, connection);
                    generatedTxIds.push(splitId);
                    clientsToSync.add(responsibleId);
                  }
                } else {
                  const defaultDonos = data.incluirCotaAdministradora
                    ? boatDonos
                    : boatDonos.filter(id => id !== MEXICANO_INTERNAL_CLIENT_ID);
                  const targetDonos = Array.isArray(data.cotistasSelecionados) && data.cotistasSelecionados.length > 0
                    ? data.cotistasSelecionados
                    : defaultDonos;

                  if (targetDonos.length > 0) {
                    const numDonos = targetDonos.length;
                    const valorRateado = Number((baseValor / numDonos).toFixed(2));

                    for (const donoId of targetDonos) {
                      const rawSplitId = `${transacaoBaseId}_${donoId}`;
                      const splitId = rawSplitId.length <= 120
                        ? rawSplitId
                        : `${transacaoBaseId}_${crypto.createHash("sha1").update(String(donoId)).digest("hex").slice(0, 12)}`.slice(0, 120);
                      const splitData = {
                        ...transacaoBase,
                        id: splitId,
                        clienteId: donoId,
                        valor: valorRateado,
                        descricao: `${transacaoBase.descricao} | Rateio (${numDonos === 1 ? 'Integral' : `1/${numDonos}`})`
                      };
                      await upsertTransacao(splitData, connection);
                      generatedTxIds.push(splitId);
                      clientsToSync.add(donoId);
                    }
                  } else {
                    const fbClienteId = boat?.clienteId || data.clienteId || null;
                    if (fbClienteId) {
                      await upsertTransacao({ ...transacaoBase, clienteId: fbClienteId }, connection);
                      generatedTxIds.push(transacaoBaseId);
                      clientsToSync.add(fbClienteId);
                    }
                  }
                }
              }

              // --- Despesa do Mecânico ---
              if (data.mecanico && custoDespesa > 0) {
                const mechanicDesc = `Pagamento Ref. OS #${osCode} - Mecânico`;
                const despesaData = {
                  id: `${transacaoBaseId}_desp`,
                  tipo: 'despesa',
                  categoria: 'Serviços/Manutenção (Custo)',
                  valor: custoDespesa,
                  dataVencimento: dueDate,
                  status: 'lancado',
                  descricao: mechanicDesc,
                  embarcacaoId: data.embarcacaoId,
                  fornecedorId: data.mecanico,
                  planoContasId: finalPlano,
                  centroCustoId: finalCentro,
                  contaBancariaId: finalConta,
                  empresa: finalEmpresa,
                  createdAt: new Date().toISOString()
                };
                await upsertTransacao(despesaData, connection);
              }

              await connection.query(
                "UPDATE Manutencoes SET transacoesGeradas = ? WHERE id = ?",
                [generatedTxIds.length > 0 ? JSON.stringify(generatedTxIds) : null, data.id]
              );

              await connection.commit();
            } catch (txErr) {
              await connection.rollback();
              throw txErr;
            } finally {
              connection.release();
            }

            if (clientsToSync.size > 0) {
              await syncMultipleClientsFinancialStatus(Array.from(clientsToSync));
            }
            invalidateDbCache();
          }
        }
      }

      req.app.locals.io?.emit("manutencao_update", { action: "upsert", id: data.id, status: data.status });
      return res.json({ success: true, transacoesGeradas: generatedTxIds });
    }

    return res.status(400).json({ error: true, message: `Unsupported action: ${action}` });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save manutencao" });
  }
});

interface DispatchResultItem {
  clienteId: string;
  clienteNome: string;
  telefone: string | null;
  status: 'enviado' | 'erro' | 'sem_telefone';
  magicLink: string;
  error?: string;
}

async function dispatchPrivateOSMessages(params: {
  pool: any;
  req: any;
  os: any;
  boat: any;
  targetIds: string[];
  notifTipo: 'manutencao_aprovacao' | 'manutencao_status';
  rawTemplate: string;
  placeholders: Record<string, string>;
  ensureApprovalLink: boolean;
  instanceName: string;
  pushPayload?: { title: string; body: string; tag: string };
}) {
  const {
    pool,
    req,
    os,
    boat,
    targetIds,
    notifTipo,
    rawTemplate,
    placeholders,
    ensureApprovalLink,
    instanceName,
    pushPayload,
  } = params;

  const [clientRows]: any = await pool.query(
    "SELECT id, nome, telefone FROM Clientes WHERE id IN (?)",
    [targetIds]
  );
  const clientMap = new Map<string, any>();
  for (const row of clientRows || []) {
    clientMap.set(row.id, row);
  }

  const requestOrigin = extractRequestOrigin(req);
  const results: DispatchResultItem[] = [];
  let sentCount = 0;
  let failedCount = 0;
  let skippedNoPhone = 0;

  for (const cid of targetIds) {
    const cli = clientMap.get(cid);
    const cliName = cli?.nome || 'Cotista';
    const cliFirstName = formatFirstName(cliName);
    const magicLink = await generateClientMagicLink(cid, cliName, `os:${os.id}`, requestOrigin);

    let msg = rawTemplate;
    if (ensureApprovalLink && !msg.includes('{link_aprovacao}')) {
      msg = `${msg.trim()}\n\n👉 Aprovar ou recusar com 1 toque:\n{link_aprovacao}`;
    }

    const tokenMap: Record<string, string> = {
      ...placeholders,
      cliente: cliFirstName,
      cliente_completo: cliName,
      barco: placeholders.barco || getBoatCode(boat),
      link_aprovacao: magicLink,
      link_acompanhamento: magicLink,
      link: magicLink,
    };

    for (const [k, v] of Object.entries(tokenMap)) {
      msg = msg.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
    }

    const phone = cli?.telefone ? String(cli.telefone).trim() : '';
    if (!phone) {
      skippedNoPhone++;
      results.push({
        clienteId: cid,
        clienteNome: cliName,
        telefone: null,
        status: 'sem_telefone',
        magicLink,
      });
      continue;
    }

    const waRes = await sendEvolutionText(phone, msg, instanceName);
    await logNotificacao({
      tipo: notifTipo,
      referenciaId: os.id,
      clienteId: cid,
      clienteNome: cliName,
      telefone: phone,
      mensagem: msg,
      status: waRes.success ? 'sucesso' : 'erro',
      erro: waRes.success ? undefined : waRes.message,
    }).catch(() => null);

    if (pushPayload) {
      sendPushToClient(cid, {
        title: pushPayload.title,
        body: pushPayload.body,
        url: magicLink,
        tag: pushPayload.tag,
        requireInteraction: true,
      }).catch(() => 0);
    }

    if (waRes.success) {
      sentCount++;
      results.push({
        clienteId: cid,
        clienteNome: cliName,
        telefone: phone,
        status: 'enviado',
        magicLink,
      });
    } else {
      failedCount++;
      results.push({
        clienteId: cid,
        clienteNome: cliName,
        telefone: phone,
        status: 'erro',
        magicLink,
        error: waRes.message,
      });
    }
  }

  return { sentCount, failedCount, skippedNoPhone, results };
}

// Disparo privado individual de orçamento p/ aprovação dos cotistas (sem grupo)
router.post("/:id/enviar-aprovacao", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const loaded = await loadOSWithBoat(pool, req.params.id);
    if (!loaded) return res.status(404).json({ error: true, message: "Ordem de Serviço não encontrada." });
    const { os, boat, boatDonos } = loaded;

    if (os.modalidadeCobranca === 'garantia_sem_custo') {
      return res.status(400).json({
        error: true,
        message: "OS em modalidade Garantia / Sem Custo não requer disparo de aprovação financeira aos cotistas."
      });
    }

    const allEligible = getEligibleVotersForOS(os, boatDonos);
    if (allEligible.length === 0) {
      return res.status(400).json({
        error: true,
        message: "Nenhum cotista elegível encontrado para esta Ordem de Serviço."
      });
    }

    let targetIds = [...allEligible];
    if (Array.isArray(req.body?.clienteIds) && req.body.clienteIds.length > 0) {
      const requested = new Set(req.body.clienteIds.map(String));
      targetIds = targetIds.filter(id => requested.has(id));
    }
    if (req.body?.onlyPending === true) {
      const votedIds = new Set(
        (Array.isArray(os.aprovacoesCotistas) ? os.aprovacoesCotistas : [])
          .filter((v: any) => v?.clienteId)
          .map((v: any) => String(v.clienteId))
      );
      targetIds = targetIds.filter(id => !votedIds.has(id));
    }

    if (targetIds.length === 0) {
      return res.status(400).json({
        error: true,
        message: req.body?.onlyPending
          ? "Todos os cotistas elegíveis já registraram voto neste orçamento."
          : "Nenhum destinatário válido selecionado para envio."
      });
    }

    const boatCode = getBoatCode(boat);
    const osTitle = os.tituloChamado || os.titulo || 'Serviço de Manutenção';
    const osCode = os.codigoOS || os.id.slice(0, 8);
    const estimate = getPerQuotaEstimate(os, boatDonos);
    const quorumMin = getEffectiveQuorum(os, allEligible.length);

    const defaultTemplate =
      `Olá, *{cliente}*! 📋\n\n` +
      `A embarcação *{barco}* tem um orçamento da O.S. *{codigo_os}* aguardando sua aprovação:\n` +
      `• Serviço: *{servico}*\n` +
      `• Valor total: *R$ {valor_total}*\n` +
      `• Sua cota estimada: *R$ {valor_cota}*\n` +
      `• Quórum mínimo: *{quorum}*\n\n` +
      `👉 Aprovar ou recusar com 1 toque pelo Portal:\n{link_aprovacao}`;

    const configuredTemplate = !req.body?.template
      ? await getConfigValue('whatsapp_maint_template_aprovacao').catch(() => null)
      : null;

    const rawTemplate =
      (typeof req.body?.template === 'string' && req.body.template.trim()) ||
      (configuredTemplate && configuredTemplate.trim()) ||
      defaultTemplate;

    const instanceName =
      (typeof req.body?.instance === 'string' && req.body.instance.trim()) ||
      'pecas_servicos';

    const dispatch = await dispatchPrivateOSMessages({
      pool,
      req,
      os,
      boat,
      targetIds,
      notifTipo: 'manutencao_aprovacao',
      rawTemplate,
      ensureApprovalLink: true,
      instanceName,
      placeholders: {
        barco: boatCode,
        codigo_os: osCode,
        servico: osTitle,
        valor_total: formatMoneyBR(estimate.total),
        valor_cota: formatMoneyBR(estimate.perQuota),
        quorum: `${quorumMin} ${quorumMin === 1 ? 'sócio' : 'sócios'}`,
      },
      pushPayload: {
        title: `Aprovação pendente — ${boatCode}`,
        body: `${osTitle} • Sua cota estimada: R$ ${formatMoneyBR(estimate.perQuota)}`,
        tag: `os-aprov-${os.id}`,
      },
    });

    const nowIso = new Date().toISOString();
    const actorName = (req as any).user?.nome || (req as any).user?.username || 'Peças & Serviços';
    const nextTimeline = [
      ...(Array.isArray(os.timeline) ? os.timeline : []),
      {
        id: `tl_wa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipo: 'whatsapp',
        autor: actorName,
        visivelCliente: false,
        data: nowIso,
        mensagem: `Solicitação privada de aprovação enviada via WhatsApp para ${targetIds.length} cotista(s) (${dispatch.sentCount} enviado(s), ${dispatch.skippedNoPhone} sem telefone).`,
      },
    ];
    const nextDataEnvio = os.dataEnvioOrcamento || nowIso;
    const nextUltimoRetornoEm = dispatch.sentCount > 0 ? nowIso : (os.ultimoRetornoClienteEm || null);
    const nextUltimoRetornoResumo =
      dispatch.sentCount > 0
        ? `Orçamento enviado no privado para aprovação (${dispatch.sentCount} cotista(s)).`
        : (os.ultimoRetornoResumo || null);

    await pool.query(
      `UPDATE Manutencoes
       SET dataEnvioOrcamento = ?,
           timeline = ?,
           ultimoRetornoClienteEm = ?,
           ultimoRetornoResumo = ?
       WHERE id = ?`,
      [nextDataEnvio, JSON.stringify(nextTimeline), nextUltimoRetornoEm, nextUltimoRetornoResumo, os.id]
    );
    invalidateDbCache();
    req.app.locals.io?.emit("manutencao_update", { action: "upsert", id: os.id, status: os.status });

    return res.json({
      success: true,
      ...dispatch,
      dataEnvioOrcamento: nextDataEnvio,
    });
  } catch (err: any) {
    console.error("Erro ao enviar solicitação privada de aprovação:", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao disparar aprovação privada." });
  }
});

// Disparo privado de status/acompanhamento para os cotistas da OS (sem exposição no grupo)
router.post("/:id/notificar-privado", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const loaded = await loadOSWithBoat(pool, req.params.id);
    if (!loaded) return res.status(404).json({ error: true, message: "Ordem de Serviço não encontrada." });
    const { os, boat, boatDonos } = loaded;

    let targetIds = getEligibleVotersForOS(os, boatDonos);
    if (targetIds.length === 0) {
      const poolFallback = Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.length > 0
        ? os.cotistasSelecionados
        : boatDonos;
      targetIds = Array.from(new Set(
        (poolFallback || []).filter((id: any) => id && !isAdministradoraClient(String(id)))
      )) as string[];
      if (targetIds.length === 0 && os.clienteId && !isAdministradoraClient(os.clienteId)) {
        targetIds = [os.clienteId];
      }
    }

    if (Array.isArray(req.body?.clienteIds) && req.body.clienteIds.length > 0) {
      const requested = new Set(req.body.clienteIds.map(String));
      targetIds = targetIds.filter(id => requested.has(id));
    }

    if (targetIds.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhum cotista encontrado para esta Ordem de Serviço." });
    }

    const tipo = (req.body?.tipo || 'custom') as 'inicio' | 'aguardando_peca' | 'conclusao' | 'custom';
    const boatCode = getBoatCode(boat);
    const osTitle = os.tituloChamado || os.titulo || 'Serviço de Manutenção';
    const osCode = os.codigoOS || os.id.slice(0, 8);
    const prazoStr = formatDateBR(os.prazoEntrega || os.previsaoTermino);

    let defaultTemplate =
      `Olá, *{cliente}*! 🛠️\nAtualização da O.S. *{codigo_os}* na embarcação *{barco}* (*{servico}*).\n\n👉 Acompanhe pelo Portal:\n{link_acompanhamento}`;
    let configKey: string | null = null;
    if (tipo === 'inicio') {
      configKey = 'whatsapp_maint_template_inicio';
      defaultTemplate =
        `Olá, *{cliente}*! 🛠️\nOs serviços de manutenção (*{servico}*, O.S. *{codigo_os}*) na sua embarcação *{barco}* foram iniciados.\n\n👉 Acompanhe pelo Portal:\n{link_acompanhamento}`;
    } else if (tipo === 'aguardando_peca') {
      defaultTemplate =
        `Olá, *{cliente}*! 📦\nA O.S. *{codigo_os}* (*{servico}*) da embarcação *{barco}* está aguardando chegada de peça/agendamento.\n\n👉 Acompanhe pelo Portal:\n{link_acompanhamento}`;
    } else if (tipo === 'conclusao') {
      configKey = 'whatsapp_maint_template_conclusao';
      defaultTemplate =
        `Olá, *{cliente}*! ✅\nOs serviços de manutenção (*{servico}*, O.S. *{codigo_os}*) na sua embarcação *{barco}* foram concluídos com sucesso!\n\n👉 Veja os detalhes no Portal:\n{link_acompanhamento}`;
    }

    const configuredTemplate = !req.body?.template && configKey
      ? await getConfigValue(configKey).catch(() => null)
      : null;

    const rawTemplate =
      (typeof req.body?.template === 'string' && req.body.template.trim()) ||
      (configuredTemplate && configuredTemplate.trim()) ||
      defaultTemplate;

    const instanceName =
      (typeof req.body?.instance === 'string' && req.body.instance.trim()) ||
      'pecas_servicos';

    const dispatch = await dispatchPrivateOSMessages({
      pool,
      req,
      os,
      boat,
      targetIds,
      notifTipo: 'manutencao_status',
      rawTemplate,
      ensureApprovalLink: false,
      instanceName,
      placeholders: {
        barco: boatCode,
        codigo_os: osCode,
        servico: osTitle,
        prazo: prazoStr,
      },
    });

    const nowIso = new Date().toISOString();
    const actorName = (req as any).user?.nome || (req as any).user?.username || 'Peças & Serviços';
    const nextTimeline = [
      ...(Array.isArray(os.timeline) ? os.timeline : []),
      {
        id: `tl_wa_st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipo: 'whatsapp',
        autor: actorName,
        visivelCliente: false,
        data: nowIso,
        mensagem: `Notificação privada (${tipo}) enviada via WhatsApp para ${targetIds.length} cotista(s) (${dispatch.sentCount} enviado(s)).`,
      },
    ];

    const nextUltimoRetornoEm = dispatch.sentCount > 0 ? nowIso : (os.ultimoRetornoClienteEm || null);
    const nextUltimoRetornoResumo =
      dispatch.sentCount > 0
        ? `Atualização (${tipo}) enviada via WhatsApp para ${dispatch.sentCount} cotista(s).`
        : (os.ultimoRetornoResumo || null);

    await pool.query(
      `UPDATE Manutencoes
       SET timeline = ?,
           ultimoRetornoClienteEm = ?,
           ultimoRetornoResumo = ?
       WHERE id = ?`,
      [JSON.stringify(nextTimeline), nextUltimoRetornoEm, nextUltimoRetornoResumo, os.id]
    );
    invalidateDbCache();
    req.app.locals.io?.emit("manutencao_update", { action: "upsert", id: os.id, status: os.status });

    return res.json({ success: true, ...dispatch });
  } catch (err: any) {
    console.error("Erro ao notificar cotistas no privado:", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao enviar notificação privada." });
  }
});

// Registro manual de voto pelo operador de Peças & Serviços com checagem atômica de quórum
router.post("/:id/registrar-voto-manual", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const { clienteId, decisao, comentario, targetStageOnQuorum } = req.body || {};
    if (!clienteId || typeof clienteId !== 'string') {
      return res.status(400).json({ error: true, message: "clienteId é obrigatório." });
    }
    if (decisao !== 'aprovado' && decisao !== 'reprovado') {
      return res.status(400).json({ error: true, message: "Decisão inválida (use 'aprovado' ou 'reprovado')." });
    }

    const [cliRows]: any = await pool.query("SELECT id, nome FROM Clientes WHERE id = ? LIMIT 1", [clienteId]);
    if (!Array.isArray(cliRows) || cliRows.length === 0) {
      return res.status(404).json({ error: true, message: "Cliente não encontrado." });
    }

    const actorName = (req as any).user?.nome || (req as any).user?.username || 'Peças & Serviços';
    const result = await applyVoteToOS({
      osId: req.params.id,
      clienteId,
      clienteNome: cliRows[0].nome || 'Cotista',
      decisao,
      comentario: typeof comentario === 'string' ? comentario : undefined,
      canal: 'manual',
      actorName,
      targetStageOnQuorum: targetStageOnQuorum === 'aguardando_peca' ? 'aguardando_peca' : 'em_execucao',
      allowAdminOverride: true,
    });

    req.app.locals.io?.emit("manutencao_update", { action: "upsert", id: req.params.id, status: result.os.status });
    return res.json({
      success: true,
      manutencao: result.os,
      quorum: result.quorum,
      autoApproved: result.autoApproved,
    });
  } catch (err: any) {
    if (err instanceof ApprovalHttpError) {
      return res.status(err.statusCode).json({ error: true, message: err.message });
    }
    console.error("Erro ao registrar voto manual na OS:", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar voto manual." });
  }
});

// Registro de retorno estruturado aos cotistas (atualiza previsão, próximo retorno, portal e WhatsApp privado opcional)
router.post("/:id/registrar-retorno", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const pool = getDbPool();
    if (!pool) return res.status(500).json({ error: true, message: "Banco de dados offline." });

    const loaded = await loadOSWithBoat(pool, req.params.id);
    if (!loaded) return res.status(404).json({ error: true, message: "Ordem de Serviço não encontrada." });
    const { os, boat, boatDonos } = loaded;

    const rawMsg = typeof req.body?.mensagem === 'string' ? req.body.mensagem.trim() : '';
    if (!rawMsg) {
      return res.status(400).json({ error: true, message: "Informe a mensagem de retorno ao cliente." });
    }
    const cleanMsg = rawMsg.slice(0, 1500);
    const resumo = cleanMsg.slice(0, 400);

    let nextPrazo: string | null = (os.prazoEntrega || os.previsaoTermino || null) as string | null;
    if (req.body?.prazoEntrega !== undefined) {
      const candidate = req.body.prazoEntrega ? String(req.body.prazoEntrega).trim().slice(0, 10) : '';
      nextPrazo = /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : null;
    }

    let nextProximoRetorno: string | null = os.proximoRetornoClienteEm || null;
    if (req.body?.proximoRetornoClienteEm !== undefined) {
      const candidate = req.body.proximoRetornoClienteEm
        ? String(req.body.proximoRetornoClienteEm).trim().slice(0, 10)
        : '';
      nextProximoRetorno = /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : null;
    }

    const enviarWhatsApp = req.body?.enviarWhatsApp === true;
    let dispatch: Awaited<ReturnType<typeof dispatchPrivateOSMessages>> | null = null;

    if (enviarWhatsApp) {
      let targetIds = getEligibleVotersForOS(os, boatDonos);
      if (targetIds.length === 0) {
        const poolFallback = Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.length > 0
          ? os.cotistasSelecionados
          : boatDonos;
        targetIds = Array.from(new Set(
          (poolFallback || []).filter((id: any) => id && !isAdministradoraClient(String(id)))
        )) as string[];
        if (targetIds.length === 0 && os.clienteId && !isAdministradoraClient(os.clienteId)) {
          targetIds = [os.clienteId];
        }
      }

      if (Array.isArray(req.body?.clienteIds) && req.body.clienteIds.length > 0) {
        const requested = new Set(req.body.clienteIds.map(String));
        targetIds = targetIds.filter(id => requested.has(id));
      }

      if (targetIds.length === 0) {
        return res.status(400).json({ error: true, message: "Nenhum cotista encontrado para envio via WhatsApp." });
      }

      const boatCode = getBoatCode(boat);
      const osTitle = os.tituloChamado || os.titulo || 'Serviço de Manutenção';
      const osCode = os.codigoOS || os.id.slice(0, 8);
      const blockInfo = getOSBlockDuration(os);

      const lines: string[] = [
        `Olá, *{cliente}*! 👋`,
        `Atualização sobre a embarcação *{barco}* (O.S. *{codigo_os}* — *{servico}*):`,
        ``,
        cleanMsg,
      ];
      if (blockInfo.isBlockingNow) {
        lines.push(``, `⏱️ Status da agenda: *${blockInfo.label}*`);
      }
      if (nextPrazo) {
        lines.push(`${blockInfo.isBlockingNow ? '' : '\n'}📅 Previsão de liberação/entrega: *${formatDateBR(nextPrazo)}*`);
      }
      lines.push(``, `👉 Acompanhe pelo Portal:\n{link_acompanhamento}`);

      const instanceName =
        (typeof req.body?.instance === 'string' && req.body.instance.trim()) ||
        'pecas_servicos';

      dispatch = await dispatchPrivateOSMessages({
        pool,
        req,
        os,
        boat,
        targetIds,
        notifTipo: 'manutencao_status',
        rawTemplate: lines.join('\n'),
        ensureApprovalLink: false,
        instanceName,
        placeholders: {
          barco: boatCode,
          codigo_os: osCode,
          servico: osTitle,
          prazo: formatDateBR(nextPrazo),
        },
        pushPayload: {
          title: `Atualização da embarcação ${boatCode}`,
          body: nextPrazo ? `${resumo.slice(0, 120)} • Previsão: ${formatDateBR(nextPrazo)}` : resumo.slice(0, 160),
          tag: `os-ret-${os.id}`,
        },
      });
    }

    const nowIso = new Date().toISOString();
    const actorName = (req as any).user?.nome || (req as any).user?.username || 'Peças & Serviços';
    const prevPrazo = String(os.prazoEntrega || os.previsaoTermino || '').trim().slice(0, 10) || null;
    const prazoSuffix = nextPrazo && nextPrazo !== prevPrazo ? ` (Previsão de entrega: ${formatDateBR(nextPrazo)})` : '';

    const nextTimeline = [
      ...(Array.isArray(os.timeline) ? os.timeline : []),
      {
        id: `tl_ret_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipo: 'retorno',
        autor: actorName,
        visivelCliente: true,
        data: nowIso,
        mensagem: `${cleanMsg}${prazoSuffix}`,
      },
    ];

    await pool.query(
      `UPDATE Manutencoes
       SET prazoEntrega = ?,
           previsaoTermino = ?,
           ultimoRetornoClienteEm = ?,
           ultimoRetornoResumo = ?,
           proximoRetornoClienteEm = ?,
           timeline = ?
       WHERE id = ?`,
      [nextPrazo, nextPrazo, nowIso, resumo, nextProximoRetorno, JSON.stringify(nextTimeline), os.id]
    );

    await updateBoatMaintenanceStatus(pool, os.embarcacaoId);
    invalidateDbCache();

    const [updatedRows]: any = await pool.query("SELECT * FROM Manutencoes WHERE id = ? LIMIT 1", [os.id]);
    const updatedOS = Array.isArray(updatedRows) && updatedRows.length > 0 ? parseManutencaoRow(updatedRows[0]) : os;

    req.app.locals.io?.emit("manutencao_update", { action: "upsert", id: os.id, status: updatedOS.status });
    req.app.locals.io?.emit("boat_update", { action: "upsert", id: os.embarcacaoId });

    return res.json({
      success: true,
      manutencao: updatedOS,
      dispatch,
    });
  } catch (err: any) {
    console.error("Erro ao registrar retorno aos clientes:", err);
    return res.status(500).json({ error: true, message: err.message || "Falha ao registrar retorno ao cliente." });
  }
});

export default router;
