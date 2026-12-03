import { Router } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { PDFDocument } from "pdf-lib";
import { PDFParse } from "pdf-parse";
import { requireAdminAuth, upload, whatsappLimiter, writeAuditLog, getClientIp } from "./middlewares";
import { getConfigValue, getDbPool, pullDatabase } from "../server-db";
import { evolutionFetch, parseEvolutionError, resolveEvolutionInstance } from "./whatsapp.routes";

const router = Router();
const boletosUploadsDir = path.resolve(process.cwd(), "uploads", "boletos");
if (!fs.existsSync(boletosUploadsDir)) fs.mkdirSync(boletosUploadsDir, { recursive: true });

const HEADER_LABEL_BLACKLIST = new Set([
  "DEMONSTRATIVO",
  "SACADOR",
  "SACADOR AVALISTA",
  "LOCAL DE PAGAMENTO",
  "BENEFICIARIO",
  "VENCIMENTO",
  "VALOR DOCUMENTO",
  "VALOR DO DOCUMENTO",
  "VALOR COBRADO",
  "INSTRUCOES",
  "AUTENTICACAO",
  "AUTENTICACAO MECANICA",
  "NOSSO NUMERO",
  "DATA DO DOCUMENTO",
  "DATA PROCESSAMENTO",
  "COD BAIXA",
  "CORTE NA LINHA TRACEJADA",
  "PAGAVEL EM QUALQUER BANCO",
  "ESPECIE DOC",
  "USO DO BANCO",
  "CARTEIRA",
  "CONTRATO",
  "MOEDA",
  "QUANTIDADE",
  "PAGADOR",
  "SACADO"
]);

const NAME_STOP_WORDS = new Set([
  "DE", "DA", "DO", "DOS", "DAS", "E",
  "LTDA", "ME", "EPP", "SA", "EIRELI", "CIA", "S", "A"
]);

export function cleanDigits(str?: string | null): string {
  return String(str || "").replace(/\D/g, "");
}

export function normalizeString(str: string): string {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getSignificantTokens(name: string): string[] {
  return normalizeString(name)
    .split(/\s+/)
    .filter(w => w.length > 1 && !NAME_STOP_WORDS.has(w));
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokensCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    return levenshteinDistance(a, b) <= 1;
  }
  return false;
}

function isValidPayerNameCandidate(rawName: string): boolean {
  const norm = normalizeString(rawName);
  if (!norm || norm.length < 3) return false;
  if (HEADER_LABEL_BLACKLIST.has(norm)) return false;
  // Must contain at least 3 alphabetic characters (rejects ",", "/", pure numbers)
  const alphaCount = (norm.match(/[A-Z]/g) || []).length;
  if (alphaCount < 3) return false;
  if (norm.startsWith("REFERENTE A") || norm.startsWith("APOS VENCIMENTO")) return false;
  return true;
}

function stripCpfCnpjFromName(raw: string): string {
  return raw
    .replace(/\s*-\s*CPF\s*\/?\s*CNPJ.*$/i, "")
    .replace(/\s*CPF\s*\/?\s*CNPJ\s*:?.*$/i, "")
    .replace(/\s*\b(?:CPF|CNPJ)\s*:?\s*[\d.\-\/]+.*$/i, "")
    .replace(/[\s\-:]+$/, "")
    .trim();
}

function extractValidCpfCnpjFromText(str: string, beneficiaryDoc: string): string {
  if (!str) return "";
  const explicitMatch = str.match(/CPF\s*\/?\s*CNPJ\s*:?\s*([\d.\-\/]+)/i);
  if (explicitMatch) {
    const digits = cleanDigits(explicitMatch[1]);
    if ((digits.length === 11 || digits.length === 14) && digits !== beneficiaryDoc) {
      return digits;
    }
  }
  const formattedMatches = str.match(/\b(?:\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})\b/g) || [];
  for (const m of formattedMatches) {
    const digits = cleanDigits(m);
    if ((digits.length === 11 || digits.length === 14) && digits !== beneficiaryDoc) {
      return digits;
    }
  }
  return "";
}

export interface ExtractedBoletoInfo {
  payerName: string;
  payerCpfCnpj: string;
  valorDocumento: string;
  vencimento: string;
  nossoNumero: string;
  demonstrativo: string;
}

