import crypto from "crypto";
import { getDbPool } from "./server-db";
import { sendPushToStaffRoles } from "./server-push";

export type OperadorNotificationType =
  | "agendamento"
  | "confirmacao"
  | "cancelamento"
  | "descida"
  | "abastecimento"
  | "pronta"
  | "saida"
  | "chegada"
  | "subida"
  | "cancelado"
  | "combustivel"
  | "fila"
  | "update"
  | "info";

export type OperadorNotificationSeverity = "info" | "success" | "warning" | "alert";

export interface OperadorNotificationPayload {
  id: string;
  title: string;
  message: string;
  timestamp: number;
  type: OperadorNotificationType;
  severity: OperadorNotificationSeverity;
  read: boolean;
  operacao: string;
  boatCode?: string;
  boatName?: string;
  clientName?: string;
  previsaoSaida?: string;
  vaga?: string;
  reservationId?: string;
  eventDate: string;
  actorUserId?: string;
  acessoriosResumo?: string;
}

let tablesReadyPromise: Promise<void> | null = null;
let lastPruneMs = 0;

export function getTodayBrasilia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getDateDaysAgoBrasilia(daysAgo: number): string {
  const dt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

export async function ensureMarinaOperadorNotificationTables(): Promise<void> {
  const pool = getDbPool();
  if (!pool) return;
  if (!tablesReadyPromise) {
    tablesReadyPromise = (async () => {
      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS MarinaOperadorNotifications (
            id VARCHAR(80) PRIMARY KEY,
            eventDate VARCHAR(10) NOT NULL,
            type VARCHAR(40) NOT NULL,
            severity VARCHAR(20) NOT NULL,
            operacao VARCHAR(80) NOT NULL,
            title VARCHAR(200) NOT NULL,
            message VARCHAR(500) NOT NULL,
            boatCode VARCHAR(30) NULL,
            clientName VARCHAR(160) NULL,
            previsaoSaida VARCHAR(40) NULL,
            vaga VARCHAR(40) NULL,
            reservationId VARCHAR(80) NULL,
            actorUserId VARCHAR(80) NULL,
            actorName VARCHAR(120) NULL,
            acessoriosResumo VARCHAR(255) NULL,
            dedupeKey VARCHAR(180) NULL,
            createdAt VARCHAR(50) NOT NULL,
            INDEX idx_mon_date_created (eventDate, createdAt),
            INDEX idx_mon_dedupe (dedupeKey, createdAt)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);
        try {
          await pool.query(
            `ALTER TABLE MarinaOperadorNotifications ADD COLUMN acessoriosResumo VARCHAR(255) NULL`
          );
        } catch {}
        await pool.query(`
          CREATE TABLE IF NOT EXISTS MarinaOperadorNotificationReads (
            notificationId VARCHAR(80) NOT NULL,
            adminUserId VARCHAR(80) NOT NULL,
            readAt VARCHAR(50) NOT NULL,
            PRIMARY KEY (notificationId, adminUserId),
            INDEX idx_monr_user (adminUserId)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);
      } catch (err) {
        tablesReadyPromise = null;
        throw err;
      }
    })();
  }
  await tablesReadyPromise;
}

export function formatStrictBoatCode(boat?: any, reservation?: any): string {
  if (boat) {
    if (boat.numero !== undefined && boat.numero !== null && String(boat.numero).trim() !== "") {
      const cleanNum = String(boat.numero).trim().toUpperCase().replace(/^M/i, "");
      if (/^\d+$/.test(cleanNum)) return `M${cleanNum.padStart(2, "0")}`;
      if (cleanNum) return cleanNum;
    }
    if (boat.nome) {
      const match = String(boat.nome).match(/M\d+/i);
      if (match) return match[0].toUpperCase();
    }
    if (boat.id) {
      const match = String(boat.id).match(/M\d+/i);
      if (match) return match[0].toUpperCase();
    }
    if (typeof boat === "string") {
      const match = boat.match(/M\d+/i);
      if (match) return match[0].toUpperCase();
      const clean = boat.trim().toUpperCase().replace(/^M/i, "");
      if (/^\d+$/.test(clean)) return `M${clean.padStart(2, "0")}`;
    }
  }

  if (reservation) {
    const fields = [
      reservation.embarcacaoNumero,
      reservation.barcoNome,
      reservation.embarcacaoNome,
      reservation.embarcacaoId,
      reservation.modeloAvulso,
    ];
    for (const f of fields) {
      if (!f) continue;
      const str = String(f).trim();
      const match = str.match(/M\d+/i);
      if (match) return match[0].toUpperCase();
      const clean = str.replace(/^M/i, "").trim();
      if (/^\d+$/.test(clean)) return `M${clean.padStart(2, "0")}`;
    }
    const fallbackName = reservation.embarcacaoNome || reservation.modeloAvulso || boat?.nome;
    if (fallbackName) return String(fallbackName).trim().slice(0, 28);
  }

  if (boat?.nome) return String(boat.nome).trim().slice(0, 28);
  return "M--";
}

function maybePruneOldNotifications(pool: any) {
  const now = Date.now();
  if (now - lastPruneMs < 60 * 60 * 1000) return;
  lastPruneMs = now;
  const cutoffDate = getDateDaysAgoBrasilia(3);
  void (async () => {
    try {
      await pool.query(
        `DELETE r FROM MarinaOperadorNotificationReads r
         INNER JOIN MarinaOperadorNotifications n ON n.id = r.notificationId
         WHERE n.eventDate < ?`,
        [cutoffDate]
      );
      await pool.query("DELETE FROM MarinaOperadorNotifications WHERE eventDate < ?", [cutoffDate]);
    } catch {}
  })();
}

export interface DispatchOperadorEventParams {
  io?: any;
  eventDate?: string;
  type: OperadorNotificationType;
  severity: OperadorNotificationSeverity;
  operacao: string;
  boatCode?: string;
  clientName?: string;
  previsaoSaida?: string;
  vaga?: string;
  reservationId?: string;
  actorUserId?: string;
  actorName?: string;
  dedupeKey?: string;
  acessoriosResumo?: string;
  customTitle?: string;
  customMessage?: string;
}

function formatAcessoriosResumoForNotif(raw: any): string | undefined {
  if (!raw) return undefined;
  let obj = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return undefined;
  }

  const items: string[] = [];
  if (obj.tenda) items.push("Tenda");
  if (obj.mesa) items.push("Mesa");
  if (obj.churrasqueira) items.push("Churrasqueira");
  const bancos = Number(obj.bancos) || 0;
  if (bancos > 0) items.push(`${bancos} Cad.`);
  if (obj.gelo) items.push("Gelo");

  if (items.length > 0) {
    return items.join(", ");
  }
  return "Sem acessórios";
}

export async function dispatchMarinaOperadorEvent(
  params: DispatchOperadorEventParams
): Promise<OperadorNotificationPayload | null> {
  const todayStr = getTodayBrasilia();
  const eventDate = (params.eventDate || todayStr).slice(0, 10);
  if (eventDate !== todayStr) {
    return null;
  }

  const pool = getDbPool();
  if (!pool) return null;

  await ensureMarinaOperadorNotificationTables();

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (params.dedupeKey) {
    const cutoffIso = new Date(nowMs - 90 * 1000).toISOString();
    const [existingRows] = await pool.query(
      `SELECT id FROM MarinaOperadorNotifications
       WHERE dedupeKey = ? AND createdAt >= ?
       LIMIT 1`,
      [params.dedupeKey, cutoffIso]
    );
    if ((existingRows as any[]).length > 0) {
      return null;
    }
  }

  const boatCode = params.boatCode || undefined;
  const clientName = params.clientName || undefined;
  const previsaoSaida = params.previsaoSaida || undefined;
  const acessoriosResumo = params.acessoriosResumo ? params.acessoriosResumo.slice(0, 255) : undefined;

  const title =
    params.customTitle ||
    (boatCode ? `${params.operacao} • ${boatCode}` : params.operacao);

  const acessoriosMsgSuffix = acessoriosResumo
    ? acessoriosResumo === "Sem acessórios"
      ? " | Sem acessórios"
      : ` | Acessórios: ${acessoriosResumo}`
    : "";

  const baseMessage =
    clientName
      ? `Cliente: ${clientName}${previsaoSaida ? ` | Previsão: ${previsaoSaida}` : ""}`
      : previsaoSaida
        ? `Previsão: ${previsaoSaida}`
        : params.operacao;

  const message =
    params.customMessage || `${baseMessage}${acessoriosMsgSuffix}`;

  const id = `mon_${nowMs}_${crypto.randomBytes(3).toString("hex")}`;

  await pool.query(
    `INSERT INTO MarinaOperadorNotifications
      (id, eventDate, type, severity, operacao, title, message, boatCode, clientName, previsaoSaida, vaga, reservationId, actorUserId, actorName, acessoriosResumo, dedupeKey, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      eventDate,
      params.type,
      params.severity,
      params.operacao.slice(0, 80),
      title.slice(0, 200),
      message.slice(0, 500),
      boatCode ? boatCode.slice(0, 30) : null,
      clientName ? clientName.slice(0, 160) : null,
      previsaoSaida ? previsaoSaida.slice(0, 40) : null,
      params.vaga ? String(params.vaga).slice(0, 40) : null,
      params.reservationId ? String(params.reservationId).slice(0, 80) : null,
      params.actorUserId ? String(params.actorUserId).slice(0, 80) : null,
      params.actorName ? String(params.actorName).slice(0, 120) : null,
      acessoriosResumo || null,
      params.dedupeKey ? params.dedupeKey.slice(0, 180) : null,
      nowIso,
    ]
  );

  if (params.actorUserId) {
    await pool
      .query(
        `INSERT IGNORE INTO MarinaOperadorNotificationReads (notificationId, adminUserId, readAt)
         VALUES (?, ?, ?)`,
        [id, String(params.actorUserId), nowIso]
      )
      .catch(() => {});
  }

  const item: OperadorNotificationPayload = {
    id,
    title,
    message,
    timestamp: nowMs,
    type: params.type,
    severity: params.severity,
    read: false,
    operacao: params.operacao,
    boatCode,
    boatName: boatCode,
    clientName,
    previsaoSaida,
    vaga: params.vaga,
    reservationId: params.reservationId,
    eventDate,
    actorUserId: params.actorUserId ? String(params.actorUserId) : undefined,
    acessoriosResumo,
  };

  if (params.io) {
    params.io.to("staff").emit("marina_operador_notification", item);
  }

  const pushUrl = `/admin?notif=${encodeURIComponent(id)}${
    boatCode ? `&boat=${encodeURIComponent(boatCode)}` : ""
  }`;
  const pushTag = params.reservationId
    ? `marina-op-${params.reservationId}-${params.type}`
    : `marina-op-${id}`;

  void sendPushToStaffRoles(
    ["marina_operador"],
    {
      title,
      body: message,
      url: pushUrl,
      tag: pushTag,
      suppressIfFocused: true,
      renotify: true,
      notificationId: id,
      reservationId: params.reservationId,
      boatCode,
    },
    params.actorUserId ? { excludeUserId: String(params.actorUserId) } : undefined
  ).catch((err) => {
    console.warn("[MarinaOperadorNotif] Erro ao enviar Push:", err?.message || err);
  });

  maybePruneOldNotifications(pool);

  return item;
}

export async function notifyReservationChangeForOperador(params: {
  io?: any;
  action: string;
  previous?: any | null;
  next?: any | null;
  actorUserId?: string;
  actorName?: string;
}): Promise<OperadorNotificationPayload | null> {
  const { io, action, previous, next, actorUserId, actorName } = params;
  const target = next || previous;
  if (!target) return null;

  const eventDate = String(next?.data || next?.date || previous?.data || previous?.date || "").slice(0, 10);
  if (eventDate !== getTodayBrasilia()) {
    return null;
  }

  const isPrevCancelled =
    previous?.status === "cancelado" || previous?.statusMarina === "cancelada";
  const isNextCancelled =
    next?.status === "cancelado" || next?.statusMarina === "cancelada";

  const prevAcessoriosResumo = formatAcessoriosResumoForNotif(previous?.acessoriosSolicitados);
  const nextAcessoriosResumo = formatAcessoriosResumoForNotif(
    next?.acessoriosSolicitados ?? target?.acessoriosSolicitados
  );

  let operacao: string | null = null;
  let type: OperadorNotificationType = "info";
  let severity: OperadorNotificationSeverity = "info";

  if (
    action === "delete" ||
    action === "cancel" ||
    (isNextCancelled && !isPrevCancelled)
  ) {
    if (isPrevCancelled && action !== "delete") return null;
    operacao = "Cancelamento";
    type = "cancelamento";
    severity = "warning";
  } else if (
    action === "checkin" ||
    action === "confirm" ||
    (next?.status === "confirmado" && previous?.status !== "confirmado") ||
    (next?.statusMarina === "confirmada" && previous?.statusMarina !== "confirmada")
  ) {
    operacao = "Saída Confirmada";
    type = "confirmacao";
    severity = "success";
  } else if (action === "fila") {
    operacao = "Adicionada na Fila";
    type = "fila";
    severity = "info";
  } else if (action === "new" || action === "create" || !previous) {
    if (isNextCancelled) return null;
    operacao = "Novo Agendamento";
    type = "agendamento";
    severity = "info";
  } else if (
    (next?.horaDescida && !previous?.horaDescida) ||
    ((next?.statusMarina === "descida" ||
      next?.statusMarina === "pier" ||
      next?.statusMarina === "pronta") &&
      previous?.statusMarina !== next?.statusMarina)
  ) {
    operacao = "Descida pro Píer";
    type = "descida";
    severity = "success";
  } else if (
    (next?.horaSaida && !previous?.horaSaida) ||
    ((next?.statusMarina === "saida" || next?.statusMarina === "navegando") &&
      previous?.statusMarina !== next?.statusMarina)
  ) {
    operacao = "Saída p/ Água";
    type = "saida";
    severity = "info";
  } else if (
    (next?.horaChegada && !previous?.horaChegada) ||
    (next?.statusMarina === "chegada" && previous?.statusMarina !== "chegada")
  ) {
    operacao = "Retorno ao Píer";
    type = "chegada";
    severity = "info";
  } else if (
    (next?.horaSubida && !previous?.horaSubida) ||
    (next?.statusMarina === "guardada" && previous?.statusMarina !== "guardada")
  ) {
    operacao = "Embarcação Guardada";
    type = "subida";
    severity = "success";
  } else if (
    Number(next?.abastecimentoLitros || 0) > 0 &&
    Number(next?.abastecimentoLitros || 0) !== Number(previous?.abastecimentoLitros || 0)
  ) {
    operacao = "Abastecimento";
    type = "abastecimento";
    severity = "info";
  } else if (
    previous &&
    next?.previsaoSaida &&
    next.previsaoSaida !== previous.previsaoSaida &&
    !isNextCancelled
  ) {
    operacao = "Horário Atualizado";
    type = "update";
    severity = "info";
  } else if (
    previous &&
    !isNextCancelled &&
    nextAcessoriosResumo &&
    nextAcessoriosResumo !== prevAcessoriosResumo
  ) {
    operacao = "Acessórios Atualizados";
    type = "update";
    severity = "info";
  } else {
    return null;
  }

  const pool = getDbPool();
  let boat: any = target.embarcacao || null;
  let client: any = target.cliente || null;

  const embarcacaoId = target.embarcacaoId;
  const clienteId = target.clienteId;

  if (pool) {
    try {
      const [boatRes, clientRes] = await Promise.all([
        !boat && embarcacaoId && embarcacaoId !== "embarcacao_avulsa"
          ? pool.query("SELECT id, nome, numero, vaga, tipo FROM Embarcacoes WHERE id = ? LIMIT 1", [embarcacaoId])
          : Promise.resolve([[]]),
        !client &&
        clienteId &&
        clienteId !== "cliente_avulso" &&
        clienteId !== "cliente_marina"
          ? pool.query("SELECT id, nome FROM Clientes WHERE id = ? LIMIT 1", [clienteId])
          : Promise.resolve([[]]),
      ]);
      if (!boat) boat = (boatRes[0] as any[])[0] || null;
      if (!client) client = (clientRes[0] as any[])[0] || null;
    } catch {}
  }

  const boatCode = formatStrictBoatCode(boat, target);
  const clientName =
    client?.nome ||
    target.clienteNome ||
    target.nomeAvulso ||
    "Não informado";
  const previsaoSaida =
    target.previsaoSaida || target.horaSaida || target.horaDescida || "Não informada";
  const vaga = boat?.vaga || target.embarcacaoVaga || undefined;
  const includeAcessoriosResumo =
    nextAcessoriosResumo &&
    ["confirmacao", "agendamento", "fila", "descida", "update"].includes(type);
  const acessoriosResumo = includeAcessoriosResumo ? nextAcessoriosResumo : undefined;

  const reservationId = target.id ? String(target.id) : undefined;
  const dedupeKey = reservationId
    ? `res:${reservationId}:${type}:${previsaoSaida}${
        type === "update" || type === "confirmacao" ? `:${acessoriosResumo || ""}` : ""
      }`
    : undefined;

  return dispatchMarinaOperadorEvent({
    io,
    eventDate,
    type,
    severity,
    operacao,
    boatCode,
    clientName,
    previsaoSaida,
    vaga,
    reservationId,
    actorUserId,
    actorName,
    dedupeKey,
    acessoriosResumo,
  });
}

export async function listTodayOperadorNotifications(
  adminUserId: string,
  onlyUnread = false
): Promise<{
  date: string;
  notifications: OperadorNotificationPayload[];
  unreadCount: number;
}> {
  const todayStr = getTodayBrasilia();
  const pool = getDbPool();
  if (!pool) {
    return { date: todayStr, notifications: [], unreadCount: 0 };
  }

  await ensureMarinaOperadorNotificationTables();

  const [rows] = await pool.query(
    `SELECT n.*,
            CASE WHEN r.notificationId IS NULL THEN 0 ELSE 1 END AS isRead
     FROM MarinaOperadorNotifications n
     LEFT JOIN MarinaOperadorNotificationReads r
       ON r.notificationId = n.id AND r.adminUserId = ?
     WHERE n.eventDate = ?
     ORDER BY n.createdAt DESC
     LIMIT 150`,
    [String(adminUserId), todayStr]
  );

  const allItems: OperadorNotificationPayload[] = (rows as any[]).map((row) => ({
    id: row.id,
    title: row.title,
    message: row.message,
    timestamp: row.createdAt ? new Date(row.createdAt).getTime() || Date.now() : Date.now(),
    type: (row.type || "info") as OperadorNotificationType,
    severity: (row.severity || "info") as OperadorNotificationSeverity,
    read: Boolean(row.isRead),
    operacao: row.operacao,
    boatCode: row.boatCode || undefined,
    boatName: row.boatCode || undefined,
    clientName: row.clientName || undefined,
    previsaoSaida: row.previsaoSaida || undefined,
    vaga: row.vaga || undefined,
    reservationId: row.reservationId || undefined,
    eventDate: row.eventDate,
    actorUserId: row.actorUserId || undefined,
    acessoriosResumo: row.acessoriosResumo || undefined,
  }));

  const unreadCount = allItems.filter((n) => !n.read).length;
  const notifications = onlyUnread ? allItems.filter((n) => !n.read) : allItems;

  return {
    date: todayStr,
    notifications,
    unreadCount,
  };
}

export async function markOperadorNotificationsRead(
  adminUserId: string,
  opts: { id?: string; reservationId?: string; all?: boolean }
): Promise<{ unreadCount: number }> {
  const pool = getDbPool();
  if (!pool) return { unreadCount: 0 };

  await ensureMarinaOperadorNotificationTables();

  const todayStr = getTodayBrasilia();
  const userIdStr = String(adminUserId);
  const nowIso = new Date().toISOString();

  if (opts.all) {
    await pool.query(
      `INSERT IGNORE INTO MarinaOperadorNotificationReads (notificationId, adminUserId, readAt)
       SELECT id, ?, ?
       FROM MarinaOperadorNotifications
       WHERE eventDate = ?`,
      [userIdStr, nowIso, todayStr]
    );
  } else if (opts.id) {
    await pool.query(
      `INSERT IGNORE INTO MarinaOperadorNotificationReads (notificationId, adminUserId, readAt)
       VALUES (?, ?, ?)`,
      [String(opts.id), userIdStr, nowIso]
    );
  } else if (opts.reservationId) {
    await pool.query(
      `INSERT IGNORE INTO MarinaOperadorNotificationReads (notificationId, adminUserId, readAt)
       SELECT id, ?, ?
       FROM MarinaOperadorNotifications
       WHERE eventDate = ? AND reservationId = ?`,
      [userIdStr, nowIso, todayStr, String(opts.reservationId)]
    );
  }

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS cnt
     FROM MarinaOperadorNotifications n
     LEFT JOIN MarinaOperadorNotificationReads r
       ON r.notificationId = n.id AND r.adminUserId = ?
     WHERE n.eventDate = ? AND r.notificationId IS NULL`,
    [userIdStr, todayStr]
  );

  const unreadCount = Number((countRows as any[])[0]?.cnt || 0);
  return { unreadCount };
}
