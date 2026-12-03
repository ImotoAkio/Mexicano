import express from "express";
import cors from "cors";
import crypto from "crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { config } from "./config.js";
import { checkDbConnection, getConfigValue } from "./db.js";

// Import schemas e handlers
import {
  ObterVisao360ClienteSchema,
  ObterVisao360EmbarcacaoSchema,
  handlerVisao360Cliente,
  handlerVisao360Embarcacao,
} from "./tools/visao360.tools.js";

import {
  ListarClientesSchema,
  ConsultarDetalhesClienteSchema,
  handlerListarClientes,
  handlerConsultarDetalhesCliente,
} from "./tools/clientes.tools.js";

import {
  ListarEmbarcacoesSchema,
  ConsultarCotistasEmbarcacaoSchema,
  handlerListarEmbarcacoes,
  handlerConsultarCotistasEmbarcacao,
} from "./tools/embarcacoes.tools.js";

import {
  ListarReservasSchema,
  ConsultarSaidasDoDiaSchema,
  VerificarDisponibilidadeReservaSchema,
  CriarReservaSchema,
  AtualizarReservaSchema,
  CancelarReservaSchema,
  handlerListarReservas,
  handlerConsultarSaidasDoDia,
  handlerVerificarDisponibilidadeReserva,
  handlerCriarReserva,
  handlerAtualizarReserva,
  handlerCancelarReserva,
} from "./tools/reservas.tools.js";

import {
  ConsultarResumoFinanceiroSchema,
  ListarTransacoesFinanceirasSchema,
  ConsultarDetalhesTransacaoSchema,
  ConsultarInadimplentesSchema,
  VerificarRegistrosFinanceirosSchema,
  ConsultarContasBancariasSchema,
  ConsultarFluxoCaixaDreSchema,
  ConsultarCaixaMarinaSchema,
  ConsultarCadastrosFinanceirosSchema,
  handlerConsultarResumoFinanceiro,
  handlerListarTransacoesFinanceiras,
  handlerConsultarDetalhesTransacao,
  handlerConsultarInadimplentes,
  handlerVerificarRegistrosFinanceiros,
  handlerConsultarContasBancarias,
  handlerConsultarFluxoCaixaDre,
  handlerConsultarCaixaMarina,
  handlerConsultarCadastrosFinanceiros,
} from "./tools/financeiro.tools.js";

import {
  ListarManutencoesSchema,
  ConsultarDetalhesOsSchema,
  handlerListarManutencoes,
  handlerConsultarDetalhesOs,
} from "./tools/manutencao.tools.js";

import {
  ListarVeiculosUtvSchema,
  ListarUsosUtvSchema,
  handlerListarVeiculosUtv,
  handlerListarUsosUtv,
} from "./tools/utv.tools.js";

import {
  ConsultarEstoqueCombustivelSchema,
  ListarAbastecimentosSchema,
  handlerConsultarEstoqueCombustivel,
  handlerListarAbastecimentos,
} from "./tools/combustivel.tools.js";

import {
  VerificarStatusWhatsappSchema,
  ListarInstanciasWhatsappSchema,
  ListarConversasWhatsappSchema,
  ConsultarMensagensWhatsappSchema,
  BuscarMensagensWhatsappSchema,
  EnviarMensagemWhatsappSchema,
  handlerVerificarStatusWhatsapp,
  handlerListarInstanciasWhatsapp,
  handlerListarConversasWhatsapp,
  handlerConsultarMensagensWhatsapp,
  handlerBuscarMensagensWhatsapp,
  handlerEnviarMensagemWhatsapp,
} from "./tools/whatsapp.tools.js";

/**
 * Criação da instância central do Servidor MCP
 */