export function extractBoletoInfoFromText(text: string): ExtractedBoletoInfo {
  const lines = String(text || "").split(/\r?\n/).map(l => l.trim());

  // Identify beneficiary CNPJ first so we never confuse it with payer CNPJ
  let beneficiaryDoc = "";
  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeString(lines[i]);
    if (norm.includes("BENEFICIARIO") || norm.includes("SACADOR")) {
      const windowText = [lines[i], lines[i + 1] || "", lines[i + 2] || ""].join(" ");
      const m = windowText.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/);
      if (m) {
        beneficiaryDoc = cleanDigits(m[0]);
        break;
      }
    }
  }
  if (!beneficiaryDoc) {
    // Fallback: first CNPJ right under header before first Pagador
    const pagadorIdx = lines.findIndex(l => normalizeString(l) === "PAGADOR" || normalizeString(l) === "SACADO");
    const headerSlice = lines.slice(0, pagadorIdx > 0 ? pagadorIdx : 15).join(" ");
    const m = headerSlice.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/);
    if (m) beneficiaryDoc = cleanDigits(m[0]);
  }

  let payerName = "";
  let payerCpfCnpj = "";

  // Scan ALL Pagador / Sacado occurrences (top receipt and bottom bank slip)
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine) continue;
    const cleanLine = rawLine.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

    let candidateRaw = "";
    let extraContext = "";

    if (cleanLine === "PAGADOR" || cleanLine === "SACADO") {
      candidateRaw = lines[i + 1] || "";
      extraContext = lines[i + 2] || "";
    } else if (/^(?:PAGADOR|SACADO)\s*(?::|-)\s*(.+)$/.test(cleanLine)) {
      const m = rawLine.match(/^(?:PAGADOR|SACADO)\s*(?::|-)\s*(.+)$/i);
      candidateRaw = m ? m[1].trim() : "";
      extraContext = lines[i + 1] || "";
    } else {
      continue;
    }

    const docFromLine = extractValidCpfCnpjFromText(candidateRaw, beneficiaryDoc)
      || extractValidCpfCnpjFromText(extraContext, beneficiaryDoc);
    const cleanedName = stripCpfCnpjFromName(candidateRaw);

    if (isValidPayerNameCandidate(cleanedName)) {
      if (!payerName) payerName = cleanedName;
      if (!payerCpfCnpj && docFromLine) payerCpfCnpj = docFromLine;
      if (payerName && payerCpfCnpj) break;
    } else if (!payerCpfCnpj && docFromLine) {
      payerCpfCnpj = docFromLine;
    }
  }

  // Extract Vencimento
  let vencimento = "";
  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeString(lines[i]);
    if (norm === "VENCIMENTO") {
      const next = lines[i + 1] || "";
      const m = next.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
      if (m) {
        vencimento = m[1];
        break;
      }
    }
  }

  // Extract Valor documento
  let valorDocumento = "";
  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeString(lines[i]);
    if (norm === "VALOR DOCUMENTO" || norm.endsWith("VALOR DO DOCUMENTO")) {
      const next = lines[i + 1] || "";
      const m = next.match(/\b(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})\b/);
      if (m) {
        valorDocumento = m[1];
        break;
      }
    }
  }

  // Extract Nosso número
  let nossoNumero = "";
  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeString(lines[i]);
    if (norm === "NOSSO NUMERO" || norm.endsWith("NOSSO NUMERO")) {
      const next = lines[i + 1] || "";
      const m = next.match(/\b(\d{5,})\b/);
      if (m) {
        nossoNumero = m[1];
        break;
      }
    }
  }

  // Extract Demonstrativo
  let demonstrativo = "";
  for (let i = 0; i < lines.length; i++) {
    const norm = normalizeString(lines[i]);
    if (norm === "DEMONSTRATIVO") {
      const next = lines[i + 1] || "";
      if (next && !/^\d{3}-\d/.test(next)) {
        demonstrativo = next;
        break;
      }
    }
  }

  return {
    payerName,
    payerCpfCnpj,
    valorDocumento,
    vencimento,
    nossoNumero,
    demonstrativo
  };
}

export interface BoletoMatchResult {
  match: any | null;
  suggestedMatch: any | null;
  confidence: "alta" | "media" | "baixa" | "none";
  matchReason: string;
  needsConfirmation: boolean;
  warnings: string[];
}

function hasValidPhone(client: any): boolean {
  return cleanDigits(client?.telefone).length >= 10;
}

