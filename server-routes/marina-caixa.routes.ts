import { Router } from "express";
import { requireMarinaManagerOrAdminAuth, sensitiveLimiter } from "./middlewares";
import {
  getCaixaMarinaTransacoes,
  upsertTransacao,
  upsertCaixaMarinaTransacao,
  deleteCaixaMarinaTransacao,
  devolverColetesCaixaMarina,
  getCaixaMarinaFechamento,
  salvarCaixaMarinaFechamento,
  getAbastecimentosPendentesCaixa,
  syncReservationFuelToFinance,
  syncClientFinancialStatus,
  invalidateDbCache,
  invalidateTransacoesCache
} from "../server-db";
import { getDbPool } from "../server-db";
import { getFuelPrice } from "../src/utils/constants";
import { dispatchMarinaOperadorEvent, getTodayBrasilia } from "../server-marina-notifications";

async function handleUpsert(item: any) {
  await upsertCaixaMarinaTransacao(item);

  const currentPool = getDbPool();
  if (!currentPool) return;

  const isFaturado = item.formaPagamento === 'faturado';
  const tfId = `tf_cx_${item.id}`;
  const tfStatus = isFaturado ? 'aguardando_aprovacao' : 'pago';
  const tfConferenciaStatus = isFaturado ? 'pendente' : null;
  const todayYmd = getTodayBrasilia();
  const tfDataPagamento = isFaturado ? null : (item.data || todayYmd);
  const tfTipo = item.tipo === 'entrada' ? 'receita' : 'despesa';
  const valorNum = Number(item.valor || 0);
  const valorPagoNum = isFaturado ? 0 : valorNum;
  const valorSaldoNum = isFaturado ? valorNum : 0;
  
  let desc = item.descricao || 'Operação de Caixa Marina';
  if (isFaturado) {
      desc += ' (Pendurado)';
  } else {
      desc += ` (${item.formaPagamento})`;
  }

  const categoriaStr = item.categoria || 'Caixa Marina';
  const emissao = item.data || todayYmd;
  const vencimento = item.dataVencimento || item.data || todayYmd;
  const operadorRegistro = item.registradoPor || 'Caixa Marina';
  const createdAt = new Date().toISOString();
  const empresaDestino = isFaturado && categoriaStr === 'combustivel' ? 'Vale Administradora' : 'Marina Velho Chico';
  const metaJson = isFaturado
    ? JSON.stringify({
        ...(item.combustivelLitros ? { litros: Number(item.combustivelLitros) } : {}),
        sendToGempRequested: true,
        conferencia: {
          status: 'pendente',
          origem: categoriaStr === 'combustivel' ? 'MARINA_COMBUSTIVEL' : 'MARINA_CAIXA',
          empresaOrigem: 'Marina Velho Chico',
          empresaDestinoSugerida: empresaDestino,
          enviarAoGempAposAprovacao: true,
          solicitadoPor: item.registradoPor || 'Caixa Marina',
          solicitadoEm: createdAt,
          ...(item.combustivelLitros ? { litros: Number(item.combustivelLitros) } : {}),
        },
      })
    : null;

  await (currentPool as any).query(
    `INSERT INTO TransacoesFinanceiras (
      id, tipo, categoria, descricao, valor, valorOriginal, valorPago, valorSaldo, dataEmissao, dataVencimento, dataPagamento, status, metodoPagamento, conferenciaStatus, metadata, clienteId, embarcacaoId, reservaId, comprovante, origemPagamento, empresa, operador, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      descricao = VALUES(descricao),
      valor = VALUES(valor),
      valorOriginal = COALESCE(TransacoesFinanceiras.valorOriginal, VALUES(valorOriginal)),
      valorPago = CASE WHEN TransacoesFinanceiras.conferenciaStatus IN ('aprovado', 'rejeitado') THEN TransacoesFinanceiras.valorPago ELSE VALUES(valorPago) END,
      valorSaldo = CASE WHEN TransacoesFinanceiras.conferenciaStatus IN ('aprovado', 'rejeitado') THEN TransacoesFinanceiras.valorSaldo ELSE VALUES(valorSaldo) END,
      clienteId = VALUES(clienteId),
      embarcacaoId = VALUES(embarcacaoId),
      reservaId = COALESCE(VALUES(reservaId), TransacoesFinanceiras.reservaId),
      comprovante = COALESCE(VALUES(comprovante), TransacoesFinanceiras.comprovante),
      origemPagamento = COALESCE(TransacoesFinanceiras.origemPagamento, VALUES(origemPagamento)),
      dataEmissao = VALUES(dataEmissao),
      dataVencimento = VALUES(dataVencimento),
      dataPagamento = VALUES(dataPagamento),
      metodoPagamento = VALUES(metodoPagamento),
      operador = COALESCE(VALUES(operador), TransacoesFinanceiras.operador),
      status = CASE WHEN TransacoesFinanceiras.conferenciaStatus IN ('aprovado', 'rejeitado') THEN TransacoesFinanceiras.status ELSE VALUES(status) END,
      conferenciaStatus = CASE WHEN TransacoesFinanceiras.conferenciaStatus IN ('aprovado', 'rejeitado') THEN TransacoesFinanceiras.conferenciaStatus ELSE VALUES(conferenciaStatus) END,
      metadata = CASE WHEN TransacoesFinanceiras.conferenciaStatus IN ('aprovado', 'rejeitado') THEN TransacoesFinanceiras.metadata ELSE COALESCE(VALUES(metadata), TransacoesFinanceiras.metadata) END,
      tipo = VALUES(tipo)`,
    [
      tfId, tfTipo, categoriaStr, desc, valorNum, valorNum, valorPagoNum, valorSaldoNum,
      emissao, vencimento, tfDataPagamento, tfStatus, item.formaPagamento || null, tfConferenciaStatus, metaJson,
      item.clienteId || null,
      item.embarcacaoId || null,
      item.reservaId || null,
      item.comprovanteUrl || null,
      'CAIXA_MARINA',
      empresaDestino,
      operadorRegistro,
      createdAt
    ]
  );

  invalidateTransacoesCache();
  if (item.clienteId) {
    await syncClientFinancialStatus(item.clienteId).catch(() => {});
  }
}

