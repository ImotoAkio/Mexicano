// El Mexicano - Marina Club Velho Chico
import express from "express";
import path from "path";
import { uploadToR2, generatePresignedUrl, isR2Configured } from "./server-r2";
import { createStartupUI } from "./server-terminal-ui";
import sharp from "sharp";
import { createServer as createViteServer } from "vite";
import { Server as SocketIOServer } from "socket.io";
import http from "http";
import https from "https";
import { JWT } from "google-auth-library";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cors from "cors";
import fs from "fs";
import crypto from "crypto";
import compression from "compression";
import { PDFParse } from "pdf-parse";
import { apiLimiter, authLimiter, sensitiveLimiter, whatsappLimiter, mcpOAuthLimiter, requireAdminAuth, requireClientAuth, requireAnyAuth, requireMarinaManagerOrAdminAuth, upload } from "./server-routes/middlewares";
import clientRoutes from "./server-routes/client.routes";
import authRoutes from "./server-routes/auth.routes";
import marinaCaixaRoutes from "./server-routes/marina-caixa.routes";
import maintenanceRoutes from "./server-routes/maintenance.routes";
import chamadosRoutes from "./server-routes/chamados.routes";
import tiposManutencaoRoutes from "./server-routes/tipos-manutencao.routes";
import financeiroRoutes from "./server-routes/financeiro.routes";
import webhookRoutes from "./server-routes/webhook.routes";
import publicLeadsRoutes from "./server-routes/leads.routes";
import whatsappRoutes from "./server-routes/whatsapp.routes";
import whatsappAtendimentoRoutes from "./server-routes/whatsapp-atendimento.routes";
import { PDFDocument } from "pdf-lib";
import uploadRoutes from "./server-routes/upload.routes";
import funcionariosRoutes from "./server-routes/funcionarios.routes";
import fuelRoutes from "./server-routes/fuel.routes";
import { dbRoutes, logsRouter } from "./server-routes/db.routes";
import comercialRoutes from "./server-routes/comercial.routes";
import boletosRoutes from "./server-routes/boletos.routes";
import feedbacksRoutes from "./server-routes/feedbacks.routes";
import driveRoutes from "./server-routes/drive.routes";
import configRoutes from "./server-routes/config.routes";
import utvRoutes from "./server-routes/utv.routes";
import marinaAgendamentosRoutes from "./server-routes/marina-agendamentos.routes";
import notificationsRoutes from "./server-routes/notifications.routes";
import atividadesOperacionaisRoutes from "./server-routes/atividades-operacionais.routes";
import passeiosValeRoutes from "./server-routes/passeios-vale.routes";
import mcpRoutes, {
  buildOAuthProtectedResourceMetadata,
  buildOAuthAuthorizationServerMetadata,
  handleMcpOAuthRegister,
  handleMcpOAuthAuthorizeGet,
  handleMcpOAuthAuthorizePost,
  handleMcpOAuthToken,
} from "./server-routes/mcp.routes";
import { startNotificationScheduler } from "./server-notifications-scheduler";
import {
  getDbPool, getDbStatus, initializeDatabase, pullDatabase,
  upsertClient, deleteClient, upsertBoat, deleteBoat,
  upsertReservation, deleteReservation, bulkSyncDatabase,
  getConfigValue, setConfigValue, getClientByCpf,
  getAdminByUsername, getClientAuth, upsertClientAuth,
  getAllAdmins, createAdmin, updateAdmin, deleteAdmin,
  getAllTransacoes, upsertTransacao, deleteTransacao, syncClientFinancialStatus, syncMultipleClientsFinancialStatus, deleteAllTransacoes, deleteTransacoesByClientIds,
  getAllAtividades, upsertAtividade, deleteAtividade,
  getAllFeedbacks, upsertFeedback, deleteFeedback,
  upsertManutencao, deleteManutencao, getNextCodigoOS,
  upsertMecanico, deleteMecanico,
  getAllTiposManutencao, upsertTipoManutencao, deleteTipoManutencao,
  upsertFuncionario, deleteFuncionario,
  upsertFolga, deleteFolga,
  upsertEPI, deleteEPI, saveHistoricoEPI, upsertCatalogoEPI, deleteCatalogoEPI,
  getUserPreferences, upsertUserPreferences,
  getFuelInventoryFromDb, saveFuelInventoryInDb, getFuelHistoryFromDb, saveFuelHistoryInDb, resetFuelDataInDb, consumeFuelAtomicDb, restoreFuelAtomicDb,
  getAllChamados, upsertChamado, deleteChamado, getNextChamadoCode,
  getCaixaMarinaTransacoes, upsertCaixaMarinaTransacao, deleteCaixaMarinaTransacao,
  devolverColetesCaixaMarina, getCaixaMarinaFechamento, salvarCaixaMarinaFechamento,
  getAbastecimentosPendentesCaixa
} from "./server-db";
import { getOrRegisterAsaasCustomer, createAsaasCharge, getPixQrCode, createAsaasBulkCharge } from "./server-asaas";