function cpfsConflict(boletoCpf: string, clientCpf: string): boolean {
  const isBoletoDocValid = boletoCpf.length === 11 || boletoCpf.length === 14;
  const isClientDocValid = clientCpf.length === 11 || clientCpf.length === 14;
  if (!isBoletoDocValid || !isClientDocValid) return false;
  return boletoCpf !== clientCpf;
}

function pickBestClientRecord(candidates: any[], normPayerName: string): any {
  if (candidates.length === 1) return candidates[0];
  return [...candidates].sort((a, b) => {
    const aPhone = hasValidPhone(a) ? 1 : 0;
    const bPhone = hasValidPhone(b) ? 1 : 0;
    if (aPhone !== bPhone) return bPhone - aPhone;

    const aExactName = normPayerName && normalizeString(a.nome) === normPayerName ? 1 : 0;
    const bExactName = normPayerName && normalizeString(b.nome) === normPayerName ? 1 : 0;
    if (aExactName !== bExactName) return bExactName - aExactName;

    return 0;
  })[0];
}

export function matchBoletoToClient(
  item: { payerName?: string; payerCpfCnpj?: string },
  clients: any[]
): BoletoMatchResult {
  const rawName = String(item?.payerName || "").trim();
  const boletoCpf = cleanDigits(item?.payerCpfCnpj);
  const normPayer = normalizeString(rawName);

  if (!normPayer && boletoCpf.length !== 11 && boletoCpf.length !== 14) {
    return {
      match: null,
      suggestedMatch: null,
      confidence: "none",
      matchReason: "nao_encontrado",
      needsConfirmation: false,
      warnings: ["Não foi possível identificar o pagador ou CPF/CNPJ no PDF"]
    };
  }

  const activeClients = clients.filter(c => c && c.status !== "inativo");
  const inactiveClients = clients.filter(c => c && c.status === "inativo");

  // 1. Exact CPF/CNPJ match (highest priority and safest anchor)
  if (boletoCpf.length === 11 || boletoCpf.length === 14) {
    const activeCpfMatches = activeClients.filter(c => cleanDigits(c.cpf) === boletoCpf);
    if (activeCpfMatches.length > 0) {
      const best = pickBestClientRecord(activeCpfMatches, normPayer);
      const warnings: string[] = [];
      if (!hasValidPhone(best)) {
        warnings.push("Cliente encontrado pelo CPF, porém está sem telefone válido");
      }
      if (activeCpfMatches.length > 1) {
        warnings.push(`Existem ${activeCpfMatches.length} cadastros ativos com este mesmo CPF (verifique a cota)`);
      }
      return {
        match: best,
        suggestedMatch: null,
        confidence: "alta",
        matchReason: "cpf_exato",
        needsConfirmation: false,
        warnings
      };
    }

    const inactiveCpfMatches = inactiveClients.filter(c => cleanDigits(c.cpf) === boletoCpf);
    if (inactiveCpfMatches.length > 0) {
      const bestInactive = pickBestClientRecord(inactiveCpfMatches, normPayer);
      return {
        match: null,
        suggestedMatch: bestInactive,
        confidence: "baixa",
        matchReason: "cpf_cliente_inativo",
        needsConfirmation: true,
        warnings: ["Cliente encontrado pelo CPF está INATIVO no cadastro — confirme antes de enviar"]
      };
    }
  }

  // 2. Exact normalized full name match (requires at least 2 significant tokens to avoid single-word collisions like "FELIPE")
  const payerTokens = getSignificantTokens(rawName);
  if (normPayer && payerTokens.length >= 2) {
    const activeNameMatches = activeClients.filter(c => {
      if (normalizeString(c.nome) !== normPayer) return false;
      return !cpfsConflict(boletoCpf, cleanDigits(c.cpf));
    });

    if (activeNameMatches.length > 0) {
      const best = pickBestClientRecord(activeNameMatches, normPayer);
      const warnings: string[] = [];
      const bestCpf = cleanDigits(best.cpf);
      if ((boletoCpf.length === 11 || boletoCpf.length === 14) && bestCpf.length < 11) {
        warnings.push("Cliente encontrado pelo nome, mas está sem CPF/CNPJ cadastrado para conferência");
      }
      if (!hasValidPhone(best)) {
        warnings.push("Cliente encontrado pelo nome, porém está sem telefone válido");
      }
      return {
        match: best,
        suggestedMatch: null,
        confidence: "alta",
        matchReason: "nome_exato",
        needsConfirmation: false,
        warnings
      };
    }

    const inactiveNameMatches = inactiveClients.filter(c => {
      if (normalizeString(c.nome) !== normPayer) return false;
      return !cpfsConflict(boletoCpf, cleanDigits(c.cpf));
    });
    if (inactiveNameMatches.length > 0) {
      const bestInactive = pickBestClientRecord(inactiveNameMatches, normPayer);
      return {
        match: null,
        suggestedMatch: bestInactive,
        confidence: "baixa",
        matchReason: "nome_cliente_inativo",
        needsConfirmation: true,
        warnings: ["Cliente com mesmo nome está INATIVO no cadastro — confirme antes de enviar"]
      };
    }
  }

  // 3. High-precision fuzzy name suggestion (NEVER auto-confirmed!)
  if (payerTokens.length >= 2) {
    const scoredCandidates: Array<{ client: any; score: number }> = [];

    for (const c of activeClients) {
      if (cpfsConflict(boletoCpf, cleanDigits(c.cpf))) continue;

      const clientTokens = getSignificantTokens(c.nome || "");
      if (clientTokens.length < 2) continue;

      // First token must match (exact or Levenshtein <= 1 for len >= 4, e.g., ARTUR vs ARTHUR)
      if (!tokensCompatible(payerTokens[0], clientTokens[0])) continue;

      // Match tokens greedily 1-to-1
      const usedClientIdx = new Set<number>();
      let matchedCount = 0;
      let exactCount = 0;

      for (const pTok of payerTokens) {
        let foundIdx = clientTokens.findIndex((cTok, idx) => !usedClientIdx.has(idx) && cTok === pTok);
        if (foundIdx >= 0) {
          usedClientIdx.add(foundIdx);
          matchedCount++;
          exactCount++;
          continue;
        }
        foundIdx = clientTokens.findIndex((cTok, idx) => !usedClientIdx.has(idx) && tokensCompatible(pTok, cTok));
        if (foundIdx >= 0) {
          usedClientIdx.add(foundIdx);
          matchedCount++;
        }
      }

      if (matchedCount < 2) continue;

      const minTokenLen = Math.min(payerTokens.length, clientTokens.length);
      const ratio = matchedCount / minTokenLen;
      const lastTokenMatch = tokensCompatible(
        payerTokens[payerTokens.length - 1],
        clientTokens[clientTokens.length - 1]
      );

      if (ratio >= 0.7 && (lastTokenMatch || matchedCount >= 3)) {
        const maxTokenLen = Math.max(payerTokens.length, clientTokens.length);
        const score = matchedCount * 10 + exactCount * 2 + (matchedCount / maxTokenLen) * 5 + (lastTokenMatch ? 3 : 0);
        scoredCandidates.push({ client: c, score });
      }
    }

    if (scoredCandidates.length > 0) {
      scoredCandidates.sort((a, b) => b.score - a.score);
      const best = scoredCandidates[0];
      const second = scoredCandidates[1];
      const isClearWinner = !second || best.score - second.score > 1;

      if (isClearWinner) {
        const warnings = ["Vínculo sugerido por similaridade de nome — confirme antes de enviar"];
        if (!hasValidPhone(best.client)) {
          warnings.push("Cliente sugerido está sem telefone válido");
        }
        return {
          match: null,
          suggestedMatch: best.client,
          confidence: "media",
          matchReason: "nome_similar",
          needsConfirmation: true,
          warnings
        };
      }
    }
  }

  return {
    match: null,
    suggestedMatch: null,
    confidence: "none",
    matchReason: "nao_encontrado",
    needsConfirmation: false,
    warnings: []
  };
}