const router = Router();

router.get("/transacoes", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const { startDate, endDate, tipo, categoria, formaPagamento, status, search } = req.query;
    const transacoes = await getCaixaMarinaTransacoes({
      startDate: startDate as string,
      endDate: endDate as string,
      tipo: tipo as string,
      categoria: categoria as string,
      formaPagamento: formaPagamento as string,
      status: status as string,
      search: search as string,
    });
    res.json(transacoes);
  } catch (err: any) {
    console.error("[Caixa Marina Transacoes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao buscar lançamentos do caixa." });
  }
});

router.post("/transacoes/save", requireMarinaManagerOrAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      const idToDelete = data.id || data;
      await deleteCaixaMarinaTransacao(idToDelete);
      const currentPool = getDbPool();
      if (currentPool) {
         await (currentPool as any).query("DELETE FROM TransacoesFinanceiras WHERE id = ?", [`tf_cx_${idToDelete}`]);
      }
    } else if (action === 'upsert') {
      if (Array.isArray(data)) {
        for (const item of data) {
          await handleUpsert(item);
        }
      } else {
        await handleUpsert(data);
      }
    } else {
      return res.status(400).json({ error: true, message: `Ação inválida: ${action}` });
    }

    const io = (req.app as any).locals.io;
    if (io) {
      io.emit('marina_caixa_update', { action, data });
      const hasFaturado = Array.isArray(data)
        ? data.some((d: any) => d?.formaPagamento === 'faturado')
        : data?.formaPagamento === 'faturado';
      if (action === 'upsert' && hasFaturado) {
        io.emit('finance_conferencia_updated', { action: 'queued', source: 'caixa_marina' });
      }
      io.emit('finance_updated', { source: 'caixa_marina', action });
    }
    invalidateTransacoesCache();
    invalidateDbCache();
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Caixa Marina Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar lançamento do caixa." });
  }
});