// Load environment variables early
dotenv.config({ quiet: true });

const cleanEnvStr = (val?: string) => val ? val.replace(/^['"]|['"]$/g, '').trim() : '';
if (process.env.EVOLUTION_API_URL) process.env.EVOLUTION_API_URL = cleanEnvStr(process.env.EVOLUTION_API_URL);
if (process.env.EVOLUTION_API_KEY) process.env.EVOLUTION_API_KEY = cleanEnvStr(process.env.EVOLUTION_API_KEY);
if (process.env.EVOLUTION_INSTANCE) process.env.EVOLUTION_INSTANCE = cleanEnvStr(process.env.EVOLUTION_INSTANCE);
if (process.env.APP_URL) process.env.APP_URL = cleanEnvStr(process.env.APP_URL);

process.on("uncaughtException", (err) => {
  console.error("FATAL UNCAUGHT EXCEPTION:", err);
});
process.on("unhandledRejection", (reason, promise) => {
  console.error("FATAL UNHANDLED REJECTION:", reason);
});

// JWT secret — use env var or generate a random fallback (should be set in production)
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error("FATAL: JWT_SECRET must be defined in environment.");
  process.exit(1);
}
const JWT_EXPIRY = "8h";
const JWT_CLIENT_EXPIRY = "30d";

// Create Express app
// Allowed origins configuration
const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://192.168.5.152:3000"
];
if (process.env.APP_URL) {
  allowedOrigins.push(process.env.APP_URL);
  if (process.env.APP_URL.startsWith("https://")) {
    allowedOrigins.push(process.env.APP_URL.replace("https://", "http://"));
  }
}

function checkOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (origin.startsWith("http://192.168.")) return true;
  if (origin.endsWith(".echo.dev.br") || origin === "https://echo.dev.br") return true;
  if (origin === "https://gemini.google.com" || origin.endsWith(".google.com") || origin.endsWith(".googleusercontent.com")) return true;
  return false;
}

const app = express();
const httpServer = http.createServer(app);
export const io = new SocketIOServer(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (checkOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error("CORS not allowed"));
      }
    },
    methods: ["GET", "POST"],
    credentials: true
  }
});
app.locals.io = io; // Expose socket.io to route handlers via req.app.locals.io
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

// Security: Helmet HTTP headers (configured for SPA compatibility)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "https://frontend-cdn.perplexity.ai", "data:"],
      connectSrc: ["'self'", "https://www.googleapis.com", "https://api.open-meteo.com", "https://fonts.googleapis.com", "https://fonts.gstatic.com", "ws:", "wss:", "https://*.r2.cloudflarestorage.com", "https://*.r2.dev"],
      imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
      mediaSrc: ["'self'", "data:", "blob:", "https:", "http:"],
      frameSrc: ["'self'", "blob:", "data:", "https://*.r2.cloudflarestorage.com", "https://*.r2.dev", "https:", "http:"],
      upgradeInsecureRequests: null,
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginResourcePolicy: false,
  hsts: false,
}));

