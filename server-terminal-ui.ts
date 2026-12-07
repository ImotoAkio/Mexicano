import os from "os";
import { spawn } from "child_process";

export type StartupStepId =
  | "env"
  | "db_connect"
  | "db_core"
  | "db_modules"
  | "scheduler"
  | "http";

export type StartupStepStatus = "pending" | "running" | "done" | "warn" | "error";

export interface StartupUIOptions {
  port: number;
  mode: "development" | "production";
  dbName: string;
}

export interface StartupFinishOptions {
  dbConnected: boolean;
}

export interface InteractiveSelectorHandlers {
  openUrl: string;
  getDbStatus: () => Promise<{
    connected: boolean;
    error: string | null;
    vpsHost: string | null;
    database: string | null;
    initialized?: boolean;
  }>;
  onShutdown?: () => void;
}

interface StepState {
  id: StartupStepId;
  label: string;
  weight: number;
  status: StartupStepStatus;
  detail: string;
  fraction: number;
  startedAt: number | null;
  endedAt: number | null;
}

const INNER_WIDTH = 72;
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const LOGO_LINES = [
  "███╗   ███╗███████╗██╗  ██╗██╗ ██████╗ █████╗ ███╗   ██╗ ██████╗ ",
  "████╗ ████║██╔════╝╚██╗██╔╝██║██╔════╝██╔══██╗████╗  ██║██╔═══██╗",
  "██╔████╔██║█████╗   ╚███╔╝ ██║██║     ███████║██╔██╗ ██║██║   ██║",
  "██║╚██╔╝██║██╔══╝   ██╔██╗ ██║██║     ██╔══██║██║╚██╗██║██║   ██║",
  "██║ ╚═╝ ██║███████╗██╔╝ ██╗██║╚██████╗██║  ██║██║ ╚████║╚██████╔╝",
  "╚═╝     ╚═╝╚══════╝╚═╝  ╚═╝╚═╝ ╚═════╝╚═╝  ╚═╝╚═╝  ╚═══╝ ╚═════╝ ",
];

const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

function supportsColor(): boolean {
  if (process.env.NO_COLOR !== undefined) return false;
  if (process.env.FORCE_COLOR === "0") return false;
  return Boolean(process.stdout.isTTY);
}

const USE_COLOR = supportsColor();

const c = {
  reset: USE_COLOR ? "\x1b[0m" : "",
  bold: USE_COLOR ? "\x1b[1m" : "",
  dim: USE_COLOR ? "\x1b[2m" : "",
  cyan: USE_COLOR ? "\x1b[36m" : "",
  brightCyan: USE_COLOR ? "\x1b[96m" : "",
  green: USE_COLOR ? "\x1b[32m" : "",
  brightGreen: USE_COLOR ? "\x1b[92m" : "",
  yellow: USE_COLOR ? "\x1b[33m" : "",
  brightYellow: USE_COLOR ? "\x1b[93m" : "",
  red: USE_COLOR ? "\x1b[31m" : "",
  brightRed: USE_COLOR ? "\x1b[91m" : "",
  gray: USE_COLOR ? "\x1b[90m" : "",
  white: USE_COLOR ? "\x1b[97m" : "",
  bgCyanBlack: USE_COLOR ? "\x1b[46;30;1m" : "",
};

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

function visibleLength(text: string): number {
  return Array.from(stripAnsi(text)).length;
}

function truncateVisible(text: string, maxWidth: number): string {
  if (visibleLength(text) <= maxWidth) return text;
  if (maxWidth <= 1) return "…".slice(0, maxWidth);

  const target = maxWidth - 1;
  let out = "";
  let count = 0;
  let i = 0;
  let sawAnsi = false;

  while (i < text.length) {
    if (text[i] === "\x1b" && text[i + 1] === "[") {
      const end = text.indexOf("m", i);
      if (end !== -1) {
        out += text.slice(i, end + 1);
        sawAnsi = true;
        i = end + 1;
        continue;
      }
    }

    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    if (count + 1 > target) break;
    out += ch;
    count += 1;
    i += ch.length;
  }

  return out + "…" + (sawAnsi ? c.reset : "");
}

function padVisibleEnd(text: string, width: number): string {
  const truncated = truncateVisible(text, width);
  const diff = Math.max(0, width - visibleLength(truncated));
  return truncated + " ".repeat(diff);
}

function centerVisible(text: string, width: number): string {
  const truncated = truncateVisible(text, width);
  const len = visibleLength(truncated);
  const left = Math.floor((width - len) / 2);
  const right = Math.max(0, width - len - left);
  return " ".repeat(left) + truncated + " ".repeat(right);
}