router.post("/transacoes/devolver-coletes", requireMarinaManagerOrAdminAuth, sensitiveLimiter, async (req, res) => {
  const { id, devolvidoPor } = req.body;
  if (!id) return res.status(400).json({ error: true, message: "ID da transação não fornecido." });

  try {
    await devolverColetesCaixaMarina(id, devolvidoPor || 'Gerente');
    const io = (req.app as any).locals.io;
    if (io) io.emit('marina_caixa_update', { action: 'devolver_coletes', id });
    const actorUser = (req as any).user;
    void dispatchMarinaOperadorEvent({
      io,
      eventDate: getTodayBrasilia(),
      type: "info",
      severity: "info",
      operacao: "Devolução de Coletes",
      customTitle: "Devolução de Coletes",
      customMessage: "Coletes salva-vidas devolvidos no caixa.",
      actorUserId: String(actorUser?.id || actorUser?.username || ""),
      actorName: actorUser?.nome || actorUser?.username,
      dedupeKey: `coletes:${id}`,
    }).catch(() => {});
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Caixa Marina Devolver Coletes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao marcar coletes como devolvidos." });
  }
});

router.get("/fechamento", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const dataStr = (req.query.data as string) || getTodayBrasilia();
    const fechamento = await getCaixaMarinaFechamento(dataStr);
    res.json(fechamento || null);
  } catch (err: any) {
    console.error("[Caixa Marina Fechamento Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao obter fechamento de caixa." });
  }
});

router.post("/fechamento/salvar", requireMarinaManagerOrAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const fechamentoData = req.body;
    if (!fechamentoData || !fechamentoData.data) {
      return res.status(400).json({ error: true, message: "Data do fechamento é obrigatória." });
    }

    await salvarCaixaMarinaFechamento(fechamentoData);
    const io = (req.app as any).locals.io;
    if (io) io.emit('marina_caixa_update', { action: 'fechamento', data: fechamentoData });
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Caixa Marina Salvar Fechamento Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar fechamento de caixa." });
  }
});

router.get("/abastecimentos-pendentes", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const pendentes = await getAbastecimentosPendentesCaixa();
    res.json(pendentes);
  } catch (err: any) {
    console.error("[Caixa Marina Abastecimentos Pendentes Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao buscar abastecimentos pendentes." });
  }
});