function createMcpServerInstance() {
  const server = new McpServer({
    name: "mexicano-gestao-nautica",
    version: "1.4.0",
  });

  const formatResult = (data: any) => ({
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  });

  // ── 1. SUPER-TOOLS VISÃO 360° ──────────────────────────────────────────
  server.tool(
    "obter_visao_360_cliente",
    "Retorna o dossiê completo de um cliente: dados cadastrais (filtrados), cotas e embarcações pertencentes, próximas reservas e situação financeira consolidada.",
    ObterVisao360ClienteSchema.shape,
    async (args) => formatResult(await handlerVisao360Cliente(args))
  );

  server.tool(
    "obter_visao_360_embarcacao",
    "Retorna a visão 360° de uma embarcação: ficha técnica, todos os cotistas cadastrados, resumo financeiro vinculado, próximas saídas agendadas, últimas ordens de serviço (OS) e abastecimentos recentes.",
    ObterVisao360EmbarcacaoSchema.shape,
    async (args) => formatResult(await handlerVisao360Embarcacao(args))
  );

  // ── 2. CLIENTES & COTAS ────────────────────────────────────────────────
  server.tool(
    "listar_clientes",
    "Lista clientes com suporte a paginação (máx 50) e filtros por empresa, status ativo/inativo, status financeiro e busca por nome.",
    ListarClientesSchema.shape,
    async (args) => formatResult(await handlerListarClientes(args))
  );

  server.tool(
    "consultar_detalhes_cliente",
    "Consulta informações cadastrais detalhadas de um cliente específico por ID ou Nome.",
    ConsultarDetalhesClienteSchema.shape,
    async (args) => formatResult(await handlerConsultarDetalhesCliente(args))
  );

  // ── 3. EMBARCAÇÕES ─────────────────────────────────────────────────────
  server.tool(
    "listar_embarcacoes",
    "Lista embarcações da frota com paginação e filtros por empresa, tipo, se está em manutenção ou busca por nome/vaga.",
    ListarEmbarcacoesSchema.shape,
    async (args) => formatResult(await handlerListarEmbarcacoes(args))
  );

  server.tool(
    "consultar_cotistas_embarcacao",
    "Lista detalhadamente todos os cotistas de uma embarcação com número da cota e situação cadastral.",
    ConsultarCotistasEmbarcacaoSchema.shape,
    async (args) => formatResult(await handlerConsultarCotistasEmbarcacao(args))
  );

  // ── 4. RESERVAS & MARINA (CONSULTAS E AÇÕES) ───────────────────────────
  server.tool(
    "listar_reservas",
    "Lista reservas e agendamentos de uso das embarcações com filtros por período (datas), barco (ID ou nome), cliente (ID ou nome), origem e status.",
    ListarReservasSchema.shape,
    async (args) => formatResult(await handlerListarReservas(args))
  );

  server.tool(
    "consultar_saidas_do_dia",
    "Consulta rápida de todas as saídas e chegadas de barcos agendadas para o dia especificado (ou hoje).",
    ConsultarSaidasDoDiaSchema.shape,
    async (args) => formatResult(await handlerConsultarSaidasDoDia(args))
  );

  server.tool(
    "verificar_disponibilidade_reserva",
    "Verifica disponibilidade de uma embarcação para uma data ou período, checando datas em que a marina está fechada, status de manutenção e reservas já existentes.",
    VerificarDisponibilidadeReservaSchema.shape,
    async (args) => formatResult(await handlerVerificarDisponibilidadeReserva(args))
  );

  server.tool(
    "criar_reserva",
    "Cria uma nova reserva ou agendamento de saída (cota, marina, comercial ou visitante avulso), aceitando embarcacaoId ou nomeEmbarcacao e clienteId ou nomeCliente, validando disponibilidade, manutenção e datas de fechamento.",
    CriarReservaSchema.shape,
    async (args) => formatResult(await handlerCriarReserva(args))
  );

  server.tool(
    "atualizar_reserva",
    "Atualiza dados de uma reserva existente (data, período, status, horários previstos, destino, pessoas a bordo, marinheiro, abastecimento prévio, acessórios ou observações).",
    AtualizarReservaSchema.shape,
    async (args) => formatResult(await handlerAtualizarReserva(args))
  );

  server.tool(
    "cancelar_reserva",
    "Cancela uma reserva ou agendamento ativo pelo ID, registrando opcionalmente o motivo do cancelamento.",
    CancelarReservaSchema.shape,
    async (args) => formatResult(await handlerCancelarReserva(args))
  );

  // ── 5. FINANCEIRO & VERIFICAÇÃO ────────────────────────────────────────
  server.tool(
    "consultar_resumo_financeiro",
    "Retorna o balanço financeiro consolidado (receitas recebidas, a vencer, vencidas/inadimplência, negociadas, despesas pagas/a pagar, saldos, valores originais/juros/multas/descontos/taxas, quebra por empresa e top categorias). Suporta periodoCompleto=true.",
    ConsultarResumoFinanceiroSchema.shape,
    async (args) => formatResult(await handlerConsultarResumoFinanceiro(args))
  );

  server.tool(
    "listar_transacoes_financeiras",
    "Lista transações financeiras com todos os detalhes (valores originais/juros/multas/descontos/taxas/saldos, banco, plano de contas, centro de custo, fornecedor, Asaas, GEMP) e filtros completos + resumo financeiro do filtro.",
    ListarTransacoesFinanceirasSchema.shape,
    async (args) => formatResult(await handlerListarTransacoesFinanceiras(args))
  );

  server.tool(
    "consultar_detalhes_transacao",
    "Retorna todos os detalhes de uma transação financeira por transacaoId, asaasPaymentId ou gempDocumento, incluindo metadados completos GEMP/Asaas, todas as parcelas irmãs do parcelamento e eventos de webhook Asaas.",
    ConsultarDetalhesTransacaoSchema.shape,
    async (args) => formatResult(await handlerConsultarDetalhesTransacao(args))
  );

  server.tool(
    "consultar_inadimplentes",
    "Gera relatório ordenado de inadimplentes considerando títulos vencidos e lançados com vencimento passado, saldo em aberto real, dias de atraso e lista detalhada dos títulos vencidos por cliente.",
    ConsultarInadimplentesSchema.shape,
    async (args) => formatResult(await handlerConsultarInadimplentes(args))
  );

  server.tool(
    "verificar_registros_financeiros",
    "Executa auditoria e verificação de consistência nos registros financeiros: divergências de status/vencimento, títulos pagos sem data, conciliação GEMP, receitas/despesas sem vínculo, clientes desincronizados, baixas parciais, cobranças Asaas e abastecimentos pendentes no caixa.",
    VerificarRegistrosFinanceirosSchema.shape,
    async (args) => formatResult(await handlerVerificarRegistrosFinanceiros(args))
  );

  server.tool(
    "consultar_contas_bancarias",
    "Lista todas as contas bancárias, caixas físicos e maquininhas com saldo inicial, receitas/despesas realizadas, saldo atual calculado, valores a receber/pagar vinculados e totais sem conta vinculada.",
    ConsultarContasBancariasSchema.shape,
    async (args) => formatResult(await handlerConsultarContasBancarias(args))
  );

  server.tool(
    "consultar_fluxo_caixa_dre",
    "Gera demonstrativo financeiro / fluxo de caixa agrupado por mês, categoria, plano de contas, centro de custo, método de pagamento ou empresa, com visão por competência (vencimento) ou caixa (pagamento).",
    ConsultarFluxoCaixaDreSchema.shape,
    async (args) => formatResult(await handlerConsultarFluxoCaixaDre(args))
  );

  server.tool(
    "consultar_caixa_marina",
    "Consulta as movimentações diárias do Caixa da Marina (entradas, saídas, PIX, dinheiro, cartões, faturado, combustível, coletes salva-vidas) e os fechamentos diários de caixa.",
    ConsultarCaixaMarinaSchema.shape,
    async (args) => formatResult(await handlerConsultarCaixaMarina(args))
  );

  server.tool(
    "consultar_cadastros_financeiros",
    "Consulta cadastros auxiliares e módulos financeiros: resumo geral de contadores, planos de contas, centros de custo, fornecedores, vendas comerciais de cotas e atividades financeiras.",
    ConsultarCadastrosFinanceirosSchema.shape,
    async (args) => formatResult(await handlerConsultarCadastrosFinanceiros(args))
  );

  // ── 6. MANUTENÇÃO & OS ─────────────────────────────────────────────────
  server.tool(
    "listar_manutencoes",
    "Lista Ordens de Serviço (OS) de manutenção com filtros por embarcação, status, mecânico e urgência.",
    ListarManutencoesSchema.shape,
    async (args) => formatResult(await handlerListarManutencoes(args))
  );

  server.tool(
    "consultar_detalhes_os",
    "Retorna os detalhes completos de uma Ordem de Serviço pelo código legível (ex: OS-2026-001) ou ID.",
    ConsultarDetalhesOsSchema.shape,
    async (args) => formatResult(await handlerConsultarDetalhesOs(args))
  );

  // ── 7. UTV (VEÍCULOS OFF-ROAD) ─────────────────────────────────────────
  server.tool(
    "listar_veiculos_utv",
    "Lista a frota de veículos UTV (veículos de trilha), status atual, km e horímetro.",
    ListarVeiculosUtvSchema.shape,
    async (args) => formatResult(await handlerListarVeiculosUtv(args))
  );

  server.tool(
    "listar_usos_utv",
    "Lista o histórico ou reservas de uso dos UTVs por período, veículo ou cotista.",
    ListarUsosUtvSchema.shape,
    async (args) => formatResult(await handlerListarUsosUtv(args))
  );

  // ── 8. COMBUSTÍVEL ─────────────────────────────────────────────────────
  server.tool(
    "consultar_estoque_combustivel",
    "Retorna os níveis atuais de combustível no tanque principal da marina, galões e status de alerta mínimo.",
    ConsultarEstoqueCombustivelSchema.shape,
    async () => formatResult(await handlerConsultarEstoqueCombustivel())
  );

  server.tool(
    "listar_abastecimentos",
    "Lista os últimos abastecimentos realizados na marina por embarcação ou período.",
    ListarAbastecimentosSchema.shape,
    async (args) => formatResult(await handlerListarAbastecimentos(args))
  );

  // ── 9. WHATSAPP (EVOLUTION API) ────────────────────────────────────────
  server.tool(
    "verificar_status_whatsapp",
    "Verifica o estado da conexão da instância do WhatsApp na Evolution API e informa se a trava de segurança Sandbox está ativa.",
    VerificarStatusWhatsappSchema.shape,
    async (args) => formatResult(await handlerVerificarStatusWhatsapp(args))
  );

  server.tool(
    "listar_instancias_whatsapp",
    "Lista todas as instâncias do WhatsApp disponíveis na Evolution API com status, telefone mascarado e contagem de mensagens/chats.",
    ListarInstanciasWhatsappSchema.shape,
    async () => formatResult(await handlerListarInstanciasWhatsapp())
  );

  server.tool(
    "listar_conversas_whatsapp",
    "Lista conversas recentes do WhatsApp (individuais e grupos) unificando threads @lid/@s.whatsapp.net e cruzando com Clientes e Embarcacoes cadastrados.",
    ListarConversasWhatsappSchema.shape,
    async (args) => formatResult(await handlerListarConversasWhatsapp(args))
  );

  server.tool(
    "consultar_mensagens_whatsapp",
    "Lê o histórico de mensagens de uma conversa ou grupo do WhatsApp em ordem cronológica por chatRef, clienteId, nomeCliente, embarcacaoId, nomeEmbarcacao ou telefone.",
    ConsultarMensagensWhatsappSchema.shape,
    async (args) => formatResult(await handlerConsultarMensagensWhatsapp(args))
  );

  server.tool(
    "buscar_mensagens_whatsapp",
    "Busca global nas mensagens recentes do WhatsApp por palavra-chave, período, direção (somenteRecebidas) ou tipo de chat, retornando chatRef para leitura ou resposta.",
    BuscarMensagensWhatsappSchema.shape,
    async (args) => formatResult(await handlerBuscarMensagensWhatsapp(args))
  );

  server.tool(
    "enviar_mensagem_whatsapp",
    "Envia uma mensagem de texto pelo WhatsApp para um cliente, grupo de embarcação ou conversa (via clienteId, embarcacaoId, chatRef ou telefone), respeitando a trava física de Sandbox do sistema.",
    EnviarMensagemWhatsappSchema.shape,
    async (args) => formatResult(await handlerEnviarMensagemWhatsapp(args))
  );

  return server;
}