export function buildBrAlternateNumber(cleanedNumber: string): string | null {
  const digits = cleanDigits(cleanedNumber);
  if (!digits.startsWith("55")) return null;
  // 55 + DDD (2) + 8 digits (starting with 6-9) -> add 9th digit
  if (digits.length === 12) {
    const ddd = digits.slice(2, 4);
    const local = digits.slice(4);
    if (/^[6-9]/.test(local)) {
      return `55${ddd}9${local}`;
    }
  }
  // 55 + DDD (2) + 9 + 8 digits -> remove 9th digit
  if (digits.length === 13 && digits[4] === "9") {
    const ddd = digits.slice(2, 4);
    const local = digits.slice(5);
    return `55${ddd}${local}`;
  }
  return null;
}

function cleanupOldTempBoletos(maxAgeMs = 24 * 60 * 60 * 1000) {
  try {
    const now = Date.now();
    const entries = fs.readdirSync(boletosUploadsDir);
    for (const name of entries) {
      if (!name.startsWith("boleto_") || !name.endsWith(".pdf")) continue;
      const fullPath = path.join(boletosUploadsDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore individual file errors
      }
    }
  } catch {
    // Best-effort cleanup
  }
}

function resolveSafeBoletoPath(tempFileNameOrPath: string): string | null {
  const baseName = path.basename(String(tempFileNameOrPath || "").trim());
  if (!baseName || !/^boleto_[a-zA-Z0-9_.-]+\.pdf$/i.test(baseName)) {
    return null;
  }
  const fullPath = path.resolve(boletosUploadsDir, baseName);
  const normalizedBase = path.resolve(boletosUploadsDir) + path.sep;
  if (!fullPath.startsWith(normalizedBase)) {
    return null;
  }
  return fullPath;
}