router.post("/abastecimentos-baixar", requireMarinaManagerOrAdminAuth, sensitiveLimiter, async (req, res) => {
  const { reservaId, formaPagamento, valorTotal, operadorNome, comprovanteUrl } = req.body;
  if (!reservaId) return res.status(400).json({ error: true, message: "ID da reserva é obrigatório." });

  try {
    const currentPool = getDbPool();
    if (!currentPool) throw new Error("Banco de dados offline.");

    // Obter dados da reserva
    const [rows] = await currentPool.query("SELECT * FROM Reservas WHERE id = ?", [reservaId]);
    const reserva = (rows as any[])[0];
    if (!reserva) return res.status(404).json({ error: true, message: "Reserva não encontrada." });

    const litros = Number(reserva.abastecimentoLitros) || 0;
    const rawPagamento = String(formaPagamento || reserva.abastecimentoFormaPagamento || 'pix').toLowerCase().trim();
    const finalFormaPagamento =
      rawPagamento === 'sem_cobranca'
        ? 'pix'
        : rawPagamento === 'debito'
          ? 'cartao_debito'
          : rawPagamento === 'credito'
            ? 'cartao_credito'
            : rawPagamento;
    const finalValor = Number(valorTotal) || Number(reserva.abastecimentoValorTotal) || (litros * getFuelPrice(finalFormaPagamento));
    const finalOperador = operadorNome || 'Gerente';
    const finalComprovante = comprovanteUrl || reserva.abastecimentoComprovanteUrl || null;
    const isFaturadoBaixa = finalFormaPagamento === 'faturado';
    const nextStatusCobranca = isFaturadoBaixa ? 'pendente' : 'pago';

    // 1. Atualizar a reserva
    await currentPool.query(
      `UPDATE Reservas SET
        abastecimentoStatusCobranca = ?,
        abastecimentoFormaPagamento = ?,
        abastecimentoValorTotal = ?,
        abastecimentoComprovanteUrl = ?
       WHERE id = ?`,
      [nextStatusCobranca, finalFormaPagamento, finalValor, finalComprovante, reservaId]
    );
    invalidateDbCache();

    // 2. Criar lançamento no Caixa da Marina
    const caixaTransacao = {
      id: `cx_fuel_${reservaId}_${Date.now()}`,
      tipo: 'entrada',
      categoria: 'combustivel',
      descricao: `Abastecimento de ${litros}L (Reserva ${reservaId})`,
      valor: finalValor,
      formaPagamento: finalFormaPagamento,
      data: reserva.data || getTodayBrasilia(),
      hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      status: 'confirmado',
      clienteTipo: 'cotista',
      clienteId: reserva.clienteId || null,
      embarcacaoId: reserva.embarcacaoId || null,
      reservaId: reservaId,
      combustivelLitros: litros,
      comprovanteUrl: finalComprovante,
      observacoes: `Baixa de combustível realizada por ${finalOperador}`,
      registradoPor: finalOperador,
      createdAt: new Date().toISOString()
    };

    
    if (isFaturadoBaixa) {
      const dbData = await (currentPool as any).query("SELECT nome FROM Embarcacoes WHERE id = ?", [reserva.embarcacaoId]);
      const boatName = (dbData[0] as any[])[0]?.nome || 'Embarcação Local';
      (caixaTransacao as any).descricao = `Abastecimento faturado de ${litros}L (Reserva ${reservaId} - ${boatName})`;
      (caixaTransacao as any).dataVencimento = reserva.data || getTodayBrasilia();
    }
    
    await upsertCaixaMarinaTransacao(caixaTransacao);
    const syncedFuel = await syncReservationFuelToFinance(
      {
        ...reserva,
        abastecimentoStatusCobranca: nextStatusCobranca,
        abastecimentoFormaPagamento: finalFormaPagamento,
        abastecimentoValorTotal: finalValor,
        abastecimentoComprovanteUrl: finalComprovante,
        abastecimentoOperador: finalOperador,
      },
      finalOperador
    );
    invalidateTransacoesCache();
    
    const io = (req.app as any).locals.io;
    if (io) {
      io.emit('marina_update', {
        action: 'update',
        reservation: {
          id: reservaId,
          abastecimentoStatusCobranca: nextStatusCobranca,
          abastecimentoFormaPagamento: finalFormaPagamento,
          abastecimentoValorTotal: finalValor,
          abastecimentoComprovanteUrl: finalComprovante
        }
      });
      io.emit('marina_caixa_update', { action: 'upsert', data: caixaTransacao });
      if (syncedFuel.queuedForConference) {
        io.emit('finance_conferencia_updated', { action: 'queued', source: 'caixa_marina_abastecimento' });
      }
      io.emit('finance_updated', { source: 'caixa_marina_abastecimento', reservaId });
    }

    res.json({ success: true, transacao: caixaTransacao, fuelTransaction: syncedFuel.transaction });
  } catch (err: any) {
    console.error("[Caixa Marina Baixa Abastecimento Error]", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao dar baixa no abastecimento." });
  }
});

export default router;
