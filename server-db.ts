import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { getBrasiliaDateYMD } from "./src/utils/fuelReconciliation";

dotenv.config({ quiet: true });

let pool: mysql.Pool | null = null;
let connectionError: string | null = null;
let isInitialized = false;

const cleanEnv = (val?: string) => val ? val.replace(/^['"]|['"]$/g, '').trim() : '';

// Initialize standard lazy-loaded MySQL/MariaDB database connection pool
export function getDbPool(): mysql.Pool | null {
  if (pool) return pool;

  const host = cleanEnv(process.env.DB_HOST);
  const port = parseInt(cleanEnv(process.env.DB_PORT) || "3306", 10);
  const user = cleanEnv(process.env.DB_USER);
  const password = cleanEnv(process.env.DB_PASSWORD);
  const database = cleanEnv(process.env.DB_NAME);

  if (!host || !user || !database) {
    connectionError = "Database environment credentials missing (DB_HOST, DB_USER, or DB_NAME is empty). Running in local device fallback mode.";
    return null;
  }

  try {
    pool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      maxIdle: 6,
      idleTimeout: 60000,
      connectTimeout: 10000,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
    });
    connectionError = null;
    return pool;
  } catch (err: any) {
    console.error("Failed to create MySQL Pool:", err);
    connectionError = err.message || "Unknown database pool creation error.";
    pool = null;
    return null;
  }
}

const TRANSIENT_DB_ERROR_CODES = new Set([
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNABORTED",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EPIPE",
  "PROTOCOL_CONNECTION_LOST",
  "ER_CON_COUNT_ERROR",
]);

export function isTransientDbNetworkError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "").toUpperCase().trim();
  if (code && TRANSIENT_DB_ERROR_CODES.has(code)) return true;
  const msg = String(err.message || "").toUpperCase();
  return (
    msg.includes("EHOSTUNREACH") ||
    msg.includes("ENETUNREACH") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("ECONNRESET") ||
    msg.includes("ECONNABORTED") ||
    msg.includes("PROTOCOL_CONNECTION_LOST")
  );
}

import {
  getFuelPrice,
  getFuelPaymentLabel,
  PASSEIOS_VALE_CLIENT_ID,
  PASSEIOS_VALE_CLIENT_NAME,
  PECAS_SERVICOS_CLIENT_ID,
  PECAS_SERVICOS_CLIENT_NAME,
  isPartnerFuelEntity,
  type PartnerFuelType,
} from "./src/utils/constants";
import { parseYMD } from "./src/utils/fuelTransactionUtils";
import { getBoatOperationRules } from "./src/utils/boatRules";
import { doesOSBlockBoat } from "./src/utils/boatUtils";
import {
  isTransactionClosed,
  isTransactionBlockingClient,
  subtractDaysYMD,
  TAXA_ADM_BLOCK_GRACE_DAYS
} from "./src/utils/financeOverdue";

/**
 * Condição SQL alinhada a `isTransactionBlockingClient`:
 * - Taxa de Administração só bloqueia quando vencida há mais de 3 dias (graceCutoffStr = todayStr - 3 dias)
 * - Demais cobranças bloqueiam no vencimento normal (todayStr)
 * Parâmetros esperados na ordem: [graceCutoffStr, todayStr]
 */
const SQL_IS_TAXA_ADM_EXPR = `(
  LOWER(COALESCE(categoria, '')) LIKE '%taxa%adm%'
  OR LOWER(COALESCE(descricao, '')) LIKE '%taxa%adm%'
  OR UPPER(COALESCE(grupoParcelamentoId, '')) LIKE 'GRP-ADM-%'
  OR COALESCE(asaasRepasseDestinoId, '') = 'dest_vale_taxa_adm'
  OR COALESCE(planoContasId, '') IN ('gemp_pc_1_00_005', 'gemp_pc_3_00_011')
  OR COALESCE(CAST(metadata AS CHAR), '') LIKE '%"tipoLancamentoVenda":"taxa_administracao"%'
  OR COALESCE(CAST(metadata AS CHAR), '') LIKE '%"tipoLancamentoVenda": "taxa_administracao"%'
)`;

const SQL_BLOCKING_OVERDUE_CONDITION = `(
  LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado', 'aguardando_aprovacao')
  AND (
    (dataVencimento IS NOT NULL AND dataVencimento != '' AND SUBSTRING(dataVencimento, 1, 10) < (CASE WHEN ${SQL_IS_TAXA_ADM_EXPR} THEN ? ELSE ? END))
    OR (LOWER(COALESCE(status, '')) IN ('vencido', 'atrasado') AND (dataVencimento IS NULL OR dataVencimento = ''))
  )
)`;

function getTodayBrasiliaStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

// Check database status
export async function getDbStatus() {
  const currentPool = getDbPool();
  if (!currentPool) {
    return {
      connected: false,
      error: connectionError || "Database credentials not configured.",
      vpsHost: process.env.DB_HOST || null,
      database: process.env.DB_NAME || null,
    };
  }

  try {
    // Attempt a simple ping to verify connectivity to MariaDB/MySQL
    const connection = await currentPool.getConnection();
    await connection.ping();
    connection.release();

    return {
      connected: true,
      error: null,
      vpsHost: process.env.DB_HOST,
      database: process.env.DB_NAME,
      initialized: isInitialized,
    };
  } catch (err: any) {
    return {
      connected: false,
      error: `Connection check failed: ${err.message || err}`,
      vpsHost: process.env.DB_HOST,
      database: process.env.DB_NAME,
    };
  }
}

// Incremente esta versão sempre que adicionar novas tabelas, colunas ou migrações em initializeDatabase().
export const CURRENT_SCHEMA_VERSION = "2026.12.21.1";

let conferenciaColumnReady = false;
let conferenciaColumnPromise: Promise<void> | null = null;
let combustivelConferenciasReady = false;
let combustivelConferenciasPromise: Promise<void> | null = null;
let fuelEnhancementsReady = false;
let fuelEnhancementsPromise: Promise<void> | null = null;
let whatsappAtendimentoTablesReady = false;
let whatsappAtendimentoTablesPromise: Promise<void> | null = null;

export async function ensureWhatsappAtendimentoTables(existingConn?: any): Promise<void> {
  if (whatsappAtendimentoTablesReady && !existingConn) return;
  if (whatsappAtendimentoTablesPromise && !existingConn) return whatsappAtendimentoTablesPromise;

  const runner = async (): Promise<void> => {
    const conn = existingConn || getDbPool();
    if (!conn) return;

    await conn.query(`
      CREATE TABLE IF NOT EXISTS WhatsappAtendimentoTickets (
        id VARCHAR(80) PRIMARY KEY,
        instanceName VARCHAR(80) NOT NULL,
        remoteJid VARCHAR(160) NOT NULL,
        phoneDigits VARCHAR(32) NOT NULL,
        canonicalPhoneKey VARCHAR(32) NOT NULL,
        contactName VARCHAR(255) NULL,
        whatsappPushName VARCHAR(255) NULL,
        clienteId VARCHAR(80) NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'bot',
        aiEnabled TINYINT(1) NOT NULL DEFAULT 1,
        aiPausedUntil BIGINT NULL,
        unreadCount INT NOT NULL DEFAULT 0,
        lastMessagePreview TEXT NULL,
        lastMessageAt BIGINT NOT NULL,
        pendingDraftText TEXT NULL,
        pendingActionJson LONGTEXT NULL,
        tagsJson TEXT NULL,
        handoffReason TEXT NULL,
        assignedTo VARCHAR(120) NULL,
        createdAt BIGINT NOT NULL,
        updatedAt BIGINT NOT NULL,
        INDEX idx_wa_atend_tkt_lookup (instanceName, canonicalPhoneKey, status),
        INDEX idx_wa_atend_tkt_last (lastMessageAt),
        INDEX idx_wa_atend_tkt_cliente (clienteId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS WhatsappAtendimentoMensagens (
        id VARCHAR(80) PRIMARY KEY,
        ticketId VARCHAR(80) NOT NULL,
        instanceName VARCHAR(80) NOT NULL,
        externalMessageId VARCHAR(160) NULL,
        direction VARCHAR(10) NOT NULL,
        senderType VARCHAR(20) NOT NULL,
        senderName VARCHAR(255) NULL,
        messageType VARCHAR(30) NOT NULL DEFAULT 'text',
        body LONGTEXT NULL,
        transcript LONGTEXT NULL,
        mediaUrl TEXT NULL,
        mediaMimetype VARCHAR(120) NULL,
        mediaFileName VARCHAR(255) NULL,
        quotedText TEXT NULL,
        rawMetaJson LONGTEXT NULL,
        createdAt BIGINT NOT NULL,
        UNIQUE KEY uq_wa_atend_msg_ext (instanceName, externalMessageId),
        INDEX idx_wa_atend_msg_ticket (ticketId, createdAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS WhatsappKnowledgeBase (
        id VARCHAR(80) PRIMARY KEY,
        categoria VARCHAR(60) NOT NULL DEFAULT 'faq',
        titulo VARCHAR(255) NOT NULL,
        conteudo LONGTEXT NOT NULL,
        palavrasChave TEXT NULL,
        visibilidade VARCHAR(30) NOT NULL DEFAULT 'publico',
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        prioridade INT NOT NULL DEFAULT 0,
        updatedBy VARCHAR(120) NULL,
        createdAt BIGINT NOT NULL,
        updatedAt BIGINT NOT NULL,
        INDEX idx_wa_kb_ativo_cat (ativo, categoria, prioridade)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS WhatsappAtendimentoLogs (
        id VARCHAR(80) PRIMARY KEY,
        ticketId VARCHAR(80) NULL,
        clienteId VARCHAR(80) NULL,
        provider VARCHAR(40) NOT NULL,
        model VARCHAR(120) NOT NULL,
        mode VARCHAR(30) NOT NULL,
        inputTokens INT NOT NULL DEFAULT 0,
        outputTokens INT NOT NULL DEFAULT 0,
        estimatedCostUsd DECIMAL(10,6) NOT NULL DEFAULT 0,
        latencyMs INT NOT NULL DEFAULT 0,
        toolsExecutedJson LONGTEXT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'ok',
        errorMessage TEXT NULL,
        createdAt BIGINT NOT NULL,
        INDEX idx_wa_logs_created (createdAt),
        INDEX idx_wa_logs_ticket (ticketId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await conn.query(`ALTER TABLE WhatsappAtendimentoTickets ADD COLUMN pendingActionJson LONGTEXT NULL;`);
    } catch { }

    try {
      await conn.query(`ALTER TABLE WhatsappAtendimentoTickets ADD COLUMN whatsappPushName VARCHAR(255) NULL;`);
    } catch { }

    whatsappAtendimentoTablesReady = true;
  };

  if (existingConn) {
    return runner();
  }

  whatsappAtendimentoTablesPromise = runner().finally(() => {
    whatsappAtendimentoTablesPromise = null;
  });
  return whatsappAtendimentoTablesPromise;
}

export async function ensureConferenciaColumn(): Promise<void> {
  if (conferenciaColumnReady) return;
  if (conferenciaColumnPromise) return conferenciaColumnPromise;

  conferenciaColumnPromise = (async () => {
    const currentPool = getDbPool();
    if (!currentPool) return;
    try {
      await currentPool.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN conferenciaStatus VARCHAR(30) NULL;`);
    } catch (_) { }
    try {
      await currentPool.query(`CREATE INDEX idx_tf_conferencia_status ON TransacoesFinanceiras (conferenciaStatus);`);
    } catch (_) { }
    conferenciaColumnReady = true;
  })().finally(() => {
    conferenciaColumnPromise = null;
  });

  return conferenciaColumnPromise;
}

export async function ensureCombustivelConferenciasTable(): Promise<void> {
  if (combustivelConferenciasReady) return;
  if (combustivelConferenciasPromise) return combustivelConferenciasPromise;

  combustivelConferenciasPromise = (async () => {
    const currentPool = getDbPool();
    if (!currentPool) return;
    await currentPool.query(`
      CREATE TABLE IF NOT EXISTS CombustivelConferenciasDiarias (
        id VARCHAR(60) PRIMARY KEY,
        data VARCHAR(15) NOT NULL UNIQUE,
        status VARCHAR(30) NOT NULL DEFAULT 'aberta',
        classificacao VARCHAR(30) NOT NULL DEFAULT 'em_aberto',
        aberturaTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaGaloesCheios INT DEFAULT NULL,
        aberturaGalaoParcialLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaPierLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaTotalLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaOperador VARCHAR(100) DEFAULT NULL,
        aberturaHora VARCHAR(40) DEFAULT NULL,
        aberturaObservacao TEXT DEFAULT NULL,
        quebraNoturnaTanqueLitros DECIMAL(10,2) DEFAULT 0,
        quebraNoturnaPierLitros DECIMAL(10,2) DEFAULT 0,
        quebraNoturnaTotalLitros DECIMAL(10,2) DEFAULT 0,
        entradasTanqueLitros DECIMAL(10,2) DEFAULT 0,
        entradasGaloesLitros DECIMAL(10,2) DEFAULT 0,
        transferenciasTanquePierLitros DECIMAL(10,2) DEFAULT 0,
        saidasAbastecimentoLitros DECIMAL(10,2) DEFAULT 0,
        estornosLitros DECIMAL(10,2) DEFAULT 0,
        saidasLiquidasLitros DECIMAL(10,2) DEFAULT 0,
        vendasCruzadasLitros DECIMAL(10,2) DEFAULT 0,
        esperadoTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        esperadoPierLitros DECIMAL(10,2) DEFAULT NULL,
        esperadoTotalLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoGaloesCheios INT DEFAULT NULL,
        fechamentoGalaoParcialLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoPierLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoTotalLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoOperador VARCHAR(100) DEFAULT NULL,
        fechamentoHora VARCHAR(40) DEFAULT NULL,
        fechamentoObservacao TEXT DEFAULT NULL,
        diferencaTanqueLitros DECIMAL(10,2) DEFAULT 0,
        diferencaPierLitros DECIMAL(10,2) DEFAULT 0,
        diferencaTotalLitros DECIMAL(10,2) DEFAULT 0,
        perdaLitros DECIMAL(10,2) DEFAULT 0,
        sobraLitros DECIMAL(10,2) DEFAULT 0,
        percentualDivergencia DECIMAL(10,2) DEFAULT 0,
        precoMedioLitro DECIMAL(10,2) DEFAULT 10.50,
        custoEstimadoPerda DECIMAL(10,2) DEFAULT 0,
        localProvavelPerda VARCHAR(50) DEFAULT 'nenhum',
        toleranciaLitros DECIMAL(10,2) DEFAULT 2.00,
        diagnosticosJson LONGTEXT DEFAULT NULL,
        updatedAt VARCHAR(50) DEFAULT NULL,
        INDEX idx_comb_conf_data (data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    combustivelConferenciasReady = true;
  })().finally(() => {
    combustivelConferenciasPromise = null;
  });

  return combustivelConferenciasPromise;
}

export async function ensureFuelEnhancementsSchema(existingConn?: any): Promise<void> {
  if (fuelEnhancementsReady && !existingConn) return;
  if (fuelEnhancementsPromise && !existingConn) return fuelEnhancementsPromise;

  const runner = async (): Promise<void> => {
    const conn = existingConn || getDbPool();
    if (!conn) return;
    try {
      await conn.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoObservacao TEXT NULL;`);
    } catch { }
    await conn.query(`
      CREATE TABLE IF NOT EXISTS FaturasCombustivel (
        id VARCHAR(80) PRIMARY KEY,
        numero VARCHAR(60) NOT NULL UNIQUE,
        parceiro VARCHAR(40) NOT NULL,
        clienteId VARCHAR(60) NULL,
        empresa VARCHAR(80) NOT NULL DEFAULT 'Marina Velho Chico',
        dataEmissao VARCHAR(20) NOT NULL,
        dataVencimento VARCHAR(20) NULL,
        periodoInicio VARCHAR(20) NULL,
        periodoFim VARCHAR(20) NULL,
        totalLitros DECIMAL(12,2) NOT NULL DEFAULT 0,
        valorTotal DECIMAL(12,2) NOT NULL DEFAULT 0,
        qtdAbastecimentos INT NOT NULL DEFAULT 0,
        transacaoIdsJson LONGTEXT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'aberta',
        dataPagamento VARCHAR(20) NULL,
        metodoPagamentoBaixa VARCHAR(40) NULL,
        contaBancariaId VARCHAR(60) NULL,
        comprovanteBaixaUrl TEXT NULL,
        observacao TEXT NULL,
        criadoPor VARCHAR(120) NULL,
        baixadoPor VARCHAR(120) NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL,
        INDEX idx_fat_comb_parc_status (parceiro, status),
        INDEX idx_fat_comb_emissao (dataEmissao)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    fuelEnhancementsReady = true;
  };

  if (existingConn) {
    return runner();
  }

  fuelEnhancementsPromise = runner().finally(() => {
    fuelEnhancementsPromise = null;
  });
  return fuelEnhancementsPromise;
}

export interface DbInitProgressCallbacks {
  silent?: boolean;
  onStep?: (
    stepId: "db_connect" | "db_core" | "db_modules",
    status: "running" | "done" | "warn" | "error",
    detail?: string
  ) => void;
  onActivity?: (
    stepId: "db_connect" | "db_core" | "db_modules",
    fraction: number,
    activity: string
  ) => void;
  onNotice?: (message: string) => void;
}

// Automatically create tables if they do not exist when connection is verified
export async function initializeDatabase(callbacks?: DbInitProgressCallbacks) {
  const silent = Boolean(callbacks?.silent);
  const logDb = (msg: string) => {
    if (!silent) console.log(msg);
  };
  const warnDb = (msg: string) => {
    if (silent) {
      callbacks?.onNotice?.(msg);
    } else {
      console.warn(msg);
    }
  };
  const emitStep = (
    stepId: "db_connect" | "db_core" | "db_modules",
    status: "running" | "done" | "warn" | "error",
    detail?: string
  ) => callbacks?.onStep?.(stepId, status, detail);
  const emitActivity = (
    stepId: "db_connect" | "db_core" | "db_modules",
    fraction: number,
    activity: string
  ) => callbacks?.onActivity?.(stepId, fraction, activity);

  const host = cleanEnv(process.env.DB_HOST);
  const port = parseInt(cleanEnv(process.env.DB_PORT) || "3306", 10);
  const user = cleanEnv(process.env.DB_USER);
  const password = cleanEnv(process.env.DB_PASSWORD);
  const database = cleanEnv(process.env.DB_NAME);

  if (!host || !user || !database) {
    logDb("MySQL/MariaDB connection settings missing. Skipping database auto-creation.");
    emitStep("db_connect", "warn", "Modo fallback local (sem credenciais DB)");
    emitStep("db_core", "warn", "Ignorado sem banco configurado");
    emitStep("db_modules", "warn", "Ignorado sem banco configurado");
    return false;
  }

  // Pre-create the database if it doesn't exist
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(database)) {
    throw new Error("Invalid database name configuration. Only alphanumeric characters and underscores are allowed.");
  }

  const forceMigration = ["1", "true", "yes"].includes(
    cleanEnv(process.env.FORCE_DB_MIGRATION).toLowerCase()
  );

  if (!forceMigration) {
    emitStep("db_connect", "running", "Verificando conexão e versão do schema...");
    emitActivity("db_connect", 0.35, `Conectando ao MariaDB (${database})...`);

    const fastPool = getDbPool();
    if (fastPool) {
      try {
        const fastConn = await fastPool.getConnection();
        let schemaMatched = false;
        try {
          const [verRows] = await fastConn.query(
            "SELECT valor FROM Config WHERE chave = 'schema_version' LIMIT 1"
          );
          const storedVersion = (verRows as any[])[0]?.valor;
          if (storedVersion === CURRENT_SCHEMA_VERSION) {
            schemaMatched = true;
          }
        } finally {
          fastConn.release();
        }

        if (schemaMatched) {
          isInitialized = true;
          checklistRascunhosReady = true;
          passeiosValeTablesReady = true;
          atividadesTablesEnsured = true;
          conferenciaColumnReady = true;
          combustivelConferenciasReady = true;
          emitStep("db_connect", "done", `${database} conectado (fast-boot)`);
          emitStep("db_core", "done", `Schema v${CURRENT_SCHEMA_VERSION} atualizado`);
          emitStep("db_modules", "done", "Módulos validados (cache)");
          logDb(`VPS Database fast-boot OK (schema v${CURRENT_SCHEMA_VERSION}).`);
          return true;
        }
      } catch (fastErr: any) {
        const code = fastErr?.code;
        if (code === "ER_BAD_DB_ERROR") {
          try {
            await fastPool.end();
          } catch { }
          pool = null;
        } else if (
          code === "ECONNREFUSED" ||
          code === "ETIMEDOUT" ||
          code === "ENOTFOUND" ||
          code === "EHOSTUNREACH" ||
          code === "ER_ACCESS_DENIED_ERROR" ||
          code === "PROTOCOL_CONNECTION_LOST"
        ) {
          connectionError = `Fast-boot connection failed: ${fastErr?.message || fastErr}`;
          emitStep("db_connect", "error", fastErr?.message || "Falha de conexão com MariaDB");
          emitStep("db_core", "warn", "Sem conexão ativa");
          emitStep("db_modules", "warn", "Sem conexão ativa");
          warnDb(`Falha de conexão com MariaDB (${host}:${port}): ${fastErr?.message || fastErr}`);
          return false;
        }
        // ER_NO_SUCH_TABLE or other schema-level errors fall through to full migration
      }
    }
  }

  emitStep("db_connect", "running", `Conectando a ${host}:${port}...`);
  emitActivity("db_connect", 0.25, `Conectando ao MariaDB (${database})...`);

  try {
    logDb(`Connecting to MariaDB to ensure database "${database}" exists...`);
    const tempConnection = await mysql.createConnection({
      host,
      port,
      user,
      password,
    });
    await tempConnection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\`;`);
    await tempConnection.end();
    logDb(`Database "${database}" exists or was successfully created.`);
    emitActivity("db_connect", 0.65, `Banco "${database}" verificado`);
  } catch (err: any) {
    warnDb(`Verificação prévia do banco "${database}": ${err.message || err}`);
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    logDb("MySQL Database not configured. Skipping schema initialization.");
    emitStep("db_connect", "warn", "Pool indisponível (fallback local)");
    emitStep("db_core", "warn", "Ignorado sem pool ativo");
    emitStep("db_modules", "warn", "Ignorado sem pool ativo");
    return false;
  }

  try {
    const connection = await currentPool.getConnection();
    logDb("VPS Database connected. Ensuring tables exist...");
    emitStep("db_connect", "done", `${database} conectado`);
    emitStep("db_core", "running", "Validando tabelas principais...");
    emitActivity("db_core", 0.1, "Validando schema base e migrações...");

    try {
      const colsToAdd = [
        'cpf VARCHAR(20)', 'admissao VARCHAR(20)',
        'rg VARCHAR(50)', 'rgEmissao VARCHAR(20)', 'rgOrgao VARCHAR(50)', 'rgUF VARCHAR(5)',
        'ctps VARCHAR(50)', 'pis VARCHAR(50)', 'dataNascimento VARCHAR(20)', 'estadoCivil VARCHAR(50)',
        'filiacao VARCHAR(255)', 'conjugue VARCHAR(255)', 'grauInstrucao VARCHAR(100)',
        'primeiroEmprego TINYINT(1) DEFAULT 0', 'contratoExperiencia VARCHAR(20)',
        'endereco VARCHAR(255)', 'numero VARCHAR(50)', 'cep VARCHAR(20)', 'cidade VARCHAR(100)',
        'estado VARCHAR(5)', 'telefone VARCHAR(50)', 'contatoEmergencia VARCHAR(100)',
        'salarioBase VARCHAR(50)', 'dadosBancarios VARCHAR(255)',
        'tamanhoCalca VARCHAR(20)', 'tamanhoCamisa VARCHAR(20)', 'tamanhoBota VARCHAR(20)', 'tamanhoCinto VARCHAR(20)'
      ];
      for (const col of colsToAdd) {
        const colName = col.split(' ')[0];
        try {
          await connection.query(`ALTER TABLE Funcionarios ADD COLUMN ${col}`);
          logDb(`[Migration] Added column ${colName} to Funcionarios`);
        } catch (e) {
          // Column probably already exists, ignore
        }
      }
    } catch (e: any) { warnDb(`Erro na migração de Funcionarios: ${e?.message || e}`); }


    // 1. Clientes Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Clientes (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        embarcacaoId VARCHAR(50),
        cota VARCHAR(50),
        telefone VARCHAR(50),
        email VARCHAR(100),
        cpf VARCHAR(50),
        dataCadastro VARCHAR(50),
        cep VARCHAR(20),
        logradouro VARCHAR(255),
        numeroEnd VARCHAR(20),
        complemento VARCHAR(255),
        bairro VARCHAR(100),
        cidade VARCHAR(100),
        estado VARCHAR(10),
        embarcacoes TEXT,
        cnh_cha VARCHAR(50),
        profissao VARCHAR(100),
        estadoCivil VARCHAR(50),
        rg VARCHAR(50),
        orgaoEmissor VARCHAR(100),
        numeroHabilitacao VARCHAR(50),
        validadeHabilitacao VARCHAR(50),
        orgaoEmissorHabilitacao VARCHAR(100),
        categoriaHabilitacao VARCHAR(50),
        dataNascimento VARCHAR(50),
        statusFinanceiro VARCHAR(50) DEFAULT 'em_dia',
        observacoesFinanceiras TEXT,
        plano VARCHAR(20) DEFAULT 'normal',
        asaasCustomerId VARCHAR(100),
        status VARCHAR(20) DEFAULT 'ativo',
        nacionalidade VARCHAR(100),
        statusContrato VARCHAR(50) DEFAULT 'sem_contrato',
        tipoContrato VARCHAR(50) DEFAULT 'aquisicao',
        contratoDataEmissao VARCHAR(50),
        contratoDataAssinatura VARCHAR(50),
        contratoArquivoUrl LONGTEXT,
        contratoArquivoNome VARCHAR(255),
        contratoArquivoTamanho INT,
        contratoObservacoes TEXT,
        contratoAquisicaoStatus VARCHAR(50) DEFAULT 'sem_contrato',
        contratoAquisicaoArquivoUrl LONGTEXT,
        contratoAquisicaoArquivoNome VARCHAR(255),
        contratoAquisicaoArquivoTamanho INT,
        contratoAquisicaoDataAssinatura VARCHAR(50),
        contratoAquisicaoArquivoKey VARCHAR(255),
        contratoAquisicaoArquivoStorage VARCHAR(20),
        contratoAdmStatus VARCHAR(50) DEFAULT 'sem_contrato',
        contratoAdmArquivoUrl LONGTEXT,
        contratoAdmArquivoNome VARCHAR(255),
        contratoAdmArquivoTamanho INT,
        contratoAdmDataAssinatura VARCHAR(50),
        contratoAdmArquivoKey VARCHAR(255),
        contratoAdmArquivoStorage VARCHAR(20),
        contratoValores LONGTEXT,
        contratos LONGTEXT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN bairro VARCHAR(100);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN dataNascimento VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN statusFinanceiro VARCHAR(50) DEFAULT 'em_dia';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN observacoesFinanceiras TEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN cnh_cha VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN profissao VARCHAR(100);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN estadoCivil VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN rg VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN orgaoEmissor VARCHAR(100);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN numeroHabilitacao VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN validadeHabilitacao VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN orgaoEmissorHabilitacao VARCHAR(100);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN categoriaHabilitacao VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN status VARCHAR(20) DEFAULT 'ativo';`); } catch (e) { }

    try {
      await connection.query(`ALTER TABLE Clientes ADD COLUMN plano VARCHAR(20) DEFAULT 'normal';`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE Clientes ADD COLUMN asaasCustomerId VARCHAR(100);`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE Clientes ADD COLUMN acessorios TEXT;`);
    } catch (e) { }

    // Migrações para suporte a contratos oficiais e assinados (R2 / Local)
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN nacionalidade VARCHAR(100);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN statusContrato VARCHAR(50) DEFAULT 'sem_contrato';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN tipoContrato VARCHAR(50) DEFAULT 'aquisicao';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoDataEmissao VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoDataAssinatura VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoArquivoUrl LONGTEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoArquivoNome VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoArquivoTamanho INT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoObservacoes TEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoStatus VARCHAR(50) DEFAULT 'sem_contrato';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoArquivoUrl LONGTEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoArquivoNome VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoArquivoTamanho INT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoDataAssinatura VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoArquivoKey VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAquisicaoArquivoStorage VARCHAR(20);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmStatus VARCHAR(50) DEFAULT 'sem_contrato';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmArquivoUrl LONGTEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmArquivoNome VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmArquivoTamanho INT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmDataAssinatura VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmArquivoKey VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAdmArquivoStorage VARCHAR(20);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoStatus VARCHAR(50) DEFAULT 'sem_contrato';`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoArquivoUrl LONGTEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoArquivoNome VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoArquivoTamanho INT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoDataAssinatura VARCHAR(50);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoArquivoKey VARCHAR(255);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoAditivoArquivoStorage VARCHAR(20);`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratoValores LONGTEXT;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Clientes ADD COLUMN contratos LONGTEXT;`); } catch (e) { }

    // 2. Embarcacoes Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Embarcacoes (
        id VARCHAR(50) PRIMARY KEY,
        tipo VARCHAR(50) NOT NULL,
        nome VARCHAR(255) NOT NULL,
        numero VARCHAR(20),
        modelo VARCHAR(255),
        fabricante VARCHAR(255),
        ano INT,
        chassi VARCHAR(100),
        inscricao VARCHAR(100),
        tipo_propulsao VARCHAR(100),
        potencia VARCHAR(100),
        donos TEXT,
        googleCalendarId VARCHAR(100),
        whatsappGroupId VARCHAR(255),
        emManutencao TINYINT(1) DEFAULT 0,
        temSom TINYINT(1) DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Attempt to add columns if missing
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN emManutencao TINYINT(1) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN dataAlteracaoStatus VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN previsaoLiberacao VARCHAR(20) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN whatsappGroupId VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN imagemUrl VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN temSom TINYINT(1) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN documentoUrl VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN seguroUrl VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN validadeDocumento VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN validadeTie VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN validadeSeguro VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN validadeExtintor VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN chassi VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN inscricao VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN tipo_propulsao VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN potencia VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN marcaMotor VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN acessorios TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN horasMotor INT DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN ultimaAtualizacaoHoras VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN horasUltimaManutencao INT DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN historicoHoras TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN capacidadePassageiros INT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN totalCotas INT DEFAULT 4;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN vaga VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN tamanho VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN comprimento VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN valorCota DECIMAL(12,2) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN taxaAdmMensal DECIMAL(10,2) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN fotos LONGTEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN descricaoComercial TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN regrasOperacao TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN intervaloRevisaoHoras INT NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Embarcacoes ADD COLUMN intervaloRevisaoMeses INT NULL;`);
    } catch (e) { }

    // 3. Reservas Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Reservas (
        id VARCHAR(50) PRIMARY KEY,
        embarcacaoId VARCHAR(50) NOT NULL,
        clienteId VARCHAR(50) NOT NULL,
        data VARCHAR(20) NOT NULL,
        periodo VARCHAR(50) NOT NULL,
        observacoes TEXT,
        googleEventId VARCHAR(255),
        status VARCHAR(50) NOT NULL DEFAULT 'confirmado',
        createdAt VARCHAR(50) NOT NULL,
        horaSaida VARCHAR(50),
        horaChegada VARCHAR(50),
        destino VARCHAR(255),
        pessoasABordo VARCHAR(50),
        fotosChecklistSaida TEXT,
        fotosChecklistChegada TEXT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN horaSaida VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN horaChegada VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosChecklistSaida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosChecklistChegada TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN acessoriosSolicitados TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN previsaoSaida VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN previsaoChegada VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN statusMarina VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN horaDescida VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosChecklistDescida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN operadorDescida VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN operadorSaida VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN operadorChegada VARCHAR(100);`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN destino VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN pessoasABordo VARCHAR(50);`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN somTesteRetorno VARCHAR(50) DEFAULT NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN confirmacaoEnviada TINYINT(1) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN litrosAbastecidos VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN horaSubida VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN operadorSubida VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosChecklistSubida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoLitros VARCHAR(50);`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoStatusCobranca VARCHAR(50);`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoFormaPagamento VARCHAR(50);`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoValorTotal DECIMAL(10, 2);`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoComprovanteUrl TEXT;`);
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoOperador VARCHAR(100);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN abastecimentoObservacao TEXT NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN tipoReserva VARCHAR(20) DEFAULT 'garantida';`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN contestadaPor VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN contestadaEm VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN acessoriosSolicitados TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN origem VARCHAR(20) DEFAULT 'cota';`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN nomeAvulso VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN telefoneAvulso VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN modeloAvulso VARCHAR(255);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN tipoAvulso VARCHAR(20);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN posicaoFila INT DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN combustivelInicial VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN litrosAbastecerPrevio VARCHAR(20);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN marinheiroPiloto VARCHAR(150);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN observacoesDescida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN tentativasConfirmacao INT DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN ultimaTentativaConfirmacao VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosExtrasDescida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN fotosExtrasSubida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN checklistEquipamentos TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN checklistObservacoes TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN observacoesSubida TEXT;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN finalidadeComercial VARCHAR(50);`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE Reservas ADD COLUMN cotaUtilizada VARCHAR(50);`);
    } catch (e) { }

    // Backfill idempotente: numeração de fila (posicaoFila) e statusMarina para reservas antigas/manuais
    try {
      const [missingQueueRows] = await connection.query(`
        SELECT id, data
        FROM Reservas
        WHERE status != 'cancelado'
          AND (posicaoFila IS NULL OR posicaoFila <= 0)
        ORDER BY data ASC, createdAt ASC, id ASC
      `);
      const missingList = missingQueueRows as Array<{ id: string; data: string }>;
      if (missingList.length > 0) {
        const byDate = new Map<string, string[]>();
        for (const row of missingList) {
          if (!row.data) continue;
          if (!byDate.has(row.data)) byDate.set(row.data, []);
          byDate.get(row.data)!.push(row.id);
        }
        for (const [dateStr, ids] of byDate.entries()) {
          const [maxRows] = await connection.query(
            `SELECT COALESCE(MAX(posicaoFila), 0) as maxPos
             FROM Reservas
             WHERE data = ? AND status != 'cancelado'`,
            [dateStr]
          );
          let nextPos = Number((maxRows as any[])[0]?.maxPos || 0);
          for (const resId of ids) {
            nextPos += 1;
            await connection.query(
              `UPDATE Reservas SET posicaoFila = ? WHERE id = ?`,
              [nextPos, resId]
            );
          }
        }
      }

      await connection.query(`
        UPDATE Reservas
        SET statusMarina = CASE
          WHEN horaSubida IS NOT NULL AND horaSubida != '' THEN 'guardada'
          WHEN horaChegada IS NOT NULL AND horaChegada != '' THEN 'chegada'
          WHEN horaSaida IS NOT NULL AND horaSaida != '' THEN 'saida'
          WHEN horaDescida IS NOT NULL AND horaDescida != '' THEN 'pier'
          ELSE 'agendado'
        END
        WHERE statusMarina IS NULL OR statusMarina = ''
      `);
    } catch (backfillErr) {
      console.warn("Reservas backfill migration warning:", backfillErr);
    }

    // 4. ControlesSom Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ControlesSom (
        id VARCHAR(50) PRIMARY KEY,
        reservaId VARCHAR(50),
        embarcacaoId VARCHAR(50) NOT NULL,
        clienteId VARCHAR(50) NOT NULL,
        data VARCHAR(50) NOT NULL,
        somRetirado TINYINT(1) DEFAULT 0,
        somTesteSaida VARCHAR(50),
        somTesteRetorno VARCHAR(50),
        observacoes TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Config Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Config (
        chave VARCHAR(100) PRIMARY KEY,
        valor TEXT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. AdminUsers Table (Security Phase 1)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS AdminUsers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(100) NOT NULL UNIQUE,
        passwordHash VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'admin',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await connection.query(`ALTER TABLE AdminUsers ADD COLUMN role VARCHAR(50) DEFAULT 'admin';`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE AdminUsers ADD COLUMN funcionarioId VARCHAR(50) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE AdminUsers ADD COLUMN nome VARCHAR(150) NULL;`);
    } catch (e) { }

    // 7. ClienteAuth Table (Security Phase 1)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ClienteAuth (
        clienteId VARCHAR(50) PRIMARY KEY,
        passwordHash VARCHAR(255) NOT NULL,
        tokenVersion INT DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Add tokenVersion column if table already exists without it
    try {
      await connection.query("ALTER TABLE ClienteAuth ADD COLUMN tokenVersion INT DEFAULT 1;");
    } catch { }

    // 7b. UserPreferences Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS UserPreferences (
        userId INT PRIMARY KEY,
        logoUrl VARCHAR(500),
        backgroundUrl VARCHAR(500),
        greetingText VARCHAR(500),
        FOREIGN KEY (userId) REFERENCES AdminUsers(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. TransacoesFinanceiras Table (Financial Module)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS TransacoesFinanceiras (
        id VARCHAR(120) PRIMARY KEY,
        tipo VARCHAR(20) NOT NULL,
        categoria VARCHAR(100) NOT NULL,
        valor DECIMAL(10, 2) NOT NULL,
        dataVencimento VARCHAR(20) NOT NULL,
        dataPagamento VARCHAR(20),
        status VARCHAR(20) NOT NULL,
        descricao TEXT,
        clienteId VARCHAR(50),
        embarcacaoId VARCHAR(50),
        comprovante VARCHAR(255),
        createdAt VARCHAR(50) NOT NULL,
        asaasPaymentId VARCHAR(100),
        asaasPaymentUrl VARCHAR(255),
        empresa VARCHAR(50) NOT NULL DEFAULT 'Marina',
        contaBancariaId VARCHAR(50),
        planoContasId VARCHAR(50),
        centroCustoId VARCHAR(50),
        fornecedorId VARCHAR(50),
        grupoParcelamentoId VARCHAR(50),
        numeroParcela INT DEFAULT 1,
        totalParcelas INT DEFAULT 1
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN comprovante VARCHAR(255) NULL;`);
    } catch (e) {
      // Ignore if column already exists
    }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasPaymentId VARCHAR(100) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasPaymentUrl VARCHAR(255) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasBatchId VARCHAR(100) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN reservaId VARCHAR(50) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN metodoPagamento VARCHAR(50) NULL;`);
    } catch (e) { }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN operador VARCHAR(100) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN metadata JSON NULL;`);
    } catch (e) { }

    // Multi-empresa Finance additions:
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN empresa VARCHAR(50) NOT NULL DEFAULT 'Marina';`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN contaBancariaId VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN planoContasId VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN centroCustoId VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN fornecedorId VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN grupoParcelamentoId VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN numeroParcela INT DEFAULT 1;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN totalParcelas INT DEFAULT 1;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN notificacaoEnviada TINYINT(1) DEFAULT 0;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras ADD COLUMN origem_empresa VARCHAR(50) NULL;`);
    } catch (e) { }
    const tfExtraCols = [
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorOriginal DECIMAL(12, 2) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorDesconto DECIMAL(12, 2) DEFAULT 0`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorJuros DECIMAL(12, 2) DEFAULT 0`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorMulta DECIMAL(12, 2) DEFAULT 0`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorPago DECIMAL(12, 2) DEFAULT 0`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorSaldo DECIMAL(12, 2) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN taxaGateway DECIMAL(12, 2) DEFAULT 0`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN valorLiquido DECIMAL(12, 2) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN dataEmissao VARCHAR(20) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN tipoDocumento VARCHAR(10) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN gempConciliacaoStatus VARCHAR(30) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN origemPagamento VARCHAR(30) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasRepasseDestinoId VARCHAR(60) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasRepasseLoteId VARCHAR(60) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN asaasRepassadoEm VARCHAR(30) NULL`,
      `ALTER TABLE TransacoesFinanceiras ADD COLUMN conferenciaStatus VARCHAR(30) NULL`
    ];
    for (const alterSql of tfExtraCols) {
      try {
        await connection.query(alterSql);
      } catch (e) { }
    }

    try {
      await connection.query(`ALTER TABLE TransacoesFinanceiras MODIFY COLUMN id VARCHAR(120) NOT NULL;`);
    } catch (e) { }

    // Performance indexes on TransacoesFinanceiras (critical for GEMP high-volume queries)
    const tfIndexes = [
      `CREATE INDEX idx_tf_dataVencimento ON TransacoesFinanceiras (dataVencimento)`,
      `CREATE INDEX idx_tf_empresa_venc ON TransacoesFinanceiras (empresa, dataVencimento)`,
      `CREATE INDEX idx_tf_cliente_tipo_status ON TransacoesFinanceiras (clienteId, tipo, status)`,
      `CREATE INDEX idx_tf_status_venc ON TransacoesFinanceiras (status, dataVencimento)`,
      `CREATE INDEX idx_tf_origem_empresa ON TransacoesFinanceiras (origem_empresa)`,
      `CREATE INDEX idx_tf_grupo_parcelamento ON TransacoesFinanceiras (grupoParcelamentoId)`,
      `CREATE INDEX idx_tf_asaas_payment ON TransacoesFinanceiras (asaasPaymentId)`,
      `CREATE INDEX idx_tf_categoria ON TransacoesFinanceiras (categoria)`,
      `CREATE INDEX idx_tf_gemp_conciliacao ON TransacoesFinanceiras (gempConciliacaoStatus)`,
      `CREATE INDEX idx_tf_plano_contas ON TransacoesFinanceiras (planoContasId)`,
      `CREATE INDEX idx_tf_conta_bancaria ON TransacoesFinanceiras (contaBancariaId)`,
      `CREATE INDEX idx_tf_centro_custo ON TransacoesFinanceiras (centroCustoId)`,
      `CREATE INDEX idx_tf_fornecedor ON TransacoesFinanceiras (fornecedorId)`,
      `CREATE INDEX idx_tf_asaas_repasse_destino ON TransacoesFinanceiras (asaasRepasseDestinoId)`,
      `CREATE INDEX idx_tf_asaas_repasse_lote ON TransacoesFinanceiras (asaasRepasseLoteId)`,
      `CREATE INDEX idx_tf_conferencia_status ON TransacoesFinanceiras (conferenciaStatus)`
    ];
    for (const idxSql of tfIndexes) {
      try {
        await connection.query(idxSql);
      } catch (e) { }
    }

    // 8a. ContasBancarias Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ContasBancarias (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        empresa VARCHAR(50) NOT NULL,
        banco VARCHAR(100),
        agencia VARCHAR(50),
        conta VARCHAR(50),
        saldoInicial DECIMAL(10, 2) DEFAULT 0,
        status VARCHAR(20) DEFAULT 'ativo',
        parentId VARCHAR(50),
        tipoConta VARCHAR(30) DEFAULT 'banco',
        codBancoFebraban VARCHAR(10),
        titular VARCHAR(120),
        cnpjTitular VARCHAR(20),
        gempBancoId INT,
        asaasWalletId VARCHAR(255),
        asaasSplitAtivo TINYINT(1) DEFAULT 0,
        asaasSplitTipo VARCHAR(20) DEFAULT 'PERCENTAGE',
        asaasSplitValor DECIMAL(10, 2) DEFAULT 100.00,
        isContaPrincipalAsaas TINYINT(1) DEFAULT 0,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const cbExtraCols = [
      `ALTER TABLE ContasBancarias ADD COLUMN asaasWalletId VARCHAR(255)`,
      `ALTER TABLE ContasBancarias ADD COLUMN asaasSplitAtivo TINYINT(1) DEFAULT 0`,
      `ALTER TABLE ContasBancarias ADD COLUMN asaasSplitTipo VARCHAR(20) DEFAULT 'PERCENTAGE'`,
      `ALTER TABLE ContasBancarias ADD COLUMN asaasSplitValor DECIMAL(10, 2) DEFAULT 100.00`,
      `ALTER TABLE ContasBancarias ADD COLUMN isContaPrincipalAsaas TINYINT(1) DEFAULT 0`,
      `ALTER TABLE ContasBancarias ADD COLUMN tipoConta VARCHAR(30) DEFAULT 'banco'`,
      `ALTER TABLE ContasBancarias ADD COLUMN codBancoFebraban VARCHAR(10) NULL`,
      `ALTER TABLE ContasBancarias ADD COLUMN titular VARCHAR(120) NULL`,
      `ALTER TABLE ContasBancarias ADD COLUMN cnpjTitular VARCHAR(20) NULL`,
      `ALTER TABLE ContasBancarias ADD COLUMN gempBancoId INT NULL`
    ];
    for (const alterSql of cbExtraCols) {
      try {
        await connection.query(alterSql);
      } catch (e) { }
    }

    // 8a-bis. AsaasRepassesDestinos & AsaasRepassesLotes Tables
    await connection.query(`
      CREATE TABLE IF NOT EXISTS AsaasRepassesDestinos (
        id VARCHAR(60) PRIMARY KEY,
        nome VARCHAR(120) NOT NULL,
        instituicao VARCHAR(120) NOT NULL,
        tipoCobranca VARCHAR(120) NOT NULL,
        tagCurta VARCHAR(40) NOT NULL,
        chavePix VARCHAR(255) NOT NULL,
        tipoChavePix VARCHAR(30) DEFAULT 'EVP',
        contaBancariaId VARCHAR(60) NULL,
        empresaPadrao VARCHAR(60) NULL,
        corBadge VARCHAR(30) DEFAULT 'indigo',
        ordem INT DEFAULT 0,
        ativo TINYINT(1) DEFAULT 1,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS AsaasRepassesLotes (
        id VARCHAR(60) PRIMARY KEY,
        destinoId VARCHAR(60) NOT NULL,
        destinoNome VARCHAR(120) NOT NULL,
        instituicao VARCHAR(120) NOT NULL,
        chavePix VARCHAR(255) NOT NULL,
        contaBancariaId VARCHAR(60) NULL,
        dataRepasse VARCHAR(20) NOT NULL,
        valorBruto DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorTaxas DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorLiquido DECIMAL(12, 2) NOT NULL DEFAULT 0,
        valorTransferido DECIMAL(12, 2) NOT NULL DEFAULT 0,
        tipoValorTransferido VARCHAR(20) DEFAULT 'liquido',
        quantidadeItens INT NOT NULL DEFAULT 0,
        comprovanteUrl VARCHAR(500) NULL,
        comprovanteNome VARCHAR(255) NULL,
        observacao TEXT NULL,
        operador VARCHAR(120) NULL,
        status VARCHAR(30) DEFAULT 'concluido',
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL,
        INDEX idx_repasse_destino (destinoId),
        INDEX idx_repasse_data (dataRepasse)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const seedNow = new Date().toISOString();
    const defaultRepasseDestinos = [
      ['dest_inter_servicos', 'Peças e Serviços', 'Inter', 'Peças e Serviços', 'INTER-SERVICOS', 'd269e0a7-0db7-438f-8989-38a9e9734f9b', 'EVP', 'gemp_bco_banco_inter_servicos', 'Vale Administradora', 'orange', 1, 1, seedNow, seedNow],
      ['dest_vale_taxa_adm', 'Taxas de Administração', 'Vale Administradora', 'Taxas de Administração', 'VALE-TAXA-ADM', '61037a1e-6dc3-4c83-bfb3-4890858c8f1e', 'EVP', 'conta_1789760160875_0s37i', 'Vale Administradora', 'blue', 2, 1, seedNow, seedNow],
      ['dest_marina_taxas', 'Taxas de Marina', 'Marina', 'Taxas de Marina', 'MARINA-TAXAS', '9aba43b0-e8bd-47af-a18d-cc3cb350fb04', 'EVP', 'gemp_bco_1_8573_1686', 'Marina Velho Chico', 'cyan', 3, 1, seedNow, seedNow],
      ['dest_mexicano_cotas', 'Vendas de Cotas', 'Mexicano', 'Vendas de Cotas', 'MEX-COTAS', '3f986560-40e8-45f0-a258-8785801f05c0', 'EVP', 'gemp_bco_336_0001_1950434', 'Mexicano', 'violet', 4, 1, seedNow, seedNow],
      ['dest_cappta_combustivel', 'Combustível', 'Cappta', 'Combustível', 'CAPPTA-COMB', '057d5c09-ed68-4c12-9871-3a558df7e202', 'EVP', 'gemp_bco_maquininha_cappta', 'Mexicano', 'amber', 5, 1, seedNow, seedNow],
    ];
    for (const row of defaultRepasseDestinos) {
      await connection.query(
        `INSERT IGNORE INTO AsaasRepassesDestinos
         (id, nome, instituicao, tipoCobranca, tagCurta, chavePix, tipoChavePix, contaBancariaId, empresaPadrao, corBadge, ordem, ativo, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row
      );
    }


    // 8.5 CentrosDeCusto Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS CentrosDeCusto (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        empresa VARCHAR(50) NOT NULL,
        status VARCHAR(20) DEFAULT 'ativo',
        gempCcCodigo INT,
        origemSistema VARCHAR(30),
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    try { await connection.query(`ALTER TABLE CentrosDeCusto ADD COLUMN gempCcCodigo INT NULL;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE CentrosDeCusto ADD COLUMN origemSistema VARCHAR(30) NULL;`); } catch (e) { }

    // 8b. PlanosDeContas Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS PlanosDeContas (
        id VARCHAR(50) PRIMARY KEY,
        codigoContabil VARCHAR(50),
        descricao VARCHAR(255) NOT NULL,
        tipo VARCHAR(20) NOT NULL,
        empresa VARCHAR(50) DEFAULT 'Todos',
        status VARCHAR(20) DEFAULT 'ativo',
        parentId VARCHAR(50),
        grau INT DEFAULT 3,
        nivel VARCHAR(1) DEFAULT 'A',
        gempCodReduzido INT,
        origemSistema VARCHAR(30),
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const pcExtraCols = [
      `ALTER TABLE PlanosDeContas ADD COLUMN parentId VARCHAR(50)`,
      `ALTER TABLE PlanosDeContas ADD COLUMN grau INT DEFAULT 3`,
      `ALTER TABLE PlanosDeContas ADD COLUMN nivel VARCHAR(1) DEFAULT 'A'`,
      `ALTER TABLE PlanosDeContas ADD COLUMN gempCodReduzido INT NULL`,
      `ALTER TABLE PlanosDeContas ADD COLUMN origemSistema VARCHAR(30) NULL`
    ];
    for (const alterSql of pcExtraCols) {
      try {
        await connection.query(alterSql);
      } catch (e) { }
    }

    // 8c. Fornecedores Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Fornecedores (
        id VARCHAR(50) PRIMARY KEY,
        nomeFantasia VARCHAR(255) NOT NULL,
        razaoSocial VARCHAR(255),
        cnpjCpf VARCHAR(50),
        empresaId VARCHAR(50),
        dadosBancarios TEXT,
        telefone VARCHAR(40),
        email VARCHAR(120),
        gempFornecedorId INT,
        status VARCHAR(20) DEFAULT 'ativo',
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    try { await connection.query(`ALTER TABLE Fornecedores ADD COLUMN telefone VARCHAR(40) NULL;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Fornecedores ADD COLUMN email VARCHAR(120) NULL;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Fornecedores ADD COLUMN gempFornecedorId INT NULL;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Fornecedores ADD COLUMN categoria VARCHAR(50) NULL DEFAULT 'geral';`); } catch (e) { }

    // 8d. GempCadastrosMap Table (De-Para por empresa evitando colisoes Mex vs Vale)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS GempCadastrosMap (
        entidade VARCHAR(30) NOT NULL,
        origemEmpresa VARCHAR(30) NOT NULL,
        gempCodigo INT NOT NULL,
        localId VARCHAR(50) NOT NULL,
        gempCodigoStr VARCHAR(50) NULL,
        gempNomeOriginal VARCHAR(255) NULL,
        updatedAt VARCHAR(50) NOT NULL,
        PRIMARY KEY (entidade, origemEmpresa, gempCodigo),
        INDEX idx_gcm_local (entidade, localId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8e. AsaasWebhookEvents Table (Idempotencia e auditoria de webhooks Asaas)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS AsaasWebhookEvents (
        eventId VARCHAR(120) PRIMARY KEY,
        eventType VARCHAR(60) NOT NULL,
        paymentId VARCHAR(100) NULL,
        externalReference VARCHAR(120) NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'processed',
        payload JSON NULL,
        processedAt VARCHAR(50) NOT NULL,
        INDEX idx_awe_payment (paymentId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. AtividadesFinanceiras Table (Kanban)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS AtividadesFinanceiras (
        id VARCHAR(50) PRIMARY KEY,
        titulo VARCHAR(255) NOT NULL,
        descricao TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'a_fazer',
        setor VARCHAR(50) DEFAULT 'financeiro',
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await connection.query(`ALTER TABLE AtividadesFinanceiras ADD COLUMN setor VARCHAR(50) DEFAULT 'financeiro';`);
    } catch (e) { }

    // 10. Feedbacks Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Feedbacks (
        id VARCHAR(50) PRIMARY KEY,
        clienteId VARCHAR(50),
        nomeCliente VARCHAR(255),
        telefoneCliente VARCHAR(50),
        categoria VARCHAR(100) NOT NULL,
        nota INT NOT NULL,
        comentario TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'pendente',
        respostaAdmin TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Manutencoes Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Manutencoes (
        id VARCHAR(50) PRIMARY KEY,
        embarcacaoId VARCHAR(50) NOT NULL,
        dataSaida VARCHAR(20) NOT NULL,
        mecanico VARCHAR(255),
        orcamento DECIMAL(10, 2),
        custo DECIMAL(10, 2),
        valorRepassado DECIMAL(10, 2),
        status VARCHAR(50) NOT NULL DEFAULT 'em_andamento',
        createdAt VARCHAR(50) NOT NULL,
        descricaoServico TEXT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const manutCols = [
      "ALTER TABLE Manutencoes ADD COLUMN codigoOS VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN chamadoId VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN tipoManutencaoId VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN tipoManutencaoNome VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN categoria VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN mecanicoResponsavelId VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN mecanicoNome VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN dataEntradaOficina VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN previsaoTermino VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN dataTermino VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN concluidoEm VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN urgencia VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN custoTotal DECIMAL(10, 2);",
      "ALTER TABLE Manutencoes ADD COLUMN titulo VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN tituloChamado VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN dataChamado VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN prazoEntrega VARCHAR(20);",
      "ALTER TABLE Manutencoes ADD COLUMN orcamentoAprovado TINYINT(1) DEFAULT 0;",
      "ALTER TABLE Manutencoes ADD COLUMN localizacao VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN descricaoServico TEXT;",
      "ALTER TABLE Manutencoes ADD COLUMN gerarFinanceiro TINYINT(1) DEFAULT 1;",
      "ALTER TABLE Manutencoes ADD COLUMN horasMotorAtual INT;",
      "ALTER TABLE Manutencoes ADD COLUMN proximaRevisaoHoras INT;",
      "ALTER TABLE Manutencoes ADD COLUMN acessorios TEXT;",
      "ALTER TABLE Manutencoes ADD COLUMN pecas TEXT;",
      "ALTER TABLE Manutencoes ADD COLUMN whatsappStatus VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN clienteId VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN fornecedorId VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN oficinaNome VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN custoReal DECIMAL(10, 2);",
      "ALTER TABLE Manutencoes ADD COLUMN margemLucro DECIMAL(10, 2);",
      "ALTER TABLE Manutencoes ADD COLUMN dataEnvioOrcamento VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN orcamentoStatus VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN cotistasSelecionados TEXT;",
      "ALTER TABLE Manutencoes ADD COLUMN oficinaCnpj VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN dataAprovacao VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN aprovadoPor VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN dataInicioServico VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN dataConclusao VARCHAR(50);",
      "ALTER TABLE Manutencoes ADD COLUMN concluidoPor VARCHAR(255);",
      "ALTER TABLE Manutencoes ADD COLUMN transacoesGeradas TEXT;",
      "ALTER TABLE Manutencoes ADD COLUMN origemServico VARCHAR(30) DEFAULT 'chamado';",
      "ALTER TABLE Manutencoes ADD COLUMN osOrigemId VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN modoBloqueio VARCHAR(30) DEFAULT 'imediato';",
      "ALTER TABLE Manutencoes ADD COLUMN modalidadeCobranca VARCHAR(30) DEFAULT 'rateio_cotistas';",
      "ALTER TABLE Manutencoes ADD COLUMN clienteResponsavelDanoId VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN reservaOrigemId VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN incluirCotaAdministradora TINYINT(1) DEFAULT 0;",
      "ALTER TABLE Manutencoes ADD COLUMN requerAprovacao TINYINT(1) DEFAULT 1;",
      "ALTER TABLE Manutencoes ADD COLUMN quorumMinimoAprovacao INT DEFAULT 3;",
      "ALTER TABLE Manutencoes ADD COLUMN aprovacoesCotistas LONGTEXT NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN responsavelInterno VARCHAR(120) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN timeline LONGTEXT NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN fotos LONGTEXT NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN whatsappLogs LONGTEXT NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN dataInicioBloqueio VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN dataFimBloqueio VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN ultimoRetornoClienteEm VARCHAR(50) NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN ultimoRetornoResumo TEXT NULL;",
      "ALTER TABLE Manutencoes ADD COLUMN proximoRetornoClienteEm VARCHAR(20) NULL;"
    ];
    for (const sql of manutCols) {
      try { await connection.query(sql); } catch (e) { }
    }

    // 12. Mecanicos Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Mecanicos (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        cnpj VARCHAR(50),
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12.1 TiposManutencao Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS TiposManutencao (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        descricao TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      const [existingTipos] = await connection.query("SELECT COUNT(*) as cnt FROM TiposManutencao");
      if ((existingTipos as any[])[0]?.cnt === 0) {
        const defaultTipos = [
          ['tip_1', 'Troca de Óleo e Filtros', 'Substituição de óleo do motor, filtro de óleo, filtro de combustível e rotor', new Date().toISOString()],
          ['tip_2', 'Revisão Preventiva Periódica', 'Checagem completa de 50h, 100h ou anual com troca de fluidos', new Date().toISOString()],
          ['tip_3', 'Reparo de Motor / Rabeta', 'Serviço mecânico em bloco, cabeçote, hélice ou rabeta', new Date().toISOString()],
          ['tip_4', 'Sistema Elétrico & Baterias', 'Inspeção de chicote, alternador, baterias e fiação', new Date().toISOString()],
          ['tip_5', 'Bomba de Porão & Automático', 'Troca ou reparo da bomba de esgotamento e sensor', new Date().toISOString()],
          ['tip_6', 'Tapeçaria & Estofamento', 'Reparo de bancos, capas e acabamento de couro náutico', new Date().toISOString()],
          ['tip_7', 'Pintura, Fibra & Gel Coat', 'Reparos de casco, polimento, retoque de tinta e gel coat', new Date().toISOString()],
          ['tip_8', 'Instalação de Eletrônicos & Som', 'Instalação de GPS, sonar, som náutico e acessórios', new Date().toISOString()],
          ['tip_9', 'Manutenção de Jet Ski', 'Revisão de turbina, cinta, vela e motor de jet ski', new Date().toISOString()],
          ['tip_10', 'Outros Serviços Náuticos', 'Serviços gerais sob demanda', new Date().toISOString()]
        ];
        for (const t of defaultTipos) {
          await connection.query(
            "INSERT IGNORE INTO TiposManutencao (id, nome, descricao, createdAt) VALUES (?, ?, ?, ?)",
            t
          );
        }
      }
    } catch (errTipos) {
      console.warn("Could not seed default TiposManutencao:", errTipos);
    }

    // 13. ChatMessages Table (Internal Portal)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ChatMessages (
        id VARCHAR(50) PRIMARY KEY,
        senderId VARCHAR(50) NOT NULL,
        senderName VARCHAR(100) NOT NULL,
        content TEXT NOT NULL,
        createdAt VARCHAR(50) NOT NULL,
        isSystemMessage TINYINT(1) DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. DriveFolders Table (Internal Portal)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS DriveFolders (
        id VARCHAR(50) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        parentId VARCHAR(50),
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 15. DriveFiles Table (Internal Portal)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS DriveFiles (
        id VARCHAR(50) PRIMARY KEY,
        folderId VARCHAR(50),
        filename VARCHAR(255) NOT NULL,
        originalName VARCHAR(255) NOT NULL,
        mimeType VARCHAR(100),
        size INT,
        uploadedBy VARCHAR(100) NOT NULL,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      await connection.query(`ALTER TABLE DriveFolders ADD COLUMN clienteId VARCHAR(50) DEFAULT NULL;`);
    } catch (e) { }
    try {
      await connection.query(`ALTER TABLE DriveFiles ADD COLUMN clienteId VARCHAR(50) DEFAULT NULL;`);
    } catch (e) { }

    // 16. Funcionarios Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Funcionarios (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        cargo VARCHAR(255),
        setor VARCHAR(255),
        cpf VARCHAR(20),
        admissao VARCHAR(20),
        usuarioId VARCHAR(50),
        turnos TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const funcColsToAdd = [
      'rg VARCHAR(50)', 'rgEmissao VARCHAR(20)', 'rgOrgao VARCHAR(50)', 'rgUF VARCHAR(5)',
      'ctps VARCHAR(50)', 'pis VARCHAR(50)', 'dataNascimento VARCHAR(20)', 'estadoCivil VARCHAR(50)',
      'filiacao VARCHAR(255)', 'conjugue VARCHAR(255)', 'grauInstrucao VARCHAR(100)',
      'primeiroEmprego TINYINT(1) DEFAULT 0', 'contratoExperiencia VARCHAR(20)',
      'endereco VARCHAR(255)', 'numero VARCHAR(50)', 'bairro VARCHAR(100)', 'cep VARCHAR(20)', 'cidade VARCHAR(100)',
      'estado VARCHAR(5)', 'telefone VARCHAR(50)', 'email VARCHAR(150)', 'contatoEmergencia VARCHAR(150)',
      'salarioBase VARCHAR(50)', 'dadosBancarios VARCHAR(255)', 'chavePix VARCHAR(150)',
      'tamanhoCalca VARCHAR(20)', 'tamanhoCamisa VARCHAR(20)', 'tamanhoBota VARCHAR(20)', 'tamanhoCinto VARCHAR(20)',
      'fotoUrl VARCHAR(500)', "status VARCHAR(30) DEFAULT 'ativo'", "tipoContrato VARCHAR(40) DEFAULT 'CLT'",
      'dataDesligamento VARCHAR(20)', 'motivoDesligamento VARCHAR(255)', 'dependentes INT DEFAULT 0',
      'cnhNumero VARCHAR(50)', 'cnhCategoria VARCHAR(20)', 'cnhValidade VARCHAR(20)',
      'chaNumero VARCHAR(50)', 'chaCategoria VARCHAR(60)', 'chaValidade VARCHAR(20)',
      'asoValidade VARCHAR(20)', "escalaTipo VARCHAR(30) DEFAULT '6x1'",
      'limiteDomingosMes INT DEFAULT NULL', 'limiteSemanasMes INT DEFAULT NULL',
      'observacoes TEXT'
    ];
    for (const col of funcColsToAdd) {
      try {
        await connection.query(`ALTER TABLE Funcionarios ADD COLUMN ${col}`);
      } catch (e) { }
    }

    // 17. Folgas Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Folgas (
        id VARCHAR(50) PRIMARY KEY,
        funcionarioId VARCHAR(50) NOT NULL,
        data VARCHAR(20) NOT NULL,
        tipo VARCHAR(50) NOT NULL,
        status VARCHAR(50) NOT NULL,
        motivo TEXT,
        observacao TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    try { await connection.query(`ALTER TABLE Folgas ADD COLUMN feriadoTrabalhado VARCHAR(20)`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Folgas ADD COLUMN dataFim VARCHAR(20)`); } catch (e) { }

    // 17b. FuncionariosDocumentos Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS FuncionariosDocumentos (
        id VARCHAR(50) PRIMARY KEY,
        funcionarioId VARCHAR(50) NOT NULL,
        titulo VARCHAR(255) NOT NULL,
        categoria VARCHAR(50) NOT NULL,
        url VARCHAR(500) NOT NULL,
        nomeArquivo VARCHAR(255),
        mimeType VARCHAR(100),
        dataEmissao VARCHAR(20),
        dataValidade VARCHAR(20),
        observacao TEXT,
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_func_doc_func (funcionarioId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 17c. FuncionariosOcorrencias Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS FuncionariosOcorrencias (
        id VARCHAR(50) PRIMARY KEY,
        funcionarioId VARCHAR(50) NOT NULL,
        tipo VARCHAR(50) NOT NULL,
        titulo VARCHAR(255) NOT NULL,
        data VARCHAR(20) NOT NULL,
        dataFim VARCHAR(20),
        descricao TEXT,
        anexoUrl VARCHAR(500),
        registradoPor VARCHAR(150),
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_func_oco_func (funcionarioId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 18. Leads Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Leads (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        telefone VARCHAR(50) NOT NULL,
        email VARCHAR(100),
        pontuacao INT DEFAULT 0,
        detalhes TEXT,
        status VARCHAR(50) DEFAULT 'novo',
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Auto-migration for Leads columns
    const leadColumnsMigration = [
      "ALTER TABLE Leads ADD COLUMN cidade VARCHAR(100);",
      "ALTER TABLE Leads ADD COLUMN cpf VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN etapaFunil VARCHAR(50) DEFAULT 'novo';",
      "ALTER TABLE Leads ADD COLUMN perfilNautico TEXT;",
      "ALTER TABLE Leads ADD COLUMN embarcacoesInteresse TEXT;",
      "ALTER TABLE Leads ADD COLUMN tipoInteresse VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN vendedorId VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN vendedorNome VARCHAR(150);",
      "ALTER TABLE Leads ADD COLUMN origem VARCHAR(50) DEFAULT 'instagram';",
      "ALTER TABLE Leads ADD COLUMN indicadoPorClienteId VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN indicadoPorClienteNome VARCHAR(150);",
      "ALTER TABLE Leads ADD COLUMN temperatura VARCHAR(20) DEFAULT 'morno';",
      "ALTER TABLE Leads ADD COLUMN valorEstimado DECIMAL(12,2) DEFAULT 0;",
      "ALTER TABLE Leads ADD COLUMN proximoContatoEm VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN dataVisitaAgendada VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN possuiPermuta TINYINT(1) DEFAULT 0;",
      "ALTER TABLE Leads ADD COLUMN resumoPermuta TEXT;",
      "ALTER TABLE Leads ADD COLUMN motivoPerda VARCHAR(255);",
      "ALTER TABLE Leads ADD COLUMN timeline TEXT;",
      "ALTER TABLE Leads ADD COLUMN filaEsperaEmbarcacaoId VARCHAR(50);",
      "ALTER TABLE Leads ADD COLUMN utmSource VARCHAR(100);",
      "ALTER TABLE Leads ADD COLUMN utmMedium VARCHAR(100);",
      "ALTER TABLE Leads ADD COLUMN utmCampaign VARCHAR(100);"
    ];
    for (const migQuery of leadColumnsMigration) {
      try {
        await connection.query(migQuery);
      } catch (e) {
        // Ignora caso coluna já exista
      }
    }

    // Tabelas Comerciais Adicionais (CRM, Propostas, Cotas Reservadas, Permutas, CheckinVisitas)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS PropostasComerciais (
        id VARCHAR(50) PRIMARY KEY,
        codigoProposta VARCHAR(50) NOT NULL,
        leadId VARCHAR(50),
        leadNome VARCHAR(255),
        leadTelefone VARCHAR(50),
        leadEmail VARCHAR(100),
        leadCpf VARCHAR(50),
        vendedorId VARCHAR(50),
        vendedorNome VARCHAR(150),
        embarcacaoId VARCHAR(50) NOT NULL,
        cota VARCHAR(50) NOT NULL,
        tipoCota VARCHAR(50) DEFAULT 'estoque_mexicano',
        repasseClienteId VARCHAR(50),
        valorTotal DECIMAL(12,2) DEFAULT 0,
        valorEntrada DECIMAL(12,2) DEFAULT 0,
        dataVencimentoEntrada VARCHAR(50),
        formaPagamentoEntrada VARCHAR(50),
        numParcelas INT DEFAULT 0,
        valorParcela DECIMAL(12,2) DEFAULT 0,
        diaVencimento INT DEFAULT 10,
        dataPrimeiraParcela VARCHAR(50),
        formaPagamentoParcelas VARCHAR(50),
        baloesIntermediarios TEXT,
        permutaInfo TEXT,
        taxaAdmEstimada DECIMAL(10,2) DEFAULT 0,
        comparativoCustoInfo TEXT,
        status VARCHAR(50) DEFAULT 'enviada',
        validadeAte VARCHAR(50),
        tokenPublico VARCHAR(100) UNIQUE,
        visualizadaEm VARCHAR(50),
        aceitaEm VARCHAR(50),
        observacoes TEXT,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CotasReservadas (
        id VARCHAR(50) PRIMARY KEY,
        embarcacaoId VARCHAR(50) NOT NULL,
        cota VARCHAR(50) NOT NULL,
        propostaId VARCHAR(50),
        leadId VARCHAR(50),
        leadNome VARCHAR(255),
        vendedorId VARCHAR(50),
        vendedorNome VARCHAR(150),
        motivoReserva VARCHAR(255),
        expiraEm VARCHAR(50) NOT NULL,
        status VARCHAR(50) DEFAULT 'ativa',
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS Permutas (
        id VARCHAR(50) PRIMARY KEY,
        propostaId VARCHAR(50),
        leadId VARCHAR(50),
        leadNome VARCHAR(255),
        tipoBem VARCHAR(50) DEFAULT 'lancha',
        marcaModelo VARCHAR(255) NOT NULL,
        ano INT,
        valorPropostoCliente DECIMAL(12,2) DEFAULT 0,
        valorAprovadoDiretoria DECIMAL(12,2),
        statusAvaliacao VARCHAR(50) DEFAULT 'aguardando_avaliacao',
        motivoAvaliacao TEXT,
        avaliadoPor VARCHAR(150),
        avaliadoEm VARCHAR(50),
        fotos TEXT,
        documentos TEXT,
        observacoes TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CheckinVisitas (
        id VARCHAR(50) PRIMARY KEY,
        reservaId VARCHAR(50),
        leadId VARCHAR(50),
        embarcacaoId VARCHAR(50) NOT NULL,
        vendedorId VARCHAR(50),
        dataVisita VARCHAR(50) NOT NULL,
        compareceu TINYINT(1) DEFAULT 1,
        avaliacaoLead INT DEFAULT 5,
        feedbackLead TEXT,
        proximosPassos TEXT,
        temperaturaLead VARCHAR(50) DEFAULT 'quente',
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS HistoricoCotas (
        id VARCHAR(50) PRIMARY KEY,
        embarcacaoId VARCHAR(50) NOT NULL,
        cota VARCHAR(50) NOT NULL,
        tipoOperacao VARCHAR(50) NOT NULL,
        clienteOrigemId VARCHAR(50),
        clienteOrigemNome VARCHAR(255),
        clienteDestinoId VARCHAR(50),
        clienteDestinoNome VARCHAR(255),
        valor DECIMAL(12,2) DEFAULT 0,
        dataOperacao VARCHAR(50) NOT NULL,
        observacoes TEXT,
        criadoPor VARCHAR(150),
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Seed default admin user if none exists
    const [existingAdmins] = await connection.query("SELECT COUNT(*) as cnt FROM AdminUsers");
    const adminCount = (existingAdmins as any[])[0]?.cnt || 0;
    if (adminCount === 0) {
      const crypto = await import("crypto");
      const randomPassword = crypto.randomBytes(8).toString('hex');
      const bcrypt = await import("bcryptjs");
      const defaultHash = await bcrypt.hash(randomPassword, 12);
      await connection.query(
        "INSERT INTO AdminUsers (username, passwordHash) VALUES (?, ?)",
        ["admin", defaultHash]
      );
      const adminAlert = [
        `DEFAULT ADMIN CREATED.`,
        `USERNAME: admin`,
        `PASSWORD: ${randomPassword}`,
        `SAVE THIS PASSWORD NOW. IT WILL NOT BE SHOWN AGAIN.`,
      ].join("\n");
      if (silent) {
        callbacks?.onNotice?.(adminAlert);
      } else {
        console.log(`================================================================`);
        console.log(`⚠️ DEFAULT ADMIN CREATED.`);
        console.log(`USERNAME: admin`);
        console.log(`PASSWORD: ${randomPassword}`);
        console.log(`SAVE THIS PASSWORD NOW. IT WILL NOT BE SHOWN AGAIN.`);
        console.log(`================================================================`);
      }
    }

    // Migration: Clean up bad auto-generated duplicate observations (like "M19 - DEIVID NICO")
    try {
      emitActivity("db_core", 0.35, "Limpando observações de reservas...");
      logDb("Running migration to clean up auto-generated duplicate event observations in Reservas...");
      const [migResult] = await connection.query(`
        UPDATE Reservas 
        SET observacoes = '' 
        WHERE observacoes IN ('Nenhuma', 'Nenhuma.', 'Atualizado via Google Agenda', 'Atualizado via Google Agenda.', 'Nenhuma descrição relevante', 'Nenhuma descrição relevante.', 'Nenhuma observação', 'Nenhuma observacao')
           OR observacoes REGEXP '^M[0-9]{2}[[:space:]]*-'
      `);
      logDb(`Cleaned up ${(migResult as any).affectedRows} duplicate/placeholder observations in Reservas table.`);
    } catch (migErr: any) {
      warnDb(`Limpeza de observações em Reservas ignorada: ${migErr?.message || migErr}`);
    }

    // Migration: Clean up duplicate reservations by googleEventId (keeping the best one)
    try {
      emitActivity("db_core", 0.5, "Verificando reservas duplicadas...");
      logDb("Running migration to clean up duplicate reservations by googleEventId...");
      const [dupRows] = await connection.query(`
        SELECT googleEventId, GROUP_CONCAT(id ORDER BY 
          CASE WHEN status IN ('confirmado', 'agendado') THEN 0 ELSE 1 END,
          createdAt DESC
        ) as ids
        FROM Reservas 
        WHERE googleEventId IS NOT NULL AND googleEventId != '' AND googleEventId NOT LIKE 'g_sim_%'
        GROUP BY googleEventId 
        HAVING COUNT(*) > 1
      `);

      let dupDeleted = 0;
      for (const row of dupRows as any[]) {
        const ids = row.ids.split(',');
        const deleteIds = ids.slice(1);
        if (deleteIds.length > 0) {
          await connection.query('DELETE FROM Reservas WHERE id IN (?)', [deleteIds]);
          dupDeleted += deleteIds.length;
        }
      }
      if (dupDeleted > 0) {
        logDb(`Cleaned up ${dupDeleted} duplicate reservations from Reservas table.`);
      }
    } catch (dupErr: any) {
      warnDb(`Deduplicação de reservas ignorada: ${dupErr?.message || dupErr}`);
    }

    // 18. FuncionariosEPIs Table (Lista fixa de EPIs por funcionário)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS FuncionariosEPIs (
        id VARCHAR(50) PRIMARY KEY,
        funcionarioId VARCHAR(50) NOT NULL,
        descricao VARCHAR(255),
        ca VARCHAR(50),
        quantidade VARCHAR(50),
        dataEntrega VARCHAR(50),
        dataDevolucao VARCHAR(50),
        status VARCHAR(50) DEFAULT 'pendente',
        geradoEm VARCHAR(50),
        historicoTrocas JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 19. HistoricoEPIMensal Table (Log de impressões)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS HistoricoEPIMensal (
        id VARCHAR(50) PRIMARY KEY,
        funcionarioId VARCHAR(50) NOT NULL,
        mesAno VARCHAR(20) NOT NULL,
        dadosSnapshot TEXT NOT NULL,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 20. CatalogoEPIs Table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS CatalogoEPIs (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        caPadrao VARCHAR(50),
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 21. RegistrosAtividades Table (Audit Logs)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS RegistrosAtividades (
        id VARCHAR(50) PRIMARY KEY,
        operadorNome VARCHAR(255) NOT NULL,
        acao VARCHAR(255) NOT NULL,
        detalhes TEXT,
        embarcacaoId VARCHAR(50),
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS ClienteEmpresas (
        clienteId VARCHAR(50) NOT NULL,
        empresa VARCHAR(50) NOT NULL,
        PRIMARY KEY (clienteId, empresa),
        FOREIGN KEY (clienteId) REFERENCES Clientes(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS EmbarcacaoEmpresas (
        embarcacaoId VARCHAR(50) NOT NULL,
        empresa VARCHAR(50) NOT NULL,
        PRIMARY KEY (embarcacaoId, empresa),
        FOREIGN KEY (embarcacaoId) REFERENCES Embarcacoes(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    try {
      emitActivity("db_core", 0.65, "Migrando vínculos multi-empresa...");
      await connection.query(`
        INSERT INTO ClienteEmpresas (clienteId, empresa)
        SELECT id, 'VALE' FROM Clientes
        WHERE id NOT IN (SELECT clienteId FROM ClienteEmpresas)
      `);
      await connection.query(`
        INSERT INTO EmbarcacaoEmpresas (embarcacaoId, empresa)
        SELECT id, 'VALE' FROM Embarcacoes
        WHERE id NOT IN (SELECT embarcacaoId FROM EmbarcacaoEmpresas)
      `);
      logDb("✅ Multi-company associations migrated for existing records.");
    } catch (migErr: any) {
      warnDb(`Migração multi-empresa: ${migErr?.message || migErr}`);
    }

    try {
      const [existingEPIs] = await connection.query("SELECT COUNT(*) as cnt FROM CatalogoEPIs");
      const epiCount = (existingEPIs as any[])[0]?.cnt || 0;
      if (epiCount === 0) {
        const defaultEPIs = [
          { nome: "Óculos Preto", caPadrao: "" },
          { nome: "Chapéu Árabe", caPadrao: "" },
          { nome: "Luva de Borracha", caPadrao: "" },
          { nome: "Luva de Pano", caPadrao: "" },
          { nome: "Sapatilha", caPadrao: "" },
          { nome: "Óculos Transparente", caPadrao: "" },
          { nome: "Calça Térmica", caPadrao: "" },
          { nome: "Protetor Auricular", caPadrao: "" },
          { nome: "Camisa UV", caPadrao: "" },
          { nome: "Repelente", caPadrao: "" },
          { nome: "Protetor Solar", caPadrao: "" },
          { nome: "Macacão de Água", caPadrao: "" },
          { nome: "Colete Homologado Classe 5", caPadrao: "" },
          { nome: "Lanterna de Mão", caPadrao: "" },
          { nome: "Lanterna de Cabeça", caPadrao: "" }
        ];

        for (const epi of defaultEPIs) {
          await connection.query(
            "INSERT INTO CatalogoEPIs (id, nome, caPadrao, createdAt) VALUES (?, ?, ?, ?)",
            [`epi_cat_${Date.now()}_${Math.floor(Math.random() * 1000)}`, epi.nome, epi.caPadrao, new Date().toISOString()]
          );
        }
        logDb(`✅ CatalogoEPIs table seeded with ${defaultEPIs.length} default items.`);
      }
    } catch (seedErr: any) {
      warnDb(`Seed CatalogoEPIs: ${seedErr?.message || seedErr}`);
    }

    try {
      emitActivity("db_core", 0.78, "Padronizando status financeiros...");
      await connection.query("UPDATE TransacoesFinanceiras SET status = 'lancado' WHERE status IN ('pendente', 'em_aprovacao')");
      await connection.query("UPDATE TransacoesFinanceiras SET status = 'vencido' WHERE status = 'atrasado'");
      await connection.query("UPDATE TransacoesFinanceiras SET empresa = 'Marina Velho Chico' WHERE empresa = 'Marina'");
      logDb("✅ Financial statuses migrated to unified format.");
    } catch (migErr: any) {
      warnDb(`Migração de status financeiro: ${migErr?.message || migErr}`);
    }

    // ── Chamados table ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Chamados (
        id VARCHAR(50) PRIMARY KEY,
        codigoChamado VARCHAR(50) NOT NULL,
        embarcacaoId VARCHAR(50) NOT NULL,
        solicitanteTipo VARCHAR(50) NOT NULL,
        solicitanteNome VARCHAR(255) NOT NULL,
        clienteId VARCHAR(50),
        titulo VARCHAR(255) NOT NULL,
        descricaoAvaria TEXT NOT NULL,
        urgencia VARCHAR(20) NOT NULL DEFAULT 'media',
        status VARCHAR(50) NOT NULL DEFAULT 'pendente',
        osId VARCHAR(50),
        dataAbertura VARCHAR(20) NOT NULL,
        observacoesAnalise TEXT,
        createdAt VARCHAR(50) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    const chamadoCols = [
      "ALTER TABLE Chamados ADD COLUMN osIds TEXT;",
      "ALTER TABLE Chamados ADD COLUMN bloqueouEmbarcacao TINYINT(1) DEFAULT 0;",
      "ALTER TABLE Chamados ADD COLUMN dataBloqueio VARCHAR(50);",
      "ALTER TABLE Chamados ADD COLUMN dataResolucao VARCHAR(50);",
      "ALTER TABLE Chamados ADD COLUMN fotos LONGTEXT NULL;",
      "ALTER TABLE Chamados ADD COLUMN possivelDanoCliente TINYINT(1) DEFAULT 0;",
      "ALTER TABLE Chamados ADD COLUMN clienteCausadorId VARCHAR(50) NULL;",
      "ALTER TABLE Chamados ADD COLUMN reservaRelacionadaId VARCHAR(50) NULL;"
    ];
    for (const sql of chamadoCols) {
      try { await connection.query(sql); } catch (e) { }
    }
    logDb("✅ Chamados table ready.");

    try {
      emitActivity("db_core", 0.92, "Reconciliando cotas Mexicano...");
      await ensureInternalMexicanoClient(connection);
      await ensurePasseiosValeClient(connection);
      await ensureFuelEnhancementsSchema(connection);
      await standardizeClientCotasInDatabase(connection, silent);
      await reconcileBoatCotasWithMexicano(connection);
      logDb("✅ Mexicano internal quotas and inventory reconciled for all boats.");
    } catch (mexErr: any) {
      warnDb(`Reconciliação de cotas Mexicano: ${mexErr?.message || mexErr}`);
    }

    emitStep("db_core", "done", "Schema & cotas reconciliados");
    emitStep("db_modules", "running", "Validando Caixa da Marina...");
    emitActivity("db_modules", 0.15, "Validando Caixa da Marina...");

    // ── 27. CaixaMarinaTransacoes Table ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS CaixaMarinaTransacoes (
        id VARCHAR(50) PRIMARY KEY,
        tipo VARCHAR(20) NOT NULL,
        categoria VARCHAR(50) NOT NULL,
        descricao TEXT NOT NULL,
        valor DECIMAL(10, 2) NOT NULL,
        formaPagamento VARCHAR(50) NOT NULL,
        data VARCHAR(20) NOT NULL,
        hora VARCHAR(10),
        status VARCHAR(20) DEFAULT 'confirmado',
        clienteTipo VARCHAR(20) DEFAULT 'avulso',
        clienteId VARCHAR(50) NULL,
        clienteNome VARCHAR(255) NULL,
        embarcacaoId VARCHAR(50) NULL,
        embarcacaoNome VARCHAR(255) NULL,
        reservaId VARCHAR(50) NULL,
        combustivelLitros DECIMAL(10, 2) NULL,
        quantidadeColetes INT NULL,
        coletesDevolvidos TINYINT(1) DEFAULT 0,
        dataDevolucaoColetes VARCHAR(50) NULL,
        comprovanteUrl VARCHAR(500) NULL,
        observacoes TEXT NULL,
        registradoPor VARCHAR(100) NOT NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL,
        INDEX idx_caixa_data (data),
        INDEX idx_caixa_tipo (tipo),
        INDEX idx_caixa_categoria (categoria),
        INDEX idx_caixa_status (status),
        INDEX idx_caixa_forma_pagto (formaPagamento)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // ── 28. CaixaMarinaFechamentos Table ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS CombustivelEstoque (
        id INT PRIMARY KEY DEFAULT 1,
        tanque_principal DECIMAL(10,2) DEFAULT 0,
        tanque_capacidade DECIMAL(10,2) DEFAULT 1000,
        alerta_minimo DECIMAL(10,2) DEFAULT 200,
        galoes_qtd INT DEFAULT 0,
        galoes_capacidade DECIMAL(10,2) DEFAULT 20,
        galao_parcial DECIMAL(10,2) DEFAULT 0,
        ultima_atualizacao VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure the default row exists
    try {
      await connection.query('INSERT IGNORE INTO CombustivelEstoque (id, ultima_atualizacao) VALUES (1, ?)', [new Date().toLocaleDateString('pt-BR')]);
    } catch (e) {
      console.error('Error inserting CombustivelEstoque default row', e);
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CombustivelMovimentacoes (
        id VARCHAR(50) PRIMARY KEY,
        tipo VARCHAR(50) NOT NULL,
        litros DECIMAL(10,2) DEFAULT 0,
        galoes INT DEFAULT 0,
        fornecedor VARCHAR(100),
        nota_fiscal VARCHAR(50),
        valor_total DECIMAL(10,2),
        barco_nome VARCHAR(100),
        operador VARCHAR(100),
        data_hora DATETIME,
        detalhes TEXT,
        diferenca_litros DECIMAL(10,2) DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure tipo column supports full length types (e.g. 'abastecimento_embarcacao')
    try {
      await connection.query(`ALTER TABLE CombustivelMovimentacoes MODIFY COLUMN tipo VARCHAR(50) NOT NULL;`);
    } catch (_) { }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CombustivelHistorico (
        id INT AUTO_INCREMENT PRIMARY KEY,
        data VARCHAR(20) NOT NULL,
        operador VARCHAR(100),
        barco VARCHAR(100),
        litros DECIMAL(10,2),
        detalhes TEXT,
        tipo VARCHAR(20) DEFAULT 'consumo'
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CombustivelConferenciasDiarias (
        id VARCHAR(60) PRIMARY KEY,
        data VARCHAR(15) NOT NULL UNIQUE,
        status VARCHAR(30) NOT NULL DEFAULT 'aberta',
        classificacao VARCHAR(30) NOT NULL DEFAULT 'em_aberto',
        aberturaTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaGaloesCheios INT DEFAULT NULL,
        aberturaGalaoParcialLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaPierLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaTotalLitros DECIMAL(10,2) DEFAULT NULL,
        aberturaOperador VARCHAR(100) DEFAULT NULL,
        aberturaHora VARCHAR(40) DEFAULT NULL,
        aberturaObservacao TEXT DEFAULT NULL,
        quebraNoturnaTanqueLitros DECIMAL(10,2) DEFAULT 0,
        quebraNoturnaPierLitros DECIMAL(10,2) DEFAULT 0,
        quebraNoturnaTotalLitros DECIMAL(10,2) DEFAULT 0,
        entradasTanqueLitros DECIMAL(10,2) DEFAULT 0,
        entradasGaloesLitros DECIMAL(10,2) DEFAULT 0,
        transferenciasTanquePierLitros DECIMAL(10,2) DEFAULT 0,
        saidasAbastecimentoLitros DECIMAL(10,2) DEFAULT 0,
        estornosLitros DECIMAL(10,2) DEFAULT 0,
        saidasLiquidasLitros DECIMAL(10,2) DEFAULT 0,
        vendasCruzadasLitros DECIMAL(10,2) DEFAULT 0,
        esperadoTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        esperadoPierLitros DECIMAL(10,2) DEFAULT NULL,
        esperadoTotalLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoTanqueLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoGaloesCheios INT DEFAULT NULL,
        fechamentoGalaoParcialLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoPierLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoTotalLitros DECIMAL(10,2) DEFAULT NULL,
        fechamentoOperador VARCHAR(100) DEFAULT NULL,
        fechamentoHora VARCHAR(40) DEFAULT NULL,
        fechamentoObservacao TEXT DEFAULT NULL,
        diferencaTanqueLitros DECIMAL(10,2) DEFAULT 0,
        diferencaPierLitros DECIMAL(10,2) DEFAULT 0,
        diferencaTotalLitros DECIMAL(10,2) DEFAULT 0,
        perdaLitros DECIMAL(10,2) DEFAULT 0,
        sobraLitros DECIMAL(10,2) DEFAULT 0,
        percentualDivergencia DECIMAL(10,2) DEFAULT 0,
        precoMedioLitro DECIMAL(10,2) DEFAULT 10.50,
        custoEstimadoPerda DECIMAL(10,2) DEFAULT 0,
        localProvavelPerda VARCHAR(50) DEFAULT 'nenhum',
        toleranciaLitros DECIMAL(10,2) DEFAULT 2.00,
        diagnosticosJson LONGTEXT DEFAULT NULL,
        updatedAt VARCHAR(50) DEFAULT NULL,
        INDEX idx_comb_conf_data (data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS CaixaMarinaFechamentos (
        id VARCHAR(50) PRIMARY KEY,
        data VARCHAR(20) NOT NULL UNIQUE,
        saldoAberturaDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        totalEntradasDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        totalSaidasDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        totalSangriasDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        saldoEsperadoDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        saldoContadoDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        diferencaDinheiro DECIMAL(10, 2) DEFAULT 0.00,
        totalPix DECIMAL(10, 2) DEFAULT 0.00,
        totalCartaoDebito DECIMAL(10, 2) DEFAULT 0.00,
        totalCartaoCredito DECIMAL(10, 2) DEFAULT 0.00,
        totalGeralEntradas DECIMAL(10, 2) DEFAULT 0.00,
        totalGeralSaidas DECIMAL(10, 2) DEFAULT 0.00,
        saldoFinalTotal DECIMAL(10, 2) DEFAULT 0.00,
        status VARCHAR(20) DEFAULT 'aberto',
        abertoPor VARCHAR(100) NULL,
        abertoEm VARCHAR(50) NULL,
        fechadoPor VARCHAR(100) NULL,
        fechadoEm VARCHAR(50) NULL,
        observacoesFechamento TEXT NULL,
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_fechamento_data (data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    logDb("✅ Caixa da Marina tables ready.");
    emitActivity("db_modules", 0.3, "Validando módulo UTV...");

    // ── UTV (Veículos de Trilha) Tables ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS UtvVeiculos (
        id VARCHAR(50) PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        modelo VARCHAR(255),
        ano INT,
        placa_chassi VARCHAR(100),
        kmAtual DECIMAL(10, 2) DEFAULT 0.00,
        horimetroAtual DECIMAL(10, 2) DEFAULT 0.00,
        status VARCHAR(50) DEFAULT 'disponivel',
        imagemUrl TEXT,
        observacoes TEXT,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS UtvCotistas (
        id VARCHAR(50) PRIMARY KEY,
        clienteId VARCHAR(50) NULL,
        nome VARCHAR(255) NOT NULL,
        cotaNumero VARCHAR(50) NOT NULL,
        telefone VARCHAR(50),
        email VARCHAR(100),
        cpf VARCHAR(50),
        limiteDiasAnual INT DEFAULT 30,
        anoExercicio INT DEFAULT 2026,
        status VARCHAR(20) DEFAULT 'ativo',
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_utv_cotistas_ano (anoExercicio)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS UtvUsos (
        id VARCHAR(50) PRIMARY KEY,
        veiculoId VARCHAR(50) NOT NULL,
        cotistaId VARCHAR(50) NOT NULL,
        dataUso VARCHAR(20) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'reservado',
        horaSaida VARCHAR(20),
        kmInicial DECIMAL(10, 2),
        horimetroInicial DECIMAL(10, 2),
        limpezaSaida VARCHAR(50),
        tanqueSaida VARCHAR(50) DEFAULT 'cheio',
        fotosSaida TEXT,
        observacoesSaida TEXT,
        operadorSaida VARCHAR(100),
        horaChegada VARCHAR(20),
        kmFinal DECIMAL(10, 2),
        horimetroFinal DECIMAL(10, 2),
        kmRodado DECIMAL(10, 2) DEFAULT 0.00,
        horasUtilizadas DECIMAL(10, 2) DEFAULT 0.00,
        limpezaChegada VARCHAR(50),
        tanqueChegada VARCHAR(50) DEFAULT 'cheio',
        tanqueCheioDevolvido TINYINT(1) DEFAULT 1,
        comprovanteAbastecimentoUrl TEXT,
        avarias TEXT,
        fotosChegada TEXT,
        observacoesChegada TEXT,
        operadorChegada VARCHAR(100),
        fechadoEm VARCHAR(50),
        fechadoPor VARCHAR(100),
        canceladoEm VARCHAR(50),
        canceladoPor VARCHAR(100),
        motivoCancelamento TEXT,
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_utv_usos_data (dataUso),
        INDEX idx_utv_usos_cotista (cotistaId),
        INDEX idx_utv_usos_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS UtvManutencoes (
        id VARCHAR(50) PRIMARY KEY,
        veiculoId VARCHAR(50) NOT NULL,
        data VARCHAR(20) NOT NULL,
        descricao TEXT NOT NULL,
        valorTotal DECIMAL(10, 2) NOT NULL,
        criterioRateio VARCHAR(20) DEFAULT 'horas',
        detalhesRateio TEXT,
        registradoPor VARCHAR(100),
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_utv_manut_data (data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    logDb("✅ UTV tables ready.");
    emitActivity("db_modules", 0.45, "Validando Comercial & Vendas...");

    // ── Comercial Vendas Table ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS Vendas (
        id VARCHAR(50) PRIMARY KEY,
        codigoVenda VARCHAR(50) NOT NULL,
        dataVenda VARCHAR(20) NOT NULL,
        vendedorNome VARCHAR(150),
        clienteId VARCHAR(50) NOT NULL,
        embarcacaoId VARCHAR(50) NOT NULL,
        cota VARCHAR(50) NOT NULL,
        valorTotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        valorEntrada DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        dataVencimentoEntrada VARCHAR(20),
        formaPagamentoEntrada VARCHAR(100),
        entradaPaga TINYINT(1) DEFAULT 0,
        comprovanteEntrada VARCHAR(500),
        valorRemanescente DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        numParcelas INT NOT NULL DEFAULT 1,
        valorParcela DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        diaVencimento INT NOT NULL DEFAULT 10,
        dataPrimeiraParcela VARCHAR(20),
        formaPagamentoParcelas VARCHAR(100),
        gerouTaxaAdm TINYINT(1) DEFAULT 0,
        valorTaxaAdm DECIMAL(10, 2) DEFAULT 0.00,
        mesesTaxaAdm INT DEFAULT 12,
        diaVencimentoTaxaAdm INT DEFAULT 10,
        dataPrimeiraTaxaAdm VARCHAR(20),
        grupoParcelamentoId VARCHAR(80),
        grupoTaxaAdmId VARCHAR(80),
        transacaoEntradaId VARCHAR(80),
        empresa VARCHAR(50) DEFAULT 'Mexicano',
        planoContasId VARCHAR(50),
        centroCustoId VARCHAR(50),
        contaBancariaId VARCHAR(50),
        observacoes TEXT,
        status VARCHAR(30) DEFAULT 'ativa',
        comissaoLiberadaManual TINYINT(1) DEFAULT 0,
        dataConclusaoProcesso VARCHAR(20),
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_vendas_data (dataVenda),
        INDEX idx_vendas_cliente (clienteId),
        INDEX idx_vendas_embarcacao (embarcacaoId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    try { await connection.query(`ALTER TABLE Vendas ADD COLUMN comissaoLiberadaManual TINYINT(1) DEFAULT 0;`); } catch (e) { }
    try { await connection.query(`ALTER TABLE Vendas ADD COLUMN dataConclusaoProcesso VARCHAR(20);`); } catch (e) { }
    logDb("✅ Vendas table ready.");

    // ── Comercial Comissões — Fechamentos Quinzenais ──
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ComissoesFechamentos (
        id VARCHAR(80) PRIMARY KEY,
        competencia VARCHAR(20) NOT NULL,
        quinzena INT NOT NULL,
        status VARCHAR(30) DEFAULT 'aberto',
        cotasTotalPeriodo INT DEFAULT 0,
        cotasNovasQuinzena INT DEFAULT 0,
        valorUnitarioFaixa DECIMAL(12, 2) DEFAULT 0.00,
        comissaoBasePorVendedor DECIMAL(12, 2) DEFAULT 0.00,
        ajusteRetroativoPorVendedor DECIMAL(12, 2) DEFAULT 0.00,
        bonusSemanalPorVendedor DECIMAL(12, 2) DEFAULT 0.00,
        bonusMensalPorVendedor DECIMAL(12, 2) DEFAULT 0.00,
        totalVariavelPorVendedor DECIMAL(12, 2) DEFAULT 0.00,
        salarioFixoReferencia DECIMAL(12, 2) DEFAULT 1621.00,
        valeRefeicaoReferencia DECIMAL(12, 2) DEFAULT 250.00,
        qtdVendedoresAtivos INT DEFAULT 1,
        totalFolhaVariavelEquipe DECIMAL(12, 2) DEFAULT 0.00,
        dataFechamento VARCHAR(30),
        fechadoPor VARCHAR(150),
        observacoes TEXT,
        updatedAt VARCHAR(50) NOT NULL,
        UNIQUE KEY uk_comp_quinzena (competencia, quinzena)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    logDb("✅ ComissoesFechamentos table ready.");
    emitActivity("db_modules", 0.6, "Validando Notificações & MagicLinks...");

    // 25. NotificacoesLogs Table (Auditoria e Controle de Disparos Automáticos de WhatsApp)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS NotificacoesLogs (
        id VARCHAR(60) PRIMARY KEY,
        tipo VARCHAR(50) NOT NULL,
        referenciaId VARCHAR(60) NOT NULL,
        clienteId VARCHAR(60) NOT NULL,
        clienteNome VARCHAR(255) NULL,
        telefone VARCHAR(50) NOT NULL,
        horarioSlot VARCHAR(20) NULL,
        mensagem TEXT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'sucesso',
        erro TEXT NULL,
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_notif_ref (referenciaId),
        INDEX idx_notif_cliente (clienteId),
        INDEX idx_notif_created (createdAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    logDb("✅ NotificacoesLogs table ready.");

    // 26. MagicLinks Table (Encurtador seguro de links de confirmação e acesso cotista)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS MagicLinks (
        id VARCHAR(60) PRIMARY KEY,
        code VARCHAR(20) UNIQUE NOT NULL,
        clienteId VARCHAR(60) NOT NULL,
        reservaId VARCHAR(60) NULL,
        token TEXT NOT NULL,
        accessCount INT DEFAULT 0,
        lastAccessedAt VARCHAR(50) NULL,
        expiresAt VARCHAR(50) NOT NULL,
        createdAt VARCHAR(50) NOT NULL,
        INDEX idx_magic_code (code),
        INDEX idx_magic_cliente (clienteId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    logDb("✅ MagicLinks table ready.");
    emitActivity("db_modules", 0.75, "Validando Atividades & Checklists...");

    // 27 & 28. AtividadesProgramadas & AtividadesOperacionais (Marinheiros & Serviços Gerais)
    atividadesTablesEnsured = false;
    await ensureAtividadesOperacionaisTables(connection);
    logDb("✅ AtividadesProgramadas & AtividadesOperacionais tables ready.");

    // 29. ChecklistRascunhos Table (Persistência em servidor de checklists em andamento)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ChecklistRascunhos (
        draftKey VARCHAR(191) PRIMARY KEY,
        tipo VARCHAR(30) NOT NULL,
        reservaId VARCHAR(120) NULL,
        embarcacaoId VARCHAR(120) NULL,
        selectedDate VARCHAR(20) NOT NULL,
        boatCode VARCHAR(60) NULL,
        boatName VARCHAR(255) NULL,
        boatTipo VARCHAR(40) NULL,
        isJetSki TINYINT(1) NOT NULL DEFAULT 0,
        totalRequired INT NOT NULL DEFAULT 0,
        step INT NOT NULL DEFAULT 0,
        activeAngleIdx INT NOT NULL DEFAULT 0,
        remoteFotos LONGTEXT NULL,
        extraItems LONGTEXT NULL,
        itensSeguranca TEXT NULL,
        observacoes TEXT NULL,
        angleTimestamps TEXT NULL,
        deletedAngles TEXT NULL,
        reservaSnapshot TEXT NULL,
        embarcacaoSnapshot TEXT NULL,
        operadorNome VARCHAR(120) NULL,
        updatedAt BIGINT NOT NULL,
        INDEX idx_chk_draft_reserva (reservaId, tipo),
        INDEX idx_chk_draft_boat (embarcacaoId, tipo, selectedDate),
        INDEX idx_chk_draft_updated (updatedAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    checklistRascunhosReady = true;
    logDb("✅ ChecklistRascunhos table ready.");
    emitActivity("db_modules", 0.9, "Validando Passeios do Vale...");

    await ensurePasseiosValeTables(connection);
    logDb("✅ Passeios do Vale tables ready.");

    await ensureWhatsappAtendimentoTables(connection);
    logDb("✅ WhatsappAtendimento tables ready.");

    await connection.query(
      `INSERT INTO Config (chave, valor) VALUES ('schema_version', ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)`,
      [CURRENT_SCHEMA_VERSION]
    );
    invalidateConfigCache();

    atividadesTablesEnsured = true;
    checklistRascunhosReady = true;
    passeiosValeTablesReady = true;
    conferenciaColumnReady = true;
    combustivelConferenciasReady = true;
    connection.release();
    isInitialized = true;
    emitStep("db_modules", "done", `10 módulos · v${CURRENT_SCHEMA_VERSION}`);
    logDb("VPS Database tables validated/initialized successfully.");
    return true;
  } catch (err: any) {
    if (silent) {
      callbacks?.onNotice?.(`Falha na inicialização das tabelas: ${err.message || err}`);
      emitStep("db_core", "error", err.message || "Falha ao validar tabelas");
    } else {
      console.error("Failed to initialize database tables: ", err.message || err);
    }
    connectionError = `Table initialization failure: ${err.message || err}`;
    return false;
  }
}

// ---------------- DB Operations ----------------

let dbCache: { data: any; timestamp: number } | null = null;
let inFlightPullPromise: Promise<any> | null = null;
const CACHE_TTL_MS = 180000; // 3 minutes cache (auto-invalidated on writes)
let lastReservationsFetchMs = 0;
let inFlightReservationsRefresh: Promise<any[]> | null = null;
const RESERVATIONS_FRESH_TTL_MS = 5000; // 5s freshness for operational reservations across servers/processes

let cachedTransacoesData: { [key: string]: { timestamp: number; data: any[] } } = {};
let inFlightTransacoesPromises: { [key: string]: Promise<any> | null } = {};

export function invalidateTransacoesCache() {
  cachedTransacoesData = {};
  inFlightTransacoesPromises = {};
}

export function invalidateDbCache() {
  dbCache = null;
  inFlightPullPromise = null;
  lastReservationsFetchMs = 0;
  inFlightReservationsRefresh = null;
  invalidateTransacoesCache();
}

// Helper para padronizar códigos de cota (C1, C2, C3...) e migrar legados ('1/4', 'Cota', etc.)
export function parseExplicitCota(raw: any): string | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s || s.includes('/') || s.includes('%') || s === 'COTA' || s === 'N/A') return null;
  const m = s.match(/^(?:COTA|C)[\s\-_]*0*(\d+)$/i);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n > 0 && n <= 64) return `C${n}`;
  }
  if (/^0*\d+$/.test(s)) {
    const n = parseInt(s, 10);
    if (n > 0 && n <= 64) return `C${n}`;
  }
  return null;
}

/**
 * Varre os clientes no banco de dados MySQL e padroniza os campos `cota` e `embarcacoes`
 * para a nomenclatura oficial C1, C2, C3..., eliminando termos legados como "1/4", "Cota", etc.
 */
export async function standardizeClientCotasInDatabase(connectionOrPool: any, silent = false) {
  try {
    const [clients]: any = await connectionOrPool.query(
      "SELECT id, nome, embarcacaoId, cota, embarcacoes, status FROM Clientes"
    );
    if (!Array.isArray(clients) || clients.length === 0) return;

    const occupiedByBoat = new Map<string, Set<string>>();
    const getOccupiedSet = (boatId: string) => {
      if (!occupiedByBoat.has(boatId)) occupiedByBoat.set(boatId, new Set());
      return occupiedByBoat.get(boatId)!;
    };

    // 1ª Passada: registrar cotas explícitas válidas de clientes não inativos e não da entidade mexicana
    clients.forEach((c: any) => {
      if (c.status === 'inativo' || c.id === MEXICANO_INTERNAL_CLIENT_ID) return;
      let ebs: any[] = [];
      if (c.embarcacoes) {
        try {
          ebs = typeof c.embarcacoes === 'string' ? JSON.parse(c.embarcacoes) : c.embarcacoes;
        } catch {
          ebs = [];
        }
      }
      if (Array.isArray(ebs) && ebs.length > 0) {
        ebs.forEach((eb: any) => {
          if (!eb?.embarcacaoId) return;
          const exp = parseExplicitCota(eb.cota);
          if (exp) {
            getOccupiedSet(eb.embarcacaoId).add(exp);
          }
        });
      } else if (c.embarcacaoId) {
        const exp = parseExplicitCota(c.cota);
        if (exp) {
          getOccupiedSet(c.embarcacaoId).add(exp);
        }
      }
    });

    const allocateNextFreeSlot = (boatId: string): string => {
      if (!boatId) return 'C1';
      const set = getOccupiedSet(boatId);
      let slot = 1;
      while (set.has(`C${slot}`)) slot++;
      const code = `C${slot}`;
      set.add(code);
      return code;
    };

    // 2ª Passada: verificar e atualizar clientes com dados legados ou despadronizados
    for (const c of clients) {
      if (c.id === MEXICANO_INTERNAL_CLIENT_ID) continue;
      let ebs: any[] = [];
      let hadEbs = false;
      if (c.embarcacoes) {
        try {
          ebs = typeof c.embarcacoes === 'string' ? JSON.parse(c.embarcacoes) : c.embarcacoes;
          hadEbs = Array.isArray(ebs) && ebs.length > 0;
        } catch {
          ebs = [];
        }
      }

      let changed = false;
      let newCota = c.cota;
      let newEbs: any[] = [];

      if (hadEbs) {
        newEbs = ebs.map((eb: any, idx: number) => {
          const exp = parseExplicitCota(eb.cota);
          const normalized = exp || (eb.embarcacaoId ? allocateNextFreeSlot(eb.embarcacaoId) : `C${idx + 1}`);
          if (normalized !== eb.cota) changed = true;
          return {
            ...eb,
            cota: normalized
          };
        });
        if (newEbs.length > 0 && newCota !== newEbs[0].cota) {
          newCota = newEbs[0].cota;
          changed = true;
        }
      } else if (c.embarcacaoId) {
        const exp = parseExplicitCota(c.cota);
        const normalized = exp || allocateNextFreeSlot(c.embarcacaoId);
        if (normalized !== c.cota) {
          newCota = normalized;
          changed = true;
        }
        newEbs = [{
          embarcacaoId: c.embarcacaoId,
          cota: newCota,
          plano: c.plano === 'completo' ? 'completo' : 'normal'
        }];
        changed = true;
      } else if (c.cota) {
        const exp = parseExplicitCota(c.cota);
        const normalized = exp || 'C1';
        if (normalized !== c.cota) {
          newCota = normalized;
          changed = true;
        }
      }

      if (changed) {
        const ebsJson = newEbs.length > 0 ? JSON.stringify(newEbs) : (c.embarcacoes || null);
        await connectionOrPool.query(
          "UPDATE Clientes SET cota = ?, embarcacoes = ? WHERE id = ?",
          [newCota, ebsJson, c.id]
        );
      }
    }
    if (!silent) {
      console.log("✅ Clientes cotas standardized in database.");
    }
  } catch (err) {
    console.warn("[standardizeClientCotasInDatabase] Warning:", err);
  }
}

function parseBoatRow(b: any, embarcacaoEmpresasMap?: Map<string, string[]>) {
  let donosList: string[] = [];
  if (b.donos) {
    try {
      donosList = typeof b.donos === 'string' ? JSON.parse(b.donos) : b.donos;
    } catch {
      donosList = [];
    }
  }
  const parsedAcessorios = b.acessorios ? (typeof b.acessorios === 'string' ? (() => { try { return JSON.parse(b.acessorios); } catch { return undefined; } })() : b.acessorios) : undefined;
  let fotosList: string[] = [];
  if (b.fotos) {
    try {
      const parsedFotos = typeof b.fotos === 'string' ? JSON.parse(b.fotos) : b.fotos;
      if (Array.isArray(parsedFotos)) {
        parsedFotos.forEach((f: any) => {
          if (f && typeof f === 'string' && !fotosList.includes(f)) fotosList.push(f);
        });
      }
    } catch { }
  }
  if (fotosList.length === 0 && parsedAcessorios && Array.isArray((parsedAcessorios as any).fotos)) {
    (parsedAcessorios as any).fotos.forEach((f: any) => {
      if (f && typeof f === 'string' && !fotosList.includes(f)) fotosList.push(f);
    });
  }
  if (b.imagemUrl && !fotosList.includes(b.imagemUrl)) {
    fotosList = [b.imagemUrl, ...fotosList];
  }
  const effectiveImagemUrl = b.imagemUrl || fotosList[0] || undefined;
  const effectiveDescricao = b.descricaoComercial || (parsedAcessorios && (parsedAcessorios as any).descricaoComercial) || undefined;

  let rawRegrasOperacao = undefined;
  if (b.regrasOperacao) {
    try {
      rawRegrasOperacao = typeof b.regrasOperacao === 'string' ? JSON.parse(b.regrasOperacao) : b.regrasOperacao;
    } catch { }
  }
  if (!rawRegrasOperacao && parsedAcessorios && (parsedAcessorios as any).regrasOperacao) {
    rawRegrasOperacao = (parsedAcessorios as any).regrasOperacao;
  }
  const resolvedRegrasOperacao = getBoatOperationRules({
    ...b,
    regrasOperacao: rawRegrasOperacao,
    acessorios: parsedAcessorios
  });

  return {
    ...b,
    empresas: embarcacaoEmpresasMap?.get(b.id) || ['VALE'],
    vaga: b.vaga || '',
    tamanho: b.tamanho || b.comprimento || (parsedAcessorios && (parsedAcessorios as any).tamanho) || (parsedAcessorios && (parsedAcessorios as any).comprimento) || '',
    comprimento: b.comprimento || b.tamanho || (parsedAcessorios && (parsedAcessorios as any).comprimento) || (parsedAcessorios && (parsedAcessorios as any).tamanho) || '',
    chassi: b.chassi || '',
    inscricao: b.inscricao || '',
    validadeDocumento: b.validadeDocumento || b.validadeTie || (parsedAcessorios && ((parsedAcessorios as any).validadeDocumento || (parsedAcessorios as any).validadeTie)) || undefined,
    validadeTie: b.validadeTie || b.validadeDocumento || (parsedAcessorios && ((parsedAcessorios as any).validadeTie || (parsedAcessorios as any).validadeDocumento)) || undefined,
    validadeSeguro: b.validadeSeguro || (parsedAcessorios && (parsedAcessorios as any).validadeSeguro) || undefined,
    validadeExtintor: b.validadeExtintor || (parsedAcessorios && (parsedAcessorios as any).validadeExtintor) || undefined,
    tipo_propulsao: b.tipo_propulsao || '',
    potencia: b.potencia || '',
    donos: donosList,
    status: b.status === 'inativo' ? 'inativo' : 'ativo',
    emManutencao: b.emManutencao === 1 || b.emManutencao === true,
    dataAlteracaoStatus: b.dataAlteracaoStatus || undefined,
    previsaoLiberacao: b.previsaoLiberacao || undefined,
    whatsappGroupId: b.whatsappGroupId || undefined,
    temSom: b.temSom === 1 || b.temSom === true,
    imagemUrl: effectiveImagemUrl,
    fotos: fotosList,
    descricaoComercial: effectiveDescricao,
    observacoes: b.observacoes || (parsedAcessorios && (parsedAcessorios as any).observacoes) || '',
    acessorios: parsedAcessorios,
    regrasOperacao: resolvedRegrasOperacao,
    capacidadePassageiros: b.capacidadePassageiros !== null && b.capacidadePassageiros !== undefined ? Number(b.capacidadePassageiros) : undefined,
    totalCotas: b.totalCotas !== null && b.totalCotas !== undefined && Number(b.totalCotas) > 0 ? Number(b.totalCotas) : (b.nome === 'M55' || b.id === 'boat_M55' ? 8 : 4),
    valorCota: b.valorCota !== null && b.valorCota !== undefined ? Number(b.valorCota) : 0,
    taxaAdmMensal: b.taxaAdmMensal !== null && b.taxaAdmMensal !== undefined ? Number(b.taxaAdmMensal) : 0,
    horasMotor: b.horasMotor ? Number(b.horasMotor) : 0,
    ultimaAtualizacaoHoras: b.ultimaAtualizacaoHoras || undefined,
    horasUltimaManutencao: b.horasUltimaManutencao ? Number(b.horasUltimaManutencao) : 0,
    historicoHoras: b.historicoHoras ? (typeof b.historicoHoras === 'string' ? JSON.parse(b.historicoHoras) : b.historicoHoras) : undefined,
    intervaloRevisaoHoras: b.intervaloRevisaoHoras !== null && b.intervaloRevisaoHoras !== undefined && Number(b.intervaloRevisaoHoras) > 0 ? Number(b.intervaloRevisaoHoras) : undefined,
    intervaloRevisaoMeses: b.intervaloRevisaoMeses !== null && b.intervaloRevisaoMeses !== undefined && Number(b.intervaloRevisaoMeses) > 0 ? Number(b.intervaloRevisaoMeses) : undefined,
  };
}

export function parseReservationRow(r: any) {
  let fotosChecklistSaida = [];
  let fotosChecklistChegada = [];
  let fotosChecklistDescida = [];
  let fotosChecklistSubida = [];
  let fotosExtrasDescida = [];
  let fotosExtrasSubida = [];
  let checklistEquipamentos = undefined;
  try { if (r.fotosChecklistSaida) fotosChecklistSaida = JSON.parse(r.fotosChecklistSaida); } catch { }
  try { if (r.fotosChecklistChegada) fotosChecklistChegada = JSON.parse(r.fotosChecklistChegada); } catch { }
  try { if (r.fotosChecklistDescida) fotosChecklistDescida = JSON.parse(r.fotosChecklistDescida); } catch { }
  try { if (r.fotosChecklistSubida) fotosChecklistSubida = JSON.parse(r.fotosChecklistSubida); } catch { }
  try { if (r.fotosExtrasDescida) fotosExtrasDescida = typeof r.fotosExtrasDescida === "string" ? JSON.parse(r.fotosExtrasDescida) : r.fotosExtrasDescida; } catch { }
  try { if (r.fotosExtrasSubida) fotosExtrasSubida = typeof r.fotosExtrasSubida === "string" ? JSON.parse(r.fotosExtrasSubida) : r.fotosExtrasSubida; } catch { }
  try { if (r.checklistEquipamentos) checklistEquipamentos = typeof r.checklistEquipamentos === "string" ? JSON.parse(r.checklistEquipamentos) : r.checklistEquipamentos; } catch { }

  return {
    ...r,
    ...(r.clienteNome ? { clienteNome: r.clienteNome } : {}),
    observações: r.observacoes || "",
    somRetirado: r.somRetirado === 1 || r.somRetirado === true,
    somTesteSaida: r.somTesteSaida || "",
    somTesteRetorno: r.somTesteRetorno || "",
    confirmacaoEnviada: r.confirmacaoEnviada === 1 || r.confirmacaoEnviada === true,
    fotosChecklistSaida,
    fotosChecklistChegada,
    fotosChecklistDescida,
    fotosChecklistSubida,
    fotosExtrasDescida: Array.isArray(fotosExtrasDescida) ? fotosExtrasDescida : [],
    fotosExtrasSubida: Array.isArray(fotosExtrasSubida) ? fotosExtrasSubida : [],
    checklistEquipamentos,
    checklistObservacoes: r.checklistObservacoes || r.observacoesDescida || "",
    observacoesSubida: r.observacoesSubida || "",
    abastecimentoObservacao: r.abastecimentoObservacao || "",
    acessoriosSolicitados: safeJsonParse(r.acessoriosSolicitados),
  };
}

function safeJsonParse(val: any) {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return undefined;
  }
}

function toOptionalNumber(val: any): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const num = Number(val);
  return Number.isNaN(num) ? undefined : num;
}

export function parseManutencaoRow(m: any) {
  const acessoriosParsed = safeJsonParse(m.acessorios);
  const pecasParsed = safeJsonParse(m.pecas);
  const cotistasParsed = safeJsonParse(m.cotistasSelecionados);
  const transacoesParsed = safeJsonParse(m.transacoesGeradas);
  const aprovacoesParsed = safeJsonParse(m.aprovacoesCotistas);
  const timelineParsed = safeJsonParse(m.timeline);
  const fotosParsed = safeJsonParse(m.fotos);
  const whatsappLogsParsed = safeJsonParse(m.whatsappLogs);

  return {
    ...m,
    custoTotal: toOptionalNumber(m.custoTotal),
    orcamento: toOptionalNumber(m.orcamento),
    custo: toOptionalNumber(m.custo),
    valorRepassado: toOptionalNumber(m.valorRepassado),
    custoReal: toOptionalNumber(m.custoReal),
    margemLucro: toOptionalNumber(m.margemLucro),
    horasMotorAtual: toOptionalNumber(m.horasMotorAtual),
    proximaRevisaoHoras: toOptionalNumber(m.proximaRevisaoHoras),
    orcamentoAprovado: m.orcamentoAprovado === 1 || m.orcamentoAprovado === true,
    gerarFinanceiro: m.gerarFinanceiro === 1 || m.gerarFinanceiro === true,
    acessorios: acessoriosParsed && typeof acessoriosParsed === 'object' ? acessoriosParsed : undefined,
    pecas: Array.isArray(pecasParsed) ? pecasParsed : undefined,
    cotistasSelecionados: Array.isArray(cotistasParsed) ? cotistasParsed : undefined,
    transacoesGeradas: Array.isArray(transacoesParsed) ? transacoesParsed : undefined,
    dataConclusao: m.dataConclusao || m.concluidoEm || undefined,
    origemServico: m.origemServico || (m.chamadoId ? 'chamado' : (m.categoria === 'revisao_periodica' ? 'revisao_periodica' : 'avulso')),
    osOrigemId: m.osOrigemId || undefined,
    modoBloqueio: m.modoBloqueio || 'imediato',
    modalidadeCobranca: m.modalidadeCobranca || 'rateio_cotistas',
    clienteResponsavelDanoId: m.clienteResponsavelDanoId || undefined,
    reservaOrigemId: m.reservaOrigemId || undefined,
    incluirCotaAdministradora: m.incluirCotaAdministradora === 1 || m.incluirCotaAdministradora === true,
    requerAprovacao: m.requerAprovacao === 0 || m.requerAprovacao === false ? false : true,
    quorumMinimoAprovacao: toOptionalNumber(m.quorumMinimoAprovacao) ?? 3,
    aprovacoesCotistas: Array.isArray(aprovacoesParsed) ? aprovacoesParsed : undefined,
    responsavelInterno: m.responsavelInterno || undefined,
    timeline: Array.isArray(timelineParsed) ? timelineParsed : undefined,
    fotos: Array.isArray(fotosParsed) ? fotosParsed : undefined,
    whatsappLogs: Array.isArray(whatsappLogsParsed) ? whatsappLogsParsed : undefined,
    dataInicioBloqueio: m.dataInicioBloqueio || undefined,
    dataFimBloqueio: m.dataFimBloqueio || undefined,
    ultimoRetornoClienteEm: m.ultimoRetornoClienteEm || undefined,
    ultimoRetornoResumo: m.ultimoRetornoResumo || undefined,
    proximoRetornoClienteEm: m.proximoRetornoClienteEm || undefined,
  };
}

function parseChamadoRow(c: any) {
  const parsedOsIds = safeJsonParse(c.osIds);
  const osIdsList: string[] = Array.isArray(parsedOsIds) ? parsedOsIds.filter(Boolean) : [];
  if (c.osId && !osIdsList.includes(c.osId)) {
    osIdsList.push(c.osId);
  }
  const fotosParsed = safeJsonParse(c.fotos);

  return {
    ...c,
    osIds: osIdsList.length > 0 ? osIdsList : undefined,
    bloqueouEmbarcacao: c.bloqueouEmbarcacao === 1 || c.bloqueouEmbarcacao === true,
    fotos: Array.isArray(fotosParsed) ? fotosParsed : undefined,
    possivelDanoCliente: c.possivelDanoCliente === 1 || c.possivelDanoCliente === true,
    clienteCausadorId: c.clienteCausadorId || undefined,
    reservaRelacionadaId: c.reservaRelacionadaId || undefined,
  };
}

function parseTransacaoRow(t: any) {
  return {
    ...t,
    metadata: typeof t.metadata === "string" && t.metadata.trim() ? (() => { try { return JSON.parse(t.metadata); } catch { return null; } })() : (t.metadata || null)
  };
}

/**
 * Carregamento rápido e isolado exclusivamente para o Portal do Cliente (sem varrer o banco todo).
 */
export async function getClientPortalData(userId: string) {
  const currentPool = getDbPool();
  if (!currentPool) {
    throw new Error("MySQL Connection pool is offline.");
  }

  const [
    [clientRows],
    [clienteEmpresas],
    [rawTransacoes],
    [chamados]
  ] = await Promise.all([
    currentPool.query("SELECT * FROM Clientes WHERE id = ? LIMIT 1", [userId]),
    currentPool.query("SELECT empresa FROM ClienteEmpresas WHERE clienteId = ?", [userId]),
    currentPool.query("SELECT * FROM TransacoesFinanceiras WHERE clienteId = ? AND tipo = 'receita' ORDER BY dataVencimento DESC", [userId]),
    currentPool.query("SELECT * FROM Chamados WHERE clienteId = ? ORDER BY createdAt DESC", [userId])
  ]);

  const c = (clientRows as any[])[0];
  if (!c) {
    return { client: null, boats: [], reservations: [], transacoes: [], chamados: [], manutencoes: [] };
  }

  const todayStr = getTodayBrasiliaStr();
  const parsedTransacoes = (rawTransacoes as any[]).map(parseTransacaoRow);

  let openCnt = 0;
  let overdueCnt = 0;
  for (const t of parsedTransacoes) {
    if (!isTransactionClosed(t)) {
      openCnt++;
      if (isTransactionBlockingClient(t, todayStr)) {
        overdueCnt++;
      }
    }
  }

  let list: any[] | undefined = undefined;
  if (c.embarcacoes) {
    try {
      list = typeof c.embarcacoes === 'string' ? JSON.parse(c.embarcacoes) : c.embarcacoes;
    } catch {
      list = undefined;
    }
  }

  let contratoValoresParsed = undefined;
  if (c.contratoValores) {
    try {
      contratoValoresParsed = typeof c.contratoValores === 'string' ? JSON.parse(c.contratoValores) : c.contratoValores;
    } catch { }
  }

  let contratosParsed = undefined;
  if (c.contratos) {
    try {
      contratosParsed = typeof c.contratos === 'string' ? JSON.parse(c.contratos) : c.contratos;
    } catch { }
  }

  const empresasList = (clienteEmpresas as any[]).map(r => r.empresa);
  const parsedClient: any = {
    ...c,
    status: c.status || 'ativo',
    empresas: empresasList.length > 0 ? empresasList : ['VALE'],
    embarcacoes: list,
    temLancamentos: parsedTransacoes.length > 0,
    temValoresEmAberto: openCnt > 0,
    statusFinanceiro: overdueCnt > 0 ? 'inadimplente' : (openCnt > 0 ? 'pendente' : 'em_dia'),
    observacoesFinanceiras: c.observacoesFinanceiras || '',
    acessorios: c.acessorios ? (typeof c.acessorios === 'string' ? (() => { try { return JSON.parse(c.acessorios); } catch { return undefined; } })() : c.acessorios) : undefined,
    contratoValores: contratoValoresParsed,
    contratos: contratosParsed,
  };

  if (Array.isArray(parsedClient.embarcacoes) && parsedClient.embarcacoes.length > 0) {
    parsedClient.embarcacoes.forEach((eb: any, idx: number) => {
      eb.cota = parseExplicitCota(eb?.cota) || `C${idx + 1}`;
      eb.plano = eb.plano || (parsedClient.plano === 'completo' ? 'completo' : 'normal');
    });
    parsedClient.embarcacaoId = parsedClient.embarcacoes[0].embarcacaoId;
    parsedClient.cota = parsedClient.embarcacoes[0].cota;
  } else if (parsedClient.embarcacaoId) {
    parsedClient.cota = parseExplicitCota(parsedClient.cota) || 'C1';
    parsedClient.embarcacoes = [{ embarcacaoId: parsedClient.embarcacaoId, cota: parsedClient.cota, plano: parsedClient.plano === 'completo' ? 'completo' : 'normal' }];
  } else if (parsedClient.cota) {
    parsedClient.cota = parseExplicitCota(parsedClient.cota) || 'C1';
  }

  const clientBoatsList: string[] = (
    Array.isArray(parsedClient.embarcacoes) && parsedClient.embarcacoes.length > 0
      ? parsedClient.embarcacoes.map((eb: any) => eb.embarcacaoId)
      : [parsedClient.embarcacaoId]
  ).filter(Boolean);

  if (clientBoatsList.length === 0) {
    return {
      client: parsedClient,
      boats: [],
      reservations: [],
      transacoes: parsedTransacoes,
      chamados: chamados as any[],
      manutencoes: []
    };
  }

  const [
    [boatRows],
    [embarcacaoEmpresasRows],
    [resRows],
    [manutRows]
  ] = await Promise.all([
    currentPool.query("SELECT * FROM Embarcacoes WHERE id IN (?)", [clientBoatsList]),
    currentPool.query("SELECT * FROM EmbarcacaoEmpresas WHERE embarcacaoId IN (?)", [clientBoatsList]),
    currentPool.query(
      "SELECT r.*, COALESCE(c.nome, r.nomeAvulso) as clienteNome FROM Reservas r LEFT JOIN Clientes c ON r.clienteId = c.id WHERE r.embarcacaoId IN (?)",
      [clientBoatsList]
    ),
    currentPool.query("SELECT * FROM Manutencoes WHERE embarcacaoId IN (?) ORDER BY createdAt DESC", [clientBoatsList])
  ]);

  const embarcacaoEmpresasMap = new Map<string, string[]>();
  (embarcacaoEmpresasRows as any[]).forEach(row => {
    if (!embarcacaoEmpresasMap.has(row.embarcacaoId)) embarcacaoEmpresasMap.set(row.embarcacaoId, []);
    embarcacaoEmpresasMap.get(row.embarcacaoId)!.push(row.empresa);
  });

  return {
    client: parsedClient,
    boats: (boatRows as any[]).map(b => parseBoatRow(b, embarcacaoEmpresasMap)),
    reservations: (resRows as any[]).map(parseReservationRow),
    transacoes: parsedTransacoes,
    chamados: (chamados as any[]).map(parseChamadoRow),
    manutencoes: (manutRows as any[]).map(parseManutencaoRow)
  };
}

let lastPullOverdueUpdate = 0;
let lastPullNetWarnAt = 0;

// Fetch core operational database records (parallelized & deduplicated)
export async function pullDatabase(forceFresh = false) {
  if (!forceFresh && dbCache && (Date.now() - dbCache.timestamp < CACHE_TTL_MS)) {
    if (Date.now() - lastReservationsFetchMs >= RESERVATIONS_FRESH_TTL_MS) {
      const currentPool = getDbPool();
      if (currentPool) {
        if (!inFlightReservationsRefresh) {
          inFlightReservationsRefresh = currentPool
            .query("SELECT * FROM Reservas")
            .then(([rows]) => (rows as any[]).map(parseReservationRow))
            .finally(() => {
              inFlightReservationsRefresh = null;
            });
        }
        try {
          const freshReservations = await inFlightReservationsRefresh;
          if (dbCache) {
            dbCache.data = { ...dbCache.data, reservations: freshReservations };
            lastReservationsFetchMs = Date.now();
          }
        } catch (err) {
          console.warn("[pullDatabase reservations refresh warning]:", err);
        }
      }
    }
    return dbCache.data;
  }

  if (!forceFresh && inFlightPullPromise) {
    return inFlightPullPromise;
  }

  const currentPool = getDbPool();
  if (!currentPool) {
    throw new Error("MySQL Connection pool is offline.");
  }

  const runPull = async () => {
    const todayStr = getTodayBrasiliaStr();

    // Auto-update overdue transactions periodically (at most once every 10 minutes instead of on every pull)
    const nowMs = Date.now();
    if (nowMs - lastPullOverdueUpdate > 10 * 60 * 1000) {
      lastPullOverdueUpdate = nowMs;
      currentPool.query(`
        UPDATE TransacoesFinanceiras 
        SET status = 'vencido' 
        WHERE status = 'lancado' 
          AND dataVencimento < ? 
          AND dataVencimento != '' 
          AND dataVencimento IS NOT NULL
      `, [todayStr]).catch(err => console.warn("[pullDatabase overdue update warning]:", err));
    }

    // Batch 1: Core entities in parallel (8 queries within pool limit of 10)
    const [
      [clients],
      [boats],
      [clienteEmpresas],
      [embarcacaoEmpresas],
      [reservations],
      [finCounts],
      [manutencoes],
      [chamados]
    ] = await Promise.all([
      currentPool.query("SELECT * FROM Clientes"),
      currentPool.query("SELECT * FROM Embarcacoes"),
      currentPool.query("SELECT * FROM ClienteEmpresas"),
      currentPool.query("SELECT * FROM EmbarcacaoEmpresas"),
      currentPool.query("SELECT * FROM Reservas"),
      currentPool.query(`
        SELECT clienteId, 
               COUNT(*) as totalCnt,
               SUM(CASE WHEN LOWER(COALESCE(status, '')) NOT IN ('pago', 'cancelado', 'realizado', 'estornado', 'negociado') THEN 1 ELSE 0 END) as openCnt,
               SUM(CASE WHEN ${SQL_BLOCKING_OVERDUE_CONDITION} THEN 1 ELSE 0 END) as overdueCnt
        FROM TransacoesFinanceiras 
        WHERE tipo = 'receita'
        GROUP BY clienteId
      `, [subtractDaysYMD(todayStr, TAXA_ADM_BLOCK_GRACE_DAYS), todayStr]),
      currentPool.query("SELECT * FROM Manutencoes ORDER BY createdAt DESC"),
      currentPool.query("SELECT * FROM Chamados ORDER BY createdAt DESC")
    ]);

    // Batch 2: Auxiliary operational tables + only fuel transactions needed by Marina views (avoids 5.5MB full financial dump)
    const [
      [controlesSom],
      [mecanicos],
      [tiposManutencao],
      [transacoes],
      [funcionarios],
      [folgas],
      [catalogoEPIs],
      [registrosAtividades]
    ] = await Promise.all([
      currentPool.query("SELECT * FROM ControlesSom ORDER BY createdAt DESC"),
      currentPool.query("SELECT * FROM Mecanicos ORDER BY createdAt DESC"),
      currentPool.query("SELECT * FROM TiposManutencao ORDER BY nome ASC"),
      currentPool.query(`
        SELECT * FROM TransacoesFinanceiras
        WHERE LOWER(COALESCE(tipo, 'receita')) != 'despesa'
          AND LOWER(COALESCE(status, '')) NOT IN ('cancelado', 'estornado')
          AND (
            categoria IN ('Abastecimento Marina', 'combustivel', 'Combustível', 'Abastecimento', 'ABASTECIMENTO', 'RECEBIMENTO COMBUSTIVEL')
            OR LOWER(descricao) LIKE '%abastecimento%'
            OR LOWER(descricao) LIKE '%litros%'
          )
        ORDER BY dataVencimento DESC
      `),
      currentPool.query("SELECT * FROM Funcionarios ORDER BY createdAt DESC"),
      currentPool.query("SELECT * FROM Folgas ORDER BY data DESC"),
      currentPool.query("SELECT * FROM CatalogoEPIs ORDER BY nome ASC"),
      currentPool.query("SELECT * FROM RegistrosAtividades ORDER BY createdAt DESC LIMIT 500")
    ]);

    // Batch 3: Catalog tables in parallel
    const [
      [planosContas],
      [centrosCusto],
      [fornecedores],
      [contasBancarias],
      [funcionariosEPIs],
      [historicoEPIMensal],
      [pvBoatsRows]
    ] = await Promise.all([
      currentPool.query("SELECT * FROM PlanosDeContas"),
      currentPool.query("SELECT * FROM CentrosDeCusto"),
      currentPool.query("SELECT * FROM Fornecedores"),
      currentPool.query("SELECT * FROM ContasBancarias"),
      currentPool.query("SELECT * FROM FuncionariosEPIs ORDER BY geradoEm DESC"),
      currentPool.query("SELECT * FROM HistoricoEPIMensal ORDER BY mesAno DESC"),
      currentPool.query("SELECT * FROM PasseiosValeEmbarcacoes WHERE ativo = 1 ORDER BY ordem ASC, nome ASC").catch(() => [[]])
    ]);

    const clienteEmpresasMap = new Map<string, string[]>();
    (clienteEmpresas as any[]).forEach(row => {
      if (!clienteEmpresasMap.has(row.clienteId)) clienteEmpresasMap.set(row.clienteId, []);
      clienteEmpresasMap.get(row.clienteId)!.push(row.empresa);
    });

    const embarcacaoEmpresasMap = new Map<string, string[]>();
    (embarcacaoEmpresas as any[]).forEach(row => {
      if (!embarcacaoEmpresasMap.has(row.embarcacaoId)) embarcacaoEmpresasMap.set(row.embarcacaoId, []);
      embarcacaoEmpresasMap.get(row.embarcacaoId)!.push(row.empresa);
    });

    const finMap = new Map<string, { totalCnt: number; openCnt: number; overdueCnt: number }>();
    (finCounts as any[]).forEach(row => {
      if (row.clienteId) {
        finMap.set(row.clienteId, {
          totalCnt: Number(row.totalCnt) || 0,
          openCnt: Number(row.openCnt) || 0,
          overdueCnt: Number(row.overdueCnt) || 0
        });
      }
    });

    // Parse JSON serializations back to rich arrays/objects
    const parsedClients = (clients as any[]).map(c => {
      let list = undefined;
      if (c.embarcacoes) {
        try {
          list = JSON.parse(c.embarcacoes);
        } catch (err) {
          list = undefined;
        }
      }
      const fin = finMap.get(c.id) || { totalCnt: 0, openCnt: 0, overdueCnt: 0 };
      let contratoValoresParsed = undefined;
      if (c.contratoValores) {
        try {
          contratoValoresParsed = typeof c.contratoValores === 'string' ? JSON.parse(c.contratoValores) : c.contratoValores;
        } catch (e) { }
      }
      let contratosParsed = undefined;
      if (c.contratos) {
        try {
          contratosParsed = typeof c.contratos === 'string' ? JSON.parse(c.contratos) : c.contratos;
        } catch (e) { }
      }

      return {
        ...c,
        status: c.status || 'ativo',
        empresas: clienteEmpresasMap.get(c.id) || ['VALE'],
        embarcacoes: list,
        temLancamentos: fin.totalCnt > 0,
        temValoresEmAberto: fin.openCnt > 0,
        statusFinanceiro: fin.overdueCnt > 0 ? 'inadimplente' : (fin.openCnt > 0 ? 'pendente' : 'em_dia'),
        observacoesFinanceiras: c.observacoesFinanceiras || '',
        acessorios: c.acessorios ? (typeof c.acessorios === 'string' ? JSON.parse(c.acessorios) : c.acessorios) : undefined,
        contratoValores: contratoValoresParsed,
        contratos: contratosParsed,
      };
    });

    // Padronizar cotas em todos os clientes carregados (convertendo '1/4', 'Cota', etc. para C1, C2...)
    const occupiedByBoat = new Map<string, Set<string>>();
    const getOccupiedSet = (boatId: string) => {
      if (!occupiedByBoat.has(boatId)) occupiedByBoat.set(boatId, new Set());
      return occupiedByBoat.get(boatId)!;
    };

    parsedClients.forEach((c: any) => {
      if (c.status === 'inativo') return;
      if (Array.isArray(c.embarcacoes) && c.embarcacoes.length > 0) {
        c.embarcacoes.forEach((eb: any) => {
          if (!eb?.embarcacaoId) return;
          const exp = parseExplicitCota(eb.cota);
          if (exp) {
            eb.cota = exp;
            getOccupiedSet(eb.embarcacaoId).add(exp);
          }
        });
      } else if (c.embarcacaoId) {
        const exp = parseExplicitCota(c.cota);
        if (exp) {
          c.cota = exp;
          getOccupiedSet(c.embarcacaoId).add(exp);
        }
      }
    });

    const allocateNextFreeSlot = (boatId: string): string => {
      if (!boatId) return 'C1';
      const set = getOccupiedSet(boatId);
      let slot = 1;
      while (set.has(`C${slot}`)) slot++;
      const code = `C${slot}`;
      set.add(code);
      return code;
    };

    parsedClients.forEach((c: any) => {
      if (Array.isArray(c.embarcacoes) && c.embarcacoes.length > 0) {
        c.embarcacoes.forEach((eb: any) => {
          if (!eb?.embarcacaoId) {
            eb.cota = parseExplicitCota(eb?.cota) || 'C1';
            eb.plano = eb.plano || (c.plano === 'completo' ? 'completo' : 'normal');
            return;
          }
          eb.cota = parseExplicitCota(eb.cota) || allocateNextFreeSlot(eb.embarcacaoId);
          eb.plano = eb.plano || (c.plano === 'completo' ? 'completo' : 'normal');
        });
        c.embarcacaoId = c.embarcacoes[0].embarcacaoId;
        c.cota = c.embarcacoes[0].cota;
      } else if (c.embarcacaoId) {
        c.cota = parseExplicitCota(c.cota) || allocateNextFreeSlot(c.embarcacaoId);
        c.embarcacoes = [{ embarcacaoId: c.embarcacaoId, cota: c.cota, plano: c.plano === 'completo' ? 'completo' : 'normal' }];
      } else if (c.cota) {
        c.cota = parseExplicitCota(c.cota) || 'C1';
      }
    });

    const parsedBoats = (boats as any[]).map(b => parseBoatRow(b, embarcacaoEmpresasMap));
    const parsedReservations = (reservations as any[]).map(parseReservationRow);
    const parsedControlesSom = (controlesSom as any[]).map(r => ({
      ...r,
      somRetirado: r.somRetirado === 1 || r.somRetirado === true,
    }));

    const result = {
      clients: parsedClients,
      boats: parsedBoats,
      reservations: parsedReservations,
      controlesSom: parsedControlesSom,
      manutencoes: (manutencoes as any[]).map(parseManutencaoRow),
      mecanicos: mecanicos as any[],
      tiposManutencao: tiposManutencao as any[],
      transacoes: (transacoes as any[]).map(parseTransacaoRow),
      funcionarios: (funcionarios as any[]).map(parseFuncionarioRow),
      folgas: folgas as any[],
      catalogoEPIs: catalogoEPIs as any[],
      registrosAtividades: registrosAtividades as any[],
      epis: (funcionariosEPIs as any[]).map(e => ({
        ...e,
        historicoTrocas: e.historicoTrocas ? (typeof e.historicoTrocas === 'string' ? JSON.parse(e.historicoTrocas) : e.historicoTrocas) : []
      })),
      historicoEpis: historicoEPIMensal as any[],
      chamados: (chamados as any[]).map(parseChamadoRow),
      planosContas: planosContas as any[],
      centrosCusto: centrosCusto as any[],
      fornecedores: fornecedores as any[],
      contasBancarias: contasBancarias as any[],
      passeiosValeEmbarcacoes: (pvBoatsRows as any[]).map(parsePasseiosValeBoatRow)
    };

    dbCache = {
      data: result,
      timestamp: Date.now()
    };
    lastReservationsFetchMs = dbCache.timestamp;

    return result;
  };

  inFlightPullPromise = runPull()
    .catch((err) => {
      if (isTransientDbNetworkError(err) && !forceFresh && dbCache?.data) {
        const now = Date.now();
        if (now - lastPullNetWarnAt > 30_000) {
          lastPullNetWarnAt = now;
          console.warn(`[pullDatabase] Banco inacessível (${err.code || err.message}); usando cache recente.`);
        }
        return dbCache.data;
      }
      throw err;
    })
    .finally(() => {
      inFlightPullPromise = null;
    });

  return inFlightPullPromise;
}

export function createValidationError(message: string) {
  const err: any = new Error(message);
  err.statusCode = 400;
  return err;
}

// Upsert a single client record
export async function upsertClient(client: any) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  if (!client || !client.id) throw new Error("Invalid client object: id is required.");

  const isMexClient = client.id === MEXICANO_INTERNAL_CLIENT_ID || isInternalMexicanoEntity(client.id) || isInternalMexicanoEntity(client.nome);
  const nextStatus = client.status || 'ativo';

  // Ler estado anterior do cliente para detectar barcos afetados e evitar bloquear edições de cadastros legados já excedentes
  let prevBoatIds = new Set<string>();
  const prevCountByBoat = new Map<string, number>();
  const prevSlotsByBoat = new Map<string, Set<string>>();
  try {
    const [prevRows]: any = await currentPool.query(
      "SELECT embarcacaoId, cota, embarcacoes, status FROM Clientes WHERE id = ? LIMIT 1",
      [client.id]
    );
    const prev = prevRows && prevRows[0];
    if (prev) {
      const wasActive = (prev.status || 'ativo') !== 'inativo';
      let prevEbs: any[] = [];
      if (prev.embarcacoes) {
        try {
          prevEbs = typeof prev.embarcacoes === 'string' ? JSON.parse(prev.embarcacoes) : prev.embarcacoes;
          if (!Array.isArray(prevEbs)) prevEbs = [];
        } catch {
          prevEbs = [];
        }
      }
      if (prevEbs.length > 0) {
        prevEbs.forEach((eb: any) => {
          if (!eb?.embarcacaoId) return;
          prevBoatIds.add(eb.embarcacaoId);
          if (wasActive) {
            prevCountByBoat.set(eb.embarcacaoId, (prevCountByBoat.get(eb.embarcacaoId) || 0) + 1);
            const code = parseExplicitCota(eb.cota);
            if (code) {
              if (!prevSlotsByBoat.has(eb.embarcacaoId)) prevSlotsByBoat.set(eb.embarcacaoId, new Set());
              prevSlotsByBoat.get(eb.embarcacaoId)!.add(code);
            }
          }
        });
      } else if (prev.embarcacaoId) {
        prevBoatIds.add(prev.embarcacaoId);
        if (wasActive) {
          prevCountByBoat.set(prev.embarcacaoId, 1);
          const code = parseExplicitCota(prev.cota);
          if (code) {
            prevSlotsByBoat.set(prev.embarcacaoId, new Set([code]));
          }
        }
      }
    }
  } catch { }

  // Garantir padronização rigorosa da cota (C1, C2...) antes de persistir no banco MySQL
  let parsedEbs: any[] = [];
  if (client.embarcacoes) {
    try {
      parsedEbs = typeof client.embarcacoes === 'string' ? JSON.parse(client.embarcacoes) : client.embarcacoes;
    } catch {
      parsedEbs = [];
    }
  }

  if (!isMexClient && nextStatus !== 'inativo') {
    const entriesToValidate: Array<{ idx: number; embarcacaoId: string; cota: string | null }> = [];
    if (Array.isArray(parsedEbs) && parsedEbs.length > 0) {
      parsedEbs.forEach((eb: any, idx: number) => {
        if (eb?.embarcacaoId) {
          entriesToValidate.push({
            idx,
            embarcacaoId: eb.embarcacaoId,
            cota: parseExplicitCota(eb?.cota)
          });
        }
      });
    } else if (client.embarcacaoId) {
      entriesToValidate.push({
        idx: 0,
        embarcacaoId: client.embarcacaoId,
        cota: parseExplicitCota(client.cota)
      });
    }

    if (entriesToValidate.length > 0) {
      const boatIds = Array.from(new Set(entriesToValidate.map(e => e.embarcacaoId)));
      const [otherClients]: any = await currentPool.query(
        "SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes WHERE (status IS NULL OR status != 'inativo') AND id != ? AND id != ?",
        [client.id, MEXICANO_INTERNAL_CLIENT_ID]
      );

      for (const bId of boatIds) {
        const [boatRows]: any = await currentPool.query(
          "SELECT id, nome, totalCotas FROM Embarcacoes WHERE id = ? LIMIT 1",
          [bId]
        );
        const boatRow = boatRows && boatRows[0];
        if (!boatRow) continue;

        const totalCotas =
          Number(boatRow.totalCotas) > 0
            ? Number(boatRow.totalCotas)
            : (boatRow.nome === 'M55' || boatRow.id === 'boat_M55' ? 8 : 4);
        const boatLabel = boatRow.nome || bId;

        const otherOccupiedMap = new Map<string, string>();
        let otherRealCount = 0;

        for (const other of otherClients as any[]) {
          let otherEbs: any[] = [];
          if (other.embarcacoes) {
            try {
              otherEbs = typeof other.embarcacoes === 'string' ? JSON.parse(other.embarcacoes) : other.embarcacoes;
              if (!Array.isArray(otherEbs)) otherEbs = [];
            } catch {
              otherEbs = [];
            }
          }
          const matching = otherEbs.filter((eb: any) => eb && eb.embarcacaoId === bId);
          if (matching.length > 0) {
            matching.forEach((eb: any) => {
              otherRealCount++;
              const code = parseExplicitCota(eb.cota);
              if (code && !otherOccupiedMap.has(code)) {
                otherOccupiedMap.set(code, other.nome || other.id);
              }
            });
          } else if (other.embarcacaoId === bId) {
            otherRealCount++;
            const code = parseExplicitCota(other.cota);
            if (code && !otherOccupiedMap.has(code)) {
              otherOccupiedMap.set(code, other.nome || other.id);
            }
          }
        }

        const boatEntries = entriesToValidate.filter(e => e.embarcacaoId === bId);
        const prevCount = prevCountByBoat.get(bId) || 0;
        const prevSlots = prevSlotsByBoat.get(bId) || new Set<string>();

        if (boatEntries.length > prevCount && otherRealCount + boatEntries.length > totalCotas) {
          throw createValidationError(
            `Limite de cotas atingido na embarcação ${boatLabel}: ${otherRealCount} de ${totalCotas} cotas já estão ocupadas por outros cotistas.`
          );
        }

        const usedInClientForBoat = new Set<string>();
        // Primeiro registrar as cotas explícitas informadas
        for (const entry of boatEntries) {
          if (entry.cota) {
            if (usedInClientForBoat.has(entry.cota)) {
              throw createValidationError(
                `A cota ${entry.cota} da embarcação ${boatLabel} foi selecionada mais de uma vez para este cliente.`
              );
            }
            const conflictName = otherOccupiedMap.get(entry.cota);
            if (conflictName) {
              throw createValidationError(
                `A cota ${entry.cota} (${boatLabel}) já pertence ao cotista ${conflictName}.`
              );
            }
            const slotNum = parseInt(entry.cota.replace(/\D/g, ''), 10) || 0;
            if ((slotNum < 1 || slotNum > totalCotas) && !prevSlots.has(entry.cota)) {
              throw createValidationError(
                `A cota ${entry.cota} excede o limite configurado de ${totalCotas} cotas da embarcação ${boatLabel}.`
              );
            }
            usedInClientForBoat.add(entry.cota);
          }
        }

        // Alocar automaticamente o primeiro slot livre dentro de 1..totalCotas para entradas sem cota explícita
        for (const entry of boatEntries) {
          if (!entry.cota) {
            let assigned: string | null = null;
            for (let s = 1; s <= totalCotas; s++) {
              const candidate = `C${s}`;
              if (!otherOccupiedMap.has(candidate) && !usedInClientForBoat.has(candidate)) {
                assigned = candidate;
                break;
              }
            }
            if (!assigned) {
              throw createValidationError(
                `Não há cotas livres dentro do limite de ${totalCotas} cotas na embarcação ${boatLabel}.`
              );
            }
            entry.cota = assigned;
            usedInClientForBoat.add(assigned);
            if (Array.isArray(parsedEbs) && parsedEbs[entry.idx]) {
              parsedEbs[entry.idx].cota = assigned;
            } else if (!Array.isArray(parsedEbs) || parsedEbs.length === 0) {
              client.cota = assigned;
            }
          }
        }
      }
    }
  }

  if (Array.isArray(parsedEbs) && parsedEbs.length > 0) {
    client.embarcacoes = parsedEbs.map((eb: any, idx: number) => ({
      ...eb,
      cota: parseExplicitCota(eb?.cota) || `C${idx + 1}`
    }));
    client.cota = client.embarcacoes[0].cota;
    client.embarcacaoId = client.embarcacoes[0].embarcacaoId || client.embarcacaoId;
  } else if (client.cota) {
    client.cota = parseExplicitCota(client.cota) || 'C1';
  }

  const embarcacoesJson = client.embarcacoes
    ? (typeof client.embarcacoes === 'string' ? client.embarcacoes : JSON.stringify(client.embarcacoes))
    : null;

  const acessoriosJson = client.acessorios
    ? (typeof client.acessorios === 'string' ? client.acessorios : JSON.stringify(client.acessorios))
    : null;

  const contratoValoresJson = client.contratoValores
    ? (typeof client.contratoValores === 'string' ? client.contratoValores : JSON.stringify(client.contratoValores))
    : null;

  const contratosJson = client.contratos
    ? (typeof client.contratos === 'string' ? client.contratos : JSON.stringify(client.contratos))
    : null;

  const query = `
    INSERT INTO Clientes (
      id, nome, embarcacaoId, cota, telefone, email, cpf, dataNascimento, dataCadastro,
      cep, logradouro, numeroEnd, complemento, bairro, cidade, estado, embarcacoes, statusFinanceiro, observacoesFinanceiras, plano, asaasCustomerId, cnh_cha, profissao, estadoCivil, rg, orgaoEmissor, numeroHabilitacao, validadeHabilitacao, orgaoEmissorHabilitacao, categoriaHabilitacao, status, acessorios,
      nacionalidade, statusContrato, tipoContrato, contratoDataEmissao, contratoDataAssinatura,
      contratoArquivoUrl, contratoArquivoNome, contratoArquivoTamanho, contratoObservacoes,
      contratoAquisicaoStatus, contratoAquisicaoArquivoUrl, contratoAquisicaoArquivoNome, contratoAquisicaoArquivoTamanho, contratoAquisicaoDataAssinatura, contratoAquisicaoArquivoKey, contratoAquisicaoArquivoStorage,
      contratoAdmStatus, contratoAdmArquivoUrl, contratoAdmArquivoNome, contratoAdmArquivoTamanho, contratoAdmDataAssinatura, contratoAdmArquivoKey, contratoAdmArquivoStorage,
      contratoValores, contratos
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?
    )
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome),
      embarcacaoId = VALUES(embarcacaoId),
      cota = VALUES(cota),
      telefone = VALUES(telefone),
      email = VALUES(email),
      cpf = VALUES(cpf),
      dataNascimento = VALUES(dataNascimento),
      cep = VALUES(cep),
      logradouro = VALUES(logradouro),
      numeroEnd = VALUES(numeroEnd),
      complemento = VALUES(complemento),
      bairro = VALUES(bairro),
      cidade = VALUES(cidade),
      estado = VALUES(estado),
      embarcacoes = VALUES(embarcacoes),
      statusFinanceiro = VALUES(statusFinanceiro),
      observacoesFinanceiras = VALUES(observacoesFinanceiras),
      plano = VALUES(plano),
      asaasCustomerId = VALUES(asaasCustomerId),
      cnh_cha = VALUES(cnh_cha),
      profissao = VALUES(profissao),
      estadoCivil = VALUES(estadoCivil),
      rg = VALUES(rg),
      orgaoEmissor = VALUES(orgaoEmissor),
      numeroHabilitacao = VALUES(numeroHabilitacao),
      validadeHabilitacao = VALUES(validadeHabilitacao),
      orgaoEmissorHabilitacao = VALUES(orgaoEmissorHabilitacao),
      categoriaHabilitacao = VALUES(categoriaHabilitacao),
      status = VALUES(status),
      acessorios = VALUES(acessorios),
      nacionalidade = VALUES(nacionalidade),
      statusContrato = VALUES(statusContrato),
      tipoContrato = VALUES(tipoContrato),
      contratoDataEmissao = VALUES(contratoDataEmissao),
      contratoDataAssinatura = VALUES(contratoDataAssinatura),
      contratoArquivoUrl = VALUES(contratoArquivoUrl),
      contratoArquivoNome = VALUES(contratoArquivoNome),
      contratoArquivoTamanho = VALUES(contratoArquivoTamanho),
      contratoObservacoes = VALUES(contratoObservacoes),
      contratoAquisicaoStatus = VALUES(contratoAquisicaoStatus),
      contratoAquisicaoArquivoUrl = VALUES(contratoAquisicaoArquivoUrl),
      contratoAquisicaoArquivoNome = VALUES(contratoAquisicaoArquivoNome),
      contratoAquisicaoArquivoTamanho = VALUES(contratoAquisicaoArquivoTamanho),
      contratoAquisicaoDataAssinatura = VALUES(contratoAquisicaoDataAssinatura),
      contratoAquisicaoArquivoKey = VALUES(contratoAquisicaoArquivoKey),
      contratoAquisicaoArquivoStorage = VALUES(contratoAquisicaoArquivoStorage),
      contratoAdmStatus = VALUES(contratoAdmStatus),
      contratoAdmArquivoUrl = VALUES(contratoAdmArquivoUrl),
      contratoAdmArquivoNome = VALUES(contratoAdmArquivoNome),
      contratoAdmArquivoTamanho = VALUES(contratoAdmArquivoTamanho),
      contratoAdmDataAssinatura = VALUES(contratoAdmDataAssinatura),
      contratoAdmArquivoKey = VALUES(contratoAdmArquivoKey),
      contratoAdmArquivoStorage = VALUES(contratoAdmArquivoStorage),
      contratoValores = VALUES(contratoValores),
      contratos = VALUES(contratos)
  `;

  const effectivePlano = (Array.isArray(client.embarcacoes) && client.embarcacoes.some((eb: any) => eb?.plano === 'completo'))
    ? 'completo'
    : (client.plano || 'normal');

  await currentPool.query(query, [
    client.id,
    client.nome || '',
    client.embarcacaoId || null,
    client.cota || null,
    client.telefone || null,
    client.email || null,
    client.cpf || null,
    client.dataNascimento || null,
    client.dataCadastro || new Date().toISOString(),
    client.cep || null,
    client.logradouro || null,
    client.numeroEnd || null,
    client.complemento || null,
    client.bairro || null,
    client.cidade || null,
    client.estado || null,
    embarcacoesJson,
    client.statusFinanceiro || 'em_dia',
    client.observacoesFinanceiras || null,
    effectivePlano,
    client.asaasCustomerId || null,
    client.cnh_cha || null,
    client.profissao || null,
    client.estadoCivil || null,
    client.rg || null,
    client.orgaoEmissor || null,
    client.numeroHabilitacao || null,
    client.validadeHabilitacao || null,
    client.orgaoEmissorHabilitacao || null,
    client.categoriaHabilitacao || null,
    client.status || 'ativo',
    acessoriosJson,
    client.nacionalidade || null,
    client.statusContrato || 'sem_contrato',
    client.tipoContrato || 'aquisicao',
    client.contratoDataEmissao || null,
    client.contratoDataAssinatura || null,
    client.contratoArquivoUrl || null,
    client.contratoArquivoNome || null,
    client.contratoArquivoTamanho ? Number(client.contratoArquivoTamanho) : null,
    client.contratoObservacoes || null,
    client.contratoAquisicaoStatus || null,
    client.contratoAquisicaoArquivoUrl || null,
    client.contratoAquisicaoArquivoNome || null,
    client.contratoAquisicaoArquivoTamanho ? Number(client.contratoAquisicaoArquivoTamanho) : null,
    client.contratoAquisicaoDataAssinatura || null,
    client.contratoAquisicaoArquivoKey || null,
    client.contratoAquisicaoArquivoStorage || null,
    client.contratoAdmStatus || null,
    client.contratoAdmArquivoUrl || null,
    client.contratoAdmArquivoNome || null,
    client.contratoAdmArquivoTamanho ? Number(client.contratoAdmArquivoTamanho) : null,
    client.contratoAdmDataAssinatura || null,
    client.contratoAdmArquivoKey || null,
    client.contratoAdmArquivoStorage || null,
    contratoValoresJson,
    contratosJson
  ]);

  if (client.id && client.empresas && Array.isArray(client.empresas)) {
    await currentPool.query("DELETE FROM ClienteEmpresas WHERE clienteId = ?", [client.id]);
    const uniqueEmpresas = Array.from(new Set(client.empresas.map((e: any) => String(e).trim()).filter(Boolean)));
    if (uniqueEmpresas.length > 0) {
      const values = uniqueEmpresas.map((e: string) => [client.id, e]);
      await currentPool.query("INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES ?", [values]);
    }
  }

  // Reconciliar cotas e donos de todas as embarcações afetadas (anteriores + atuais)
  if (!isMexClient) {
    const newBoatIds = new Set<string>();
    if (Array.isArray(client.embarcacoes) && client.embarcacoes.length > 0) {
      client.embarcacoes.forEach((eb: any) => {
        if (eb?.embarcacaoId) newBoatIds.add(eb.embarcacaoId);
      });
    } else if (client.embarcacaoId) {
      newBoatIds.add(client.embarcacaoId);
    }
    const affectedBoatIds = new Set<string>([...prevBoatIds, ...newBoatIds]);
    for (const bId of affectedBoatIds) {
      await reconcileBoatCotasWithMexicano(currentPool, bId);
    }
  }
}

// Soft-deactivate a single client record (prevent data loss)
export async function deleteClient(id: string) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const affectedBoatIds = new Set<string>();
  try {
    const [rows]: any = await currentPool.query(
      "SELECT embarcacaoId, embarcacoes FROM Clientes WHERE id = ? LIMIT 1",
      [id]
    );
    const row = rows && rows[0];
    if (row) {
      if (row.embarcacaoId) affectedBoatIds.add(row.embarcacaoId);
      if (row.embarcacoes) {
        try {
          const ebs = typeof row.embarcacoes === 'string' ? JSON.parse(row.embarcacoes) : row.embarcacoes;
          if (Array.isArray(ebs)) {
            ebs.forEach((eb: any) => {
              if (eb?.embarcacaoId) affectedBoatIds.add(eb.embarcacaoId);
            });
          }
        } catch { }
      }
    }
  } catch { }

  await currentPool.query("UPDATE Clientes SET status = 'inativo' WHERE id = ?", [id]);

  for (const bId of affectedBoatIds) {
    await reconcileBoatCotasWithMexicano(currentPool, bId);
  }
}

export async function deleteControleSom(id: string) {
  const currentPool = getDbPool();
  if (currentPool) {
    await currentPool.query("DELETE FROM ControlesSom WHERE id = ?", [id]);
    invalidateDbCache();
  }
}

export async function upsertRegistroAtividade(data: any) {
  const currentPool = getDbPool();
  if (!currentPool) return;

  const id = data.id || `log_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const operadorNome = data.operadorNome || 'Sistema';
  const acao = data.acao || '';
  const detalhes = data.detalhes || '';
  const embarcacaoId = data.embarcacaoId || null;
  const createdAt = data.createdAt || new Date().toISOString();

  await currentPool.query(
    `INSERT INTO RegistrosAtividades (id, operadorNome, acao, detalhes, embarcacaoId, createdAt)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, operadorNome, acao, detalhes, embarcacaoId, createdAt]
  );

  invalidateDbCache();
}

// Upsert a single boat record

// ============================================================================
// LÓGICA DE TITULARIDADE & ESTOQUE COMERCIAL (ENTIDADE INTERNA EL MEXICANO)
// ============================================================================
export const MEXICANO_INTERNAL_CLIENT_ID = 'cli_112';
export const MEXICANO_INTERNAL_CLIENT_NAME = 'MEXICANO LANCHAS LTDA';

export function isInternalMexicanoEntity(idOrName?: string | null): boolean {
  if (!idOrName) return false;
  const s = String(idOrName).trim().toLowerCase();
  return (
    s === 'cli_112' ||
    s === 'cli_mexicano_internal' ||
    s === 'mexicano lanchas ltda' ||
    s === 'mexicano lanchas' ||
    s === 'el mexicano' ||
    s === 'mexicano' ||
    s.includes('mexicano lanchas')
  );
}

export async function ensureInternalMexicanoClient(connectionOrPool: any) {
  const [rows] = await connectionOrPool.query(
    "SELECT id, nome, embarcacoes FROM Clientes WHERE id = ?",
    [MEXICANO_INTERNAL_CLIENT_ID]
  );
  if ((rows as any[]).length === 0) {
    const now = new Date().toISOString();
    await connectionOrPool.query(
      `INSERT INTO Clientes (id, nome, telefone, dataCadastro, status, embarcacoes)
       VALUES (?, ?, ?, ?, 'ativo', '[]')`,
      [MEXICANO_INTERNAL_CLIENT_ID, MEXICANO_INTERNAL_CLIENT_NAME, '558796552883', now]
    );
    await connectionOrPool.query(
      "INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES (?, 'VALE'), (?, 'MEXICANO')",
      [MEXICANO_INTERNAL_CLIENT_ID, MEXICANO_INTERNAL_CLIENT_ID]
    );
  }
}

export async function ensurePasseiosValeClient(connectionOrPool: any) {
  const [rows] = await connectionOrPool.query(
    "SELECT id FROM Clientes WHERE id = ?",
    [PASSEIOS_VALE_CLIENT_ID]
  );
  if ((rows as any[]).length === 0) {
    const now = new Date().toISOString();
    await connectionOrPool.query(
      `INSERT INTO Clientes (id, nome, telefone, dataCadastro, status, embarcacoes)
       VALUES (?, ?, NULL, ?, 'ativo', '[]')`,
      [PASSEIOS_VALE_CLIENT_ID, PASSEIOS_VALE_CLIENT_NAME, now]
    );
  }
  await connectionOrPool.query(
    "INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES (?, 'MARINA')",
    [PASSEIOS_VALE_CLIENT_ID]
  );
}

export async function ensurePecasServicosClient(connectionOrPool: any) {
  const [rows] = await connectionOrPool.query(
    "SELECT id FROM Clientes WHERE id = ?",
    [PECAS_SERVICOS_CLIENT_ID]
  );
  if ((rows as any[]).length === 0) {
    const now = new Date().toISOString();
    await connectionOrPool.query(
      `INSERT INTO Clientes (id, nome, telefone, dataCadastro, status, embarcacoes)
       VALUES (?, ?, NULL, ?, 'ativo', '[]')`,
      [PECAS_SERVICOS_CLIENT_ID, PECAS_SERVICOS_CLIENT_NAME, now]
    );
  }
  await connectionOrPool.query(
    "INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES (?, 'MARINA')",
    [PECAS_SERVICOS_CLIENT_ID]
  );
}

export async function reconcileBoatCotasWithMexicano(connectionOrPool: any, specificBoatId?: string) {
  try {
    await ensureInternalMexicanoClient(connectionOrPool);

    const boatQuery = specificBoatId
      ? "SELECT id, nome, totalCotas, donos FROM Embarcacoes WHERE id = ?"
      : "SELECT id, nome, totalCotas, donos FROM Embarcacoes";
    const [boatRows] = await connectionOrPool.query(boatQuery, specificBoatId ? [specificBoatId] : []);

    const [empRows] = await connectionOrPool.query(
      specificBoatId
        ? "SELECT embarcacaoId, empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?"
        : "SELECT embarcacaoId, empresa FROM EmbarcacaoEmpresas",
      specificBoatId ? [specificBoatId] : []
    );
    const boatEmpresasMap = new Map<string, string[]>();
    (empRows as any[]).forEach((r: any) => {
      if (!boatEmpresasMap.has(r.embarcacaoId)) boatEmpresasMap.set(r.embarcacaoId, []);
      boatEmpresasMap.get(r.embarcacaoId)!.push(r.empresa);
    });

    const [clientRows] = await connectionOrPool.query(
      "SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes WHERE (status IS NULL OR status != 'inativo') AND id != ?",
      [MEXICANO_INTERNAL_CLIENT_ID]
    );
    const activeRealClientIds = new Set<string>((clientRows as any[]).map((c: any) => c.id));

    const [mexRows] = await connectionOrPool.query(
      "SELECT id, embarcacoes FROM Clientes WHERE id = ?",
      [MEXICANO_INTERNAL_CLIENT_ID]
    );
    let mexEmbarcacoes: Array<{ embarcacaoId: string; cota: string;[key: string]: any }> = [];
    if (mexRows && (mexRows as any[])[0]?.embarcacoes) {
      try {
        const raw = (mexRows as any[])[0].embarcacoes;
        mexEmbarcacoes = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!Array.isArray(mexEmbarcacoes)) mexEmbarcacoes = [];
      } catch {
        mexEmbarcacoes = [];
      }
    }

    for (const b of boatRows as any[]) {
      const bId = b.id;
      const empresas = boatEmpresasMap.get(bId) || ['VALE'];
      const isValeBoat = empresas.includes('VALE') || empresas.length === 0;

      let currentDonos: string[] = [];
      if (b.donos) {
        try {
          currentDonos = typeof b.donos === 'string' ? JSON.parse(b.donos) : b.donos;
          if (!Array.isArray(currentDonos)) currentDonos = [];
        } catch {
          currentDonos = [];
        }
      }

      const occupiedByRealClients = new Set<string>();
      const realOwnerIds: string[] = [];
      const realOwnerIdSet = new Set<string>();
      let realEntryCount = 0;

      for (const cli of clientRows as any[]) {
        let cliEbs: any[] = [];
        if (cli.embarcacoes) {
          try {
            cliEbs = typeof cli.embarcacoes === 'string' ? JSON.parse(cli.embarcacoes) : cli.embarcacoes;
            if (!Array.isArray(cliEbs)) cliEbs = [];
          } catch {
            cliEbs = [];
          }
        }
        const matchingEbs = cliEbs.filter(eb => eb && eb.embarcacaoId === bId);
        if (matchingEbs.length > 0) {
          if (!realOwnerIdSet.has(cli.id)) {
            realOwnerIdSet.add(cli.id);
            realOwnerIds.push(cli.id);
          }
          matchingEbs.forEach(eb => {
            realEntryCount++;
            const explicit = parseExplicitCota(eb.cota);
            if (explicit) occupiedByRealClients.add(explicit);
          });
        } else if (cli.embarcacaoId === bId) {
          if (!realOwnerIdSet.has(cli.id)) {
            realOwnerIdSet.add(cli.id);
            realOwnerIds.push(cli.id);
          }
          realEntryCount++;
          const explicit = parseExplicitCota(cli.cota);
          if (explicit) occupiedByRealClients.add(explicit);
        }
      }

      // Se a embarcação NÃO pertence à Vale Administradora (ex: cadastrada exclusivamente pela Marina):
      if (!isValeBoat) {
        // 1. Remover qualquer cota desta embarcação do estoque da entidade El Mexicano
        mexEmbarcacoes = mexEmbarcacoes.filter(eb => eb.embarcacaoId !== bId);

        // 2. Garantir que a entidade interna Mexicano e clientes inativos NÃO constem nos donos desta embarcação
        const nextMarinaDonos: string[] = [];
        for (const dId of currentDonos) {
          if (dId !== MEXICANO_INTERNAL_CLIENT_ID && activeRealClientIds.has(dId) && !nextMarinaDonos.includes(dId)) {
            nextMarinaDonos.push(dId);
          }
        }
        for (const rId of realOwnerIds) {
          if (!nextMarinaDonos.includes(rId)) nextMarinaDonos.push(rId);
        }
        if (JSON.stringify(nextMarinaDonos) !== JSON.stringify(currentDonos)) {
          await connectionOrPool.query(
            "UPDATE Embarcacoes SET donos = ? WHERE id = ?",
            [JSON.stringify(nextMarinaDonos), bId]
          );
        }
        continue;
      }

      const totalCotas = Number(b.totalCotas) > 0 ? Number(b.totalCotas) : (b.nome === 'M55' || b.id === 'boat_M55' ? 8 : 4);
      const mexicanoAllowance = Math.max(0, totalCotas - realEntryCount);

      const stockCotas: string[] = [];
      for (let i = 1; i <= totalCotas; i++) {
        if (stockCotas.length >= mexicanoAllowance) break;
        const code = `C${i}`;
        if (!occupiedByRealClients.has(code)) {
          stockCotas.push(code);
        }
      }

      mexEmbarcacoes = mexEmbarcacoes.filter(eb => eb.embarcacaoId !== bId);
      stockCotas.forEach(cCode => {
        mexEmbarcacoes.push({
          embarcacaoId: bId,
          cota: cCode
        });
      });

      const hasStock = stockCotas.length > 0;
      const nextDonos = [...realOwnerIds];
      if (hasStock) {
        nextDonos.push(MEXICANO_INTERNAL_CLIENT_ID);
      }

      if (JSON.stringify(nextDonos) !== JSON.stringify(currentDonos)) {
        await connectionOrPool.query(
          "UPDATE Embarcacoes SET donos = ? WHERE id = ?",
          [JSON.stringify(nextDonos), bId]
        );
      }
    }

    await connectionOrPool.query(
      "UPDATE Clientes SET embarcacoes = ? WHERE id = ?",
      [JSON.stringify(mexEmbarcacoes), MEXICANO_INTERNAL_CLIENT_ID]
    );

    invalidateDbCache();
  } catch (err) {
    console.warn("[reconcileBoatCotasWithMexicano] Warning:", err);
  }
}

export async function getBoatMexicanoQuotaInfo(connectionOrPool: any, boatId: string): Promise<{
  exists: boolean;
  isVale: boolean;
  totalCotas: number;
  realOccupiedCount: number;
  mexicanoAllowance: number;
  availableMexicanoCotas: string[];
  emManutencao: boolean;
}> {
  if (!boatId || !connectionOrPool) {
    return {
      exists: false,
      isVale: false,
      totalCotas: 0,
      realOccupiedCount: 0,
      mexicanoAllowance: 0,
      availableMexicanoCotas: [],
      emManutencao: false,
    };
  }

  const [boatRows]: any = await connectionOrPool.query(
    "SELECT id, nome, totalCotas, emManutencao FROM Embarcacoes WHERE id = ? LIMIT 1",
    [boatId]
  );
  const boat = boatRows && boatRows[0];
  if (!boat) {
    return {
      exists: false,
      isVale: false,
      totalCotas: 0,
      realOccupiedCount: 0,
      mexicanoAllowance: 0,
      availableMexicanoCotas: [],
      emManutencao: false,
    };
  }

  const [empRows]: any = await connectionOrPool.query(
    "SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?",
    [boatId]
  );
  const empresas = (empRows || []).map((r: any) => String(r.empresa || '').toUpperCase().trim());
  const isVale = empresas.includes('VALE') || empresas.length === 0;
  const totalCotas =
    Number(boat.totalCotas) > 0
      ? Number(boat.totalCotas)
      : (boat.nome === 'M55' || boat.id === 'boat_M55' ? 8 : 4);

  const [clientRows]: any = await connectionOrPool.query(
    "SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes WHERE (status IS NULL OR status != 'inativo') AND id != ?",
    [MEXICANO_INTERNAL_CLIENT_ID]
  );

  const occupiedByRealClients = new Set<string>();
  let realOccupiedCount = 0;

  for (const cli of clientRows || []) {
    let cliEbs: any[] = [];
    if (cli.embarcacoes) {
      try {
        cliEbs = typeof cli.embarcacoes === 'string' ? JSON.parse(cli.embarcacoes) : cli.embarcacoes;
        if (!Array.isArray(cliEbs)) cliEbs = [];
      } catch {
        cliEbs = [];
      }
    }
    const matchingEbs = cliEbs.filter(eb => eb && eb.embarcacaoId === boatId);
    if (matchingEbs.length > 0) {
      matchingEbs.forEach(eb => {
        realOccupiedCount++;
        const explicit = parseExplicitCota(eb.cota);
        if (explicit) occupiedByRealClients.add(explicit);
      });
    } else if (cli.embarcacaoId === boatId) {
      realOccupiedCount++;
      const explicit = parseExplicitCota(cli.cota);
      if (explicit) occupiedByRealClients.add(explicit);
    }
  }

  const mexicanoAllowance = isVale ? Math.max(0, totalCotas - realOccupiedCount) : 0;
  const availableMexicanoCotas: string[] = [];
  if (isVale && mexicanoAllowance > 0) {
    for (let i = 1; i <= totalCotas; i++) {
      if (availableMexicanoCotas.length >= mexicanoAllowance) break;
      const code = `C${i}`;
      if (!occupiedByRealClients.has(code)) {
        availableMexicanoCotas.push(code);
      }
    }
  }

  return {
    exists: true,
    isVale,
    totalCotas,
    realOccupiedCount,
    mexicanoAllowance,
    availableMexicanoCotas,
    emManutencao: Boolean(boat.emManutencao),
  };
}

export async function reorganizeBoatCotasInDatabase(connectionOrPool: any, boatId: string) {
  if (!boatId) throw createValidationError("ID da embarcação é obrigatório.");

  const [boatRows]: any = await connectionOrPool.query(
    "SELECT id, nome, totalCotas FROM Embarcacoes WHERE id = ? LIMIT 1",
    [boatId]
  );
  const boat = boatRows && boatRows[0];
  if (!boat) {
    const err: any = new Error("Embarcação não encontrada.");
    err.statusCode = 404;
    throw err;
  }

  const totalCotas =
    Number(boat.totalCotas) > 0
      ? Number(boat.totalCotas)
      : (boat.nome === 'M55' || boat.id === 'boat_M55' ? 8 : 4);

  const [clientRows]: any = await connectionOrPool.query(
    "SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes WHERE (status IS NULL OR status != 'inativo') AND id != ?",
    [MEXICANO_INTERNAL_CLIENT_ID]
  );

  interface EntryRef {
    client: any;
    ebs: any[];
    ebIndex: number | null; // null quando vem apenas de client.embarcacaoId
    currentCode: string | null;
    slotNum: number;
    assignedCode?: string;
  }

  const entries: EntryRef[] = [];
  for (const cli of clientRows) {
    let ebs: any[] = [];
    if (cli.embarcacoes) {
      try {
        ebs = typeof cli.embarcacoes === 'string' ? JSON.parse(cli.embarcacoes) : cli.embarcacoes;
        if (!Array.isArray(ebs)) ebs = [];
      } catch {
        ebs = [];
      }
    }
    const matchingIndexes: number[] = [];
    ebs.forEach((eb: any, idx: number) => {
      if (eb && eb.embarcacaoId === boatId) matchingIndexes.push(idx);
    });

    if (matchingIndexes.length > 0) {
      matchingIndexes.forEach(idx => {
        const parsed = parseExplicitCota(ebs[idx]?.cota);
        const slotNum = parsed ? parseInt(parsed.replace(/\D/g, ''), 10) || 0 : 0;
        entries.push({
          client: cli,
          ebs,
          ebIndex: idx,
          currentCode: parsed,
          slotNum
        });
      });
    } else if (cli.embarcacaoId === boatId) {
      const parsed = parseExplicitCota(cli.cota);
      const slotNum = parsed ? parseInt(parsed.replace(/\D/g, ''), 10) || 0 : 0;
      entries.push({
        client: cli,
        ebs: [],
        ebIndex: null,
        currentCode: parsed,
        slotNum
      });
    }
  }

  if (entries.length > totalCotas) {
    throw createValidationError(
      `Não é possível reorganizar automaticamente: a embarcação ${boat.nome} possui ${entries.length} cotas vinculadas para um limite de ${totalCotas}. Aumente o total de cotas ou remova o(s) cotista(s) excedente(s) primeiro.`
    );
  }

  const usedSlots = new Set<string>();
  const pendingReallocation: EntryRef[] = [];

  // Passada 1: preservar primeira ocorrência válida dentro de 1..totalCotas
  for (const entry of entries) {
    if (entry.currentCode && entry.slotNum >= 1 && entry.slotNum <= totalCotas && !usedSlots.has(entry.currentCode)) {
      entry.assignedCode = entry.currentCode;
      usedSlots.add(entry.currentCode);
    } else {
      pendingReallocation.push(entry);
    }
  }

  // Passada 2: realocar entradas duplicadas ou fora da faixa (C5+) para os primeiros slots livres
  for (const entry of pendingReallocation) {
    let freeCode: string | null = null;
    for (let s = 1; s <= totalCotas; s++) {
      const candidate = `C${s}`;
      if (!usedSlots.has(candidate)) {
        freeCode = candidate;
        break;
      }
    }
    if (!freeCode) {
      throw createValidationError(`Não foi possível encontrar vaga livre dentro de C1..C${totalCotas}.`);
    }
    entry.assignedCode = freeCode;
    usedSlots.add(freeCode);
  }

  const changes: Array<{ clienteId: string; clienteNome: string; de: string; para: string }> = [];
  const modifiedClients = new Map<string, { ebs: any[]; primaryBoatId: string; primaryCota: string }>();

  for (const entry of entries) {
    const cli = entry.client;
    const prevLabel = entry.currentCode || '(sem cota)';
    const nextCode = entry.assignedCode!;
    if (prevLabel !== nextCode || entry.ebIndex === null) {
      if (!modifiedClients.has(cli.id)) {
        const clonedEbs = Array.isArray(entry.ebs) ? entry.ebs.map((x: any) => ({ ...x })) : [];
        modifiedClients.set(cli.id, {
          ebs: clonedEbs,
          primaryBoatId: cli.embarcacaoId || '',
          primaryCota: cli.cota || ''
        });
      }
      const mod = modifiedClients.get(cli.id)!;
      if (entry.ebIndex !== null && mod.ebs[entry.ebIndex]) {
        mod.ebs[entry.ebIndex].cota = nextCode;
      } else {
        mod.ebs.push({ embarcacaoId: boatId, cota: nextCode, plano: 'normal' });
      }
      if (mod.primaryBoatId === boatId) {
        const firstForBoat = mod.ebs.find((x: any) => x?.embarcacaoId === boatId);
        if (firstForBoat) mod.primaryCota = firstForBoat.cota;
      } else if (!mod.primaryBoatId && mod.ebs.length > 0) {
        mod.primaryBoatId = mod.ebs[0].embarcacaoId;
        mod.primaryCota = mod.ebs[0].cota;
      }
      if (prevLabel !== nextCode) {
        changes.push({
          clienteId: cli.id,
          clienteNome: cli.nome,
          de: prevLabel,
          para: nextCode
        });
      }
    }
  }

  for (const [cliId, mod] of modifiedClients.entries()) {
    await connectionOrPool.query(
      "UPDATE Clientes SET embarcacaoId = ?, cota = ?, embarcacoes = ? WHERE id = ?",
      [mod.primaryBoatId || null, mod.primaryCota || null, JSON.stringify(mod.ebs), cliId]
    );
  }

  await reconcileBoatCotasWithMexicano(connectionOrPool, boatId);
  invalidateDbCache();

  return {
    success: true,
    boatId,
    boatNome: boat.nome,
    totalCotas,
    updatedClientsCount: modifiedClients.size,
    changes
  };
}

let boatMediaColumnsEnsured = false;

export async function upsertBoat(boat: any) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  if (!boat || !boat.id) throw new Error("Invalid boat object: id is required.");

  if (!boatMediaColumnsEnsured) {
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN fotos LONGTEXT;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN descricaoComercial TEXT;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN tamanho VARCHAR(50);`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN comprimento VARCHAR(50);`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN regrasOperacao TEXT;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN intervaloRevisaoHoras INT NULL;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN intervaloRevisaoMeses INT NULL;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN dataAlteracaoStatus VARCHAR(50) NULL;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN previsaoLiberacao VARCHAR(20) NULL;`);
    } catch (e) { }
    try {
      await currentPool.query(`ALTER TABLE Embarcacoes ADD COLUMN status VARCHAR(20) DEFAULT 'ativo';`);
    } catch (e) { }
    boatMediaColumnsEnsured = true;
  }

  const donosJson = Array.isArray(boat.donos)
    ? JSON.stringify(boat.donos)
    : (typeof boat.donos === 'string' ? boat.donos : JSON.stringify([]));

  const anoNum = boat.ano && !isNaN(Number(boat.ano)) ? Number(boat.ano) : null;
  const emManutencaoVal = boat.emManutencao ? 1 : 0;
  const temSomVal = boat.temSom ? 1 : 0;

  let normalizedFotos: string[] = [];
  if (Array.isArray(boat.fotos)) {
    normalizedFotos = boat.fotos.filter((f: any) => f && typeof f === 'string' && f.trim()).map((f: string) => f.trim());
  } else if (typeof boat.fotos === 'string' && boat.fotos.trim()) {
    try {
      const parsed = JSON.parse(boat.fotos);
      if (Array.isArray(parsed)) normalizedFotos = parsed.filter(Boolean);
    } catch { }
  }
  const primaryImg = (boat.imagemUrl && String(boat.imagemUrl).trim()) || normalizedFotos[0] || null;
  if (primaryImg && !normalizedFotos.includes(primaryImg)) {
    normalizedFotos = [primaryImg, ...normalizedFotos];
  }
  const fotosJson = normalizedFotos.length > 0 ? JSON.stringify(normalizedFotos) : null;
  const descricaoComercialVal = boat.descricaoComercial ? String(boat.descricaoComercial).trim() : null;

  const rawComprimento = boat.comprimento !== undefined && boat.comprimento !== null && String(boat.comprimento).trim() !== ''
    ? String(boat.comprimento).trim()
    : (boat.tamanho !== undefined && boat.tamanho !== null && String(boat.tamanho).trim() !== '' ? String(boat.tamanho).trim() : null);

  const acessoriosObj = boat.acessorios
    ? (typeof boat.acessorios === 'string' ? (() => { try { return JSON.parse(boat.acessorios); } catch { return {}; } })() : { ...boat.acessorios })
    : {};
  if (normalizedFotos.length > 0) {
    acessoriosObj.fotos = normalizedFotos;
  }
  if (descricaoComercialVal !== null) {
    acessoriosObj.descricaoComercial = descricaoComercialVal;
  }
  if (rawComprimento !== null) {
    acessoriosObj.comprimento = rawComprimento;
    acessoriosObj.tamanho = rawComprimento;
  }
  const vTieVal = boat.validadeDocumento || boat.validadeTie;
  if (vTieVal) {
    acessoriosObj.validadeDocumento = vTieVal;
    acessoriosObj.validadeTie = vTieVal;
  }
  if (boat.validadeExtintor) {
    acessoriosObj.validadeExtintor = boat.validadeExtintor;
  }
  if (boat.validadeDocumento) {
    acessoriosObj.validadeDocumento = boat.validadeDocumento;
  }
  if (boat.validadeSeguro) {
    acessoriosObj.validadeSeguro = boat.validadeSeguro;
  }
  if (boat.observacoes !== undefined) {
    acessoriosObj.observacoes = boat.observacoes ? String(boat.observacoes).trim() : '';
  }

  let regrasOperacaoJson: string | null = null;
  const rawRegrasInput = boat.regrasOperacao !== undefined ? boat.regrasOperacao : acessoriosObj.regrasOperacao;
  if (rawRegrasInput !== undefined && rawRegrasInput !== null) {
    const resolvedRegras = getBoatOperationRules({ ...boat, regrasOperacao: rawRegrasInput, acessorios: acessoriosObj });
    acessoriosObj.regrasOperacao = resolvedRegras;
    regrasOperacaoJson = JSON.stringify(resolvedRegras);
  }

  const acessoriosJson = Object.keys(acessoriosObj).length > 0 ? JSON.stringify(acessoriosObj) : null;

  const historicoHorasJson = boat.historicoHoras
    ? (typeof boat.historicoHoras === 'string' ? boat.historicoHoras : JSON.stringify(boat.historicoHoras))
    : null;

  const query = `
    INSERT INTO Embarcacoes (
      id, tipo, nome, numero, modelo, fabricante, ano, chassi, inscricao, tipo_propulsao, potencia, marcaMotor, donos, googleCalendarId, whatsappGroupId, emManutencao, imagemUrl, fotos, descricaoComercial, temSom, documentoUrl, seguroUrl, acessorios, horasMotor, ultimaAtualizacaoHoras, horasUltimaManutencao, historicoHoras, capacidadePassageiros, totalCotas, vaga, tamanho, valorCota, taxaAdmMensal, regrasOperacao, intervaloRevisaoHoras, intervaloRevisaoMeses
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      tipo = VALUES(tipo),
      nome = VALUES(nome),
      numero = VALUES(numero),
      modelo = VALUES(modelo),
      fabricante = VALUES(fabricante),
      ano = VALUES(ano),
      chassi = VALUES(chassi),
      inscricao = VALUES(inscricao),
      tipo_propulsao = VALUES(tipo_propulsao),
      potencia = VALUES(potencia),
      marcaMotor = VALUES(marcaMotor),
      donos = VALUES(donos),
      googleCalendarId = VALUES(googleCalendarId),
      whatsappGroupId = VALUES(whatsappGroupId),
      emManutencao = VALUES(emManutencao),
      imagemUrl = VALUES(imagemUrl),
      fotos = VALUES(fotos),
      descricaoComercial = VALUES(descricaoComercial),
      temSom = VALUES(temSom),
      documentoUrl = VALUES(documentoUrl),
      seguroUrl = VALUES(seguroUrl),
      acessorios = VALUES(acessorios),
      horasMotor = VALUES(horasMotor),
      ultimaAtualizacaoHoras = VALUES(ultimaAtualizacaoHoras),
      horasUltimaManutencao = VALUES(horasUltimaManutencao),
      historicoHoras = VALUES(historicoHoras),
      capacidadePassageiros = VALUES(capacidadePassageiros),
      totalCotas = VALUES(totalCotas),
      vaga = VALUES(vaga),
      tamanho = VALUES(tamanho),
      valorCota = VALUES(valorCota),
      taxaAdmMensal = VALUES(taxaAdmMensal),
      regrasOperacao = COALESCE(VALUES(regrasOperacao), regrasOperacao),
      intervaloRevisaoHoras = VALUES(intervaloRevisaoHoras),
      intervaloRevisaoMeses = VALUES(intervaloRevisaoMeses)
  `;

  const valorCotaNum = boat.valorCota !== undefined && !isNaN(Number(boat.valorCota)) ? Number(boat.valorCota) : 0;
  const taxaAdmMensalNum = boat.taxaAdmMensal !== undefined && !isNaN(Number(boat.taxaAdmMensal)) ? Number(boat.taxaAdmMensal) : 0;

  await currentPool.query(query, [
    boat.id,
    boat.tipo || 'lancha',
    boat.nome || '',
    boat.numero || null,
    boat.modelo || null,
    boat.fabricante || null,
    anoNum,
    boat.chassi || null,
    boat.inscricao || null,
    boat.tipo_propulsao || null,
    boat.potencia || null,
    boat.marcaMotor || null,
    donosJson,
    boat.googleCalendarId || null,
    boat.whatsappGroupId || null,
    emManutencaoVal,
    primaryImg,
    fotosJson,
    descricaoComercialVal,
    temSomVal,
    boat.documentoUrl || null,
    boat.seguroUrl || null,
    acessoriosJson,
    boat.horasMotor !== undefined ? Number(boat.horasMotor) : 0,
    boat.ultimaAtualizacaoHoras || null,
    boat.horasUltimaManutencao !== undefined ? Number(boat.horasUltimaManutencao) : 0,
    historicoHorasJson,
    boat.capacidadePassageiros !== undefined && boat.capacidadePassageiros !== null ? Number(boat.capacidadePassageiros) : null,
    boat.totalCotas !== undefined && boat.totalCotas !== null && Number(boat.totalCotas) > 0 ? Number(boat.totalCotas) : (boat.nome === 'M55' || boat.id === 'boat_M55' ? 8 : 4),
    boat.vaga || null,
    rawComprimento,
    valorCotaNum,
    taxaAdmMensalNum,
    regrasOperacaoJson,
    boat.intervaloRevisaoHoras !== undefined && boat.intervaloRevisaoHoras !== null && Number(boat.intervaloRevisaoHoras) > 0 ? Number(boat.intervaloRevisaoHoras) : null,
    boat.intervaloRevisaoMeses !== undefined && boat.intervaloRevisaoMeses !== null && Number(boat.intervaloRevisaoMeses) > 0 ? Number(boat.intervaloRevisaoMeses) : null
  ]);

  try {
    if (rawComprimento !== null) {
      await currentPool.query("UPDATE Embarcacoes SET comprimento = ? WHERE id = ?", [rawComprimento, boat.id]);
    }
  } catch (e) { }

  try {
    await currentPool.query(
      "UPDATE Embarcacoes SET validadeSeguro = ?, validadeExtintor = ?, validadeDocumento = ?, validadeTie = ? WHERE id = ?",
      [
        boat.validadeSeguro || null,
        boat.validadeExtintor || null,
        vTieVal || null,
        vTieVal || null,
        boat.id
      ]
    );
  } catch (e) { }

  if (boat.dataAlteracaoStatus !== undefined) {
    try {
      await currentPool.query(
        "UPDATE Embarcacoes SET dataAlteracaoStatus = ? WHERE id = ?",
        [boat.dataAlteracaoStatus || null, boat.id]
      );
    } catch (e) { }
  }

  if (boat.previsaoLiberacao !== undefined) {
    try {
      await currentPool.query(
        "UPDATE Embarcacoes SET previsaoLiberacao = ? WHERE id = ?",
        [boat.previsaoLiberacao || null, boat.id]
      );
    } catch (e) { }
  }

  if (boat.status !== undefined) {
    try {
      const normalizedStatus = boat.status === 'inativo' ? 'inativo' : 'ativo';
      await currentPool.query(
        "UPDATE Embarcacoes SET status = ? WHERE id = ?",
        [normalizedStatus, boat.id]
      );
    } catch (e) { }
  }

  if (boat.id && boat.empresas && Array.isArray(boat.empresas)) {
    await currentPool.query("DELETE FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?", [boat.id]);
    const uniqueEmpresas = Array.from(new Set(boat.empresas.map((e: any) => String(e).trim()).filter(Boolean)));
    if (uniqueEmpresas.length > 0) {
      const values = uniqueEmpresas.map((e: string) => [boat.id, e]);
      await currentPool.query("INSERT IGNORE INTO EmbarcacaoEmpresas (embarcacaoId, empresa) VALUES ?", [values]);
    }
  }

  // Reconciliar cotas societárias com a entidade interna El Mexicano para refletir totalCotas
  try {
    await reconcileBoatCotasWithMexicano(currentPool, boat.id);
  } catch (errReconcile) {
    console.warn(`[upsertBoat] Falha ao reconciliar cotas com Mexicano para ${boat.id}:`, errReconcile);
  }

  invalidateDbCache();
}

// Delete a single boat record
export async function deleteBoat(id: string) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?", [id]);
  await currentPool.query("DELETE FROM Embarcacoes WHERE id = ?", [id]);
}

// Upsert a single reservation record
export async function upsertReservation(reserva: any): Promise<{
  posicaoFila: number;
  statusMarina: string;
  origem: string;
  wasNew: boolean;
  previousStatus: string | null;
}> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await ensureFuelEnhancementsSchema(currentPool);

  const [existingRows] = await currentPool.query(
    `SELECT id, data, status, posicaoFila, statusMarina, origem, confirmacaoEnviada
     FROM Reservas WHERE id = ? LIMIT 1`,
    [reserva.id]
  );
  const existing = (existingRows as any[])[0] || null;
  const wasNew = !existing;
  const previousStatus: string | null = existing?.status || null;

  let resolvedPosicaoFila = 0;
  const incomingPos = Number(reserva.posicaoFila) || 0;
  const existingPos = Number(existing?.posicaoFila) || 0;

  if (reserva.status === 'cancelado') {
    resolvedPosicaoFila = existingPos || incomingPos || 0;
  } else if (wasNew) {
    if (incomingPos > 0) {
      resolvedPosicaoFila = incomingPos;
    } else {
      const [maxRows] = await currentPool.query(
        `SELECT COALESCE(MAX(posicaoFila), 0) as maxPos
         FROM Reservas
         WHERE data = ? AND status != 'cancelado'`,
        [reserva.data]
      );
      resolvedPosicaoFila = Number((maxRows as any[])[0]?.maxPos || 0) + 1;
    }
  } else if (existing.data !== reserva.data) {
    const [maxRows] = await currentPool.query(
      `SELECT COALESCE(MAX(posicaoFila), 0) as maxPos
       FROM Reservas
       WHERE data = ? AND status != 'cancelado' AND id != ?`,
      [reserva.data, reserva.id]
    );
    resolvedPosicaoFila = Number((maxRows as any[])[0]?.maxPos || 0) + 1;
  } else if (incomingPos > 0) {
    resolvedPosicaoFila = incomingPos;
  } else if (existingPos > 0) {
    resolvedPosicaoFila = existingPos;
  } else {
    const [maxRows] = await currentPool.query(
      `SELECT COALESCE(MAX(posicaoFila), 0) as maxPos
       FROM Reservas
       WHERE data = ? AND status != 'cancelado' AND id != ?`,
      [reserva.data, reserva.id]
    );
    resolvedPosicaoFila = Number((maxRows as any[])[0]?.maxPos || 0) + 1;
  }

  let resolvedStatusMarina = typeof reserva.statusMarina === 'string' && reserva.statusMarina.trim()
    ? reserva.statusMarina.trim()
    : '';
  if (!resolvedStatusMarina) {
    if (reserva.horaSubida) resolvedStatusMarina = 'guardada';
    else if (reserva.horaChegada) resolvedStatusMarina = 'chegada';
    else if (reserva.horaSaida) resolvedStatusMarina = 'saida';
    else if (reserva.horaDescida) resolvedStatusMarina = 'pier';
    else resolvedStatusMarina = 'agendado';
  }

  let resolvedOrigem = typeof reserva.origem === 'string' && reserva.origem.trim()
    ? reserva.origem.trim()
    : (existing?.origem || '');
  if (!resolvedOrigem) {
    if (reserva.embarcacaoId && reserva.embarcacaoId !== 'embarcacao_avulsa') {
      try {
        const [empRows] = await currentPool.query(
          `SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?`,
          [reserva.embarcacaoId]
        );
        const empList = (empRows as any[]).map((r: any) => r.empresa);
        resolvedOrigem = empList.includes('MARINA') && !empList.includes('VALE') ? 'marina' : 'cota';
      } catch {
        resolvedOrigem = 'cota';
      }
    } else {
      resolvedOrigem = 'cota';
    }
  }

  const obs = reserva.observações || reserva.observacoes || null;

  const fotosChecklistDescidaStr = reserva.fotosChecklistDescida ? JSON.stringify(reserva.fotosChecklistDescida) : null;
  const fotosChecklistSaidaStr = reserva.fotosChecklistSaida ? JSON.stringify(reserva.fotosChecklistSaida) : null;
  const fotosChecklistChegadaStr = reserva.fotosChecklistChegada ? JSON.stringify(reserva.fotosChecklistChegada) : null;
  const fotosChecklistSubidaStr = reserva.fotosChecklistSubida ? JSON.stringify(reserva.fotosChecklistSubida) : null;
  const fotosExtrasDescidaStr = reserva.fotosExtrasDescida ? JSON.stringify(reserva.fotosExtrasDescida) : null;
  const fotosExtrasSubidaStr = reserva.fotosExtrasSubida ? JSON.stringify(reserva.fotosExtrasSubida) : null;
  const checklistEquipamentosStr = reserva.checklistEquipamentos ? JSON.stringify(reserva.checklistEquipamentos) : null;
  const acessoriosSolicitadosStr = reserva.acessoriosSolicitados ? JSON.stringify(reserva.acessoriosSolicitados) : null;

  const query = `
    INSERT INTO Reservas (
      id, embarcacaoId, clienteId, data, periodo, observacoes, googleEventId, status, createdAt,
      somRetirado, somTesteSaida, somTesteRetorno, horaSaida, horaChegada, fotosChecklistSaida, fotosChecklistChegada,
      previsaoSaida, previsaoChegada, statusMarina, horaDescida, fotosChecklistDescida, operadorDescida, operadorSaida, operadorChegada, destino, pessoasABordo, confirmacaoEnviada, litrosAbastecidos, horaSubida, operadorSubida, fotosChecklistSubida,
      acessoriosSolicitados,
      abastecimentoLitros, abastecimentoStatusCobranca, abastecimentoFormaPagamento, abastecimentoValorTotal, abastecimentoComprovanteUrl, abastecimentoOperador, abastecimentoObservacao,
      tipoReserva, contestadaPor, contestadaEm,
      origem, nomeAvulso, telefoneAvulso, modeloAvulso, tipoAvulso, posicaoFila, combustivelInicial, litrosAbastecerPrevio, marinheiroPiloto, observacoesDescida,
      fotosExtrasDescida, fotosExtrasSubida, checklistEquipamentos, checklistObservacoes, observacoesSubida, finalidadeComercial, cotaUtilizada
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      embarcacaoId = VALUES(embarcacaoId),
      clienteId = VALUES(clienteId),
      data = VALUES(data),
      periodo = VALUES(periodo),
      observacoes = VALUES(observacoes),
      googleEventId = VALUES(googleEventId),
      status = VALUES(status),
      somRetirado = VALUES(somRetirado),
      somTesteSaida = VALUES(somTesteSaida),
      somTesteRetorno = VALUES(somTesteRetorno),
      horaSaida = VALUES(horaSaida),
      horaChegada = VALUES(horaChegada),
      fotosChecklistSaida = VALUES(fotosChecklistSaida),
      fotosChecklistChegada = VALUES(fotosChecklistChegada),
      previsaoSaida = VALUES(previsaoSaida),
      previsaoChegada = VALUES(previsaoChegada),
      statusMarina = VALUES(statusMarina),
      horaDescida = VALUES(horaDescida),
      fotosChecklistDescida = VALUES(fotosChecklistDescida),
      operadorDescida = VALUES(operadorDescida),
      operadorSaida = VALUES(operadorSaida),
      operadorChegada = VALUES(operadorChegada),
      destino = VALUES(destino),
      pessoasABordo = VALUES(pessoasABordo),
      confirmacaoEnviada = GREATEST(COALESCE(confirmacaoEnviada, 0), VALUES(confirmacaoEnviada)),
      litrosAbastecidos = VALUES(litrosAbastecidos),
      horaSubida = VALUES(horaSubida),
      operadorSubida = VALUES(operadorSubida),
      fotosChecklistSubida = VALUES(fotosChecklistSubida),
      acessoriosSolicitados = VALUES(acessoriosSolicitados),
      abastecimentoLitros = VALUES(abastecimentoLitros),
      abastecimentoStatusCobranca = VALUES(abastecimentoStatusCobranca),
      abastecimentoFormaPagamento = VALUES(abastecimentoFormaPagamento),
      abastecimentoValorTotal = VALUES(abastecimentoValorTotal),
      abastecimentoComprovanteUrl = VALUES(abastecimentoComprovanteUrl),
      abastecimentoOperador = VALUES(abastecimentoOperador),
      abastecimentoObservacao = VALUES(abastecimentoObservacao),
      tipoReserva = VALUES(tipoReserva),
      contestadaPor = VALUES(contestadaPor),
      contestadaEm = VALUES(contestadaEm),
      origem = VALUES(origem),
      nomeAvulso = VALUES(nomeAvulso),
      telefoneAvulso = VALUES(telefoneAvulso),
      modeloAvulso = VALUES(modeloAvulso),
      tipoAvulso = VALUES(tipoAvulso),
      posicaoFila = VALUES(posicaoFila),
      combustivelInicial = VALUES(combustivelInicial),
      litrosAbastecerPrevio = VALUES(litrosAbastecerPrevio),
      marinheiroPiloto = VALUES(marinheiroPiloto),
      observacoesDescida = VALUES(observacoesDescida),
      fotosExtrasDescida = VALUES(fotosExtrasDescida),
      fotosExtrasSubida = VALUES(fotosExtrasSubida),
      checklistEquipamentos = VALUES(checklistEquipamentos),
      checklistObservacoes = VALUES(checklistObservacoes),
      observacoesSubida = VALUES(observacoesSubida),
      finalidadeComercial = VALUES(finalidadeComercial),
      cotaUtilizada = VALUES(cotaUtilizada)
  `;

  const values = [
    reserva.id,
    reserva.embarcacaoId,
    reserva.clienteId,
    reserva.data,
    reserva.periodo,
    obs,
    reserva.googleEventId || null,
    reserva.status || 'agendado',
    reserva.createdAt || new Date().toISOString(),
    reserva.somRetirado || null,
    reserva.somTesteSaida || null,
    reserva.somTesteRetorno || null,
    reserva.horaSaida || null,
    reserva.horaChegada || null,
    fotosChecklistSaidaStr,
    fotosChecklistChegadaStr,
    reserva.previsaoSaida || null,
    reserva.previsaoChegada || null,
    resolvedStatusMarina,
    reserva.horaDescida || null,
    fotosChecklistDescidaStr,
    reserva.operadorDescida || null,
    reserva.operadorSaida || null,
    reserva.operadorChegada || null,
    reserva.destino || null,
    reserva.pessoasABordo || null,
    reserva.confirmacaoEnviada ? 1 : 0,
    reserva.litrosAbastecidos || null,
    reserva.horaSubida || null,
    reserva.operadorSubida || null,
    fotosChecklistSubidaStr,
    acessoriosSolicitadosStr,
    reserva.abastecimentoLitros || null,
    reserva.abastecimentoStatusCobranca || null,
    reserva.abastecimentoFormaPagamento || null,
    reserva.abastecimentoValorTotal || null,
    reserva.abastecimentoComprovanteUrl || null,
    reserva.abastecimentoOperador || reserva.operadorChegada || null,
    reserva.abastecimentoObservacao || null,
    reserva.tipoReserva || 'garantida',
    reserva.contestadaPor || null,
    reserva.contestadaEm || null,
    resolvedOrigem,
    reserva.nomeAvulso || null,
    reserva.telefoneAvulso || null,
    reserva.modeloAvulso || null,
    reserva.tipoAvulso || null,
    resolvedPosicaoFila,
    reserva.combustivelInicial || null,
    reserva.litrosAbastecerPrevio || null,
    reserva.marinheiroPiloto || null,
    reserva.observacoesDescida || null,
    fotosExtrasDescidaStr,
    fotosExtrasSubidaStr,
    checklistEquipamentosStr,
    reserva.checklistObservacoes || null,
    reserva.observacoesSubida || null,
    reserva.finalidadeComercial || null,
    reserva.cotaUtilizada || null
  ];

  await currentPool.query(query, values);
  return {
    posicaoFila: resolvedPosicaoFila,
    statusMarina: resolvedStatusMarina,
    origem: resolvedOrigem,
    wasNew,
    previousStatus
  };
}

// Cancel (or update status) of reservation
export async function cancelReservation(id: string) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("UPDATE Reservas SET status = 'cancelado' WHERE id = ?", [id]);
  invalidateDbCache();
}

// Clean delete a reservation record
export async function deleteReservation(id: string) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Reservas WHERE id = ?", [id]);
  invalidateDbCache();
}

// Bulk sync upsert of all client records (highly optimized)
export async function bulkSyncDatabase(payload: { clients: any[]; boats: any[]; reservations: any[]; manutencoes?: any[] }) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const connection = await currentPool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Sync boats
    for (const boat of payload.boats) {
      const donosJson = boat.donos ? JSON.stringify(boat.donos) : JSON.stringify([]);
      const regrasJson = boat.regrasOperacao
        ? (typeof boat.regrasOperacao === 'string' ? boat.regrasOperacao : JSON.stringify(boat.regrasOperacao))
        : null;
      await connection.query(`
        INSERT INTO Embarcacoes (id, tipo, nome, numero, modelo, fabricante, ano, chassi, inscricao, tipo_propulsao, potencia, donos, googleCalendarId, whatsappGroupId, emManutencao, temSom, imagemUrl, documentoUrl, seguroUrl, capacidadePassageiros, regrasOperacao)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          tipo = VALUES(tipo), nome = VALUES(nome), numero = VALUES(numero),
          modelo = VALUES(modelo), fabricante = VALUES(fabricante), ano = VALUES(ano),
          chassi = VALUES(chassi), inscricao = VALUES(inscricao), tipo_propulsao = VALUES(tipo_propulsao), potencia = VALUES(potencia),
          donos = VALUES(donos), googleCalendarId = VALUES(googleCalendarId),
          whatsappGroupId = VALUES(whatsappGroupId), emManutencao = VALUES(emManutencao), temSom = VALUES(temSom),
          imagemUrl = VALUES(imagemUrl), documentoUrl = VALUES(documentoUrl), seguroUrl = VALUES(seguroUrl), capacidadePassageiros = VALUES(capacidadePassageiros),
          regrasOperacao = COALESCE(VALUES(regrasOperacao), regrasOperacao)
      `, [
        boat.id, boat.tipo, boat.nome, boat.numero, boat.modelo, boat.fabricante, boat.ano,
        boat.chassi || null, boat.inscricao || null, boat.tipo_propulsao || null, boat.potencia || null,
        donosJson, boat.googleCalendarId || null, boat.whatsappGroupId || null, boat.emManutencao ? 1 : 0, boat.temSom ? 1 : 0, boat.imagemUrl || null, boat.documentoUrl || null, boat.seguroUrl || null,
        boat.capacidadePassageiros !== undefined && boat.capacidadePassageiros !== null ? Number(boat.capacidadePassageiros) : null,
        regrasJson
      ]);
    }

    // 2. Sync clients
    for (const client of payload.clients) {
      const embarcacoesJson = client.embarcacoes ? JSON.stringify(client.embarcacoes) : null;
      const acessoriosJson = client.acessorios ? (typeof client.acessorios === 'string' ? client.acessorios : JSON.stringify(client.acessorios)) : null;
      const contratoValoresJson = client.contratoValores ? (typeof client.contratoValores === 'string' ? client.contratoValores : JSON.stringify(client.contratoValores)) : null;
      const contratosJson = client.contratos ? (typeof client.contratos === 'string' ? client.contratos : JSON.stringify(client.contratos)) : null;

      await connection.query(`
        INSERT INTO Clientes (
          id, nome, embarcacaoId, cota, telefone, email, cpf, dataNascimento, dataCadastro, 
          cep, logradouro, numeroEnd, complemento, bairro, cidade, estado, embarcacoes, statusFinanceiro, observacoesFinanceiras,
          cnh_cha, profissao, estadoCivil, rg, orgaoEmissor, numeroHabilitacao, validadeHabilitacao, orgaoEmissorHabilitacao, categoriaHabilitacao,
          acessorios, nacionalidade, statusContrato, tipoContrato, contratoDataEmissao, contratoDataAssinatura,
          contratoArquivoUrl, contratoArquivoNome, contratoArquivoTamanho, contratoObservacoes,
          contratoAquisicaoStatus, contratoAquisicaoArquivoUrl, contratoAquisicaoArquivoNome, contratoAquisicaoArquivoTamanho, contratoAquisicaoDataAssinatura, contratoAquisicaoArquivoKey, contratoAquisicaoArquivoStorage,
          contratoAdmStatus, contratoAdmArquivoUrl, contratoAdmArquivoNome, contratoAdmArquivoTamanho, contratoAdmDataAssinatura, contratoAdmArquivoKey, contratoAdmArquivoStorage,
          contratoValores, contratos
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?
        )
        ON DUPLICATE KEY UPDATE
          nome = VALUES(nome), embarcacaoId = VALUES(embarcacaoId), cota = VALUES(cota),
          telefone = VALUES(telefone), email = VALUES(email), cpf = VALUES(cpf), dataNascimento = VALUES(dataNascimento),
          cep = VALUES(cep), logradouro = VALUES(logradouro), numeroEnd = VALUES(numeroEnd),
          complemento = VALUES(complemento), bairro = VALUES(bairro), cidade = VALUES(cidade),
          estado = VALUES(estado), embarcacoes = VALUES(embarcacoes),
          statusFinanceiro = VALUES(statusFinanceiro), observacoesFinanceiras = VALUES(observacoesFinanceiras),
          cnh_cha = VALUES(cnh_cha), profissao = VALUES(profissao), estadoCivil = VALUES(estadoCivil),
          rg = VALUES(rg), orgaoEmissor = VALUES(orgaoEmissor), numeroHabilitacao = VALUES(numeroHabilitacao),
          validadeHabilitacao = VALUES(validadeHabilitacao), orgaoEmissorHabilitacao = VALUES(orgaoEmissorHabilitacao),
          categoriaHabilitacao = VALUES(categoriaHabilitacao),
          acessorios = VALUES(acessorios),
          nacionalidade = VALUES(nacionalidade),
          statusContrato = VALUES(statusContrato),
          tipoContrato = VALUES(tipoContrato),
          contratoDataEmissao = VALUES(contratoDataEmissao),
          contratoDataAssinatura = VALUES(contratoDataAssinatura),
          contratoArquivoUrl = VALUES(contratoArquivoUrl),
          contratoArquivoNome = VALUES(contratoArquivoNome),
          contratoArquivoTamanho = VALUES(contratoArquivoTamanho),
          contratoObservacoes = VALUES(contratoObservacoes),
          contratoAquisicaoStatus = VALUES(contratoAquisicaoStatus),
          contratoAquisicaoArquivoUrl = VALUES(contratoAquisicaoArquivoUrl),
          contratoAquisicaoArquivoNome = VALUES(contratoAquisicaoArquivoNome),
          contratoAquisicaoArquivoTamanho = VALUES(contratoAquisicaoArquivoTamanho),
          contratoAquisicaoDataAssinatura = VALUES(contratoAquisicaoDataAssinatura),
          contratoAquisicaoArquivoKey = VALUES(contratoAquisicaoArquivoKey),
          contratoAquisicaoArquivoStorage = VALUES(contratoAquisicaoArquivoStorage),
          contratoAdmStatus = VALUES(contratoAdmStatus),
          contratoAdmArquivoUrl = VALUES(contratoAdmArquivoUrl),
          contratoAdmArquivoNome = VALUES(contratoAdmArquivoNome),
          contratoAdmArquivoTamanho = VALUES(contratoAdmArquivoTamanho),
          contratoAdmDataAssinatura = VALUES(contratoAdmDataAssinatura),
          contratoAdmArquivoKey = VALUES(contratoAdmArquivoKey),
          contratoAdmArquivoStorage = VALUES(contratoAdmArquivoStorage),
          contratoValores = VALUES(contratoValores),
          contratos = VALUES(contratos)
      `, [
        client.id, client.nome, client.embarcacaoId || null, client.cota || null,
        client.telefone || null, client.email || null, client.cpf || null, client.dataNascimento || null,
        client.dataCadastro || null, client.cep || null, client.logradouro || null,
        client.numeroEnd || null, client.complemento || null, client.bairro || null,
        client.cidade || null, client.estado || null, embarcacoesJson,
        client.statusFinanceiro || 'em_dia', client.observacoesFinanceiras || null,
        client.cnh_cha || null, client.profissao || null, client.estadoCivil || null,
        client.rg || null, client.orgaoEmissor || null, client.numeroHabilitacao || null,
        client.validadeHabilitacao || null, client.orgaoEmissorHabilitacao || null,
        client.categoriaHabilitacao || null,
        acessoriosJson,
        client.nacionalidade || null,
        client.statusContrato || 'sem_contrato',
        client.tipoContrato || 'aquisicao',
        client.contratoDataEmissao || null,
        client.contratoDataAssinatura || null,
        client.contratoArquivoUrl || null,
        client.contratoArquivoNome || null,
        client.contratoArquivoTamanho ? Number(client.contratoArquivoTamanho) : null,
        client.contratoObservacoes || null,
        client.contratoAquisicaoStatus || null,
        client.contratoAquisicaoArquivoUrl || null,
        client.contratoAquisicaoArquivoNome || null,
        client.contratoAquisicaoArquivoTamanho ? Number(client.contratoAquisicaoArquivoTamanho) : null,
        client.contratoAquisicaoDataAssinatura || null,
        client.contratoAquisicaoArquivoKey || null,
        client.contratoAquisicaoArquivoStorage || null,
        client.contratoAdmStatus || null,
        client.contratoAdmArquivoUrl || null,
        client.contratoAdmArquivoNome || null,
        client.contratoAdmArquivoTamanho ? Number(client.contratoAdmArquivoTamanho) : null,
        client.contratoAdmDataAssinatura || null,
        client.contratoAdmArquivoKey || null,
        client.contratoAdmArquivoStorage || null,
        contratoValoresJson,
        contratosJson
      ]);
    }

    // 3. Sync reservations
    for (const res of payload.reservations) {
      const obs = res.observações || res.observacoes || null;
      const fotosChecklistDescidaStr = res.fotosChecklistDescida ? JSON.stringify(res.fotosChecklistDescida) : null;
      const fotosChecklistSaidaStr = res.fotosChecklistSaida ? JSON.stringify(res.fotosChecklistSaida) : null;
      const fotosChecklistChegadaStr = res.fotosChecklistChegada ? JSON.stringify(res.fotosChecklistChegada) : null;
      const fotosExtrasDescidaStr = res.fotosExtrasDescida ? JSON.stringify(res.fotosExtrasDescida) : null;
      const fotosExtrasSubidaStr = res.fotosExtrasSubida ? JSON.stringify(res.fotosExtrasSubida) : null;
      const checklistEquipamentosStr = res.checklistEquipamentos ? JSON.stringify(res.checklistEquipamentos) : null;

      await connection.query(`
        INSERT INTO Reservas (id, embarcacaoId, clienteId, data, periodo, observacoes, googleEventId, status, createdAt,
          somRetirado, somTesteSaida, somTesteRetorno, horaSaida, horaChegada, fotosChecklistSaida, fotosChecklistChegada,
          previsaoSaida, previsaoChegada, destino, pessoasABordo, statusMarina, horaDescida, fotosChecklistDescida,
          operadorDescida, operadorSaida, operadorChegada, confirmacaoEnviada, litrosAbastecidos,
          fotosExtrasDescida, fotosExtrasSubida, checklistEquipamentos, checklistObservacoes, observacoesSubida, posicaoFila)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          embarcacaoId = VALUES(embarcacaoId), clienteId = VALUES(clienteId),
          data = VALUES(data), periodo = VALUES(periodo), observacoes = VALUES(observacoes),
          googleEventId = VALUES(googleEventId), status = VALUES(status),
          somRetirado = VALUES(somRetirado), somTesteSaida = VALUES(somTesteSaida), somTesteRetorno = VALUES(somTesteRetorno),
          horaSaida = VALUES(horaSaida), horaChegada = VALUES(horaChegada),
          fotosChecklistSaida = VALUES(fotosChecklistSaida), fotosChecklistChegada = VALUES(fotosChecklistChegada),
          previsaoSaida = VALUES(previsaoSaida), previsaoChegada = VALUES(previsaoChegada),
          destino = VALUES(destino), pessoasABordo = VALUES(pessoasABordo),
          statusMarina = COALESCE(NULLIF(VALUES(statusMarina), ''), statusMarina, 'agendado'), horaDescida = VALUES(horaDescida),
          fotosChecklistDescida = VALUES(fotosChecklistDescida),
          operadorDescida = VALUES(operadorDescida), operadorSaida = VALUES(operadorSaida),
          operadorChegada = VALUES(operadorChegada), confirmacaoEnviada = GREATEST(COALESCE(confirmacaoEnviada, 0), VALUES(confirmacaoEnviada)),
          litrosAbastecidos = VALUES(litrosAbastecidos),
          fotosExtrasDescida = VALUES(fotosExtrasDescida),
          fotosExtrasSubida = VALUES(fotosExtrasSubida),
          checklistEquipamentos = VALUES(checklistEquipamentos),
          checklistObservacoes = VALUES(checklistObservacoes),
          observacoesSubida = VALUES(observacoesSubida),
          posicaoFila = CASE WHEN VALUES(posicaoFila) > 0 THEN VALUES(posicaoFila) ELSE posicaoFila END
      `, [
        res.id, res.embarcacaoId, res.clienteId, res.data, res.periodo,
        obs, res.googleEventId || null, res.status || "confirmado",
        res.createdAt || new Date().toISOString(),
        res.somRetirado ? 1 : 0, res.somTesteSaida || null, res.somTesteRetorno || null,
        res.horaSaida || null, res.horaChegada || null,
        fotosChecklistSaidaStr, fotosChecklistChegadaStr,
        res.previsaoSaida || null, res.previsaoChegada || null,
        res.destino || null, res.pessoasABordo || null,
        res.statusMarina || 'agendado', res.horaDescida || null, fotosChecklistDescidaStr,
        res.operadorDescida || null, res.operadorSaida || null, res.operadorChegada || null,
        res.confirmacaoEnviada ? 1 : 0, res.litrosAbastecidos || null,
        fotosExtrasDescidaStr, fotosExtrasSubidaStr, checklistEquipamentosStr,
        res.checklistObservacoes || null, res.observacoesSubida || null,
        Number(res.posicaoFila) || 0
      ]);
    }

    // 4. Sync Manutencoes
    if (payload.manutencoes) {
      for (const man of payload.manutencoes) {
        await connection.query(`
          INSERT INTO Manutencoes (id, embarcacaoId, dataSaida, mecanico, orcamento, custo, valorRepassado, status, createdAt, descricaoServico)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            embarcacaoId = VALUES(embarcacaoId), dataSaida = VALUES(dataSaida), mecanico = VALUES(mecanico),
            orcamento = VALUES(orcamento), custo = VALUES(custo), valorRepassado = VALUES(valorRepassado),
            status = VALUES(status), descricaoServico = VALUES(descricaoServico)
        `, [
          man.id, man.embarcacaoId, man.dataSaida, man.mecanico || null, man.orcamento || null,
          man.custo || null, man.valorRepassado || null, man.status || 'em_andamento', man.createdAt, man.descricaoServico || null
        ]);
      }
    }

    // Sincronizar cotas em estoque do El Mexicano para todas as embarcações
    await reconcileBoatCotasWithMexicano(connection);

    await connection.commit();
    invalidateDbCache();
    return true;
  } catch (err: any) {
    await connection.rollback();
    console.error("Bulk sync operation failed, rollback executed:", err);
    throw err;
  } finally {
    connection.release();
  }
}

let configCache: { data: Map<string, string>; timestamp: number } | null = null;
const CONFIG_CACHE_TTL = 300000; // 5 minutes

export function invalidateConfigCache() {
  configCache = null;
}

export async function getAllConfigValues(): Promise<Map<string, string>> {
  if (configCache && Date.now() - configCache.timestamp < CONFIG_CACHE_TTL) {
    return configCache.data;
  }
  const currentPool = getDbPool();
  const map = new Map<string, string>();
  if (!currentPool) return map;
  try {
    const [rows] = await currentPool.query("SELECT chave, valor FROM Config");
    for (const r of rows as any[]) {
      if (r.chave) map.set(r.chave, r.valor);
    }
    configCache = { data: map, timestamp: Date.now() };
  } catch (err) {
    console.warn("[CONFIG READ ERROR] Could not read Config table:", err);
  }
  return map;
}

// Read configuration from Config table (fast in-memory cache)
export async function getConfigValue(chave: string): Promise<string | null> {
  const all = await getAllConfigValues();
  return all.has(chave) ? all.get(chave)! : null;
}

// Write/Upsert configuration to Config table
export async function setConfigValue(chave: string, valor: string): Promise<void> {
  invalidateConfigCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const query = `
    INSERT INTO Config (chave, valor)
    VALUES (?, ?)
    ON DUPLICATE KEY UPDATE valor = VALUES(valor)
  `;
  await currentPool.query(query, [chave, valor]);
}

// ---------------- ControlesSom Operations ----------------

export async function getControlesSom() {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query("SELECT * FROM ControlesSom ORDER BY createdAt DESC");
  const results = rows as any[];
  return results.map(r => ({
    ...r,
    somRetirado: r.somRetirado === 1 || r.somRetirado === true,
  }));
}

export async function upsertControleSom(controle: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const query = `
    INSERT INTO ControlesSom (
      id, reservaId, embarcacaoId, clienteId, data, somRetirado,
      somTesteSaida, somTesteRetorno, observacoes, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      reservaId = VALUES(reservaId),
      embarcacaoId = VALUES(embarcacaoId),
      clienteId = VALUES(clienteId),
      data = VALUES(data),
      somRetirado = VALUES(somRetirado),
      somTesteSaida = VALUES(somTesteSaida),
      somTesteRetorno = VALUES(somTesteRetorno),
      observacoes = VALUES(observacoes)
  `;

  await currentPool.query(query, [
    controle.id,
    controle.reservaId || null,
    controle.embarcacaoId,
    controle.clienteId,
    controle.data,
    controle.somRetirado ? 1 : 0,
    controle.somTesteSaida || null,
    controle.somTesteRetorno || null,
    controle.observacoes || null,
    controle.createdAt || new Date().toISOString()
  ]);
}

// Fetch a single client by CPF
export async function getClientByCpf(cpf: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const cleanCpf = cpf.replace(/\D/g, "");

  const [rows] = await currentPool.query(
    "SELECT * FROM Clientes WHERE REPLACE(REPLACE(REPLACE(cpf, '.', ''), '-', ''), '/', '') = ? OR cpf = ? ORDER BY CASE WHEN status = 'ativo' THEN 0 ELSE 1 END, id ASC",
    [cleanCpf, cpf]
  );

  const results = rows as any[];
  if (results.length === 0) return null;

  const c = results[0];
  let list = undefined;
  if (c.embarcacoes) {
    try {
      list = JSON.parse(c.embarcacoes);
    } catch (err) {
      list = undefined;
    }
  }

  return {
    ...c,
    embarcacoes: list,
    statusFinanceiro: c.statusFinanceiro || 'em_dia',
    observacoesFinanceiras: c.observacoesFinanceiras || '',
  };
}

// ---------------- Auth Operations (Security Phase 1) ----------------

// Get admin user by username
export async function getAdminByUsername(username: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query(
    "SELECT a.*, f.nome as funcionarioNome, f.cargo as funcionarioCargo FROM AdminUsers a LEFT JOIN Funcionarios f ON a.funcionarioId = f.id WHERE a.username = ?",
    [username]
  );

  const results = rows as any[];
  return results.length > 0 ? results[0] : null;
}

// Create a new admin user
export async function createAdmin(username: string, passwordHash: string, role: string = 'admin', funcionarioId?: string | null, nome?: string | null) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(
    "INSERT INTO AdminUsers (username, passwordHash, role, funcionarioId, nome) VALUES (?, ?, ?, ?, ?)",
    [username, passwordHash, role, funcionarioId || null, nome || null]
  );
}

// Fetch all administrative users
export async function getAllAdmins() {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query(
    `SELECT a.id, a.username, a.nome, a.role, a.funcionarioId, f.nome as funcionarioNome, f.cargo as funcionarioCargo, f.setor as funcionarioSetor, a.createdAt 
     FROM AdminUsers a 
     LEFT JOIN Funcionarios f ON a.funcionarioId = f.id 
     ORDER BY a.createdAt DESC`
  );
  return rows as any[];
}

// Delete an administrative user
export async function deleteAdmin(id: number) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query("DELETE FROM AdminUsers WHERE id = ?", [id]);
}

// Update an administrative user
export async function updateAdmin(id: number, username: string, passwordHash?: string, role?: string, funcionarioId?: string | null, nome?: string | null) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const fId = funcionarioId !== undefined ? funcionarioId : null;
  const displayNome = nome !== undefined ? (nome || null) : null;

  if (passwordHash && role) {
    await currentPool.query(
      "UPDATE AdminUsers SET username = ?, passwordHash = ?, role = ?, funcionarioId = ?, nome = ? WHERE id = ?",
      [username, passwordHash, role, fId, displayNome, id]
    );
  } else if (passwordHash) {
    await currentPool.query(
      "UPDATE AdminUsers SET username = ?, passwordHash = ?, funcionarioId = ?, nome = ? WHERE id = ?",
      [username, passwordHash, fId, displayNome, id]
    );
  } else if (role) {
    await currentPool.query(
      "UPDATE AdminUsers SET username = ?, role = ?, funcionarioId = ?, nome = ? WHERE id = ?",
      [username, role, fId, displayNome, id]
    );
  } else {
    await currentPool.query(
      "UPDATE AdminUsers SET username = ?, funcionarioId = ?, nome = ? WHERE id = ?",
      [username, fId, displayNome, id]
    );
  }
}

// Get client auth credentials by clienteId
export async function getClientAuth(clienteId: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query(
    "SELECT * FROM ClienteAuth WHERE clienteId = ?",
    [clienteId]
  );

  const results = rows as any[];
  return results.length > 0 ? results[0] : null;
}

// Create or update client auth password
export async function upsertClientAuth(clienteId: string, passwordHash: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(
    `INSERT INTO ClienteAuth (clienteId, passwordHash, tokenVersion) VALUES (?, ?, 1)
      ON DUPLICATE KEY UPDATE passwordHash = VALUES(passwordHash), tokenVersion = COALESCE(tokenVersion, 1) + 1`,
    [clienteId, passwordHash]
  );
}

// Invalidate all active sessions for a client by bumping tokenVersion
export async function incrementClientTokenVersion(clienteId: string) {
  const currentPool = getDbPool();
  if (!currentPool) return;

  await currentPool.query(
    "UPDATE ClienteAuth SET tokenVersion = COALESCE(tokenVersion, 1) + 1 WHERE clienteId = ?",
    [clienteId]
  );
}

// Delete client auth credentials by clienteId (reset to first access)
export async function deleteClientAuth(clienteId: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(
    "DELETE FROM ClienteAuth WHERE clienteId = ?",
    [clienteId]
  );
}

// ---------------- Transacoes Financeiras ----------------

let lastOverdueUpdate = 0;

export async function getAllTransacoes(empresa?: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await ensureConferenciaColumn();

  const cacheKey = empresa || 'all';
  const now = Date.now();
  if (cachedTransacoesData[cacheKey] && (now - cachedTransacoesData[cacheKey].timestamp < CACHE_TTL_MS)) {
    return cachedTransacoesData[cacheKey].data;
  }

  if (inFlightTransacoesPromises[cacheKey]) {
    return inFlightTransacoesPromises[cacheKey];
  }

  const runQuery = async () => {
    try {
      // Auto-update overdue transactions periodically (at most once every 10 minutes)
      const nowTime = Date.now();
      if (nowTime - lastOverdueUpdate > 10 * 60 * 1000) {
        lastOverdueUpdate = nowTime;
        try {
          const todayStr = getTodayBrasiliaStr();
          void currentPool.query(`
            UPDATE TransacoesFinanceiras
            SET status = 'vencido'
            WHERE status = 'lancado'
              AND dataVencimento < ?
              AND dataVencimento != ''
              AND dataVencimento IS NOT NULL
          `, [todayStr]);
        } catch (updateErr) {
          console.warn("[Auto-update overdue error]:", updateErr);
        }
      }

      const tfCols = "id, tipo, categoria, valor, valorOriginal, valorDesconto, valorJuros, valorMulta, valorPago, valorSaldo, taxaGateway, valorLiquido, dataEmissao, dataVencimento, dataPagamento, status, descricao, clienteId, embarcacaoId, comprovante, createdAt, asaasPaymentId, asaasPaymentUrl, asaasBatchId, reservaId, tipoDocumento, metodoPagamento, operador, empresa, contaBancariaId, planoContasId, centroCustoId, fornecedorId, grupoParcelamentoId, numeroParcela, totalParcelas, notificacaoEnviada, origem_empresa, gempConciliacaoStatus, origemPagamento, conferenciaStatus, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.gempClienteNome')) as gempClienteNome, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.gempFornecedorNome')) as gempFornecedorNome, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.origemSistema')) as origemSistema, JSON_EXTRACT(metadata, '$.manualOverride') as manualOverride, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.conferencia.origem')) as conferenciaOrigem, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.conferencia.empresaDestinoSugerida')) as conferenciaEmpresaDestino, JSON_EXTRACT(metadata, '$.litros') as metaLitros, JSON_EXTRACT(metadata, '$.precoPorLitro') as metaPrecoPorLitro, JSON_EXTRACT(metadata, '$.estoqueDescontado') as metaEstoqueDescontado, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.dataAbastecimento')) as metaDataAbastecimento, JSON_EXTRACT(metadata, '$.isAvulso') as metaIsAvulso, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.identificacaoAvulso')) as metaIdentificacaoAvulso";
      let selectQuery = `SELECT ${tfCols} FROM TransacoesFinanceiras ORDER BY dataVencimento DESC`;
      let selectParams: any[] = [];
      if (empresa) {
        selectQuery = `SELECT ${tfCols} FROM TransacoesFinanceiras WHERE (empresa = ? OR ? IS NULL) ORDER BY dataVencimento DESC`;
        selectParams = [empresa, empresa];
      }

      const [rows] = await currentPool.query(selectQuery, selectParams);
      const parsed = (rows as any[]).map((r) => {
        const hasProjectedFuelMeta =
          (r.metaLitros !== null && r.metaLitros !== undefined) ||
          (r.metaPrecoPorLitro !== null && r.metaPrecoPorLitro !== undefined) ||
          (r.metaEstoqueDescontado !== null && r.metaEstoqueDescontado !== undefined) ||
          Boolean(r.metaDataAbastecimento) ||
          (r.metaIsAvulso !== null && r.metaIsAvulso !== undefined) ||
          Boolean(r.metaIdentificacaoAvulso);
        const parseJsonBool = (val: any): boolean => val === true || val === 'true' || val === 1 || val === '1';
        let parsedMeta = r.metadata ?? ((r.gempClienteNome || r.gempFornecedorNome || r.origemSistema || r.manualOverride || hasProjectedFuelMeta) ? {
          ...(r.gempClienteNome ? { gempClienteNome: r.gempClienteNome } : {}),
          ...(r.gempFornecedorNome ? { gempFornecedorNome: r.gempFornecedorNome } : {}),
          ...(r.origemSistema ? { origemSistema: r.origemSistema } : {}),
          ...(r.manualOverride ? { manualOverride: parseJsonBool(r.manualOverride) } : {}),
          ...(r.metaLitros !== null && r.metaLitros !== undefined && !Number.isNaN(Number(r.metaLitros)) ? { litros: Number(r.metaLitros) } : {}),
          ...(r.metaPrecoPorLitro !== null && r.metaPrecoPorLitro !== undefined && !Number.isNaN(Number(r.metaPrecoPorLitro)) ? { precoPorLitro: Number(r.metaPrecoPorLitro) } : {}),
          ...(r.metaEstoqueDescontado !== null && r.metaEstoqueDescontado !== undefined ? { estoqueDescontado: parseJsonBool(r.metaEstoqueDescontado) } : {}),
          ...(r.metaDataAbastecimento && r.metaDataAbastecimento !== 'null' ? { dataAbastecimento: String(r.metaDataAbastecimento) } : {}),
          ...(r.metaIsAvulso !== null && r.metaIsAvulso !== undefined ? { isAvulso: parseJsonBool(r.metaIsAvulso) } : {}),
          ...(r.metaIdentificacaoAvulso && r.metaIdentificacaoAvulso !== 'null' ? { identificacaoAvulso: String(r.metaIdentificacaoAvulso) } : {}),
        } : null);
        if (typeof parsedMeta === "string") {
          try {
            parsedMeta = JSON.parse(parsedMeta);
          } catch {
            parsedMeta = null;
          }
        }
        return {
          ...r,
          metadata: parsedMeta,
        };
      });

      cachedTransacoesData[cacheKey] = {
        timestamp: Date.now(),
        data: parsed
      };

      return parsed;
    } finally {
      inFlightTransacoesPromises[cacheKey] = null;
    }
  };

  inFlightTransacoesPromises[cacheKey] = runQuery();
  return inFlightTransacoesPromises[cacheKey];
}

export async function upsertTransacao(t: any, connection?: any) {
  const currentPool = getDbPool();
  if (!currentPool && !connection) throw new Error("MySQL Connection pool is offline.");
  if (!connection) await ensureConferenciaColumn();
  const dbConfig = connection || currentPool;

  const idToUse = t.id || `trans_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const createdAtToUse = t.createdAt || new Date().toISOString();

  // Clean description: remove "[IMPORTADO]" or "[IMPORTADO] " prefix case-insensitively
  let cleanedDesc = t.descricao || '';
  if (typeof cleanedDesc === 'string') {
    cleanedDesc = cleanedDesc.replace(/^\[IMPORTADO\]\s*/i, '');
  }

  // Protect manually edited GEMP transactions from future automatic/incremental GEMP overwrites
  let metaToSave = t.metadata;
  let resolvedOrigemPagamento = t.origemPagamento ?? null;
  let resolvedGempConciliacao = t.gempConciliacaoStatus ?? null;
  const isGempRow = idToUse.startsWith('gemp_') || (metaToSave && typeof metaToSave === 'object' && metaToSave.origemSistema === 'GEMP_FIREBIRD');

  if (isGempRow) {
    let existingRow: any = null;
    if (currentPool || connection) {
      try {
        const [existingRows]: any = await dbConfig.query(
          "SELECT status, gempConciliacaoStatus, origemPagamento, metadata FROM TransacoesFinanceiras WHERE id = ? LIMIT 1",
          [idToUse]
        );
        existingRow = existingRows?.[0] || null;
      } catch { }
    }

    let baseMeta: Record<string, any> = {};
    if (existingRow?.metadata) {
      try {
        baseMeta = typeof existingRow.metadata === 'string' ? JSON.parse(existingRow.metadata) : existingRow.metadata;
      } catch { }
    }
    if (metaToSave && typeof metaToSave === 'object') {
      baseMeta = { ...baseMeta, ...metaToSave };
    } else if (typeof metaToSave === 'string') {
      try { baseMeta = { ...baseMeta, ...JSON.parse(metaToSave) }; } catch { }
    }

    metaToSave = {
      ...baseMeta,
      manualOverride: true,
      manualUpdatedAt: new Date().toISOString(),
    };

    if (t.status === 'pago') {
      resolvedOrigemPagamento = t.origemPagamento || existingRow?.origemPagamento || 'MANUAL';
      if (!resolvedGempConciliacao) {
        if (existingRow?.gempConciliacaoStatus) {
          resolvedGempConciliacao = existingRow.gempConciliacaoStatus;
        } else if (baseMeta?.gempSituacao !== 'QUITADO' && baseMeta?.gempSituacao !== 'Q') {
          resolvedGempConciliacao = 'pendente_baixa_gemp';
        }
      }
    }
  }

  const valorNum = Number(t.valor || 0);
  const valorOrigNum = t.valorOriginal !== undefined && t.valorOriginal !== null ? Number(t.valorOriginal) : valorNum;
  const valorDescNum = Number(t.valorDesconto || 0);
  const valorJurosNum = Number(t.valorJuros || 0);
  const valorMultaNum = Number(t.valorMulta || 0);
  const valorPagoNum = t.valorPago !== undefined && t.valorPago !== null
    ? Number(t.valorPago)
    : (t.status === 'pago' ? valorNum : 0);
  const valorSaldoNum = t.valorSaldo !== undefined && t.valorSaldo !== null
    ? Number(t.valorSaldo)
    : (['pago', 'cancelado', 'negociado'].includes(String(t.status || '').toLowerCase()) ? 0 : Math.max(0, valorNum - valorPagoNum));
  const taxaGwNum = Number(t.taxaGateway || 0);
  const valorLiqNum = t.valorLiquido !== undefined && t.valorLiquido !== null
    ? Number(t.valorLiquido)
    : (t.status === 'pago' ? Number((valorPagoNum - taxaGwNum).toFixed(2)) : null);

  let metaObj: Record<string, any> | null = null;
  if (metaToSave && typeof metaToSave === 'object') {
    metaObj = metaToSave;
  } else if (typeof metaToSave === 'string') {
    try { metaObj = JSON.parse(metaToSave); } catch { metaObj = null; }
  }
  const hasExplicitConferenciaStatus = Object.prototype.hasOwnProperty.call(t, 'conferenciaStatus');
  const resolvedConferenciaStatus = hasExplicitConferenciaStatus
    ? (t.conferenciaStatus || null)
    : (metaObj?.conferencia?.status || null);
  const normalizedEmpresa = t.empresa === 'Marina' ? 'Marina Velho Chico' : (t.empresa || 'Marina Velho Chico');

  await dbConfig.query(
    `INSERT INTO TransacoesFinanceiras (
      id, tipo, categoria, valor, valorOriginal, valorDesconto, valorJuros, valorMulta,
      valorPago, valorSaldo, taxaGateway, valorLiquido, dataEmissao,
      dataVencimento, dataPagamento, status, descricao,
      clienteId, embarcacaoId, comprovante, createdAt, asaasPaymentId, asaasPaymentUrl,
      reservaId, tipoDocumento, metodoPagamento, operador, metadata, empresa, contaBancariaId,
      planoContasId, centroCustoId, fornecedorId, grupoParcelamentoId, numeroParcela, totalParcelas,
      gempConciliacaoStatus, origemPagamento, conferenciaStatus
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       tipo=VALUES(tipo), categoria=VALUES(categoria), valor=VALUES(valor),
       valorOriginal=COALESCE(TransacoesFinanceiras.valorOriginal, VALUES(valorOriginal)),
       valorDesconto=VALUES(valorDesconto), valorJuros=VALUES(valorJuros), valorMulta=VALUES(valorMulta),
       valorPago=VALUES(valorPago), valorSaldo=VALUES(valorSaldo),
       taxaGateway=VALUES(taxaGateway), valorLiquido=VALUES(valorLiquido),
       dataEmissao=COALESCE(VALUES(dataEmissao), TransacoesFinanceiras.dataEmissao),
       dataVencimento=VALUES(dataVencimento), dataPagamento=VALUES(dataPagamento),
       status=VALUES(status), descricao=VALUES(descricao),
       clienteId=VALUES(clienteId), embarcacaoId=VALUES(embarcacaoId),
       comprovante=VALUES(comprovante),
       asaasPaymentId=VALUES(asaasPaymentId), asaasPaymentUrl=VALUES(asaasPaymentUrl),
       reservaId=VALUES(reservaId),
       tipoDocumento=COALESCE(VALUES(tipoDocumento), TransacoesFinanceiras.tipoDocumento),
       metodoPagamento=VALUES(metodoPagamento),
       operador=VALUES(operador), metadata=VALUES(metadata),
       empresa=VALUES(empresa), contaBancariaId=VALUES(contaBancariaId),
       planoContasId=VALUES(planoContasId), centroCustoId=VALUES(centroCustoId), fornecedorId=VALUES(fornecedorId),
       grupoParcelamentoId=VALUES(grupoParcelamentoId), numeroParcela=VALUES(numeroParcela),
       totalParcelas=VALUES(totalParcelas),
       gempConciliacaoStatus=COALESCE(VALUES(gempConciliacaoStatus), TransacoesFinanceiras.gempConciliacaoStatus),
       origemPagamento=COALESCE(VALUES(origemPagamento), TransacoesFinanceiras.origemPagamento),
       conferenciaStatus=${hasExplicitConferenciaStatus ? 'VALUES(conferenciaStatus)' : 'COALESCE(VALUES(conferenciaStatus), TransacoesFinanceiras.conferenciaStatus)'}`,
    [
      idToUse, t.tipo, t.categoria, valorNum, valorOrigNum, valorDescNum, valorJurosNum, valorMultaNum,
      valorPagoNum, valorSaldoNum, taxaGwNum, valorLiqNum, t.dataEmissao || null,
      t.dataVencimento, t.dataPagamento || null,
      t.status, cleanedDesc, t.clienteId || null, t.embarcacaoId || null, t.comprovante || t.comprovanteUrl || null, createdAtToUse,
      t.asaasPaymentId || null, t.asaasPaymentUrl || null, t.reservaId || null, t.tipoDocumento || null, t.metodoPagamento || null,
      t.operador || null, metaToSave ? (typeof metaToSave === 'string' ? metaToSave : JSON.stringify(metaToSave)) : null,
      normalizedEmpresa, t.contaBancariaId || null, t.planoContasId || null, t.centroCustoId || null, t.fornecedorId || null,
      t.grupoParcelamentoId || null, t.numeroParcela || null, t.totalParcelas || null,
      resolvedGempConciliacao, resolvedOrigemPagamento, resolvedConferenciaStatus
    ]
  );

  if (t.clienteId && !connection) {
    await syncClientFinancialStatus(t.clienteId);
  }
  invalidateDbCache();
}


export async function deleteTransacoesByIds(ids: string[]) {
  if (!ids || ids.length === 0) return;
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const affectedClientIds = new Set<string>();
  const CHUNK_SIZE = 500;

  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    try {
      const [rows] = await currentPool.query(
        "SELECT DISTINCT clienteId FROM TransacoesFinanceiras WHERE id IN (?) AND clienteId IS NOT NULL",
        [chunk]
      );
      for (const r of rows as any[]) {
        if (r.clienteId) affectedClientIds.add(r.clienteId);
      }
    } catch (_) { }

    await currentPool.query("DELETE FROM TransacoesFinanceiras WHERE id IN (?)", [chunk]);
  }

  for (const cId of affectedClientIds) {
    try {
      await syncClientFinancialStatus(cId);
    } catch (_) { }
  }

  invalidateDbCache();
}

export async function deleteTransacao(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query(
    "SELECT clienteId FROM TransacoesFinanceiras WHERE id = ?",
    [id]
  );
  const clienteId = (rows as any[])[0]?.clienteId;

  await currentPool.query("DELETE FROM TransacoesFinanceiras WHERE id = ?", [id]);

  if (clienteId) {
    await syncClientFinancialStatus(clienteId);
  }
  invalidateDbCache();
}

export async function deleteAllTransacoes() {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query("DELETE FROM TransacoesFinanceiras");

  const [clients] = await currentPool.query("SELECT id FROM Clientes");
  for (const c of clients as any[]) {
    await syncClientFinancialStatus(c.id);
  }
  invalidateDbCache();
}

export async function deleteTransacoesByClientIds(clientIds: string[]) {
  if (!clientIds || clientIds.length === 0) return;
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query("DELETE FROM TransacoesFinanceiras WHERE clienteId IN (?)", [clientIds]);

  for (const cId of clientIds) {
    await syncClientFinancialStatus(cId);
  }
  invalidateDbCache();
}

export async function syncMultipleClientsFinancialStatus(clientIds: string[]) {
  const uniqueIds = Array.from(new Set((clientIds || []).filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const currentPool = getDbPool();
  if (!currentPool) return;
  const todayStr = getTodayBrasiliaStr();
  const graceCutoffStr = subtractDaysYMD(todayStr, TAXA_ADM_BLOCK_GRACE_DAYS);
  const chunkSize = 500;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const [rows]: any = await currentPool.query(
      `SELECT clienteId FROM TransacoesFinanceiras
       WHERE clienteId IN (?) AND tipo = 'receita'
         AND ${SQL_BLOCKING_OVERDUE_CONDITION}
       GROUP BY clienteId`,
      [chunk, graceCutoffStr, todayStr]
    );
    const overdueSet = new Set<string>((rows || []).map((r: any) => String(r.clienteId)));
    const inadimplentes = chunk.filter(id => overdueSet.has(String(id)));
    const emDia = chunk.filter(id => !overdueSet.has(String(id)));
    if (inadimplentes.length > 0) await currentPool.query("UPDATE Clientes SET statusFinanceiro = 'inadimplente' WHERE id IN (?)", [inadimplentes]);
    if (emDia.length > 0) await currentPool.query("UPDATE Clientes SET statusFinanceiro = 'em_dia' WHERE id IN (?)", [emDia]);
  }
  return;
  for (const id of clientIds) {
    if (id) await syncClientFinancialStatus(id);
  }
}

export async function syncClientFinancialStatus(clienteId: string) {
  const currentPool = getDbPool();
  if (!currentPool) return;

  const todayStr = getTodayBrasiliaStr();
  const graceCutoffStr = subtractDaysYMD(todayStr, TAXA_ADM_BLOCK_GRACE_DAYS);

  const [rows] = await currentPool.query(
    `SELECT COUNT(*) as cnt FROM TransacoesFinanceiras 
     WHERE clienteId = ? AND tipo = 'receita' 
       AND ${SQL_BLOCKING_OVERDUE_CONDITION}`,
    [clienteId, graceCutoffStr, todayStr]
  );

  const hasOverdue = ((rows as any[])[0]?.cnt || 0) > 0;
  const newStatus = hasOverdue ? 'inadimplente' : 'em_dia';

  await currentPool.query(
    "UPDATE Clientes SET statusFinanceiro = ? WHERE id = ?",
    [newStatus, clienteId]
  );
}

// ---------------- Atividades Financeiras (Kanban) ----------------

export async function getAllAtividades(setor?: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  let query = "SELECT * FROM AtividadesFinanceiras";
  const params: any[] = [];

  if (setor) {
    query += " WHERE setor = ?";
    params.push(setor);
  }

  query += " ORDER BY createdAt DESC";

  const [rows] = await currentPool.query(query, params);
  return rows;
}

export async function upsertAtividade(a: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO AtividadesFinanceiras (id, titulo, descricao, status, setor, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       titulo=VALUES(titulo), descricao=VALUES(descricao),
       status=VALUES(status), setor=VALUES(setor), updatedAt=VALUES(updatedAt)`,
    [
      a.id, a.titulo, a.descricao || '', a.status, a.setor || 'financeiro', a.createdAt, a.updatedAt
    ]
  );
}

export async function deleteAtividade(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM AtividadesFinanceiras WHERE id = ?", [id]);
}

// ---------------- Feedbacks (Central de Reclamações & Melhorias) ----------------

export async function getAllFeedbacks() {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  const [rows] = await currentPool.query("SELECT * FROM Feedbacks ORDER BY createdAt DESC");
  return rows as any[];
}

export async function upsertFeedback(f: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO Feedbacks (id, clienteId, nomeCliente, telefoneCliente, categoria, nota, comentario, status, respostaAdmin, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       clienteId=VALUES(clienteId), nomeCliente=VALUES(nomeCliente), telefoneCliente=VALUES(telefoneCliente),
       categoria=VALUES(categoria), nota=VALUES(nota), comentario=VALUES(comentario),
       status=VALUES(status), respostaAdmin=VALUES(respostaAdmin)`,
    [
      f.id, f.clienteId || null, f.nomeCliente || null, f.telefoneCliente || null,
      f.categoria, f.nota, f.comentario, f.status || 'pendente', f.respostaAdmin || null, f.createdAt
    ]
  );
}

export async function deleteFeedback(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Feedbacks WHERE id = ?", [id]);
}

// ---------------- Manutencoes de Embarcacoes ----------------

export async function updateBoatMaintenanceStatus(pool: any, boatId: string) {
  const [rows]: any = await pool.query(
    `SELECT dataInicioBloqueio, dataInicioServico, dataSaida, createdAt, prazoEntrega, previsaoTermino
     FROM Manutencoes
     WHERE embarcacaoId = ?
       AND status NOT IN ('concluido', 'cancelado', 'reprovado')
       AND (
         COALESCE(modoBloqueio, 'imediato') = 'imediato'
         OR (modoBloqueio = 'na_execucao' AND status = 'em_execucao')
       )`,
    [boatId]
  );
  const activeRows = Array.isArray(rows) ? rows : [];
  if (activeRows.length > 0) {
    let earliestStart: string | null = null;
    let latestPrevisao: string | null = null;

    for (const r of activeRows) {
      const startCandidate = String(r.dataInicioBloqueio || r.dataInicioServico || r.dataSaida || r.createdAt || '').trim();
      if (startCandidate) {
        if (!earliestStart || startCandidate < earliestStart) {
          earliestStart = startCandidate;
        }
      }
      const prevRaw = String(r.prazoEntrega || r.previsaoTermino || '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(prevRaw)) {
        if (!latestPrevisao || prevRaw > latestPrevisao) {
          latestPrevisao = prevRaw;
        }
      }
    }

    await pool.query(
      "UPDATE Embarcacoes SET emManutencao = 1, dataAlteracaoStatus = COALESCE(?, dataAlteracaoStatus), previsaoLiberacao = ? WHERE id = ?",
      [earliestStart, latestPrevisao, boatId]
    );
  } else {
    await pool.query(
      "UPDATE Embarcacoes SET emManutencao = 0, previsaoLiberacao = NULL WHERE id = ?",
      [boatId]
    );
  }
}

export async function upsertManutencao(m: any) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  if (!m || !m.id) throw new Error("ID da manutenção é obrigatório.");

  const dataSaida = m.dataSaida || m.dataChamado || new Date().toISOString().split('T')[0];
  const createdAt = m.createdAt || new Date().toISOString();
  const dataTermino = m.dataTermino || (m.dataConclusao ? String(m.dataConclusao).split('T')[0] : null);
  const concluidoEm = m.concluidoEm || m.dataConclusao || null;
  const dataConclusao = m.dataConclusao || m.concluidoEm || null;
  const orcamentoAprovadoFlag =
    m.orcamentoStatus === 'aprovado' ? 1 :
      m.orcamentoStatus === 'reprovado' ? 0 :
        (m.orcamentoAprovado ? 1 : 0);

  const [prevRows]: any = await currentPool.query(
    `SELECT dataInicioBloqueio, dataFimBloqueio, ultimoRetornoClienteEm, ultimoRetornoResumo, proximoRetornoClienteEm
     FROM Manutencoes
     WHERE id = ?
     LIMIT 1`,
    [m.id]
  );
  const prev = Array.isArray(prevRows) && prevRows.length > 0 ? prevRows[0] : null;

  const effectiveStatus = m.status || 'aguardando_orcamento';
  const effectiveModo = m.modoBloqueio || 'imediato';
  const isBlockingNow = doesOSBlockBoat({ status: effectiveStatus, modoBloqueio: effectiveModo });
  const nowIso = new Date().toISOString();

  let effectiveInicioBloqueio: string | null = m.dataInicioBloqueio || prev?.dataInicioBloqueio || null;
  let effectiveFimBloqueio: string | null = m.dataFimBloqueio || prev?.dataFimBloqueio || null;

  if (isBlockingNow) {
    if (!effectiveInicioBloqueio) {
      effectiveInicioBloqueio = nowIso;
    }
    effectiveFimBloqueio = null;
  } else {
    if (effectiveInicioBloqueio && !effectiveFimBloqueio) {
      effectiveFimBloqueio = dataConclusao || nowIso;
    }
  }

  const effectiveUltimoRetornoEm =
    m.ultimoRetornoClienteEm !== undefined
      ? (m.ultimoRetornoClienteEm || null)
      : (prev?.ultimoRetornoClienteEm || null);
  const effectiveUltimoRetornoResumo =
    m.ultimoRetornoResumo !== undefined
      ? (m.ultimoRetornoResumo || null)
      : (prev?.ultimoRetornoResumo || null);
  const effectiveProximoRetornoEm =
    m.proximoRetornoClienteEm !== undefined
      ? (m.proximoRetornoClienteEm || null)
      : (prev?.proximoRetornoClienteEm || null);

  await currentPool.query(
    `INSERT INTO Manutencoes (
      id, codigoOS, chamadoId, embarcacaoId, clienteId, titulo, tituloChamado,
      tipoManutencaoId, tipoManutencaoNome, categoria, mecanico, mecanicoResponsavelId,
      mecanicoNome, dataSaida, dataChamado, dataEntradaOficina, prazoEntrega,
      previsaoTermino, dataTermino, concluidoEm, urgencia, custoTotal, orcamento,
      custo, valorRepassado, orcamentoAprovado, status, localizacao,
      descricaoServico, gerarFinanceiro, horasMotorAtual, proximaRevisaoHoras,
      acessorios, pecas, whatsappStatus, fornecedorId, oficinaNome, oficinaCnpj,
      custoReal, margemLucro, dataEnvioOrcamento, orcamentoStatus, cotistasSelecionados,
      dataAprovacao, aprovadoPor, dataInicioServico, dataConclusao, concluidoPor,
      transacoesGeradas, origemServico, osOrigemId, modoBloqueio, modalidadeCobranca,
      clienteResponsavelDanoId, reservaOrigemId, incluirCotaAdministradora, requerAprovacao,
      quorumMinimoAprovacao, aprovacoesCotistas, responsavelInterno, timeline, fotos,
      whatsappLogs, dataInicioBloqueio, dataFimBloqueio, ultimoRetornoClienteEm,
      ultimoRetornoResumo, proximoRetornoClienteEm, createdAt
    )
     VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?
     )
     ON DUPLICATE KEY UPDATE
       codigoOS=VALUES(codigoOS),
       chamadoId=VALUES(chamadoId),
       embarcacaoId=VALUES(embarcacaoId),
       clienteId=VALUES(clienteId),
       titulo=VALUES(titulo),
       tituloChamado=VALUES(tituloChamado),
       tipoManutencaoId=VALUES(tipoManutencaoId),
       tipoManutencaoNome=VALUES(tipoManutencaoNome),
       categoria=VALUES(categoria),
       mecanico=VALUES(mecanico),
       mecanicoResponsavelId=VALUES(mecanicoResponsavelId),
       mecanicoNome=VALUES(mecanicoNome),
       dataSaida=VALUES(dataSaida),
       dataChamado=VALUES(dataChamado),
       dataEntradaOficina=VALUES(dataEntradaOficina),
       prazoEntrega=VALUES(prazoEntrega),
       previsaoTermino=VALUES(previsaoTermino),
       dataTermino=VALUES(dataTermino),
       concluidoEm=VALUES(concluidoEm),
       urgencia=VALUES(urgencia),
       custoTotal=VALUES(custoTotal),
       orcamento=VALUES(orcamento),
       custo=VALUES(custo),
       valorRepassado=VALUES(valorRepassado),
       orcamentoAprovado=VALUES(orcamentoAprovado),
       status=VALUES(status),
       localizacao=VALUES(localizacao),
       descricaoServico=VALUES(descricaoServico),
       gerarFinanceiro=VALUES(gerarFinanceiro),
       horasMotorAtual=VALUES(horasMotorAtual),
       proximaRevisaoHoras=VALUES(proximaRevisaoHoras),
       acessorios=VALUES(acessorios),
       pecas=VALUES(pecas),
       whatsappStatus=VALUES(whatsappStatus),
       fornecedorId=VALUES(fornecedorId),
       oficinaNome=VALUES(oficinaNome),
       oficinaCnpj=VALUES(oficinaCnpj),
       custoReal=VALUES(custoReal),
       margemLucro=VALUES(margemLucro),
       dataEnvioOrcamento=VALUES(dataEnvioOrcamento),
       orcamentoStatus=VALUES(orcamentoStatus),
       cotistasSelecionados=VALUES(cotistasSelecionados),
       dataAprovacao=VALUES(dataAprovacao),
       aprovadoPor=VALUES(aprovadoPor),
       dataInicioServico=VALUES(dataInicioServico),
       dataConclusao=VALUES(dataConclusao),
       concluidoPor=VALUES(concluidoPor),
       transacoesGeradas=VALUES(transacoesGeradas),
       origemServico=VALUES(origemServico),
       osOrigemId=VALUES(osOrigemId),
       modoBloqueio=VALUES(modoBloqueio),
       modalidadeCobranca=VALUES(modalidadeCobranca),
       clienteResponsavelDanoId=VALUES(clienteResponsavelDanoId),
       reservaOrigemId=VALUES(reservaOrigemId),
       incluirCotaAdministradora=VALUES(incluirCotaAdministradora),
       requerAprovacao=VALUES(requerAprovacao),
       quorumMinimoAprovacao=VALUES(quorumMinimoAprovacao),
       aprovacoesCotistas=VALUES(aprovacoesCotistas),
       responsavelInterno=VALUES(responsavelInterno),
       timeline=VALUES(timeline),
       fotos=VALUES(fotos),
       whatsappLogs=VALUES(whatsappLogs),
       dataInicioBloqueio=VALUES(dataInicioBloqueio),
       dataFimBloqueio=VALUES(dataFimBloqueio),
       ultimoRetornoClienteEm=VALUES(ultimoRetornoClienteEm),
       ultimoRetornoResumo=VALUES(ultimoRetornoResumo),
       proximoRetornoClienteEm=VALUES(proximoRetornoClienteEm)`,
    [
      m.id,
      m.codigoOS || null,
      m.chamadoId || null,
      m.embarcacaoId,
      m.clienteId || null,
      m.titulo || null,
      m.tituloChamado || null,
      m.tipoManutencaoId || null,
      m.tipoManutencaoNome || null,
      m.categoria || null,
      m.mecanico || null,
      m.mecanicoResponsavelId || null,
      m.mecanicoNome || null,
      dataSaida,
      m.dataChamado || null,
      m.dataEntradaOficina || null,
      m.prazoEntrega || null,
      m.previsaoTermino || null,
      dataTermino,
      concluidoEm,
      m.urgencia || null,
      m.custoTotal !== undefined && m.custoTotal !== null ? m.custoTotal : (m.orcamento ?? null),
      m.orcamento !== undefined ? m.orcamento : null,
      m.custo !== undefined ? m.custo : null,
      m.valorRepassado !== undefined ? m.valorRepassado : null,
      orcamentoAprovadoFlag,
      effectiveStatus,
      m.localizacao || 'marina',
      m.descricaoServico || null,
      m.gerarFinanceiro !== undefined ? (m.gerarFinanceiro ? 1 : 0) : 0,
      m.horasMotorAtual !== undefined ? m.horasMotorAtual : null,
      m.proximaRevisaoHoras !== undefined ? m.proximaRevisaoHoras : null,
      m.acessorios ? (typeof m.acessorios === 'string' ? m.acessorios : JSON.stringify(m.acessorios)) : null,
      m.pecas ? (typeof m.pecas === 'string' ? m.pecas : JSON.stringify(m.pecas)) : null,
      m.whatsappStatus || 'nao_enviado',
      m.fornecedorId || null,
      m.oficinaNome || null,
      m.oficinaCnpj || null,
      m.custoReal !== undefined ? m.custoReal : null,
      m.margemLucro !== undefined ? m.margemLucro : null,
      m.dataEnvioOrcamento || null,
      m.orcamentoStatus || null,
      m.cotistasSelecionados ? (typeof m.cotistasSelecionados === 'string' ? m.cotistasSelecionados : JSON.stringify(m.cotistasSelecionados)) : null,
      m.dataAprovacao || null,
      m.aprovadoPor || null,
      m.dataInicioServico || null,
      dataConclusao,
      m.concluidoPor || null,
      m.transacoesGeradas ? (typeof m.transacoesGeradas === 'string' ? m.transacoesGeradas : JSON.stringify(m.transacoesGeradas)) : null,
      m.origemServico || (m.chamadoId ? 'chamado' : (m.categoria === 'revisao_periodica' ? 'revisao_periodica' : 'avulso')),
      m.osOrigemId || null,
      effectiveModo,
      m.modalidadeCobranca || 'rateio_cotistas',
      m.clienteResponsavelDanoId || null,
      m.reservaOrigemId || null,
      m.incluirCotaAdministradora ? 1 : 0,
      m.requerAprovacao === false ? 0 : 1,
      m.quorumMinimoAprovacao !== undefined && m.quorumMinimoAprovacao !== null ? Number(m.quorumMinimoAprovacao) : 3,
      m.aprovacoesCotistas ? (typeof m.aprovacoesCotistas === 'string' ? m.aprovacoesCotistas : JSON.stringify(m.aprovacoesCotistas)) : null,
      m.responsavelInterno || null,
      m.timeline ? (typeof m.timeline === 'string' ? m.timeline : JSON.stringify(m.timeline)) : null,
      m.fotos ? (typeof m.fotos === 'string' ? m.fotos : JSON.stringify(m.fotos)) : null,
      m.whatsappLogs ? (typeof m.whatsappLogs === 'string' ? m.whatsappLogs : JSON.stringify(m.whatsappLogs)) : null,
      effectiveInicioBloqueio,
      effectiveFimBloqueio,
      effectiveUltimoRetornoEm,
      effectiveUltimoRetornoResumo,
      effectiveProximoRetornoEm,
      createdAt
    ]
  );

  if (
    m.status === 'concluido' &&
    (m.categoria === 'revisao_periodica' || m.origemServico === 'revisao_periodica' || m.categoria === 'preventiva') &&
    m.horasMotorAtual !== undefined &&
    m.horasMotorAtual !== null &&
    !Number.isNaN(Number(m.horasMotorAtual))
  ) {
    await currentPool.query(
      "UPDATE Embarcacoes SET horasUltimaManutencao = GREATEST(COALESCE(horasUltimaManutencao, 0), ?) WHERE id = ?",
      [Number(m.horasMotorAtual), m.embarcacaoId]
    );
  }

  await updateBoatMaintenanceStatus(currentPool, m.embarcacaoId);
}

// ---------------- Mecanicos ----------------

export async function getAllMecanicos() {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM Mecanicos ORDER BY createdAt DESC");
  return rows;
}

export async function upsertMecanico(m: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO Mecanicos (id, nome, cnpj, createdAt)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome=VALUES(nome), cnpj=VALUES(cnpj)`,
    [m.id, m.nome, m.cnpj || null, m.createdAt]
  );
}

export async function deleteMecanico(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Mecanicos WHERE id = ?", [id]);
}

// ---------------- Tipos de Manutenção / Serviço ----------------

export async function getAllTiposManutencao() {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM TiposManutencao ORDER BY nome ASC");
  return rows;
}

export async function upsertTipoManutencao(t: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO TiposManutencao (id, nome, descricao, createdAt)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome=VALUES(nome), descricao=VALUES(descricao)`,
    [t.id, t.nome, t.descricao || null, t.createdAt || new Date().toISOString()]
  );
}

export async function deleteTipoManutencao(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM TiposManutencao WHERE id = ?", [id]);
}

export async function deleteManutencao(id: string) {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  // Get boat ID before deleting the record
  const [rows] = await currentPool.query("SELECT embarcacaoId FROM Manutencoes WHERE id = ?", [id]);
  const boatId = (rows as any[])[0]?.embarcacaoId;

  // Get all clients whose transactions will be deleted to sync their financial status later
  const [transacaoRows] = await currentPool.query(
    "SELECT clienteId FROM TransacoesFinanceiras WHERE id LIKE ?",
    [`fin_manut_${id}%`]
  );
  const clienteIds = (transacaoRows as any[])
    .map((r: any) => r.clienteId)
    .filter((cid: string | null) => cid !== null && cid !== undefined);

  // Delete associated transactions
  await currentPool.query(
    "DELETE FROM TransacoesFinanceiras WHERE id LIKE ?",
    [`fin_manut_${id}%`]
  );

  // Delete the maintenance record
  await currentPool.query("DELETE FROM Manutencoes WHERE id = ?", [id]);

  if (boatId) {
    await updateBoatMaintenanceStatus(currentPool, boatId);
  }

  // Sync client financial status for affected clients
  for (const clienteId of clienteIds) {
    await syncClientFinancialStatus(clienteId);
  }
}

function parseFuncionarioRow(f: any) {
  let parsedTurnos: any[] = [];
  if (f.turnos) {
    if (Array.isArray(f.turnos)) {
      parsedTurnos = f.turnos;
    } else if (typeof f.turnos === 'string') {
      try {
        const parsed = JSON.parse(f.turnos);
        parsedTurnos = Array.isArray(parsed) ? parsed : [];
      } catch {
        parsedTurnos = [];
      }
    }
  }
  return {
    ...f,
    turnos: parsedTurnos,
    primeiroEmprego: f.primeiroEmprego === 1 || f.primeiroEmprego === true,
    status: f.status || 'ativo',
    tipoContrato: f.tipoContrato || 'CLT',
    escalaTipo: f.escalaTipo || '6x1',
    dependentes: f.dependentes !== null && f.dependentes !== undefined ? Number(f.dependentes) : 0,
    limiteDomingosMes: f.limiteDomingosMes !== null && f.limiteDomingosMes !== undefined ? Number(f.limiteDomingosMes) : null,
    limiteSemanasMes: f.limiteSemanasMes !== null && f.limiteSemanasMes !== undefined ? Number(f.limiteSemanasMes) : null,
  };
}

export async function getFuncionarios() {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query("SELECT * FROM Funcionarios ORDER BY createdAt DESC");
  return (rows as any[]).map(parseFuncionarioRow);
}

export async function upsertFuncionario(f: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  const turnosStr = f.turnos ? JSON.stringify(f.turnos) : JSON.stringify([]);
  const query = `
    INSERT INTO Funcionarios (
      id, nome, cargo, setor, cpf, admissao, usuarioId, turnos,
      rg, rgEmissao, rgOrgao, rgUF, ctps, pis, dataNascimento, estadoCivil,
      filiacao, conjugue, grauInstrucao, primeiroEmprego, contratoExperiencia,
      endereco, numero, bairro, cep, cidade, estado, telefone, email, contatoEmergencia,
      salarioBase, dadosBancarios, chavePix,
      tamanhoCalca, tamanhoCamisa, tamanhoBota, tamanhoCinto,
      fotoUrl, status, tipoContrato, dataDesligamento, motivoDesligamento, dependentes,
      cnhNumero, cnhCategoria, cnhValidade, chaNumero, chaCategoria, chaValidade,
      asoValidade, escalaTipo, limiteDomingosMes, limiteSemanasMes, observacoes, createdAt
    )
    VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome), cargo = VALUES(cargo), setor = VALUES(setor), cpf = VALUES(cpf),
      admissao = VALUES(admissao), usuarioId = VALUES(usuarioId), turnos = VALUES(turnos),
      rg = VALUES(rg), rgEmissao = VALUES(rgEmissao), rgOrgao = VALUES(rgOrgao), rgUF = VALUES(rgUF),
      ctps = VALUES(ctps), pis = VALUES(pis), dataNascimento = VALUES(dataNascimento), estadoCivil = VALUES(estadoCivil),
      filiacao = VALUES(filiacao), conjugue = VALUES(conjugue), grauInstrucao = VALUES(grauInstrucao),
      primeiroEmprego = VALUES(primeiroEmprego), contratoExperiencia = VALUES(contratoExperiencia),
      endereco = VALUES(endereco), numero = VALUES(numero), bairro = VALUES(bairro), cep = VALUES(cep),
      cidade = VALUES(cidade), estado = VALUES(estado), telefone = VALUES(telefone), email = VALUES(email),
      contatoEmergencia = VALUES(contatoEmergencia), salarioBase = VALUES(salarioBase),
      dadosBancarios = VALUES(dadosBancarios), chavePix = VALUES(chavePix),
      tamanhoCalca = VALUES(tamanhoCalca), tamanhoCamisa = VALUES(tamanhoCamisa),
      tamanhoBota = VALUES(tamanhoBota), tamanhoCinto = VALUES(tamanhoCinto),
      fotoUrl = VALUES(fotoUrl), status = VALUES(status), tipoContrato = VALUES(tipoContrato),
      dataDesligamento = VALUES(dataDesligamento), motivoDesligamento = VALUES(motivoDesligamento),
      dependentes = VALUES(dependentes), cnhNumero = VALUES(cnhNumero), cnhCategoria = VALUES(cnhCategoria),
      cnhValidade = VALUES(cnhValidade), chaNumero = VALUES(chaNumero), chaCategoria = VALUES(chaCategoria),
      chaValidade = VALUES(chaValidade), asoValidade = VALUES(asoValidade), escalaTipo = VALUES(escalaTipo),
      limiteDomingosMes = VALUES(limiteDomingosMes), limiteSemanasMes = VALUES(limiteSemanasMes),
      observacoes = VALUES(observacoes)
  `;
  await currentPool.query(query, [
    f.id, f.nome, f.cargo || null, f.setor || null, f.cpf || null, f.admissao || null, f.usuarioId || null, turnosStr,
    f.rg || null, f.rgEmissao || null, f.rgOrgao || null, f.rgUF || null,
    f.ctps || null, f.pis || null, f.dataNascimento || null, f.estadoCivil || null,
    f.filiacao || null, f.conjugue || null, f.grauInstrucao || null, f.primeiroEmprego ? 1 : 0, f.contratoExperiencia || null,
    f.endereco || null, f.numero || null, f.bairro || null, f.cep || null, f.cidade || null, f.estado || null,
    f.telefone || null, f.email || null, f.contatoEmergencia || null,
    f.salarioBase || null, f.dadosBancarios || null, f.chavePix || null,
    f.tamanhoCalca || null, f.tamanhoCamisa || null, f.tamanhoBota || null, f.tamanhoCinto || null,
    f.fotoUrl || null, f.status || 'ativo', f.tipoContrato || 'CLT', f.dataDesligamento || null, f.motivoDesligamento || null,
    f.dependentes !== undefined && f.dependentes !== null && f.dependentes !== '' ? Number(f.dependentes) : 0,
    f.cnhNumero || null, f.cnhCategoria || null, f.cnhValidade || null,
    f.chaNumero || null, f.chaCategoria || null, f.chaValidade || null,
    f.asoValidade || null, f.escalaTipo || '6x1',
    f.limiteDomingosMes !== undefined && f.limiteDomingosMes !== null && f.limiteDomingosMes !== '' ? Number(f.limiteDomingosMes) : null,
    f.limiteSemanasMes !== undefined && f.limiteSemanasMes !== null && f.limiteSemanasMes !== '' ? Number(f.limiteSemanasMes) : null,
    f.observacoes || null,
    f.createdAt || new Date().toISOString()
  ]);
  invalidateDbCache();
}

export async function deleteFuncionario(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM FuncionariosDocumentos WHERE funcionarioId = ?", [id]);
  await currentPool.query("DELETE FROM FuncionariosOcorrencias WHERE funcionarioId = ?", [id]);
  await currentPool.query("DELETE FROM Folgas WHERE funcionarioId = ?", [id]);
  await currentPool.query("DELETE FROM FuncionariosEPIs WHERE funcionarioId = ?", [id]);
  await currentPool.query("DELETE FROM Funcionarios WHERE id = ?", [id]);
  invalidateDbCache();
}

export async function upsertEPI(funcionarioId: string, e: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const historicoTrocasStr = e.historicoTrocas ? JSON.stringify(e.historicoTrocas) : JSON.stringify([]);

  await currentPool.query(`
    INSERT INTO FuncionariosEPIs (id, funcionarioId, descricao, ca, quantidade, dataEntrega, dataDevolucao, status, geradoEm, historicoTrocas)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      descricao = VALUES(descricao),
      ca = VALUES(ca),
      quantidade = VALUES(quantidade),
      dataEntrega = VALUES(dataEntrega),
      dataDevolucao = VALUES(dataDevolucao),
      status = VALUES(status),
      historicoTrocas = VALUES(historicoTrocas)
  `, [e.id, funcionarioId, e.descricao, e.ca, e.quantidade, e.dataEntrega || null, e.dataDevolucao || null, e.status || 'pendente', e.geradoEm || new Date().toISOString(), historicoTrocasStr]);
  invalidateDbCache();
}

export async function deleteEPI(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM FuncionariosEPIs WHERE id = ?", [id]);
  invalidateDbCache();
}

export async function saveHistoricoEPI(log: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(`
    INSERT INTO HistoricoEPIMensal (id, funcionarioId, mesAno, dadosSnapshot, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `, [log.id, log.funcionarioId, log.mesAno, log.dadosSnapshot, log.createdAt || new Date().toISOString()]);
  invalidateDbCache();
}

export async function upsertFolga(f: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  const query = `
    INSERT INTO Folgas (id, funcionarioId, data, dataFim, tipo, status, feriadoTrabalhado, motivo, observacao, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      funcionarioId = VALUES(funcionarioId),
      data = VALUES(data),
      dataFim = VALUES(dataFim),
      tipo = VALUES(tipo),
      status = VALUES(status),
      feriadoTrabalhado = VALUES(feriadoTrabalhado),
      motivo = VALUES(motivo),
      observacao = VALUES(observacao)
  `;
  await currentPool.query(query, [
    f.id, f.funcionarioId, f.data, f.dataFim || null, f.tipo, f.status,
    f.feriadoTrabalhado || null, f.motivo || null, f.observacao || null,
    f.createdAt || new Date().toISOString()
  ]);
  invalidateDbCache();
}

export async function deleteFolga(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Folgas WHERE id = ?", [id]);
  invalidateDbCache();
}

// ---------------- Funcionarios Documentos & Ocorrencias ----------------

export async function getAllFuncionariosDocumentos() {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM FuncionariosDocumentos ORDER BY createdAt DESC");
  return rows as any[];
}

export async function getDocumentosByFuncionario(funcionarioId: string) {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query(
    "SELECT * FROM FuncionariosDocumentos WHERE funcionarioId = ? ORDER BY createdAt DESC",
    [funcionarioId]
  );
  return rows as any[];
}

export async function upsertFuncionarioDocumento(doc: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO FuncionariosDocumentos (id, funcionarioId, titulo, categoria, url, nomeArquivo, mimeType, dataEmissao, dataValidade, observacao, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       titulo = VALUES(titulo),
       categoria = VALUES(categoria),
       url = VALUES(url),
       nomeArquivo = VALUES(nomeArquivo),
       mimeType = VALUES(mimeType),
       dataEmissao = VALUES(dataEmissao),
       dataValidade = VALUES(dataValidade),
       observacao = VALUES(observacao)`,
    [
      doc.id,
      doc.funcionarioId,
      doc.titulo,
      doc.categoria || 'Outros',
      doc.url,
      doc.nomeArquivo || null,
      doc.mimeType || null,
      doc.dataEmissao || null,
      doc.dataValidade || null,
      doc.observacao || null,
      doc.createdAt || new Date().toISOString(),
    ]
  );
  invalidateDbCache();
}

export async function deleteFuncionarioDocumento(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM FuncionariosDocumentos WHERE id = ?", [id]);
  invalidateDbCache();
}

export async function getAllFuncionariosOcorrencias() {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM FuncionariosOcorrencias ORDER BY data DESC, createdAt DESC");
  return rows as any[];
}

export async function getOcorrenciasByFuncionario(funcionarioId: string) {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query(
    "SELECT * FROM FuncionariosOcorrencias WHERE funcionarioId = ? ORDER BY data DESC, createdAt DESC",
    [funcionarioId]
  );
  return rows as any[];
}

export async function upsertFuncionarioOcorrencia(oco: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO FuncionariosOcorrencias (id, funcionarioId, tipo, titulo, data, dataFim, descricao, anexoUrl, registradoPor, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       tipo = VALUES(tipo),
       titulo = VALUES(titulo),
       data = VALUES(data),
       dataFim = VALUES(dataFim),
       descricao = VALUES(descricao),
       anexoUrl = VALUES(anexoUrl),
       registradoPor = VALUES(registradoPor)`,
    [
      oco.id,
      oco.funcionarioId,
      oco.tipo,
      oco.titulo,
      oco.data,
      oco.dataFim || null,
      oco.descricao || null,
      oco.anexoUrl || null,
      oco.registradoPor || null,
      oco.createdAt || new Date().toISOString(),
    ]
  );
  invalidateDbCache();
}

export async function deleteFuncionarioOcorrencia(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM FuncionariosOcorrencias WHERE id = ?", [id]);
  invalidateDbCache();
}

// ---------------- Leads (Quiz Captura) ----------------
export async function getAllLeads() {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM Leads ORDER BY createdAt DESC");
  return rows as any[];
}

export async function upsertLead(l: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(`
    INSERT INTO Leads (id, nome, telefone, email, pontuacao, detalhes, status, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome),
      telefone = VALUES(telefone),
      email = VALUES(email),
      pontuacao = VALUES(pontuacao),
      detalhes = VALUES(detalhes),
      status = VALUES(status),
      updatedAt = VALUES(updatedAt)
  `, [
    l.id, l.nome, l.telefone, l.email || '', l.pontuacao || 0,
    l.detalhes || '', l.status || 'novo',
    l.createdAt || new Date().toISOString(),
    l.updatedAt || new Date().toISOString()
  ]);
  return l;
}

export async function deleteLead(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Leads WHERE id = ?", [id]);
}

export async function upsertCatalogoEPI(item: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(`
    INSERT INTO CatalogoEPIs (id, nome, caPadrao, createdAt)
    VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome),
      caPadrao = VALUES(caPadrao)
  `, [item.id, item.nome, item.caPadrao || item.ca || null, item.createdAt || new Date().toISOString()]);
  invalidateDbCache();
}

export async function deleteCatalogoEPI(id: string) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM CatalogoEPIs WHERE id = ?", [id]);
  invalidateDbCache();
}

// ---------------- User Preferences ----------------

export async function getUserPreferences(userId: number): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) return null;
  const [rows] = await currentPool.query(
    "SELECT * FROM UserPreferences WHERE userId = ?",
    [userId]
  );
  const data = rows as any[];
  return data.length > 0 ? data[0] : null;
}

export async function upsertUserPreferences(userId: number, preferences: any) {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(`
    INSERT INTO UserPreferences (userId, logoUrl, backgroundUrl, greetingText)
    VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      logoUrl = VALUES(logoUrl),
      backgroundUrl = VALUES(backgroundUrl),
      greetingText = VALUES(greetingText)
  `, [
    userId,
    preferences.logoUrl || null,
    preferences.backgroundUrl || null,
    preferences.greetingText || null
  ]);
}

// ---------------- Fuel Inventory & History Database Operations ----------------


export async function getFuelInventoryFromDb(): Promise<any | null> {
  const pool = getDbPool();
  if (!pool) {
    const jsonStr = await getConfigValue("marina_fuel_inventory");
    return jsonStr ? JSON.parse(jsonStr) : null;
  }

  const [rows] = await pool.query(`SELECT * FROM CombustivelEstoque WHERE id = 1`) as any;
  if (rows.length > 0) {
    const row = rows[0];
    return {
      tanquePrincipalLitros: Number(row.tanque_principal),
      tanqueCapacidadeMaxima: Number(row.tanque_capacidade),
      alertaMinimoTanque: Number(row.alerta_minimo),
      galoesPierQuantidade: Number(row.galoes_qtd),
      galoesCapacidadeLitros: Number(row.galoes_capacidade),
      galaoParcialLitros: Number(row.galao_parcial),
      ultimaAtualizacao: row.ultima_atualizacao
    };
  }
  return null;
}

export async function saveFuelInventoryInDb(inv: any): Promise<void> {
  const pool = getDbPool();
  if (!pool) {
    await setConfigValue("marina_fuel_inventory", JSON.stringify(inv));
    return;
  }

  await pool.query(`
    UPDATE CombustivelEstoque SET 
      tanque_principal = ?, 
      tanque_capacidade = ?, 
      alerta_minimo = ?, 
      galoes_qtd = ?, 
      galoes_capacidade = ?, 
      galao_parcial = ?
    WHERE id = 1
  `, [
    inv.tanquePrincipalLitros || 0,
    inv.tanqueCapacidadeMaxima || 1000,
    inv.alertaMinimoTanque || 200,
    inv.galoesPierQuantidade || 0,
    inv.galoesCapacidadeLitros || 20,
    inv.galaoParcialLitros || 0
  ]);

  await setConfigValue("marina_fuel_inventory", JSON.stringify(inv));
}

export interface FuelHistoryQueryOptions {
  dataInicio?: string; // YYYY-MM-DD (Brasília)
  dataFim?: string; // YYYY-MM-DD (Brasília)
  desdeIso?: string; // ISO datetime exato (ex.: desde última compra)
  ateIso?: string; // ISO datetime exato
  tipo?: string;
  limit?: number;
}

function matchesFuelHistoryTypeFilter(itemTipo: string, filterTipo?: string): boolean {
  if (!filterTipo || filterTipo === 'todos' || filterTipo === 'all') return true;
  const t = String(itemTipo || '').toLowerCase().trim();
  const f = String(filterTipo || '').toLowerCase().trim();
  if (f === 'compras') return t.startsWith('compra');
  if (f === 'transferencias') return t === 'transferencia_tanque_pier';
  if (f === 'abastecimentos') return t === 'abastecimento_embarcacao';
  if (f === 'estornos') return t === 'estorno_abastecimento';
  if (f === 'conferencias') return t === 'abertura_dia' || t === 'fechamento_turno';
  if (f === 'ajustes') return t === 'ajuste_manual';
  return t === f;
}

export async function getFuelHistoryFromDb(options?: FuelHistoryQueryOptions): Promise<any[]> {
  const dataInicio = options?.dataInicio && /^\d{4}-\d{2}-\d{2}$/.test(options.dataInicio) ? options.dataInicio : undefined;
  const dataFim = options?.dataFim && /^\d{4}-\d{2}-\d{2}$/.test(options.dataFim) ? options.dataFim : undefined;
  const desdeMs = options?.desdeIso && !Number.isNaN(Date.parse(options.desdeIso)) ? Date.parse(options.desdeIso) : undefined;
  const ateMs = options?.ateIso && !Number.isNaN(Date.parse(options.ateIso)) ? Date.parse(options.ateIso) : undefined;
  const tipoFilter = options?.tipo;

  const pool = getDbPool();
  if (!pool) {
    const jsonStr = await getConfigValue("marina_fuel_history");
    const parsed: any[] = jsonStr ? JSON.parse(jsonStr) : [];
    return parsed.filter((h: any) => {
      const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
      if (dataInicio && ymd < dataInicio) return false;
      if (dataFim && ymd > dataFim) return false;
      if (desdeMs !== undefined && h.dataHoraIso && Date.parse(h.dataHoraIso) < desdeMs) return false;
      if (ateMs !== undefined && h.dataHoraIso && Date.parse(h.dataHoraIso) > ateMs) return false;
      if (!matchesFuelHistoryTypeFilter(h.tipo, tipoFilter)) return false;
      return true;
    });
  }

  const where: string[] = [];
  const params: any[] = [];
  if (desdeMs !== undefined) {
    where.push("data_hora >= ?");
    params.push(new Date(desdeMs - 1000));
  } else if (dataInicio) {
    const startUtc = new Date(`${dataInicio}T00:00:00Z`);
    startUtc.setUTCHours(startUtc.getUTCHours() - 36);
    where.push("data_hora >= ?");
    params.push(startUtc);
  }
  if (ateMs !== undefined) {
    where.push("data_hora <= ?");
    params.push(new Date(ateMs + 1000));
  } else if (dataFim) {
    const endUtc = new Date(`${dataFim}T23:59:59Z`);
    endUtc.setUTCHours(endUtc.getUTCHours() + 36);
    where.push("data_hora <= ?");
    params.push(endUtc);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const hasDateBound = Boolean(dataInicio || dataFim || desdeMs !== undefined || ateMs !== undefined);
  const safeLimit = hasDateBound
    ? Math.min(50000, Math.max(1, Number(options?.limit || 50000)))
    : Math.min(50000, Math.max(1, Number(options?.limit || 5000)));

  const [rows] = await pool.query(
    `SELECT * FROM CombustivelMovimentacoes ${whereSql} ORDER BY data_hora DESC LIMIT ?`,
    [...params, safeLimit]
  ) as any;

  return rows
    .map((r: any) => {
      const dateObj = r.data_hora ? new Date(r.data_hora) : new Date();
      const validDate = !Number.isNaN(dateObj.getTime());
      const dateStr = validDate
        ? dateObj.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
        ' ' +
        dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
        : String(r.data_hora || '');

      return {
        id: r.id,
        tipo: r.tipo,
        litros: Number(r.litros),
        galoes: Number(r.galoes),
        fornecedor: r.fornecedor,
        notaFiscal: r.nota_fiscal,
        valorTotal: r.valor_total ? Number(r.valor_total) : undefined,
        barcoNome: r.barco_nome,
        operador: r.operador,
        dataHora: dateStr,
        dataHoraIso: validDate ? dateObj.toISOString() : undefined,
        detalhes: r.detalhes,
        diferencaLitros: r.diferenca_litros !== null && r.diferenca_litros !== undefined ? Number(r.diferenca_litros) : undefined
      };
    })
    .filter((item: any) => {
      const itemMs = item.dataHoraIso ? Date.parse(item.dataHoraIso) : NaN;
      if (desdeMs !== undefined && !Number.isNaN(itemMs) && itemMs < desdeMs) return false;
      if (ateMs !== undefined && !Number.isNaN(itemMs) && itemMs > ateMs) return false;
      const ymd = getBrasiliaDateYMD(item.dataHoraIso || item.dataHora);
      if (dataInicio && ymd < dataInicio) return false;
      if (dataFim && ymd > dataFim) return false;
      if (!matchesFuelHistoryTypeFilter(item.tipo, tipoFilter)) return false;
      return true;
    });
}

export async function saveFuelHistoryInDb(history: any[]): Promise<void> {
  const pool = getDbPool();
  if (!pool) {
    await setConfigValue("marina_fuel_history", JSON.stringify(history));
    return;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (!history || history.length === 0) {
      await connection.query('TRUNCATE TABLE CombustivelMovimentacoes');
      await connection.query('TRUNCATE TABLE CombustivelHistorico');
      await connection.commit();
      await setConfigValue("marina_fuel_history", "[]");
      return;
    }

    const ids = history.map((h: any) => h.id ? h.id.toString() : null).filter(Boolean);
    if (ids.length > 0) {
      await connection.query('DELETE FROM CombustivelMovimentacoes WHERE id NOT IN (?)', [ids]);
    }

    const parseDate = (dStr: any) => {
      if (!dStr) return new Date();
      if (typeof dStr === 'string' && dStr.includes('/')) {
        const parts = dStr.split(' ');
        if (!parts[0]) return new Date();
        const dateParts = parts[0].split('/');
        if (dateParts.length !== 3) return new Date();
        const day = dateParts[0];
        const m = dateParts[1];
        const y = dateParts[2];
        const t = parts[1] || '00:00';
        return new Date(`${y}-${m}-${day}T${t}:00`);
      }
      return new Date(dStr);
    };

    for (const h of history) {
      if (!h.id || !h.tipo) continue;

      const dbDate = parseDate(h.dataHora);

      await connection.query(`
        INSERT IGNORE INTO CombustivelMovimentacoes 
        (id, tipo, litros, galoes, fornecedor, nota_fiscal, valor_total, barco_nome, operador, data_hora, detalhes, diferenca_litros)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        h.id.toString(),
        h.tipo,
        h.litros || 0,
        h.galoes || 0,
        h.fornecedor || null,
        h.notaFiscal || null,
        h.valorTotal || null,
        h.barcoNome || null,
        h.operador || 'Sistema',
        isNaN(dbDate.getTime()) ? new Date() : dbDate,
        h.detalhes || null,
        h.diferencaLitros || null
      ]);
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

export async function resetFuelDataInDb(): Promise<void> {
  const pool = getDbPool();
  if (pool) {
    await pool.query(`TRUNCATE TABLE CombustivelMovimentacoes`);
    await pool.query(`UPDATE CombustivelEstoque SET tanque_principal = 0, galoes_qtd = 0, galao_parcial = 0 WHERE id = 1`);
  }
  await setConfigValue("marina_fuel_inventory", JSON.stringify({
    tanquePrincipalLitros: 0,
    tanqueCapacidadeMaxima: 1000,
    alertaMinimoTanque: 200,
    galoesPierQuantidade: 0,
    galoesCapacidadeLitros: 20,
    galaoParcialLitros: 0,
    ultimaAtualizacao: new Date().toLocaleDateString('pt-BR')
  }));
  await setConfigValue("marina_fuel_history", "[]");
}


// ──────────── Chamados ────────────

export async function getAllChamados(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const [rows] = await currentPool.query("SELECT * FROM Chamados ORDER BY createdAt DESC");
  return (rows as any[]).map(parseChamadoRow);
}

export async function upsertChamado(c: any): Promise<void> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const osIdsSet = new Set<string>(Array.isArray(c.osIds) ? c.osIds.filter(Boolean) : []);
  if (c.osId) osIdsSet.add(c.osId);
  const osIdsList = Array.from(osIdsSet);
  const primaryOsId = c.osId || (osIdsList.length > 0 ? osIdsList[osIdsList.length - 1] : null);
  const createdAt = c.createdAt || new Date().toISOString();

  await currentPool.query(
    `INSERT INTO Chamados (
      id, codigoChamado, embarcacaoId, solicitanteTipo, solicitanteNome,
      clienteId, titulo, descricaoAvaria, urgencia, status, osId, osIds,
      dataAbertura, observacoesAnalise, bloqueouEmbarcacao, dataBloqueio,
      dataResolucao, fotos, possivelDanoCliente, clienteCausadorId, reservaRelacionadaId, createdAt
    )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       codigoChamado=VALUES(codigoChamado), embarcacaoId=VALUES(embarcacaoId),
       solicitanteTipo=VALUES(solicitanteTipo), solicitanteNome=VALUES(solicitanteNome),
       clienteId=VALUES(clienteId), titulo=VALUES(titulo), descricaoAvaria=VALUES(descricaoAvaria),
       urgencia=VALUES(urgencia), status=VALUES(status), osId=VALUES(osId), osIds=VALUES(osIds),
       dataAbertura=VALUES(dataAbertura), observacoesAnalise=VALUES(observacoesAnalise),
       bloqueouEmbarcacao=VALUES(bloqueouEmbarcacao), dataBloqueio=VALUES(dataBloqueio),
       dataResolucao=VALUES(dataResolucao), fotos=VALUES(fotos),
       possivelDanoCliente=VALUES(possivelDanoCliente), clienteCausadorId=VALUES(clienteCausadorId),
       reservaRelacionadaId=VALUES(reservaRelacionadaId)`,
    [
      c.id,
      c.codigoChamado,
      c.embarcacaoId,
      c.solicitanteTipo,
      c.solicitanteNome,
      c.clienteId || null,
      c.titulo,
      c.descricaoAvaria,
      c.urgencia || 'media',
      c.status || 'pendente',
      primaryOsId,
      osIdsList.length > 0 ? JSON.stringify(osIdsList) : null,
      c.dataAbertura,
      c.observacoesAnalise || null,
      c.bloqueouEmbarcacao ? 1 : 0,
      c.dataBloqueio || null,
      c.dataResolucao || null,
      c.fotos ? (typeof c.fotos === 'string' ? c.fotos : JSON.stringify(c.fotos)) : null,
      c.possivelDanoCliente ? 1 : 0,
      c.clienteCausadorId || null,
      c.reservaRelacionadaId || null,
      createdAt
    ]
  );
}

export async function deleteChamado(id: string): Promise<void> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Chamados WHERE id = ?", [id]);
}

export async function getNextChamadoCode(): Promise<string> {
  const currentPool = getDbPool();
  if (!currentPool) {
    // Fallback: timestamp-based code
    return `CHM-${new Date().getFullYear()}-${String(Date.now() % 1000).padStart(3, '0')}`;
  }

  const year = new Date().getFullYear();
  const prefix = `CHM-${year}-`;
  const [rows] = await currentPool.query(
    "SELECT codigoChamado FROM Chamados WHERE codigoChamado LIKE ? ORDER BY codigoChamado DESC LIMIT 1",
    [`${prefix}%`]
  );

  const existing = rows as any[];
  if (existing.length === 0) {
    return `${prefix}001`;
  }

  const lastCode = existing[0].codigoChamado; // e.g. "CHM-2026-005"
  const lastNum = parseInt(lastCode.replace(prefix, ''), 10) || 0;
  return `${prefix}${String(lastNum + 1).padStart(3, '0')}`;
}

export async function getNextCodigoOS(): Promise<string> {
  const currentPool = getDbPool();
  if (!currentPool) {
    return `OS-${new Date().getFullYear()}-${String(Date.now() % 1000).padStart(3, '0')}`;
  }

  const year = new Date().getFullYear();
  const prefix = `OS-${year}-`;
  const [rows] = await currentPool.query(
    "SELECT codigoOS FROM Manutencoes WHERE codigoOS LIKE ? ORDER BY codigoOS DESC LIMIT 1",
    [`${prefix}%`]
  );

  const existing = rows as any[];
  if (existing.length === 0) {
    return `${prefix}001`;
  }

  const lastCode = existing[0].codigoOS; // e.g. "OS-2026-005"
  const lastNum = parseInt(lastCode.replace(prefix, ''), 10) || 0;
  return `${prefix}${String(lastNum + 1).padStart(3, '0')}`;
}

// ──────────── Controle de Caixa da Marina ────────────

export async function getCaixaMarinaTransacoes(filters: {
  startDate?: string;
  endDate?: string;
  tipo?: string;
  categoria?: string;
  formaPagamento?: string;
  status?: string;
  search?: string;
} = {}): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  let query = "SELECT * FROM CaixaMarinaTransacoes WHERE 1=1";
  const params: any[] = [];

  if (filters.startDate) {
    query += " AND data >= ?";
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    query += " AND data <= ?";
    params.push(filters.endDate);
  }
  if (filters.tipo && filters.tipo !== 'todos') {
    query += " AND tipo = ?";
    params.push(filters.tipo);
  }
  if (filters.categoria && filters.categoria !== 'todas') {
    query += " AND categoria = ?";
    params.push(filters.categoria);
  }
  if (filters.formaPagamento && filters.formaPagamento !== 'todas') {
    query += " AND formaPagamento = ?";
    params.push(filters.formaPagamento);
  }
  if (filters.status && filters.status !== 'todos') {
    query += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.search && filters.search.trim()) {
    const s = `%${filters.search.trim()}%`;
    query += " AND (descricao LIKE ? OR clienteNome LIKE ? OR embarcacaoNome LIKE ? OR observacoes LIKE ?)";
    params.push(s, s, s, s);
  }

  query += " ORDER BY data DESC, hora DESC, createdAt DESC";

  const [rows] = await currentPool.query(query, params);
  return (rows as any[]).map(r => ({
    ...r,
    valor: Number(r.valor) || 0,
    combustivelLitros: r.combustivelLitros !== null ? Number(r.combustivelLitros) : null,
    quantidadeColetes: r.quantidadeColetes !== null ? Number(r.quantidadeColetes) : null,
    coletesDevolvidos: r.coletesDevolvidos === 1 || r.coletesDevolvidos === true,
  }));
}

export async function upsertCaixaMarinaTransacao(t: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = t.id || `cx_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const tipo = t.tipo || 'entrada';
  const categoria = t.categoria || 'outros';
  const descricao = t.descricao || 'Lançamento de Caixa';
  const valor = Number(t.valor) || 0;
  const formaPagamento = t.formaPagamento || 'dinheiro';
  const data = t.data || new Date().toISOString().split('T')[0];
  const hora = t.hora || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const status = t.status || 'confirmado';
  const clienteTipo = t.clienteTipo || 'avulso';
  const clienteId = t.clienteId || null;
  const clienteNome = t.clienteNome || null;
  const embarcacaoId = t.embarcacaoId || null;
  const embarcacaoNome = t.embarcacaoNome || null;
  const reservaId = t.reservaId || null;
  const combustivelLitros = t.combustivelLitros !== undefined && t.combustivelLitros !== null ? Number(t.combustivelLitros) : null;
  const quantidadeColetes = t.quantidadeColetes !== undefined && t.quantidadeColetes !== null ? Number(t.quantidadeColetes) : null;
  const coletesDevolvidos = t.coletesDevolvidos ? 1 : 0;
  const dataDevolucaoColetes = t.dataDevolucaoColetes || null;
  const comprovanteUrl = t.comprovanteUrl || null;
  const observacoes = t.observacoes || null;
  const registradoPor = t.registradoPor || 'Gerente';
  const createdAt = t.createdAt || new Date().toISOString();
  const updatedAt = new Date().toISOString();

  await currentPool.query(
    `INSERT INTO CaixaMarinaTransacoes (
      id, tipo, categoria, descricao, valor, formaPagamento, data, hora, status,
      clienteTipo, clienteId, clienteNome, embarcacaoId, embarcacaoNome, reservaId,
      combustivelLitros, quantidadeColetes, coletesDevolvidos, dataDevolucaoColetes,
      comprovanteUrl, observacoes, registradoPor, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      tipo = VALUES(tipo),
      categoria = VALUES(categoria),
      descricao = VALUES(descricao),
      valor = VALUES(valor),
      formaPagamento = VALUES(formaPagamento),
      data = VALUES(data),
      hora = VALUES(hora),
      status = VALUES(status),
      clienteTipo = VALUES(clienteTipo),
      clienteId = VALUES(clienteId),
      clienteNome = VALUES(clienteNome),
      embarcacaoId = VALUES(embarcacaoId),
      embarcacaoNome = VALUES(embarcacaoNome),
      reservaId = VALUES(reservaId),
      combustivelLitros = VALUES(combustivelLitros),
      quantidadeColetes = VALUES(quantidadeColetes),
      coletesDevolvidos = VALUES(coletesDevolvidos),
      dataDevolucaoColetes = VALUES(dataDevolucaoColetes),
      comprovanteUrl = VALUES(comprovanteUrl),
      observacoes = VALUES(observacoes),
      registradoPor = VALUES(registradoPor),
      updatedAt = VALUES(updatedAt)`,
    [
      id, tipo, categoria, descricao, valor, formaPagamento, data, hora, status,
      clienteTipo, clienteId, clienteNome, embarcacaoId, embarcacaoNome, reservaId,
      combustivelLitros, quantidadeColetes, coletesDevolvidos, dataDevolucaoColetes,
      comprovanteUrl, observacoes, registradoPor, createdAt, updatedAt
    ]
  );
}

export async function deleteCaixaMarinaTransacao(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM CaixaMarinaTransacoes WHERE id = ?", [id]);
}

export async function devolverColetesCaixaMarina(id: string, devolvidoPor: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  const agora = new Date().toISOString();
  await currentPool.query(
    "UPDATE CaixaMarinaTransacoes SET coletesDevolvidos = 1, dataDevolucaoColetes = ?, updatedAt = ? WHERE id = ?",
    [agora, agora, id]
  );
}

export async function getCaixaMarinaFechamento(dataStr: string): Promise<any | null> {
  const currentPool = getDbPool();
  if (!currentPool) return null;

  const [rows] = await currentPool.query(
    "SELECT * FROM CaixaMarinaFechamentos WHERE data = ?",
    [dataStr]
  );

  const existing = rows as any[];
  if (existing.length === 0) return null;

  const f = existing[0];
  return {
    ...f,
    saldoAberturaDinheiro: Number(f.saldoAberturaDinheiro) || 0,
    totalEntradasDinheiro: Number(f.totalEntradasDinheiro) || 0,
    totalSaidasDinheiro: Number(f.totalSaidasDinheiro) || 0,
    totalSangriasDinheiro: Number(f.totalSangriasDinheiro) || 0,
    saldoEsperadoDinheiro: Number(f.saldoEsperadoDinheiro) || 0,
    saldoContadoDinheiro: Number(f.saldoContadoDinheiro) || 0,
    diferencaDinheiro: Number(f.diferencaDinheiro) || 0,
    totalPix: Number(f.totalPix) || 0,
    totalCartaoDebito: Number(f.totalCartaoDebito) || 0,
    totalCartaoCredito: Number(f.totalCartaoCredito) || 0,
    totalGeralEntradas: Number(f.totalGeralEntradas) || 0,
    totalGeralSaidas: Number(f.totalGeralSaidas) || 0,
    saldoFinalTotal: Number(f.saldoFinalTotal) || 0,
  };
}

export async function salvarCaixaMarinaFechamento(f: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = f.id || `fech_${f.data || Date.now()}`;
  await currentPool.query(
    `INSERT INTO CaixaMarinaFechamentos (
      id, data, saldoAberturaDinheiro, totalEntradasDinheiro, totalSaidasDinheiro,
      totalSangriasDinheiro, saldoEsperadoDinheiro, saldoContadoDinheiro, diferencaDinheiro,
      totalPix, totalCartaoDebito, totalCartaoCredito, totalGeralEntradas, totalGeralSaidas,
      saldoFinalTotal, status, abertoPor, abertoEm, fechadoPor, fechadoEm, observacoesFechamento, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      saldoAberturaDinheiro = VALUES(saldoAberturaDinheiro),
      totalEntradasDinheiro = VALUES(totalEntradasDinheiro),
      totalSaidasDinheiro = VALUES(totalSaidasDinheiro),
      totalSangriasDinheiro = VALUES(totalSangriasDinheiro),
      saldoEsperadoDinheiro = VALUES(saldoEsperadoDinheiro),
      saldoContadoDinheiro = VALUES(saldoContadoDinheiro),
      diferencaDinheiro = VALUES(diferencaDinheiro),
      totalPix = VALUES(totalPix),
      totalCartaoDebito = VALUES(totalCartaoDebito),
      totalCartaoCredito = VALUES(totalCartaoCredito),
      totalGeralEntradas = VALUES(totalGeralEntradas),
      totalGeralSaidas = VALUES(totalGeralSaidas),
      saldoFinalTotal = VALUES(saldoFinalTotal),
      status = VALUES(status),
      abertoPor = VALUES(abertoPor),
      abertoEm = VALUES(abertoEm),
      fechadoPor = VALUES(fechadoPor),
      fechadoEm = VALUES(fechadoEm),
      observacoesFechamento = VALUES(observacoesFechamento)`,
    [
      id, f.data,
      Number(f.saldoAberturaDinheiro) || 0,
      Number(f.totalEntradasDinheiro) || 0,
      Number(f.totalSaidasDinheiro) || 0,
      Number(f.totalSangriasDinheiro) || 0,
      Number(f.saldoEsperadoDinheiro) || 0,
      Number(f.saldoContadoDinheiro) || 0,
      Number(f.diferencaDinheiro) || 0,
      Number(f.totalPix) || 0,
      Number(f.totalCartaoDebito) || 0,
      Number(f.totalCartaoCredito) || 0,
      Number(f.totalGeralEntradas) || 0,
      Number(f.totalGeralSaidas) || 0,
      Number(f.saldoFinalTotal) || 0,
      f.status || 'aberto',
      f.abertoPor || null,
      f.abertoEm || null,
      f.fechadoPor || null,
      f.fechadoEm || null,
      f.observacoesFechamento || null,
      f.createdAt || new Date().toISOString()
    ]
  );
}

export async function getAbastecimentosPendentesCaixa(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  // Busca reservas que possuem abastecimento registrado mas ainda não foram baixadas no caixa
  const [rows] = await currentPool.query(`
    SELECT r.id as reservaId, r.data, r.embarcacaoId, r.clienteId,
           r.abastecimentoLitros, r.abastecimentoValorTotal,
           r.abastecimentoFormaPagamento, r.abastecimentoStatusCobranca,
           r.abastecimentoComprovanteUrl, r.abastecimentoOperador, r.operadorChegada,
           e.nome as embarcacaoNome, e.numero as embarcacaoNumero,
           c.nome as clienteNome, c.telefone as clienteTelefone
    FROM Reservas r
    LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
    LEFT JOIN Clientes c ON r.clienteId = c.id
    WHERE (
      CAST(r.abastecimentoLitros AS DECIMAL(10,2)) > 0
      AND (r.abastecimentoStatusCobranca = 'pendente' OR r.abastecimentoStatusCobranca IS NULL OR r.abastecimentoStatusCobranca = '' OR r.abastecimentoFormaPagamento = 'dinheiro')
      AND r.id NOT IN (SELECT reservaId FROM CaixaMarinaTransacoes WHERE reservaId IS NOT NULL AND status = 'confirmado')
    )
    ORDER BY r.data DESC, r.horaChegada DESC
  `);

  return (rows as any[]).map(r => {
    const litros = Number(r.abastecimentoLitros) || 0;
    const semCobrancaNaHora = !r.abastecimentoFormaPagamento || r.abastecimentoFormaPagamento === 'sem_cobranca';
    const formaPagamentoSugerida = semCobrancaNaHora ? 'pix' : r.abastecimentoFormaPagamento;
    const valorUnitario = getFuelPrice(formaPagamentoSugerida);
    const valorTotal = Number(r.abastecimentoValorTotal) || (litros * valorUnitario);

    return {
      reservaId: r.reservaId,
      data: r.data,
      embarcacaoId: r.embarcacaoId,
      embarcacaoNome: r.embarcacaoNome ? `${r.embarcacaoNumero ? `M${r.embarcacaoNumero} - ` : ''}${r.embarcacaoNome}` : 'Embarcação',
      clienteId: r.clienteId,
      clienteNome: r.clienteNome || 'Cliente Cotista',
      clienteTelefone: r.clienteTelefone,
      litros,
      valorTotal,
      formaPagamentoSugerida,
      formaPagamentoRegistrada: r.abastecimentoFormaPagamento || null,
      semCobrancaNaHora,
      operador: r.abastecimentoOperador || r.operadorChegada || 'Marinheiro',
      comprovanteUrl: r.abastecimentoComprovanteUrl
    };
  });
}



// ──────────── Contas Bancárias ────────────

export async function getAllContasBancarias(empresa?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  let rows: any[] = [];
  if (empresa) {
    const [r] = await currentPool.query("SELECT * FROM ContasBancarias WHERE empresa = ? ORDER BY nome ASC", [empresa]);
    rows = r as any[];
  } else {
    const [r] = await currentPool.query("SELECT * FROM ContasBancarias ORDER BY nome ASC");
    rows = r as any[];
  }
  return rows.map((row) => ({
    ...row,
    saldoInicial: Number(row.saldoInicial || 0),
    asaasSplitAtivo: row.asaasSplitAtivo !== undefined && row.asaasSplitAtivo !== null
      ? Boolean(Number(row.asaasSplitAtivo))
      : Boolean(row.asaasWalletId),
    asaasSplitTipo: row.asaasSplitTipo || 'PERCENTAGE',
    asaasSplitValor: row.asaasSplitValor !== undefined && row.asaasSplitValor !== null
      ? Number(row.asaasSplitValor)
      : 100,
    isContaPrincipalAsaas: Boolean(Number(row.isContaPrincipalAsaas || 0))
  }));
}

export async function upsertContaBancaria(c: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  const idToUse = c.id || `conta_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const splitAtivo = c.asaasSplitAtivo !== undefined && c.asaasSplitAtivo !== null
    ? (c.asaasSplitAtivo ? 1 : 0)
    : (c.asaasWalletId ? 1 : 0);
  const splitTipo = c.asaasSplitTipo === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const splitValor = c.asaasSplitValor !== undefined && c.asaasSplitValor !== '' && !isNaN(Number(c.asaasSplitValor))
    ? Number(c.asaasSplitValor)
    : 100;
  const isPrincipal = c.isContaPrincipalAsaas ? 1 : 0;

  await currentPool.query(
    `INSERT INTO ContasBancarias (
       id, nome, empresa, banco, agencia, conta, saldoInicial, status,
       tipoConta, codBancoFebraban, titular, cnpjTitular, gempBancoId,
       asaasWalletId, asaasSplitAtivo, asaasSplitTipo, asaasSplitValor, isContaPrincipalAsaas,
       createdAt, updatedAt
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome=VALUES(nome), empresa=VALUES(empresa), banco=VALUES(banco),
       agencia=VALUES(agencia), conta=VALUES(conta), saldoInicial=VALUES(saldoInicial),
       status=VALUES(status),
       tipoConta=COALESCE(VALUES(tipoConta), ContasBancarias.tipoConta),
       codBancoFebraban=COALESCE(VALUES(codBancoFebraban), ContasBancarias.codBancoFebraban),
       titular=COALESCE(VALUES(titular), ContasBancarias.titular),
       cnpjTitular=COALESCE(VALUES(cnpjTitular), ContasBancarias.cnpjTitular),
       gempBancoId=COALESCE(VALUES(gempBancoId), ContasBancarias.gempBancoId),
       asaasWalletId=VALUES(asaasWalletId),
       asaasSplitAtivo=VALUES(asaasSplitAtivo), asaasSplitTipo=VALUES(asaasSplitTipo),
       asaasSplitValor=VALUES(asaasSplitValor), isContaPrincipalAsaas=VALUES(isContaPrincipalAsaas),
       updatedAt=VALUES(updatedAt)`,
    [
      idToUse, c.nome, c.empresa || null, c.banco || null, c.agencia || null, c.conta || null,
      c.saldoInicial || 0, c.status || 'ativo',
      c.tipoConta || 'banco', c.codBancoFebraban || null, c.titular || null, c.cnpjTitular || null,
      c.gempBancoId !== undefined && c.gempBancoId !== null ? Number(c.gempBancoId) : null,
      c.asaasWalletId ? String(c.asaasWalletId).trim() : null,
      splitAtivo, splitTipo, splitValor, isPrincipal,
      c.createdAt || new Date().toISOString(),
      c.updatedAt || new Date().toISOString()
    ]
  );
}

export async function deleteContaBancaria(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM ContasBancarias WHERE id = ?", [id]);
}

// ──────────── Planos de Contas ────────────

export async function getAllPlanosDeContas(empresa?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  const orderSql = "ORDER BY COALESCE(NULLIF(codigoContabil, ''), 'zzzz') ASC, descricao ASC";
  if (empresa) {
    const [rows] = await currentPool.query(`SELECT * FROM PlanosDeContas WHERE empresa = ? ${orderSql}`, [empresa]);
    return rows as any[];
  }
  const [rows] = await currentPool.query(`SELECT * FROM PlanosDeContas ${orderSql}`);
  return rows as any[];
}

export async function upsertPlanoDeConta(p: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  await currentPool.query(
    `INSERT INTO PlanosDeContas (id, codigoContabil, descricao, tipo, empresa, status, parentId, grau, nivel, gempCodReduzido, origemSistema, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       codigoContabil=VALUES(codigoContabil), descricao=VALUES(descricao), tipo=VALUES(tipo),
       empresa=VALUES(empresa), status=VALUES(status), parentId=VALUES(parentId),
       grau=VALUES(grau), nivel=VALUES(nivel),
       gempCodReduzido=COALESCE(VALUES(gempCodReduzido), PlanosDeContas.gempCodReduzido),
       origemSistema=COALESCE(VALUES(origemSistema), PlanosDeContas.origemSistema),
       updatedAt=VALUES(updatedAt)`,
    [
      p.id || `plano_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      p.codigoContabil || null,
      p.descricao,
      p.tipo,
      p.empresa,
      p.status || 'ativo',
      p.parentId || null,
      p.grau !== undefined && p.grau !== null ? Number(p.grau) : 3,
      p.nivel || 'A',
      p.gempCodReduzido !== undefined && p.gempCodReduzido !== null ? Number(p.gempCodReduzido) : null,
      p.origemSistema || null,
      p.createdAt || new Date().toISOString(),
      p.updatedAt || new Date().toISOString()
    ]
  );
}

export async function deletePlanoDeConta(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM PlanosDeContas WHERE id = ?", [id]);
}

export async function getAllCentrosDeCusto(empresa?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  if (empresa && empresa !== 'Todos') {
    const [rows] = await currentPool.query("SELECT * FROM CentrosDeCusto WHERE empresa = ? ORDER BY nome ASC", [empresa]);
    return rows as any[];
  }
  const [rows] = await currentPool.query("SELECT * FROM CentrosDeCusto ORDER BY nome ASC");
  return rows as any[];
}

export async function upsertCentroDeCusto(p: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query(
    `INSERT INTO CentrosDeCusto (id, nome, empresa, status, gempCcCodigo, origemSistema, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome=VALUES(nome), empresa=VALUES(empresa), status=VALUES(status),
       gempCcCodigo=COALESCE(VALUES(gempCcCodigo), CentrosDeCusto.gempCcCodigo),
       origemSistema=COALESCE(VALUES(origemSistema), CentrosDeCusto.origemSistema),
       updatedAt=VALUES(updatedAt)`,
    [
      p.id || `centro_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      p.nome,
      p.empresa,
      p.status || 'ativo',
      p.gempCcCodigo !== undefined && p.gempCcCodigo !== null ? Number(p.gempCcCodigo) : null,
      p.origemSistema || null,
      p.createdAt || new Date().toISOString(),
      p.updatedAt || new Date().toISOString()
    ]
  );
}

export async function deleteCentroDeCusto(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM CentrosDeCusto WHERE id = ?", [id]);
}

// ──────────── Fornecedores ────────────

export async function getAllFornecedores(empresa?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  if (empresa) {
    const [rows] = await currentPool.query("SELECT * FROM Fornecedores WHERE empresaId = ? ORDER BY nomeFantasia ASC", [empresa]);
    return rows as any[];
  }
  const [rows] = await currentPool.query("SELECT * FROM Fornecedores ORDER BY nomeFantasia ASC");
  return rows as any[];
}

export async function upsertFornecedor(f: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = f.id || `forn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  f.id = id;

  const dadosBancariosStr = typeof f.dadosBancarios === 'string'
    ? f.dadosBancarios
    : (f.dadosBancarios ? JSON.stringify(f.dadosBancarios) : null);

  await currentPool.query(
    `INSERT INTO Fornecedores (id, nomeFantasia, razaoSocial, cnpjCpf, empresaId, dadosBancarios, telefone, email, gempFornecedorId, status, categoria, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nomeFantasia=VALUES(nomeFantasia), razaoSocial=VALUES(razaoSocial), cnpjCpf=VALUES(cnpjCpf),
       empresaId=VALUES(empresaId), dadosBancarios=VALUES(dadosBancarios),
       telefone=COALESCE(VALUES(telefone), Fornecedores.telefone),
       email=COALESCE(VALUES(email), Fornecedores.email),
       gempFornecedorId=COALESCE(VALUES(gempFornecedorId), Fornecedores.gempFornecedorId),
       status=VALUES(status),
       categoria=COALESCE(VALUES(categoria), Fornecedores.categoria),
       updatedAt=VALUES(updatedAt)`,
    [
      id,
      f.nomeFantasia,
      f.razaoSocial || null,
      f.cnpjCpf || null,
      f.empresaId || f.empresa || null,
      dadosBancariosStr,
      f.telefone || null,
      f.email || null,
      f.gempFornecedorId !== undefined && f.gempFornecedorId !== null ? Number(f.gempFornecedorId) : null,
      f.status || 'ativo',
      f.categoria || 'geral',
      f.createdAt || new Date().toISOString(),
      f.updatedAt || new Date().toISOString()
    ]
  );
}

export async function deleteFornecedor(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM Fornecedores WHERE id = ?", [id]);
}


function resolveFuelMovementTimestamp(dataRef?: string): Date {
  const trimmed = typeof dataRef === 'string' ? dataRef.trim() : '';
  if (trimmed && /^\d{4}-\d{2}-\d{2}$/.test(trimmed) && trimmed !== getTodayBrasiliaStr()) {
    const parsed = new Date(`${trimmed}T12:00:00-03:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

export async function consumeFuelAtomicDb(litros: number, barcoNome: string, operador: string, detalhes?: string, dataRef?: string): Promise<boolean> {
  const pool = getDbPool();
  if (!pool) {
    throw new Error("No database pool available for atomic operation.");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Lock row for update
    const [rows] = await connection.query('SELECT * FROM CombustivelEstoque WHERE id = 1 FOR UPDATE') as any;
    if (!rows || rows.length === 0) {
      throw new Error("Estoque de combustivel nao inicializado.");
    }

    const row = rows[0];
    let tanquePrincipal = Number(row.tanque_principal || 0);
    let galoesPierQuantidade = Number(row.galoes_qtd || 0);
    const galoesCapacidade = Number(row.galoes_capacidade || 20);
    let galaoParcialLitros = Number(row.galao_parcial || 0);

    let remainingToDeduct = litros;

    // 1. Abate primeiro do galão aberto em uso
    if (galaoParcialLitros > 0) {
      if (galaoParcialLitros >= remainingToDeduct) {
        galaoParcialLitros -= remainingToDeduct;
        remainingToDeduct = 0;
      } else {
        remainingToDeduct -= galaoParcialLitros;
        galaoParcialLitros = 0;
      }
    }

    // 2. Abate dos galões cheios no píer (20L cada)
    if (remainingToDeduct > 0) {
      const galoesNecessarios = Math.ceil(remainingToDeduct / galoesCapacidade);
      galoesPierQuantidade -= galoesNecessarios;
      const litrosExtraidos = galoesNecessarios * galoesCapacidade;
      galaoParcialLitros = litrosExtraidos - remainingToDeduct;
      remainingToDeduct = 0;
    }

    galaoParcialLitros = Math.round(galaoParcialLitros * 100) / 100;

    await connection.query(`
      UPDATE CombustivelEstoque SET 
        tanque_principal = ?, 
        galoes_qtd = ?, 
        galao_parcial = ?,
        ultima_atualizacao = ?
      WHERE id = 1
    `, [tanquePrincipal, galoesPierQuantidade, galaoParcialLitros, new Date().toLocaleDateString('pt-BR')]);

    const idHist = "hist_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
    const computedDetalhes = detalhes || `Abastecimento de ${litros}L na embarcação ${barcoNome}`;

    const movementDate = resolveFuelMovementTimestamp(dataRef);
    await connection.query(`
      INSERT INTO CombustivelMovimentacoes (
        id, tipo, litros, barco_nome, operador, data_hora, detalhes
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
      idHist,
      'abastecimento_embarcacao',
      litros,
      barcoNome || "",
      operador || "",
      movementDate,
      computedDetalhes
    ]);

    await connection.commit();
    invalidateDbCache();
    return true;
  } catch (e: any) {
    await connection.rollback();
    console.error("Erro na baixa de combustivel (atomic):", e.message);
    throw e;
  } finally {
    connection.release();
  }
}

export async function restoreFuelAtomicDb(litros: number, motivo: string, operador: string, dataRef?: string): Promise<boolean> {
  const pool = getDbPool();
  if (!pool) {
    throw new Error("No database pool available for atomic operation.");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query('SELECT * FROM CombustivelEstoque WHERE id = 1 FOR UPDATE') as any;
    if (!rows || rows.length === 0) {
      throw new Error("Estoque de combustivel nao inicializado.");
    }

    const row = rows[0];
    let galoesPierQuantidade = Number(row.galoes_qtd || 0);
    const galoesCapacidade = Number(row.galoes_capacidade || 20);
    let galaoParcialLitros = Number(row.galao_parcial || 0);

    // Devolve para os galões no píer
    const totalPierLitros = (galoesPierQuantidade * galoesCapacidade) + galaoParcialLitros + litros;
    galoesPierQuantidade = Math.floor(totalPierLitros / galoesCapacidade);
    galaoParcialLitros = Math.round((totalPierLitros % galoesCapacidade) * 100) / 100;

    await connection.query(`
      UPDATE CombustivelEstoque SET 
        galoes_qtd = ?,
        galao_parcial = ?,
        ultima_atualizacao = ?
      WHERE id = 1
    `, [galoesPierQuantidade, galaoParcialLitros, new Date().toLocaleDateString('pt-BR')]);

    const idHist = "hist_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);

    const movementDate = resolveFuelMovementTimestamp(dataRef);
    await connection.query(`
      INSERT INTO CombustivelMovimentacoes (
        id, tipo, litros, operador, data_hora, detalhes, diferenca_litros
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
      idHist,
      'estorno_abastecimento',
      litros,
      operador || "",
      movementDate,
      `Estorno de combustível: ${motivo} (+${litros}L devolvidos aos galões do píer)`,
      litros
    ]);

    await connection.commit();
    invalidateDbCache();
    return true;
  } catch (e: any) {
    await connection.rollback();
    console.error("Erro no estorno de combustivel (atomic):", e.message);
    throw e;
  } finally {
    connection.release();
  }
}

export async function appendFuelMovementAtomicDb(entry: any): Promise<any> {
  const pool = getDbPool();
  const id = entry?.id ? String(entry.id) : `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = entry?.dataHoraIso ? new Date(entry.dataHoraIso) : new Date();
  const safeNow = Number.isNaN(now.getTime()) ? new Date() : now;

  if (!pool) {
    const existing = await getFuelHistoryFromDb();
    const formatted = {
      ...entry,
      id,
      dataHora: safeNow.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' ' + safeNow.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }),
      dataHoraIso: safeNow.toISOString(),
    };
    await setConfigValue("marina_fuel_history", JSON.stringify([formatted, ...existing]));
    return formatted;
  }

  await pool.query(
    `INSERT INTO CombustivelMovimentacoes (
      id, tipo, litros, galoes, fornecedor, nota_fiscal, valor_total, barco_nome, operador, data_hora, detalhes, diferenca_litros
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      litros = VALUES(litros),
      galoes = VALUES(galoes),
      fornecedor = VALUES(fornecedor),
      nota_fiscal = VALUES(nota_fiscal),
      valor_total = VALUES(valor_total),
      barco_nome = VALUES(barco_nome),
      operador = VALUES(operador),
      detalhes = VALUES(detalhes),
      diferenca_litros = VALUES(diferenca_litros)`,
    [
      id,
      String(entry?.tipo || 'ajuste_manual'),
      Number(entry?.litros || 0),
      Number(entry?.galoes || 0),
      entry?.fornecedor || null,
      entry?.notaFiscal || null,
      entry?.valorTotal !== undefined && entry?.valorTotal !== null ? Number(entry.valorTotal) : null,
      entry?.barcoNome || null,
      entry?.operador || 'Sistema',
      safeNow,
      entry?.detalhes || null,
      entry?.diferencaLitros !== undefined && entry?.diferencaLitros !== null ? Number(entry.diferencaLitros) : 0,
    ]
  );

  invalidateDbCache();
  return {
    ...entry,
    id,
    dataHora: safeNow.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' ' + safeNow.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }),
    dataHoraIso: safeNow.toISOString(),
  };
}

export async function getFuelMovementsByBrasiliaDate(dataYmd: string): Promise<{
  movements: any[];
  precoMedioLitro: number;
}> {
  const pool = getDbPool();
  if (!pool) {
    const all = await getFuelHistoryFromDb();
    const movements = all
      .filter((h: any) => getBrasiliaDateYMD(h.dataHoraIso || h.dataHora) === dataYmd)
      .reverse();
    return { movements, precoMedioLitro: 10.5 };
  }

  const baseDate = new Date(`${dataYmd}T12:00:00Z`);
  const startWindow = new Date(baseDate.getTime() - 36 * 60 * 60 * 1000);
  const endWindow = new Date(baseDate.getTime() + 36 * 60 * 60 * 1000);

  const [[movRows], [priceRows]]: any = await Promise.all([
    pool.query(
      `SELECT * FROM CombustivelMovimentacoes
       WHERE data_hora >= ? AND data_hora <= ?
       ORDER BY data_hora ASC`,
      [startWindow, endWindow]
    ),
    pool.query(
      `SELECT litros, valor_total FROM CombustivelMovimentacoes
       WHERE tipo IN ('compra_tanque', 'compra_galoes') AND valor_total > 0 AND litros > 0
       ORDER BY data_hora DESC
       LIMIT 5`
    ),
  ]);

  let totalValor = 0;
  let totalLitrosCompra = 0;
  for (const pr of priceRows || []) {
    totalValor += Number(pr.valor_total || 0);
    totalLitrosCompra += Number(pr.litros || 0);
  }
  const precoMedioLitro = totalLitrosCompra > 0
    ? Math.round((totalValor / totalLitrosCompra) * 100) / 100
    : 10.5;

  const movements = (movRows || [])
    .filter((r: any) => getBrasiliaDateYMD(r.data_hora) === dataYmd)
    .map((r: any) => {
      const dateObj = r.data_hora ? new Date(r.data_hora) : new Date();
      const valid = !Number.isNaN(dateObj.getTime());
      return {
        id: r.id,
        tipo: r.tipo,
        litros: Number(r.litros || 0),
        galoes: Number(r.galoes || 0),
        fornecedor: r.fornecedor,
        notaFiscal: r.nota_fiscal,
        valorTotal: r.valor_total ? Number(r.valor_total) : undefined,
        barcoNome: r.barco_nome,
        operador: r.operador,
        dataHora: valid
          ? dateObj.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
          ' ' +
          dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
          : String(r.data_hora || ''),
        dataHoraIso: valid ? dateObj.toISOString() : undefined,
        detalhes: r.detalhes,
        diferencaLitros: r.diferenca_litros !== null && r.diferenca_litros !== undefined ? Number(r.diferenca_litros) : 0,
      };
    });

  return { movements, precoMedioLitro };
}

export async function getFuelSalesCrossCheckByDate(dataYmd: string): Promise<{
  totalLitrosFaturados: number;
  qtdRegistros: number;
  registros: Array<{ id: string; barcoNome: string; litros: number; origem: 'transacao' | 'reserva'; operador?: string }>;
}> {
  const pool = getDbPool();
  if (!pool) {
    return { totalLitrosFaturados: 0, qtdRegistros: 0, registros: [] };
  }

  const [[txRows], [resRows], [boatRows], [pvBoatRows]]: any = await Promise.all([
    pool.query(
      `SELECT id, descricao, embarcacaoId, reservaId, operador, metadata, dataEmissao, dataVencimento, dataPagamento, createdAt, status
       FROM TransacoesFinanceiras
       WHERE (categoria = 'combustivel' OR LOWER(descricao) LIKE '%abastecimento%')
         AND status != 'cancelado'
         AND COALESCE(
           NULLIF(LEFT(COALESCE(dataEmissao, ''), 10), ''),
           NULLIF(LEFT(COALESCE(dataVencimento, ''), 10), ''),
           NULLIF(LEFT(COALESCE(dataPagamento, ''), 10), ''),
           LEFT(COALESCE(createdAt, ''), 10)
         ) = ?`,
      [dataYmd]
    ),
    pool.query(
      `SELECT r.id, r.embarcacaoId, r.abastecimentoLitros, r.abastecimentoOperador, r.data, e.nome AS embarcacaoNome
       FROM Reservas r
       LEFT JOIN Embarcacoes e ON r.embarcacaoId = e.id
       WHERE LEFT(COALESCE(r.data, ''), 10) = ?
         AND CAST(COALESCE(r.abastecimentoLitros, '0') AS DECIMAL(10,2)) > 0`,
      [dataYmd]
    ),
    pool.query(`SELECT id, nome, numero FROM Embarcacoes`),
    pool.query(`SELECT id, nome FROM PasseiosValeEmbarcacoes`).catch(() => [[]]),
  ]);

  const boatMap = new Map<string, string>();
  for (const b of boatRows || []) {
    boatMap.set(String(b.id), b.numero ? `${b.nome} (${b.numero})` : b.nome);
  }
  for (const b of pvBoatRows || []) {
    if (!boatMap.has(String(b.id))) {
      boatMap.set(String(b.id), b.nome ? `${b.nome} (Passeios do Vale)` : String(b.id));
    }
  }

  const registros: Array<{ id: string; barcoNome: string; litros: number; origem: 'transacao' | 'reserva'; operador?: string }> = [];
  const seenReservaIds = new Set<string>();
  const seenBoatIds = new Set<string>();

  for (const tx of txRows || []) {
    let meta: any = tx.metadata;
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch { meta = null; }
    }
    const metaLitros = Number(meta?.litros || meta?.conferencia?.litros || 0);
    let parsedLitros = metaLitros;
    if (!parsedLitros && tx.descricao) {
      const m = String(tx.descricao).match(/:\s*([0-9.,]+)\s*L/i) || String(tx.descricao).match(/([0-9.,]+)\s*L/i);
      if (m) parsedLitros = parseFloat(m[1].replace(',', '.')) || 0;
    }
    if (parsedLitros <= 0) continue;

    if (tx.reservaId) seenReservaIds.add(String(tx.reservaId));
    if (tx.embarcacaoId) seenBoatIds.add(String(tx.embarcacaoId));

    registros.push({
      id: String(tx.id),
      barcoNome: boatMap.get(String(tx.embarcacaoId || '')) || 'Avulso / Externo',
      litros: Math.round(parsedLitros * 100) / 100,
      origem: 'transacao',
      operador: tx.operador || undefined,
    });
  }

  for (const r of resRows || []) {
    const rid = String(r.id);
    const bid = String(r.embarcacaoId || '');
    if (seenReservaIds.has(rid) || (bid && seenBoatIds.has(bid))) continue;
    const litros = Number(r.abastecimentoLitros || 0);
    if (litros <= 0) continue;

    registros.push({
      id: `res_${rid}`,
      barcoNome: r.embarcacaoNome || boatMap.get(bid) || 'Embarcação',
      litros: Math.round(litros * 100) / 100,
      origem: 'reserva',
      operador: r.abastecimentoOperador || undefined,
    });
  }

  const totalLitrosFaturados = Math.round(registros.reduce((acc, x) => acc + x.litros, 0) * 100) / 100;
  return {
    totalLitrosFaturados,
    qtdRegistros: registros.length,
    registros,
  };
}

function mapFuelConferenceRow(r: any) {
  if (!r) return null;
  let diagnosticos: any[] = [];
  if (r.diagnosticosJson) {
    try { diagnosticos = JSON.parse(r.diagnosticosJson); } catch { diagnosticos = []; }
  }
  const toNumOrNull = (v: any) => (v === null || v === undefined ? null : Number(v));

  return {
    id: r.id,
    data: r.data,
    status: r.status || 'aberta',
    classificacao: r.classificacao || 'em_aberto',
    aberturaTanqueLitros: toNumOrNull(r.aberturaTanqueLitros),
    aberturaGaloesCheios: toNumOrNull(r.aberturaGaloesCheios),
    aberturaGalaoParcialLitros: toNumOrNull(r.aberturaGalaoParcialLitros),
    aberturaPierLitros: toNumOrNull(r.aberturaPierLitros),
    aberturaTotalLitros: toNumOrNull(r.aberturaTotalLitros),
    aberturaOperador: r.aberturaOperador || null,
    aberturaHora: r.aberturaHora || null,
    aberturaObservacao: r.aberturaObservacao || null,
    quebraNoturnaTanqueLitros: Number(r.quebraNoturnaTanqueLitros || 0),
    quebraNoturnaPierLitros: Number(r.quebraNoturnaPierLitros || 0),
    quebraNoturnaTotalLitros: Number(r.quebraNoturnaTotalLitros || 0),
    entradasTanqueLitros: Number(r.entradasTanqueLitros || 0),
    entradasGaloesLitros: Number(r.entradasGaloesLitros || 0),
    transferenciasTanquePierLitros: Number(r.transferenciasTanquePierLitros || 0),
    saidasAbastecimentoLitros: Number(r.saidasAbastecimentoLitros || 0),
    estornosLitros: Number(r.estornosLitros || 0),
    saidasLiquidasLitros: Number(r.saidasLiquidasLitros || 0),
    vendasCruzadasLitros: Number(r.vendasCruzadasLitros || 0),
    esperadoTanqueLitros: toNumOrNull(r.esperadoTanqueLitros),
    esperadoPierLitros: toNumOrNull(r.esperadoPierLitros),
    esperadoTotalLitros: toNumOrNull(r.esperadoTotalLitros),
    fechamentoTanqueLitros: toNumOrNull(r.fechamentoTanqueLitros),
    fechamentoGaloesCheios: toNumOrNull(r.fechamentoGaloesCheios),
    fechamentoGalaoParcialLitros: toNumOrNull(r.fechamentoGalaoParcialLitros),
    fechamentoPierLitros: toNumOrNull(r.fechamentoPierLitros),
    fechamentoTotalLitros: toNumOrNull(r.fechamentoTotalLitros),
    fechamentoOperador: r.fechamentoOperador || null,
    fechamentoHora: r.fechamentoHora || null,
    fechamentoObservacao: r.fechamentoObservacao || null,
    diferencaTanqueLitros: Number(r.diferencaTanqueLitros || 0),
    diferencaPierLitros: Number(r.diferencaPierLitros || 0),
    diferencaTotalLitros: Number(r.diferencaTotalLitros || 0),
    perdaLitros: Number(r.perdaLitros || 0),
    sobraLitros: Number(r.sobraLitros || 0),
    percentualDivergencia: Number(r.percentualDivergencia || 0),
    precoMedioLitro: Number(r.precoMedioLitro || 10.5),
    custoEstimadoPerda: Number(r.custoEstimadoPerda || 0),
    localProvavelPerda: r.localProvavelPerda || 'nenhum',
    toleranciaLitros: Number(r.toleranciaLitros || 2),
    diagnosticos,
    updatedAt: r.updatedAt || null,
  };
}

export async function getFuelDailyConferenceByDate(data: string): Promise<any | null> {
  const pool = getDbPool();
  if (!pool) return null;
  await ensureCombustivelConferenciasTable();
  const [rows]: any = await pool.query(
    `SELECT * FROM CombustivelConferenciasDiarias WHERE data = ? LIMIT 1`,
    [data]
  );
  return rows?.length ? mapFuelConferenceRow(rows[0]) : null;
}

export async function getPreviousClosedFuelConference(data: string): Promise<any | null> {
  const pool = getDbPool();
  if (!pool) return null;
  await ensureCombustivelConferenciasTable();
  const [rows]: any = await pool.query(
    `SELECT * FROM CombustivelConferenciasDiarias
     WHERE data < ? AND status = 'fechada' AND fechamentoTotalLitros IS NOT NULL
     ORDER BY data DESC
     LIMIT 1`,
    [data]
  );
  return rows?.length ? mapFuelConferenceRow(rows[0]) : null;
}

export async function upsertFuelDailyConference(conf: any): Promise<any> {
  const pool = getDbPool();
  if (!pool) throw new Error("Banco de dados MySQL está offline.");
  await ensureCombustivelConferenciasTable();

  const id = conf.id || `conf_comb_${conf.data}`;
  const updatedAt = new Date().toISOString();
  const diagJson = conf.diagnosticos ? JSON.stringify(conf.diagnosticos) : null;

  await pool.query(
    `INSERT INTO CombustivelConferenciasDiarias (
      id, data, status, classificacao,
      aberturaTanqueLitros, aberturaGaloesCheios, aberturaGalaoParcialLitros, aberturaPierLitros, aberturaTotalLitros,
      aberturaOperador, aberturaHora, aberturaObservacao,
      quebraNoturnaTanqueLitros, quebraNoturnaPierLitros, quebraNoturnaTotalLitros,
      entradasTanqueLitros, entradasGaloesLitros, transferenciasTanquePierLitros,
      saidasAbastecimentoLitros, estornosLitros, saidasLiquidasLitros, vendasCruzadasLitros,
      esperadoTanqueLitros, esperadoPierLitros, esperadoTotalLitros,
      fechamentoTanqueLitros, fechamentoGaloesCheios, fechamentoGalaoParcialLitros, fechamentoPierLitros, fechamentoTotalLitros,
      fechamentoOperador, fechamentoHora, fechamentoObservacao,
      diferencaTanqueLitros, diferencaPierLitros, diferencaTotalLitros,
      perdaLitros, sobraLitros, percentualDivergencia, precoMedioLitro, custoEstimadoPerda,
      localProvavelPerda, toleranciaLitros, diagnosticosJson, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      status = VALUES(status),
      classificacao = VALUES(classificacao),
      aberturaTanqueLitros = VALUES(aberturaTanqueLitros),
      aberturaGaloesCheios = VALUES(aberturaGaloesCheios),
      aberturaGalaoParcialLitros = VALUES(aberturaGalaoParcialLitros),
      aberturaPierLitros = VALUES(aberturaPierLitros),
      aberturaTotalLitros = VALUES(aberturaTotalLitros),
      aberturaOperador = VALUES(aberturaOperador),
      aberturaHora = VALUES(aberturaHora),
      aberturaObservacao = VALUES(aberturaObservacao),
      quebraNoturnaTanqueLitros = VALUES(quebraNoturnaTanqueLitros),
      quebraNoturnaPierLitros = VALUES(quebraNoturnaPierLitros),
      quebraNoturnaTotalLitros = VALUES(quebraNoturnaTotalLitros),
      entradasTanqueLitros = VALUES(entradasTanqueLitros),
      entradasGaloesLitros = VALUES(entradasGaloesLitros),
      transferenciasTanquePierLitros = VALUES(transferenciasTanquePierLitros),
      saidasAbastecimentoLitros = VALUES(saidasAbastecimentoLitros),
      estornosLitros = VALUES(estornosLitros),
      saidasLiquidasLitros = VALUES(saidasLiquidasLitros),
      vendasCruzadasLitros = VALUES(vendasCruzadasLitros),
      esperadoTanqueLitros = VALUES(esperadoTanqueLitros),
      esperadoPierLitros = VALUES(esperadoPierLitros),
      esperadoTotalLitros = VALUES(esperadoTotalLitros),
      fechamentoTanqueLitros = VALUES(fechamentoTanqueLitros),
      fechamentoGaloesCheios = VALUES(fechamentoGaloesCheios),
      fechamentoGalaoParcialLitros = VALUES(fechamentoGalaoParcialLitros),
      fechamentoPierLitros = VALUES(fechamentoPierLitros),
      fechamentoTotalLitros = VALUES(fechamentoTotalLitros),
      fechamentoOperador = VALUES(fechamentoOperador),
      fechamentoHora = VALUES(fechamentoHora),
      fechamentoObservacao = VALUES(fechamentoObservacao),
      diferencaTanqueLitros = VALUES(diferencaTanqueLitros),
      diferencaPierLitros = VALUES(diferencaPierLitros),
      diferencaTotalLitros = VALUES(diferencaTotalLitros),
      perdaLitros = VALUES(perdaLitros),
      sobraLitros = VALUES(sobraLitros),
      percentualDivergencia = VALUES(percentualDivergencia),
      precoMedioLitro = VALUES(precoMedioLitro),
      custoEstimadoPerda = VALUES(custoEstimadoPerda),
      localProvavelPerda = VALUES(localProvavelPerda),
      toleranciaLitros = VALUES(toleranciaLitros),
      diagnosticosJson = VALUES(diagnosticosJson),
      updatedAt = VALUES(updatedAt)`,
    [
      id,
      conf.data,
      conf.status || 'aberta',
      conf.classificacao || 'em_aberto',
      conf.aberturaTanqueLitros ?? null,
      conf.aberturaGaloesCheios ?? null,
      conf.aberturaGalaoParcialLitros ?? null,
      conf.aberturaPierLitros ?? null,
      conf.aberturaTotalLitros ?? null,
      conf.aberturaOperador || null,
      conf.aberturaHora || null,
      conf.aberturaObservacao || null,
      Number(conf.quebraNoturnaTanqueLitros || 0),
      Number(conf.quebraNoturnaPierLitros || 0),
      Number(conf.quebraNoturnaTotalLitros || 0),
      Number(conf.entradasTanqueLitros || 0),
      Number(conf.entradasGaloesLitros || 0),
      Number(conf.transferenciasTanquePierLitros || 0),
      Number(conf.saidasAbastecimentoLitros || 0),
      Number(conf.estornosLitros || 0),
      Number(conf.saidasLiquidasLitros || 0),
      Number(conf.vendasCruzadasLitros || 0),
      conf.esperadoTanqueLitros ?? null,
      conf.esperadoPierLitros ?? null,
      conf.esperadoTotalLitros ?? null,
      conf.fechamentoTanqueLitros ?? null,
      conf.fechamentoGaloesCheios ?? null,
      conf.fechamentoGalaoParcialLitros ?? null,
      conf.fechamentoPierLitros ?? null,
      conf.fechamentoTotalLitros ?? null,
      conf.fechamentoOperador || null,
      conf.fechamentoHora || null,
      conf.fechamentoObservacao || null,
      Number(conf.diferencaTanqueLitros || 0),
      Number(conf.diferencaPierLitros || 0),
      Number(conf.diferencaTotalLitros || 0),
      Number(conf.perdaLitros || 0),
      Number(conf.sobraLitros || 0),
      Number(conf.percentualDivergencia || 0),
      Number(conf.precoMedioLitro || 10.5),
      Number(conf.custoEstimadoPerda || 0),
      conf.localProvavelPerda || 'nenhum',
      Number(conf.toleranciaLitros || 2),
      diagJson,
      updatedAt,
    ]
  );

  invalidateDbCache();
  return getFuelDailyConferenceByDate(conf.data);
}

export async function listFuelDailyConferences(dataInicio?: string, dataFim?: string): Promise<any[]> {
  const pool = getDbPool();
  if (!pool) return [];
  await ensureCombustivelConferenciasTable();
  const where: string[] = [];
  const params: any[] = [];
  if (dataInicio) {
    where.push("data >= ?");
    params.push(dataInicio);
  }
  if (dataFim) {
    where.push("data <= ?");
    params.push(dataFim);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const [rows]: any = await pool.query(
    `SELECT * FROM CombustivelConferenciasDiarias ${whereSql} ORDER BY data DESC LIMIT 365`,
    params
  );
  return (rows || []).map(mapFuelConferenceRow);
}

// ─────────────────────────────────────────────────────────────
// ──────────── MÓDULO UTV (VEÍCULO DE TRILHA OFF-ROAD) ────────
// ─────────────────────────────────────────────────────────────

// ── Veículos UTV ──

export async function getUtvVeiculos(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query("SELECT * FROM UtvVeiculos ORDER BY nome ASC");
  return (rows as any[]).map(v => ({
    ...v,
    kmAtual: Number(v.kmAtual) || 0,
    horimetroAtual: Number(v.horimetroAtual) || 0,
  }));
}

export async function upsertUtvVeiculo(v: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = v.id || `utv_v_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const agora = new Date().toISOString();

  await currentPool.query(
    `INSERT INTO UtvVeiculos (id, nome, modelo, ano, placa_chassi, kmAtual, horimetroAtual, status, imagemUrl, observacoes, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome),
       modelo = VALUES(modelo),
       ano = VALUES(ano),
       placa_chassi = VALUES(placa_chassi),
       kmAtual = VALUES(kmAtual),
       horimetroAtual = VALUES(horimetroAtual),
       status = VALUES(status),
       imagemUrl = VALUES(imagemUrl),
       observacoes = VALUES(observacoes),
       updatedAt = VALUES(updatedAt)`,
    [
      id,
      v.nome || 'UTV Can-Am Maverick',
      v.modelo || null,
      v.ano ? Number(v.ano) : null,
      v.placa_chassi || null,
      Number(v.kmAtual) || 0,
      Number(v.horimetroAtual) || 0,
      v.status || 'disponivel',
      v.imagemUrl || null,
      v.observacoes || null,
      v.createdAt || agora,
      agora
    ]
  );
}

export async function deleteUtvVeiculo(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM UtvVeiculos WHERE id = ?", [id]);
}

// ── Cotistas UTV ──

export async function getUtvCotistas(ano?: number): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const anoFiltro = ano || new Date().getFullYear();
  const [rows] = await currentPool.query(
    "SELECT * FROM UtvCotistas WHERE anoExercicio = ? ORDER BY cotaNumero ASC, nome ASC",
    [anoFiltro]
  );
  return (rows as any[]).map(c => ({
    ...c,
    limiteDiasAnual: Number(c.limiteDiasAnual) || 30,
    anoExercicio: Number(c.anoExercicio) || anoFiltro,
  }));
}

export async function upsertUtvCotista(c: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = c.id || `utv_c_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const ano = c.anoExercicio ? Number(c.anoExercicio) : new Date().getFullYear();

  await currentPool.query(
    `INSERT INTO UtvCotistas (id, clienteId, nome, cotaNumero, telefone, email, cpf, limiteDiasAnual, anoExercicio, status, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       clienteId = VALUES(clienteId),
       nome = VALUES(nome),
       cotaNumero = VALUES(cotaNumero),
       telefone = VALUES(telefone),
       email = VALUES(email),
       cpf = VALUES(cpf),
       limiteDiasAnual = VALUES(limiteDiasAnual),
       anoExercicio = VALUES(anoExercicio),
       status = VALUES(status)`,
    [
      id,
      c.clienteId || null,
      c.nome,
      c.cotaNumero || 'Cota 01',
      c.telefone || null,
      c.email || null,
      c.cpf || null,
      c.limiteDiasAnual !== undefined ? Number(c.limiteDiasAnual) : 30,
      ano,
      c.status || 'ativo',
      c.createdAt || new Date().toISOString()
    ]
  );
}

export async function deleteUtvCotista(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM UtvCotistas WHERE id = ?", [id]);
}

// ── Usos / Checklists / Reservas UTV ──

export async function getUtvUsos(filters: {
  veiculoId?: string;
  cotistaId?: string;
  dataUso?: string;
  status?: string;
  ano?: number;
} = {}): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  let query = `
    SELECT u.*,
           c.nome AS cotistaNome, c.cotaNumero AS cotistaCota, c.telefone AS cotistaTelefone,
           v.nome AS veiculoNome
    FROM UtvUsos u
    LEFT JOIN UtvCotistas c ON u.cotistaId = c.id
    LEFT JOIN UtvVeiculos v ON u.veiculoId = v.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filters.veiculoId && filters.veiculoId !== 'todos') {
    query += " AND u.veiculoId = ?";
    params.push(filters.veiculoId);
  }
  if (filters.cotistaId && filters.cotistaId !== 'todos') {
    query += " AND u.cotistaId = ?";
    params.push(filters.cotistaId);
  }
  if (filters.dataUso) {
    query += " AND u.dataUso = ?";
    params.push(filters.dataUso);
  }
  if (filters.status && filters.status !== 'todos') {
    query += " AND u.status = ?";
    params.push(filters.status);
  }
  if (filters.ano) {
    query += " AND u.dataUso LIKE ?";
    params.push(`${filters.ano}-%`);
  }

  query += " ORDER BY u.dataUso DESC, u.createdAt DESC";

  const [rows] = await currentPool.query(query, params);
  return (rows as any[]).map(u => ({
    ...u,
    kmInicial: u.kmInicial !== null ? Number(u.kmInicial) : null,
    horimetroInicial: u.horimetroInicial !== null ? Number(u.horimetroInicial) : null,
    kmFinal: u.kmFinal !== null ? Number(u.kmFinal) : null,
    horimetroFinal: u.horimetroFinal !== null ? Number(u.horimetroFinal) : null,
    kmRodado: Number(u.kmRodado) || 0,
    horasUtilizadas: Number(u.horasUtilizadas) || 0,
    tanqueCheioDevolvido: u.tanqueCheioDevolvido === 1 || u.tanqueCheioDevolvido === true,
    fotosSaida: u.fotosSaida ? (typeof u.fotosSaida === 'string' ? JSON.parse(u.fotosSaida) : u.fotosSaida) : [],
    fotosChegada: u.fotosChegada ? (typeof u.fotosChegada === 'string' ? JSON.parse(u.fotosChegada) : u.fotosChegada) : [],
  }));
}

export async function getUtvUsoById(id: string): Promise<any | null> {
  const currentPool = getDbPool();
  if (!currentPool) return null;

  const [rows] = await currentPool.query(
    `SELECT u.*,
            c.nome AS cotistaNome, c.cotaNumero AS cotistaCota, c.telefone AS cotistaTelefone,
            v.nome AS veiculoNome
     FROM UtvUsos u
     LEFT JOIN UtvCotistas c ON u.cotistaId = c.id
     LEFT JOIN UtvVeiculos v ON u.veiculoId = v.id
     WHERE u.id = ?`,
    [id]
  );
  const arr = rows as any[];
  if (arr.length === 0) return null;

  const u = arr[0];
  return {
    ...u,
    kmInicial: u.kmInicial !== null ? Number(u.kmInicial) : null,
    horimetroInicial: u.horimetroInicial !== null ? Number(u.horimetroInicial) : null,
    kmFinal: u.kmFinal !== null ? Number(u.kmFinal) : null,
    horimetroFinal: u.horimetroFinal !== null ? Number(u.horimetroFinal) : null,
    kmRodado: Number(u.kmRodado) || 0,
    horasUtilizadas: Number(u.horasUtilizadas) || 0,
    tanqueCheioDevolvido: u.tanqueCheioDevolvido === 1 || u.tanqueCheioDevolvido === true,
    fotosSaida: u.fotosSaida ? (typeof u.fotosSaida === 'string' ? JSON.parse(u.fotosSaida) : u.fotosSaida) : [],
    fotosChegada: u.fotosChegada ? (typeof u.fotosChegada === 'string' ? JSON.parse(u.fotosChegada) : u.fotosChegada) : [],
  };
}

export async function upsertUtvUso(u: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = u.id || `utv_uso_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const agora = new Date().toISOString();

  // Calcular deltas se houver valores finais e iniciais
  let kmRodado = Number(u.kmRodado) || 0;
  if (u.kmFinal !== undefined && u.kmInicial !== undefined && u.kmFinal !== null && u.kmInicial !== null) {
    kmRodado = Math.max(0, Math.round((Number(u.kmFinal) - Number(u.kmInicial)) * 100) / 100);
  }

  let horasUtilizadas = Number(u.horasUtilizadas) || 0;
  if (u.horimetroFinal !== undefined && u.horimetroInicial !== undefined && u.horimetroFinal !== null && u.horimetroInicial !== null) {
    horasUtilizadas = Math.max(0, Math.round((Number(u.horimetroFinal) - Number(u.horimetroInicial)) * 100) / 100);
  }

  const fotosSaidaStr = Array.isArray(u.fotosSaida) ? JSON.stringify(u.fotosSaida) : (u.fotosSaida || null);
  const fotosChegadaStr = Array.isArray(u.fotosChegada) ? JSON.stringify(u.fotosChegada) : (u.fotosChegada || null);

  await currentPool.query(
    `INSERT INTO UtvUsos (
      id, veiculoId, cotistaId, dataUso, status,
      horaSaida, kmInicial, horimetroInicial, limpezaSaida, tanqueSaida, fotosSaida, observacoesSaida, operadorSaida,
      horaChegada, kmFinal, horimetroFinal, kmRodado, horasUtilizadas, limpezaChegada, tanqueChegada, tanqueCheioDevolvido,
      comprovanteAbastecimentoUrl, avarias, fotosChegada, observacoesChegada, operadorChegada,
      fechadoEm, fechadoPor, canceladoEm, canceladoPor, motivoCancelamento, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      veiculoId = VALUES(veiculoId),
      cotistaId = VALUES(cotistaId),
      dataUso = VALUES(dataUso),
      status = VALUES(status),
      horaSaida = VALUES(horaSaida),
      kmInicial = VALUES(kmInicial),
      horimetroInicial = VALUES(horimetroInicial),
      limpezaSaida = VALUES(limpezaSaida),
      tanqueSaida = VALUES(tanqueSaida),
      fotosSaida = VALUES(fotosSaida),
      observacoesSaida = VALUES(observacoesSaida),
      operadorSaida = VALUES(operadorSaida),
      horaChegada = VALUES(horaChegada),
      kmFinal = VALUES(kmFinal),
      horimetroFinal = VALUES(horimetroFinal),
      kmRodado = VALUES(kmRodado),
      horasUtilizadas = VALUES(horasUtilizadas),
      limpezaChegada = VALUES(limpezaChegada),
      tanqueChegada = VALUES(tanqueChegada),
      tanqueCheioDevolvido = VALUES(tanqueCheioDevolvido),
      comprovanteAbastecimentoUrl = VALUES(comprovanteAbastecimentoUrl),
      avarias = VALUES(avarias),
      fotosChegada = VALUES(fotosChegada),
      observacoesChegada = VALUES(observacoesChegada),
      operadorChegada = VALUES(operadorChegada),
      fechadoEm = VALUES(fechadoEm),
      fechadoPor = VALUES(fechadoPor),
      canceladoEm = VALUES(canceladoEm),
      canceladoPor = VALUES(canceladoPor),
      motivoCancelamento = VALUES(motivoCancelamento)`,
    [
      id,
      u.veiculoId,
      u.cotistaId,
      u.dataUso,
      u.status || 'reservado',
      u.horaSaida || null,
      u.kmInicial !== undefined && u.kmInicial !== null ? Number(u.kmInicial) : null,
      u.horimetroInicial !== undefined && u.horimetroInicial !== null ? Number(u.horimetroInicial) : null,
      u.limpezaSaida || null,
      u.tanqueSaida || 'cheio',
      fotosSaidaStr,
      u.observacoesSaida || null,
      u.operadorSaida || null,
      u.horaChegada || null,
      u.kmFinal !== undefined && u.kmFinal !== null ? Number(u.kmFinal) : null,
      u.horimetroFinal !== undefined && u.horimetroFinal !== null ? Number(u.horimetroFinal) : null,
      kmRodado,
      horasUtilizadas,
      u.limpezaChegada || null,
      u.tanqueChegada || 'cheio',
      u.tanqueCheioDevolvido !== undefined ? (u.tanqueCheioDevolvido ? 1 : 0) : 1,
      u.comprovanteAbastecimentoUrl || null,
      u.avarias || null,
      fotosChegadaStr,
      u.observacoesChegada || null,
      u.operadorChegada || null,
      u.fechadoEm || null,
      u.fechadoPor || null,
      u.canceladoEm || null,
      u.canceladoPor || null,
      u.motivoCancelamento || null,
      u.createdAt || agora
    ]
  );

  // Se o uso foi finalizado como "realizado", atualiza o horímetro e km atuais do veículo
  if (u.status === 'realizado' && u.veiculoId) {
    if (u.kmFinal || u.horimetroFinal) {
      await currentPool.query(
        `UPDATE UtvVeiculos
         SET kmAtual = GREATEST(kmAtual, ?),
             horimetroAtual = GREATEST(horimetroAtual, ?),
             status = 'disponivel',
             updatedAt = ?
         WHERE id = ?`,
        [Number(u.kmFinal) || 0, Number(u.horimetroFinal) || 0, agora, u.veiculoId]
      );
    }
  } else if (u.status === 'em_uso' && u.veiculoId) {
    await currentPool.query(
      `UPDATE UtvVeiculos SET status = 'em_uso', updatedAt = ? WHERE id = ?`,
      [agora, u.veiculoId]
    );
  }
}

/**
 * Exclusão de uso do UTV.
 * REGRA RIGOROSA DE INTEGRIDADE (utv.md):
 * "É terminantemente proibido apagar um uso já realizado.
 * Qualquer correção deve ser feita de forma a preservar o histórico do sistema."
 */
export async function deleteUtvUso(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query("SELECT status FROM UtvUsos WHERE id = ?", [id]);
  const arr = rows as any[];
  if (arr.length === 0) return;

  const status = arr[0].status;
  if (status === 'realizado') {
    throw new Error("É terminantemente proibido apagar um uso já realizado. Regra de integridade do UTV.");
  }

  await currentPool.query("DELETE FROM UtvUsos WHERE id = ?", [id]);
}

// ── Controle Anual (Franquia de 30 Dias & Métricas Acumuladas) ──

export async function getUtvControleAnual(ano?: number): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const anoExercicio = ano || new Date().getFullYear();

  // Buscar todos os cotistas do ano
  const [cotistasRows] = await currentPool.query(
    "SELECT * FROM UtvCotistas WHERE anoExercicio = ? ORDER BY cotaNumero ASC, nome ASC",
    [anoExercicio]
  );
  const cotistas = cotistasRows as any[];

  // Buscar todos os usos do ano
  const [usosRows] = await currentPool.query(
    "SELECT * FROM UtvUsos WHERE dataUso LIKE ?",
    [`${anoExercicio}-%`]
  );
  const usos = usosRows as any[];

  return cotistas.map(cot => {
    const cotistaUsos = usos.filter(u => u.cotistaId === cot.id);

    // Contagem de dias conforme utv.md:
    // Reservas ativas bloqueiam saldo provisoriamente ('reservado', 'em_uso')
    const diasReservados = cotistaUsos.filter(u => u.status === 'reservado' || u.status === 'em_uso').length;
    // Realizado efetiva baixa ('realizado')
    const diasRealizados = cotistaUsos.filter(u => u.status === 'realizado').length;
    // Cancelados não debitam dia da cota anual
    const limiteDias = Number(cot.limiteDiasAnual) || 30;
    const saldoDisponivel = Math.max(0, limiteDias - (diasReservados + diasRealizados));

    // Acúmulo perpétuo de KM e Horas
    let kmTotalAcumulado = 0;
    let horasMotorAcumuladas = 0;
    cotistaUsos.forEach(u => {
      if (u.status === 'realizado') {
        kmTotalAcumulado += Number(u.kmRodado) || 0;
        horasMotorAcumuladas += Number(u.horasUtilizadas) || 0;
      }
    });

    return {
      cotistaId: cot.id,
      clienteId: cot.clienteId,
      nome: cot.nome,
      cotaNumero: cot.cotaNumero,
      telefone: cot.telefone,
      limiteDiasAnual: limiteDias,
      diasReservados,
      diasRealizados,
      saldoDisponivel,
      kmTotalAcumulado: Math.round(kmTotalAcumulado * 100) / 100,
      horasMotorAcumuladas: Math.round(horasMotorAcumuladas * 100) / 100,
      anoExercicio
    };
  });
}

// ── Rateio de Manutenção UTV ──

export async function getUtvManutencoes(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query(
    `SELECT m.*, v.nome AS veiculoNome
     FROM UtvManutencoes m
     LEFT JOIN UtvVeiculos v ON m.veiculoId = v.id
     ORDER BY m.data DESC, m.createdAt DESC`
  );
  return (rows as any[]).map(m => ({
    ...m,
    valorTotal: Number(m.valorTotal) || 0,
    detalhesRateio: m.detalhesRateio ? (typeof m.detalhesRateio === 'string' ? JSON.parse(m.detalhesRateio) : m.detalhesRateio) : []
  }));
}

export async function upsertUtvManutencao(m: any): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const id = m.id || `utv_manut_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const detalhesStr = Array.isArray(m.detalhesRateio) ? JSON.stringify(m.detalhesRateio) : (m.detalhesRateio || null);

  await currentPool.query(
    `INSERT INTO UtvManutencoes (id, veiculoId, data, descricao, valorTotal, criterioRateio, detalhesRateio, registradoPor, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       veiculoId = VALUES(veiculoId),
       data = VALUES(data),
       descricao = VALUES(descricao),
       valorTotal = VALUES(valorTotal),
       criterioRateio = VALUES(criterioRateio),
       detalhesRateio = VALUES(detalhesRateio),
       registradoPor = VALUES(registradoPor)`,
    [
      id,
      m.veiculoId,
      m.data || new Date().toISOString().split('T')[0],
      m.descricao,
      Number(m.valorTotal) || 0,
      m.criterioRateio || 'horas',
      detalhesStr,
      m.registradoPor || null,
      m.createdAt || new Date().toISOString()
    ]
  );
}

export async function deleteUtvManutencao(id: string): Promise<void> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");
  await currentPool.query("DELETE FROM UtvManutencoes WHERE id = ?", [id]);
}

/**
 * Calcula o rateio proporcional de uma despesa de manutenção entre os cotistas
 * Baseado no uso real acumulado (KM ou Horas Decimais)
 */
export async function calcularRateioUtv(params: {
  veiculoId: string;
  valorTotal: number;
  criterioRateio: 'horas' | 'km';
  ano?: number;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const anoExercicio = params.ano || new Date().getFullYear();
  const controle = await getUtvControleAnual(anoExercicio);

  const valorTotal = Number(params.valorTotal) || 0;
  const criterio = params.criterioRateio || 'horas';

  // Obter total geral de uso do critério escolhido
  let totalUsoGeral = 0;
  controle.forEach(c => {
    const uso = criterio === 'km' ? c.kmTotalAcumulado : c.horasMotorAcumuladas;
    totalUsoGeral += uso;
  });

  const totalCotistas = controle.length;

  const detalhes = controle.map(cot => {
    const usoIndividual = criterio === 'km' ? cot.kmTotalAcumulado : cot.horasMotorAcumuladas;
    let percentual = 0;
    let valorRateado = 0;

    if (totalUsoGeral > 0) {
      percentual = (usoIndividual / totalUsoGeral) * 100;
      valorRateado = (valorTotal * percentual) / 100;
    } else if (totalCotistas > 0) {
      // Se ninguém rodou ainda, rateia igualmente
      percentual = 100 / totalCotistas;
      valorRateado = valorTotal / totalCotistas;
    }

    return {
      cotistaId: cot.cotistaId,
      cotistaNome: cot.nome,
      cotaNumero: cot.cotaNumero,
      usoAcumulado: Math.round(usoIndividual * 100) / 100,
      percentual: Math.round(percentual * 100) / 100,
      valorRateado: Math.round(valorRateado * 100) / 100
    };
  });

  return {
    veiculoId: params.veiculoId,
    valorTotal,
    criterioRateio: criterio,
    totalUsoGeral: Math.round(totalUsoGeral * 100) / 100,
    detalhes
  };
}

// ─────────────────────────────────────────────────────────────
// ──────────── MÓDULO COMERCIAL — LANÇAMENTO DE VENDAS ─────────
// ─────────────────────────────────────────────────────────────

function buildDueDateWithFixedDay(baseDateStr: string, monthOffset: number, fixedDay: number): string {
  const parts = baseDateStr.split('-').map(Number);
  const year = parts[0] || new Date().getFullYear();
  const month = (parts[1] || (new Date().getMonth() + 1)) - 1;
  const target = new Date(year, month + monthOffset, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const day = Math.min(Math.max(1, fixedDay || 10), lastDay);
  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatNumberToBRLString(val: number): string {
  const fixed = (Number(val) || 0).toFixed(2).replace('.', ',');
  return fixed.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

function getMonthNameFromDateStr(dateStr?: string | null): string {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length >= 2) {
    const m = parseInt(parts[1], 10);
    if (m >= 1 && m <= 12) return MONTH_NAMES_PT[m - 1];
  }
  return '';
}

export async function getNextCodigoVenda(): Promise<string> {
  const currentPool = getDbPool();
  const year = new Date().getFullYear();
  const prefix = `VND-${year}-`;
  if (!currentPool) {
    return `${prefix}${String(Date.now() % 1000).padStart(3, '0')}`;
  }

  const [rows] = await currentPool.query(
    "SELECT codigoVenda FROM Vendas WHERE codigoVenda LIKE ? ORDER BY codigoVenda DESC LIMIT 1",
    [`${prefix}%`]
  );
  const existing = rows as any[];
  if (existing.length === 0) {
    return `${prefix}001`;
  }
  const lastCode = existing[0].codigoVenda || '';
  const lastNum = parseInt(lastCode.replace(prefix, ''), 10) || 0;
  return `${prefix}${String(lastNum + 1).padStart(3, '0')}`;
}

export async function getAllVendas(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query(`
    SELECT v.*,
           c.nome AS clienteNome, c.cpf AS clienteCpf, c.telefone AS clienteTelefone,
           c.statusContrato AS clienteStatusContrato,
           c.tipoContrato AS clienteTipoContrato,
           c.contratoAquisicaoStatus AS clienteContratoAquisicaoStatus,
           c.contratoAquisicaoArquivoUrl AS clienteContratoAquisicaoArquivoUrl,
           c.contratoAdmStatus AS clienteContratoAdmStatus,
           c.contratoAdmArquivoUrl AS clienteContratoAdmArquivoUrl,
           c.contratos AS clienteContratosRaw,
           e.nome AS embarcacaoNome, e.numero AS embarcacaoNumero, e.modelo AS embarcacaoModelo
    FROM Vendas v
    LEFT JOIN Clientes c ON v.clienteId = c.id
    LEFT JOIN Embarcacoes e ON v.embarcacaoId = e.id
    ORDER BY v.dataVenda DESC, v.createdAt DESC
  `);

  const vendas = rows as any[];
  if (vendas.length === 0) return [];

  // Buscar resumo das transações financeiras vinculadas às vendas
  const [txRows] = await currentPool.query(`
    SELECT id, grupoParcelamentoId, status, valor, dataVencimento, dataPagamento, comprovante
    FROM TransacoesFinanceiras
    WHERE grupoParcelamentoId LIKE 'GRP-VND-%' OR id LIKE 'fin_vnd_%'
  `);
  const txs = txRows as any[];

  const txByGroup = new Map<string, any[]>();
  const txById = new Map<string, any>();
  txs.forEach(t => {
    txById.set(t.id, t);
    if (t.grupoParcelamentoId) {
      if (!txByGroup.has(t.grupoParcelamentoId)) txByGroup.set(t.grupoParcelamentoId, []);
      txByGroup.get(t.grupoParcelamentoId)!.push(t);
    }
  });

  return vendas.map(v => {
    const groupTxs = v.grupoParcelamentoId ? (txByGroup.get(v.grupoParcelamentoId) || []) : [];
    const entradaTx = v.transacaoEntradaId ? txById.get(v.transacaoEntradaId) : null;

    const parcelasPagas = groupTxs.filter(t => t.status === 'pago').length;
    const parcelasVencidas = groupTxs.filter(t => t.status === 'vencido').length;
    let totalRecebidoCota = groupTxs
      .filter(t => t.status === 'pago')
      .reduce((acc, t) => acc + (Number(t.valor) || 0), 0);

    const statusEntradaFinanceiro = entradaTx ? entradaTx.status : (v.entradaPaga ? 'pago' : 'lancado');
    if (statusEntradaFinanceiro === 'pago') {
      totalRecebidoCota += Number(v.valorEntrada) || 0;
    }

    // Avaliar status dos contratos de Aquisição e Administração (incluindo fallback no array JSON contratos)
    let parsedContratos: any[] = [];
    if (v.clienteContratosRaw) {
      try {
        parsedContratos = typeof v.clienteContratosRaw === 'string'
          ? JSON.parse(v.clienteContratosRaw)
          : v.clienteContratosRaw;
      } catch {
        parsedContratos = [];
      }
    }

    let aquisicaoStatus = v.clienteContratoAquisicaoStatus || 'sem_contrato';
    let admStatus = v.clienteContratoAdmStatus || 'sem_contrato';

    if (Array.isArray(parsedContratos) && parsedContratos.length > 0) {
      const hasAqAssinado = parsedContratos.some(ct => ct.tipo === 'aquisicao' && ct.status === 'assinado');
      const hasAdmAssinado = parsedContratos.some(ct => ct.tipo === 'adm' && ct.status === 'assinado');
      if (hasAqAssinado) aquisicaoStatus = 'assinado';
      if (hasAdmAssinado) admStatus = 'assinado';
    }

    if (v.clienteStatusContrato === 'assinado') {
      if (v.clienteTipoContrato === 'ambos') {
        aquisicaoStatus = 'assinado';
        admStatus = 'assinado';
      } else if (v.clienteTipoContrato === 'aquisicao' && aquisicaoStatus === 'sem_contrato') {
        aquisicaoStatus = 'assinado';
      } else if (v.clienteTipoContrato === 'adm' && admStatus === 'sem_contrato') {
        admStatus = 'assinado';
      }
    }

    const { clienteContratosRaw, ...restVenda } = v;

    return {
      ...restVenda,
      embarcacaoNome: v.embarcacaoNome
        ? `${v.embarcacaoNumero ? `M${String(v.embarcacaoNumero).replace(/^M/i, '')} - ` : ''}${v.embarcacaoNome}`
        : 'Embarcação',
      valorTotal: Number(v.valorTotal) || 0,
      valorEntrada: Number(v.valorEntrada) || 0,
      entradaPaga: v.entradaPaga === 1 || v.entradaPaga === true || statusEntradaFinanceiro === 'pago',
      comprovanteEntrada: (entradaTx && entradaTx.comprovante) ? entradaTx.comprovante : (v.comprovanteEntrada || null),
      valorRemanescente: Number(v.valorRemanescente) || 0,
      numParcelas: Number(v.numParcelas) || 0,
      valorParcela: Number(v.valorParcela) || 0,
      diaVencimento: Number(v.diaVencimento) || 10,
      gerouTaxaAdm: v.gerouTaxaAdm === 1 || v.gerouTaxaAdm === true,
      valorTaxaAdm: Number(v.valorTaxaAdm) || 0,
      mesesTaxaAdm: Number(v.mesesTaxaAdm) || 0,
      diaVencimentoTaxaAdm: Number(v.diaVencimentoTaxaAdm) || 10,
      parcelasPagas,
      parcelasVencidas,
      totalRecebidoCota: Math.round(totalRecebidoCota * 100) / 100,
      statusEntradaFinanceiro,
      clienteStatusContrato: v.clienteStatusContrato || 'sem_contrato',
      clienteTipoContrato: v.clienteTipoContrato || 'aquisicao',
      clienteContratoAquisicaoStatus: aquisicaoStatus,
      clienteContratoAquisicaoArquivoUrl: v.clienteContratoAquisicaoArquivoUrl || null,
      clienteContratoAdmStatus: admStatus,
      clienteContratoAdmArquivoUrl: v.clienteContratoAdmArquivoUrl || null,
      comissaoLiberadaManual: v.comissaoLiberadaManual === 1 || v.comissaoLiberadaManual === true,
      dataConclusaoProcesso: v.dataConclusaoProcesso || null
    };
  });
}

export async function createVendaCompleta(payload: any): Promise<any> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  // Ler configurações padrão definidas pelo Administrador
  const vendaPadraoEmpresa = (await getConfigValue('venda_padrao_empresa')) || 'Mexicano';
  const vendaPadraoPlanoContasId = (await getConfigValue('venda_padrao_plano_contas_id')) || null;
  const vendaPadraoCentroCustoId = (await getConfigValue('venda_padrao_centro_custo_id')) || null;
  const vendaPadraoContaBancariaId = (await getConfigValue('venda_padrao_conta_bancaria_id')) || null;
  const vendaPadraoCategoria = (await getConfigValue('venda_padrao_categoria')) || 'Venda de Cota';

  const taxaAdmPadraoEmpresa = (await getConfigValue('taxa_adm_padrao_empresa')) || 'Vale Administradora';
  const taxaAdmPadraoPlanoContasId = (await getConfigValue('taxa_adm_padrao_plano_contas_id')) || null;
  const taxaAdmPadraoCentroCustoId = (await getConfigValue('taxa_adm_padrao_centro_custo_id')) || null;
  const taxaAdmPadraoContaBancariaId = (await getConfigValue('taxa_adm_padrao_conta_bancaria_id')) || null;
  const taxaAdmPadraoCategoria = (await getConfigValue('taxa_adm_padrao_categoria')) || 'Taxa de Administração';

  const codigoVenda = payload.codigoVenda || (await getNextCodigoVenda());
  const connection = await currentPool.getConnection();

  try {
    await connection.beginTransaction();

    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];
    const ts = Date.now();
    const vendaId = payload.id || `vnd_${ts}_${Math.random().toString(36).substring(2, 6)}`;
    const dataVenda = payload.dataVenda || todayStr;
    const clienteId = payload.clienteId;
    const embarcacaoId = payload.embarcacaoId;
    const rawCotaMatch = String(payload.cota || 'C1').trim().toUpperCase().match(/(?:COTA|C)?[\s\-_]*0*(\d+)/i);
    const cota = rawCotaMatch ? `C${parseInt(rawCotaMatch[1], 10)}` : 'C1';

    if (!clienteId || !embarcacaoId) {
      throw new Error("Cliente e Embarcação são obrigatórios para lançar uma venda.");
    }

    // Buscar dados atuais do Cliente e da Embarcação
    const [cliRows] = await connection.query("SELECT * FROM Clientes WHERE id = ?", [clienteId]);
    const clientRow = (cliRows as any[])[0];
    if (!clientRow) throw new Error("Cliente não encontrado no banco de dados.");

    const [boatRows] = await connection.query("SELECT * FROM Embarcacoes WHERE id = ?", [embarcacaoId]);
    const boatRow = (boatRows as any[])[0];
    if (!boatRow) throw new Error("Embarcação não encontrada no banco de dados.");

    const totalCotasBoat =
      Number(boatRow.totalCotas) > 0
        ? Number(boatRow.totalCotas)
        : (boatRow.nome === 'M55' || boatRow.id === 'boat_M55' ? 8 : 4);
    const cotaNum = parseInt(cota.replace(/\D/g, ''), 10) || 0;
    if (cotaNum < 1 || cotaNum > totalCotasBoat) {
      throw createValidationError(`A cota ${cota} é inválida para a embarcação ${boatRow.nome} (limite: C1 a C${totalCotasBoat}).`);
    }

    // Validar exclusividade da cota e capacidade real (ignorando estoque El Mexicano)
    const [activeCliRows] = await connection.query(
      "SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes WHERE (status IS NULL OR status != 'inativo') AND id != ?",
      [MEXICANO_INTERNAL_CLIENT_ID]
    );
    let realActiveEntriesCount = 0;
    for (const cliItem of activeCliRows as any[]) {
      let itemEbs: any[] = [];
      if (cliItem.embarcacoes) {
        try {
          itemEbs = typeof cliItem.embarcacoes === 'string' ? JSON.parse(cliItem.embarcacoes) : cliItem.embarcacoes;
          if (!Array.isArray(itemEbs)) itemEbs = [];
        } catch {
          itemEbs = [];
        }
      }
      const matchingEbs = itemEbs.filter((eb: any) => eb && eb.embarcacaoId === embarcacaoId);
      if (matchingEbs.length > 0) {
        realActiveEntriesCount += matchingEbs.length;
        if (cliItem.id !== clienteId) {
          const hasSameCotaInList = matchingEbs.some((eb: any) => parseExplicitCota(eb?.cota) === cota);
          if (hasSameCotaInList) {
            throw createValidationError(`A cota ${cota} já pertence ao titular ${cliItem.nome} nesta embarcação.`);
          }
        }
      } else if (cliItem.embarcacaoId === embarcacaoId) {
        realActiveEntriesCount++;
        if (cliItem.id !== clienteId && parseExplicitCota(cliItem.cota) === cota) {
          throw createValidationError(`A cota ${cota} já pertence ao titular ${cliItem.nome} nesta embarcação.`);
        }
      }
    }

    if (realActiveEntriesCount >= totalCotasBoat) {
      throw createValidationError(
        `Capacidade esgotada: a embarcação ${boatRow.nome} já possui ${realActiveEntriesCount}/${totalCotasBoat} cotas ocupadas.`
      );
    }

    const boatLabel = boatRow.numero
      ? `M${String(boatRow.numero).replace(/^M/i, '')} - ${boatRow.nome}`
      : boatRow.nome;

    const valorTotal = Number(payload.valorTotal) || 0;
    const valorEntrada = Number(payload.valorEntrada) || 0;
    const dataVencimentoEntrada = payload.dataVencimentoEntrada || payload.dataEntrada || dataVenda;
    const formaPagamentoEntrada = payload.formaPagamentoEntrada || payload.formaPagamento || 'PIX / Transferência';
    const entradaPaga = Boolean(payload.entradaPaga);
    const comprovanteEntrada = payload.comprovanteEntrada || null;

    const numParcelas = Math.max(0, Number(payload.numParcelas) || 0);
    const valorRemanescente = payload.valorRemanescente !== undefined
      ? Number(payload.valorRemanescente)
      : Math.max(0, Math.round((valorTotal - valorEntrada) * 100) / 100);
    const valorParcela = payload.valorParcela !== undefined && Number(payload.valorParcela) > 0
      ? Number(payload.valorParcela)
      : (numParcelas > 0 ? Math.round((valorRemanescente / numParcelas) * 100) / 100 : 0);
    const diaVencimento = Number(payload.diaVencimento) || 10;
    const dataPrimeiraParcela = payload.dataPrimeiraParcela || payload.primeiroVencimento || buildDueDateWithFixedDay(dataVenda, 1, diaVencimento);
    const formaPagamentoParcelas = payload.formaPagamentoParcelas || payload.formaPagamento || 'Boleto / PIX';

    const gerouTaxaAdm = Boolean(payload.gerouTaxaAdm !== undefined ? payload.gerouTaxaAdm : payload.gerarTaxaAdm);
    const valorTaxaAdm = Number(payload.valorTaxaAdm) || 0;
    const mesesTaxaAdm = Math.max(0, Number(payload.mesesTaxaAdm) || 12);
    const diaVencimentoTaxaAdm = Number(payload.diaVencimentoTaxaAdm) || diaVencimento;
    const dataPrimeiraTaxaAdm = payload.dataPrimeiraTaxaAdm || payload.primeiroVencimentoTaxaAdm || dataPrimeiraParcela;

    const empresaVenda = payload.empresa || vendaPadraoEmpresa;
    const planoContasIdVenda = payload.planoContasId || vendaPadraoPlanoContasId;
    const centroCustoIdVenda = payload.centroCustoId || vendaPadraoCentroCustoId;
    const contaBancariaIdVenda = payload.contaBancariaId || vendaPadraoContaBancariaId;
    const categoriaVenda = payload.categoria || vendaPadraoCategoria;

    const grupoParcelamentoId = `GRP-VND-${ts}`;
    const grupoTaxaAdmId = gerouTaxaAdm && valorTaxaAdm > 0 && mesesTaxaAdm > 0 ? `GRP-ADM-${ts}` : null;
    const transacaoEntradaId = valorEntrada > 0 ? `fin_vnd_ent_${ts}` : null;

    // 1. Inserir registro na tabela Vendas
    await connection.query(
      `INSERT INTO Vendas (
        id, codigoVenda, dataVenda, vendedorNome, clienteId, embarcacaoId, cota,
        valorTotal, valorEntrada, dataVencimentoEntrada, formaPagamentoEntrada, entradaPaga, comprovanteEntrada,
        valorRemanescente, numParcelas, valorParcela, diaVencimento, dataPrimeiraParcela, formaPagamentoParcelas,
        gerouTaxaAdm, valorTaxaAdm, mesesTaxaAdm, diaVencimentoTaxaAdm, dataPrimeiraTaxaAdm,
        grupoParcelamentoId, grupoTaxaAdmId, transacaoEntradaId,
        empresa, planoContasId, centroCustoId, contaBancariaId, observacoes, status, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        vendaId, codigoVenda, dataVenda, payload.vendedorNome || 'Comercial',
        clienteId, embarcacaoId, cota,
        valorTotal, valorEntrada, dataVencimentoEntrada, formaPagamentoEntrada, entradaPaga ? 1 : 0, comprovanteEntrada,
        valorRemanescente, numParcelas, valorParcela, diaVencimento, dataPrimeiraParcela, formaPagamentoParcelas,
        gerouTaxaAdm ? 1 : 0, valorTaxaAdm, mesesTaxaAdm, diaVencimentoTaxaAdm, dataPrimeiraTaxaAdm,
        grupoParcelamentoId, grupoTaxaAdmId, transacaoEntradaId,
        empresaVenda, planoContasIdVenda, centroCustoIdVenda, contaBancariaIdVenda,
        payload.observacoes || null, 'ativa', nowIso
      ]
    );

    // 2. Criar transação financeira da ENTRADA (se houver valor de entrada > 0)
    if (valorEntrada > 0 && transacaoEntradaId) {
      const statusEntrada = entradaPaga
        ? 'pago'
        : (dataVencimentoEntrada < todayStr ? 'vencido' : 'lancado');
      const dataPagtoEntrada = entradaPaga ? (dataVencimentoEntrada || todayStr) : null;

      await upsertTransacao({
        id: transacaoEntradaId,
        tipo: 'receita',
        categoria: categoriaVenda,
        valor: valorEntrada,
        dataVencimento: dataVencimentoEntrada,
        dataPagamento: dataPagtoEntrada,
        status: statusEntrada,
        descricao: getMonthNameFromDateStr(dataVencimentoEntrada)
          ? `Entrada - ${getMonthNameFromDateStr(dataVencimentoEntrada)}`
          : 'Entrada',
        clienteId,
        embarcacaoId,
        comprovante: comprovanteEntrada,
        createdAt: nowIso,
        metodoPagamento: formaPagamentoEntrada,
        operador: payload.vendedorNome || 'Comercial',
        metadata: {
          vendaId,
          codigoVenda,
          tipoLancamentoVenda: 'entrada_cota',
          cota
        },
        empresa: empresaVenda,
        contaBancariaId: contaBancariaIdVenda,
        planoContasId: planoContasIdVenda,
        centroCustoId: centroCustoIdVenda,
        grupoParcelamentoId: null,
        numeroParcela: 1,
        totalParcelas: 1
      }, connection);
    }

    // 3. Criar transações financeiras das PARCELAS DA COTA
    if (numParcelas > 0 && valorParcela > 0) {
      for (let i = 0; i < numParcelas; i++) {
        const venc = i === 0
          ? dataPrimeiraParcela
          : buildDueDateWithFixedDay(dataPrimeiraParcela, i, diaVencimento);
        const statusParc = venc < todayStr ? 'vencido' : 'lancado';
        const mesParc = getMonthNameFromDateStr(venc);
        const descParc = mesParc ? `Parcela de Cota - ${mesParc}` : `Parcela de Cota`;

        await upsertTransacao({
          id: `fin_vnd_parc_${ts}_${i + 1}`,
          tipo: 'receita',
          categoria: categoriaVenda,
          valor: valorParcela,
          dataVencimento: venc,
          dataPagamento: null,
          status: statusParc,
          descricao: descParc,
          clienteId,
          embarcacaoId,
          comprovante: null,
          createdAt: nowIso,
          metodoPagamento: formaPagamentoParcelas,
          operador: payload.vendedorNome || 'Comercial',
          metadata: {
            vendaId,
            codigoVenda,
            tipoLancamentoVenda: 'parcela_cota',
            cota,
            numeroParcela: i + 1,
            totalParcelas: numParcelas
          },
          empresa: empresaVenda,
          contaBancariaId: contaBancariaIdVenda,
          planoContasId: planoContasIdVenda,
          centroCustoId: centroCustoIdVenda,
          grupoParcelamentoId,
          numeroParcela: i + 1,
          totalParcelas: numParcelas
        }, connection);
      }
    }

    // 4. Criar transações financeiras da TAXA DE ADMINISTRAÇÃO (se selecionada)
    if (gerouTaxaAdm && valorTaxaAdm > 0 && mesesTaxaAdm > 0 && grupoTaxaAdmId) {
      for (let i = 0; i < mesesTaxaAdm; i++) {
        const vencAdm = i === 0
          ? dataPrimeiraTaxaAdm
          : buildDueDateWithFixedDay(dataPrimeiraTaxaAdm, i, diaVencimentoTaxaAdm);
        const statusAdm = vencAdm < todayStr ? 'vencido' : 'lancado';
        const mesAdm = getMonthNameFromDateStr(vencAdm);
        const descAdm = mesAdm ? `Taxa de Administração - ${mesAdm}` : `Taxa de Administração`;

        await upsertTransacao({
          id: `fin_vnd_adm_${ts}_${i + 1}`,
          tipo: 'receita',
          categoria: taxaAdmPadraoCategoria,
          valor: valorTaxaAdm,
          dataVencimento: vencAdm,
          dataPagamento: null,
          status: statusAdm,
          descricao: descAdm,
          clienteId,
          embarcacaoId,
          comprovante: null,
          createdAt: nowIso,
          metodoPagamento: 'Boleto / PIX',
          operador: payload.vendedorNome || 'Comercial',
          metadata: {
            vendaId,
            codigoVenda,
            tipoLancamentoVenda: 'taxa_administracao',
            cota,
            numeroParcela: i + 1,
            totalParcelas: mesesTaxaAdm
          },
          empresa: taxaAdmPadraoEmpresa,
          contaBancariaId: taxaAdmPadraoContaBancariaId,
          planoContasId: taxaAdmPadraoPlanoContasId,
          centroCustoId: taxaAdmPadraoCentroCustoId,
          grupoParcelamentoId: grupoTaxaAdmId,
          numeroParcela: i + 1,
          totalParcelas: mesesTaxaAdm
        }, connection);
      }
    }

    // 5. Vincular automaticamente o Cliente à Embarcação e Cota + Atualizar contratoValores
    let clientEmbarcacoes: any[] = [];
    if (clientRow.embarcacoes) {
      try {
        clientEmbarcacoes = typeof clientRow.embarcacoes === 'string'
          ? JSON.parse(clientRow.embarcacoes)
          : clientRow.embarcacoes;
        if (!Array.isArray(clientEmbarcacoes)) clientEmbarcacoes = [];
      } catch {
        clientEmbarcacoes = [];
      }
    } else if (clientRow.embarcacaoId) {
      const m = String(clientRow.cota || 'C1').trim().toUpperCase().match(/(?:COTA|C)?[\s\-_]*0*(\d+)/i);
      clientEmbarcacoes = [{ embarcacaoId: clientRow.embarcacaoId, cota: m ? `C${parseInt(m[1], 10)}` : 'C1' }];
    }

    // Normalizar cotas já existentes no array do cliente e permitir múltiplas cotas no mesmo barco (ex: C1 e C2)
    clientEmbarcacoes = clientEmbarcacoes.map((eb: any, idx: number) => {
      const m = String(eb?.cota || '').trim().toUpperCase().match(/(?:COTA|C)?[\s\-_]*0*(\d+)/i);
      return {
        ...eb,
        cota: m && !String(eb?.cota || '').includes('/') ? `C${parseInt(m[1], 10)}` : `C${idx + 1}`
      };
    });

    const alreadyHasBoatCota = clientEmbarcacoes.some(
      (eb: any) => eb.embarcacaoId === embarcacaoId && eb.cota === cota
    );
    if (!alreadyHasBoatCota) {
      clientEmbarcacoes.push({ embarcacaoId, cota });
    }

    let currentContratoValores: any = {};
    if (clientRow.contratoValores) {
      try {
        currentContratoValores = typeof clientRow.contratoValores === 'string'
          ? JSON.parse(clientRow.contratoValores)
          : clientRow.contratoValores;
      } catch {
        currentContratoValores = {};
      }
    }

    const updatedContratoValores = {
      ...currentContratoValores,
      valorTotal: formatNumberToBRLString(valorTotal),
      valorEntrada: formatNumberToBRLString(valorEntrada),
      valorRemanescente: formatNumberToBRLString(valorRemanescente),
      numParcelas: String(numParcelas),
      valorParcela: formatNumberToBRLString(valorParcela),
      formaPagamento: formaPagamentoParcelas,
      diaVencimento: String(diaVencimento),
      ...(gerouTaxaAdm && valorTaxaAdm > 0 ? { taxaMensalAdm: formatNumberToBRLString(valorTaxaAdm) } : {})
    };

    const nextStatusContrato = (!clientRow.statusContrato || clientRow.statusContrato === 'sem_contrato')
      ? 'pendente'
      : clientRow.statusContrato;
    const nextAquisicaoStatus = (!clientRow.contratoAquisicaoStatus || clientRow.contratoAquisicaoStatus === 'sem_contrato')
      ? 'pendente'
      : clientRow.contratoAquisicaoStatus;

    await connection.query(
      `UPDATE Clientes
       SET embarcacaoId = ?,
           cota = ?,
           embarcacoes = ?,
           contratoValores = ?,
           statusContrato = ?,
           contratoAquisicaoStatus = ?,
           contratoDataEmissao = COALESCE(contratoDataEmissao, ?)
       WHERE id = ?`,
      [
        embarcacaoId,
        cota,
        JSON.stringify(clientEmbarcacoes),
        JSON.stringify(updatedContratoValores),
        nextStatusContrato,
        nextAquisicaoStatus,
        dataVenda,
        clienteId
      ]
    );

    // Garantir associação multi-empresa do cliente
    await connection.query(
      "INSERT IGNORE INTO ClienteEmpresas (clienteId, empresa) VALUES (?, 'VALE'), (?, 'MEXICANO')",
      [clienteId, clienteId]
    );

    // 6. Adicionar Cliente aos donos da Embarcação
    let boatDonos: string[] = [];
    if (boatRow.donos) {
      try {
        boatDonos = typeof boatRow.donos === 'string' ? JSON.parse(boatRow.donos) : boatRow.donos;
        if (!Array.isArray(boatDonos)) boatDonos = [];
      } catch {
        boatDonos = [];
      }
    }
    if (!boatDonos.includes(clienteId)) {
      boatDonos.push(clienteId);
      await connection.query(
        "UPDATE Embarcacoes SET donos = ? WHERE id = ?",
        [JSON.stringify(boatDonos), embarcacaoId]
      );
    }

    // Sincronizar cotas em estoque do El Mexicano (subtraindo a cota adquirida)
    await reconcileBoatCotasWithMexicano(connection, embarcacaoId);

    await connection.commit();

    // Atualizar statusFinanceiro do cliente após commit
    await syncClientFinancialStatus(clienteId);
    invalidateDbCache();

    return {
      success: true,
      vendaId,
      codigoVenda,
      grupoParcelamentoId,
      grupoTaxaAdmId,
      transacaoEntradaId,
      totalLancamentosGerados: (valorEntrada > 0 ? 1 : 0) + numParcelas + (gerouTaxaAdm ? mesesTaxaAdm : 0)
    };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

export async function cancelarVenda(id: string): Promise<void> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query("SELECT * FROM Vendas WHERE id = ?", [id]);
  const venda = (rows as any[])[0];
  if (!venda) throw new Error("Venda não encontrada.");

  // Excluir lançamentos financeiros que ainda não foram pagos (ou todos vinculados caso solicitado)
  if (venda.grupoParcelamentoId) {
    await currentPool.query(
      "DELETE FROM TransacoesFinanceiras WHERE grupoParcelamentoId = ? AND status != 'pago'",
      [venda.grupoParcelamentoId]
    );
  }
  if (venda.grupoTaxaAdmId) {
    await currentPool.query(
      "DELETE FROM TransacoesFinanceiras WHERE grupoParcelamentoId = ? AND status != 'pago'",
      [venda.grupoTaxaAdmId]
    );
  }
  if (venda.transacaoEntradaId) {
    await currentPool.query(
      "DELETE FROM TransacoesFinanceiras WHERE id = ? AND status != 'pago'",
      [venda.transacaoEntradaId]
    );
  }

  await currentPool.query("UPDATE Vendas SET status = 'cancelada' WHERE id = ?", [id]);

  if (venda.clienteId) {
    await syncClientFinancialStatus(venda.clienteId);
  }
  invalidateDbCache();
}

// ─────────────────────────────────────────────────────────────
// ────── MÓDULO COMERCIAL — MOTOR DE COMISSÕES E BÔNUS ─────────
// ─────────────────────────────────────────────────────────────

const COMISSOES_CONFIG_KEY = 'comercial_motor_comissoes_config';

export function getDefaultMotorComissoesConfig() {
  return {
    salarioBase: 1621.00,
    valeRefeicao: 250.00,
    diaCorteQuinzena1: 15,
    metaSemanalCotas: 4,
    semanasNoMesModo: 'auto' as 'auto' | '4' | '5',
    regraSuperavitSemanal: true,
    faixasComissao: [
      { id: 'fx_1', minCotas: 0, maxCotas: 4, valorPorCota: 0, descricao: 'Faixa Inicial (0 a 4 cotas)' },
      { id: 'fx_2', minCotas: 5, maxCotas: 8, valorPorCota: 100, descricao: 'Faixa Bronze (5 a 8 cotas)' },
      { id: 'fx_3', minCotas: 9, maxCotas: 12, valorPorCota: 150, descricao: 'Faixa Prata (9 a 12 cotas)' },
      { id: 'fx_4', minCotas: 13, maxCotas: null, valorPorCota: 200, descricao: 'Faixa Ouro (13+ cotas)' }
    ],
    bonusSemanalProgressivo: [100, 200, 300, 400, 500],
    faixasBonusMensal: [
      { id: 'bm_1', minCotas: 16, maxCotas: 20, valorBonus: 300, descricao: 'Volume 16 a 20 cotas' },
      { id: 'bm_2', minCotas: 21, maxCotas: 24, valorBonus: 1000, descricao: 'Volume 21 a 24 cotas' },
      { id: 'bm_3', minCotas: 25, maxCotas: null, valorBonus: 2000, descricao: 'Volume 25+ cotas' }
    ],
    requisitosVendaConcluida: {
      exigirEntradaPaga: true,
      exigirComprovanteEntrada: true,
      exigirContratoAquisicaoAssinado: true,
      exigirContratoAdmAssinado: true
    },
    equipeComercial: [
      { id: 'vend_1', nome: 'Consultor Comercial 01', cargo: 'Vendedor Comercial', ativo: true, salarioBaseCustom: null, vrCustom: null },
      { id: 'vend_2', nome: 'Consultor Comercial 02', cargo: 'Vendedor Comercial', ativo: true, salarioBaseCustom: null, vrCustom: null }
    ]
  };
}

export async function getMotorComissoesConfig(): Promise<any> {
  const defaults = getDefaultMotorComissoesConfig();
  try {
    const raw = await getConfigValue(COMISSOES_CONFIG_KEY);
    if (!raw) {
      // Se ainda não existir configuração salva, tentar popular equipe comercial a partir de Funcionarios do setor comercial
      const currentPool = getDbPool();
      if (currentPool) {
        const [funcRows] = await currentPool.query(
          "SELECT id, nome, cargo, setor FROM Funcionarios WHERE LOWER(setor) LIKE '%comercial%' OR LOWER(cargo) LIKE '%vendedor%' OR LOWER(cargo) LIKE '%comercial%'"
        );
        const funcs = funcRows as any[];
        if (funcs.length > 0) {
          defaults.equipeComercial = funcs.map(f => ({
            id: f.id,
            nome: f.nome,
            cargo: f.cargo || 'Vendedor Comercial',
            ativo: true,
            salarioBaseCustom: null,
            vrCustom: null
          }));
        }
      }
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      requisitosVendaConcluida: {
        ...defaults.requisitosVendaConcluida,
        ...(parsed.requisitosVendaConcluida || {})
      },
      faixasComissao: Array.isArray(parsed.faixasComissao) && parsed.faixasComissao.length > 0
        ? parsed.faixasComissao
        : defaults.faixasComissao,
      bonusSemanalProgressivo: Array.isArray(parsed.bonusSemanalProgressivo) && parsed.bonusSemanalProgressivo.length > 0
        ? parsed.bonusSemanalProgressivo
        : defaults.bonusSemanalProgressivo,
      faixasBonusMensal: Array.isArray(parsed.faixasBonusMensal)
        ? parsed.faixasBonusMensal
        : defaults.faixasBonusMensal,
      equipeComercial: Array.isArray(parsed.equipeComercial) && parsed.equipeComercial.length > 0
        ? parsed.equipeComercial
        : defaults.equipeComercial
    };
  } catch (err) {
    console.error("[getMotorComissoesConfig Error]:", err);
    return defaults;
  }
}

export async function saveMotorComissoesConfig(config: any): Promise<any> {
  const current = await getMotorComissoesConfig();
  const merged = {
    ...current,
    ...config,
    salarioBase: Number(config.salarioBase ?? current.salarioBase) || 0,
    valeRefeicao: Number(config.valeRefeicao ?? current.valeRefeicao) || 0,
    diaCorteQuinzena1: Math.min(28, Math.max(1, Number(config.diaCorteQuinzena1 ?? current.diaCorteQuinzena1) || 15)),
    metaSemanalCotas: Math.max(1, Number(config.metaSemanalCotas ?? current.metaSemanalCotas) || 4),
    semanasNoMesModo: config.semanasNoMesModo || current.semanasNoMesModo || 'auto',
    regraSuperavitSemanal: config.regraSuperavitSemanal !== undefined ? Boolean(config.regraSuperavitSemanal) : current.regraSuperavitSemanal,
    requisitosVendaConcluida: {
      ...current.requisitosVendaConcluida,
      ...(config.requisitosVendaConcluida || {})
    },
    faixasComissao: Array.isArray(config.faixasComissao) ? config.faixasComissao : current.faixasComissao,
    bonusSemanalProgressivo: Array.isArray(config.bonusSemanalProgressivo) ? config.bonusSemanalProgressivo.map(Number) : current.bonusSemanalProgressivo,
    faixasBonusMensal: Array.isArray(config.faixasBonusMensal) ? config.faixasBonusMensal : current.faixasBonusMensal,
    equipeComercial: Array.isArray(config.equipeComercial) ? config.equipeComercial : current.equipeComercial
  };

  await setConfigValue(COMISSOES_CONFIG_KEY, JSON.stringify(merged));
  return merged;
}

export async function getComissoesFechamentos(competencia?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  let query = "SELECT * FROM ComissoesFechamentos";
  const params: any[] = [];
  if (competencia) {
    query += " WHERE competencia = ?";
    params.push(competencia);
  }
  query += " ORDER BY competencia DESC, quinzena ASC";

  const [rows] = await currentPool.query(query, params);
  return (rows as any[]).map(r => ({
    ...r,
    quinzena: Number(r.quinzena) as 1 | 2,
    cotasTotalPeriodo: Number(r.cotasTotalPeriodo) || 0,
    cotasNovasQuinzena: Number(r.cotasNovasQuinzena) || 0,
    valorUnitarioFaixa: Number(r.valorUnitarioFaixa) || 0,
    comissaoBasePorVendedor: Number(r.comissaoBasePorVendedor) || 0,
    ajusteRetroativoPorVendedor: Number(r.ajusteRetroativoPorVendedor) || 0,
    bonusSemanalPorVendedor: Number(r.bonusSemanalPorVendedor) || 0,
    bonusMensalPorVendedor: Number(r.bonusMensalPorVendedor) || 0,
    totalVariavelPorVendedor: Number(r.totalVariavelPorVendedor) || 0,
    salarioFixoReferencia: Number(r.salarioFixoReferencia) || 1621,
    valeRefeicaoReferencia: Number(r.valeRefeicaoReferencia) || 250,
    qtdVendedoresAtivos: Number(r.qtdVendedoresAtivos) || 1,
    totalFolhaVariavelEquipe: Number(r.totalFolhaVariavelEquipe) || 0
  }));
}

export async function upsertComissaoFechamento(payload: any): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const competencia = String(payload.competencia || '').trim();
  const quinzena = Number(payload.quinzena) === 2 ? 2 : 1;
  if (!/^\d{4}-\d{2}$/.test(competencia)) {
    throw new Error("Competência inválida. Use o formato YYYY-MM.");
  }

  const nowIso = new Date().toISOString();
  const id = payload.id || `fech_${competencia}_q${quinzena}`;
  const status = payload.status || 'fechado';
  const dataFechamento = status === 'aberto' ? null : (payload.dataFechamento || nowIso.split('T')[0]);

  await currentPool.query(
    `INSERT INTO ComissoesFechamentos (
      id, competencia, quinzena, status,
      cotasTotalPeriodo, cotasNovasQuinzena, valorUnitarioFaixa,
      comissaoBasePorVendedor, ajusteRetroativoPorVendedor,
      bonusSemanalPorVendedor, bonusMensalPorVendedor, totalVariavelPorVendedor,
      salarioFixoReferencia, valeRefeicaoReferencia,
      qtdVendedoresAtivos, totalFolhaVariavelEquipe,
      dataFechamento, fechadoPor, observacoes, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      status = VALUES(status),
      cotasTotalPeriodo = VALUES(cotasTotalPeriodo),
      cotasNovasQuinzena = VALUES(cotasNovasQuinzena),
      valorUnitarioFaixa = VALUES(valorUnitarioFaixa),
      comissaoBasePorVendedor = VALUES(comissaoBasePorVendedor),
      ajusteRetroativoPorVendedor = VALUES(ajusteRetroativoPorVendedor),
      bonusSemanalPorVendedor = VALUES(bonusSemanalPorVendedor),
      bonusMensalPorVendedor = VALUES(bonusMensalPorVendedor),
      totalVariavelPorVendedor = VALUES(totalVariavelPorVendedor),
      salarioFixoReferencia = VALUES(salarioFixoReferencia),
      valeRefeicaoReferencia = VALUES(valeRefeicaoReferencia),
      qtdVendedoresAtivos = VALUES(qtdVendedoresAtivos),
      totalFolhaVariavelEquipe = VALUES(totalFolhaVariavelEquipe),
      dataFechamento = VALUES(dataFechamento),
      fechadoPor = VALUES(fechadoPor),
      observacoes = VALUES(observacoes),
      updatedAt = VALUES(updatedAt)`,
    [
      id,
      competencia,
      quinzena,
      status,
      Number(payload.cotasTotalPeriodo) || 0,
      Number(payload.cotasNovasQuinzena) || 0,
      Number(payload.valorUnitarioFaixa) || 0,
      Number(payload.comissaoBasePorVendedor) || 0,
      Number(payload.ajusteRetroativoPorVendedor) || 0,
      Number(payload.bonusSemanalPorVendedor) || 0,
      Number(payload.bonusMensalPorVendedor) || 0,
      Number(payload.totalVariavelPorVendedor) || 0,
      Number(payload.salarioFixoReferencia) || 1621,
      Number(payload.valeRefeicaoReferencia) || 250,
      Number(payload.qtdVendedoresAtivos) || 1,
      Number(payload.totalFolhaVariavelEquipe) || 0,
      dataFechamento,
      payload.fechadoPor || 'Administrador',
      payload.observacoes || null,
      nowIso
    ]
  );

  const list = await getComissoesFechamentos(competencia);
  return list.find(item => item.quinzena === quinzena) || null;
}

export async function updateVendaProcessoComissao(vendaId: string, payload: any): Promise<any> {
  invalidateDbCache();
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("MySQL Connection pool is offline.");

  const [rows] = await currentPool.query("SELECT * FROM Vendas WHERE id = ?", [vendaId]);
  const venda = (rows as any[])[0];
  if (!venda) throw new Error("Venda não encontrada.");

  const todayStr = new Date().toISOString().split('T')[0];

  if (payload.comissaoLiberadaManual !== undefined) {
    const lib = payload.comissaoLiberadaManual ? 1 : 0;
    const dataConc = lib ? (payload.dataConclusaoProcesso || venda.dataVenda || todayStr) : null;
    await currentPool.query(
      "UPDATE Vendas SET comissaoLiberadaManual = ?, dataConclusaoProcesso = ? WHERE id = ?",
      [lib, dataConc, vendaId]
    );
  }

  if (payload.marcarEntradaPaga && venda.transacaoEntradaId) {
    await currentPool.query(
      "UPDATE TransacoesFinanceiras SET status = 'pago', dataPagamento = COALESCE(dataPagamento, ?) WHERE id = ?",
      [todayStr, venda.transacaoEntradaId]
    );
    await currentPool.query("UPDATE Vendas SET entradaPaga = 1 WHERE id = ?", [vendaId]);
  } else if (payload.marcarEntradaPaga) {
    await currentPool.query("UPDATE Vendas SET entradaPaga = 1 WHERE id = ?", [vendaId]);
  }

  if (payload.marcarContratoAquisicaoAssinado && venda.clienteId) {
    await currentPool.query(
      "UPDATE Clientes SET contratoAquisicaoStatus = 'assinado', contratoAquisicaoDataAssinatura = COALESCE(contratoAquisicaoDataAssinatura, ?) WHERE id = ?",
      [todayStr, venda.clienteId]
    );
  }

  if (payload.marcarContratoAdmAssinado && venda.clienteId) {
    await currentPool.query(
      "UPDATE Clientes SET contratoAdmStatus = 'assinado', contratoAdmDataAssinatura = COALESCE(contratoAdmDataAssinatura, ?), statusContrato = 'assinado' WHERE id = ?",
      [todayStr, venda.clienteId]
    );
  }

  invalidateDbCache();
  const todas = await getAllVendas();
  return todas.find(v => v.id === vendaId) || null;
}

// =========================================================================
// MÓDULO COMERCIAL: CRM LEADS, PROPOSTAS, RESERVAS, PERMUTAS & CHECKIN
// =========================================================================

export async function getAllLeadsComercial(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const [rows]: any = await currentPool.query(`
      SELECT l.*,
             c.nome AS clienteIndicadorNome,
             (SELECT COUNT(*) FROM PropostasComerciais p WHERE p.leadId = l.id AND p.status != 'cancelada') AS propostasCount,
             (SELECT COUNT(*) FROM CotasReservadas cr WHERE cr.leadId = l.id AND cr.status = 'ativa' AND cr.expiraEm > NOW()) AS cotasReservadasCount,
             (SELECT COUNT(*) FROM Permutas pm WHERE pm.leadId = l.id) AS permutasCount,
             (SELECT cr2.cota FROM CotasReservadas cr2 WHERE cr2.leadId = l.id AND cr2.status = 'ativa' AND cr2.expiraEm > NOW() ORDER BY cr2.createdAt DESC LIMIT 1) AS cotaReservadaCodigo
      FROM Leads l
      LEFT JOIN Clientes c ON c.id = l.indicadoPorClienteId
      ORDER BY l.updatedAt DESC, l.createdAt DESC
    `);
    return rows.map((r: any) => {
      let perfilNautico = null;
      let embarcacoesInteresse = [];
      let timeline = [];
      try { if (r.perfilNautico) perfilNautico = JSON.parse(r.perfilNautico); } catch { }
      try {
        if (r.embarcacoesInteresse) {
          if (typeof r.embarcacoesInteresse === 'string') {
            if (r.embarcacoesInteresse.startsWith('[') || r.embarcacoesInteresse.startsWith('{')) {
              embarcacoesInteresse = JSON.parse(r.embarcacoesInteresse);
            } else {
              embarcacoesInteresse = r.embarcacoesInteresse.split(',').map((s: string) => s.trim()).filter(Boolean);
            }
          } else if (Array.isArray(r.embarcacoesInteresse)) {
            embarcacoesInteresse = r.embarcacoesInteresse;
          }
        }
      } catch {
        embarcacoesInteresse = typeof r.embarcacoesInteresse === 'string' && r.embarcacoesInteresse ? [r.embarcacoesInteresse] : [];
      }
      try { if (r.timeline) timeline = JSON.parse(r.timeline); } catch { }

      return {
        ...r,
        origem: r.origem || 'instagram',
        temperatura: r.temperatura || 'morno',
        valorEstimado: Number(r.valorEstimado) || 0,
        possuiPermuta: Boolean(r.possuiPermuta || (r.permutasCount && r.permutasCount > 0)),
        resumoPermuta: r.resumoPermuta || null,
        proximoContatoEm: r.proximoContatoEm || null,
        dataVisitaAgendada: r.dataVisitaAgendada || null,
        indicadoPorClienteNome: r.indicadoPorClienteNome || r.clienteIndicadorNome || null,
        propostasCount: Number(r.propostasCount) || 0,
        cotasReservadasCount: Number(r.cotasReservadasCount) || 0,
        permutasCount: Number(r.permutasCount) || 0,
        cotaReservadaCodigo: r.cotaReservadaCodigo || null,
        perfilNautico,
        embarcacoesInteresse,
        timeline
      };
    });
  } catch (err) {
    console.error("[getAllLeadsComercial Error]:", err);
    return [];
  }
}

export async function upsertLeadComercial(lead: any): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const id = lead.id || `lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const createdAt = lead.createdAt || nowIso;
  const updatedAt = nowIso;

  const perfilNauticoStr = lead.perfilNautico
    ? (typeof lead.perfilNautico === 'string' ? lead.perfilNautico : JSON.stringify(lead.perfilNautico))
    : null;

  const embarcacoesInteresseStr = lead.embarcacoesInteresse
    ? (typeof lead.embarcacoesInteresse === 'string' ? lead.embarcacoesInteresse : JSON.stringify(lead.embarcacoesInteresse))
    : null;

  let timelineArr = Array.isArray(lead.timeline) ? lead.timeline : [];
  if (timelineArr.length === 0 && !lead.id) {
    timelineArr.push({
      id: `tl_${Date.now()}`,
      data: nowIso,
      tipo: 'mudanca_etapa',
      titulo: 'Lead Criado',
      descricao: `Lead registrado na etapa: ${lead.etapaFunil || 'novo'}`,
      autorNome: lead.vendedorNome || 'Sistema Comercial'
    });
  }
  const timelineStr = JSON.stringify(timelineArr);

  await currentPool.query(`
    INSERT INTO Leads (
      id, nome, telefone, email, cpf, cidade, detalhes, etapaFunil, perfilNautico,
      embarcacoesInteresse, tipoInteresse, vendedorId, vendedorNome, indicadoPorClienteId, indicadoPorClienteNome,
      origem, temperatura, valorEstimado, proximoContatoEm, dataVisitaAgendada, possuiPermuta, resumoPermuta,
      filaEsperaEmbarcacaoId, timeline, motivoPerda, utmSource, utmMedium, utmCampaign,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome),
      telefone = VALUES(telefone),
      email = VALUES(email),
      cpf = VALUES(cpf),
      cidade = VALUES(cidade),
      detalhes = VALUES(detalhes),
      etapaFunil = VALUES(etapaFunil),
      perfilNautico = VALUES(perfilNautico),
      embarcacoesInteresse = VALUES(embarcacoesInteresse),
      tipoInteresse = VALUES(tipoInteresse),
      vendedorId = VALUES(vendedorId),
      vendedorNome = VALUES(vendedorNome),
      indicadoPorClienteId = VALUES(indicadoPorClienteId),
      indicadoPorClienteNome = VALUES(indicadoPorClienteNome),
      origem = VALUES(origem),
      temperatura = VALUES(temperatura),
      valorEstimado = VALUES(valorEstimado),
      proximoContatoEm = VALUES(proximoContatoEm),
      dataVisitaAgendada = VALUES(dataVisitaAgendada),
      possuiPermuta = VALUES(possuiPermuta),
      resumoPermuta = VALUES(resumoPermuta),
      filaEsperaEmbarcacaoId = VALUES(filaEsperaEmbarcacaoId),
      timeline = VALUES(timeline),
      motivoPerda = VALUES(motivoPerda),
      utmSource = VALUES(utmSource),
      utmMedium = VALUES(utmMedium),
      utmCampaign = VALUES(utmCampaign),
      updatedAt = VALUES(updatedAt)
  `, [
    id,
    lead.nome || 'Lead sem nome',
    lead.telefone || null,
    lead.email || null,
    lead.cpf || null,
    lead.cidade || null,
    lead.detalhes || null,
    lead.etapaFunil || 'novo',
    perfilNauticoStr,
    embarcacoesInteresseStr,
    lead.tipoInteresse || null,
    lead.vendedorId || null,
    lead.vendedorNome || null,
    lead.indicadoPorClienteId || null,
    lead.indicadoPorClienteNome || null,
    lead.origem || 'instagram',
    lead.temperatura || 'morno',
    Number(lead.valorEstimado) || 0,
    lead.proximoContatoEm || null,
    lead.dataVisitaAgendada || null,
    lead.possuiPermuta ? 1 : 0,
    lead.resumoPermuta || null,
    lead.filaEsperaEmbarcacaoId || null,
    timelineStr,
    lead.motivoPerda || null,
    lead.utmSource || null,
    lead.utmMedium || null,
    lead.utmCampaign || null,
    createdAt,
    updatedAt
  ]);

  invalidateDbCache();
  const all = await getAllLeadsComercial();
  return all.find(l => l.id === id);
}

export async function addLeadTimelineEvent(leadId: string, event: {
  tipo: string;
  titulo: string;
  descricao?: string;
  autorNome?: string;
  proximoContatoEm?: string | null;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const [rows]: any = await currentPool.query("SELECT timeline, proximoContatoEm FROM Leads WHERE id = ?", [leadId]);
  if (!rows || rows.length === 0) throw new Error("Lead não encontrado");

  let timeline: any[] = [];
  try {
    if (rows[0].timeline) timeline = JSON.parse(rows[0].timeline);
  } catch { }

  const newEntry = {
    id: `tl_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
    data: new Date().toISOString(),
    tipo: event.tipo || 'nota',
    titulo: event.titulo || 'Nova interação',
    descricao: event.descricao || '',
    autorNome: event.autorNome || 'Equipe Comercial'
  };

  timeline.unshift(newEntry);
  const nowIso = new Date().toISOString();

  if (event.proximoContatoEm !== undefined) {
    await currentPool.query("UPDATE Leads SET timeline = ?, proximoContatoEm = ?, updatedAt = ? WHERE id = ?", [
      JSON.stringify(timeline),
      event.proximoContatoEm || null,
      nowIso,
      leadId
    ]);
  } else {
    await currentPool.query("UPDATE Leads SET timeline = ?, updatedAt = ? WHERE id = ?", [
      JSON.stringify(timeline),
      nowIso,
      leadId
    ]);
  }

  invalidateDbCache();
  return newEntry;
}

export async function updateLeadEtapa(
  leadId: string,
  etapaFunil: string,
  motivoPerda?: string,
  autorNome?: string,
  dataVisitaAgendada?: string | null,
  proximoContatoEm?: string | null
): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  await addLeadTimelineEvent(leadId, {
    tipo: 'mudanca_etapa',
    titulo: `Avanço de Etapa: ${etapaFunil.toUpperCase()}`,
    descricao: motivoPerda ? `Motivo informado: ${motivoPerda}` : `Lead movimentado no funil comercial`,
    autorNome: autorNome || 'Comercial'
  });

  const nowIso = new Date().toISOString();

  let updateQuery = "UPDATE Leads SET etapaFunil = ?, motivoPerda = ?, updatedAt = ?";
  const updateParams: any[] = [etapaFunil, motivoPerda || null, nowIso];

  if (dataVisitaAgendada !== undefined) {
    updateQuery += ", dataVisitaAgendada = ?";
    updateParams.push(dataVisitaAgendada);
  }

  if (proximoContatoEm !== undefined) {
    updateQuery += ", proximoContatoEm = ?";
    updateParams.push(proximoContatoEm);
  }

  updateQuery += " WHERE id = ?";
  updateParams.push(leadId);

  await currentPool.query(updateQuery, updateParams);

  invalidateDbCache();
  const all = await getAllLeadsComercial();
  return all.find(l => l.id === leadId);
}

export async function verificarDisponibilidadeVisita(embarcacaoId: string, data: string): Promise<{
  disponivelNaMarina: boolean;
  conflitos: Array<{ tipo: 'reserva' | 'manutencao'; titulo: string; detalhe: string; status?: string }>;
}> {
  const currentPool = getDbPool();
  if (!currentPool) return { disponivelNaMarina: true, conflitos: [] };

  try {
    const conflitos: Array<{ tipo: 'reserva' | 'manutencao'; titulo: string; detalhe: string; status?: string }> = [];

    // 1. Reservas de cotistas na data
    const [reservas]: any = await currentPool.query(`
      SELECT r.id, r.periodo, r.horaSaida, r.horaChegada, r.observacoes, c.nome as cotistaNome
      FROM Reservas r
      LEFT JOIN Clientes c ON c.id = r.clienteId
      WHERE r.embarcacaoId = ? AND r.data = ? AND r.status NOT IN ('cancelado', 'cancelada')
    `, [embarcacaoId, data]);

    if (Array.isArray(reservas)) {
      for (const res of reservas) {
        const periodoStr = res.periodo === 'manha' ? 'Manhã (09h - 13h)' : res.periodo === 'tarde' ? 'Tarde (13h - 18h)' : res.periodo === 'dia_inteiro' ? 'Dia Inteiro' : (res.periodo || 'Horário agendado');
        conflitos.push({
          tipo: 'reserva',
          titulo: `Saída de Cotista Agendada (${periodoStr})`,
          detalhe: `Cotista: ${res.cotistaNome || 'Cotista'} | Horário: ${res.horaSaida || ''} - ${res.horaChegada || ''} ${res.observacoes ? `(${res.observacoes})` : ''}`,
          status: 'agendado'
        });
      }
    }

    // 2. Manutenções ativas na embarcação
    const [manutencoes]: any = await currentPool.query(`
      SELECT m.id, m.status, m.descricaoServico, m.mecanico, m.codigoOS, m.dataSaida
      FROM Manutencoes m
      WHERE m.embarcacaoId = ?
        AND m.status NOT IN ('concluido', 'concluida', 'cancelado', 'cancelada', 'reprovado')
        AND (
          COALESCE(m.modoBloqueio, 'imediato') = 'imediato'
          OR (m.modoBloqueio = 'na_execucao' AND m.status = 'em_execucao')
        )
    `, [embarcacaoId]);

    if (Array.isArray(manutencoes)) {
      for (const man of manutencoes) {
        conflitos.push({
          tipo: 'manutencao',
          titulo: `Ordem de Serviço Aberta (${man.codigoOS || 'OS'})`,
          detalhe: `${man.descricaoServico || 'Em manutenção preventiva/corretiva'} (Mecânico: ${man.mecanico || 'Não informado'})`,
          status: man.status
        });
      }
    }

    return {
      disponivelNaMarina: conflitos.length === 0,
      conflitos
    };
  } catch (err) {
    console.error("[verificarDisponibilidadeVisita Error]:", err);
    return { disponivelNaMarina: true, conflitos: [] };
  }
}

// -------------------------------------------------------------------------
// PROPOSTAS COMERCIAIS
// -------------------------------------------------------------------------

export async function getAllPropostasComerciais(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const [rows]: any = await currentPool.query(`
      SELECT p.*, b.nome AS barcoNome, b.modelo AS barcoModelo
      FROM PropostasComerciais p
      LEFT JOIN Embarcacoes b ON b.id = p.embarcacaoId
      ORDER BY p.createdAt DESC
    `);
    return rows.map((r: any) => {
      let baloesIntermediarios = [];
      let permutaInfo = null;
      let comparativoCustoInfo = null;
      try { if (r.baloesIntermediarios) baloesIntermediarios = JSON.parse(r.baloesIntermediarios); } catch { }
      try { if (r.permutaInfo) permutaInfo = JSON.parse(r.permutaInfo); } catch { }
      try { if (r.comparativoCustoInfo) comparativoCustoInfo = JSON.parse(r.comparativoCustoInfo); } catch { }
      return {
        ...r,
        embarcacaoNome: r.barcoNome || r.embarcacaoId,
        valorTotal: Number(r.valorTotal) || 0,
        valorEntrada: Number(r.valorEntrada) || 0,
        valorParcela: Number(r.valorParcela) || 0,
        numParcelas: Number(r.numParcelas) || 0,
        taxaAdmEstimada: Number(r.taxaAdmEstimada) || 0,
        baloesIntermediarios,
        permutaInfo,
        comparativoCustoInfo
      };
    });
  } catch (err) {
    console.error("[getAllPropostasComerciais Error]:", err);
    return [];
  }
}

export async function getPropostaByIdOrToken(identifier: string): Promise<any | null> {
  const currentPool = getDbPool();
  if (!currentPool) return null;
  try {
    const [rows]: any = await currentPool.query(`
      SELECT p.*, b.nome AS barcoNome, b.modelo AS barcoModelo, b.imagemUrl AS barcoImagemUrl
      FROM PropostasComerciais p
      LEFT JOIN Embarcacoes b ON b.id = p.embarcacaoId
      WHERE p.id = ? OR p.tokenPublico = ?
      LIMIT 1
    `, [identifier, identifier]);

    if (!rows || rows.length === 0) return null;
    const r = rows[0];

    // Se é acesso público e ainda não foi marcado como visualizado
    if (identifier === r.tokenPublico && !r.visualizadaEm) {
      const nowIso = new Date().toISOString();
      await currentPool.query("UPDATE PropostasComerciais SET visualizadaEm = ?, status = CASE WHEN status = 'enviada' THEN 'visualizada' ELSE status END WHERE id = ?", [nowIso, r.id]);
      r.visualizadaEm = nowIso;
      if (r.status === 'enviada') r.status = 'visualizada';
    }

    let baloesIntermediarios = [];
    let permutaInfo = null;
    let comparativoCustoInfo = null;
    try { if (r.baloesIntermediarios) baloesIntermediarios = JSON.parse(r.baloesIntermediarios); } catch { }
    try { if (r.permutaInfo) permutaInfo = JSON.parse(r.permutaInfo); } catch { }
    try { if (r.comparativoCustoInfo) comparativoCustoInfo = JSON.parse(r.comparativoCustoInfo); } catch { }

    return {
      ...r,
      embarcacaoNome: r.barcoNome || r.embarcacaoId,
      valorTotal: Number(r.valorTotal) || 0,
      valorEntrada: Number(r.valorEntrada) || 0,
      valorParcela: Number(r.valorParcela) || 0,
      numParcelas: Number(r.numParcelas) || 0,
      taxaAdmEstimada: Number(r.taxaAdmEstimada) || 0,
      baloesIntermediarios,
      permutaInfo,
      comparativoCustoInfo
    };
  } catch (err) {
    console.error("[getPropostaByIdOrToken Error]:", err);
    return null;
  }
}

export async function upsertPropostaComercial(data: any): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const id = data.id || `prop_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const ano = new Date().getFullYear();
  const codigoProposta = data.codigoProposta || `PROP-${ano}-${Math.floor(1000 + Math.random() * 9000)}`;
  const nowIso = new Date().toISOString();
  const createdAt = data.createdAt || nowIso;
  const updatedAt = nowIso;

  const validadeDate = new Date();
  validadeDate.setDate(validadeDate.getDate() + 7);
  const validadeAte = data.validadeAte || validadeDate.toISOString().split('T')[0];

  const tokenPublico = data.tokenPublico || Math.random().toString(36).substring(2) + Math.random().toString(36).substring(2);

  const baloesStr = data.baloesIntermediarios ? JSON.stringify(data.baloesIntermediarios) : null;
  const permutaStr = data.permutaInfo ? JSON.stringify(data.permutaInfo) : null;
  const comparativoStr = data.comparativoCustoInfo ? JSON.stringify(data.comparativoCustoInfo) : null;

  await currentPool.query(`
    INSERT INTO PropostasComerciais (
      id, codigoProposta, leadId, leadNome, leadTelefone, leadEmail, leadCpf,
      vendedorId, vendedorNome, embarcacaoId, cota, tipoCota, repasseClienteId,
      valorTotal, valorEntrada, dataVencimentoEntrada, formaPagamentoEntrada,
      numParcelas, valorParcela, diaVencimento, dataPrimeiraParcela, formaPagamentoParcelas,
      baloesIntermediarios, permutaInfo, taxaAdmEstimada, comparativoCustoInfo,
      status, validadeAte, tokenPublico, visualizadaEm, aceitaEm, observacoes,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      leadNome = VALUES(leadNome),
      leadTelefone = VALUES(leadTelefone),
      leadEmail = VALUES(leadEmail),
      leadCpf = VALUES(leadCpf),
      vendedorId = VALUES(vendedorId),
      vendedorNome = VALUES(vendedorNome),
      embarcacaoId = VALUES(embarcacaoId),
      cota = VALUES(cota),
      tipoCota = VALUES(tipoCota),
      repasseClienteId = VALUES(repasseClienteId),
      valorTotal = VALUES(valorTotal),
      valorEntrada = VALUES(valorEntrada),
      dataVencimentoEntrada = VALUES(dataVencimentoEntrada),
      formaPagamentoEntrada = VALUES(formaPagamentoEntrada),
      numParcelas = VALUES(numParcelas),
      valorParcela = VALUES(valorParcela),
      diaVencimento = VALUES(diaVencimento),
      dataPrimeiraParcela = VALUES(dataPrimeiraParcela),
      formaPagamentoParcelas = VALUES(formaPagamentoParcelas),
      baloesIntermediarios = VALUES(baloesIntermediarios),
      permutaInfo = VALUES(permutaInfo),
      taxaAdmEstimada = VALUES(taxaAdmEstimada),
      comparativoCustoInfo = VALUES(comparativoCustoInfo),
      status = VALUES(status),
      validadeAte = VALUES(validadeAte),
      observacoes = VALUES(observacoes),
      updatedAt = VALUES(updatedAt)
  `, [
    id,
    codigoProposta,
    data.leadId || null,
    data.leadNome || 'Lead Comercial',
    data.leadTelefone || null,
    data.leadEmail || null,
    data.leadCpf || null,
    data.vendedorId || null,
    data.vendedorNome || null,
    data.embarcacaoId,
    data.cota,
    data.tipoCota || 'estoque_mexicano',
    data.repasseClienteId || null,
    data.valorTotal || 0,
    data.valorEntrada || 0,
    data.dataVencimentoEntrada || null,
    data.formaPagamentoEntrada || 'pix',
    data.numParcelas || 0,
    data.valorParcela || 0,
    data.diaVencimento || 10,
    data.dataPrimeiraParcela || null,
    data.formaPagamentoParcelas || 'boleto',
    baloesStr,
    permutaStr,
    data.taxaAdmEstimada || 0,
    comparativoStr,
    data.status || 'enviada',
    validadeAte,
    tokenPublico,
    data.visualizadaEm || null,
    data.aceitaEm || null,
    data.observacoes || null,
    createdAt,
    updatedAt
  ]);

  // Se solicitado bloqueio temporário (48h) da cota
  if (data.reservarCota48h) {
    try {
      await createCotaReserva({
        embarcacaoId: data.embarcacaoId,
        cota: data.cota,
        propostaId: id,
        leadId: data.leadId,
        leadNome: data.leadNome,
        vendedorId: data.vendedorId,
        vendedorNome: data.vendedorNome,
        motivoReserva: `Proposta gerada ${codigoProposta}`
      });
    } catch (e) {
      console.warn("[upsertPropostaComercial] Reserva automatica falhou:", e);
    }
  }

  // Se tem lead vinculado, adiciona entrada na timeline e avança etapa
  if (data.leadId) {
    try {
      await addLeadTimelineEvent(data.leadId, {
        tipo: 'proposta',
        titulo: `Proposta Gerada: ${codigoProposta}`,
        descricao: `Valor Total: R$ ${Number(data.valorTotal || 0).toLocaleString('pt-BR')} (${data.cota})`,
        autorNome: data.vendedorNome || 'Comercial'
      });
      await updateLeadEtapa(data.leadId, 'proposta_enviada', undefined, data.vendedorNome);
    } catch { }
  }

  return getPropostaByIdOrToken(id);
}

export async function aceitarPropostaPublica(tokenPublico: string): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const proposta = await getPropostaByIdOrToken(tokenPublico);
  if (!proposta) throw new Error("Proposta não encontrada");

  const nowIso = new Date().toISOString();
  await currentPool.query(`
    UPDATE PropostasComerciais
    SET status = 'aceita', aceitaEm = ?, updatedAt = ?
    WHERE tokenPublico = ?
  `, [nowIso, nowIso, tokenPublico]);

  if (proposta.leadId) {
    await addLeadTimelineEvent(proposta.leadId, {
      tipo: 'mudanca_etapa',
      titulo: 'Proposta Aceita pelo Cliente!',
      descricao: `O cliente aceitou a proposta ${proposta.codigoProposta} online. Encaminhado para Análise Jurídica / Contrato.`,
      autorNome: 'Cliente (Online)'
    });
    await updateLeadEtapa(proposta.leadId, 'analise_juridica', undefined, 'Sistema Comercial');
  }

  return getPropostaByIdOrToken(tokenPublico);
}

// -------------------------------------------------------------------------
// COTAS RESERVADAS (BLOQUEIO TEMPORÁRIO 48H) & GESTÃO DE FRAÇÕES NÁUTICAS
// -------------------------------------------------------------------------

export async function getActiveCotasReservadas(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const nowIso = new Date().toISOString();
    // Expirar silenciosamente reservas antigas
    try {
      await currentPool.query(`
        UPDATE CotasReservadas
        SET status = 'expirada'
        WHERE status = 'ativa' AND expiraEm <= ?
      `, [nowIso]);
    } catch (e) { }

    const [rows]: any = await currentPool.query(`
      SELECT r.*, b.nome AS barcoNome, b.numero AS barcoNumero, b.modelo AS barcoModelo
      FROM CotasReservadas r
      LEFT JOIN Embarcacoes b ON b.id = r.embarcacaoId
      WHERE r.status = 'ativa' AND r.expiraEm > ?
      ORDER BY r.createdAt DESC
    `, [nowIso]);

    return rows.map((r: any) => {
      const expDate = new Date(r.expiraEm);
      const diffMs = Math.max(0, expDate.getTime() - Date.now());
      const hoursRemaining = Math.floor(diffMs / (1000 * 60 * 60));
      const minutesRemaining = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

      return {
        ...r,
        embarcacaoNome: r.barcoNome || r.embarcacaoId,
        horasRestantes: hoursRemaining,
        minutosRestantes: minutesRemaining,
        tempoRestanteFormatado: `${hoursRemaining}h ${minutesRemaining}m`
      };
    });
  } catch (err) {
    console.error("[getActiveCotasReservadas Error]:", err);
    return [];
  }
}

export async function createCotaReserva(data: {
  embarcacaoId: string;
  cota: string;
  propostaId?: string;
  leadId?: string;
  leadNome?: string;
  vendedorId?: string;
  vendedorNome?: string;
  motivoReserva?: string;
  horasExpiracao?: number;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const normalizedCota = String(data.cota).trim().toUpperCase();
  const nowIso = new Date().toISOString();

  // 1. Checar se já há reserva ativa não expirada para a mesma cota
  const [existingReservas]: any = await currentPool.query(`
    SELECT * FROM CotasReservadas
    WHERE embarcacaoId = ? AND UPPER(cota) = ? AND status = 'ativa' AND expiraEm > ?
    LIMIT 1
  `, [data.embarcacaoId, normalizedCota, nowIso]);

  if (existingReservas && existingReservas.length > 0) {
    const res = existingReservas[0];
    const expDate = new Date(res.expiraEm).toLocaleString('pt-BR');
    throw new Error(
      `A cota ${normalizedCota} já está bloqueada até ${expDate} pelo vendedor ${res.vendedorNome || 'Comercial'} para o lead ${res.leadNome || 'Lead'}.`
    );
  }

  // 2. Checar se a cota já está vendida para um cotista real que NÃO esteja em repasse
  const [clientesRows]: any = await currentPool.query(`
    SELECT id, nome, embarcacaoId, cota, embarcacoes FROM Clientes
    WHERE (status IS NULL OR status != 'inativo') AND id != ?
  `, [MEXICANO_INTERNAL_CLIENT_ID]);

  for (const cli of clientesRows) {
    let ebs: any[] = [];
    if (cli.embarcacoes) {
      try {
        ebs = typeof cli.embarcacoes === 'string' ? JSON.parse(cli.embarcacoes) : cli.embarcacoes;
      } catch (e) {
        ebs = [];
      }
    }

    if (Array.isArray(ebs) && ebs.length > 0) {
      const matched = ebs.find((eb: any) => {
        if (!eb || eb.embarcacaoId !== data.embarcacaoId) return false;
        const code = String(eb.cota || '').trim().toUpperCase();
        return code === normalizedCota;
      });

      if (matched) {
        if (!matched.emRepasse) {
          throw new Error(
            `A cota ${normalizedCota} pertence ao cotista titular ${cli.nome} e não está autorizada para repasse/venda.`
          );
        }
      }
    } else if (cli.embarcacaoId === data.embarcacaoId) {
      const code = String(cli.cota || '').trim().toUpperCase();
      if (code === normalizedCota && !cli.emRepasse) {
        throw new Error(
          `A cota ${normalizedCota} pertence ao cotista titular ${cli.nome} e não está autorizada para repasse/venda.`
        );
      }
    }
  }

  const id = `res_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const hours = data.horasExpiracao && data.horasExpiracao > 0 ? data.horasExpiracao : 48;
  const expiraDate = new Date(Date.now() + hours * 3600 * 1000);
  const expiraEm = expiraDate.toISOString();
  const createdAt = new Date().toISOString();

  await currentPool.query(`
    INSERT INTO CotasReservadas (
      id, embarcacaoId, cota, propostaId, leadId, leadNome,
      vendedorId, vendedorNome, motivoReserva, expiraEm, status, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativa', ?)
  `, [
    id,
    data.embarcacaoId,
    normalizedCota,
    data.propostaId || null,
    data.leadId || null,
    data.leadNome || null,
    data.vendedorId || null,
    data.vendedorNome || null,
    data.motivoReserva || 'Bloqueio Comercial 48h',
    expiraEm,
    createdAt
  ]);

  // Registrar no Histórico de Cotas
  try {
    const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    await currentPool.query(`
      INSERT INTO HistoricoCotas (
        id, embarcacaoId, cota, tipoOperacao, clienteDestinoId, clienteDestinoNome,
        valor, dataOperacao, observacoes, criadoPor, createdAt
      ) VALUES (?, ?, ?, 'reserva_48h', ?, ?, 0, ?, ?, ?, ?)
    `, [
      histId,
      data.embarcacaoId,
      normalizedCota,
      data.leadId || null,
      data.leadNome || 'Lead Comercial',
      createdAt.split('T')[0],
      data.motivoReserva || `Bloqueio Comercial de 48h vinculado ao Lead ${data.leadNome || ''}`,
      data.vendedorNome || 'Comercial',
      createdAt
    ]);
  } catch (e) { }

  invalidateDbCache();
  return { id, expiraEm, cota: normalizedCota, ...data };
}

export async function cancelCotaReserva(id: string, operadorNome = 'Comercial'): Promise<boolean> {
  const currentPool = getDbPool();
  if (!currentPool) return false;

  const [resRows]: any = await currentPool.query("SELECT * FROM CotasReservadas WHERE id = ?", [id]);
  const res = resRows && resRows[0];

  await currentPool.query("UPDATE CotasReservadas SET status = 'cancelada' WHERE id = ?", [id]);

  if (res) {
    try {
      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const nowIso = new Date().toISOString();
      await currentPool.query(`
        INSERT INTO HistoricoCotas (
          id, embarcacaoId, cota, tipoOperacao, clienteDestinoId, clienteDestinoNome,
          valor, dataOperacao, observacoes, criadoPor, createdAt
        ) VALUES (?, ?, ?, 'liberacao', ?, ?, 0, ?, ?, ?, ?)
      `, [
        histId,
        res.embarcacaoId,
        res.cota,
        res.leadId || null,
        res.leadNome || 'Lead',
        nowIso.split('T')[0],
        `Bloqueio cancelado manualmente pelo operador ${operadorNome}. Cota devolvida ao estoque.`,
        operadorNome,
        nowIso
      ]);
    } catch (e) { }
  }

  invalidateDbCache();
  return true;
}

export async function marcarCotaRepasse(data: {
  clienteId: string;
  embarcacaoId: string;
  cota: string;
  emRepasse: boolean;
  valorRepasse?: number;
  operadorNome?: string;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const normalizedCota = String(data.cota).trim().toUpperCase();
  const [cliRows]: any = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [data.clienteId]);
  const cliente = cliRows && cliRows[0];
  if (!cliente) throw new Error("Cliente cotista não encontrado");

  let ebs: any[] = [];
  if (cliente.embarcacoes) {
    try {
      ebs = typeof cliente.embarcacoes === 'string' ? JSON.parse(cliente.embarcacoes) : cliente.embarcacoes;
    } catch (e) {
      ebs = [];
    }
  }

  let updated = false;
  if (Array.isArray(ebs) && ebs.length > 0) {
    ebs = ebs.map((eb: any) => {
      if (eb && eb.embarcacaoId === data.embarcacaoId && String(eb.cota || '').trim().toUpperCase() === normalizedCota) {
        updated = true;
        return {
          ...eb,
          emRepasse: data.emRepasse,
          valorRepasse: data.emRepasse ? (Number(data.valorRepasse) || 0) : undefined
        };
      }
      return eb;
    });
  }

  if (!updated && cliente.embarcacaoId === data.embarcacaoId) {
    ebs = [{
      embarcacaoId: data.embarcacaoId,
      cota: normalizedCota,
      plano: cliente.plano || 'normal',
      emRepasse: data.emRepasse,
      valorRepasse: data.emRepasse ? (Number(data.valorRepasse) || 0) : undefined
    }];
  }

  await currentPool.query(
    "UPDATE Clientes SET embarcacoes = ? WHERE id = ?",
    [JSON.stringify(ebs), data.clienteId]
  );

  // Registrar histórico
  try {
    const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();
    await currentPool.query(`
      INSERT INTO HistoricoCotas (
        id, embarcacaoId, cota, tipoOperacao, clienteOrigemId, clienteOrigemNome,
        valor, dataOperacao, observacoes, criadoPor, createdAt
      ) VALUES (?, ?, ?, 'repasse', ?, ?, ?, ?, ?, ?, ?)
    `, [
      histId,
      data.embarcacaoId,
      normalizedCota,
      data.clienteId,
      cliente.nome,
      data.valorRepasse || 0,
      nowIso.split('T')[0],
      data.emRepasse
        ? `Cota colocada em repasse comercial pelo valor de R$ ${Number(data.valorRepasse || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
        : `Cota retirada do repasse comercial`,
      data.operadorNome || 'Comercial',
      nowIso
    ]);
  } catch (e) { }

  invalidateDbCache();
  return { success: true, clienteId: data.clienteId, embarcacaoId: data.embarcacaoId, cota: normalizedCota, emRepasse: data.emRepasse };
}

export async function transferirOuRecomprarCota(data: {
  embarcacaoId: string;
  cota: string;
  clienteOrigemId: string;
  clienteDestinoId?: string;
  valor?: number;
  dataOperacao?: string;
  observacoes?: string;
  operadorNome?: string;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const normalizedCota = String(data.cota).trim().toUpperCase();
  const isRecompra = !data.clienteDestinoId || isInternalMexicanoEntity(data.clienteDestinoId);
  const targetClientId = isRecompra ? MEXICANO_INTERNAL_CLIENT_ID : data.clienteDestinoId!;

  // 1. Buscar cliente de origem
  const [origemRows]: any = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [data.clienteOrigemId]);
  const clienteOrigem = origemRows && origemRows[0];
  if (!clienteOrigem) throw new Error("Cliente vendedor/origem não encontrado");

  // 2. Buscar cliente de destino
  let clienteDestinoNome = MEXICANO_INTERNAL_CLIENT_NAME;
  if (!isRecompra) {
    const [destRows]: any = await currentPool.query("SELECT * FROM Clientes WHERE id = ?", [targetClientId]);
    const clienteDestino = destRows && destRows[0];
    if (!clienteDestino) throw new Error("Cliente comprador/destino não encontrado");
    clienteDestinoNome = clienteDestino.nome;

    // Adicionar cota no destino
    let destEbs: any[] = [];
    if (clienteDestino.embarcacoes) {
      try {
        destEbs = typeof clienteDestino.embarcacoes === 'string' ? JSON.parse(clienteDestino.embarcacoes) : clienteDestino.embarcacoes;
      } catch (e) {
        destEbs = [];
      }
    }
    destEbs.push({
      embarcacaoId: data.embarcacaoId,
      cota: normalizedCota,
      plano: 'normal',
      dataAquisicao: data.dataOperacao || new Date().toISOString().split('T')[0]
    });
    await currentPool.query(
      "UPDATE Clientes SET embarcacoes = ? WHERE id = ?",
      [JSON.stringify(destEbs), targetClientId]
    );
  }

  // 3. Remover cota do cliente de origem
  let origemEbs: any[] = [];
  if (clienteOrigem.embarcacoes) {
    try {
      origemEbs = typeof clienteOrigem.embarcacoes === 'string' ? JSON.parse(clienteOrigem.embarcacoes) : clienteOrigem.embarcacoes;
    } catch (e) {
      origemEbs = [];
    }
  }
  origemEbs = origemEbs.filter((eb: any) => {
    if (!eb || eb.embarcacaoId !== data.embarcacaoId) return true;
    return String(eb.cota || '').trim().toUpperCase() !== normalizedCota;
  });
  await currentPool.query(
    "UPDATE Clientes SET embarcacoes = ? WHERE id = ?",
    [JSON.stringify(origemEbs), data.clienteOrigemId]
  );

  // 4. Reconciliar cotas com a entidade interna El Mexicano
  await reconcileBoatCotasWithMexicano(currentPool, data.embarcacaoId);

  // 5. Gravar no Histórico
  const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const nowIso = new Date().toISOString();
  await currentPool.query(`
    INSERT INTO HistoricoCotas (
      id, embarcacaoId, cota, tipoOperacao, clienteOrigemId, clienteOrigemNome,
      clienteDestinoId, clienteDestinoNome, valor, dataOperacao, observacoes, criadoPor, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    histId,
    data.embarcacaoId,
    normalizedCota,
    isRecompra ? 'recompra' : 'transferencia',
    clienteOrigem.id,
    clienteOrigem.nome,
    targetClientId,
    clienteDestinoNome,
    Number(data.valor) || 0,
    data.dataOperacao || nowIso.split('T')[0],
    data.observacoes || (isRecompra
      ? `Recompra da cota ${normalizedCota} pelo estoque da El Mexicano`
      : `Transferência de titularidade da cota ${normalizedCota} para ${clienteDestinoNome}`),
    data.operadorNome || 'Comercial',
    nowIso
  ]);

  invalidateDbCache();
  return {
    success: true,
    isRecompra,
    cota: normalizedCota,
    embarcacaoId: data.embarcacaoId,
    origem: clienteOrigem.nome,
    destino: clienteDestinoNome
  };
}

export async function getCotasHistorico(embarcacaoId?: string): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const query = embarcacaoId
      ? `SELECT h.*, b.nome AS barcoNome
         FROM HistoricoCotas h
         LEFT JOIN Embarcacoes b ON b.id = h.embarcacaoId
         WHERE h.embarcacaoId = ?
         ORDER BY h.createdAt DESC LIMIT 100`
      : `SELECT h.*, b.nome AS barcoNome
         FROM HistoricoCotas h
         LEFT JOIN Embarcacoes b ON b.id = h.embarcacaoId
         ORDER BY h.createdAt DESC LIMIT 200`;

    const [rows]: any = await currentPool.query(query, embarcacaoId ? [embarcacaoId] : []);
    return rows.map((r: any) => ({
      ...r,
      embarcacaoNome: r.barcoNome || r.embarcacaoId,
      valorNegociado: Number(r.valor) || 0
    }));
  } catch (err) {
    console.error("[getCotasHistorico Error]:", err);
    return [];
  }
}

export async function getFrotaConsolidadaComCotas(): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const todayStr = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();

  // Limpar silenciosamente reservas expiradas
  try {
    await currentPool.query(`
      UPDATE CotasReservadas
      SET status = 'expirada'
      WHERE status = 'ativa' AND expiraEm <= ?
    `, [nowIso]);
  } catch (e) { }

  const [boats]: any = await currentPool.query("SELECT * FROM Embarcacoes");
  const [empRows]: any = await currentPool.query("SELECT * FROM EmbarcacaoEmpresas");
  const [clients]: any = await currentPool.query(`
    SELECT id, nome, telefone, cpf, embarcacaoId, cota, embarcacoes, status
    FROM Clientes WHERE status IS NULL OR status != 'inativo'
  `);
  const [cotasReservadas]: any = await currentPool.query(`
    SELECT * FROM CotasReservadas WHERE status = 'ativa' AND expiraEm > ?
  `, [nowIso]);
  const [reservasHoje]: any = await currentPool.query(`
    SELECT * FROM Reservas WHERE data = ? AND status != 'cancelado'
  `, [todayStr]);
  const [manutencoesAbertas]: any = await currentPool.query(`
    SELECT * FROM Manutencoes
    WHERE status NOT IN ('concluido', 'cancelado', 'reprovado')
      AND (
        COALESCE(modoBloqueio, 'imediato') = 'imediato'
        OR (modoBloqueio = 'na_execucao' AND status = 'em_execucao')
      )
  `);

  const empMap = new Map<string, string[]>();
  empRows.forEach((r: any) => {
    if (!empMap.has(r.embarcacaoId)) empMap.set(r.embarcacaoId, []);
    empMap.get(r.embarcacaoId)!.push(r.empresa);
  });

  let totalEmbarcacoes = 0;
  let totalCotasFrota = 0;
  let cotasDisponiveisEstoqueTotal = 0;
  let cotasEmRepasseTotal = 0;
  let cotasReservadas48hTotal = 0;
  let cotasVendidasTotal = 0;
  let vgvEstoqueDisponivelTotal = 0;

  const frota = boats.map((b: any) => {
    const empresas = empMap.get(b.id) || ['VALE'];
    const totalCotas = Number(b.totalCotas) > 0 ? Number(b.totalCotas) : (b.nome === 'M55' || b.id === 'boat_M55' ? 8 : 4);
    const valorCota = Number(b.valorCota) || 0;
    const isJetDb = b.tipo === 'jet' || `${b.nome || ''} ${b.modelo || ''} ${b.fabricante || ''}`.toUpperCase().includes('JET') || `${b.nome || ''} ${b.modelo || ''}`.toUpperCase().includes('SEA DOO') || `${b.nome || ''} ${b.modelo || ''}`.toUpperCase().includes('RXT') || `${b.nome || ''} ${b.modelo || ''}`.toUpperCase().includes('GTI');
    const taxaAdmMensal = isJetDb ? 350 : (Number(b.taxaAdmMensal) > 0 ? Number(b.taxaAdmMensal) : 2500);

    // Status Operacional na Marina
    const isManutencao = b.emManutencao === 1 || manutencoesAbertas.some((m: any) => m.embarcacaoId === b.id);
    const isNavegandoHoje = reservasHoje.some((r: any) => r.embarcacaoId === b.id);
    const statusMarina = isManutencao ? 'em_manutencao' : (isNavegandoHoje ? 'navegando_hoje' : 'na_marina');

    // Mapear ocupação de clientes reais (não-mexicano)
    const cotistasReaisMap = new Map<string, { clienteId: string; clienteNome: string; emRepasse: boolean; valorRepasse?: number }>();

    clients.forEach((c: any) => {
      if (isInternalMexicanoEntity(c.id) || isInternalMexicanoEntity(c.nome)) return;

      let ebs: any[] = [];
      if (c.embarcacoes) {
        try {
          ebs = typeof c.embarcacoes === 'string' ? JSON.parse(c.embarcacoes) : c.embarcacoes;
        } catch (e) {
          ebs = [];
        }
      }

      if (Array.isArray(ebs) && ebs.length > 0) {
        ebs.forEach((eb: any) => {
          if (eb && eb.embarcacaoId === b.id && eb.cota) {
            const m = String(eb.cota).trim().toUpperCase().match(/(?:COTA|C)?[\s\-_]*0*(\d+)/i);
            const code = m ? `C${parseInt(m[1], 10)}` : String(eb.cota).trim().toUpperCase();
            cotistasReaisMap.set(code, {
              clienteId: c.id,
              clienteNome: c.nome,
              emRepasse: Boolean(eb.emRepasse),
              valorRepasse: eb.valorRepasse ? Number(eb.valorRepasse) : undefined
            });
          }
        });
      } else if (c.embarcacaoId === b.id && c.cota) {
        const m = String(c.cota).trim().toUpperCase().match(/(?:COTA|C)?[\s\-_]*0*(\d+)/i);
        const code = m ? `C${parseInt(m[1], 10)}` : String(c.cota).trim().toUpperCase();
        cotistasReaisMap.set(code, {
          clienteId: c.id,
          clienteNome: c.nome,
          emRepasse: Boolean(c.emRepasse),
          valorRepasse: c.valorRepasse ? Number(c.valorRepasse) : undefined
        });
      }
    });

    // Mapear reservas 48h ativas
    const reservasMap = new Map<string, any>();
    cotasReservadas
      .filter((r: any) => r.embarcacaoId === b.id)
      .forEach((r: any) => {
        const code = String(r.cota).trim().toUpperCase();
        reservasMap.set(code, r);
      });

    // Construir slots C1 até totalCotas
    const slots = [];
    let barcoDisponiveis = 0;
    let barcoRepasse = 0;
    let barcoReservadas = 0;
    let barcoVendidas = 0;

    for (let i = 1; i <= totalCotas; i++) {
      const code = `C${i}`;
      const reserva = reservasMap.get(code);
      const cotista = cotistasReaisMap.get(code);

      if (reserva) {
        barcoReservadas++;
        const expDate = new Date(reserva.expiraEm);
        const diffMs = Math.max(0, expDate.getTime() - Date.now());
        const hours = Math.floor(diffMs / (1000 * 60 * 60));
        const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

        slots.push({
          cota: code,
          status: 'reservada',
          titularNome: `Bloqueado p/ ${reserva.leadNome || 'Lead'}`,
          titularId: reserva.leadId || 'lead_reservado',
          reservaInfo: {
            id: reserva.id,
            leadId: reserva.leadId,
            leadNome: reserva.leadNome,
            vendedorId: reserva.vendedorId,
            vendedorNome: reserva.vendedorNome,
            motivoReserva: reserva.motivoReserva,
            expiraEm: reserva.expiraEm,
            countdownHours: hours,
            countdownMinutes: minutes,
            tempoRestante: `${hours}h ${minutes}m`
          }
        });
      } else if (cotista) {
        if (cotista.emRepasse) {
          barcoRepasse++;
          slots.push({
            cota: code,
            status: 'em_repasse',
            titularNome: `${cotista.clienteNome} (Repasse)`,
            titularId: cotista.clienteId,
            repasseInfo: {
              clienteId: cotista.clienteId,
              clienteNome: cotista.clienteNome,
              valorRepasse: cotista.valorRepasse || valorCota
            }
          });
        } else {
          barcoVendidas++;
          slots.push({
            cota: code,
            status: 'vendida',
            titularNome: cotista.clienteNome,
            titularId: cotista.clienteId
          });
        }
      } else {
        const isValeBoat = empresas.includes('VALE') || empresas.length === 0;
        if (isValeBoat) {
          // Cota em Estoque El Mexicano (Vale Administradora)
          barcoDisponiveis++;
          slots.push({
            cota: code,
            status: 'disponivel_mexicano',
            titularNome: 'El Mexicano (Estoque Próprio)',
            titularId: MEXICANO_INTERNAL_CLIENT_ID
          });
        } else {
          // Marina: cota livre / desocupada, não vinculada à Mexicano
          slots.push({
            cota: code,
            status: 'disponivel',
            titularNome: 'Disponível',
            titularId: ''
          });
        }
      }
    }

    const isValeBoat = empresas.includes('VALE') || empresas.length === 0;
    const taxaOcupacaoPercent = totalCotas > 0
      ? Math.round(((barcoVendidas + barcoReservadas) / totalCotas) * 100)
      : 0;

    totalEmbarcacoes++;
    totalCotasFrota += totalCotas;
    if (isValeBoat) {
      cotasDisponiveisEstoqueTotal += barcoDisponiveis;
      vgvEstoqueDisponivelTotal += barcoDisponiveis * valorCota;
    }
    cotasEmRepasseTotal += barcoRepasse;
    cotasReservadas48hTotal += barcoReservadas;
    cotasVendidasTotal += barcoVendidas;

    let parsedAcessorios = undefined;
    if (b.acessorios) {
      try {
        parsedAcessorios = typeof b.acessorios === 'string' ? JSON.parse(b.acessorios) : b.acessorios;
      } catch (e) { }
    }

    let fotosList: string[] = [];
    if (b.fotos) {
      try {
        const parsedFotos = typeof b.fotos === 'string' ? JSON.parse(b.fotos) : b.fotos;
        if (Array.isArray(parsedFotos)) {
          parsedFotos.forEach((f: any) => {
            if (f && typeof f === 'string' && !fotosList.includes(f)) fotosList.push(f);
          });
        }
      } catch { }
    }
    if (fotosList.length === 0 && parsedAcessorios && Array.isArray((parsedAcessorios as any).fotos)) {
      (parsedAcessorios as any).fotos.forEach((f: any) => {
        if (f && typeof f === 'string' && !fotosList.includes(f)) fotosList.push(f);
      });
    }
    if (b.imagemUrl && !fotosList.includes(b.imagemUrl)) {
      fotosList = [b.imagemUrl, ...fotosList];
    }
    const effectiveImagemUrl = b.imagemUrl || fotosList[0] || undefined;
    const effectiveDescricao = b.descricaoComercial || (parsedAcessorios && (parsedAcessorios as any).descricaoComercial) || undefined;
    const effectiveComprimento = b.comprimento || b.tamanho || (parsedAcessorios && ((parsedAcessorios as any).comprimento || (parsedAcessorios as any).tamanho)) || '';

    return {
      ...b,
      empresas,
      totalCotas,
      valorCota,
      taxaAdmMensal,
      statusMarina,
      tamanho: effectiveComprimento,
      comprimento: effectiveComprimento,
      imagemUrl: effectiveImagemUrl,
      fotos: fotosList,
      descricaoComercial: effectiveDescricao,
      acessorios: parsedAcessorios,
      emManutencao: isManutencao,
      navegandoHoje: isNavegandoHoje,
      cotasDisponiveisEstoque: barcoDisponiveis,
      cotasEmRepasse: barcoRepasse,
      cotasReservadas48h: barcoReservadas,
      cotasVendidas: barcoVendidas,
      taxaOcupacaoPercent,
      slots
    };
  });

  const taxaOcupacaoFrotaPercent = totalCotasFrota > 0
    ? Math.round((cotasVendidasTotal / totalCotasFrota) * 100)
    : 0;

  return {
    kpis: {
      totalEmbarcacoes,
      totalCotasFrota,
      cotasDisponiveisEstoque: cotasDisponiveisEstoqueTotal,
      vgvEstoqueDisponivel: vgvEstoqueDisponivelTotal,
      cotasReservadas48h: cotasReservadas48hTotal,
      cotasEmRepasse: cotasEmRepasseTotal,
      cotasVendidas: cotasVendidasTotal,
      taxaOcupacaoFrotaPercent
    },
    frota
  };
}

// -------------------------------------------------------------------------
// PERMUTAS (TRADE-IN)
// -------------------------------------------------------------------------

export async function getAllPermutas(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const [rows]: any = await currentPool.query(`
      SELECT * FROM Permutas ORDER BY createdAt DESC
    `);
    return rows.map((r: any) => {
      let fotos = [];
      let documentos = [];
      try { if (r.fotos) fotos = JSON.parse(r.fotos); } catch { }
      try { if (r.documentos) documentos = JSON.parse(r.documentos); } catch { }
      return {
        ...r,
        fotos,
        documentos,
        valorPropostoCliente: Number(r.valorPropostoCliente) || 0,
        valorAprovadoDiretoria: r.valorAprovadoDiretoria !== null ? Number(r.valorAprovadoDiretoria) : null
      };
    });
  } catch (err) {
    console.error("[getAllPermutas Error]:", err);
    return [];
  }
}

export async function upsertPermuta(data: any): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const id = data.id || `perm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const createdAt = data.createdAt || new Date().toISOString();
  const fotosStr = data.fotos ? JSON.stringify(data.fotos) : null;
  const docsStr = data.documentos ? JSON.stringify(data.documentos) : null;

  await currentPool.query(`
    INSERT INTO Permutas (
      id, propostaId, leadId, leadNome, tipoBem, marcaModelo, ano,
      valorPropostoCliente, valorAprovadoDiretoria, statusAvaliacao,
      motivoAvaliacao, avaliadoPor, avaliadoEm, fotos, documentos, observacoes, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      tipoBem = VALUES(tipoBem),
      marcaModelo = VALUES(marcaModelo),
      ano = VALUES(ano),
      valorPropostoCliente = VALUES(valorPropostoCliente),
      valorAprovadoDiretoria = VALUES(valorAprovadoDiretoria),
      statusAvaliacao = VALUES(statusAvaliacao),
      motivoAvaliacao = VALUES(motivoAvaliacao),
      avaliadoPor = VALUES(avaliadoPor),
      avaliadoEm = VALUES(avaliadoEm),
      fotos = VALUES(fotos),
      documentos = VALUES(documentos),
      observacoes = VALUES(observacoes)
  `, [
    id,
    data.propostaId || null,
    data.leadId || null,
    data.leadNome || null,
    data.tipoBem || 'lancha',
    data.marcaModelo,
    data.ano || null,
    data.valorPropostoCliente || 0,
    data.valorAprovadoDiretoria || null,
    data.statusAvaliacao || 'aguardando_avaliacao',
    data.motivoAvaliacao || null,
    data.avaliadoPor || null,
    data.avaliadoEm || null,
    fotosStr,
    docsStr,
    data.observacoes || null,
    createdAt
  ]);

  const all = await getAllPermutas();
  return all.find(p => p.id === id);
}

export async function avaliarPermutaDiretoria(id: string, payload: {
  valorAprovadoDiretoria?: number;
  statusAvaliacao: 'aprovado' | 'recusado';
  motivoAvaliacao?: string;
  avaliadoPor?: string;
}): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const nowIso = new Date().toISOString();
  await currentPool.query(`
    UPDATE Permutas
    SET valorAprovadoDiretoria = ?,
        statusAvaliacao = ?,
        motivoAvaliacao = ?,
        avaliadoPor = ?,
        avaliadoEm = ?
    WHERE id = ?
  `, [
    payload.valorAprovadoDiretoria || null,
    payload.statusAvaliacao,
    payload.motivoAvaliacao || null,
    payload.avaliadoPor || 'Diretoria El Mexicano',
    nowIso,
    id
  ]);

  const all = await getAllPermutas();
  return all.find(p => p.id === id);
}

// -------------------------------------------------------------------------
// CHECK-IN VISITAS & TEST DRIVES
// -------------------------------------------------------------------------

export async function getAllCheckinsVisita(): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];
  try {
    const [rows]: any = await currentPool.query(`
      SELECT c.*, b.nome AS barcoNome
      FROM CheckinVisitas c
      LEFT JOIN Embarcacoes b ON b.id = c.embarcacaoId
      ORDER BY c.createdAt DESC
    `);
    return rows.map((r: any) => ({
      ...r,
      embarcacaoNome: r.barcoNome || r.embarcacaoId,
      compareceu: Boolean(r.compareceu)
    }));
  } catch (err) {
    console.error("[getAllCheckinsVisita Error]:", err);
    return [];
  }
}

export async function createCheckinVisita(data: any): Promise<any> {
  const currentPool = getDbPool();
  if (!currentPool) throw new Error("DB offline");

  const id = `chk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const createdAt = new Date().toISOString();

  await currentPool.query(`
    INSERT INTO CheckinVisitas (
      id, reservaId, leadId, embarcacaoId, vendedorId, dataVisita,
      compareceu, avaliacaoLead, feedbackLead, proximosPassos, temperaturaLead, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    id,
    data.reservaId || null,
    data.leadId || null,
    data.embarcacaoId,
    data.vendedorId || null,
    data.dataVisita || createdAt.split('T')[0],
    data.compareceu ? 1 : 0,
    data.avaliacaoLead || 5,
    data.feedbackLead || null,
    data.proximosPassos || null,
    data.temperaturaLead || 'quente',
    createdAt
  ]);

  // Se vinculado a um lead, adiciona na timeline
  if (data.leadId) {
    try {
      const compStr = data.compareceu ? 'Compareceu ao Test Drive / Visita' : 'Não compareceu ao Test Drive';
      await addLeadTimelineEvent(data.leadId, {
        tipo: 'visita_sea_trial',
        titulo: `Check-in de Test Drive: ${compStr}`,
        descricao: `Temperatura: ${data.temperaturaLead || 'quente'} | Avaliação: ${data.avaliacaoLead || 5}/5. Feedback: ${data.feedbackLead || 'Sem observações'}`,
        autorNome: data.vendedorNome || 'Comercial'
      });
    } catch { }
  }

  const all = await getAllCheckinsVisita();
  return all.find(c => c.id === id);
}

// ----------------------------------------------------
// Notificações Logs (Robô Inteligente de WhatsApp)
// ----------------------------------------------------
export async function logNotificacao(data: {
  tipo: 'reserva_confirmacao' | 'reserva_confirmacao_debito' | 'financeiro_lancamento' | 'manutencao_aprovacao' | 'manutencao_status';
  referenciaId: string;
  clienteId: string;
  clienteNome?: string;
  telefone: string;
  horarioSlot?: string;
  mensagem?: string;
  status?: 'sucesso' | 'erro';
  erro?: string;
}) {
  const currentPool = getDbPool();
  if (!currentPool) return null;

  const id = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  // Salva timestamp alinhado à data de Brasília no prefixo YYYY-MM-DD para filtros diários exatos
  const brDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const brTime = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(new Date());
  const createdAt = `${brDate}T${brTime}-03:00`;

  await currentPool.query(
    `INSERT INTO NotificacoesLogs (id, tipo, referenciaId, clienteId, clienteNome, telefone, horarioSlot, mensagem, status, erro, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.tipo,
      data.referenciaId,
      data.clienteId,
      data.clienteNome || null,
      data.telefone,
      data.horarioSlot || null,
      data.mensagem || null,
      data.status || 'sucesso',
      data.erro || null,
      createdAt
    ]
  );

  return { id, createdAt, ...data };
}

export async function getNotificacoesLogs(limit = 100): Promise<any[]> {
  const currentPool = getDbPool();
  if (!currentPool) return [];

  const [rows] = await currentPool.query(
    `SELECT * FROM NotificacoesLogs ORDER BY createdAt DESC LIMIT ?`,
    [Number(limit) || 100]
  );
  return rows as any[];
}

export async function hasNotificacaoLog(
  tipo: string,
  referenciaId: string,
  horarioSlot?: string,
  datePrefix?: string
): Promise<boolean> {
  const currentPool = getDbPool();
  if (!currentPool) return false;

  let query = `SELECT id FROM NotificacoesLogs WHERE referenciaId = ? AND status = 'sucesso'`;
  const params: any[] = [referenciaId];

  if (tipo === 'reserva_confirmacao' || tipo === 'reserva_confirmacao_debito') {
    query += ` AND tipo IN ('reserva_confirmacao', 'reserva_confirmacao_debito')`;
  } else {
    query += ` AND tipo = ?`;
    params.push(tipo);
  }

  if (horarioSlot) {
    query += ` AND horarioSlot = ?`;
    params.push(horarioSlot);
  }

  if (datePrefix) {
    query += ` AND createdAt LIKE ?`;
    params.push(`${datePrefix}%`);
  }

  query += ` LIMIT 1`;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const [rows] = await currentPool.query(query, params);
      return (rows as any[]).length > 0;
    } catch (err) {
      if (attempt === 0 && isTransientDbNetworkError(err)) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw err;
    }
  }
  return false;
}

// ==========================================
// MÓDULO DE CONTROLE DE ATIVIDADES OPERACIONAIS (MARINHEIROS & SERVIÇOS GERAIS)
// ==========================================

let atividadesTablesEnsured = false;
const memoryAtividadesProgramadas: any[] = [];
const memoryAtividadesOperacionais: any[] = [];

const ATIVIDADES_PROG_ALTERS = [
  "ALTER TABLE AtividadesProgramadas ADD COLUMN exigenciaFoto VARCHAR(30) NULL",
  "ALTER TABLE AtividadesProgramadas ADD COLUMN etapasPadrao JSON NULL",
];

const ATIVIDADES_OP_ALTERS = [
  "ALTER TABLE AtividadesOperacionais ADD COLUMN exigenciaFoto VARCHAR(30) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN fotosAntes JSON NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN fotosDepois JSON NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN etapas JSON NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN pausadoEm VARCHAR(50) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN tempoPausadoSegundos INT NOT NULL DEFAULT 0",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN motivoPausa VARCHAR(255) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN duracaoBrutaSegundos INT NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN validacaoStatus VARCHAR(30) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN validadoPor VARCHAR(120) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN validadoEm VARCHAR(50) NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN observacaoValidacao TEXT NULL",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN contagemRefacoes INT NOT NULL DEFAULT 0",
  "ALTER TABLE AtividadesOperacionais ADD COLUMN historicoEventos JSON NULL",
];

function parseJsonArray<T = any>(val: any): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch { }
  }
  return [];
}

function getTodayBrazilYmd(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

async function ensureAtividadesOperacionaisTables(connOverride?: any): Promise<boolean> {
  const executor = connOverride || getDbPool();
  if (!executor) return false;
  if (atividadesTablesEnsured && !connOverride) return true;
  try {
    await executor.query(`
      CREATE TABLE IF NOT EXISTS AtividadesProgramadas (
        id VARCHAR(80) PRIMARY KEY,
        titulo VARCHAR(255) NOT NULL,
        descricao TEXT NULL,
        classeDestino VARCHAR(50) NOT NULL,
        funcionarioDestinoId VARCHAR(80) NULL,
        funcionarioDestinoNome VARCHAR(255) NULL,
        embarcacaoId VARCHAR(80) NULL,
        embarcacaoNome VARCHAR(255) NULL,
        setorLocal VARCHAR(120) NULL,
        prioridade VARCHAR(30) NOT NULL DEFAULT 'normal',
        frequencia VARCHAR(30) NOT NULL DEFAULT 'diaria',
        diasSemana JSON NULL,
        diaMes INT NULL,
        dataInicio VARCHAR(20) NOT NULL,
        horarioLimite VARCHAR(20) NULL,
        tempoEstimadoMinutos INT NULL,
        fotoObrigatoria TINYINT(1) NOT NULL DEFAULT 0,
        exigenciaFoto VARCHAR(30) NULL,
        etapasPadrao JSON NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        criadoPor VARCHAR(120) NOT NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL,
        INDEX idx_atv_prog_classe (classeDestino),
        INDEX idx_atv_prog_ativo (ativo)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await executor.query(`
      CREATE TABLE IF NOT EXISTS AtividadesOperacionais (
        id VARCHAR(120) PRIMARY KEY,
        programacaoId VARCHAR(80) NULL,
        titulo VARCHAR(255) NOT NULL,
        descricao TEXT NULL,
        classeDestino VARCHAR(50) NOT NULL,
        funcionarioDestinoId VARCHAR(80) NULL,
        funcionarioDestinoNome VARCHAR(255) NULL,
        embarcacaoId VARCHAR(80) NULL,
        embarcacaoNome VARCHAR(255) NULL,
        setorLocal VARCHAR(120) NULL,
        prioridade VARCHAR(30) NOT NULL DEFAULT 'normal',
        frequenciaOrigem VARCHAR(30) NOT NULL DEFAULT 'avulsa',
        dataProgramada VARCHAR(20) NOT NULL,
        horarioLimite VARCHAR(20) NULL,
        tempoEstimadoMinutos INT NULL,
        fotoObrigatoria TINYINT(1) NOT NULL DEFAULT 0,
        exigenciaFoto VARCHAR(30) NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'pendente',
        iniciadoEm VARCHAR(50) NULL,
        concluidoEm VARCHAR(50) NULL,
        pausadoEm VARCHAR(50) NULL,
        tempoPausadoSegundos INT NOT NULL DEFAULT 0,
        motivoPausa VARCHAR(255) NULL,
        duracaoSegundos INT NULL,
        duracaoBrutaSegundos INT NULL,
        executadoPorId VARCHAR(80) NULL,
        executadoPorNome VARCHAR(255) NULL,
        fotoConferenciaUrl TEXT NULL,
        fotosAntes JSON NULL,
        fotosDepois JSON NULL,
        etapas JSON NULL,
        observacaoExecucao TEXT NULL,
        validacaoStatus VARCHAR(30) NULL,
        validadoPor VARCHAR(120) NULL,
        validadoEm VARCHAR(50) NULL,
        observacaoValidacao TEXT NULL,
        contagemRefacoes INT NOT NULL DEFAULT 0,
        historicoEventos JSON NULL,
        criadoPor VARCHAR(120) NOT NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NOT NULL,
        INDEX idx_atv_op_data (dataProgramada),
        INDEX idx_atv_op_classe (classeDestino),
        INDEX idx_atv_op_status (status),
        INDEX idx_atv_op_prog (programacaoId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    for (const stmt of [...ATIVIDADES_PROG_ALTERS, ...ATIVIDADES_OP_ALTERS]) {
      try {
        await executor.query(stmt);
      } catch (alterErr: any) {
        if (alterErr?.errno !== 1060 && alterErr?.code !== 'ER_DUP_FIELDNAME') {
          console.warn(`[ensureAtividadesOperacionaisTables] Falha ao executar migração (${stmt}):`, alterErr?.message || alterErr);
        }
      }
    }

    atividadesTablesEnsured = true;
    return true;
  } catch (err) {
    console.warn("[ensureAtividadesOperacionaisTables] Warning:", err);
    return false;
  }
}

function resolveExigenciaFotoRow(row: any): 'nenhuma' | 'depois' | 'antes_e_depois' {
  if (row.exigenciaFoto === 'antes_e_depois' || row.exigenciaFoto === 'depois' || row.exigenciaFoto === 'nenhuma') {
    return row.exigenciaFoto;
  }
  return row.fotoObrigatoria ? 'depois' : 'nenhuma';
}

function mapRowToProgramacao(row: any): any {
  const diasSemana = parseJsonArray<any>(row.diasSemana).map((n: any) => Number(n));
  const etapasPadrao = parseJsonArray<string>(row.etapasPadrao)
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const exigenciaFoto = resolveExigenciaFotoRow(row);
  return {
    id: row.id,
    titulo: row.titulo,
    descricao: row.descricao || '',
    classeDestino: row.classeDestino || 'marinheiro',
    funcionarioDestinoId: row.funcionarioDestinoId || null,
    funcionarioDestinoNome: row.funcionarioDestinoNome || null,
    embarcacaoId: row.embarcacaoId || null,
    embarcacaoNome: row.embarcacaoNome || null,
    setorLocal: row.setorLocal || null,
    prioridade: row.prioridade || 'normal',
    frequencia: row.frequencia || 'diaria',
    diasSemana,
    diaMes: row.diaMes != null ? Number(row.diaMes) : null,
    dataInicio: row.dataInicio,
    horarioLimite: row.horarioLimite || null,
    tempoEstimadoMinutos: row.tempoEstimadoMinutos != null ? Number(row.tempoEstimadoMinutos) : null,
    fotoObrigatoria: exigenciaFoto !== 'nenhuma',
    exigenciaFoto,
    etapasPadrao,
    ativo: row.ativo === undefined ? true : Boolean(row.ativo),
    criadoPor: row.criadoPor || 'Admin',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapRowToAtividadeOperacional(row: any): any {
  const exigenciaFoto = resolveExigenciaFotoRow(row);
  const fotosAntes = parseJsonArray<any>(row.fotosAntes);
  let fotosDepois = parseJsonArray<any>(row.fotosDepois);
  if (fotosDepois.length === 0 && row.fotoConferenciaUrl) {
    fotosDepois = [
      {
        id: 'legacy_after',
        url: row.fotoConferenciaUrl,
        capturadaEm: row.concluidoEm || row.updatedAt || row.createdAt || new Date().toISOString(),
        capturadaPor: row.executadoPorNome || null,
      },
    ];
  }
  const etapas = parseJsonArray<any>(row.etapas).map((et: any, idx: number) => ({
    id: et?.id || `etapa_${idx + 1}`,
    titulo: String(et?.titulo || '').trim(),
    concluida: Boolean(et?.concluida),
    concluidaEm: et?.concluidaEm || null,
    concluidaPor: et?.concluidaPor || null,
  })).filter((et: any) => Boolean(et.titulo));

  const status = row.status || 'pendente';
  const validacaoStatus = row.validacaoStatus || (status === 'concluida' ? 'pendente' : null);

  return {
    id: row.id,
    programacaoId: row.programacaoId || null,
    titulo: row.titulo,
    descricao: row.descricao || '',
    classeDestino: row.classeDestino || 'marinheiro',
    funcionarioDestinoId: row.funcionarioDestinoId || null,
    funcionarioDestinoNome: row.funcionarioDestinoNome || null,
    embarcacaoId: row.embarcacaoId || null,
    embarcacaoNome: row.embarcacaoNome || null,
    setorLocal: row.setorLocal || null,
    prioridade: row.prioridade || 'normal',
    frequenciaOrigem: row.frequenciaOrigem || 'avulsa',
    dataProgramada: row.dataProgramada,
    horarioLimite: row.horarioLimite || null,
    tempoEstimadoMinutos: row.tempoEstimadoMinutos != null ? Number(row.tempoEstimadoMinutos) : null,
    fotoObrigatoria: exigenciaFoto !== 'nenhuma',
    exigenciaFoto,
    status,
    iniciadoEm: row.iniciadoEm || null,
    concluidoEm: row.concluidoEm || null,
    pausadoEm: row.pausadoEm || null,
    tempoPausadoSegundos: row.tempoPausadoSegundos != null ? Number(row.tempoPausadoSegundos) : 0,
    motivoPausa: row.motivoPausa || null,
    duracaoSegundos: row.duracaoSegundos != null ? Number(row.duracaoSegundos) : null,
    duracaoBrutaSegundos: row.duracaoBrutaSegundos != null ? Number(row.duracaoBrutaSegundos) : null,
    executadoPorId: row.executadoPorId || null,
    executadoPorNome: row.executadoPorNome || null,
    fotoConferenciaUrl: row.fotoConferenciaUrl || fotosDepois[0]?.url || null,
    fotosAntes,
    fotosDepois,
    etapas,
    observacaoExecucao: row.observacaoExecucao || null,
    validacaoStatus,
    validadoPor: row.validadoPor || null,
    validadoEm: row.validadoEm || null,
    observacaoValidacao: row.observacaoValidacao || null,
    contagemRefacoes: row.contagemRefacoes != null ? Number(row.contagemRefacoes) : 0,
    historicoEventos: parseJsonArray<any>(row.historicoEventos),
    criadoPor: row.criadoPor || 'Admin',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function doesProgramacaoMatchDate(prog: any, dateStr: string): boolean {
  if (!prog || !prog.ativo) return false;
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const startStr = prog.dataInicio || dateStr;
  if (dateStr < startStr) return false;

  const targetDate = new Date(`${dateStr}T12:00:00`);
  const startDate = new Date(`${startStr}T12:00:00`);
  if (isNaN(targetDate.getTime()) || isNaN(startDate.getTime())) return false;

  const freq = prog.frequencia;
  if (freq === 'diaria') {
    return true;
  }
  if (freq === 'semanal') {
    const dow = targetDate.getDay();
    if (Array.isArray(prog.diasSemana) && prog.diasSemana.length > 0) {
      return prog.diasSemana.map((n: any) => Number(n)).includes(dow);
    }
    return dow === startDate.getDay();
  }
  if (freq === 'quinzenal') {
    const diffMs = targetDate.getTime() - startDate.getTime();
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays % 14 === 0;
  }
  if (freq === 'mensal') {
    const desiredDay = prog.diaMes ? Number(prog.diaMes) : startDate.getDate();
    const lastDayOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0).getDate();
    const effectiveDay = Math.min(desiredDay, lastDayOfMonth);
    return targetDate.getDate() === effectiveDay;
  }
  return false;
}

export async function getAllAtividadesProgramadas(): Promise<any[]> {
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    return [...memoryAtividadesProgramadas].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  const [rows] = await currentPool.query(`SELECT * FROM AtividadesProgramadas ORDER BY createdAt DESC`);
  return (rows as any[]).map(mapRowToProgramacao);
}

export async function upsertAtividadeProgramada(data: any): Promise<any> {
  const now = new Date().toISOString();
  const record = mapRowToProgramacao({
    ...data,
    id: data.id || `prog_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    createdAt: data.createdAt || now,
    updatedAt: now,
  });

  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    const idx = memoryAtividadesProgramadas.findIndex(p => p.id === record.id);
    if (idx >= 0) memoryAtividadesProgramadas[idx] = record;
    else memoryAtividadesProgramadas.unshift(record);
    return record;
  }

  await currentPool.query(
    `INSERT INTO AtividadesProgramadas (
      id, titulo, descricao, classeDestino, funcionarioDestinoId, funcionarioDestinoNome,
      embarcacaoId, embarcacaoNome, setorLocal, prioridade, frequencia, diasSemana, diaMes,
      dataInicio, horarioLimite, tempoEstimadoMinutos, fotoObrigatoria, exigenciaFoto, etapasPadrao,
      ativo, criadoPor, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      titulo = VALUES(titulo),
      descricao = VALUES(descricao),
      classeDestino = VALUES(classeDestino),
      funcionarioDestinoId = VALUES(funcionarioDestinoId),
      funcionarioDestinoNome = VALUES(funcionarioDestinoNome),
      embarcacaoId = VALUES(embarcacaoId),
      embarcacaoNome = VALUES(embarcacaoNome),
      setorLocal = VALUES(setorLocal),
      prioridade = VALUES(prioridade),
      frequencia = VALUES(frequencia),
      diasSemana = VALUES(diasSemana),
      diaMes = VALUES(diaMes),
      dataInicio = VALUES(dataInicio),
      horarioLimite = VALUES(horarioLimite),
      tempoEstimadoMinutos = VALUES(tempoEstimadoMinutos),
      fotoObrigatoria = VALUES(fotoObrigatoria),
      exigenciaFoto = VALUES(exigenciaFoto),
      etapasPadrao = VALUES(etapasPadrao),
      ativo = VALUES(ativo),
      updatedAt = VALUES(updatedAt)`,
    [
      record.id,
      record.titulo,
      record.descricao || null,
      record.classeDestino,
      record.funcionarioDestinoId || null,
      record.funcionarioDestinoNome || null,
      record.embarcacaoId || null,
      record.embarcacaoNome || null,
      record.setorLocal || null,
      record.prioridade || 'normal',
      record.frequencia || 'diaria',
      JSON.stringify(record.diasSemana || []),
      record.diaMes || null,
      record.dataInicio,
      record.horarioLimite || null,
      record.tempoEstimadoMinutos || null,
      record.fotoObrigatoria ? 1 : 0,
      record.exigenciaFoto || 'nenhuma',
      JSON.stringify(record.etapasPadrao || []),
      record.ativo ? 1 : 0,
      record.criadoPor || 'Admin',
      record.createdAt,
      record.updatedAt,
    ]
  );

  return record;
}

export async function deleteAtividadeProgramada(id: string): Promise<void> {
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    const idx = memoryAtividadesProgramadas.findIndex(p => p.id === id);
    if (idx >= 0) memoryAtividadesProgramadas.splice(idx, 1);
    return;
  }
  await currentPool.query(`DELETE FROM AtividadesProgramadas WHERE id = ?`, [id]);
}

export async function materializeProgramacoesForDate(dateStr: string): Promise<void> {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
  const programacoes = await getAllAtividadesProgramadas();
  const matching = programacoes.filter(p => doesProgramacaoMatchDate(p, dateStr));
  if (matching.length === 0) return;

  const now = new Date().toISOString();
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();

  for (const prog of matching) {
    const instanceId = `atv_${prog.id}_${dateStr}`;
    const etapas = (Array.isArray(prog.etapasPadrao) ? prog.etapasPadrao : []).map((t: string, idx: number) => ({
      id: `etapa_${idx + 1}`,
      titulo: t,
      concluida: false,
      concluidaEm: null,
      concluidaPor: null,
    }));
    const historicoInicial = [
      {
        id: `evt_mat_${dateStr}`,
        tipo: 'criada',
        timestamp: now,
        atorNome: prog.criadoPor || 'Sistema',
        detalhe: `Gerada automaticamente da rotina ${prog.frequencia}`,
      },
    ];

    if (!hasDb || !currentPool) {
      const exists = memoryAtividadesOperacionais.some(a => a.id === instanceId);
      if (!exists) {
        memoryAtividadesOperacionais.push(mapRowToAtividadeOperacional({
          id: instanceId,
          programacaoId: prog.id,
          titulo: prog.titulo,
          descricao: prog.descricao,
          classeDestino: prog.classeDestino,
          funcionarioDestinoId: prog.funcionarioDestinoId,
          funcionarioDestinoNome: prog.funcionarioDestinoNome,
          embarcacaoId: prog.embarcacaoId,
          embarcacaoNome: prog.embarcacaoNome,
          setorLocal: prog.setorLocal,
          prioridade: prog.prioridade,
          frequenciaOrigem: prog.frequencia,
          dataProgramada: dateStr,
          horarioLimite: prog.horarioLimite,
          tempoEstimadoMinutos: prog.tempoEstimadoMinutos,
          fotoObrigatoria: prog.fotoObrigatoria,
          exigenciaFoto: prog.exigenciaFoto,
          etapas,
          historicoEventos: historicoInicial,
          status: 'pendente',
          criadoPor: prog.criadoPor,
          createdAt: now,
          updatedAt: now,
        }));
      }
    } else {
      await currentPool.query(
        `INSERT IGNORE INTO AtividadesOperacionais (
          id, programacaoId, titulo, descricao, classeDestino, funcionarioDestinoId, funcionarioDestinoNome,
          embarcacaoId, embarcacaoNome, setorLocal, prioridade, frequenciaOrigem, dataProgramada,
          horarioLimite, tempoEstimadoMinutos, fotoObrigatoria, exigenciaFoto, etapas, historicoEventos,
          status, criadoPor, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?, ?, ?)`,
        [
          instanceId,
          prog.id,
          prog.titulo,
          prog.descricao || null,
          prog.classeDestino,
          prog.funcionarioDestinoId || null,
          prog.funcionarioDestinoNome || null,
          prog.embarcacaoId || null,
          prog.embarcacaoNome || null,
          prog.setorLocal || null,
          prog.prioridade || 'normal',
          prog.frequencia || 'diaria',
          dateStr,
          prog.horarioLimite || null,
          prog.tempoEstimadoMinutos || null,
          prog.fotoObrigatoria ? 1 : 0,
          prog.exigenciaFoto || (prog.fotoObrigatoria ? 'depois' : 'nenhuma'),
          JSON.stringify(etapas),
          JSON.stringify(historicoInicial),
          prog.criadoPor || 'Admin',
          now,
          now,
        ]
      );
    }
  }
}

export async function getAtividadesOperacionaisByDate(dateStr?: string, classeDestino?: string): Promise<any[]> {
  if (dateStr) {
    await materializeProgramacoesForDate(dateStr);
  }
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    return memoryAtividadesOperacionais
      .filter(a => (!dateStr || a.dataProgramada === dateStr) && (!classeDestino || a.classeDestino === classeDestino))
      .sort((a, b) => (a.horarioLimite || '99:99').localeCompare(b.horarioLimite || '99:99'));
  }

  let sql = `SELECT * FROM AtividadesOperacionais WHERE 1=1`;
  const params: any[] = [];
  if (dateStr) {
    sql += ` AND dataProgramada = ?`;
    params.push(dateStr);
  }
  if (classeDestino) {
    sql += ` AND classeDestino = ?`;
    params.push(classeDestino);
  }
  sql += ` ORDER BY COALESCE(horarioLimite, '99:99') ASC, createdAt DESC`;
  const [rows] = await currentPool.query(sql, params);
  return (rows as any[]).map(mapRowToAtividadeOperacional);
}

export async function getAtividadesOperacionaisByRange(
  dataInicio: string,
  dataFim: string,
  classeDestino?: string
): Promise<any[]> {
  const todayStr = getTodayBrazilYmd();
  if (todayStr >= dataInicio && todayStr <= dataFim) {
    await materializeProgramacoesForDate(todayStr);
  }
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    return memoryAtividadesOperacionais
      .filter(
        a =>
          a.dataProgramada >= dataInicio &&
          a.dataProgramada <= dataFim &&
          (!classeDestino || a.classeDestino === classeDestino)
      )
      .sort((a, b) => b.dataProgramada.localeCompare(a.dataProgramada));
  }

  let sql = `SELECT * FROM AtividadesOperacionais WHERE dataProgramada >= ? AND dataProgramada <= ?`;
  const params: any[] = [dataInicio, dataFim];
  if (classeDestino) {
    sql += ` AND classeDestino = ?`;
    params.push(classeDestino);
  }
  sql += ` ORDER BY dataProgramada DESC, COALESCE(horarioLimite, '99:99') ASC`;
  const [rows] = await currentPool.query(sql, params);
  return (rows as any[]).map(mapRowToAtividadeOperacional);
}

export async function getAtividadeOperacionalById(id: string): Promise<any | null> {
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    return memoryAtividadesOperacionais.find(a => a.id === id) || null;
  }
  const [rows] = await currentPool.query(`SELECT * FROM AtividadesOperacionais WHERE id = ? LIMIT 1`, [id]);
  const r = (rows as any[])[0];
  return r ? mapRowToAtividadeOperacional(r) : null;
}

export async function upsertAtividadeOperacional(data: any): Promise<any> {
  const now = new Date().toISOString();
  const record = mapRowToAtividadeOperacional({
    ...data,
    id: data.id || `atv_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    createdAt: data.createdAt || now,
    updatedAt: now,
  });

  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    const idx = memoryAtividadesOperacionais.findIndex(a => a.id === record.id);
    if (idx >= 0) memoryAtividadesOperacionais[idx] = record;
    else memoryAtividadesOperacionais.unshift(record);
    return record;
  }

  await currentPool.query(
    `INSERT INTO AtividadesOperacionais (
      id, programacaoId, titulo, descricao, classeDestino, funcionarioDestinoId, funcionarioDestinoNome,
      embarcacaoId, embarcacaoNome, setorLocal, prioridade, frequenciaOrigem, dataProgramada,
      horarioLimite, tempoEstimadoMinutos, fotoObrigatoria, exigenciaFoto, status, iniciadoEm, concluidoEm,
      pausadoEm, tempoPausadoSegundos, motivoPausa, duracaoSegundos, duracaoBrutaSegundos,
      executadoPorId, executadoPorNome, fotoConferenciaUrl, fotosAntes, fotosDepois, etapas,
      observacaoExecucao, validacaoStatus, validadoPor, validadoEm, observacaoValidacao,
      contagemRefacoes, historicoEventos, criadoPor, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      titulo = VALUES(titulo),
      descricao = VALUES(descricao),
      classeDestino = VALUES(classeDestino),
      funcionarioDestinoId = VALUES(funcionarioDestinoId),
      funcionarioDestinoNome = VALUES(funcionarioDestinoNome),
      embarcacaoId = VALUES(embarcacaoId),
      embarcacaoNome = VALUES(embarcacaoNome),
      setorLocal = VALUES(setorLocal),
      prioridade = VALUES(prioridade),
      frequenciaOrigem = VALUES(frequenciaOrigem),
      dataProgramada = VALUES(dataProgramada),
      horarioLimite = VALUES(horarioLimite),
      tempoEstimadoMinutos = VALUES(tempoEstimadoMinutos),
      fotoObrigatoria = VALUES(fotoObrigatoria),
      exigenciaFoto = VALUES(exigenciaFoto),
      status = VALUES(status),
      iniciadoEm = VALUES(iniciadoEm),
      concluidoEm = VALUES(concluidoEm),
      pausadoEm = VALUES(pausadoEm),
      tempoPausadoSegundos = VALUES(tempoPausadoSegundos),
      motivoPausa = VALUES(motivoPausa),
      duracaoSegundos = VALUES(duracaoSegundos),
      duracaoBrutaSegundos = VALUES(duracaoBrutaSegundos),
      executadoPorId = VALUES(executadoPorId),
      executadoPorNome = VALUES(executadoPorNome),
      fotoConferenciaUrl = VALUES(fotoConferenciaUrl),
      fotosAntes = VALUES(fotosAntes),
      fotosDepois = VALUES(fotosDepois),
      etapas = VALUES(etapas),
      observacaoExecucao = VALUES(observacaoExecucao),
      validacaoStatus = VALUES(validacaoStatus),
      validadoPor = VALUES(validadoPor),
      validadoEm = VALUES(validadoEm),
      observacaoValidacao = VALUES(observacaoValidacao),
      contagemRefacoes = VALUES(contagemRefacoes),
      historicoEventos = VALUES(historicoEventos),
      updatedAt = VALUES(updatedAt)`,
    [
      record.id,
      record.programacaoId || null,
      record.titulo,
      record.descricao || null,
      record.classeDestino,
      record.funcionarioDestinoId || null,
      record.funcionarioDestinoNome || null,
      record.embarcacaoId || null,
      record.embarcacaoNome || null,
      record.setorLocal || null,
      record.prioridade || 'normal',
      record.frequenciaOrigem || 'avulsa',
      record.dataProgramada,
      record.horarioLimite || null,
      record.tempoEstimadoMinutos || null,
      record.fotoObrigatoria ? 1 : 0,
      record.exigenciaFoto || 'nenhuma',
      record.status || 'pendente',
      record.iniciadoEm || null,
      record.concluidoEm || null,
      record.pausadoEm || null,
      record.tempoPausadoSegundos ?? 0,
      record.motivoPausa || null,
      record.duracaoSegundos ?? null,
      record.duracaoBrutaSegundos ?? null,
      record.executadoPorId || null,
      record.executadoPorNome || null,
      record.fotoConferenciaUrl || null,
      JSON.stringify(record.fotosAntes || []),
      JSON.stringify(record.fotosDepois || []),
      JSON.stringify(record.etapas || []),
      record.observacaoExecucao || null,
      record.validacaoStatus || null,
      record.validadoPor || null,
      record.validadoEm || null,
      record.observacaoValidacao || null,
      record.contagemRefacoes ?? 0,
      JSON.stringify(record.historicoEventos || []),
      record.criadoPor || 'Admin',
      record.createdAt,
      record.updatedAt,
    ]
  );

  return record;
}

export async function deleteAtividadeOperacional(id: string): Promise<void> {
  const hasDb = await ensureAtividadesOperacionaisTables();
  const currentPool = getDbPool();
  if (!hasDb || !currentPool) {
    const idx = memoryAtividadesOperacionais.findIndex(a => a.id === id);
    if (idx >= 0) memoryAtividadesOperacionais.splice(idx, 1);
    return;
  }
  await currentPool.query(`DELETE FROM AtividadesOperacionais WHERE id = ?`, [id]);
}

// ==========================================
// MÓDULO DE RASCUNHOS DE CHECKLIST (PERSISTÊNCIA RESILIENTE EM SERVIDOR)
// ==========================================

let checklistRascunhosReady = false;
const memoryChecklistRascunhos = new Map<string, any>();

async function ensureChecklistRascunhosTable(pool: any): Promise<boolean> {
  if (!pool) return false;
  if (checklistRascunhosReady) return true;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ChecklistRascunhos (
        draftKey VARCHAR(191) PRIMARY KEY,
        tipo VARCHAR(30) NOT NULL,
        reservaId VARCHAR(120) NULL,
        embarcacaoId VARCHAR(120) NULL,
        selectedDate VARCHAR(20) NOT NULL,
        boatCode VARCHAR(60) NULL,
        boatName VARCHAR(255) NULL,
        boatTipo VARCHAR(40) NULL,
        isJetSki TINYINT(1) NOT NULL DEFAULT 0,
        totalRequired INT NOT NULL DEFAULT 0,
        step INT NOT NULL DEFAULT 0,
        activeAngleIdx INT NOT NULL DEFAULT 0,
        remoteFotos LONGTEXT NULL,
        extraItems LONGTEXT NULL,
        itensSeguranca TEXT NULL,
        observacoes TEXT NULL,
        angleTimestamps TEXT NULL,
        deletedAngles TEXT NULL,
        reservaSnapshot TEXT NULL,
        embarcacaoSnapshot TEXT NULL,
        operadorNome VARCHAR(120) NULL,
        updatedAt BIGINT NOT NULL,
        INDEX idx_chk_draft_reserva (reservaId, tipo),
        INDEX idx_chk_draft_boat (embarcacaoId, tipo, selectedDate),
        INDEX idx_chk_draft_updated (updatedAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    checklistRascunhosReady = true;
    return true;
  } catch (err) {
    console.warn("[ensureChecklistRascunhosTable] Warning:", err);
    return false;
  }
}

function parseJsonSafe<T>(val: any, fallback: T): T {
  if (val == null || val === '') return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function parseChecklistDraftRow(row: any): any {
  if (!row) return null;
  return {
    draftKey: String(row.draftKey),
    tipo: String(row.tipo || 'descida'),
    reservaId: row.reservaId || null,
    embarcacaoId: row.embarcacaoId || null,
    selectedDate: String(row.selectedDate || ''),
    boatCode: row.boatCode || 'M--',
    boatName: row.boatName || 'Embarcação',
    boatTipo: row.boatTipo || undefined,
    isJetSki: Boolean(row.isJetSki),
    totalRequired: Number(row.totalRequired || 0),
    step: Number(row.step || 0),
    activeAngleIdx: Number(row.activeAngleIdx || 0),
    remoteFotos: parseJsonSafe<Record<string, string>>(row.remoteFotos, {}),
    pendingAngleBlobs: {},
    extraItems: parseJsonSafe<any[]>(row.extraItems, []),
    itensSeguranca: parseJsonSafe<any>(row.itensSeguranca, {}),
    observacoes: typeof row.observacoes === 'string' ? row.observacoes : '',
    angleTimestamps: parseJsonSafe<Record<string, number>>(row.angleTimestamps, {}),
    deletedAngles: parseJsonSafe<Record<string, number>>(row.deletedAngles, {}),
    reservaSnapshot: parseJsonSafe<any>(row.reservaSnapshot, null),
    embarcacaoSnapshot: parseJsonSafe<any>(row.embarcacaoSnapshot, null),
    operadorNome: row.operadorNome || null,
    updatedAt: Number(row.updatedAt || Date.now()),
  };
}

function sanitizeRemoteFotos(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim() && !v.startsWith('blob:')) {
      out[k] = v;
    }
  }
  return out;
}

function mergeServerDraftPayloads(existing: any, incoming: any): any {
  if (!existing) {
    return {
      ...incoming,
      remoteFotos: sanitizeRemoteFotos(incoming.remoteFotos),
      angleTimestamps: incoming.angleTimestamps || {},
      deletedAngles: incoming.deletedAngles || {},
      extraItems: Array.isArray(incoming.extraItems) ? incoming.extraItems : [],
      updatedAt: Number(incoming.updatedAt || Date.now()),
    };
  }

  const existingUpdated = Number(existing.updatedAt || 0);
  const incomingUpdated = Number(incoming.updatedAt || Date.now());
  const newer = incomingUpdated >= existingUpdated ? incoming : existing;
  const older = newer === incoming ? existing : incoming;

  const existingFotos = sanitizeRemoteFotos(existing.remoteFotos);
  const incomingFotos = sanitizeRemoteFotos(incoming.remoteFotos);
  const existingTs: Record<string, number> = existing.angleTimestamps || {};
  const incomingTs: Record<string, number> = incoming.angleTimestamps || {};
  const existingDel: Record<string, number> = existing.deletedAngles || {};
  const incomingDel: Record<string, number> = incoming.deletedAngles || {};

  const allAngleKeys = new Set<string>([
    ...Object.keys(existingFotos),
    ...Object.keys(incomingFotos),
    ...Object.keys(existingTs),
    ...Object.keys(incomingTs),
    ...Object.keys(existingDel),
    ...Object.keys(incomingDel),
  ]);

  const mergedFotos: Record<string, string> = {};
  const mergedTs: Record<string, number> = {};
  const mergedDel: Record<string, number> = {};

  for (const k of allAngleKeys) {
    const delA = Number(existingDel[k] || 0);
    const delB = Number(incomingDel[k] || 0);
    const maxDel = Math.max(delA, delB);

    const urlA = existingFotos[k];
    const urlB = incomingFotos[k];
    const tsA = urlA ? Number(existingTs[k] || existingUpdated) : 0;
    const tsB = urlB ? Number(incomingTs[k] || incomingUpdated) : 0;
    const maxPhotoTs = Math.max(tsA, tsB);

    if (maxDel > 0) mergedDel[k] = maxDel;

    if (maxDel > maxPhotoTs) {
      // Ângulo foi removido explicitamente depois da última captura
      continue;
    }

    if (urlA && urlB) {
      mergedFotos[k] = tsB >= tsA ? urlB : urlA;
      mergedTs[k] = Math.max(tsA, tsB);
    } else if (urlB) {
      mergedFotos[k] = urlB;
      mergedTs[k] = tsB;
    } else if (urlA) {
      mergedFotos[k] = urlA;
      mergedTs[k] = tsA;
    }
  }

  // Merge extraItems mantendo uploads remotos
  const newerExtras = Array.isArray(newer.extraItems) ? newer.extraItems : [];
  const olderExtras = Array.isArray(older.extraItems) ? older.extraItems : [];
  const olderExtraById = new Map<string, any>();
  for (const item of olderExtras) {
    if (item?.id) olderExtraById.set(item.id, item);
  }
  const mergedExtras: any[] = [];
  const seenIds = new Set<string>();

  for (const item of newerExtras) {
    if (!item?.id) continue;
    seenIds.add(item.id);
    const olderMatch = olderExtraById.get(item.id);
    const remoteUrl =
      (item.remoteUrl && !String(item.remoteUrl).startsWith('blob:') && item.remoteUrl) ||
      (olderMatch?.remoteUrl && !String(olderMatch.remoteUrl).startsWith('blob:') && olderMatch.remoteUrl) ||
      undefined;
    if (remoteUrl) {
      mergedExtras.push({ id: item.id, remoteUrl, status: 'uploaded' });
    }
  }
  // Inclui extras já enviados do registro antigo caso tenham sido enviados em concorrência recente
  for (const item of olderExtras) {
    if (!item?.id || seenIds.has(item.id)) continue;
    if (item.remoteUrl && !String(item.remoteUrl).startsWith('blob:') && olderUpdatedDiffSmall(existingUpdated, incomingUpdated)) {
      mergedExtras.push({ id: item.id, remoteUrl: item.remoteUrl, status: 'uploaded' });
    }
  }

  return {
    ...older,
    ...newer,
    draftKey: String(incoming.draftKey || existing.draftKey),
    remoteFotos: mergedFotos,
    angleTimestamps: mergedTs,
    deletedAngles: mergedDel,
    extraItems: mergedExtras,
    observacoes: newer.observacoes || older.observacoes || '',
    updatedAt: Math.max(existingUpdated, incomingUpdated),
  };
}

function olderUpdatedDiffSmall(a: number, b: number): boolean {
  return Math.abs(a - b) < 15000;
}

export async function upsertChecklistDraftDb(draft: any, operadorNome?: string): Promise<void> {
  if (!draft || !draft.draftKey || !draft.tipo) return;
  const currentPool = getDbPool();
  const hasDb = currentPool ? await ensureChecklistRascunhosTable(currentPool) : false;

  if (!hasDb || !currentPool) {
    const existing = memoryChecklistRascunhos.get(draft.draftKey) || null;
    const merged = mergeServerDraftPayloads(existing, { ...draft, operadorNome: operadorNome || draft.operadorNome || null });
    memoryChecklistRascunhos.set(merged.draftKey, merged);
    return;
  }

  let existing: any = null;
  try {
    const [rows] = await currentPool.query(
      "SELECT * FROM ChecklistRascunhos WHERE draftKey = ? LIMIT 1",
      [draft.draftKey]
    );
    if ((rows as any[]).length > 0) {
      existing = parseChecklistDraftRow((rows as any[])[0]);
    } else if (draft.reservaId) {
      const [resRows] = await currentPool.query(
        "SELECT * FROM ChecklistRascunhos WHERE reservaId = ? AND tipo = ? ORDER BY updatedAt DESC LIMIT 1",
        [draft.reservaId, draft.tipo]
      );
      if ((resRows as any[]).length > 0) {
        existing = parseChecklistDraftRow((resRows as any[])[0]);
      }
    }
  } catch (err) {
    console.warn("[upsertChecklistDraftDb] lookup warning:", err);
  }

  const merged = mergeServerDraftPayloads(existing, {
    ...draft,
    operadorNome: operadorNome || draft.operadorNome || existing?.operadorNome || null,
  });

  await currentPool.query(
    `INSERT INTO ChecklistRascunhos (
      draftKey, tipo, reservaId, embarcacaoId, selectedDate, boatCode, boatName, boatTipo,
      isJetSki, totalRequired, step, activeAngleIdx, remoteFotos, extraItems, itensSeguranca,
      observacoes, angleTimestamps, deletedAngles, reservaSnapshot, embarcacaoSnapshot, operadorNome, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      tipo = VALUES(tipo),
      reservaId = COALESCE(VALUES(reservaId), reservaId),
      embarcacaoId = COALESCE(VALUES(embarcacaoId), embarcacaoId),
      selectedDate = VALUES(selectedDate),
      boatCode = COALESCE(VALUES(boatCode), boatCode),
      boatName = COALESCE(VALUES(boatName), boatName),
      boatTipo = COALESCE(VALUES(boatTipo), boatTipo),
      isJetSki = VALUES(isJetSki),
      totalRequired = VALUES(totalRequired),
      step = VALUES(step),
      activeAngleIdx = VALUES(activeAngleIdx),
      remoteFotos = VALUES(remoteFotos),
      extraItems = VALUES(extraItems),
      itensSeguranca = VALUES(itensSeguranca),
      observacoes = VALUES(observacoes),
      angleTimestamps = VALUES(angleTimestamps),
      deletedAngles = VALUES(deletedAngles),
      reservaSnapshot = COALESCE(VALUES(reservaSnapshot), reservaSnapshot),
      embarcacaoSnapshot = COALESCE(VALUES(embarcacaoSnapshot), embarcacaoSnapshot),
      operadorNome = COALESCE(VALUES(operadorNome), operadorNome),
      updatedAt = GREATEST(updatedAt, VALUES(updatedAt))`,
    [
      merged.draftKey,
      merged.tipo,
      merged.reservaId || null,
      merged.embarcacaoId || null,
      merged.selectedDate || '',
      merged.boatCode || null,
      merged.boatName || null,
      merged.boatTipo || null,
      merged.isJetSki ? 1 : 0,
      Number(merged.totalRequired || 0),
      Number(merged.step || 0),
      Number(merged.activeAngleIdx || 0),
      JSON.stringify(merged.remoteFotos || {}),
      JSON.stringify(merged.extraItems || []),
      JSON.stringify(merged.itensSeguranca || {}),
      merged.observacoes || '',
      JSON.stringify(merged.angleTimestamps || {}),
      JSON.stringify(merged.deletedAngles || {}),
      merged.reservaSnapshot ? JSON.stringify(merged.reservaSnapshot) : null,
      merged.embarcacaoSnapshot ? JSON.stringify(merged.embarcacaoSnapshot) : null,
      merged.operadorNome || null,
      Number(merged.updatedAt || Date.now()),
    ]
  );
}

export async function listChecklistDraftsDb(maxAgeMs = 72 * 60 * 60 * 1000): Promise<any[]> {
  const cutoff = Date.now() - maxAgeMs;
  const currentPool = getDbPool();
  const hasDb = currentPool ? await ensureChecklistRascunhosTable(currentPool) : false;

  if (!hasDb || !currentPool) {
    const out: any[] = [];
    for (const [k, v] of memoryChecklistRascunhos.entries()) {
      if (Number(v.updatedAt || 0) < cutoff) {
        memoryChecklistRascunhos.delete(k);
      } else {
        out.push(v);
      }
    }
    return out.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  }

  await currentPool.query("DELETE FROM ChecklistRascunhos WHERE updatedAt < ?", [cutoff]).catch(() => { });
  const [rows] = await currentPool.query(
    "SELECT * FROM ChecklistRascunhos WHERE updatedAt >= ? ORDER BY updatedAt DESC",
    [cutoff]
  );
  return (rows as any[]).map(parseChecklistDraftRow).filter(Boolean);
}

export async function findChecklistDraftDb(params: {
  draftKey?: string;
  tipo?: string;
  reservaId?: string;
  embarcacaoId?: string;
  selectedDate?: string;
}): Promise<any | null> {
  const maxAgeMs = 72 * 60 * 60 * 1000;
  const cutoff = Date.now() - maxAgeMs;
  const recentBoatCutoff = Date.now() - 18 * 60 * 60 * 1000;
  const currentPool = getDbPool();
  const hasDb = currentPool ? await ensureChecklistRascunhosTable(currentPool) : false;

  if (!hasDb || !currentPool) {
    const all = await listChecklistDraftsDb(maxAgeMs);
    if (params.draftKey) {
      const exact = all.find((d) => d.draftKey === params.draftKey);
      if (exact) return exact;
    }
    if (params.reservaId && params.tipo) {
      const byRes = all.find((d) => d.reservaId === params.reservaId && d.tipo === params.tipo);
      if (byRes) return byRes;
    }
    if (params.embarcacaoId && params.tipo && params.selectedDate) {
      const byBoatDate = all.find(
        (d) =>
          d.embarcacaoId === params.embarcacaoId &&
          d.tipo === params.tipo &&
          d.selectedDate === params.selectedDate
      );
      if (byBoatDate) return byBoatDate;
    }
    if (params.embarcacaoId && params.tipo) {
      const byRecent = all.find(
        (d) =>
          d.embarcacaoId === params.embarcacaoId &&
          d.tipo === params.tipo &&
          Number(d.updatedAt || 0) >= recentBoatCutoff
      );
      if (byRecent) return byRecent;
    }
    return null;
  }

  if (params.draftKey) {
    const [rows] = await currentPool.query(
      "SELECT * FROM ChecklistRascunhos WHERE draftKey = ? AND updatedAt >= ? LIMIT 1",
      [params.draftKey, cutoff]
    );
    if ((rows as any[]).length > 0) return parseChecklistDraftRow((rows as any[])[0]);
  }

  if (params.reservaId && params.tipo) {
    const [rows] = await currentPool.query(
      "SELECT * FROM ChecklistRascunhos WHERE reservaId = ? AND tipo = ? AND updatedAt >= ? ORDER BY updatedAt DESC LIMIT 1",
      [params.reservaId, params.tipo, cutoff]
    );
    if ((rows as any[]).length > 0) return parseChecklistDraftRow((rows as any[])[0]);
  }

  if (params.embarcacaoId && params.tipo && params.selectedDate) {
    const [rows] = await currentPool.query(
      "SELECT * FROM ChecklistRascunhos WHERE embarcacaoId = ? AND tipo = ? AND selectedDate = ? AND updatedAt >= ? ORDER BY updatedAt DESC LIMIT 1",
      [params.embarcacaoId, params.tipo, params.selectedDate, cutoff]
    );
    if ((rows as any[]).length > 0) return parseChecklistDraftRow((rows as any[])[0]);
  }

  if (params.embarcacaoId && params.tipo) {
    const [rows] = await currentPool.query(
      "SELECT * FROM ChecklistRascunhos WHERE embarcacaoId = ? AND tipo = ? AND updatedAt >= ? ORDER BY updatedAt DESC LIMIT 1",
      [params.embarcacaoId, params.tipo, recentBoatCutoff]
    );
    if ((rows as any[]).length > 0) return parseChecklistDraftRow((rows as any[])[0]);
  }

  return null;
}

export async function deleteChecklistDraftDb(params: {
  draftKey?: string;
  tipo?: string;
  reservaId?: string;
  embarcacaoId?: string;
  selectedDate?: string;
}): Promise<void> {
  const currentPool = getDbPool();
  const hasDb = currentPool ? await ensureChecklistRascunhosTable(currentPool) : false;

  if (!hasDb || !currentPool) {
    if (params.draftKey) memoryChecklistRascunhos.delete(params.draftKey);
    for (const [k, d] of memoryChecklistRascunhos.entries()) {
      if (params.reservaId && params.tipo && d.reservaId === params.reservaId && d.tipo === params.tipo) {
        memoryChecklistRascunhos.delete(k);
      } else if (
        params.embarcacaoId &&
        params.tipo &&
        params.selectedDate &&
        d.embarcacaoId === params.embarcacaoId &&
        d.tipo === params.tipo &&
        d.selectedDate === params.selectedDate
      ) {
        memoryChecklistRascunhos.delete(k);
      }
    }
    return;
  }

  if (params.draftKey) {
    await currentPool.query("DELETE FROM ChecklistRascunhos WHERE draftKey = ?", [params.draftKey]);
  }
  if (params.reservaId && params.tipo) {
    await currentPool.query(
      "DELETE FROM ChecklistRascunhos WHERE reservaId = ? AND tipo = ?",
      [params.reservaId, params.tipo]
    );
  }
  if (params.embarcacaoId && params.tipo && params.selectedDate) {
    await currentPool.query(
      "DELETE FROM ChecklistRascunhos WHERE embarcacaoId = ? AND tipo = ? AND selectedDate = ?",
      [params.embarcacaoId, params.tipo, params.selectedDate]
    );
  }
}

// ==========================================
// Passeios do Vale (Empresa Parceira)
// ==========================================

let passeiosValeTablesReady = false;
let passeiosValeTablesPromise: Promise<boolean> | null = null;

export async function ensurePasseiosValeTables(existingConn?: any): Promise<boolean> {
  if (passeiosValeTablesReady && !existingConn) return true;
  if (passeiosValeTablesPromise && !existingConn) return passeiosValeTablesPromise;

  const runner = async (): Promise<boolean> => {
    const conn = existingConn || getDbPool();
    if (!conn) return false;

    await conn.query(`
      CREATE TABLE IF NOT EXISTS PasseiosValeEmbarcacoes (
        id VARCHAR(60) PRIMARY KEY,
        nome VARCHAR(150) NOT NULL,
        tipo VARCHAR(40) NOT NULL DEFAULT 'lancha',
        capacidadePassageiros INT NOT NULL DEFAULT 12,
        corCalendario VARCHAR(20) NOT NULL DEFAULT '#0f766e',
        sempreNaAgua TINYINT(1) NOT NULL DEFAULT 1,
        localAtracao VARCHAR(120) NULL,
        modelo VARCHAR(120) NULL,
        tamanhoPes VARCHAR(40) NULL,
        valorPadrao DECIMAL(10,2) NULL,
        observacoes TEXT NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        ordem INT NOT NULL DEFAULT 0,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS PasseiosValeMarinheiros (
        id VARCHAR(60) PRIMARY KEY,
        nome VARCHAR(150) NOT NULL,
        telefone VARCHAR(50) NULL,
        habilitacao VARCHAR(100) NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        observacoes TEXT NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS PasseiosValeRotas (
        id VARCHAR(60) PRIMARY KEY,
        nome VARCHAR(180) NOT NULL,
        duracaoPadraoHoras DECIMAL(4,1) NULL,
        pontoEmbarque VARCHAR(150) NULL,
        descricao TEXT NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS PasseiosValeAgendamentos (
        id VARCHAR(60) PRIMARY KEY,
        reservaMarinaId VARCHAR(50) NULL,
        embarcacaoId VARCHAR(60) NOT NULL,
        embarcacaoNome VARCHAR(150) NOT NULL,
        embarcacaoTipo VARCHAR(40) NOT NULL DEFAULT 'lancha',
        data VARCHAR(20) NOT NULL,
        horaInicio VARCHAR(10) NOT NULL,
        horaFim VARCHAR(10) NOT NULL,
        periodo VARCHAR(30) DEFAULT 'personalizado',
        tipoPasseio VARCHAR(40) DEFAULT 'privativo',
        clienteNome VARCHAR(180) NOT NULL,
        clienteTelefone VARCHAR(50) NULL,
        clienteDocumento VARCHAR(50) NULL,
        pessoasABordo INT NOT NULL DEFAULT 2,
        marinheiroId VARCHAR(60) NULL,
        marinheiroNome VARCHAR(150) NULL,
        marinheiroTelefone VARCHAR(50) NULL,
        rotaId VARCHAR(60) NULL,
        rotaNome VARCHAR(255) NULL,
        pontosParada TEXT NULL,
        pontoEmbarque VARCHAR(150) DEFAULT 'Marina Club Velho Chico',
        status VARCHAR(30) NOT NULL DEFAULT 'agendado',
        sincronizarMarina TINYINT(1) NOT NULL DEFAULT 1,
        valorTotal DECIMAL(10,2) NULL,
        valorSinal DECIMAL(10,2) NULL,
        statusPagamento VARCHAR(30) DEFAULT 'pendente',
        observacoesNavegacao TEXT NULL,
        observacoesInternas TEXT NULL,
        criadoPor VARCHAR(120) NULL,
        atualizadoPor VARCHAR(120) NULL,
        createdAt VARCHAR(50) NOT NULL,
        updatedAt VARCHAR(50) NULL,
        INDEX idx_pv_ag_data (data),
        INDEX idx_pv_ag_boat_data (embarcacaoId, data),
        INDEX idx_pv_ag_reserva (reservaMarinaId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const nowIso = new Date().toISOString();

    const [boatCountRows] = await conn.query("SELECT COUNT(*) as cnt FROM PasseiosValeEmbarcacoes");
    if (Number((boatCountRows as any[])[0]?.cnt || 0) === 0) {
      await conn.query(
        `INSERT INTO PasseiosValeEmbarcacoes (id, nome, tipo, capacidadePassageiros, corCalendario, sempreNaAgua, localAtracao, modelo, tamanhoPes, valorPadrao, observacoes, ativo, ordem, createdAt, updatedAt)
         VALUES
           (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?),
           (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'pv_boat_lancha', 'Passeios do Vale', 'lancha', 12, '#0f766e', 1, 'Vaga Molhada (Na Água)', 'Lancha Passeios do Vale', null, null, 'Embarcação principal de passeios — permanece atracada na água.', 1, 1, nowIso, nowIso,
          'pv_boat_catamara', 'Catamarã', 'catamara', 25, '#2563eb', 1, 'Vaga Molhada (Na Água)', 'Catamarã Passeios do Vale', null, null, 'Catamarã para passeios em grupo e eventos — permanece atracado na água.', 1, 2, nowIso, nowIso,
        ]
      );
    }

    const [rotaCountRows] = await conn.query("SELECT COUNT(*) as cnt FROM PasseiosValeRotas");
    if (Number((rotaCountRows as any[])[0]?.cnt || 0) === 0) {
      await conn.query(
        `INSERT INTO PasseiosValeRotas (id, nome, duracaoPadraoHoras, pontoEmbarque, descricao, ativo, createdAt, updatedAt)
         VALUES
           (?, ?, ?, ?, ?, ?, ?, ?),
           (?, ?, ?, ?, ?, ?, ?, ?),
           (?, ?, ?, ?, ?, ?, ?, ?),
           (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'pv_rota_rodeadouro', 'Ilha do Rodeadouro', 4.0, 'Marina Club Velho Chico', 'Navegação até a Ilha do Rodeadouro com parada para banho e retorno pelo canal principal.', 1, nowIso, nowIso,
          'pv_rota_maroto', 'Ilha do Maroto', 5.0, 'Marina Club Velho Chico', 'Roteiro até a Ilha do Maroto com parada em banco de areia e navegação panorâmica.', 1, nowIso, nowIso,
          'pv_rota_pordosol', 'Pôr do Sol — Orla Petrolina / Juazeiro', 2.5, 'Marina Club Velho Chico', 'Passeio contemplativo ao entardecer pela Orla de Petrolina e Juazeiro com vista da Ponte Presidente Dutra.', 1, nowIso, nowIso,
          'pv_rota_ponte', 'Ponte Presidente Dutra & Ilhas', 4.0, 'Marina Club Velho Chico', 'Contorno da Ponte Presidente Dutra com parada nas ilhas fluviais do Rio São Francisco.', 1, nowIso, nowIso,
        ]
      );
    }

    await ensurePasseiosValeClient(conn).catch(() => {});
    await ensureFuelEnhancementsSchema(conn).catch(() => {});

    passeiosValeTablesReady = true;
    return true;
  };

  if (existingConn) {
    return runner();
  }

  passeiosValeTablesPromise = runner().catch((err) => {
    passeiosValeTablesPromise = null;
    throw err;
  });
  return passeiosValeTablesPromise;
}

function parsePasseiosValeBoatRow(row: any) {
  if (!row) return null;
  return {
    ...row,
    capacidadePassageiros: Number(row.capacidadePassageiros) || 12,
    sempreNaAgua: row.sempreNaAgua === 1 || row.sempreNaAgua === true,
    valorPadrao: row.valorPadrao !== null && row.valorPadrao !== undefined ? Number(row.valorPadrao) : undefined,
    ativo: row.ativo === 1 || row.ativo === true,
    ordem: Number(row.ordem) || 0,
  };
}

function parsePasseiosValeMarinheiroRow(row: any) {
  if (!row) return null;
  return {
    ...row,
    ativo: row.ativo === 1 || row.ativo === true,
  };
}

function parsePasseiosValeRotaRow(row: any) {
  if (!row) return null;
  return {
    ...row,
    duracaoPadraoHoras: row.duracaoPadraoHoras !== null && row.duracaoPadraoHoras !== undefined ? Number(row.duracaoPadraoHoras) : undefined,
    ativo: row.ativo === 1 || row.ativo === true,
  };
}

function parsePasseiosValeAgendamentoRow(row: any) {
  if (!row) return null;
  return {
    ...row,
    pessoasABordo: Number(row.pessoasABordo) || 1,
    sincronizarMarina: row.sincronizarMarina === 1 || row.sincronizarMarina === true,
    valorTotal: row.valorTotal !== null && row.valorTotal !== undefined ? Number(row.valorTotal) : undefined,
    valorSinal: row.valorSinal !== null && row.valorSinal !== undefined ? Number(row.valorSinal) : undefined,
    embarcacaoSempreNaAgua: row.embarcacaoSempreNaAgua === 1 || row.embarcacaoSempreNaAgua === true || row.embarcacaoSempreNaAgua === undefined,
  };
}

export async function getPasseiosValeEmbarcacoes(includeInactive = true) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return [];
  const sql = includeInactive
    ? "SELECT * FROM PasseiosValeEmbarcacoes ORDER BY ordem ASC, nome ASC"
    : "SELECT * FROM PasseiosValeEmbarcacoes WHERE ativo = 1 ORDER BY ordem ASC, nome ASC";
  const [rows] = await pool.query(sql);
  return (rows as any[]).map(parsePasseiosValeBoatRow);
}

export async function getPasseiosValeEmbarcacaoById(id: string) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return null;
  const [rows] = await pool.query("SELECT * FROM PasseiosValeEmbarcacoes WHERE id = ? LIMIT 1", [id]);
  return parsePasseiosValeBoatRow((rows as any[])[0]);
}

export async function upsertPasseiosValeEmbarcacao(boat: any) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  const nowIso = new Date().toISOString();
  const id = boat.id || `pv_boat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await pool.query(
    `INSERT INTO PasseiosValeEmbarcacoes (
      id, nome, tipo, capacidadePassageiros, corCalendario, sempreNaAgua, localAtracao,
      modelo, tamanhoPes, valorPadrao, observacoes, ativo, ordem, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      nome = VALUES(nome),
      tipo = VALUES(tipo),
      capacidadePassageiros = VALUES(capacidadePassageiros),
      corCalendario = VALUES(corCalendario),
      sempreNaAgua = VALUES(sempreNaAgua),
      localAtracao = VALUES(localAtracao),
      modelo = VALUES(modelo),
      tamanhoPes = VALUES(tamanhoPes),
      valorPadrao = VALUES(valorPadrao),
      observacoes = VALUES(observacoes),
      ativo = VALUES(ativo),
      ordem = VALUES(ordem),
      updatedAt = VALUES(updatedAt)`,
    [
      id,
      String(boat.nome || '').trim(),
      boat.tipo || 'lancha',
      Math.max(1, Number(boat.capacidadePassageiros) || 12),
      boat.corCalendario || '#0f766e',
      boat.sempreNaAgua === false || boat.sempreNaAgua === 0 ? 0 : 1,
      boat.localAtracao || 'Vaga Molhada (Na Água)',
      boat.modelo || null,
      boat.tamanhoPes || null,
      boat.valorPadrao !== undefined && boat.valorPadrao !== '' && boat.valorPadrao !== null ? Number(boat.valorPadrao) : null,
      boat.observacoes || null,
      boat.ativo === false || boat.ativo === 0 ? 0 : 1,
      Number(boat.ordem) || 0,
      boat.createdAt || nowIso,
      nowIso,
    ]
  );
  return getPasseiosValeEmbarcacaoById(id);
}

export async function deletePasseiosValeEmbarcacao(id: string): Promise<{ deactivated: boolean }> {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  const [rows] = await pool.query("SELECT COUNT(*) as cnt FROM PasseiosValeAgendamentos WHERE embarcacaoId = ?", [id]);
  const count = Number((rows as any[])[0]?.cnt || 0);
  if (count > 0) {
    await pool.query("UPDATE PasseiosValeEmbarcacoes SET ativo = 0, updatedAt = ? WHERE id = ?", [new Date().toISOString(), id]);
    return { deactivated: true };
  }
  await pool.query("DELETE FROM PasseiosValeEmbarcacoes WHERE id = ?", [id]);
  return { deactivated: false };
}

export async function getPasseiosValeMarinheiros(includeInactive = true) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return [];
  const sql = includeInactive
    ? "SELECT * FROM PasseiosValeMarinheiros ORDER BY nome ASC"
    : "SELECT * FROM PasseiosValeMarinheiros WHERE ativo = 1 ORDER BY nome ASC";
  const [rows] = await pool.query(sql);
  return (rows as any[]).map(parsePasseiosValeMarinheiroRow);
}

export async function upsertPasseiosValeMarinheiro(m: any) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  const nowIso = new Date().toISOString();
  const id = m.id || `pv_mar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await pool.query(
    `INSERT INTO PasseiosValeMarinheiros (id, nome, telefone, habilitacao, ativo, observacoes, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome),
       telefone = VALUES(telefone),
       habilitacao = VALUES(habilitacao),
       ativo = VALUES(ativo),
       observacoes = VALUES(observacoes),
       updatedAt = VALUES(updatedAt)`,
    [
      id,
      String(m.nome || '').trim(),
      m.telefone || null,
      m.habilitacao || null,
      m.ativo === false || m.ativo === 0 ? 0 : 1,
      m.observacoes || null,
      m.createdAt || nowIso,
      nowIso,
    ]
  );
  const [rows] = await pool.query("SELECT * FROM PasseiosValeMarinheiros WHERE id = ? LIMIT 1", [id]);
  return parsePasseiosValeMarinheiroRow((rows as any[])[0]);
}

export async function deletePasseiosValeMarinheiro(id: string) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  await pool.query("DELETE FROM PasseiosValeMarinheiros WHERE id = ?", [id]);
}

export async function getPasseiosValeRotas(includeInactive = true) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return [];
  const sql = includeInactive
    ? "SELECT * FROM PasseiosValeRotas ORDER BY nome ASC"
    : "SELECT * FROM PasseiosValeRotas WHERE ativo = 1 ORDER BY nome ASC";
  const [rows] = await pool.query(sql);
  return (rows as any[]).map(parsePasseiosValeRotaRow);
}

export async function upsertPasseiosValeRota(rota: any) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  const nowIso = new Date().toISOString();
  const id = rota.id || `pv_rota_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await pool.query(
    `INSERT INTO PasseiosValeRotas (id, nome, duracaoPadraoHoras, pontoEmbarque, descricao, ativo, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome),
       duracaoPadraoHoras = VALUES(duracaoPadraoHoras),
       pontoEmbarque = VALUES(pontoEmbarque),
       descricao = VALUES(descricao),
       ativo = VALUES(ativo),
       updatedAt = VALUES(updatedAt)`,
    [
      id,
      String(rota.nome || '').trim(),
      rota.duracaoPadraoHoras !== undefined && rota.duracaoPadraoHoras !== '' && rota.duracaoPadraoHoras !== null
        ? Number(rota.duracaoPadraoHoras)
        : null,
      rota.pontoEmbarque || 'Marina Club Velho Chico',
      rota.descricao || null,
      rota.ativo === false || rota.ativo === 0 ? 0 : 1,
      rota.createdAt || nowIso,
      nowIso,
    ]
  );
  const [rows] = await pool.query("SELECT * FROM PasseiosValeRotas WHERE id = ? LIMIT 1", [id]);
  return parsePasseiosValeRotaRow((rows as any[])[0]);
}

export async function deletePasseiosValeRota(id: string) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  await pool.query("DELETE FROM PasseiosValeRotas WHERE id = ?", [id]);
}

export async function getPasseiosValeAgendamentos(filters?: {
  embarcacaoId?: string;
  marinheiroId?: string;
  dataInicio?: string;
  dataFim?: string;
  status?: string;
  search?: string;
}) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return [];

  const conditions: string[] = [];
  const params: any[] = [];

  if (filters?.embarcacaoId && filters.embarcacaoId !== 'todas') {
    conditions.push("a.embarcacaoId = ?");
    params.push(filters.embarcacaoId);
  }
  if (filters?.marinheiroId && filters.marinheiroId !== 'todos') {
    conditions.push("a.marinheiroId = ?");
    params.push(filters.marinheiroId);
  }
  if (filters?.dataInicio) {
    conditions.push("a.data >= ?");
    params.push(filters.dataInicio);
  }
  if (filters?.dataFim) {
    conditions.push("a.data <= ?");
    params.push(filters.dataFim);
  }
  if (filters?.status && filters.status !== 'todos') {
    conditions.push("a.status = ?");
    params.push(filters.status);
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push("(LOWER(a.clienteNome) LIKE ? OR LOWER(a.embarcacaoNome) LIKE ? OR LOWER(COALESCE(a.rotaNome, '')) LIKE ? OR LOWER(COALESCE(a.marinheiroNome, '')) LIKE ?)");
    params.push(q, q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const [rows] = await pool.query(
    `SELECT a.*,
            e.corCalendario as embarcacaoCor,
            e.sempreNaAgua as embarcacaoSempreNaAgua,
            r.statusMarina as marinaStatusMarina,
            r.horaSaida as marinaHoraSaida,
            r.horaChegada as marinaHoraChegada,
            r.horaSubida as marinaHoraSubida,
            r.abastecimentoLitros as marinaAbastecimentoLitros,
            r.abastecimentoObservacao as marinaAbastecimentoObservacao,
            r.abastecimentoStatusCobranca as marinaAbastecimentoStatusCobranca,
            r.abastecimentoValorTotal as marinaAbastecimentoValorTotal,
            r.operadorSaida as marinaOperadorSaida,
            r.operadorChegada as marinaOperadorChegada
     FROM PasseiosValeAgendamentos a
     LEFT JOIN PasseiosValeEmbarcacoes e ON a.embarcacaoId = e.id
     LEFT JOIN Reservas r ON a.reservaMarinaId = r.id
     ${whereClause}
     ORDER BY a.data ASC, a.horaInicio ASC`,
    params
  );

  return (rows as any[]).map(parsePasseiosValeAgendamentoRow);
}

export async function getPasseiosValeAgendamentoById(id: string) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return null;
  const [rows] = await pool.query(
    `SELECT a.*,
            e.corCalendario as embarcacaoCor,
            e.sempreNaAgua as embarcacaoSempreNaAgua,
            r.statusMarina as marinaStatusMarina,
            r.horaSaida as marinaHoraSaida,
            r.horaChegada as marinaHoraChegada,
            r.horaSubida as marinaHoraSubida,
            r.abastecimentoLitros as marinaAbastecimentoLitros,
            r.abastecimentoObservacao as marinaAbastecimentoObservacao,
            r.abastecimentoStatusCobranca as marinaAbastecimentoStatusCobranca,
            r.abastecimentoValorTotal as marinaAbastecimentoValorTotal,
            r.operadorSaida as marinaOperadorSaida,
            r.operadorChegada as marinaOperadorChegada
     FROM PasseiosValeAgendamentos a
     LEFT JOIN PasseiosValeEmbarcacoes e ON a.embarcacaoId = e.id
     LEFT JOIN Reservas r ON a.reservaMarinaId = r.id
     WHERE a.id = ?
     LIMIT 1`,
    [id]
  );
  return parsePasseiosValeAgendamentoRow((rows as any[])[0]);
}

export async function checkPasseiosValeConflict(
  embarcacaoId: string,
  data: string,
  horaInicio: string,
  horaFim: string,
  excludeId?: string
) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return null;

  const params: any[] = [embarcacaoId, data, horaFim, horaInicio];
  let sql = `
    SELECT id, clienteNome, horaInicio, horaFim, status
    FROM PasseiosValeAgendamentos
    WHERE embarcacaoId = ?
      AND data = ?
      AND status != 'cancelado'
      AND horaInicio < ?
      AND horaFim > ?
  `;
  if (excludeId) {
    sql += " AND id != ?";
    params.push(excludeId);
  }
  sql += " LIMIT 1";
  const [rows] = await pool.query(sql, params);
  return (rows as any[])[0] || null;
}

export async function upsertPasseiosValeAgendamento(ag: any) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  const nowIso = new Date().toISOString();
  const id = ag.id || `pv_ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  await pool.query(
    `INSERT INTO PasseiosValeAgendamentos (
      id, reservaMarinaId, embarcacaoId, embarcacaoNome, embarcacaoTipo,
      data, horaInicio, horaFim, periodo, tipoPasseio,
      clienteNome, clienteTelefone, clienteDocumento, pessoasABordo,
      marinheiroId, marinheiroNome, marinheiroTelefone,
      rotaId, rotaNome, pontosParada, pontoEmbarque,
      status, sincronizarMarina, valorTotal, valorSinal, statusPagamento,
      observacoesNavegacao, observacoesInternas, criadoPor, atualizadoPor, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      reservaMarinaId = VALUES(reservaMarinaId),
      embarcacaoId = VALUES(embarcacaoId),
      embarcacaoNome = VALUES(embarcacaoNome),
      embarcacaoTipo = VALUES(embarcacaoTipo),
      data = VALUES(data),
      horaInicio = VALUES(horaInicio),
      horaFim = VALUES(horaFim),
      periodo = VALUES(periodo),
      tipoPasseio = VALUES(tipoPasseio),
      clienteNome = VALUES(clienteNome),
      clienteTelefone = VALUES(clienteTelefone),
      clienteDocumento = VALUES(clienteDocumento),
      pessoasABordo = VALUES(pessoasABordo),
      marinheiroId = VALUES(marinheiroId),
      marinheiroNome = VALUES(marinheiroNome),
      marinheiroTelefone = VALUES(marinheiroTelefone),
      rotaId = VALUES(rotaId),
      rotaNome = VALUES(rotaNome),
      pontosParada = VALUES(pontosParada),
      pontoEmbarque = VALUES(pontoEmbarque),
      status = VALUES(status),
      sincronizarMarina = VALUES(sincronizarMarina),
      valorTotal = VALUES(valorTotal),
      valorSinal = VALUES(valorSinal),
      statusPagamento = VALUES(statusPagamento),
      observacoesNavegacao = VALUES(observacoesNavegacao),
      observacoesInternas = VALUES(observacoesInternas),
      atualizadoPor = VALUES(atualizadoPor),
      updatedAt = VALUES(updatedAt)`,
    [
      id,
      ag.reservaMarinaId || null,
      ag.embarcacaoId,
      ag.embarcacaoNome,
      ag.embarcacaoTipo || 'lancha',
      ag.data,
      ag.horaInicio,
      ag.horaFim,
      ag.periodo || 'personalizado',
      ag.tipoPasseio || 'privativo',
      String(ag.clienteNome || '').trim(),
      ag.clienteTelefone || null,
      ag.clienteDocumento || null,
      Math.max(1, Number(ag.pessoasABordo) || 1),
      ag.marinheiroId || null,
      ag.marinheiroNome || null,
      ag.marinheiroTelefone || null,
      ag.rotaId || null,
      ag.rotaNome || null,
      ag.pontosParada || null,
      ag.pontoEmbarque || 'Marina Club Velho Chico',
      ag.status || 'agendado',
      ag.sincronizarMarina === false || ag.sincronizarMarina === 0 ? 0 : 1,
      ag.valorTotal !== undefined && ag.valorTotal !== '' && ag.valorTotal !== null ? Number(ag.valorTotal) : null,
      ag.valorSinal !== undefined && ag.valorSinal !== '' && ag.valorSinal !== null ? Number(ag.valorSinal) : null,
      ag.statusPagamento || 'pendente',
      ag.observacoesNavegacao || null,
      ag.observacoesInternas || null,
      ag.criadoPor || null,
      ag.atualizadoPor || null,
      ag.createdAt || nowIso,
      nowIso,
    ]
  );

  return getPasseiosValeAgendamentoById(id);
}

export async function deletePasseiosValeAgendamento(id: string) {
  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) throw new Error("MySQL Connection pool is offline.");
  await pool.query("DELETE FROM PasseiosValeAgendamentos WHERE id = ?", [id]);
}

function getCurrentBrasiliaTimeHHMM(): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export async function syncPasseiosValeToReserva(agendamento: any, boat: any): Promise<any | null> {
  const pool = getDbPool();
  if (!pool) return null;

  const shouldSync = agendamento.sincronizarMarina !== false && agendamento.sincronizarMarina !== 0;

  if (!shouldSync) {
    if (agendamento.reservaMarinaId) {
      await pool.query("UPDATE Reservas SET status = 'cancelado' WHERE id = ?", [agendamento.reservaMarinaId]);
      await pool.query("UPDATE PasseiosValeAgendamentos SET reservaMarinaId = NULL WHERE id = ?", [agendamento.id]);
      invalidateDbCache();
    }
    return null;
  }

  let existingRes: any = null;
  if (agendamento.reservaMarinaId) {
    const [rows] = await pool.query("SELECT * FROM Reservas WHERE id = ? LIMIT 1", [agendamento.reservaMarinaId]);
    existingRes = (rows as any[])[0] || null;
  }

  const reservaId =
    existingRes?.id ||
    agendamento.reservaMarinaId ||
    `res_pv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const sempreNaAgua = boat ? (boat.sempreNaAgua === 1 || boat.sempreNaAgua === true) : true;

  // Monta observações operacionais de navegação (NUNCA inclui observacoesInternas)
  const obsParts: string[] = ['Passeios do Vale'];
  if (agendamento.tipoPasseio) obsParts.push(`Modalidade: ${agendamento.tipoPasseio}`);
  if (agendamento.pontoEmbarque) obsParts.push(`Embarque: ${agendamento.pontoEmbarque}`);
  if (agendamento.pontosParada) obsParts.push(`Paradas: ${agendamento.pontosParada}`);
  if (agendamento.observacoesNavegacao) obsParts.push(agendamento.observacoesNavegacao);

  const nowTime = getCurrentBrasiliaTimeHHMM();
  let statusReserva = 'agendado';
  let statusMarina = existingRes?.statusMarina || 'agendado';
  let horaSaida = existingRes?.horaSaida || null;
  let horaChegada = existingRes?.horaChegada || null;
  let horaSubida = existingRes?.horaSubida || null;

  if (agendamento.status === 'cancelado') {
    statusReserva = 'cancelado';
  } else if (agendamento.status === 'confirmado') {
    statusReserva = 'confirmado';
    if (!horaSaida && !horaChegada && !horaSubida) {
      statusMarina = 'agendado';
    }
  } else if (agendamento.status === 'em_navegacao') {
    statusReserva = 'confirmado';
    statusMarina = 'saida';
    if (!horaSaida) horaSaida = nowTime;
    horaChegada = null;
    horaSubida = null;
  } else if (agendamento.status === 'concluido') {
    statusReserva = 'confirmado';
    statusMarina = 'guardada';
    if (!horaSaida) horaSaida = agendamento.horaInicio || nowTime;
    if (!horaChegada) horaChegada = agendamento.horaFim || nowTime;
    if (!horaSubida) horaSubida = nowTime;
  } else {
    statusReserva = 'agendado';
    if (!horaSaida && !horaChegada && !horaSubida) {
      statusMarina = 'agendado';
    }
  }

  const reservaPayload: any = {
    ...(existingRes ? parseReservationRow(existingRes) : {}),
    id: reservaId,
    embarcacaoId: boat?.id || agendamento.embarcacaoId,
    clienteId: 'cliente_passeios_vale',
    data: agendamento.data,
    periodo: agendamento.periodo || 'personalizado',
    previsaoSaida: agendamento.horaInicio,
    previsaoChegada: agendamento.horaFim,
    status: statusReserva,
    statusMarina,
    origem: 'passeios_vale',
    nomeAvulso: agendamento.clienteNome,
    telefoneAvulso: agendamento.clienteTelefone || null,
    modeloAvulso: boat?.nome || agendamento.embarcacaoNome,
    tipoAvulso: boat?.tipo || agendamento.embarcacaoTipo || 'lancha',
    marinheiroPiloto: agendamento.marinheiroNome || null,
    destino: agendamento.rotaNome || null,
    pessoasABordo: String(agendamento.pessoasABordo || 2),
    observações: obsParts.join(' · '),
    observacoesDescida: sempreNaAgua ? 'Embarcação sempre na água (sem descida de rampa)' : null,
    horaSaida,
    horaChegada,
    horaSubida,
    createdAt: existingRes?.createdAt || agendamento.createdAt || new Date().toISOString(),
  };

  const savedMeta = await upsertReservation(reservaPayload);
  await pool.query(
    "UPDATE PasseiosValeAgendamentos SET reservaMarinaId = ? WHERE id = ?",
    [reservaId, agendamento.id]
  );

  return {
    ...reservaPayload,
    posicaoFila: savedMeta.posicaoFila,
    statusMarina: savedMeta.statusMarina,
    origem: savedMeta.origem,
    embarcacaoNome: reservaPayload.modeloAvulso,
    embarcacaoTipo: reservaPayload.tipoAvulso,
    clienteNome: reservaPayload.nomeAvulso,
    clienteTelefone: reservaPayload.telefoneAvulso,
  };
}

export async function syncReservaToPasseiosVale(reserva: any): Promise<any | null> {
  if (!reserva) return null;
  const isPv = reserva.origem === 'passeios_vale' || String(reserva.id || '').startsWith('res_pv_');
  if (!isPv) return null;

  await ensurePasseiosValeTables();
  const pool = getDbPool();
  if (!pool) return null;

  const [rows] = await pool.query(
    "SELECT * FROM PasseiosValeAgendamentos WHERE reservaMarinaId = ? LIMIT 1",
    [reserva.id]
  );
  const existingAg = (rows as any[])[0];
  if (!existingAg) return null;

  let nextStatus = existingAg.status;
  if (reserva.status === 'cancelado') {
    nextStatus = 'cancelado';
  } else if (reserva.horaSubida || reserva.statusMarina === 'guardada' || reserva.statusOperacional === 'guardado') {
    nextStatus = 'concluido';
  } else if (reserva.horaSaida || reserva.statusMarina === 'saida' || reserva.statusOperacional === 'navegando') {
    nextStatus = 'em_navegacao';
  } else if (reserva.status === 'confirmado' && existingAg.status === 'agendado') {
    nextStatus = 'confirmado';
  }

  if (nextStatus !== existingAg.status) {
    await pool.query(
      "UPDATE PasseiosValeAgendamentos SET status = ?, updatedAt = ? WHERE id = ?",
      [nextStatus, new Date().toISOString(), existingAg.id]
    );
  }

  return getPasseiosValeAgendamentoById(existingAg.id);
}

// ============================================================================
// COMBUSTÍVEL — PREÇOS PARCEIROS, FATURAS CONSOLIDADAS & SINCRONIZAÇÃO FIN.
// ============================================================================

export async function getPartnerFuelPrices(): Promise<{ passeios_vale: number; mexicano: number; pecas_servicos: number }> {
  const [pvRaw, mxRaw, psRaw] = await Promise.all([
    getConfigValue('fuel_passeios_vale_price_per_liter'),
    getConfigValue('fuel_mexicano_price_per_liter'),
    getConfigValue('fuel_pecas_servicos_price_per_liter'),
  ]);
  const pvNum = Number(String(pvRaw ?? '').replace(',', '.'));
  const mxNum = Number(String(mxRaw ?? '').replace(',', '.'));
  const psNum = Number(String(psRaw ?? '').replace(',', '.'));
  return {
    passeios_vale: Number.isFinite(pvNum) && pvNum > 0 ? pvNum : 9,
    mexicano: Number.isFinite(mxNum) && mxNum > 0 ? mxNum : 9,
    pecas_servicos: Number.isFinite(psNum) && psNum > 0 ? psNum : 9,
  };
}

export async function savePartnerFuelPrices(prices: {
  passeios_vale?: number;
  mexicano?: number;
  pecas_servicos?: number;
}): Promise<{ passeios_vale: number; mexicano: number; pecas_servicos: number }> {
  if (prices.passeios_vale !== undefined) {
    const val = Number(prices.passeios_vale);
    if (Number.isFinite(val) && val > 0) {
      await setConfigValue('fuel_passeios_vale_price_per_liter', String(Math.round(val * 100) / 100));
    }
  }
  if (prices.mexicano !== undefined) {
    const val = Number(prices.mexicano);
    if (Number.isFinite(val) && val > 0) {
      await setConfigValue('fuel_mexicano_price_per_liter', String(Math.round(val * 100) / 100));
    }
  }
  if (prices.pecas_servicos !== undefined) {
    const val = Number(prices.pecas_servicos);
    if (Number.isFinite(val) && val > 0) {
      await setConfigValue('fuel_pecas_servicos_price_per_liter', String(Math.round(val * 100) / 100));
    }
  }
  return getPartnerFuelPrices();
}

function parseFaturaCombustivelRow(row: any) {
  if (!row) return null;
  let transacaoIds: string[] = [];
  if (row.transacaoIdsJson) {
    try {
      const parsed = JSON.parse(row.transacaoIdsJson);
      if (Array.isArray(parsed)) transacaoIds = parsed.filter(Boolean).map(String);
    } catch { }
  }
  return {
    id: row.id,
    numero: row.numero,
    parceiro: row.parceiro as PartnerFuelType,
    clienteId: row.clienteId || null,
    empresa: row.empresa || 'Marina Velho Chico',
    dataEmissao: row.dataEmissao,
    dataVencimento: row.dataVencimento || null,
    periodoInicio: row.periodoInicio || null,
    periodoFim: row.periodoFim || null,
    totalLitros: Number(row.totalLitros || 0),
    valorTotal: Number(row.valorTotal || 0),
    qtdAbastecimentos: Number(row.qtdAbastecimentos || transacaoIds.length),
    transacaoIds,
    status: (row.status || 'aberta') as 'aberta' | 'paga' | 'cancelada',
    dataPagamento: row.dataPagamento || null,
    metodoPagamentoBaixa: row.metodoPagamentoBaixa || null,
    contaBancariaId: row.contaBancariaId || null,
    comprovanteBaixaUrl: row.comprovanteBaixaUrl || null,
    observacao: row.observacao || null,
    criadoPor: row.criadoPor || null,
    baixadoPor: row.baixadoPor || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || null,
  };
}

export async function listFaturasCombustivel(filters?: {
  parceiro?: string;
  status?: string;
  includeTransacoes?: boolean;
}) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) return [];

  const conds: string[] = [];
  const params: any[] = [];
  if (filters?.parceiro && filters.parceiro !== 'todos' && filters.parceiro !== 'all') {
    conds.push('parceiro = ?');
    params.push(filters.parceiro);
  }
  if (filters?.status && filters.status !== 'todos' && filters.status !== 'all') {
    conds.push('status = ?');
    params.push(filters.status);
  }
  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const [rows]: any = await pool.query(
    `SELECT * FROM FaturasCombustivel ${whereSql} ORDER BY dataEmissao DESC, createdAt DESC`,
    params
  );

  const faturas = (rows || []).map(parseFaturaCombustivelRow).filter(Boolean) as any[];
  if (filters?.includeTransacoes === false || faturas.length === 0) {
    return faturas;
  }

  const allTxIds = Array.from(new Set(faturas.flatMap((f) => f.transacaoIds || [])));
  const txMap = new Map<string, any>();
  if (allTxIds.length > 0) {
    const [txRows]: any = await pool.query(
      'SELECT * FROM TransacoesFinanceiras WHERE id IN (?)',
      [allTxIds]
    );
    for (const r of txRows || []) {
      const parsed = parseTransacaoRow(r);
      txMap.set(String(parsed.id), parsed);
    }
  }

  return faturas.map((f) => ({
    ...f,
    transacoes: (f.transacaoIds || []).map((id: string) => txMap.get(String(id))).filter(Boolean),
  }));
}

export async function getFaturaCombustivelById(id: string) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) return null;
  const [rows]: any = await pool.query('SELECT * FROM FaturasCombustivel WHERE id = ? LIMIT 1', [id]);
  const fatura = parseFaturaCombustivelRow((rows || [])[0]);
  if (!fatura) return null;
  if (fatura.transacaoIds.length > 0) {
    const [txRows]: any = await pool.query(
      'SELECT * FROM TransacoesFinanceiras WHERE id IN (?)',
      [fatura.transacaoIds]
    );
    return {
      ...fatura,
      transacoes: (txRows || []).map(parseTransacaoRow),
    };
  }
  return { ...fatura, transacoes: [] };
}

export async function createFaturaCombustivel(payload: {
  parceiro: PartnerFuelType;
  transacaoIds: string[];
  dataEmissao?: string;
  dataVencimento?: string;
  observacao?: string | null;
  criadoPor?: string | null;
}) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) throw new Error('Banco de dados offline.');

  const parceiro: PartnerFuelType =
    payload.parceiro === 'mexicano'
      ? 'mexicano'
      : payload.parceiro === 'pecas_servicos'
        ? 'pecas_servicos'
        : 'passeios_vale';
  const uniqueIds = Array.from(new Set((payload.transacaoIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw createValidationError('Selecione ao menos um abastecimento para gerar a fatura.');
  }

  const [txRows]: any = await pool.query(
    'SELECT * FROM TransacoesFinanceiras WHERE id IN (?)',
    [uniqueIds]
  );
  const txs = (txRows || []).map(parseTransacaoRow);
  if (txs.length === 0) {
    throw createValidationError('Nenhuma transação encontrada para os IDs selecionados.');
  }

  // Verificar se alguma transação já pertence a uma fatura ativa
  const [openFaturasRows]: any = await pool.query(
    "SELECT id, numero, transacaoIdsJson FROM FaturasCombustivel WHERE status IN ('aberta', 'paga')"
  );
  const txToExistingFatura = new Map<string, string>();
  for (const fr of openFaturasRows || []) {
    try {
      const ids: string[] = JSON.parse(fr.transacaoIdsJson || '[]');
      for (const tid of ids) txToExistingFatura.set(String(tid), fr.numero);
    } catch { }
  }

  for (const tx of txs) {
    if (String(tx.status || '').toLowerCase() === 'cancelado') {
      throw createValidationError(`O lançamento ${tx.id} está cancelado e não pode ser faturado.`);
    }
    if (String(tx.status || '').toLowerCase() === 'pago') {
      throw createValidationError(`O lançamento ${tx.id} já está pago.`);
    }
    const existingFat = txToExistingFatura.get(String(tx.id));
    if (existingFat) {
      throw createValidationError(`O lançamento ${tx.id} já pertence à fatura ${existingFat}.`);
    }
  }

  let totalLitros = 0;
  let valorTotal = 0;
  const datas: string[] = [];
  for (const tx of txs) {
    const metaLitros = Number(tx.metadata?.litros ?? tx.metadata?.conferencia?.litros ?? 0);
    let lit = metaLitros;
    if (!lit && tx.descricao) {
      const m = String(tx.descricao).match(/:\s*([0-9.,]+)\s*L/i) || String(tx.descricao).match(/([0-9.,]+)\s*L/i);
      if (m) lit = parseFloat(m[1].replace(',', '.')) || 0;
    }
    totalLitros += lit;
    valorTotal += Number(tx.valor || 0);
    const d = parseYMD(tx.dataEmissao) || parseYMD(tx.metadata?.dataAbastecimento) || parseYMD(tx.dataVencimento) || parseYMD(tx.createdAt);
    if (d) datas.push(d);
  }
  datas.sort();

  const todayYmd = getTodayBrasiliaStr();
  const dataEmissao = parseYMD(payload.dataEmissao) || todayYmd;
  const dataVencimento = parseYMD(payload.dataVencimento) || dataEmissao;
  const ym = dataEmissao.slice(0, 7).replace('-', '');
  const prefix =
    parceiro === 'mexicano'
      ? 'FAT-MX'
      : parceiro === 'pecas_servicos'
        ? 'FAT-PS'
        : 'FAT-PV';

  const [seqRows]: any = await pool.query(
    'SELECT numero FROM FaturasCombustivel WHERE numero LIKE ? ORDER BY numero DESC LIMIT 20',
    [`${prefix}-${ym}-%`]
  );
  let maxSeq = 0;
  for (const r of seqRows || []) {
    const m = String(r.numero || '').match(/-(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }
  const numero = `${prefix}-${ym}-${String(maxSeq + 1).padStart(3, '0')}`;
  const id = `fat_comb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  if (parceiro === 'pecas_servicos') {
    await ensurePecasServicosClient(pool);
  }
  const clienteId =
    parceiro === 'mexicano'
      ? MEXICANO_INTERNAL_CLIENT_ID
      : parceiro === 'pecas_servicos'
        ? PECAS_SERVICOS_CLIENT_ID
        : PASSEIOS_VALE_CLIENT_ID;
  const finalIds = txs.map((t: any) => String(t.id));

  await pool.query(
    `INSERT INTO FaturasCombustivel (
      id, numero, parceiro, clienteId, empresa, dataEmissao, dataVencimento,
      periodoInicio, periodoFim, totalLitros, valorTotal, qtdAbastecimentos,
      transacaoIdsJson, status, observacao, criadoPor, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, 'Marina Velho Chico', ?, ?, ?, ?, ?, ?, ?, ?, 'aberta', ?, ?, ?, ?)`,
    [
      id,
      numero,
      parceiro,
      clienteId,
      dataEmissao,
      dataVencimento,
      datas[0] || dataEmissao,
      datas[datas.length - 1] || dataEmissao,
      Math.round(totalLitros * 100) / 100,
      Math.round(valorTotal * 100) / 100,
      finalIds.length,
      JSON.stringify(finalIds),
      payload.observacao ? String(payload.observacao).trim() : null,
      payload.criadoPor || 'Sistema',
      nowIso,
      nowIso,
    ]
  );

  for (const tx of txs) {
    const nextMeta = {
      ...(tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}),
      faturaParceiro: parceiro,
      faturaId: id,
      faturaNumero: numero,
      faturaStatus: 'aberta',
    };
    await pool.query(
      'UPDATE TransacoesFinanceiras SET metadata = ?, dataVencimento = ? WHERE id = ?',
      [JSON.stringify(nextMeta), dataVencimento, tx.id]
    );
  }

  invalidateDbCache();
  invalidateTransacoesCache();
  return getFaturaCombustivelById(id);
}

export async function baixarFaturaCombustivel(
  id: string,
  payload: {
    dataPagamento?: string;
    metodoPagamentoBaixa?: string;
    contaBancariaId?: string | null;
    comprovanteBaixaUrl?: string | null;
    observacao?: string | null;
    baixadoPor?: string | null;
  }
) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) throw new Error('Banco de dados offline.');

  const fatura = await getFaturaCombustivelById(id);
  if (!fatura) throw new Error('Fatura não encontrada.');
  if (fatura.status === 'cancelada') throw createValidationError('Não é possível dar baixa em uma fatura cancelada.');

  const dataPagamento = parseYMD(payload.dataPagamento) || getTodayBrasiliaStr();
  const metodoBaixa = String(payload.metodoPagamentoBaixa || 'pix').trim() || 'pix';
  const contaBancariaId = payload.contaBancariaId || null;
  const comprovanteUrl = payload.comprovanteBaixaUrl || null;
  const baixadoPor = payload.baixadoPor || 'Sistema';
  const nowIso = new Date().toISOString();
  const obsMerged = payload.observacao !== undefined ? (String(payload.observacao || '').trim() || fatura.observacao || null) : fatura.observacao;

  await pool.query(
    `UPDATE FaturasCombustivel
     SET status = 'paga',
         dataPagamento = ?,
         metodoPagamentoBaixa = ?,
         contaBancariaId = ?,
         comprovanteBaixaUrl = COALESCE(?, comprovanteBaixaUrl),
         observacao = ?,
         baixadoPor = ?,
         updatedAt = ?
     WHERE id = ?`,
    [dataPagamento, metodoBaixa, contaBancariaId, comprovanteUrl, obsMerged, baixadoPor, nowIso, id]
  );

  for (const tx of fatura.transacoes || []) {
    const val = Number(tx.valor || 0);
    const nextMeta = {
      ...(tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}),
      faturaStatus: 'paga',
      metodoPagamentoBaixa: metodoBaixa,
      baixadoPor,
      baixadoEm: nowIso,
    };
    await pool.query(
      `UPDATE TransacoesFinanceiras
       SET status = 'pago',
           dataPagamento = ?,
           valorPago = ?,
           valorSaldo = 0,
           valorLiquido = ?,
           contaBancariaId = COALESCE(?, contaBancariaId),
           comprovante = COALESCE(?, comprovante),
           metadata = ?
       WHERE id = ?`,
      [dataPagamento, val, val, contaBancariaId, comprovanteUrl, JSON.stringify(nextMeta), tx.id]
    );
    if (tx.reservaId) {
      await pool.query(
        `UPDATE Reservas
         SET abastecimentoStatusCobranca = 'pago',
             abastecimentoComprovanteUrl = COALESCE(?, abastecimentoComprovanteUrl)
         WHERE id = ?`,
        [comprovanteUrl, tx.reservaId]
      );
    }
  }

  invalidateDbCache();
  invalidateTransacoesCache();
  return getFaturaCombustivelById(id);
}

export async function cancelarFaturaCombustivel(id: string) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) throw new Error('Banco de dados offline.');

  const fatura = await getFaturaCombustivelById(id);
  if (!fatura) throw new Error('Fatura não encontrada.');
  if (fatura.status === 'paga') {
    throw createValidationError('Não é possível cancelar uma fatura já paga.');
  }

  await pool.query(
    "UPDATE FaturasCombustivel SET status = 'cancelada', updatedAt = ? WHERE id = ?",
    [new Date().toISOString(), id]
  );

  for (const tx of fatura.transacoes || []) {
    const nextMeta = { ...(tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}) };
    delete nextMeta.faturaId;
    delete nextMeta.faturaNumero;
    delete nextMeta.faturaStatus;
    await pool.query(
      'UPDATE TransacoesFinanceiras SET metadata = ? WHERE id = ?',
      [JSON.stringify(nextMeta), tx.id]
    );
  }

  invalidateDbCache();
  invalidateTransacoesCache();
  return getFaturaCombustivelById(id);
}

export async function baixarTransacaoCombustivel(
  txId: string,
  payload: {
    dataPagamento?: string;
    metodoPagamentoBaixa?: string;
    contaBancariaId?: string | null;
    comprovanteUrl?: string | null;
    observacao?: string | null;
    baixadoPor?: string | null;
  }
) {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool) throw new Error('Banco de dados offline.');

  const [txRows]: any = await pool.query('SELECT * FROM TransacoesFinanceiras WHERE id = ? LIMIT 1', [txId]);
  const rawTx = (txRows || [])[0];
  if (!rawTx) throw new Error('Lançamento de combustível não encontrado.');

  const tx = parseTransacaoRow(rawTx);
  const dataPagamento = parseYMD(payload.dataPagamento) || getTodayBrasiliaStr();
  const metodoBaixa = String(payload.metodoPagamentoBaixa || 'pix').trim() || 'pix';
  const contaBancariaId = payload.contaBancariaId || null;
  const comprovanteUrl = payload.comprovanteUrl || null;
  const baixadoPor = payload.baixadoPor || 'Sistema';
  const nowIso = new Date().toISOString();
  const val = Number(tx.valor || 0);

  const prevMeta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const nextMeta = {
    ...prevMeta,
    metodoPagamentoBaixa: metodoBaixa,
    baixadoPor,
    baixadoEm: nowIso,
    ...(payload.observacao !== undefined && String(payload.observacao || '').trim()
      ? { observacao: String(payload.observacao).trim() }
      : {}),
    ...(prevMeta.faturaId ? { faturaStatus: 'paga' } : {}),
  };

  await pool.query(
    `UPDATE TransacoesFinanceiras
     SET status = 'pago',
         dataPagamento = ?,
         valorPago = ?,
         valorSaldo = 0,
         valorLiquido = ?,
         contaBancariaId = COALESCE(?, contaBancariaId),
         comprovante = COALESCE(?, comprovante),
         metadata = ?
     WHERE id = ?`,
    [dataPagamento, val, val, contaBancariaId, comprovanteUrl, JSON.stringify(nextMeta), txId]
  );

  if (tx.reservaId) {
    await pool.query(
      `UPDATE Reservas
       SET abastecimentoStatusCobranca = 'pago',
           abastecimentoComprovanteUrl = COALESCE(?, abastecimentoComprovanteUrl)
       WHERE id = ?`,
      [comprovanteUrl, tx.reservaId]
    );
  }

  // Se pertencer a uma fatura aberta e todas as outras transações da fatura estiverem pagas, fecha a fatura
  if (prevMeta.faturaId) {
    const fat = await getFaturaCombustivelById(prevMeta.faturaId);
    if (fat && fat.status === 'aberta') {
      const allPaid = (fat.transacoes || []).length > 0 && (fat.transacoes || []).every((t: any) => String(t.status || '').toLowerCase() === 'pago');
      if (allPaid) {
        await pool.query(
          `UPDATE FaturasCombustivel
           SET status = 'paga', dataPagamento = ?, metodoPagamentoBaixa = ?, contaBancariaId = COALESCE(?, contaBancariaId), baixadoPor = ?, updatedAt = ?
           WHERE id = ?`,
          [dataPagamento, metodoBaixa, contaBancariaId, baixadoPor, nowIso, fat.id]
        );
      }
    }
  }

  invalidateDbCache();
  invalidateTransacoesCache();
  const [freshRows]: any = await pool.query('SELECT * FROM TransacoesFinanceiras WHERE id = ? LIMIT 1', [txId]);
  return parseTransacaoRow((freshRows || [])[0]);
}

export async function getFuelRegistrosFromDb() {
  const pool = getDbPool();
  if (!pool) {
    throw new Error("MySQL Connection pool is offline.");
  }

  const [[txRows], [resRows], passeiosValeEmbarcacoes, prices]: any = await Promise.all([
    pool.query(`
      SELECT * FROM TransacoesFinanceiras
      WHERE LOWER(COALESCE(tipo, 'receita')) != 'despesa'
        AND LOWER(COALESCE(status, '')) NOT IN ('cancelado', 'estornado')
        AND (
          categoria IN ('Abastecimento Marina', 'combustivel', 'Combustível', 'Abastecimento', 'ABASTECIMENTO', 'RECEBIMENTO COMBUSTIVEL')
          OR LOWER(descricao) LIKE '%abastecimento%'
          OR LOWER(descricao) LIKE '%litros%'
        )
      ORDER BY dataVencimento DESC
    `),
    pool.query(`
      SELECT * FROM Reservas
      WHERE LOWER(COALESCE(status, '')) != 'cancelado'
        AND CAST(REPLACE(COALESCE(abastecimentoLitros, '0'), ',', '.') AS DECIMAL(10,2)) > 0
      ORDER BY data DESC, id DESC
    `),
    getPasseiosValeEmbarcacoes(false),
    getPartnerFuelPrices(),
  ]);

  return {
    transacoes: (txRows as any[]).map(parseTransacaoRow),
    reservations: (resRows as any[]).map(parseReservationRow),
    passeiosValeEmbarcacoes: passeiosValeEmbarcacoes || [],
    prices,
  };
}

export async function syncReservationFuelToFinance(
  reserva: any,
  actorName?: string
): Promise<{ transaction: any | null; queuedForConference: boolean }> {
  await ensureFuelEnhancementsSchema();
  const pool = getDbPool();
  if (!pool || !reserva?.id) {
    return { transaction: null, queuedForConference: false };
  }

  const litros = Number(String(reserva.abastecimentoLitros ?? 0).replace(',', '.'));
  if (!Number.isFinite(litros) || litros <= 0) {
    return { transaction: null, queuedForConference: false };
  }

  const [existingTxRows]: any = await pool.query(
    `SELECT * FROM TransacoesFinanceiras
     WHERE reservaId = ?
       AND status != 'cancelado'
       AND (categoria IN ('combustivel', 'Combustível', 'Abastecimento Marina') OR LOWER(descricao) LIKE '%abastecimento%')
     ORDER BY createdAt DESC
     LIMIT 1`,
    [reserva.id]
  );
  const existingTx = existingTxRows?.[0] ? parseTransacaoRow(existingTxRows[0]) : null;
  const existingMeta = existingTx?.metadata && typeof existingTx.metadata === 'object' ? existingTx.metadata : {};

  // Não sobrescrever transação que já foi aprovada/rejeitada pela Conferência Admin ou já está em fatura paga
  const isLockedConference = existingTx && (existingTx.conferenciaStatus === 'aprovado' || existingTx.conferenciaStatus === 'rejeitado');
  const isLockedPaidFatura = existingTx && existingMeta?.faturaStatus === 'paga' && String(existingTx.status || '').toLowerCase() === 'pago';

  const partnerPrices = await getPartnerFuelPrices();
  const detectedPartner = isPartnerFuelEntity({
    clienteId: reserva.clienteId,
    embarcacaoId: reserva.embarcacaoId,
    origem: reserva.origem,
    metodoPagamento: reserva.abastecimentoFormaPagamento,
  });

  const rawPm = String(reserva.abastecimentoFormaPagamento || '').toLowerCase().trim();
  const rawStatusCob = String(reserva.abastecimentoStatusCobranca || '').toLowerCase().trim();

  // Determinar método de pagamento efetivo
  let metodoPagamento = rawPm;
  if (!metodoPagamento) {
    if (detectedPartner === 'passeios_vale') metodoPagamento = 'fatura_passeios_vale';
    else if (detectedPartner === 'mexicano') metodoPagamento = 'fatura_mexicano';
    else if (detectedPartner === 'pecas_servicos') metodoPagamento = 'fatura_pecas_servicos';
    else if (rawStatusCob === 'pago') metodoPagamento = 'pix';
    else metodoPagamento = 'sem_cobranca';
  } else if (detectedPartner && rawStatusCob !== 'pago' && (metodoPagamento === 'sem_cobranca' || metodoPagamento === 'pendente')) {
    metodoPagamento =
      detectedPartner === 'passeios_vale'
        ? 'fatura_passeios_vale'
        : detectedPartner === 'pecas_servicos'
          ? 'fatura_pecas_servicos'
          : 'fatura_mexicano';
  }

  const isPartnerMethod =
    metodoPagamento === 'fatura_passeios_vale' ||
    metodoPagamento === 'fatura_mexicano' ||
    metodoPagamento === 'fatura_pecas_servicos';
  const partnerType: PartnerFuelType | null = metodoPagamento === 'fatura_passeios_vale'
    ? 'passeios_vale'
    : metodoPagamento === 'fatura_mexicano'
      ? 'mexicano'
      : metodoPagamento === 'fatura_pecas_servicos'
        ? 'pecas_servicos'
        : detectedPartner;
  const isAdminBilled = metodoPagamento === 'faturado';
  const isPaidNow = rawStatusCob === 'pago' && !isAdminBilled && !isPartnerMethod;
  const isSemCobranca = metodoPagamento === 'sem_cobranca' && !isPaidNow;

  // Buscar dados da embarcação para determinar empresa de destino (Vale vs Marina)
  let boatInfo: any = null;
  if (reserva.embarcacaoId && reserva.embarcacaoId !== 'embarcacao_avulsa') {
    if (String(reserva.embarcacaoId).startsWith('pv_boat_')) {
      const [pvRows]: any = await pool.query('SELECT id, nome, tipo FROM PasseiosValeEmbarcacoes WHERE id = ? LIMIT 1', [reserva.embarcacaoId]).catch(() => [[]]);
      boatInfo = pvRows?.[0] || null;
    } else {
      const [bRows]: any = await pool.query('SELECT id, nome, numero, modelo FROM Embarcacoes WHERE id = ? LIMIT 1', [reserva.embarcacaoId]).catch(() => [[]]);
      const [empRows]: any = await pool.query('SELECT empresa FROM EmbarcacaoEmpresas WHERE embarcacaoId = ?', [reserva.embarcacaoId]).catch(() => [[]]);
      if (bRows?.[0]) {
        boatInfo = { ...bRows[0], empresas: (empRows || []).map((e: any) => e.empresa) };
      }
    }
  }

  const isValeBoat = boatInfo?.empresas
    ? (boatInfo.empresas.includes('VALE') || !boatInfo.empresas.includes('MARINA'))
    : true;
  const boatLabel = boatInfo?.nome
    ? (boatInfo.numero && !String(boatInfo.nome).includes(String(boatInfo.numero)) ? `${boatInfo.nome} (${boatInfo.numero})` : boatInfo.nome)
    : (reserva.modeloAvulso || reserva.embarcacaoNome || 'Embarcação');

  const unitPrice = getFuelPrice(isSemCobranca ? 'pix' : metodoPagamento, partnerPrices);
  const storedTotal = Number(String(reserva.abastecimentoValorTotal ?? 0).replace(',', '.'));
  const computedTotal = Math.round(litros * unitPrice * 100) / 100;
  const finalValor = (isAdminBilled || isPartnerMethod)
    ? (Number.isFinite(storedTotal) && storedTotal > 0 ? Math.round(storedTotal * 100) / 100 : computedTotal)
    : (Number.isFinite(storedTotal) && storedTotal > 0 ? Math.round(storedTotal * 100) / 100 : computedTotal);
  const effectiveUnitPrice = litros > 0 ? Math.round((finalValor / litros) * 100) / 100 : unitPrice;

  const dataAbast = parseYMD(reserva.data) || parseYMD(reserva.abastecimentoDataHora) || getTodayBrasiliaStr();
  const observacao = String(reserva.abastecimentoObservacao || '').trim() || existingMeta?.observacao || null;
  const operador = String(reserva.abastecimentoOperador || reserva.operadorChegada || actorName || 'Operador').trim();
  const comprovante = reserva.abastecimentoComprovanteUrl || existingTx?.comprovante || null;

  let empresaDestino = 'Marina Velho Chico';
  let statusTx = 'lancado';
  let conferenciaStatus: string | null = existingTx?.conferenciaStatus ?? null;
  let queuedForConference = false;
  let dataPagamento: string | null = null;
  let descricao = '';

  if (isPartnerMethod) {
    empresaDestino = 'Marina Velho Chico';
    statusTx = (isLockedPaidFatura || rawStatusCob === 'pago') ? 'pago' : 'lancado';
    conferenciaStatus = null;
    dataPagamento = statusTx === 'pago' ? (existingTx?.dataPagamento || dataAbast) : null;
    const pLabel =
      metodoPagamento === 'fatura_passeios_vale'
        ? 'Passeios do Vale'
        : metodoPagamento === 'fatura_pecas_servicos'
          ? 'Peças e Serviços'
          : 'El Mexicano';
    descricao = `Abastecimento ${pLabel} (${boatLabel}): ${litros}L a R$${effectiveUnitPrice.toFixed(2)}/L`;
  } else if (isAdminBilled) {
    empresaDestino = isValeBoat ? 'Vale Administradora' : 'Marina Velho Chico';
    statusTx = isLockedConference ? existingTx!.status : 'aguardando_aprovacao';
    conferenciaStatus = isLockedConference ? existingTx!.conferenciaStatus : 'pendente';
    queuedForConference = !isLockedConference;
    descricao = `Abastecimento Faturado Administradora: ${litros}L a R$${effectiveUnitPrice.toFixed(2)}/L`;
  } else if (isPaidNow) {
    empresaDestino = 'Marina Velho Chico';
    statusTx = 'pago';
    conferenciaStatus = null;
    dataPagamento = existingTx?.dataPagamento || dataAbast;
    descricao = `Abastecimento Marina (${getFuelPaymentLabel(metodoPagamento)}): ${litros}L a R$${effectiveUnitPrice.toFixed(2)}/L`;
  } else {
    empresaDestino = 'Marina Velho Chico';
    statusTx = isLockedConference ? existingTx!.status : 'lancado';
    descricao = `Abastecimento Marina (Sem cobrança · Conferir): ${litros}L`;
  }

  const nextMeta: Record<string, any> = {
    ...existingMeta,
    litros,
    precoPorLitro: effectiveUnitPrice,
    dataAbastecimento: dataAbast,
    ...(observacao ? { observacao } : { observacao: null }),
    ...(partnerType && isPartnerMethod ? { faturaParceiro: partnerType } : {}),
  };

  if (isAdminBilled && !isLockedConference) {
    const prevConf = existingMeta?.conferencia || {};
    nextMeta.sendToGempRequested = true;
    nextMeta.conferencia = {
      ...prevConf,
      status: 'pendente',
      origem: 'MARINA_COMBUSTIVEL',
      empresaOrigem: 'Marina Velho Chico',
      empresaDestinoSugerida: empresaDestino,
      enviarAoGempAposAprovacao: true,
      solicitadoPor: prevConf.solicitadoPor || operador,
      solicitadoEm: prevConf.solicitadoEm || new Date().toISOString(),
      litros,
      precoPorLitro: effectiveUnitPrice,
      ...(observacao ? { observacao } : {}),
    };
  }

  const txId = existingTx?.id || `trans_fuel_res_${reserva.id}`;
  if (metodoPagamento === 'fatura_pecas_servicos') {
    await ensurePecasServicosClient(pool);
  }
  const clienteId =
    metodoPagamento === 'fatura_passeios_vale'
      ? PASSEIOS_VALE_CLIENT_ID
      : metodoPagamento === 'fatura_mexicano'
        ? MEXICANO_INTERNAL_CLIENT_ID
        : metodoPagamento === 'fatura_pecas_servicos'
          ? PECAS_SERVICOS_CLIENT_ID
          : (reserva.clienteId || existingTx?.clienteId || null);

  const txPayload: any = {
    id: txId,
    reservaId: reserva.id,
    tipo: 'receita',
    categoria: 'combustivel',
    empresa: empresaDestino,
    valor: finalValor,
    valorOriginal: finalValor,
    dataEmissao: dataAbast,
    dataVencimento: isLockedConference ? (existingTx?.dataVencimento || dataAbast) : dataAbast,
    dataPagamento,
    status: statusTx,
    conferenciaStatus,
    metodoPagamento,
    descricao,
    clienteId,
    embarcacaoId: reserva.embarcacaoId || existingTx?.embarcacaoId || null,
    operador,
    comprovante,
    comprovanteUrl: comprovante,
    metadata: nextMeta,
    createdAt: existingTx?.createdAt || new Date().toISOString(),
  };

  await upsertTransacao(txPayload);
  return { transaction: txPayload, queuedForConference };
}