/**
 * Ponto de entrada do serviço:
 * - Se iniciado com `--stdio`, opera via stdin/stdout (ex: Antigravity / Claude Desktop / CLI).
 * - Caso contrário, inicializa o servidor HTTP com transporte SSE protegido por API Key.
 */
async function main() {
  const isStdio = process.argv.includes("--stdio");

  if (isStdio) {
    const server = createMcpServerInstance();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("🚀 Servidor MCP Gestão Náutica v1.4.0 iniciado via Stdio (33 tools: Financeiro Completo + Verificação + Reservas + WhatsApp).");
  } else {
    const app = express();
    const TRUSTED_ORIGINS = [
      "google.com",
      "googleusercontent.com",
      "googleapis.com",
      "google.dev",
      "claude.ai",
      "anthropic.com",
      "chatgpt.com",
      "openai.com",
      "echo.dev.br",
    ];
    let appHost: string | null = null;
    try {
      if (process.env.APP_URL) appHost = new URL(process.env.APP_URL).hostname.toLowerCase();
    } catch {}

    app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin) return callback(null, true);
          try {
            const u = new URL(origin);
            if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) {
              return callback(null, true);
            }
            if (u.protocol === "https:") {
              const host = u.hostname.toLowerCase();
              const allowed = [...TRUSTED_ORIGINS, ...(appHost ? [appHost] : [])].some(
                (d) => host === d || host.endsWith(`.${d}`)
              );
              if (allowed) return callback(null, true);
            }
          } catch {}
          return callback(null, false);
        },
        allowedHeaders: ["Content-Type", "Authorization", "X-MCP-API-Key", "Accept", "MCP-Protocol-Version"],
      })
    );
    app.use(express.json());

    // Healthcheck
    app.get("/health", async (_req, res) => {
      const dbStatus = await checkDbConnection();
      res.json({
        status: dbStatus.connected ? "healthy" : "degraded",
        service: "mexicano-mcp-server",
        version: "1.4.0",
        db: dbStatus,
        uptime: process.uptime(),
      });
    });

    const authFailureTracker = new Map<string, { count: number; resetAt: number }>();

    // Middleware de Autenticação Fail-Closed para endpoints MCP HTTP/SSE
    app.use(async (req, res, next) => {
      if (!config.mcp.apiKey || config.mcp.apiKey === "defina_uma_chave_secreta_aqui_para_autenticacao_mcp") {
        return res.status(503).json({
          error: "Service Unavailable",
          message: "Servidor MCP HTTP bloqueado por segurança: defina uma MCP_API_KEY válida no arquivo .env.",
        });
      }

      const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
      const now = Date.now();
      const tracker = authFailureTracker.get(clientIp);
      if (tracker && tracker.resetAt > now && tracker.count >= 30) {
        return res.status(429).json({
          error: "Too Many Requests",
          message: "Muitas tentativas inválidas de autenticação. Aguarde 15 minutos.",
        });
      }

      const mcpAtivoRaw = await getConfigValue("mcp_ativo");
      if (mcpAtivoRaw === "0") {
        return res.status(403).json({
          error: "Forbidden",
          message: "O Servidor MCP externo está temporariamente desativado pelo Administrador.",
        });
      }

      const authHeader = req.headers.authorization;
      const headerKey = (req.headers["x-mcp-api-key"] as string) || "";
      const bearerToken = authHeader?.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : headerKey.trim();

      if (!bearerToken) {
        return res.status(401).json({
          error: "Unauthorized",
          message: "Cabeçalho Authorization: Bearer <MCP_API_KEY> ou X-MCP-API-Key ausente.",
        });
      }

      const expectedBuf = Buffer.from(config.mcp.apiKey, "utf-8");
      const receivedBuf = Buffer.from(bearerToken, "utf-8");
      if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
        const entry = tracker && tracker.resetAt > now
          ? { count: tracker.count + 1, resetAt: tracker.resetAt }
          : { count: 1, resetAt: now + 15 * 60 * 1000 };
        authFailureTracker.set(clientIp, entry);
        return res.status(401).json({
          error: "Unauthorized",
          message: "MCP_API_KEY inválida.",
        });
      }

      authFailureTracker.delete(clientIp);
      (req as any).mcpFingerprint = crypto.createHash("sha256").update(bearerToken).digest("hex").slice(0, 16);
      next();
    });

    const transports = new Map<string, { transport: SSEServerTransport; fingerprint: string }>();

    app.get("/sse", async (req, res) => {
      console.log(`[MCP-SSE] Nova conexão SSE solicitada por ${req.ip}`);
      const server = createMcpServerInstance();
      const transport = new SSEServerTransport("/messages", res);
      const sessionId = transport.sessionId;
      const fingerprint = String((req as any).mcpFingerprint || "");

      transports.set(sessionId, { transport, fingerprint });

      req.on("close", () => {
        console.log(`[MCP-SSE] Conexão SSE encerrada (sessionId: ${sessionId})`);
        transports.delete(sessionId);
      });

      await server.connect(transport);
    });

    app.post("/messages", async (req, res) => {
      const sessionId = req.query.sessionId as string;
      const entry = transports.get(sessionId);

      if (!entry) {
        return res.status(400).json({
          error: "Sessão SSE não encontrada ou expirada.",
          sessionId,
        });
      }

      if (entry.fingerprint !== String((req as any).mcpFingerprint || "")) {
        return res.status(403).json({
          error: "Forbidden",
          message: "Sessão SSE pertence a outro token.",
        });
      }

      await entry.transport.handlePostMessage(req, res);
    });

    const port = config.mcp.port;
    const host = config.mcp.host;
    app.listen(port, host, () => {
      console.log(`=======================================================`);
      console.log(`⚓ SERVIDOR MCP GESTÃO NÁUTICA v1.4.0 ONLINE`);
      console.log(`📡 Endereço: ${host}:${port}`);
      console.log(`🧰 Tools: 33 total (Visão 360°, Financeiro + Verificação, Reservas, WhatsApp)`);
      console.log(`🔑 Autenticação MCP_API_KEY: ${config.mcp.apiKey ? "Obrigatória (Fail-Closed Ativo)" : "BLOQUEADO (Defina MCP_API_KEY no .env)"}`);
      console.log(`🔗 Endpoint SSE: http://${host}:${port}/sse`);
      console.log(`❤️  Healthcheck:  http://${host}:${port}/health`);
      console.log(`=======================================================`);
    });
  }
}

main().catch((err) => {
  console.error("Falha fatal ao iniciar o Servidor MCP:", err);
  process.exit(1);
});
