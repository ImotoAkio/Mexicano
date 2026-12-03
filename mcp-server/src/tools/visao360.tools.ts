import { z } from "zod";
import { queryReadOnly } from "../db.js";
import {
  sanitizeClient,
  sanitizeBoat,
  sanitizeReservation,
  sanitizeTransaction,
  sanitizeMaintenance,
  safeJsonParse,
  normalizeRelationEmpresa,
  getTodayBrasilia,
  roundMoney,
} from "../security.js";

const FULL_TX_SELECT_FROM = `
  SELECT t.*,
    c.nome AS clienteNome,
    e.nome AS embarcacaoNome,
    f.nomeFantasia AS fornecedorNome,
    cb.nome AS contaBancariaNome,
    cb.banco AS contaBancariaBanco,
    pc.codigoContabil AS planoContasCodigo,
    pc.descricao AS planoContasDescricao,
    cc.nome AS centroCustoNome
  FROM TransacoesFinanceiras t
  LEFT JOIN Clientes c ON t.clienteId = c.id
  LEFT JOIN Embarcacoes e ON t.embarcacaoId = e.id
  LEFT JOIN Fornecedores f ON t.fornecedorId = f.id
  LEFT JOIN ContasBancarias cb ON t.contaBancariaId = cb.id
  LEFT JOIN PlanosDeContas pc ON t.planoContasId = pc.id
  LEFT JOIN CentrosDeCusto cc ON t.centroCustoId = cc.id
`;

export const ObterVisao360ClienteSchema = z.object({
  termo: z
    .string()
    .min(2, "Informe pelo menos 2 caracteres do nome ou ID do cliente")
    .describe("Nome parcial, nome completo ou ID do cliente"),
  empresa: z
    .string()
    .optional()
    .describe("Filtrar por empresa (ex: 'VALE', 'MEXICANO', 'Marina' ou omitir para todas)"),
});

export const ObterVisao360EmbarcacaoSchema = z.object({
  termo: z
    .string()
    .min(2, "Informe pelo menos 2 caracteres do nome ou ID da embarcação")
    .describe("Nome parcial, nome completo ou ID da lancha/barco"),
  empresa: z
    .string()
    .optional()
    .describe("Filtrar por empresa (ex: 'VALE', 'MEXICANO', 'Marina' ou omitir para todas)"),
});