async function fetchFreshClientsFromDb(): Promise<any[]> {
  const pool = getDbPool();
  if (pool) {
    try {
      const [rows] = await pool.query(
        "SELECT id, nome, cpf, telefone, status, cota, embarcacaoId, embarcacoes FROM Clientes"
      );
      return (rows as any[]).map(r => {
        let parsedEmbarcacoes = r.embarcacoes;
        if (typeof parsedEmbarcacoes === "string") {
          try {
            parsedEmbarcacoes = JSON.parse(parsedEmbarcacoes);
          } catch {
            parsedEmbarcacoes = undefined;
          }
        }
        return {
          ...r,
          embarcacoes: Array.isArray(parsedEmbarcacoes) ? parsedEmbarcacoes : undefined
        };
      });
    } catch (err) {
      console.warn("[boletos] Falha ao consultar Clientes direto do pool, usando pullDatabase:", err);
    }
  }
  const dbData = await pullDatabase(true);
  return dbData.clients || [];
}

router.post("/boletos/upload", requireAdminAuth, upload.array("boletos", 50), async (req, res) => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: true, message: "Nenhum arquivo enviado" });
    }

    cleanupOldTempBoletos();

    const results = [];

    for (const file of files) {
      const isPdf = file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        continue;
      }

      const pdfDoc = await PDFDocument.load(file.buffer);
      const pageCount = pdfDoc.getPageCount();
      const originalBase = file.originalname.replace(/\.pdf$/i, "");

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const singlePagePdf = await PDFDocument.create();
        const [copiedPage] = await singlePagePdf.copyPages(pdfDoc, [pageIndex]);
        singlePagePdf.addPage(copiedPage);
        const singlePageBytes = await singlePagePdf.save();
        const singlePageBuffer = Buffer.from(singlePageBytes);

        const parser = new PDFParse({ data: singlePageBuffer });
        const pdfData = await parser.getText();
        await parser.destroy();
        const extracted = extractBoletoInfoFromText(pdfData.text || "");

        const tempFilename = `boleto_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.pdf`;
        const tempPath = path.join(boletosUploadsDir, tempFilename);
        fs.writeFileSync(tempPath, singlePageBuffer);

        const displayOriginalName = pageCount > 1
          ? `${originalBase} - Pag ${pageIndex + 1}.pdf`
          : file.originalname;

        results.push({
          id: crypto.randomUUID(),
          pageNumber: pageIndex + 1,
          originalName: displayOriginalName,
          payerName: extracted.payerName,
          payerCpfCnpj: extracted.payerCpfCnpj,
          valorDocumento: extracted.valorDocumento,
          vencimento: extracted.vencimento,
          nossoNumero: extracted.nossoNumero,
          demonstrativo: extracted.demonstrativo,
          tempFileName: tempFilename,
          tempPath: `/uploads/boletos/${tempFilename}`,
          localPath: tempFilename
        });
      }
    }

    res.json({ success: true, boletos: results });
  } catch (err: any) {
    console.error("Error processing boletos:", err);
    fs.appendFileSync("boleto-debug.log", new Date().toISOString() + " | " + err.message + "\n" + err.stack + "\n---\n");
    res.status(500).json({ error: true, message: "Erro ao processar boletos. Verifique o arquivo boleto-debug.log no servidor." });
  }
});