// CORS configuration - allow standard local development origins and production domain
app.use(cors({
  origin: (origin, callback) => {
    if (checkOriginAllowed(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true
}));

function maskSensitiveAudit(val: string): string {
  if (!val) return val;
  const clean = val.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.***.***-${clean.slice(-2)}`;
  }
  return val;
}

// Audit Logging Utility for LGPD Compliance (Art. 37)
export function writeAuditLog(userId: string, userRole: string, action: string, ip: string, details?: string) {
  const clientIp = ip || 'unknown';
  const timestamp = new Date().toISOString();
  const maskedUser = maskSensitiveAudit(userId);
  const logEntry = `[AUDIT] [${timestamp}] IP: ${clientIp} | User: ${maskedUser} (${userRole}) | Action: ${action} | Details: ${details || "N/A"}`;
  console.log(logEntry);
}

// Body parsing configurations
app.use(compression());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Static uploads directory
const uploadsDir = path.join(process.cwd(), 'uploads');
const boatsUploadsDir = path.join(uploadsDir, 'boats');
const clientsUploadsDir = path.join(uploadsDir, 'clients');
const checklistUploadsDir = path.join(uploadsDir, 'checklists');
const comprovantesUploadsDir = path.join(uploadsDir, 'comprovantes');
const driveUploadsDir = path.join(uploadsDir, 'drive');
const boletosUploadsDir = path.join(uploadsDir, 'boletos');
const contratosUploadsDir = path.join(uploadsDir, 'contratos');
const contratosAquisicaoUploadsDir = path.join(contratosUploadsDir, 'aquisicao');
const contratosGestaoUploadsDir = path.join(contratosUploadsDir, 'gestao');
const dpUploadsDir = path.join(uploadsDir, 'dp');

if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(boatsUploadsDir)) fs.mkdirSync(boatsUploadsDir, { recursive: true });
if (!fs.existsSync(clientsUploadsDir)) fs.mkdirSync(clientsUploadsDir, { recursive: true });
if (!fs.existsSync(checklistUploadsDir)) fs.mkdirSync(checklistUploadsDir, { recursive: true });
if (!fs.existsSync(comprovantesUploadsDir)) fs.mkdirSync(comprovantesUploadsDir, { recursive: true });
if (!fs.existsSync(driveUploadsDir)) fs.mkdirSync(driveUploadsDir, { recursive: true });
if (!fs.existsSync(boletosUploadsDir)) fs.mkdirSync(boletosUploadsDir, { recursive: true });
if (!fs.existsSync(contratosUploadsDir)) fs.mkdirSync(contratosUploadsDir, { recursive: true });
if (!fs.existsSync(contratosAquisicaoUploadsDir)) fs.mkdirSync(contratosAquisicaoUploadsDir, { recursive: true });
if (!fs.existsSync(contratosGestaoUploadsDir)) fs.mkdirSync(contratosGestaoUploadsDir, { recursive: true });
if (!fs.existsSync(dpUploadsDir)) fs.mkdirSync(dpUploadsDir, { recursive: true });

app.use('/uploads', express.static(uploadsDir, {
  setHeaders: (res, filePath) => {
    if (/\.(webp|jpe?g|png)$/i.test(filePath)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
    if (/\.pdf$/i.test(filePath)) {
      // O visualizador nativo de PDF do navegador é bloqueado por CSP restritiva; PDFs não executam scripts da página.
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Disposition', 'inline');
      return;
    }
    // Bloqueia execução de scripts nos arquivos enviados pelo cliente (Prevenção de XSS)
    res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline';");
    // Força download (attachment) de extensões perigosas que o navegador tentaria renderizar
    if (filePath.match(/\.(html|htm|svg|xml|js|json|css)$/i)) {
      res.set('Content-Disposition', 'attachment');
      res.set('X-Content-Type-Options', 'nosniff');
    }
  }
}));

// Fallback para arquivos de /uploads que foram enviados no servidor de produção (mexicano.echo.dev.br)
// quando o ambiente local compartilha o banco de dados remoto, evitando cair no fallback HTML do SPA.
app.use('/uploads', async (req, res) => {
  try {
    const host = (req.hostname || '').toLowerCase();
    if (host !== 'mexicano.echo.dev.br') {
      const safeRelPath = path.normalize(decodeURIComponent(req.path)).replace(/^(\.\.(\/|\\|$))+/, '');
      const localFilePath = path.join(uploadsDir, safeRelPath);
      if (localFilePath.startsWith(uploadsDir)) {
        const remoteUrl = `https://mexicano.echo.dev.br/uploads${req.path}`;
        const remoteRes = await fetch(remoteUrl);
        const contentType = remoteRes.headers.get('content-type') || '';
        if (remoteRes.ok && !contentType.includes('text/html')) {
          const buf = Buffer.from(await remoteRes.arrayBuffer());
          try {
            fs.mkdirSync(path.dirname(localFilePath), { recursive: true });
            fs.writeFileSync(localFilePath, buf);
          } catch {}
          if (contentType) res.set('Content-Type', contentType);
          res.set('Cache-Control', 'public, max-age=14400');
          res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline';");
          return res.status(200).send(buf);
        }
      }
    }
  } catch {}
  return res.status(404).end();
});