export async function handlerVisao360Cliente(args: z.infer<typeof ObterVisao360ClienteSchema>) {
  const { termo } = args;
  const empresa = normalizeRelationEmpresa(args.empresa);

  let clientQuery = `
    SELECT c.*
    FROM Clientes c
    WHERE (c.id = ? OR c.nome LIKE ?)
  `;
  const clientParams: any[] = [termo, `%${termo}%`];

  if (empresa) {
    clientQuery += ` AND EXISTS (SELECT 1 FROM ClienteEmpresas ce WHERE ce.clienteId = c.id AND ce.empresa = ?)`;
    clientParams.push(empresa);
  }

  clientQuery += ` LIMIT 5`;

  const clients = await queryReadOnly<any>(clientQuery, clientParams);

  if (clients.length === 0) {
    return {
      encontrado: false,
      mensagem: `Nenhum cliente encontrado com o termo '${termo}'${args.empresa ? ` na empresa '${args.empresa}'` : ""}.`,
    };
  }

  const cliente = clients[0];
  const clienteSanitizado = sanitizeClient(cliente);

  const empresasRows = await queryReadOnly<any>(
    "SELECT empresa FROM ClienteEmpresas WHERE clienteId = ?",
    [cliente.id]
  );
  const empresas = empresasRows.map((r) => r.empresa);

  const cotasCliente = clienteSanitizado?.embarcacoes || [];
  let embarcacoesVinculadas: any[] = [];

  const boatIds = new Set<string>();
  if (cliente.embarcacaoId) boatIds.add(cliente.embarcacaoId);
  cotasCliente.forEach((c: any) => {
    if (c.embarcacaoId) boatIds.add(c.embarcacaoId);
  });

  if (boatIds.size > 0) {
    const placeholders = Array.from(boatIds).map(() => "?").join(",");
    const boatsRows = await queryReadOnly<any>(
      `SELECT * FROM Embarcacoes WHERE id IN (${placeholders})`,
      Array.from(boatIds)
    );

    embarcacoesVinculadas = boatsRows.map((b) => {
      const cotaInfo = cotasCliente.find((c: any) => c.embarcacaoId === b.id);
      return {
        ...sanitizeBoat(b),
        cotaDoCliente: cotaInfo?.cota || cliente.cota || "Cota Titular",
      };
    });
  }

  const hoje = getTodayBrasilia();
  const [reservasRows, finResumoRows, pendenciasRows, ultimosPagamentosRows] = await Promise.all([
    queryReadOnly<any>(
      `SELECT r.*, e.nome as embarcacaoNome, e.vaga as embarcacaoVaga
       FROM Reservas r
       LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
       WHERE r.clienteId = ?
       ORDER BY r.data DESC
       LIMIT 15`,
      [cliente.id]
    ),
    queryReadOnly<any>(
      `SELECT
        SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS totalPago,
        SUM(CASE WHEN t.tipo = 'receita' AND t.status = 'negociado' THEN t.valor ELSE 0 END) AS totalNegociado,
        SUM(CASE WHEN t.tipo = 'receita' AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?)) THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS totalVencido,
        SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('lancado', 'pendente') AND t.dataVencimento >= ? THEN COALESCE(NULLIF(CASE WHEN COALESCE(t.valorPago, 0) > 0 THEN t.valorSaldo ELSE NULL END, 0), t.valor) ELSE 0 END) AS totalAVencer,
        SUM(CASE WHEN t.tipo = 'receita' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN 1 ELSE 0 END) AS qtdEmAberto,
        SUM(CASE WHEN t.tipo = 'receita' AND (t.status IN ('vencido', 'atrasado') OR (t.status IN ('lancado', 'pendente') AND t.dataVencimento < ?)) THEN 1 ELSE 0 END) AS qtdVencidos
       FROM TransacoesFinanceiras t
       WHERE t.clienteId = ?`,
      [hoje, hoje, hoje, cliente.id]
    ),
    queryReadOnly<any>(
      `${FULL_TX_SELECT_FROM}
       WHERE t.clienteId = ?
         AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado')
       ORDER BY t.dataVencimento ASC
       LIMIT 25`,
      [cliente.id]
    ),
    queryReadOnly<any>(
      `${FULL_TX_SELECT_FROM}
       WHERE t.clienteId = ?
         AND t.status IN ('pago', 'realizado')
       ORDER BY COALESCE(NULLIF(t.dataPagamento, ''), t.dataVencimento) DESC
       LIMIT 10`,
      [cliente.id]
    ),
  ]);

  const finAgg = finResumoRows[0] || {};
  const lancamentosPendentes = pendenciasRows.map((r) => sanitizeTransaction(r, hoje));
  const ultimosPagamentos = ultimosPagamentosRows.map((r) => sanitizeTransaction(r, hoje));
  const totalVencido = roundMoney(finAgg.totalVencido);
  const totalAVencer = roundMoney(finAgg.totalAVencer);

  return {
    encontrado: true,
    outrosResultadosSugeridos:
      clients.length > 1
        ? clients.slice(1).map((c) => ({ id: c.id, nome: c.nome, cota: c.cota }))
        : undefined,
    dossieCliente: {
      perfil: {
        ...clienteSanitizado,
        empresas,
      },
      embarcacoes: embarcacoesVinculadas,
      resumoFinanceiro: {
        statusGeral: cliente.statusFinanceiro || "em_dia",
        observacoes: cliente.observacoesFinanceiras || null,
        totalValorEmAberto: roundMoney(totalVencido + totalAVencer),
        totalVencido,
        totalAVencer,
        totalPagoHistorico: roundMoney(finAgg.totalPago),
        totalNegociado: roundMoney(finAgg.totalNegociado),
        quantidadeTitulosPendentes: Number(finAgg.qtdEmAberto) || lancamentosPendentes.length,
        quantidadeTitulosVencidos: Number(finAgg.qtdVencidos) || 0,
        titulosEmAberto: lancamentosPendentes,
        ultimosPagamentos,
      },
      ultimasReservasOuAgendamentos: reservasRows.map(sanitizeReservation),
    },
  };
}

