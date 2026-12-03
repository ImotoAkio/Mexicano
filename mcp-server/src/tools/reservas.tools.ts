import { z } from "zod";
import { queryReadOnly, withControlledTransaction, getConfigValue } from "../db.js";
import { sanitizeReservation, sanitizeBoat, enforceLimit, safeJsonParse, getTodayBrasilia } from "../security.js";

async function isReservaWriteAllowed(): Promise<boolean> {
  const raw = await getConfigValue("mcp_permitir_reservas");
  return raw === null ? true : raw === "1";
}

export const ListarReservasSchema = z.object({
  data_inicio: z
    .string()
    .optional()
    .describe("Data de início no formato YYYY-MM-DD"),
  data_fim: z
    .string()
    .optional()
    .describe("Data final no formato YYYY-MM-DD"),
  embarcacaoId: z
    .string()
    .optional()
    .describe("Filtrar por ID da embarcação"),
  nomeEmbarcacao: z
    .string()
    .optional()
    .describe("Filtrar por nome parcial ou completo da embarcação"),
  clienteId: z
    .string()
    .optional()
    .describe("Filtrar por ID do cliente"),
  nomeCliente: z
    .string()
    .optional()
    .describe("Filtrar por nome parcial ou completo do cliente"),
  origem: z
    .enum(["cota", "marina", "avulso", "comercial", "todos"])
    .optional()
    .describe("Origem da reserva"),
  status: z
    .string()
    .optional()
    .default("todos")
    .describe("Filtrar por status da reserva (ex: 'confirmado', 'agendado', 'em_andamento', 'concluido', 'cancelado', 'todos')"),
  statusMarina: z
    .string()
    .optional()
    .describe("Status operacional na marina (ex: 'agendado', 'pier', 'saida', 'chegada', 'guardada')"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .default(20)
    .describe("Número máximo de registros a retornar (máximo de 50)"),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe("Offset de paginação"),
});

export const ConsultarSaidasDoDiaSchema = z.object({
  data: z
    .string()
    .optional()
    .describe("Data no formato YYYY-MM-DD. Se omitido, consulta o dia de hoje."),
});

export const VerificarDisponibilidadeReservaSchema = z.object({
  embarcacaoId: z
    .string()
    .optional()
    .describe("ID da embarcação"),
  nomeEmbarcacao: z
    .string()
    .optional()
    .describe("Nome parcial ou completo da embarcação caso não tenha o ID"),
  data: z
    .string()
    .optional()
    .describe("Data específica YYYY-MM-DD"),
  data_inicio: z
    .string()
    .optional()
    .describe("Data inicial YYYY-MM-DD para verificar um intervalo"),
  data_fim: z
    .string()
    .optional()
    .describe("Data final YYYY-MM-DD para verificar um intervalo"),
});

export const CriarReservaSchema = z.object({
  data: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato deve ser YYYY-MM-DD")
    .describe("Data da reserva no formato YYYY-MM-DD"),
  embarcacaoId: z
    .string()
    .optional()
    .describe("ID da embarcação cadastrada"),
  nomeEmbarcacao: z
    .string()
    .optional()
    .describe("Nome da embarcação caso não tenha o ID (ex: 'El Mexicano 99')"),
  clienteId: z
    .string()
    .optional()
    .describe("ID do cliente/cotista"),
  nomeCliente: z
    .string()
    .optional()
    .describe("Nome do cliente/cotista caso não tenha o ID"),
  periodo: z
    .string()
    .optional()
    .default("dia_inteiro")
    .describe("Período da reserva (ex: 'dia_inteiro', 'manha', 'tarde')"),
  origem: z
    .enum(["cota", "marina", "avulso", "comercial"])
    .optional()
    .default("cota")
    .describe("Origem do agendamento: 'cota', 'marina', 'avulso' ou 'comercial'"),
  tipoReserva: z
    .enum(["garantida", "reserva"])
    .optional()
    .default("garantida")
    .describe("Tipo da reserva (padrão: 'garantida')"),
  status: z
    .enum(["agendado", "confirmado"])
    .optional()
    .default("agendado")
    .describe("Status inicial da reserva (padrão: 'agendado')"),
  previsaoSaida: z
    .string()
    .optional()
    .describe("Horário previsto de saída (ex: '09:00')"),
  previsaoChegada: z
    .string()
    .optional()
    .describe("Horário previsto de chegada (ex: '17:00')"),
  destino: z
    .string()
    .optional()
    .describe("Destino planejado da navegação"),
  pessoasABordo: z
    .union([z.number(), z.string()])
    .optional()
    .describe("Quantidade prevista de pessoas a bordo"),
  marinheiroPiloto: z
    .string()
    .optional()
    .describe("Nome do marinheiro ou piloto responsável"),
  combustivelInicial: z
    .string()
    .optional()
    .describe("Nível inicial de combustível solicitado/informado"),
  litrosAbastecerPrevio: z
    .union([z.number(), z.string()])
    .optional()
    .describe("Quantidade de litros solicitada para abastecimento prévio"),
  acessoriosSolicitados: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .describe("Acessórios solicitados (array de strings ou texto JSON)"),
  observacoesDescida: z
    .string()
    .optional()
    .describe("Observações operacionais para a descida da embarcação"),
  nomeAvulso: z
    .string()
    .optional()
    .describe("Nome do cliente visitante (obrigatório quando origem = 'avulso')"),
  telefoneAvulso: z
    .string()
    .optional()
    .describe("Telefone do visitante avulso"),
  modeloAvulso: z
    .string()
    .optional()
    .describe("Nome/modelo da embarcação avulsa (obrigatório quando origem = 'avulso')"),
  tipoAvulso: z
    .enum(["lancha", "jet", "utv"])
    .optional()
    .default("lancha")
    .describe("Tipo da embarcação avulsa"),
  observacoes: z
    .string()
    .optional()
    .describe("Observações gerais da reserva"),
});

export const AtualizarReservaSchema = z.object({
  reservaId: z
    .string()
    .min(1)
    .describe("ID da reserva a ser atualizada"),
  data: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato deve ser YYYY-MM-DD")
    .optional()
    .describe("Nova data da reserva no formato YYYY-MM-DD"),
  periodo: z
    .string()
    .optional()
    .describe("Novo período (ex: 'dia_inteiro', 'manha', 'tarde')"),
  status: z
    .enum(["agendado", "confirmado", "em_andamento", "concluido", "cancelado"])
    .optional()
    .describe("Novo status da reserva"),
  statusMarina: z
    .string()
    .optional()
    .describe("Status operacional na fila da marina (ex: 'agendado', 'pier', 'saida', 'chegada', 'guardada')"),
  previsaoSaida: z
    .string()
    .optional()
    .describe("Horário previsto de saída (HH:MM)"),
  previsaoChegada: z
    .string()
    .optional()
    .describe("Horário previsto de chegada (HH:MM)"),
  destino: z
    .string()
    .optional()
    .describe("Destino da saída"),
  pessoasABordo: z
    .union([z.number(), z.string()])
    .optional()
    .describe("Quantidade de pessoas a bordo"),
  marinheiroPiloto: z
    .string()
    .optional()
    .describe("Marinheiro/piloto designado"),
  combustivelInicial: z
    .string()
    .optional()
    .describe("Nível inicial de combustível"),
  litrosAbastecerPrevio: z
    .union([z.number(), z.string()])
    .optional()
    .describe("Litros solicitados para abastecimento prévio"),
  acessoriosSolicitados: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .describe("Acessórios solicitados"),
  observacoesDescida: z
    .string()
    .optional()
    .describe("Observações de descida"),
  observacoes: z
    .string()
    .optional()
    .describe("Observações atualizadas da reserva"),
});

export const CancelarReservaSchema = z.object({
  reservaId: z
    .string()
    .min(1)
    .describe("ID da reserva a ser cancelada"),
  motivo: z
    .string()
    .optional()
    .describe("Motivo opcional do cancelamento para registro nas observações"),
});

export async function handlerListarReservas(args: z.infer<typeof ListarReservasSchema>) {
  const { data_inicio, data_fim, embarcacaoId, nomeEmbarcacao, clienteId, nomeCliente, origem, status, statusMarina, offset } = args;
  const limit = enforceLimit(args.limit);

  const whereClauses: string[] = ["1=1"];
  const params: any[] = [];

  if (data_inicio) { whereClauses.push("r.data >= ?"); params.push(data_inicio); }
  if (data_fim) { whereClauses.push("r.data <= ?"); params.push(data_fim); }
  if (embarcacaoId) { whereClauses.push("r.embarcacaoId = ?"); params.push(embarcacaoId); }
  if (nomeEmbarcacao && nomeEmbarcacao.trim()) {
    whereClauses.push("(e.nome LIKE ? OR r.modeloAvulso LIKE ?)");
    const t = `%${nomeEmbarcacao.trim()}%`;
    params.push(t, t);
  }
  if (clienteId) { whereClauses.push("r.clienteId = ?"); params.push(clienteId); }
  if (nomeCliente && nomeCliente.trim()) {
    whereClauses.push("(c.nome LIKE ? OR r.nomeAvulso LIKE ?)");
    const t = `%${nomeCliente.trim()}%`;
    params.push(t, t);
  }
  if (origem && origem !== "todos") { whereClauses.push("r.origem = ?"); params.push(origem); }
  if (status && status !== "todos") { whereClauses.push("r.status = ?"); params.push(status); }
  if (statusMarina && statusMarina !== "todos") { whereClauses.push("r.statusMarina = ?"); params.push(statusMarina); }

  const whereSql = whereClauses.join(" AND ");

  const countRows = await queryReadOnly<any>(
    `SELECT COUNT(*) as total FROM Reservas r LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id LEFT JOIN Clientes c ON r.clienteId = c.id WHERE ${whereSql}`,
    params
  );
  const total = countRows[0]?.total || 0;

  const sql = `
    SELECT r.*, e.nome as embarcacaoNome, e.vaga as embarcacaoVaga, c.nome as clienteNome
    FROM Reservas r
    LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
    LEFT JOIN Clientes c ON r.clienteId = c.id
    WHERE ${whereSql}
    ORDER BY r.data DESC, r.horaSaida ASC
    LIMIT ? OFFSET ?
  `;
  const rows = await queryReadOnly<any>(sql, [...params, limit, offset]);

  return {
    paginacao: {
      total,
      limit,
      offset,
      retornados: rows.length,
      temMais: offset + rows.length < total,
    },
    reservas: rows.map(sanitizeReservation),
  };
}

export async function handlerConsultarSaidasDoDia(
  args: z.infer<typeof ConsultarSaidasDoDiaSchema>
) {
  const dataHoje = getTodayBrasilia();
  const targetDate = args.data || dataHoje;

  const sql = `
    SELECT r.*, e.nome as embarcacaoNome, e.vaga as embarcacaoVaga, c.nome as clienteNome
    FROM Reservas r
    LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
    LEFT JOIN Clientes c ON r.clienteId = c.id
    WHERE r.data = ? AND r.status != 'cancelado'
    ORDER BY r.posicaoFila ASC, r.previsaoSaida ASC, r.horaSaida ASC
  `;
  const rows = await queryReadOnly<any>(sql, [targetDate]);

  return {
    dataReferencia: targetDate,
    totalAgendamentos: rows.length,
    saidas: rows.map((r) => ({
      reservaId: r.id,
      posicaoFila: r.posicaoFila || null,
      embarcacaoId: r.embarcacaoId,
      embarcacao: r.embarcacaoNome || r.modeloAvulso || r.embarcacaoId,
      vaga: r.embarcacaoVaga || "Pátio",
      clienteId: r.clienteId,
      cliente: r.clienteNome || r.nomeAvulso || r.clienteId,
      origem: r.origem || "cota",
      periodo: r.periodo,
      horaSaidaPrevista: r.previsaoSaida || r.horaSaida || "Não informada",
      horaChegadaPrevista: r.previsaoChegada || r.horaChegada || "Não informada",
      destino: r.destino || "Local",
      pessoasABordo: r.pessoasABordo || "1",
      marinheiroPiloto: r.marinheiroPiloto || undefined,
      combustivelInicial: r.combustivelInicial || undefined,
      litrosAbastecerPrevio: r.litrosAbastecerPrevio || undefined,
      status: r.status,
      statusMarina: r.statusMarina || undefined,
      observacoesDescida: r.observacoesDescida || undefined,
      observacoes: r.observacoes || undefined,
    })),
  };
}

export async function handlerVerificarDisponibilidadeReserva(
  args: z.infer<typeof VerificarDisponibilidadeReservaSchema>
) {
  const { embarcacaoId, nomeEmbarcacao, data, data_inicio, data_fim } = args;
  const hoje = getTodayBrasilia();
  const inicio = data || data_inicio || hoje;
  const fim = data || data_fim || inicio;

  const datasFechadasRaw = await getConfigValue("marina_datas_fechadas");
  let datasFechadas: Array<{ data: string; motivo?: string }> = [];
  if (datasFechadasRaw) {
    try { datasFechadas = JSON.parse(datasFechadasRaw); } catch {}
  }
  const fechamentosNoPeriodo = datasFechadas.filter((d) => d?.data >= inicio && d?.data <= fim);

  let boat: any = null;
  if (embarcacaoId || nomeEmbarcacao) {
    const boatRows = await queryReadOnly<any>(
      embarcacaoId
        ? "SELECT * FROM Embarcacoes WHERE id = ? LIMIT 1"
        : "SELECT * FROM Embarcacoes WHERE nome LIKE ? ORDER BY nome ASC LIMIT 5",
      [embarcacaoId ? embarcacaoId.trim() : `%${String(nomeEmbarcacao).trim()}%`]
    );
    if (boatRows.length === 0) {
      return { disponivel: false, erro: `Embarcação '${embarcacaoId || nomeEmbarcacao}' não encontrada.` };
    }
    boat = boatRows[0];
  }

  const resClauses = ["r.data >= ?", "r.data <= ?", "r.status != 'cancelado'"];
  const resParams: any[] = [inicio, fim];
  if (boat) {
    resClauses.push("r.embarcacaoId = ?");
    resParams.push(boat.id);
  }

  const reservasExistentes = await queryReadOnly<any>(
    `SELECT r.*, e.nome as embarcacaoNome, e.vaga as embarcacaoVaga, c.nome as clienteNome
     FROM Reservas r
     LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
     LEFT JOIN Clientes c ON r.clienteId = c.id
     WHERE ${resClauses.join(" AND ")}
     ORDER BY r.data ASC, r.posicaoFila ASC`,
    resParams
  );

  const bloqueioManutencao = Boolean(boat?.emManutencao);
  const bloqueioFechamento = inicio === fim && fechamentosNoPeriodo.length > 0;
  const temConflitoNaDataUnica = Boolean(boat && inicio === fim && reservasExistentes.length > 0);

  return {
    dataInicio: inicio,
    dataFim: fim,
    embarcacao: boat ? sanitizeBoat(boat) : undefined,
    disponivelParaDataUnica: boat && inicio === fim
      ? (!bloqueioManutencao && !bloqueioFechamento && !temConflitoNaDataUnica)
      : undefined,
    emManutencao: bloqueioManutencao,
    previsaoLiberacaoManutencao: boat?.previsaoLiberacao || undefined,
    datasMarinaFechadaNoPeriodo: fechamentosNoPeriodo,
    reservasAtivasNoPeriodo: reservasExistentes.map(sanitizeReservation),
  };
}

export async function handlerCriarReserva(args: z.infer<typeof CriarReservaSchema>) {
  if (!(await isReservaWriteAllowed())) {
    return {
      sucesso: false,
      erro: "As ações de escrita em Reservas via MCP estão desativadas pelo Administrador no painel de gestão.",
    };
  }

  const {
    data,
    embarcacaoId,
    nomeEmbarcacao,
    clienteId,
    nomeCliente,
    periodo = "dia_inteiro",
    origem = "cota",
    tipoReserva = "garantida",
    status = "agendado",
    previsaoSaida,
    previsaoChegada,
    destino,
    pessoasABordo,
    marinheiroPiloto,
    combustivelInicial,
    litrosAbastecerPrevio,
    acessoriosSolicitados,
    observacoesDescida,
    nomeAvulso,
    telefoneAvulso,
    modeloAvulso,
    tipoAvulso = "lancha",
    observacoes,
  } = args;

  const todayStr = getTodayBrasilia();
  if (data < todayStr) {
    return {
      sucesso: false,
      erro: `Não é permitido criar reservas em datas passadas (${data}). Hoje é ${todayStr}.`,
    };
  }

  const datasFechadasRaw = await getConfigValue("marina_datas_fechadas");
  if (datasFechadasRaw) {
    try {
      const datasFechadas: Array<{ data: string; motivo?: string }> = JSON.parse(datasFechadasRaw);
      const fechamento = datasFechadas.find((item) => item.data === data);
      if (fechamento) {
        const motivoStr = fechamento.motivo ? ` (${fechamento.motivo})` : "";
        return {
          sucesso: false,
          erro: `A Marina está fechada na data ${data}${motivoStr}. Agendamentos não permitidos.`,
        };
      }
    } catch {}
  }

  const isAvulso = origem === "avulso";
  if (isAvulso) {
    if (!nomeAvulso || !modeloAvulso) {
      return {
        sucesso: false,
        erro: "Para reservas avulsas (origem = 'avulso'), 'nomeAvulso' e 'modeloAvulso' são obrigatórios.",
      };
    }
  } else if (!embarcacaoId && !nomeEmbarcacao) {
    return {
      sucesso: false,
      erro: "Informe 'embarcacaoId' ou 'nomeEmbarcacao' para reservas de cota, marina ou comercial.",
    };
  }

  return await withControlledTransaction(async (conn) => {
    let boat: any = null;
    let client: any = null;
    let resolvedBoatId = embarcacaoId ? embarcacaoId.trim() : "";
    let resolvedClientId = clienteId ? clienteId.trim() : "";

    if (!isAvulso) {
      if (!resolvedBoatId && nomeEmbarcacao) {
        const term = nomeEmbarcacao.trim();
        const [boatMatches] = await conn.query(
          "SELECT id, nome, vaga, tipo, emManutencao FROM Embarcacoes WHERE nome = ? OR nome LIKE ? ORDER BY CASE WHEN nome = ? THEN 0 ELSE 1 END, nome ASC LIMIT 5",
          [term, `%${term}%`, term]
        );
        const list = boatMatches as any[];
        if (list.length === 0) return { sucesso: false, erro: `Nenhuma embarcação encontrada para '${term}'.` };
        const exact = list.find((b) => String(b.nome).toLowerCase() === term.toLowerCase());
        if (!exact && list.length > 1) {
          return {
            sucesso: false,
            erro: `Mais de uma embarcação encontrada para '${term}'. Especifique o 'embarcacaoId'.`,
            candidatos: list.map((b) => ({ id: b.id, nome: b.nome, vaga: b.vaga, tipo: b.tipo })),
          };
        }
        boat = exact || list[0];
        resolvedBoatId = boat.id;
      } else if (resolvedBoatId) {
        const [boatRows] = await conn.query(
          "SELECT id, nome, vaga, tipo, emManutencao FROM Embarcacoes WHERE id = ? LIMIT 1",
          [resolvedBoatId]
        );
        boat = (boatRows as any[])[0];
        if (!boat) {
          return {
            sucesso: false,
            erro: `Embarcação '${resolvedBoatId}' não encontrada no sistema.`,
          };
        }
      }

      if (boat.emManutencao) {
        return {
          sucesso: false,
          erro: `A embarcação '${boat.nome}' está em manutenção e não pode ser reservada no momento.`,
        };
      }

      const [existingActive] = await conn.query(
        "SELECT id, clienteId, periodo, status FROM Reservas WHERE embarcacaoId = ? AND data = ? AND status != 'cancelado' FOR UPDATE",
        [resolvedBoatId, data]
      );
      if ((existingActive as any[]).length > 0) {
        const conflito = (existingActive as any[])[0];
        return {
          sucesso: false,
          erro: `A embarcação '${boat.nome}' já possui uma reserva ativa (${conflito.id}) para a data ${data}.`,
          reservaConflitanteId: conflito.id,
        };
      }
    }

    if (!resolvedClientId && nomeCliente && !isAvulso) {
      const term = nomeCliente.trim();
      const [clientMatches] = await conn.query(
        "SELECT id, nome, cota, statusFinanceiro FROM Clientes WHERE nome = ? OR nome LIKE ? ORDER BY CASE WHEN nome = ? THEN 0 ELSE 1 END, nome ASC LIMIT 5",
        [term, `%${term}%`, term]
      );
      const list = clientMatches as any[];
      if (list.length === 0) return { sucesso: false, erro: `Nenhum cliente encontrado para '${term}'.` };
      const exact = list.find((c) => String(c.nome).toLowerCase() === term.toLowerCase());
      if (!exact && list.length > 1) {
        return {
          sucesso: false,
          erro: `Mais de um cliente encontrado para '${term}'. Especifique o 'clienteId'.`,
          candidatos: list.map((c) => ({ id: c.id, nome: c.nome, cota: c.cota })),
        };
      }
      client = exact || list[0];
      resolvedClientId = client.id;
    } else if (resolvedClientId && resolvedClientId !== "cliente_avulso" && resolvedClientId !== "cliente_marina") {
      const [clientRows] = await conn.query(
        "SELECT id, nome, status, statusFinanceiro FROM Clientes WHERE id = ? LIMIT 1",
        [resolvedClientId]
      );
      client = (clientRows as any[])[0];
      if (!client) {
        return {
          sucesso: false,
          erro: `Cliente '${resolvedClientId}' não encontrado no sistema.`,
        };
      }
    }

    const [maxRows] = await conn.query(
      "SELECT MAX(posicaoFila) as maxPos FROM Reservas WHERE data = ? AND status != 'cancelado'",
      [data]
    );
    const nextPos = ((maxRows as any[])[0]?.maxPos || 0) + 1;

    const prefix = origem === "cota" ? "res_mcp" : `res_${origem}`;
    const id = `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const finalEmbarcacaoId = isAvulso ? "embarcacao_avulsa" : resolvedBoatId;
    const finalClienteId = isAvulso ? "cliente_avulso" : (resolvedClientId || "cliente_marina");
    const createdAt = new Date().toISOString();
    const acessoriosStr = acessoriosSolicitados !== undefined
      ? (typeof acessoriosSolicitados === "string" ? acessoriosSolicitados : JSON.stringify(acessoriosSolicitados))
      : null;
    const finalObsDescida = observacoesDescida !== undefined ? observacoesDescida : (observacoes || null);
    const finalStatus = status === "confirmado" ? "confirmado" : "agendado";

    await conn.query(
      `INSERT INTO Reservas (
        id, embarcacaoId, clienteId, data, periodo,
        previsaoSaida, previsaoChegada, status, statusMarina,
        tipoReserva, origem, nomeAvulso, telefoneAvulso, modeloAvulso, tipoAvulso,
        posicaoFila, combustivelInicial, litrosAbastecerPrevio, marinheiroPiloto, destino, pessoasABordo,
        acessoriosSolicitados, observacoes, observacoesDescida, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        finalEmbarcacaoId,
        finalClienteId,
        data,
        periodo,
        previsaoSaida || null,
        previsaoChegada || null,
        finalStatus,
        "agendado",
        tipoReserva,
        origem,
        isAvulso ? nomeAvulso : null,
        isAvulso ? (telefoneAvulso || null) : null,
        isAvulso ? modeloAvulso : null,
        isAvulso ? tipoAvulso : null,
        nextPos,
        combustivelInicial || null,
        litrosAbastecerPrevio !== undefined ? String(litrosAbastecerPrevio) : null,
        marinheiroPiloto || null,
        destino || null,
        pessoasABordo !== undefined ? String(pessoasABordo) : null,
        acessoriosStr,
        observacoes || null,
        finalObsDescida,
        createdAt,
      ]
    );

    console.error(`[AUDIT-MCP] CREATE_RESERVATION | ID: ${id} | Data: ${data} | Barco: ${boat?.nome || modeloAvulso || finalEmbarcacaoId} | Cliente: ${client?.nome || nomeAvulso || finalClienteId}`);

    return {
      sucesso: true,
      mensagem: "Reserva criada com sucesso.",
      reserva: {
        id,
        embarcacaoId: finalEmbarcacaoId,
        embarcacaoNome: boat?.nome || modeloAvulso || "Embarcação Avulsa",
        embarcacaoVaga: boat?.vaga || null,
        vaga: boat?.vaga || null,
        clienteId: finalClienteId,
        clienteNome: client?.nome || nomeAvulso || "Cliente Marina",
        data,
        periodo,
        previsaoSaida: previsaoSaida || null,
        previsaoChegada: previsaoChegada || null,
        destino: destino || null,
        pessoasABordo: pessoasABordo || null,
        marinheiroPiloto: marinheiroPiloto || null,
        combustivelInicial: combustivelInicial || null,
        litrosAbastecerPrevio: litrosAbastecerPrevio || null,
        acessoriosSolicitados: safeJsonParse(acessoriosStr, undefined),
        posicaoFila: nextPos,
        status: finalStatus,
        statusMarina: "agendado",
        tipoReserva,
        origem,
        observacoesDescida: finalObsDescida,
        observacoes: observacoes || null,
        createdAt,
      },
    };
  });
}