function setNoCacheHeaders(res: express.Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

function loadServerVersionInfo(): { buildId: string; builtAt: string } {
  const isProdEnv = process.env.NODE_ENV === 'production';
  if (isProdEnv) {
    try {
      const versionPath = path.join(process.cwd(), 'dist', 'version.json');
      if (fs.existsSync(versionPath)) {
        const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf-8'));
        if (parsed && typeof parsed.buildId === 'string' && parsed.buildId.trim()) {
          return {
            buildId: parsed.buildId,
            builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : new Date().toISOString(),
          };
        }
      }
    } catch {}
    return { buildId: String(Date.now()), builtAt: new Date().toISOString() };
  }
  return { buildId: 'dev', builtAt: new Date().toISOString() };
}

const serverVersionInfo = loadServerVersionInfo();

app.get(['/version.json', '/api/version'], (_req, res) => {
  setNoCacheHeaders(res);
  res.json(serverVersionInfo);
});

app.use('/api/', apiLimiter);

// Cache loaded client



// --- Core Extracted routes ---

app.use("/api/auth", authRoutes);
app.use("/api/marina/caixa", marinaCaixaRoutes);
app.use("/api/marina", marinaAgendamentosRoutes);
app.use("/api/manutencoes", maintenanceRoutes);
app.use("/api/chamados", chamadosRoutes);
app.use("/api/tipos-manutencao", tiposManutencaoRoutes);
// Route: Change password for logged in admin user
app.use('/api/client/', clientRoutes);
app.use('/api/financeiro', financeiroRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/webhook', webhookRoutes);
app.use('/api/leads', publicLeadsRoutes);
app.use("/api", whatsappRoutes);
app.use("/api", whatsappAtendimentoRoutes);

app.use("/api/db", dbRoutes);
app.use("/api/comercial", comercialRoutes);
app.use("/api", comercialRoutes);
app.use("/api", boletosRoutes);
app.use("/api", feedbacksRoutes);
app.use("/api", driveRoutes);
app.use("/api", configRoutes);
app.use("/api/logs", logsRouter);
app.use("/api/fuel", fuelRoutes);
app.use("/api", funcionariosRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/utv", utvRoutes);
app.use("/api", notificationsRoutes);
app.use("/api/atividades-operacionais", atividadesOperacionaisRoutes);
app.use("/api/passeios-vale", passeiosValeRoutes);
app.use("/api", mcpRoutes);

// --- MCP OAuth 2.1 Discovery & Authorization Endpoints at Root (RFC 9728 / RFC 8414 / RFC 7591) ---
app.get("/.well-known/oauth-protected-resource*", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.json(buildOAuthProtectedResourceMetadata(req));
});
app.get("/.well-known/oauth-authorization-server*", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.json(buildOAuthAuthorizationServerMetadata(req));
});
app.get("/.well-known/openid-configuration*", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.json(buildOAuthAuthorizationServerMetadata(req));
});
app.post(["/oauth/register", "/register"], mcpOAuthLimiter, handleMcpOAuthRegister);
app.get(["/oauth/authorize", "/authorize"], handleMcpOAuthAuthorizeGet);
app.post(["/oauth/authorize", "/authorize"], mcpOAuthLimiter, handleMcpOAuthAuthorizePost);
app.post(["/oauth/token", "/token"], mcpOAuthLimiter, handleMcpOAuthToken);