export async function handlerVisao360Embarcacao(args: z.infer<typeof ObterVisao360EmbarcacaoSchema>) {
  const { termo } = args;
  const empresa = normalizeRelationEmpresa(args.empresa);

  let boatQuery = `
    SELECT b.*
    FROM Embarcacoes b
    WHERE (b.id = ? OR b.nome LIKE ?)
  `;
  const boatParams: any[] = [termo, `%${termo}%`];

  if (empresa) {
    boatQuery += ` AND EXISTS (SELECT 1 FROM EmbarcacaoEmpresas ee WHERE ee.embarcacaoId = b.id AND ee.empresa = ?)`;
    boatParams.push(empresa);
  }

  boatQuery += ` LIMIT 5`;

  const boats = await queryReadOnly<any>(boatQuery, boatParams);

  if (boats.length === 0) {
    return {
      encontrado: false,
      mensagem: `Nenhuma embarcação encontrada com o termo '${termo}'${args.empresa ? ` na empresa '${args.empresa}'` : ""}.`,
    };
  }

  const boat = boats[0];
  const boatSanitizado = sanitizeBoat(boat);
  const hoje = getTodayBrasilia();

  const [empresasRows, cotistasRows, reservasRows, manutencoesRows, combustivelRows, finAggRows, finTxRows] = await Promise.all([
    queryReadOnly<any>(
      "SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?",
      [boat.id]
    ),
    queryReadOnly<any>(
      `SELECT id, nome, telefone, cota, statusFinanceiro, status, embarcacoes
       FROM Clientes
       WHERE embarcacaoId = ? OR embarcacoes LIKE ?`,
      [boat.id, `%"${boat.id}"%`]
    ),
    queryReadOnly<any>(
      `SELECT r.*, c.nome as clienteNome
       FROM Reservas r
       LEFT JOIN Clientes c ON r.clienteId = c.id
       WHERE r.embarcacaoId = ?
       ORDER BY r.data DESC
       LIMIT 10`,
      [boat.id]
    ),
    queryReadOnly<any>(
      `SELECT m.*, b.nome as embarcacaoNome
       FROM Manutencoes m
       LEFT JOIN Embarcacoes b ON m.embarcacaoId = b.id
       WHERE m.embarcacaoId = ?
       ORDER BY m.dataSaida DESC
       LIMIT 5`,
      [boat.id]
    ),
    queryReadOnly<any>(
      `SELECT *
       FROM CombustivelMovimentacoes
       WHERE barco_nome LIKE ? OR detalhes LIKE ?
       ORDER BY data_hora DESC
       LIMIT 5`,
      [`%${boat.nome}%`, `%${boat.id}%`]
    ),
    queryReadOnly<any>(
      `SELECT
        SUM(CASE WHEN t.tipo = 'receita' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS receitasPagas,
        SUM(CASE WHEN t.tipo = 'receita' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN t.valor ELSE 0 END) AS receitasEmAberto,
        SUM(CASE WHEN t.tipo = 'despesa' AND t.status IN ('pago', 'realizado') THEN t.valor ELSE 0 END) AS despesasPagas,
        SUM(CASE WHEN t.tipo = 'despesa' AND t.status NOT IN ('pago', 'realizado', 'cancelado', 'estornado', 'negociado') THEN t.valor ELSE 0 END) AS despesasEmAberto
       FROM TransacoesFinanceiras t WHERE t.embarcacaoId = ?`,
      [boat.id]
    ),
    queryReadOnly<any>(
      `${FULL_TX_SELECT_FROM} WHERE t.embarcacaoId = ? ORDER BY t.dataVencimento DESC LIMIT 10`,
      [boat.id]
    ),
  ]);

  const empresas = empresasRows.map((r) => r.empresa);
  const cotistas = cotistasRows.map((c) => {
    let cotaIdentificada = c.cota || "Cota";
    const parsedEmbarcacoes = safeJsonParse(c.embarcacoes, []);
    const match = parsedEmbarcacoes.find((item: any) => item.embarcacaoId === boat.id);
    if (match && match.cota) cotaIdentificada = match.cota;

    return {
      clienteId: c.id,
      nome: c.nome,
      cota: cotaIdentificada,
      statusFinanceiro: c.statusFinanceiro || "em_dia",
      status: c.status || "ativo",
    };
  });

  const finAgg = finAggRows[0] || {};

  return {
    encontrado: true,
    outrosResultadosSugeridos:
      boats.length > 1
        ? boats.slice(1).map((b) => ({ id: b.id, nome: b.nome, modelo: b.modelo }))
        : undefined,
    dossieEmbarcacao: {
      fichaTecnica: {
        ...boatSanitizado,
        empresas,
      },
      cotistasCadastrados: cotistas,
      totalCotistasAtivos: cotistas.length,
      vagasCotasOcupadas: `${cotistas.length}/${boatSanitizado?.totalCotas || 8}`,
      resumoFinanceiroEmbarcacao: {
        receitasPagas: roundMoney(finAgg.receitasPagas),
        receitasEmAberto: roundMoney(finAgg.receitasEmAberto),
        despesasPagas: roundMoney(finAgg.despesasPagas),
        despesasEmAberto: roundMoney(finAgg.despesasEmAberto),
        ultimasTransacoes: finTxRows.map((r) => sanitizeTransaction(r, hoje)),
      },
      proximasReservasOuSaidas: reservasRows.map(sanitizeReservation),
      manutencoesRecentes: manutencoesRows.map(sanitizeMaintenance),
      ultimosAbastecimentos: combustivelRows.map((cb) => ({
        id: cb.id,
        tipo: cb.tipo,
        litros: Number(cb.litros) || 0,
        operador: cb.operador,
        dataHora: cb.data_hora,
        detalhes: cb.detalhes,
      })),
    },
  };
}