router.post("/boletos/match-clients", requireAdminAuth, async (req, res) => {
  try {
    const { items, names } = req.body;
    let normalizedItems: Array<{ payerName?: string; payerCpfCnpj?: string }> = [];

    if (Array.isArray(items)) {
      normalizedItems = items.map((it: any) => ({
        payerName: typeof it?.payerName === "string" ? it.payerName : "",
        payerCpfCnpj: typeof it?.payerCpfCnpj === "string" ? it.payerCpfCnpj : ""
      }));
    } else if (Array.isArray(names)) {
      normalizedItems = names.map((n: any) => ({
        payerName: typeof n === "string" ? n : "",
        payerCpfCnpj: ""
      }));
    } else {
      return res.status(400).json({ error: true, message: "Parâmetro 'items' ou 'names' é obrigatório." });
    }

    const clients = await fetchFreshClientsFromDb();

    const matches = normalizedItems.map(item => {
      const resMatch = matchBoletoToClient(item, clients);
      return {
        name: item.payerName || "",
        payerCpfCnpj: item.payerCpfCnpj || "",
        ...resMatch
      };
    });

    res.json({ success: true, matches, clients });
  } catch (err: any) {
    console.error("Error matching clients:", err);
    res.status(500).json({ error: true, message: "Erro ao fazer matching de clientes." });
  }
});