// Short Magic Link direct redirect for client WhatsApp notifications
app.get("/m/:code", async (req, res) => {
  try {
    const code = req.params.code;
    if (!code) return res.redirect("/portal");

    const pool = (await import("./server-db")).getDbPool();
    if (!pool) return res.redirect("/portal");

    const nowIso = new Date().toISOString();
    const [rows] = await pool.query(
      "SELECT * FROM MagicLinks WHERE code = ? AND expiresAt > ? LIMIT 1",
      [code, nowIso]
    );
    const linkRecord = (rows as any[])[0];

    if (!linkRecord) {
      console.warn(`[MagicLink] Código '${code}' inválido ou expirado.`);
      return res.redirect("/portal?expirado=1");
    }

    // Registra acesso
    await pool.query(
      "UPDATE MagicLinks SET accessCount = accessCount + 1, lastAccessedAt = ? WHERE id = ?",
      [nowIso, linkRecord.id]
    ).catch(() => {});

    const { ensureValidMagicLinkToken } = await import("./server-notifications-scheduler");
    const validToken = await ensureValidMagicLinkToken(linkRecord);

    // Redireciona com 302 para o portal carregando o token do cliente e a reserva alvo
    return res.redirect(`/portal?token=${encodeURIComponent(validToken)}&reserva=${encodeURIComponent(linkRecord.reservaId || '')}`);
  } catch (err) {
    console.error("Erro no redirecionamento do short link /m/:code:", err);
    return res.redirect("/portal");
  }
});



// Route: Public endpoint to view a shared checklist by reservation ID
app.get("/api/public/checklist/:checklistId", async (req, res) => {
  try {
    const { checklistId } = req.params;
    if (!checklistId) {
      return res.status(400).json({ success: false, message: "ID do checklist é obrigatório." });
    }

    const dbData = await pullDatabase();
    const reserva = dbData.reservations?.find((r: any) => r.id === checklistId);

    if (!reserva) {
      return res.status(404).json({ success: false, message: "Checklist de reserva não encontrado." });
    }

    // Anexar dados estritamente públicos e não sensíveis do checklist
    let embarcacao = null;
    if (reserva.embarcacaoId) {
       embarcacao = dbData.embarcacoes?.find((e: any) => e.id === reserva.embarcacaoId);
    }

    return res.json({
      success: true,
      checklist: {
        id: reserva.id,
        data: reserva.data,
        dataAgendamento: reserva.dataAgendamento || reserva.data,
        embarcacaoNome: reserva.embarcacaoNome || embarcacao?.nome || "Embarcação",
        embarcacaoTipo: reserva.embarcacaoTipo || embarcacao?.tipo || undefined,
        horaDescida: reserva.horaDescida || null,
        horaChegada: reserva.horaChegada || null,
        horaSubida: reserva.horaSubida || null,
        fotosChecklistDescida: reserva.fotosChecklistDescida || null,
        fotosChecklistSaida: reserva.fotosChecklistSaida || null,
        fotosChecklistChegada: reserva.fotosChecklistChegada || null,
        fotosChecklistSubida: reserva.fotosChecklistSubida || null,
        checklistEquipamentos: reserva.checklistEquipamentos || null,
        checklistObservacoes: reserva.checklistObservacoes || null,
        embarcacaoDetalhes: embarcacao ? { id: embarcacao.id, nome: embarcacao.nome, tipo: embarcacao.tipo } : null,
      }
    });

  } catch (err: any) {
    console.error("Error fetching shared checklist:", err);
    return res.status(500).json({ success: false, message: "Erro interno ao carregar checklist." });
  }
});

// Socket.io integration
io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
  if (!token) {
    return next(new Error("Authentication token required"));
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] }) as any;
    if (!decoded?.role || String(decoded?.type || "").startsWith("mcp_oauth_")) {
      return next(new Error("Unauthorized token type"));
    }
    (socket as any).user = decoded;
    next();
  } catch (err) {
    return next(new Error("Invalid or expired authentication token"));
  }
});