export async function handlerAtualizarReserva(args: z.infer<typeof AtualizarReservaSchema>) {
  if (!(await isReservaWriteAllowed())) {
    return {
      sucesso: false,
      erro: "As ações de escrita em Reservas via MCP estão desativadas pelo Administrador.",
    };
  }

  const {
    reservaId, data, periodo, status, statusMarina, previsaoSaida, previsaoChegada,
    destino, pessoasABordo, marinheiroPiloto, combustivelInicial, litrosAbastecerPrevio,
    acessoriosSolicitados, observacoesDescida, observacoes,
  } = args;

  return await withControlledTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT r.*, e.nome as embarcacaoNome, e.vaga as embarcacaoVaga, c.nome as clienteNome
       FROM Reservas r
       LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
       LEFT JOIN Clientes c ON r.clienteId = c.id
       WHERE r.id = ? LIMIT 1 FOR UPDATE`,
      [reservaId]
    );
    const existing = (rows as any[])[0];
    if (!existing) {
      return {
        sucesso: false,
        erro: `Reserva '${reservaId}' não encontrada.`,
      };
    }

    const novaData = data || existing.data;
    if (data && data !== existing.data && existing.embarcacaoId !== "embarcacao_avulsa") {
      const [conflicts] = await conn.query(
        "SELECT id FROM Reservas WHERE embarcacaoId = ? AND data = ? AND status != 'cancelado' AND id != ? LIMIT 1",
        [existing.embarcacaoId, novaData, reservaId]
      );
      if ((conflicts as any[]).length > 0) {
        return {
          sucesso: false,
          erro: `A embarcação já possui outra reserva ativa na data ${novaData}.`,
        };
      }
    }

    const novoPeriodo = periodo !== undefined ? periodo : existing.periodo;
    const novoStatus = status !== undefined ? status : existing.status;
    const novoStatusMarina = statusMarina !== undefined ? statusMarina : existing.statusMarina;
    const novaPrevSaida = previsaoSaida !== undefined ? previsaoSaida : existing.previsaoSaida;
    const novaPrevChegada = previsaoChegada !== undefined ? previsaoChegada : existing.previsaoChegada;
    const novoDestino = destino !== undefined ? destino : existing.destino;
    const novasPessoas = pessoasABordo !== undefined ? String(pessoasABordo) : existing.pessoasABordo;
    const novoPiloto = marinheiroPiloto !== undefined ? marinheiroPiloto : existing.marinheiroPiloto;
    const novoCombInicial = combustivelInicial !== undefined ? combustivelInicial : existing.combustivelInicial;
    const novosLitrosPrev = litrosAbastecerPrevio !== undefined ? String(litrosAbastecerPrevio) : existing.litrosAbastecerPrevio;
    const novosAcessorios = acessoriosSolicitados !== undefined
      ? (typeof acessoriosSolicitados === "string" ? acessoriosSolicitados : JSON.stringify(acessoriosSolicitados))
      : existing.acessoriosSolicitados;
    const novasObsDescida = observacoesDescida !== undefined ? observacoesDescida : existing.observacoesDescida;
    const novasObs = observacoes !== undefined ? observacoes : existing.observacoes;

    await conn.query(
      `UPDATE Reservas
       SET data = ?, periodo = ?, status = ?, statusMarina = ?,
           previsaoSaida = ?, previsaoChegada = ?, destino = ?,
           pessoasABordo = ?, marinheiroPiloto = ?, combustivelInicial = ?,
           litrosAbastecerPrevio = ?, acessoriosSolicitados = ?,
           observacoesDescida = ?, observacoes = ?
       WHERE id = ?`,
      [
        novaData,
        novoPeriodo,
        novoStatus,
        novoStatusMarina,
        novaPrevSaida,
        novaPrevChegada,
        novoDestino,
        novasPessoas,
        novoPiloto,
        novoCombInicial,
        novosLitrosPrev,
        novosAcessorios,
        novasObsDescida,
        novasObs,
        reservaId,
      ]
    );

    console.error(`[AUDIT-MCP] UPDATE_RESERVATION | ID: ${reservaId} | Data: ${novaData} | Status: ${novoStatus}`);

    return {
      sucesso: true,
      mensagem: "Reserva atualizada com sucesso.",
      reserva: {
        id: reservaId,
        embarcacaoId: existing.embarcacaoId,
        embarcacaoNome: existing.embarcacaoNome || existing.modeloAvulso || undefined,
        embarcacaoVaga: existing.embarcacaoVaga || undefined,
        clienteId: existing.clienteId,
        clienteNome: existing.clienteNome || existing.nomeAvulso || undefined,
        data: novaData,
        periodo: novoPeriodo,
        status: novoStatus,
        statusMarina: novoStatusMarina,
        previsaoSaida: novaPrevSaida,
        previsaoChegada: novaPrevChegada,
        destino: novoDestino,
        pessoasABordo: novasPessoas,
        marinheiroPiloto: novoPiloto,
        combustivelInicial: novoCombInicial,
        litrosAbastecerPrevio: novosLitrosPrev,
        acessoriosSolicitados: safeJsonParse(novosAcessorios, undefined),
        observacoesDescida: novasObsDescida,
        observacoes: novasObs,
      },
    };
  });
}

export async function handlerCancelarReserva(args: z.infer<typeof CancelarReservaSchema>) {
  if (!(await isReservaWriteAllowed())) {
    return {
      sucesso: false,
      erro: "As ações de escrita em Reservas via MCP estão desativadas pelo Administrador.",
    };
  }

  const { reservaId, motivo } = args;

  return await withControlledTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT r.*, e.nome as embarcacaoNome, c.nome as clienteNome
       FROM Reservas r
       LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
       LEFT JOIN Clientes c ON r.clienteId = c.id
       WHERE r.id = ? LIMIT 1 FOR UPDATE`,
      [reservaId]
    );
    const existing = (rows as any[])[0];
    if (!existing) {
      return {
        sucesso: false,
        erro: `Reserva '${reservaId}' não encontrada.`,
      };
    }

    if (existing.status === "cancelado") {
      return {
        sucesso: true,
        mensagem: `A reserva '${reservaId}' já estava cancelada.`,
        reserva: sanitizeReservation(existing),
      };
    }

    const obsFinal = motivo
      ? `${existing.observacoes ? existing.observacoes + " | " : ""}Cancelado via MCP: ${motivo}`
      : existing.observacoes;

    await conn.query(
      "UPDATE Reservas SET status = 'cancelado', statusMarina = 'cancelado', observacoes = ? WHERE id = ?",
      [obsFinal, reservaId]
    );

    console.error(`[AUDIT-MCP] CANCEL_RESERVATION | ID: ${reservaId} | Motivo: ${motivo || "Não informado"}`);

    return {
      sucesso: true,
      mensagem: "Reserva cancelada com sucesso.",
      reservaCancelada: {
        id: reservaId,
        embarcacao: existing.embarcacaoNome || existing.modeloAvulso || existing.embarcacaoId,
        cliente: existing.clienteNome || existing.nomeAvulso || existing.clienteId,
        data: existing.data,
        statusAnterior: existing.status,
        statusAtual: "cancelado",
        motivo: motivo || null,
      },
    };
  });
}