export function frameLine(content: string, align: "left" | "center" = "left"): string {
  const inner =
    align === "center"
      ? centerVisible(content, INNER_WIDTH)
      : padVisibleEnd(content, INNER_WIDTH);
  return `${c.cyan}┆${c.reset}${inner}${c.cyan}┆${c.reset}`;
}

function borderTop(): string {
  return `${c.cyan}┌${"┄".repeat(INNER_WIDTH)}┐${c.reset}`;
}

function borderMid(): string {
  return `${c.cyan}├${"┄".repeat(INNER_WIDTH)}┤${c.reset}`;
}

function borderBot(): string {
  return `${c.cyan}└${"┄".repeat(INNER_WIDTH)}┘${c.reset}`;
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function getLanIp(): string | null {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    const entries = nets[name] || [];
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

function openBrowser(url: string) {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {
    // Ignore browser launch failures on headless environments
  }
}

export class StartupUI {
  private readonly port: number;
  private readonly mode: "development" | "production";
  private readonly dbName: string;
  private readonly startTime = Date.now();
  private readonly isTTY = Boolean(process.stdout.isTTY);
  private readonly notices: string[] = [];

  private steps: StepState[] = [
    { id: "env", label: "Variáveis & Segurança", weight: 10, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
    { id: "db_connect", label: "Conexão MariaDB", weight: 15, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
    { id: "db_core", label: "Estrutura & Migrações", weight: 25, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
    { id: "db_modules", label: "Módulos Operacionais", weight: 20, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
    { id: "scheduler", label: "Robô WhatsApp & GEMP", weight: 10, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
    { id: "http", label: "Servidor HTTP & Vite", weight: 20, status: "pending", detail: "aguardando", fraction: 0, startedAt: null, endedAt: null },
  ];

  private currentActivity = "Preparando ambiente de inicialização...";
  private spinnerIdx = 0;
  private lastLineCount = 0;
  private intervalId: NodeJS.Timeout | null = null;
  private finished = false;
  private dbConnected = false;
  private totalDurationMs = 0;
  private selectorActive = false;
  private selectorIndex = 0;
  private rawInputCleanup: (() => void) | null = null;

  constructor(options: StartupUIOptions) {
    this.port = options.port;
    this.mode = options.mode;
    this.dbName = options.dbName;
  }

  public start() {
    if (this.isTTY) {
      process.stdout.write("\x1b[?25l");
      this.renderLive();
      this.intervalId = setInterval(() => {
        this.spinnerIdx = (this.spinnerIdx + 1) % SPINNER_FRAMES.length;
        this.renderLive();
      }, 80);
    }
  }

  public setStep(id: StartupStepId, status: StartupStepStatus, detail?: string) {
    const step = this.steps.find((s) => s.id === id);
    if (!step) return;

    const now = Date.now();
    if (status === "running") {
      if (!step.startedAt) step.startedAt = now;
      if (detail) this.currentActivity = detail;
    } else if (status === "done" || status === "warn" || status === "error") {
      if (!step.startedAt) step.startedAt = now;
      step.endedAt = now;
      step.fraction = 1;
    }

    step.status = status;
    if (detail !== undefined) {
      step.detail = detail;
    }
  }

  public setActivity(id: StartupStepId, fraction: number, activity: string) {
    const step = this.steps.find((s) => s.id === id);
    if (step) {
      if (!step.startedAt) step.startedAt = Date.now();
      if (step.status === "pending") step.status = "running";
      step.fraction = Math.max(0, Math.min(1, fraction));
      step.detail = activity;
    }
    this.currentActivity = activity;
  }

  public addNotice(message: string) {
    const trimmed = message.trim();
    if (trimmed && !this.notices.includes(trimmed)) {
      this.notices.push(trimmed);
    }
  }

  public finish(options: StartupFinishOptions) {
    if (this.finished) return;
    this.finished = true;
    this.dbConnected = options.dbConnected;
    this.totalDurationMs = Date.now() - this.startTime;
    this.currentActivity = "SISTEMA ONLINE · Pronto para receber conexões";

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    if (this.isTTY) {
      this.renderLive();
      process.stdout.write("\x1b[?25h");
    } else {
      process.stdout.write(this.buildFrameLines().join("\n") + "\n");
    }

    this.flushNotices();
  }

  public renderSnapshotLines(): string[] {
    return this.buildFrameLines();
  }

  private flushNotices() {
    if (this.notices.length === 0) return;
    console.log("");
    console.log(`${c.yellow}┌${"┄".repeat(INNER_WIDTH)}┐${c.reset}`);
    console.log(`${c.yellow}┆${c.reset}${padVisibleEnd(`  ${c.bold}▲ AVISOS DE INICIALIZAÇÃO${c.reset}`, INNER_WIDTH)}${c.yellow}┆${c.reset}`);
    console.log(`${c.yellow}├${"┄".repeat(INNER_WIDTH)}┤${c.reset}`);
    for (const notice of this.notices) {
      for (const rawLine of notice.split(/\r?\n/)) {
        console.log(`${c.yellow}┆${c.reset}${padVisibleEnd(`  ${rawLine}`, INNER_WIDTH)}${c.yellow}┆${c.reset}`);
      }
    }
    console.log(`${c.yellow}└${"┄".repeat(INNER_WIDTH)}┘${c.reset}`);
  }

  private computeProgress(): number {
    let total = 0;
    for (const step of this.steps) {
      if (step.status === "done" || step.status === "warn" || step.status === "error") {
        total += step.weight;
      } else if (step.status === "running") {
        total += step.weight * Math.max(0.1, step.fraction);
      }
    }
    return this.finished ? 100 : Math.min(99, Math.round(total));
  }

  private buildProgressBar(percent: number): string {
    const barWidth = 28;
    const filled = Math.round((percent / 100) * barWidth);
    const empty = Math.max(0, barWidth - filled);
    const barColor = percent >= 100 ? c.brightGreen : c.brightCyan;
    return `${barColor}${"█".repeat(filled)}${c.gray}${"░".repeat(empty)}${c.reset}`;
  }

  private buildFrameLines(): string[] {
    const lines: string[] = [];
    const elapsedSec = ((this.finished ? this.totalDurationMs : Date.now() - this.startTime) / 1000).toFixed(2);
    const percent = this.computeProgress();
    const spinner = SPINNER_FRAMES[this.spinnerIdx];
    const modeLabel = this.mode === "production" ? "PROD" : "DEV";
    const nodeVer = process.version;

    lines.push(borderTop());
    lines.push(
      frameLine(
        `${c.cyan}◆ ────────── ◇ ────────── ◈ ────────── ◇ ────────── ◆${c.reset}`,
        "center"
      )
    );
    for (const logoRow of LOGO_LINES) {
      lines.push(frameLine(`${c.brightCyan}${c.bold}${logoRow}${c.reset}`, "center"));
    }
    lines.push(
      frameLine(
        `${c.brightYellow}◇${c.reset}  ${c.bold}${c.white}MARINA CLUB VELHO CHICO${c.reset}  ${c.gray}·${c.reset}  ${c.cyan}GESTÃO NÁUTICA${c.reset}  ${c.brightYellow}◇${c.reset}`,
        "center"
      )
    );
    lines.push(
      frameLine(
        `  ${c.cyan}▪${c.reset} ${c.dim}MODO:${c.reset} ${c.bold}${modeLabel}${c.reset}  ${c.cyan}▪${c.reset} ${c.dim}NODE:${c.reset} ${nodeVer}  ${c.cyan}▪${c.reset} ${c.dim}PORTA:${c.reset} ${this.port}  ${c.cyan}▪${c.reset} ${c.dim}BANCO:${c.reset} ${this.dbName}`
      )
    );

    lines.push(borderMid());

    const bar = this.buildProgressBar(percent);
    const pctText = `${String(percent).padStart(3, " ")}%`;
    lines.push(
      frameLine(
        `  ${c.bold}PROGRESSO${c.reset}  [${bar}]  ${c.brightCyan}${c.bold}${pctText}${c.reset}   ${c.gray}·${c.reset}  ${c.dim}${elapsedSec}s${c.reset}`
      )
    );

    if (this.finished) {
      lines.push(
        frameLine(
          `  ${c.brightGreen}◆${c.reset} ${c.bold}${c.brightGreen}${this.currentActivity}${c.reset}`
        )
      );
    } else {
      lines.push(
        frameLine(
          `  ${c.brightCyan}▸ [${spinner}]${c.reset} ${c.dim}Atividade:${c.reset} ${c.white}${this.currentActivity}${c.reset}`
        )
      );
    }

    lines.push(borderMid());
    lines.push(
      frameLine(
        `  ${c.dim}SELETOR DE ATIVIDADES     DETALHE                              TEMPO  ${c.reset}`
      )
    );

    for (const step of this.steps) {
      const durationText =
        step.startedAt && step.endedAt
          ? formatDurationMs(step.endedAt - step.startedAt)
          : step.startedAt && step.status === "running"
            ? formatDurationMs(Date.now() - step.startedAt)
            : "--";

      let prefix = `${c.gray}  ○${c.reset}`;
      let labelFmt = `${c.gray}${step.label}${c.reset}`;
      let detailColor = c.gray;

      if (step.status === "running") {
        prefix = `${c.brightCyan}${c.bold}▸ ◉${c.reset}`;
        labelFmt = `${c.white}${c.bold}${step.label}${c.reset}`;
        detailColor = c.brightYellow;
      } else if (step.status === "done") {
        prefix = `${c.brightGreen}  ✓${c.reset}`;
        labelFmt = `${c.white}${step.label}${c.reset}`;
        detailColor = c.dim;
      } else if (step.status === "warn") {
        prefix = `${c.brightYellow}  ▲${c.reset}`;
        labelFmt = `${c.brightYellow}${step.label}${c.reset}`;
        detailColor = c.yellow;
      } else if (step.status === "error") {
        prefix = `${c.brightRed}  ✗${c.reset}`;
        labelFmt = `${c.brightRed}${step.label}${c.reset}`;
        detailColor = c.red;
      }

      const leftPart = padVisibleEnd(
        ` ${prefix} ${padVisibleEnd(labelFmt, 22)} ${detailColor}${step.detail}${c.reset}`,
        INNER_WIDTH - 9
      );
      const rightPart = `${c.dim}${durationText.padStart(7, " ")}${c.reset}  `;
      lines.push(frameLine(`${leftPart}${rightPart}`));
    }

    lines.push(borderMid());

    if (!this.finished) {
      lines.push(
        frameLine(
          `  ${c.cyan}◇${c.reset} ${c.dim}Inicializando módulos do sistema Mexicano...${c.reset}`
        )
      );
    } else {
      const lanIp = getLanIp();
      const dbBadge = this.dbConnected
        ? `${c.brightGreen}● DB ONLINE${c.reset}`
        : `${c.brightYellow}▲ DB FALLBACK${c.reset}`;
      lines.push(
        frameLine(
          `  ${c.brightGreen}● ONLINE${c.reset}   ${c.gray}│${c.reset}   ${dbBadge}   ${c.gray}│${c.reset}   ${c.dim}Boot:${c.reset} ${c.white}${formatDurationMs(this.totalDurationMs)}${c.reset}`
        )
      );
      lines.push(
        frameLine(
          `  ${c.cyan}▸${c.reset} ${c.bold}Local:${c.reset} ${c.brightCyan}http://localhost:${this.port}${c.reset}     ${lanIp ? `${c.cyan}▸${c.reset} ${c.bold}Rede:${c.reset} ${c.cyan}http://${lanIp}:${this.port}${c.reset}` : ""}`
        )
      );
    }

    lines.push(borderBot());
    return lines;
  }

  private renderLive() {
    if (!this.isTTY) return;
    const lines = this.buildFrameLines();
    if (this.lastLineCount > 0) {
      process.stdout.write(`\x1b[${this.lastLineCount}A\r\x1b[J`);
    }
    process.stdout.write(lines.join("\n") + "\n");
    this.lastLineCount = lines.length;
  }

  public startInteractiveSelector(handlers: InteractiveSelectorHandlers) {
    if (this.mode === "production" || !process.stdout.isTTY || !process.stdin.isTTY) {
      return;
    }
    if (this.selectorActive) return;
    this.selectorActive = true;

    const actions = [
      { key: "o", label: "Abrir Navegador" },
      { key: "s", label: "Status Banco" },
      { key: "c", label: "Limpar & Redesenhar" },
      { key: "q", label: "Encerrar" },
    ];

    const renderSelectorBar = () => {
      const items = actions
        .map((item, idx) =>
          idx === this.selectorIndex
            ? `${c.bgCyanBlack} ◆ ${item.label} ${c.reset}`
            : `${c.dim}◇ ${item.label}${c.reset}`
        )
        .join("  ");
      process.stdout.write(
        `\r\x1b[2K  ${c.cyan}┆${c.reset} ${c.bold}SELETOR${c.reset} ${c.brightCyan}▸${c.reset} ${items}  ${c.gray}(←/→ · Enter)${c.reset}`
      );
    };

    const cleanupRawMode = () => {
      try {
        if (process.stdin.isTTY) {
          process.stdin.setRawMode(false);
        }
      } catch {
        // Ignore raw mode restore errors
      }
      process.stdout.write("\x1b[?25h");
    };

    const triggerAction = async (idx: number) => {
      const action = actions[idx];
      if (!action) return;

      if (action.key === "o") {
        process.stdout.write(`\n  ${c.brightGreen}▸ Abrindo ${handlers.openUrl} no navegador...${c.reset}\n`);
        openBrowser(handlers.openUrl);
        renderSelectorBar();
      } else if (action.key === "s") {
        const t0 = Date.now();
        process.stdout.write(`\n  ${c.cyan}▸ Verificando conexão com MariaDB...${c.reset}`);
        try {
          const status = await handlers.getDbStatus();
          const pingMs = Date.now() - t0;
          process.stdout.write("\n");
          console.log(`${c.cyan}┌${"┄".repeat(INNER_WIDTH)}┐${c.reset}`);
          const badge = status.connected
            ? `${c.brightGreen}● CONECTADO (${pingMs}ms)${c.reset}`
            : `${c.brightRed}✗ DESCONECTADO${c.reset}`;
          console.log(frameLine(`  ${c.bold}DIAGNÓSTICO BANCO DE DADOS${c.reset}   ${badge}`));
          console.log(
            frameLine(
              `  ${c.dim}Host:${c.reset} ${status.vpsHost || "n/d"}   ${c.dim}Banco:${c.reset} ${status.database || "n/d"}   ${c.dim}Schema:${c.reset} ${status.initialized ? "OK" : "Pendente"}`
            )
          );
          if (status.error) {
            console.log(frameLine(`  ${c.yellow}Detalhe:${c.reset} ${status.error}`));
          }
          console.log(`${c.cyan}└${"┄".repeat(INNER_WIDTH)}┘${c.reset}`);
        } catch (err: any) {
          console.log(`\n  ${c.brightRed}✗ Falha ao consultar banco: ${err?.message || err}${c.reset}`);
        }
        renderSelectorBar();
      } else if (action.key === "c") {
        process.stdout.write("\x1b[2J\x1b[H");
        process.stdout.write(this.buildFrameLines().join("\n") + "\n");
        renderSelectorBar();
      } else if (action.key === "q") {
        cleanupRawMode();
        if (this.rawInputCleanup) this.rawInputCleanup();
        process.stdout.write(`\n  ${c.yellow}◆ Encerrando servidor Mexicano...${c.reset}\n`);
        if (handlers.onShutdown) {
          handlers.onShutdown();
        } else {
          process.exit(0);
        }
      }
    };

    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding("utf8");
    } catch {
      this.selectorActive = false;
      return;
    }

    renderSelectorBar();

    const onData = (chunk: string) => {
      if (chunk === "\x03") {
        // Ctrl+C
        cleanupRawMode();
        if (this.rawInputCleanup) this.rawInputCleanup();
        process.stdout.write(`\n  ${c.yellow}◆ Servidor interrompido pelo usuário.${c.reset}\n`);
        if (handlers.onShutdown) {
          handlers.onShutdown();
        } else {
          process.exit(0);
        }
        return;
      }

      if (chunk === "\x1b[D" || chunk === "\x1b[A") {
        this.selectorIndex = (this.selectorIndex - 1 + actions.length) % actions.length;
        renderSelectorBar();
      } else if (chunk === "\x1b[C" || chunk === "\x1b[B" || chunk === "\t") {
        this.selectorIndex = (this.selectorIndex + 1) % actions.length;
        renderSelectorBar();
      } else if (chunk === "\r" || chunk === "\n") {
        void triggerAction(this.selectorIndex);
      } else {
        const lower = chunk.toLowerCase();
        const foundIdx = actions.findIndex((a) => a.key === lower);
        if (foundIdx !== -1) {
          this.selectorIndex = foundIdx;
          renderSelectorBar();
          void triggerAction(foundIdx);
        }
      }
    };

    const onExit = () => cleanupRawMode();

    process.stdin.on("data", onData);
    process.once("exit", onExit);
    process.once("SIGINT", onExit);
    process.once("SIGTERM", onExit);

    this.rawInputCleanup = () => {
      process.stdin.removeListener("data", onData);
      process.removeListener("exit", onExit);
      process.removeListener("SIGINT", onExit);
      process.removeListener("SIGTERM", onExit);
      this.selectorActive = false;
    };
  }
}

export function createStartupUI(options: StartupUIOptions): StartupUI {
  return new StartupUI(options);
}