io.on("connection", async (socket) => {
  socket.emit('app_version', serverVersionInfo);
  const user = (socket as any).user;
  const username = user?.nome || user?.username || 'Usuário';
  const role = (user?.role || '').toLowerCase();

  // Entrar nas salas apropriadas com base no perfil
  if (role === 'client') {
    socket.join(`client:${user.id}`);
    try {
      const pool = getDbPool();
      if (pool) {
        const [cRows]: any = await pool.query("SELECT embarcacaoId, embarcacoes FROM Clientes WHERE id = ? LIMIT 1", [user.id]);
        const client = cRows[0];
        if (client) {
          let parsedEbs: any[] = [];
          if (client.embarcacoes) {
            try { parsedEbs = typeof client.embarcacoes === 'string' ? JSON.parse(client.embarcacoes) : client.embarcacoes; } catch {}
          }
          const clientBoats = Array.isArray(parsedEbs) && parsedEbs.length > 0
            ? parsedEbs.map((eb: any) => eb.embarcacaoId)
            : [client.embarcacaoId];
          clientBoats.forEach((boatId: string) => {
            if (boatId) socket.join(`boat:${boatId}`);
          });
        }
      }
    } catch (e) {
      console.warn("Falha ao associar barcos ao socket do cliente:", e);
    }
  } else {
    // Membros da equipe / administração entram na sala staff
    socket.join("staff");
  }

  socket.on("sendMessage", async (data) => {
    // Apenas operadores e administradores podem enviar mensagens no chat interno
    if (role === 'client') {
      return;
    }

    try {
      const currentPool = getDbPool();
      if (!currentPool) return;
      
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).substr(2,5)}`;
      const newMsg = {
        id: msgId,
        senderId: user.id || user.username,
        senderName: user.nome || user.username || 'Operador',
        content: data.content,
        isSystemMessage: 0,
        createdAt: new Date().toISOString()
      };

      await currentPool.query(
        "INSERT INTO ChatMessages (id, senderId, senderName, content, createdAt, isSystemMessage) VALUES (?, ?, ?, ?, ?, ?)",
        [newMsg.id, newMsg.senderId, newMsg.senderName, newMsg.content, newMsg.createdAt, newMsg.isSystemMessage]
      );

      // Envia a mensagem do chat interno exclusivamente para a equipe
      io.to("staff").emit("receiveMessage", newMsg);
    } catch (err) {
      console.error("Socket error saving msg:", err);
    }
  });

  socket.on("disconnect", () => {
    // Desconectado
  });
});

// ---------------- Vite Middleware Routing ----------------

async function setupViteAndListen() {
  const isProd = process.env.NODE_ENV === "production";
  const dbName = cleanEnvStr(process.env.DB_NAME) || "não configurado";
  const ui = createStartupUI({
    port: PORT,
    mode: isProd ? "production" : "development",
    dbName,
  });

  ui.start();
  ui.setStep("env", "done", `JWT · CORS · ${isR2Configured() ? "R2 ativo" : "R2 local"}`);

  let dbConnected = false;

  // Inicia o servidor Vite em paralelo com o banco em modo dev para acelerar o boot
  const vitePromise = !isProd
    ? createViteServer({
        clearScreen: false,
        server: {
          middlewareMode: true,
          hmr: { server: httpServer }
        },
        appType: "spa"
      }).then(
        (server) => ({ server, error: null as any }),
        (error) => ({ server: null as Awaited<ReturnType<typeof createViteServer>> | null, error })
      )
    : null;

  // Initialize Database Pool & ensure DB tables exist in MySQL/MariaDB
  try {
    dbConnected = Boolean(
      await initializeDatabase({
        silent: true,
        onStep: (stepId, status, detail) => ui.setStep(stepId, status, detail),
        onActivity: (stepId, fraction, activity) => ui.setActivity(stepId, fraction, activity),
        onNotice: (message) => ui.addNotice(message),
      })
    );
  } catch (e: any) {
    ui.setStep("db_connect", "error", e?.message || "Falha ao inicializar banco");
    ui.addNotice(`Erro ao inicializar banco de dados: ${e?.message || e}`);
  }

  ui.setStep("scheduler", "running", "Iniciando agendador inteligente...");
  try {
    startNotificationScheduler({ silent: true });
    ui.setStep("scheduler", "done", "WhatsApp & GEMP prontos");
  } catch (schedErr: any) {
    ui.setStep("scheduler", "warn", "Agendador indisponível");
    ui.addNotice(`Não foi possível iniciar o agendador: ${schedErr?.message || schedErr}`);
  }

  ui.setStep("http", "running", isProd ? "Carregando build estático (dist)..." : "Integrando middleware Vite HMR...");

  if (!isProd && vitePromise) {
    // Development mode uses Vite Dev Middleware for HMR/Asset bundle
    ui.setActivity("http", 0.35, "Integrando middleware Vite HMR...");
    const { server: vite, error: viteError } = await vitePromise;
    if (viteError || !vite) {
      throw viteError || new Error("Falha ao inicializar Vite Dev Server.");
    }

    app.use(vite.middlewares);
    ui.setActivity("http", 0.8, "Abrindo listener HTTP + Socket.IO...");
  } else {
    // Production mode serves the compiled final static package
    ui.setActivity("http", 0.4, "Carregando build estático (dist)...");
    const distPath = path.join(process.cwd(), "dist");
    
    // Global JSON error handler for API routes
    app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
      console.error("Express API Error:", err);
      if (req.path.startsWith("/api/")) {
        return res.status(err.status || 500).json({
          error: true,
          message: err.message || "Erro interno do servidor."
        });
      }
      next(err);
    });

    const NO_CACHE_EXT = /\.(html|webmanifest)$/i;
    const NO_CACHE_BASENAMES = new Set(['sw.js', 'registerSW.js', 'push-sw.js', 'version.json']);

    app.use(express.static(distPath, {
      etag: true,
      lastModified: true,
      setHeaders: (res, filePath) => {
        const base = path.basename(filePath);
        const normalized = filePath.replace(/\\/g, '/');
        if (NO_CACHE_EXT.test(base) || NO_CACHE_BASENAMES.has(base)) {
          setNoCacheHeaders(res);
        } else if (normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        }
      },
    }));

    const indexPath = path.join(distPath, "index.html");
    let cachedIndexHtml: string | null = null;
    let cachedAdminHtml: string | null = null;
    try {
      cachedIndexHtml = fs.readFileSync(indexPath, "utf-8");
      cachedAdminHtml = cachedIndexHtml
        .replace('href="/manifest.webmanifest"', 'href="/manifest-admin.webmanifest"')
        .replace(
          '<meta name="apple-mobile-web-app-title" content="Vila Náutica" />',
          '<meta name="apple-mobile-web-app-title" content="Marina Op." />'
        );
    } catch {}

    app.get("*", (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path === '/sw.js' ||
        req.path === '/registerSW.js' ||
        /^\/workbox-[^/]+\.js$/i.test(req.path)
      ) {
        setNoCacheHeaders(res);
        return res.status(404).end();
      }
      setNoCacheHeaders(res);
      if (req.path.startsWith("/admin") && cachedAdminHtml) {
        return res.type("text/html; charset=utf-8").send(cachedAdminHtml);
      }
      if (cachedIndexHtml) {
        return res.type("text/html; charset=utf-8").send(cachedIndexHtml);
      }
      res.sendFile(indexPath);
    });
    ui.setActivity("http", 0.8, "Abrindo listener HTTP + Socket.IO...");
  }

  // Bind server listener
  httpServer.listen(PORT, "0.0.0.0", () => {
    ui.setStep("http", "done", isProd ? `Dist estático · porta ${PORT}` : `Vite HMR · porta ${PORT}`);
    ui.finish({ dbConnected });
    ui.startInteractiveSelector({
      openUrl: `http://localhost:${PORT}`,
      getDbStatus,
      onShutdown: () => {
        httpServer.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 1000).unref();
      },
    });
  });
}

// Start Server Setup
setupViteAndListen().catch((error) => {
  console.error("Vite/Express Setup failed crash:", error);
});