async function attemptSendMedia(
  apiUrl: string,
  apiKey: string,
  instance: string,
  number: string,
  base64Data: string,
  caption: string,
  fileName: string,
  simulateTyping: boolean
): Promise<{ ok: boolean; status: number; statusText: string; errorText: string }> {
  if (simulateTyping) {
    try {
      await evolutionFetch(`${apiUrl}/chat/sendPresence/${instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: apiKey },
        body: JSON.stringify({
          number,
          presence: "composing",
          delay: 1500
        }),
        signal: AbortSignal.timeout(3500)
      });
      await new Promise(r => setTimeout(r, 1000));
    } catch {
      // Presence is best-effort
    }
  }

  const payload = {
    number,
    mediatype: "document",
    mimetype: "application/pdf",
    caption,
    media: base64Data,
    fileName
  };

  const response = await evolutionFetch(`${apiUrl}/message/sendMedia/${instance}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });

  if (response.ok) {
    return { ok: true, status: response.status, statusText: response.statusText, errorText: "" };
  }
  const errorText = await response.text();
  return { ok: false, status: response.status, statusText: response.statusText, errorText };
}

function indicatesNumberNotFoundOnWhatsApp(errorText: string): boolean {
  try {
    const parsed = JSON.parse(errorText);
    const msg = parsed?.response?.message;
    const first = Array.isArray(msg) ? msg[0] : msg;
    if (first && first.exists === false) return true;
  } catch {
    // ignore JSON parse error
  }
  return /"exists"\s*:\s*false/i.test(errorText);
}

router.post("/boletos/send", requireAdminAuth, whatsappLimiter, async (req, res) => {
  try {
    const { instanceName, boletos, simulateTyping = true } = req.body;

    if (!boletos || !Array.isArray(boletos) || boletos.length === 0) {
      return res.status(400).json({ error: true, message: "Parâmetros inválidos" });
    }

    const apiUrl = process.env.EVOLUTION_API_URL;
    const apiKey = process.env.EVOLUTION_API_KEY;
    const instance = resolveEvolutionInstance(instanceName);

    if (!apiUrl || !apiKey) {
      return res.status(500).json({ error: true, message: "Evolution API não configurada no servidor." });
    }

    // Check sandbox lock once per request
    let sandboxAtiva = false;
    let cleanedSandbox = "";
    try {
      sandboxAtiva = (await getConfigValue("notif_sandbox_ativa")) === "1";
      const sandboxTelefone = (await getConfigValue("notif_sandbox_telefone")) || "";
      cleanedSandbox = cleanDigits(sandboxTelefone);
      if (cleanedSandbox.length >= 10 && cleanedSandbox.length <= 11 && !cleanedSandbox.startsWith("55")) {
        cleanedSandbox = `55${cleanedSandbox}`;
      }
    } catch (sandboxErr) {
      console.warn("Erro ao verificar trava sandbox no envio de boletos:", sandboxErr);
    }

    const pool = getDbPool();
    const user = (req as any).user;
    const clientIp = getClientIp(req);
    const results = [];

    for (let i = 0; i < boletos.length; i++) {
      const boleto = boletos[i];
      const boletoId = boleto.boletoId || boleto.id || "";
      const clientId = boleto.clientId || "";

      try {
        let rawNumber = String(boleto.number || "").trim();

        // Fallback to database phone if not provided
        if (!rawNumber && clientId && pool) {
          try {
            const [cRows]: any = await pool.query("SELECT telefone FROM Clientes WHERE id = ? LIMIT 1", [clientId]);
            if (cRows?.[0]?.telefone) {
              rawNumber = String(cRows[0].telefone);
            }
          } catch {
            // ignore DB fallback failure
          }
        }

        let cleanedNumber = cleanDigits(rawNumber);
        if (cleanedNumber.length >= 10 && cleanedNumber.length <= 11 && !cleanedNumber.startsWith("55")) {
          cleanedNumber = `55${cleanedNumber}`;
        }

        if (cleanedNumber.length < 10) {
          results.push({
            boletoId,
            clientId,
            number: cleanedNumber,
            status: "error",
            error: "Número de telefone inválido"
          });
          continue;
        }

        if (sandboxAtiva && (!cleanedSandbox || cleanedNumber !== cleanedSandbox)) {
          results.push({
            boletoId,
            clientId,
            number: cleanedNumber,
            status: "error",
            error: "Envio bloqueado pelo Modo Sandbox ativo nas configurações."
          });
          continue;
        }

        const safeFilePath = resolveSafeBoletoPath(boleto.tempFileName || boleto.localPath || "");
        if (!safeFilePath || !fs.existsSync(safeFilePath)) {
          results.push({
            boletoId,
            clientId,
            number: cleanedNumber,
            status: "error",
            error: "Arquivo do boleto não encontrado no servidor"
          });
          continue;
        }

        const fileBuffer = fs.readFileSync(safeFilePath);
        const base64Data = fileBuffer.toString("base64");
        const caption = boleto.text || "";
        const fileName = boleto.fileName || "boleto.pdf";

        let attemptedNumber = cleanedNumber;
        let sendAttempt = await attemptSendMedia(
          apiUrl,
          apiKey,
          instance,
          attemptedNumber,
          base64Data,
          caption,
          fileName,
          Boolean(simulateTyping)
        );

        // Auto-retry with BR 9th digit alternate if WhatsApp reports number does not exist
        if (!sendAttempt.ok && indicatesNumberNotFoundOnWhatsApp(sendAttempt.errorText)) {
          const altNumber = buildBrAlternateNumber(cleanedNumber);
          if (altNumber && altNumber !== cleanedNumber) {
            const altAttempt = await attemptSendMedia(
              apiUrl,
              apiKey,
              instance,
              altNumber,
              base64Data,
              caption,
              fileName,
              false
            );
            if (altAttempt.ok) {
              sendAttempt = altAttempt;
              attemptedNumber = altNumber;
            }
          }
        }

        if (!sendAttempt.ok) {
          const parsedErr = parseEvolutionError(sendAttempt.errorText, sendAttempt.statusText, attemptedNumber);
          results.push({
            boletoId,
            clientId,
            number: attemptedNumber,
            status: "error",
            error: parsedErr.message
          });
        } else {
          results.push({
            boletoId,
            clientId,
            number: attemptedNumber,
            status: "success"
          });

          writeAuditLog(
            user?.id || user?.username || "admin",
            user?.role || "financeiro",
            "BOLETO_WHATSAPP_SENT",
            clientIp,
            `boletoId=${boletoId} clientId=${clientId} number=${attemptedNumber} instance=${instance}`
          );

          // Cleanup temporary file ONLY after successful send
          try {
            if (fs.existsSync(safeFilePath)) {
              fs.unlinkSync(safeFilePath);
            }
          } catch (e) {
            console.error("Erro ao deletar boleto temporário:", e);
          }
        }

        if (boletos.length > 1 && i < boletos.length - 1) {
          await new Promise(r => setTimeout(r, 3000));
        }
      } catch (err: any) {
        results.push({
          boletoId,
          clientId,
          status: "error",
          error: err.message || "Falha no disparo"
        });
      }
    }

    res.json({ success: true, results });
  } catch (err: any) {
    console.error("Error sending boletos:", err);
    res.status(500).json({ error: true, message: "Erro ao enviar boletos." });
  }
});

export default router;
