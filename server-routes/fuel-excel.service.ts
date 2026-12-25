import ExcelJS from 'exceljs';
import {
  getDbPool,
  getFuelInventoryFromDb,
  getFuelHistoryFromDb,
  listFuelDailyConferences,
} from '../server-db';
import { getBrasiliaDateYMD, roundFuel2 } from '../src/utils/fuelReconciliation';
import { getFuelPrice, getFuelPaymentLabel } from '../src/utils/constants';
import { deduplicateReservationFuelTransactions, parseFuelLitersValue } from '../src/utils/fuelTransactionUtils';

export interface TanksExcelFilters {
  dataInicio?: string;
  dataFim?: string;
  desdeIso?: string;
  ateIso?: string;
  rotuloPeriodo?: string;
  tipo?: string;
  busca?: string;
}

export interface RefuelingsExcelFilters {
  dataInicio?: string;
  dataFim?: string;
  desdeIso?: string;
  ateIso?: string;
  rotuloPeriodo?: string;
  embarcacaoId?: string;
  clienteId?: string;
  formaPagamento?: string;
  status?: string;
  busca?: string;
  ids?: string[];
  incluirGemp?: boolean;
}

export interface ConsolidatedFuelExcelFilters {
  dataInicio?: string;
  dataFim?: string;
  desdeIso?: string;
  ateIso?: string;
  rotuloPeriodo?: string;
  incluirGemp?: boolean;
}

interface NormalizedMovement {
  id: string;
  dataYmd: string;
  mes: string;
  dataBR: string;
  horaBR: string;
  tipoRaw: string;
  operacao: string;
  direcao: 'Entrada' | 'Saída' | 'Transferência' | 'Ajuste' | 'Conferência';
  litros: number;
  impactoEstoque: number;
  galoes: number;
  barcoNome: string;
  cotista: string;
  formaPagamento: string;
  valorBruto: number;
  statusFinanceiro: string;
  operador: string;
  detalhes: string;
  diferencaLitros: number;
}

interface NormalizedRefueling {
  id: string;
  dataYmd: string;
  mes: string;
  dataBR: string;
  origem: 'Lançamento Financeiro' | 'Reserva / Chegada';
  tipoVenda: 'Embarcação' | 'Avulso';
  embarcacaoId: string;
  embarcacaoNome: string;
  clienteId: string;
  clienteNome: string;
  litros: number;
  precoPorLitro: number;
  valor: number;
  origemValor: 'Informado' | 'Estimado Tabela';
  formaPagamentoRaw: string;
  formaPagamentoLabel: string;
  formaPagamentoGrupo: 'pix' | 'dinheiro' | 'cartao_debito' | 'cartao_credito' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos' | 'sem_cobranca';
  statusRaw: string;
  statusLabel: 'Pago' | 'Faturado / Admin' | 'Aguard. Aprovação' | 'Pendente' | 'Sem Cobrança' | 'Vencido' | 'A Faturar' | 'Fatura Em Aberto';
  isPagoOuFaturado: boolean;
  empresa: string;
  operador: string;
  temComprovante: 'Sim' | 'Não';
  observacao: string;
  descricao: string;
}

// ─── Paleta e helpers visuais ExcelJS ───────────────────────────────────────

const COLORS = {
  navyDark: 'FF0F172A',
  navyMid: 'FF1E3A5F',
  slateHeader: 'FF1E293B',
  slateSub: 'FFF1F5F9',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  totalBg: 'FFEFF6FF',
  totalFont: 'FF1E3A8A',
  greenBg: 'FFDCFCE7',
  greenFont: 'FF166534',
  redBg: 'FFFEE2E2',
  redFont: 'FF991B1B',
  amberBg: 'FFFEF3C7',
  amberFont: 'FF92400E',
  blueBg: 'FFDBEAFE',
  blueFont: 'FF1E40AF',
  mutedFont: 'FF475569',
};

const NUM_FORMATS = {
  currency: '"R$" #,##0.00',
  liters: '#,##0.00 "L"',
  litersSigned: '+#,##0.00 "L";-#,##0.00 "L";0.00 "L"',
  integer: '#,##0',
  percent: '0.0%',
};

function colLetter(colNumber: number): string {
  let n = colNumber;
  let letter = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    n = Math.floor((n - mod) / 26);
  }
  return letter;
}

function formatDateBR(ymd?: string | null): string {
  if (!ymd) return '-';
  const clean = String(ymd).slice(0, 10);
  const p = clean.split('-');
  if (p.length !== 3) return clean;
  return `${p[2]}/${p[1]}/${p[0]}`;
}

function extractYmd(val?: string | null): string | null {
  if (!val) return null;
  const s = String(val).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

function isYmdInRange(ymd: string | null, start?: string, end?: string): boolean {
  if (!start && !end) return true;
  if (!ymd) return false;
  if (start && ymd < start) return false;
  if (end && ymd > end) return false;
  return true;
}

function getPeriodSubtitle(start?: string, end?: string, rotuloPeriodo?: string, desdeIso?: string, ateIso?: string): string {
  if (rotuloPeriodo && rotuloPeriodo.trim()) return `Período: ${rotuloPeriodo.trim()}`;
  if (desdeIso || ateIso) {
    const fmtIso = (iso?: string) => {
      if (!iso) return null;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    };
    const dStr = fmtIso(desdeIso);
    const aStr = fmtIso(ateIso);
    if (dStr && aStr) return `Período: ${dStr} até ${aStr}`;
    if (dStr) return `Período: Desde ${dStr} até agora`;
    if (aStr) return `Período: Até ${aStr}`;
  }
  if (start && end) {
    if (start === end) return `Período: Dia ${formatDateBR(start)}`;
    return `Período: ${formatDateBR(start)} a ${formatDateBR(end)}`;
  }
  if (start) return `Período: a partir de ${formatDateBR(start)}`;
  if (end) return `Período: até ${formatDateBR(end)}`;
  return 'Período: Todo o histórico disponível';
}

function configureSheetPrint(ws: ExcelJS.Worksheet, freezeRow?: number) {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  if (freezeRow && freezeRow > 0) {
    ws.views = [{ state: 'frozen', ySplit: freezeRow }];
  }
}

function addBannerTitle(
  ws: ExcelJS.Worksheet,
  totalCols: number,
  title: string,
  subtitle: string
): number {
  const lastCol = colLetter(totalCols);
  ws.mergeCells(`A1:${lastCol}1`);
  const titleRow = ws.getRow(1);
  titleRow.height = 28;
  const titleCell = ws.getCell('A1');
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: COLORS.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.mergeCells(`A2:${lastCol}2`);
  const subRow = ws.getRow(2);
  subRow.height = 20;
  const subCell = ws.getCell('A2');
  const generatedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  subCell.value = `${subtitle}   |   Emitido em: ${generatedAt}   |   Marina Velho Chico • Vila Náutica`;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.navyMid } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slateSub } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  return 4; // próxima linha sugerida
}

function styleTableHeader(row: ExcelJS.Row, colCount: number) {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slateHeader } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.navyDark } },
      bottom: { style: 'medium', color: { argb: COLORS.navyMid } },
      left: { style: 'thin', color: { argb: COLORS.border } },
      right: { style: 'thin', color: { argb: COLORS.border } },
    };
  }
}

function styleDataRow(
  row: ExcelJS.Row,
  colCount: number,
  isEven: boolean,
  alignments?: Array<'left' | 'center' | 'right'>,
  wrapCols?: number[]
) {
  row.height = 20;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10, color: { argb: COLORS.navyDark } };
    if (isEven) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.zebra } };
    }
    cell.alignment = {
      vertical: 'middle',
      horizontal: alignments?.[c - 1] || 'left',
      wrapText: wrapCols ? wrapCols.includes(c) : false,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.border } },
      bottom: { style: 'thin', color: { argb: COLORS.border } },
      left: { style: 'thin', color: { argb: COLORS.border } },
      right: { style: 'thin', color: { argb: COLORS.border } },
    };
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number, alignments?: Array<'left' | 'center' | 'right'>) {
  row.height = 23;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.totalFont } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalBg } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: alignments?.[c - 1] || 'left',
    };
    cell.border = {
      top: { style: 'double', color: { argb: COLORS.navyMid } },
      bottom: { style: 'medium', color: { argb: COLORS.navyMid } },
      left: { style: 'thin', color: { argb: COLORS.border } },
      right: { style: 'thin', color: { argb: COLORS.border } },
    };
  }
}

function autoFitColumns(ws: ExcelJS.Worksheet, minWidth = 11, maxWidth = 46, startRow = 4) {
  ws.columns.forEach((column, idx) => {
    let longest = minWidth;
    const colIndex = idx + 1;
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber < startRow) return;
      const val = row.getCell(colIndex).value;
      if (val === null || val === undefined) return;
      let str = '';
      if (typeof val === 'object' && 'result' in val && val.result !== undefined) {
        str = String(val.result);
      } else if (typeof val === 'object' && 'richText' in val) {
        str = (val as ExcelJS.CellRichTextValue).richText.map(r => r.text).join('');
      } else {
        str = String(val);
      }
      // Para fórmulas longas sem resultado pré-calculado, não inflar largura
      if (str.startsWith('=')) str = 'R$ 999.999,99';
      const lines = str.split('\n');
      for (const l of lines) {
        if (l.length + 3 > longest) longest = l.length + 3;
      }
    });
    column.width = Math.min(maxWidth, Math.max(minWidth, longest));
  });
}

function addTextConditionalRule(
  ws: ExcelJS.Worksheet,
  ref: string,
  text: string,
  bgArgb: string,
  fontArgb: string,
  priority: number
) {
  ws.addConditionalFormatting({
    ref,
    rules: [
      {
        type: 'containsText',
        operator: 'containsText',
        text,
        priority,
        style: {
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: bgArgb } },
          font: { color: { argb: fontArgb }, bold: true },
        },
      },
    ],
  });
}

function addSectionHeader(ws: ExcelJS.Worksheet, rowNum: number, colCount: number, title: string): number {
  const lastCol = colLetter(colCount);
  ws.mergeCells(`A${rowNum}:${lastCol}${rowNum}`);
  const r = ws.getRow(rowNum);
  r.height = 22;
  const cell = r.getCell(1);
  cell.value = title;
  cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.navyMid } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slateSub } };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  cell.border = {
    bottom: { style: 'medium', color: { argb: COLORS.navyMid } },
  };
  return rowNum + 1;
}

// ─── Carregamento e normalização de dados reais ─────────────────────────────

function normalizeFuelMovements(rawHistory: any[], filters?: { busca?: string; tipo?: string }): NormalizedMovement[] {
  const busca = (filters?.busca || '').trim().toLowerCase();
  const list: NormalizedMovement[] = [];

  for (const rawH of rawHistory || []) {
    const h = { ...rawH };
    if (h.tipo === 'abastecimento_embarcacao') {
      const litrosStr = String(h.litros || '');
      const barcoStr = String(h.barcoNome || '');
      if (litrosStr.startsWith('boat_') && !isNaN(Number(barcoStr))) {
        h.barcoNome = h.detalhes?.match(/embarcação\s+(.+)/i)?.[1] || 'Embarcação';
        h.litros = Number(barcoStr);
      }
    }

    const tipoRaw = String(h.tipo || '').toLowerCase().trim();
    const detalhesStr = String(h.detalhes || '');
    const detalhesLower = detalhesStr.toLowerCase();
    const litrosNum = roundFuel2(Math.abs(Number(h.litros || 0)));
    const difNum = roundFuel2(Number(h.diferencaLitros ?? 0));

    let operacao = 'Movimentação';
    let direcao: NormalizedMovement['direcao'] = 'Ajuste';
    let impactoEstoque = 0;

    if (tipoRaw === 'compra_tanque') {
      operacao = 'Compra: Tanque Principal';
      direcao = 'Entrada';
      impactoEstoque = litrosNum;
    } else if (tipoRaw === 'compra_galoes') {
      operacao = 'Compra: Galões no Píer';
      direcao = 'Entrada';
      impactoEstoque = litrosNum;
    } else if (tipoRaw === 'transferencia_tanque_pier') {
      operacao = 'Transferência Tanque → Píer';
      direcao = 'Transferência';
      impactoEstoque = 0; // transferência interna mantém estoque global igual
    } else if (tipoRaw === 'abastecimento_embarcacao') {
      operacao = 'Abastecimento Embarcação';
      direcao = 'Saída';
      impactoEstoque = -litrosNum;
    } else if (
      tipoRaw === 'estorno_abastecimento' ||
      (tipoRaw === 'ajuste_manual' && detalhesLower.startsWith('estorno de combustível'))
    ) {
      operacao = 'Estorno de Abastecimento';
      direcao = 'Entrada';
      impactoEstoque = litrosNum;
    } else if (tipoRaw === 'abertura_dia') {
      operacao = 'Abertura do Dia';
      direcao = 'Conferência';
      impactoEstoque = 0;
    } else if (tipoRaw === 'fechamento_turno') {
      operacao = 'Fechamento do Dia';
      direcao = 'Conferência';
      impactoEstoque = 0;
    } else if (tipoRaw === 'ajuste_manual') {
      operacao = 'Ajuste Manual / Aferição';
      direcao = 'Ajuste';
      impactoEstoque = difNum;
    }

    const ymd = getBrasiliaDateYMD(h.dataHoraIso || h.dataHora);
    const dataBR = formatDateBR(ymd);
    let horaBR = '';
    if (typeof h.dataHora === 'string' && h.dataHora.includes(' ')) {
      horaBR = h.dataHora.split(' ').slice(1).join(' ');
    }

    const item: NormalizedMovement = {
      id: String(h.id || ''),
      dataYmd: ymd,
      mes: ymd.slice(0, 7),
      dataBR,
      horaBR: horaBR || '-',
      tipoRaw,
      operacao,
      direcao,
      litros: tipoRaw === 'ajuste_manual' && !detalhesLower.startsWith('estorno') ? Math.abs(difNum || litrosNum) : litrosNum,
      impactoEstoque,
      galoes: Number(h.galoes || 0),
      barcoNome: h.barcoNome || '-',
      cotista: '-',
      formaPagamento: '-',
      valorBruto: 0,
      statusFinanceiro: '-',
      operador: h.operador || 'Sistema',
      detalhes: detalhesStr || '-',
      diferencaLitros: difNum,
    };

    if (busca) {
      const hay = `${item.operacao} ${item.barcoNome} ${item.operador} ${item.detalhes}`.toLowerCase();
      if (!hay.includes(busca)) continue;
    }

    list.push(item);
  }

  return list;
}

function normalizeBoatKey(name?: string | null): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function extractBoatCodeDigits(val?: string | null): string | null {
  const s = String(val || '').trim().toUpperCase();
  const m = s.match(/^(?:BOAT_)?M[-_\s]?0*(\d+)$/i);
  if (m) return m[1];
  const m2 = s.match(/\bM[-_\s]?0*(\d+)\b/i);
  if (m2) return m2[1];
  const m3 = s.match(/\(0*(\d+)\)$/);
  if (m3) return m3[1];
  return null;
}

function boatsMatch(movBoatName?: string | null, ref?: NormalizedRefueling): boolean {
  if (!ref) return false;
  const na = normalizeBoatKey(movBoatName);
  const nb = normalizeBoatKey(ref.embarcacaoNome);
  const nid = normalizeBoatKey(ref.embarcacaoId.replace(/^boat_/i, ''));
  if (!na) return false;
  if (na === nb || (nid && na === nid)) return true;
  if (na.includes('avulso') && (nb.includes('avulso') || ref.tipoVenda === 'Avulso')) return true;
  const digitsA = extractBoatCodeDigits(movBoatName);
  const digitsB = extractBoatCodeDigits(ref.embarcacaoId) || extractBoatCodeDigits(ref.embarcacaoNome);
  if (digitsA && digitsB && digitsA === digitsB) return true;
  if (na.length >= 3 && nb.includes(na)) return true;
  if (nb.length >= 3 && na.includes(nb)) return true;
  return false;
}

function dayDiffAbs(ymdA: string, ymdB: string): number {
  const ta = Date.parse(`${ymdA}T12:00:00Z`);
  const tb = Date.parse(`${ymdB}T12:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return 999;
  return Math.round(Math.abs(ta - tb) / (24 * 60 * 60 * 1000));
}

function enrichMovementsWithFinancials(
  movements: NormalizedMovement[],
  refuelings: NormalizedRefueling[]
): NormalizedMovement[] {
  const used = new Set<number>();

  return movements.map(m => {
    if (m.tipoRaw !== 'abastecimento_embarcacao') {
      return m;
    }

    // 1. Match exato: mesmo dia + barco + litros aproximados
    let matchIdx = refuelings.findIndex((r, idx) =>
      !used.has(idx) &&
      r.dataYmd === m.dataYmd &&
      boatsMatch(m.barcoNome, r) &&
      Math.abs(r.litros - m.litros) <= 0.5
    );

    // 2. Match: mesmo dia + barco
    if (matchIdx === -1) {
      matchIdx = refuelings.findIndex((r, idx) =>
        !used.has(idx) &&
        r.dataYmd === m.dataYmd &&
        boatsMatch(m.barcoNome, r)
      );
    }

    // 3. Match: +-1 dia + barco + mesmos litros (virada de fuso)
    if (matchIdx === -1) {
      matchIdx = refuelings.findIndex((r, idx) =>
        !used.has(idx) &&
        dayDiffAbs(r.dataYmd, m.dataYmd) <= 1 &&
        boatsMatch(m.barcoNome, r) &&
        Math.abs(r.litros - m.litros) <= 0.5
      );
    }

    if (matchIdx !== -1) {
      used.add(matchIdx);
      const ref = refuelings[matchIdx];
      return {
        ...m,
        cotista: ref.clienteNome || '-',
        formaPagamento: ref.formaPagamentoLabel || '-',
        valorBruto: ref.valor,
        statusFinanceiro: ref.statusLabel,
      };
    }

    // Sem vínculo financeiro encontrado: estima valor pela tabela padrão para conferência
    return {
      ...m,
      cotista: m.barcoNome.toLowerCase().includes('avulso') ? 'Visitante / Avulso' : '-',
      formaPagamento: 'Não vinculado',
      valorBruto: 0,
      statusFinanceiro: 'Sem vínculo fin.',
    };
  });
}

async function fetchRefuelingsFromDb(filters: RefuelingsExcelFilters): Promise<{
  items: NormalizedRefueling[];
  salesCrossTotalLiters: number;
}> {
  const pool = getDbPool();
  if (!pool) {
    return { items: [], salesCrossTotalLiters: 0 };
  }

  const incluirGemp = Boolean(filters.incluirGemp);

  const [[txRows], [resRows], [boatRows], [pvBoatRows], [clientRows]]: any = await Promise.all([
    pool.query(`
      SELECT id, tipo, categoria, valor, dataEmissao, dataVencimento, dataPagamento, status, descricao,
             clienteId, embarcacaoId, createdAt, comprovante, reservaId, metodoPagamento,
             operador, metadata, empresa
      FROM TransacoesFinanceiras
      WHERE LOWER(COALESCE(tipo, 'receita')) != 'despesa'
        AND LOWER(COALESCE(status, '')) NOT IN ('cancelado', 'estornado')
        AND (
          categoria IN ('Abastecimento Marina', 'combustivel', 'Combustível', 'Abastecimento', 'ABASTECIMENTO', 'RECEBIMENTO COMBUSTIVEL')
          OR LOWER(descricao) LIKE '%abastecimento%'
        )
        ${incluirGemp ? '' : "AND id NOT LIKE 'gemp_%'"}
    `),
    pool.query(`
      SELECT id, clienteId, embarcacaoId, data, horaChegada, createdAt,
             abastecimentoLitros, abastecimentoValorTotal, abastecimentoFormaPagamento,
             abastecimentoStatusCobranca, abastecimentoComprovanteUrl, abastecimentoOperador,
             abastecimentoObservacao, operadorChegada
      FROM Reservas
      WHERE LOWER(COALESCE(status, '')) != 'cancelado'
        AND CAST(REPLACE(COALESCE(abastecimentoLitros, '0'), ',', '.') AS DECIMAL(10,2)) > 0
    `),
    pool.query(`SELECT id, nome, numero FROM Embarcacoes`),
    pool.query(`SELECT id, nome FROM PasseiosValeEmbarcacoes`).catch(() => [[]]),
    pool.query(`SELECT id, nome FROM Clientes`),
  ]);

  const boatMap = new Map<string, any>();
  for (const b of boatRows || []) {
    boatMap.set(String(b.id), b);
  }
  for (const b of pvBoatRows || []) {
    if (!boatMap.has(String(b.id))) {
      boatMap.set(String(b.id), { id: b.id, nome: `${b.nome} (Passeios do Vale)`, numero: null });
    }
  }
  const clientMap = new Map<string, string>();
  for (const c of clientRows || []) {
    clientMap.set(String(c.id), c.nome || 'Cliente');
  }

  const formatBoatLabel = (boatId?: string): string => {
    if (!boatId) return 'Venda Avulsa';
    const b = boatMap.get(String(boatId));
    if (!b) return boatId;
    return b.numero && b.nome && !String(b.nome).includes(String(b.numero))
      ? `${b.nome} (${b.numero})`
      : (b.nome || b.numero || boatId);
  };

  const classifyPayment = (rawPm: string, descLower: string, statusRaw: string): {
    grupo: NormalizedRefueling['formaPagamentoGrupo'];
    label: string;
  } => {
    const pm = String(rawPm || '').toLowerCase().trim();
    if (pm === 'fatura_passeios_vale') {
      return { grupo: 'fatura_passeios_vale', label: 'Fatura Passeios do Vale' };
    }
    if (pm === 'fatura_mexicano') {
      return { grupo: 'fatura_mexicano', label: 'Fatura El Mexicano' };
    }
    if (pm === 'fatura_pecas_servicos') {
      return { grupo: 'fatura_pecas_servicos', label: 'Fatura Peças e Serviços' };
    }
    if (pm === 'dinheiro' || descLower.includes('dinheiro') || descLower.includes('caixa')) {
      return { grupo: 'dinheiro', label: 'Dinheiro (Caixa)' };
    }
    if (pm === 'faturado' || pm === 'admin' || pm === 'duplicata' || pm === 'boleto' || descLower.includes('faturado') || descLower.includes('administradora')) {
      return { grupo: 'faturado', label: 'Faturado / Administradora' };
    }
    if (pm === 'cartao_credito' || pm === 'crédito' || pm === 'credito' || descLower.includes('crédito') || descLower.includes('credito') || descLower.includes('credit')) {
      return { grupo: 'cartao_credito', label: 'Cartão de Crédito' };
    }
    if (pm === 'cartao_debito' || pm === 'débito' || pm === 'debito' || descLower.includes('débito') || descLower.includes('debito')) {
      return { grupo: 'cartao_debito', label: 'Cartão de Débito' };
    }
    if (pm === 'sem_cobranca' || (statusRaw === 'pendente' && (!pm || pm === 'pendente'))) {
      return { grupo: 'sem_cobranca', label: 'Sem cobrança / A definir' };
    }
    if (pm === 'pix' || descLower.includes('pix')) {
      return { grupo: 'pix', label: 'PIX (Digital)' };
    }
    return pm ? { grupo: 'pix', label: getFuelPaymentLabel(pm) } : { grupo: 'sem_cobranca', label: 'Sem cobrança / A definir' };
  };

  const mapStatusLabel = (
    statusRaw: string,
    grupoPm: NormalizedRefueling['formaPagamentoGrupo']
  ): { label: NormalizedRefueling['statusLabel']; paidOrBilled: boolean } => {
    const s = String(statusRaw || '').toLowerCase().trim();
    if (grupoPm === 'fatura_passeios_vale' || grupoPm === 'fatura_mexicano' || grupoPm === 'fatura_pecas_servicos') {
      if (s === 'pago' || s === 'realizado') return { label: 'Pago', paidOrBilled: true };
      if (s === 'vencido') return { label: 'Vencido', paidOrBilled: false };
      return { label: 'A Faturar', paidOrBilled: false };
    }
    if (s === 'pago' || s === 'cobrado' || s === 'realizado') {
      return { label: 'Pago', paidOrBilled: true };
    }
    if (s === 'lancado') {
      return { label: grupoPm === 'faturado' ? 'Faturado / Admin' : 'Pago', paidOrBilled: true };
    }
    if (s === 'aguardando_aprovacao') {
      return { label: 'Aguard. Aprovação', paidOrBilled: false };
    }
    if (s === 'vencido') {
      return { label: 'Vencido', paidOrBilled: false };
    }
    if (grupoPm === 'sem_cobranca') {
      return { label: 'Sem Cobrança', paidOrBilled: false };
    }
    return { label: 'Pendente', paidOrBilled: false };
  };

  const effectiveStart = filters.dataInicio || (filters.desdeIso ? getBrasiliaDateYMD(filters.desdeIso) : undefined);
  const effectiveEnd = filters.dataFim || (filters.ateIso ? getBrasiliaDateYMD(filters.ateIso) : undefined);

  // 1. Transações financeiras (carregadas antes do filtro de data para deduplicação consistente)
  const directItemsAll: Array<NormalizedRefueling & { reservaId?: string; data: string; litrosParsed: number }> = [];
  for (const tx of txRows || []) {
    const tDateYmd = extractYmd(tx.dataEmissao) || extractYmd(tx.dataVencimento) || extractYmd(tx.dataPagamento) || extractYmd(tx.createdAt);

    let meta: any = tx.metadata;
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch { meta = null; }
    }
    const desc = String(tx.descricao || '');
    const descLower = desc.toLowerCase();

    let litros = parseFuelLitersValue(meta?.litros ?? meta?.conferencia?.litros);
    if (!litros && desc) {
      const m =
        desc.match(/:\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:litros?|lts?|l)\b/i) ||
        desc.match(/\b([0-9]+(?:[.,][0-9]+)?)\s*(?:litros?|lts?|l)\b/i);
      if (m) litros = parseFloat(m[1].replace(',', '.')) || 0;
    }

    const statusRaw = String(tx.status || 'pendente').toLowerCase().trim();
    const { grupo, label: pmLabel } = classifyPayment(tx.metodoPagamento || '', descLower, statusRaw);
    const { label: statusLabel, paidOrBilled } = mapStatusLabel(statusRaw, grupo);
    const valor = roundFuel2(Number(tx.valor || 0));
    const precoPorLitro = litros > 0 && valor > 0
      ? roundFuel2(valor / litros)
      : Number(meta?.precoPorLitro || getFuelPrice(grupo === 'sem_cobranca' ? 'pix' : grupo));

    const isAvulso = !tx.embarcacaoId || tx.embarcacaoId === 'embarcacao_avulsa' || meta?.isAvulso === true || descLower.includes('avulso');
    const avulsoMatch = desc.match(/Avulso\s*\(([^)]+)\)/i);
    const embarcacaoNome = isAvulso
      ? (avulsoMatch?.[1] ? `Avulso (${avulsoMatch[1]})` : 'Venda Avulsa')
      : formatBoatLabel(tx.embarcacaoId);

    const ymd = tDateYmd || getBrasiliaDateYMD();
    const roundedLitros = roundFuel2(litros);
    directItemsAll.push({
      id: String(tx.id),
      reservaId: tx.reservaId ? String(tx.reservaId) : undefined,
      data: ymd,
      dataYmd: ymd,
      mes: ymd.slice(0, 7),
      dataBR: formatDateBR(ymd),
      origem: 'Lançamento Financeiro',
      tipoVenda: isAvulso ? 'Avulso' : 'Embarcação',
      embarcacaoId: String(tx.embarcacaoId || ''),
      embarcacaoNome,
      clienteId: String(tx.clienteId || ''),
      clienteNome: tx.clienteId ? (clientMap.get(String(tx.clienteId)) || 'Cliente') : (isAvulso ? 'Visitante / Avulso' : '-'),
      litros: roundedLitros,
      litrosParsed: roundedLitros,
      precoPorLitro: roundFuel2(precoPorLitro),
      valor,
      origemValor: 'Informado',
      formaPagamentoRaw: String(tx.metodoPagamento || grupo),
      formaPagamentoLabel: pmLabel,
      formaPagamentoGrupo: grupo,
      statusRaw,
      statusLabel,
      isPagoOuFaturado: paidOrBilled,
      empresa: tx.empresa || 'Marina Velho Chico',
      operador: tx.operador || '-',
      temComprovante: tx.comprovante ? 'Sim' : 'Não',
      observacao: String(meta?.observacao || '').trim(),
      descricao: desc || '-',
    });
  }

  // 2. Reservas com abastecimento que ainda não viraram transação direta (mesma deduplicação segura do MarinaFuelView)
  const resItemsAll: Array<NormalizedRefueling & { reservaId: string; data: string; litrosParsed: number }> = [];
  for (const r of resRows || []) {
    const litros = roundFuel2(parseFuelLitersValue(r.abastecimentoLitros));
    if (litros <= 0) continue;

    const rDateYmd = extractYmd(r.data) || extractYmd(r.horaChegada) || extractYmd(r.createdAt);
    const rid = String(r.id);
    const bid = String(r.embarcacaoId || '');

    const rawStatus = String(r.abastecimentoStatusCobranca || 'pendente').toLowerCase().trim();
    const isCobrado = rawStatus === 'pago' || rawStatus === 'cobrado';
    const rawPm = String(r.abastecimentoFormaPagamento || '').toLowerCase().trim();
    const isSemCobranca = rawPm === 'sem_cobranca' || (!isCobrado && !rawPm);

    const effectivePm = isSemCobranca ? 'sem_cobranca' : (rawPm || 'pix');
    const { grupo, label: pmLabel } = classifyPayment(effectivePm, '', isCobrado && !isSemCobranca ? 'pago' : rawStatus);
    const { label: statusLabel, paidOrBilled } = mapStatusLabel(isCobrado && !isSemCobranca ? 'pago' : rawStatus, grupo);

    const storedVal = roundFuel2(Number(r.abastecimentoValorTotal || 0));
    const tablePrice = getFuelPrice(grupo === 'sem_cobranca' ? 'pix' : grupo);
    const valor = storedVal > 0 ? storedVal : roundFuel2(litros * tablePrice);
    const precoPorLitro = litros > 0 ? roundFuel2(valor / litros) : tablePrice;

    const ymd = rDateYmd || getBrasiliaDateYMD();
    resItemsAll.push({
      id: `res_fuel_${rid}`,
      reservaId: rid,
      data: ymd,
      dataYmd: ymd,
      mes: ymd.slice(0, 7),
      dataBR: formatDateBR(ymd),
      origem: 'Reserva / Chegada',
      tipoVenda: 'Embarcação',
      embarcacaoId: bid,
      embarcacaoNome: formatBoatLabel(bid),
      clienteId: String(r.clienteId || ''),
      clienteNome: r.clienteId ? (clientMap.get(String(r.clienteId)) || 'Cliente') : '-',
      litros,
      litrosParsed: litros,
      precoPorLitro,
      valor,
      origemValor: storedVal > 0 ? 'Informado' : 'Estimado Tabela',
      formaPagamentoRaw: effectivePm,
      formaPagamentoLabel: pmLabel,
      formaPagamentoGrupo: grupo,
      statusRaw: isCobrado && !isSemCobranca ? 'pago' : rawStatus,
      statusLabel,
      isPagoOuFaturado: isSemCobranca ? false : paidOrBilled,
      empresa: 'Marina Velho Chico',
      operador: r.abastecimentoOperador || r.operadorChegada || 'Marinheiro',
      temComprovante: r.abastecimentoComprovanteUrl ? 'Sim' : 'Não',
      observacao: String(r.abastecimentoObservacao || '').trim(),
      descricao: isSemCobranca
        ? `Abastecimento Marina (Sem cobrança · Conferir): ${litros}L`
        : `Abastecimento Marina (${pmLabel}): ${litros}L`,
    });
  }

  const dedupedResItems = deduplicateReservationFuelTransactions(directItemsAll, resItemsAll);
  const directItems = directItemsAll.filter(dt => isYmdInRange(dt.dataYmd, effectiveStart, effectiveEnd));
  const resItems = dedupedResItems.filter(ri => isYmdInRange(ri.dataYmd, effectiveStart, effectiveEnd));

  let combined: NormalizedRefueling[] = [...directItems, ...resItems];

  // Aplicar filtros adicionais
  combined = combined.filter(item => {
    if (filters.ids && filters.ids.length > 0 && !filters.ids.includes(item.id)) return false;

    if (filters.embarcacaoId && filters.embarcacaoId !== 'all') {
      if (filters.embarcacaoId === 'avulso') {
        if (item.tipoVenda !== 'Avulso') return false;
      } else if (item.embarcacaoId !== filters.embarcacaoId) {
        return false;
      }
    }

    if (filters.clienteId && filters.clienteId !== 'all' && item.clienteId !== filters.clienteId) {
      return false;
    }

    if (filters.formaPagamento && filters.formaPagamento !== 'all') {
      if (item.formaPagamentoGrupo !== filters.formaPagamento) return false;
    }

    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'pago' && !item.isPagoOuFaturado) return false;
      if (filters.status === 'pendente' && item.isPagoOuFaturado) return false;
    }

    if (filters.busca && filters.busca.trim() !== '') {
      const term = filters.busca.trim().toLowerCase();
      const hay = `${item.id} ${item.embarcacaoNome} ${item.clienteNome} ${item.descricao} ${item.operador} ${item.formaPagamentoLabel}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }

    return true;
  });

  combined.sort((a, b) => b.dataYmd.localeCompare(a.dataYmd) || b.id.localeCompare(a.id));

  const salesCrossTotalLiters = roundFuel2(combined.reduce((acc, x) => acc + x.litros, 0));
  return { items: combined, salesCrossTotalLiters };
}

// ─── Construtores de Abas Reutilizáveis ─────────────────────────────────────

function appendTanksSheetsToWorkbook(
  wb: ExcelJS.Workbook,
  inventory: any,
  movements: NormalizedMovement[],
  conferences: any[],
  filters: TanksExcelFilters,
  sheetNames?: {
    resumo?: string;
    movs?: string;
    compras?: string;
    fluxo?: string;
    auditoria?: string;
  }
) {
  const capGalao = Number(inventory?.galoesCapacidadeLitros || 20);
  const tanqueLitros = Number(inventory?.tanquePrincipalLitros ?? 0);
  const tanqueCap = Number(inventory?.tanqueCapacidadeMaxima || 1000);
  const alertaMin = Number(inventory?.alertaMinimoTanque || 200);
  const galoesCheios = Number(inventory?.galoesPierQuantidade ?? 0);
  const galaoParcial = Number(inventory?.galaoParcialLitros ?? 0);
  const pierTotal = roundFuel2(galoesCheios * capGalao + galaoParcial);
  const estoqueGlobal = roundFuel2(tanqueLitros + pierTotal);

  const entradasList = movements.filter(m => m.direcao === 'Entrada');
  const comprasList = movements.filter(m => m.tipoRaw.startsWith('compra'));
  const transfList = movements.filter(m => m.tipoRaw === 'transferencia_tanque_pier');
  const abastList = movements.filter(m => m.tipoRaw === 'abastecimento_embarcacao');
  const estornosList = movements.filter(m => m.operacao.startsWith('Estorno'));
  const ajustesList = movements.filter(m => m.direcao === 'Ajuste');

  const totalComprasLitros = roundFuel2(comprasList.reduce((s, m) => s + m.litros, 0));
  const totalEntradasLitros = roundFuel2(entradasList.reduce((s, m) => s + m.litros, 0));
  const totalTransfLitros = roundFuel2(transfList.reduce((s, m) => s + m.litros, 0));
  const totalAbastLitros = roundFuel2(abastList.reduce((s, m) => s + m.litros, 0));
  const totalValorBrutoAbast = roundFuel2(abastList.reduce((s, m) => s + m.valorBruto, 0));
  const totalEstornosLitros = roundFuel2(estornosList.reduce((s, m) => s + m.litros, 0));
  const totalAjustesSaldo = roundFuel2(ajustesList.reduce((s, m) => s + m.impactoEstoque, 0));
  const saldoLiquidoMovs = roundFuel2(movements.reduce((s, m) => s + m.impactoEstoque, 0));

  const periodSub = getPeriodSubtitle(filters.dataInicio, filters.dataFim, filters.rotuloPeriodo, filters.desdeIso, filters.ateIso);

  // 1. Aba Resumo Executivo
  const wsResumo = wb.addWorksheet(sheetNames?.resumo || 'Resumo Tanques');
  let rowIdx = addBannerTitle(wsResumo, 6, 'CONTROLE DE TANQUES & ESTOQUE DE COMBUSTÍVEL', periodSub);

  rowIdx = addSectionHeader(wsResumo, rowIdx, 6, '1. POSIÇÃO ATUAL DE ESTOQUE FÍSICO');
  const posHeader = wsResumo.getRow(rowIdx++);
  ['Local / Compartimento', 'Volume Atual (L)', 'Capacidade / Unidade', 'Ocupação / Detalhe', 'Alerta Mínimo', 'Status'].forEach((h, i) => {
    posHeader.getCell(i + 1).value = h;
  });
  styleTableHeader(posHeader, 6);

  const posRowsData: Array<[string, number, string, number | string, number | string, string]> = [
    [
      'Tanque Principal (Bulk)',
      tanqueLitros,
      `${tanqueCap.toLocaleString('pt-BR')} L`,
      tanqueCap > 0 ? tanqueLitros / tanqueCap : 0,
      alertaMin,
      tanqueLitros <= alertaMin ? 'Nível Crítico' : 'Nível OK',
    ],
    [
      `Galões no Píer (${capGalao}L)`,
      pierTotal,
      `${galoesCheios} galões cheios`,
      `+${galaoParcial} L parcial`,
      '-',
      'Disponível no Píer',
    ],
    [
      'ESTOQUE GLOBAL MARINA',
      estoqueGlobal,
      'Tanque + Píer',
      `Atualizado em ${inventory?.ultimaAtualizacao || '-'}`,
      '-',
      tanqueLitros <= alertaMin ? 'Atenção Tanque' : 'Operacional',
    ],
  ];

  posRowsData.forEach((d, idx) => {
    const r = wsResumo.getRow(rowIdx++);
    d.forEach((v, c) => { r.getCell(c + 1).value = v; });
    styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'center', 'center', 'right', 'center']);
    r.getCell(2).numFmt = NUM_FORMATS.liters;
    if (typeof d[3] === 'number') r.getCell(4).numFmt = NUM_FORMATS.percent;
    if (typeof d[4] === 'number') r.getCell(5).numFmt = NUM_FORMATS.liters;
    if (idx === 2) styleTotalRow(r, 6, ['left', 'right', 'center', 'center', 'right', 'center']);
  });
  addTextConditionalRule(wsResumo, `F${posHeader.number + 1}:F${rowIdx - 1}`, 'Crítico', COLORS.redBg, COLORS.redFont, 1);
  addTextConditionalRule(wsResumo, `F${posHeader.number + 1}:F${rowIdx - 1}`, 'OK', COLORS.greenBg, COLORS.greenFont, 2);

  rowIdx += 1;
  rowIdx = addSectionHeader(wsResumo, rowIdx, 6, '2. CONSOLIDADO DE MOVIMENTAÇÕES NO PERÍODO');
  const kpiHeader = wsResumo.getRow(rowIdx++);
  ['Indicador de Movimentação', 'Qtd Operações', 'Volume Total (L)', 'Impacto no Estoque', 'Valor Bruto (R$)', 'Observação'].forEach((h, i) => {
    kpiHeader.getCell(i + 1).value = h;
  });
  styleTableHeader(kpiHeader, 6);

  const kpiData: Array<[string, number, number, number, number | string, string]> = [
    ['Compras / Entradas diretas de combustível', comprasList.length, totalComprasLitros, totalComprasLitros, '-', 'Entradas no tanque / galões'],
    ['Estornos / Devoluções ao estoque', estornosList.length, totalEstornosLitros, totalEstornosLitros, '-', 'Devolvido aos galões do píer'],
    ['Transferências internas (Tanque → Píer)', transfList.length, totalTransfLitros, 0, '-', 'Movimentação interna (sem perda global)'],
    ['Baixas por Abastecimento de Embarcações', abastList.length, totalAbastLitros, -totalAbastLitros, totalValorBrutoAbast, 'Consumo na bomba/galões vinculado ao financeiro'],
    ['Ajustes Manuais / Aferições Gerenciais', ajustesList.length, roundFuel2(ajustesList.reduce((s, m) => s + m.litros, 0)), totalAjustesSaldo, '-', 'Saldo líquido de ajustes'],
    ['SALDO LÍQUIDO DO PERÍODO', movements.length, roundFuel2(totalEntradasLitros + totalAbastLitros), saldoLiquidoMovs, totalValorBrutoAbast, 'Entradas - Saídas + Ajustes'],
  ];

  kpiData.forEach((d, idx) => {
    const r = wsResumo.getRow(rowIdx++);
    d.forEach((v, c) => { r.getCell(c + 1).value = v; });
    const isLast = idx === kpiData.length - 1;
    if (isLast) {
      styleTotalRow(r, 6, ['left', 'right', 'right', 'right', 'right', 'left']);
    } else {
      styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'left']);
    }
    r.getCell(2).numFmt = NUM_FORMATS.integer;
    r.getCell(3).numFmt = NUM_FORMATS.liters;
    r.getCell(4).numFmt = NUM_FORMATS.litersSigned;
    if (typeof d[4] === 'number') r.getCell(5).numFmt = NUM_FORMATS.currency;
  });

  // 2.5 Visão Financeira dos Abastecimentos por Forma de Pagamento
  if (abastList.length > 0) {
    rowIdx += 1;
    rowIdx = addSectionHeader(wsResumo, rowIdx, 6, '3. VISÃO FINANCEIRA — ABASTECIMENTOS POR FORMA DE PAGAMENTO');
    const finH = wsResumo.getRow(rowIdx++);
    ['Forma de Pagamento', 'Qtd', 'Volume (L)', 'Valor Bruto Pago (R$)', 'Valor Bruto Pendente (R$)', 'Valor Bruto Total (R$)'].forEach((h, i) => {
      finH.getCell(i + 1).value = h;
    });
    styleTableHeader(finH, 6);

    const pmMap = new Map<string, { qtd: number; litros: number; pago: number; pend: number }>();
    for (const m of abastList) {
      const key = m.formaPagamento || 'Não vinculado';
      const cur = pmMap.get(key) || { qtd: 0, litros: 0, pago: 0, pend: 0 };
      cur.qtd++;
      cur.litros = roundFuel2(cur.litros + m.litros);
      const isPaid = m.statusFinanceiro === 'Pago' || m.statusFinanceiro === 'Faturado / Admin';
      if (isPaid) cur.pago = roundFuel2(cur.pago + m.valorBruto);
      else cur.pend = roundFuel2(cur.pend + m.valorBruto);
      pmMap.set(key, cur);
    }
    const pmStartR = rowIdx;
    Array.from(pmMap.entries())
      .sort((a, b) => (b[1].pago + b[1].pend) - (a[1].pago + a[1].pend))
      .forEach(([pm, st], idx) => {
        const r = wsResumo.getRow(rowIdx++);
        r.getCell(1).value = pm;
        r.getCell(2).value = st.qtd;
        r.getCell(3).value = st.litros;
        r.getCell(4).value = st.pago;
        r.getCell(5).value = st.pend;
        r.getCell(6).value = { formula: `D${r.number}+E${r.number}` };
        styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right']);
        r.getCell(2).numFmt = NUM_FORMATS.integer;
        r.getCell(3).numFmt = NUM_FORMATS.liters;
        [4, 5, 6].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
      });
    const pmTotR = wsResumo.getRow(rowIdx++);
    pmTotR.getCell(1).value = 'TOTAL ABASTECIMENTOS';
    pmTotR.getCell(2).value = { formula: `SUM(B${pmStartR}:B${rowIdx - 2})` };
    pmTotR.getCell(3).value = { formula: `SUM(C${pmStartR}:C${rowIdx - 2})` };
    pmTotR.getCell(4).value = { formula: `SUM(D${pmStartR}:D${rowIdx - 2})` };
    pmTotR.getCell(5).value = { formula: `SUM(E${pmStartR}:E${rowIdx - 2})` };
    pmTotR.getCell(6).value = { formula: `SUM(F${pmStartR}:F${rowIdx - 2})` };
    styleTotalRow(pmTotR, 6, ['left', 'right', 'right', 'right', 'right', 'right']);
    pmTotR.getCell(2).numFmt = NUM_FORMATS.integer;
    pmTotR.getCell(3).numFmt = NUM_FORMATS.liters;
    [4, 5, 6].forEach(c => { pmTotR.getCell(c).numFmt = NUM_FORMATS.currency; });
  }

  rowIdx += 1;
  rowIdx = addSectionHeader(wsResumo, rowIdx, 6, '4. RESUMO POR OPERADOR NO PERÍODO');
  const opHeader = wsResumo.getRow(rowIdx++);
  ['Operador', 'Qtd Operações', 'Entradas (L)', 'Transferências (L)', 'Abastecimentos (L)', 'Ajustes Saldo (L)'].forEach((h, i) => {
    opHeader.getCell(i + 1).value = h;
  });
  styleTableHeader(opHeader, 6);

  const opMap = new Map<string, { qtd: number; ent: number; tr: number; ab: number; aj: number }>();
  for (const m of movements) {
    const key = m.operador || 'Sistema';
    const cur = opMap.get(key) || { qtd: 0, ent: 0, tr: 0, ab: 0, aj: 0 };
    cur.qtd++;
    if (m.direcao === 'Entrada') cur.ent += m.litros;
    else if (m.direcao === 'Transferência') cur.tr += m.litros;
    else if (m.direcao === 'Saída') cur.ab += m.litros;
    else if (m.direcao === 'Ajuste') cur.aj += m.impactoEstoque;
    opMap.set(key, cur);
  }
  const opStartRow = rowIdx;
  Array.from(opMap.entries())
    .sort((a, b) => b[1].qtd - a[1].qtd)
    .forEach(([op, st], idx) => {
      const r = wsResumo.getRow(rowIdx++);
      r.getCell(1).value = op;
      r.getCell(2).value = st.qtd;
      r.getCell(3).value = roundFuel2(st.ent);
      r.getCell(4).value = roundFuel2(st.tr);
      r.getCell(5).value = roundFuel2(st.ab);
      r.getCell(6).value = roundFuel2(st.aj);
      styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right']);
      r.getCell(2).numFmt = NUM_FORMATS.integer;
      r.getCell(3).numFmt = NUM_FORMATS.liters;
      r.getCell(4).numFmt = NUM_FORMATS.liters;
      r.getCell(5).numFmt = NUM_FORMATS.liters;
      r.getCell(6).numFmt = NUM_FORMATS.litersSigned;
    });
  if (opMap.size > 0) {
    const opTotRow = wsResumo.getRow(rowIdx++);
    opTotRow.getCell(1).value = 'TOTAL';
    opTotRow.getCell(2).value = { formula: `SUM(B${opStartRow}:B${rowIdx - 2})` };
    opTotRow.getCell(3).value = { formula: `SUM(C${opStartRow}:C${rowIdx - 2})` };
    opTotRow.getCell(4).value = { formula: `SUM(D${opStartRow}:D${rowIdx - 2})` };
    opTotRow.getCell(5).value = { formula: `SUM(E${opStartRow}:E${rowIdx - 2})` };
    opTotRow.getCell(6).value = { formula: `SUM(F${opStartRow}:F${rowIdx - 2})` };
    styleTotalRow(opTotRow, 6, ['left', 'right', 'right', 'right', 'right', 'right']);
    opTotRow.getCell(2).numFmt = NUM_FORMATS.integer;
    opTotRow.getCell(3).numFmt = NUM_FORMATS.liters;
    opTotRow.getCell(4).numFmt = NUM_FORMATS.liters;
    opTotRow.getCell(5).numFmt = NUM_FORMATS.liters;
    opTotRow.getCell(6).numFmt = NUM_FORMATS.litersSigned;
  }

  configureSheetPrint(wsResumo, 4);
  autoFitColumns(wsResumo, 14, 42, 4);

  // 2. Aba Movimentações Completas (100% do período, com Cotista, Forma de Pagamento e Valor Bruto)
  const wsMovs = wb.addWorksheet(sheetNames?.movs || 'Movimentacoes Estoque');
  addBannerTitle(wsMovs, 14, 'HISTÓRICO COMPLETO DE MOVIMENTAÇÕES DE TANQUES & VISÃO FINANCEIRA', periodSub);
  const movHeaderRow = 4;
  const movHeaders = [
    'Mês',
    'Data',
    'Operação',
    'Direção',
    'Embarcação',
    'Cotista / Cliente',
    'Volume (L)',
    'Impacto Estoque (L)',
    'Galões',
    'Forma de Pagamento',
    'Valor Bruto (R$)',
    'Status Financeiro',
    'Operador',
    'Detalhes',
  ];
  const mh = wsMovs.getRow(movHeaderRow);
  movHeaders.forEach((h, i) => { mh.getCell(i + 1).value = h; });
  styleTableHeader(mh, 14);

  const movStart = 5;
  let mRowIdx = movStart;
  movements.forEach((m, idx) => {
    const r = wsMovs.getRow(mRowIdx++);
    r.getCell(1).value = m.mes;
    r.getCell(2).value = m.dataBR;
    r.getCell(3).value = m.operacao;
    r.getCell(4).value = m.direcao;
    r.getCell(5).value = m.barcoNome;
    r.getCell(6).value = m.cotista;
    r.getCell(7).value = m.litros;
    r.getCell(8).value = m.impactoEstoque;
    r.getCell(9).value = m.galoes;
    r.getCell(10).value = m.formaPagamento;
    r.getCell(11).value = m.valorBruto;
    r.getCell(12).value = m.statusFinanceiro;
    r.getCell(13).value = m.operador;
    r.getCell(14).value = m.detalhes;

    styleDataRow(
      r,
      14,
      idx % 2 === 1,
      ['center', 'center', 'left', 'center', 'left', 'left', 'right', 'right', 'right', 'left', 'right', 'center', 'left', 'left'],
      [14]
    );
    r.getCell(7).numFmt = NUM_FORMATS.liters;
    r.getCell(8).numFmt = NUM_FORMATS.litersSigned;
    r.getCell(9).numFmt = NUM_FORMATS.integer;
    r.getCell(11).numFmt = NUM_FORMATS.currency;
  });

  if (movements.length > 0) {
    const lastDataRow = mRowIdx - 1;
    const totR = wsMovs.getRow(mRowIdx);
    totR.getCell(1).value = 'TOTAL';
    totR.getCell(3).value = `${movements.length} movimentações`;
    totR.getCell(7).value = { formula: `SUM(G${movStart}:G${lastDataRow})` };
    totR.getCell(8).value = { formula: `SUM(H${movStart}:H${lastDataRow})` };
    totR.getCell(9).value = { formula: `SUM(I${movStart}:I${lastDataRow})` };
    totR.getCell(11).value = { formula: `SUM(K${movStart}:K${lastDataRow})` };
    styleTotalRow(totR, 14, ['center', 'center', 'left', 'center', 'left', 'left', 'right', 'right', 'right', 'left', 'right', 'center', 'left', 'left']);
    totR.getCell(7).numFmt = NUM_FORMATS.liters;
    totR.getCell(8).numFmt = NUM_FORMATS.litersSigned;
    totR.getCell(9).numFmt = NUM_FORMATS.integer;
    totR.getCell(11).numFmt = NUM_FORMATS.currency;

    const dirRef = `D${movStart}:D${lastDataRow}`;
    addTextConditionalRule(wsMovs, dirRef, 'Entrada', COLORS.greenBg, COLORS.greenFont, 1);
    addTextConditionalRule(wsMovs, dirRef, 'Saída', COLORS.redBg, COLORS.redFont, 2);
    addTextConditionalRule(wsMovs, dirRef, 'Transferência', COLORS.blueBg, COLORS.blueFont, 3);
    addTextConditionalRule(wsMovs, dirRef, 'Ajuste', COLORS.amberBg, COLORS.amberFont, 4);

    wsMovs.addConditionalFormatting({
      ref: `H${movStart}:H${lastDataRow}`,
      rules: [
        {
          type: 'cellIs',
          operator: 'greaterThan',
          formulae: [0],
          priority: 5,
          style: { font: { color: { argb: COLORS.greenFont }, bold: true } },
        },
        {
          type: 'cellIs',
          operator: 'lessThan',
          formulae: [0],
          priority: 6,
          style: { font: { color: { argb: COLORS.redFont }, bold: true } },
        },
      ],
    });

    const stFinRef = `L${movStart}:L${lastDataRow}`;
    addTextConditionalRule(wsMovs, stFinRef, 'Pago', COLORS.greenBg, COLORS.greenFont, 7);
    addTextConditionalRule(wsMovs, stFinRef, 'Faturado', COLORS.blueBg, COLORS.blueFont, 8);
    addTextConditionalRule(wsMovs, stFinRef, 'Aguard', COLORS.blueBg, COLORS.blueFont, 9);
    addTextConditionalRule(wsMovs, stFinRef, 'Pendente', COLORS.amberBg, COLORS.amberFont, 10);
    addTextConditionalRule(wsMovs, stFinRef, 'Sem Cobrança', COLORS.amberBg, COLORS.amberFont, 11);
    addTextConditionalRule(wsMovs, stFinRef, 'Sem vínculo', COLORS.amberBg, COLORS.amberFont, 12);
    addTextConditionalRule(wsMovs, stFinRef, 'Vencido', COLORS.redBg, COLORS.redFont, 13);
  }

  wsMovs.autoFilter = { from: { row: movHeaderRow, column: 1 }, to: { row: Math.max(movHeaderRow, mRowIdx - 1), column: 14 } };
  configureSheetPrint(wsMovs, movHeaderRow);
  autoFitColumns(wsMovs, 10, 48, movHeaderRow);

  // 3. Aba Entradas de Estoque (limpa: sem Hora, Fornecedor, NF ou Valor Compra)
  const wsCompras = wb.addWorksheet(sheetNames?.compras || 'Entradas de Estoque');
  addBannerTitle(wsCompras, 7, 'ENTRADAS DE ESTOQUE DE COMBUSTÍVEL', periodSub);
  const compHeaderRow = 4;
  const ch = wsCompras.getRow(compHeaderRow);
  ['Mês', 'Data', 'Tipo Entrada', 'Volume (L)', 'Galões', 'Operador', 'Detalhes'].forEach((h, i) => {
    ch.getCell(i + 1).value = h;
  });
  styleTableHeader(ch, 7);

  const entradasParaTabela = movements.filter(m => m.direcao === 'Entrada' || (m.direcao === 'Ajuste' && m.impactoEstoque > 0));
  const compStart = 5;
  let cRowIdx = compStart;
  entradasParaTabela.forEach((m, idx) => {
    const r = wsCompras.getRow(cRowIdx++);
    r.getCell(1).value = m.mes;
    r.getCell(2).value = m.dataBR;
    r.getCell(3).value = m.operacao;
    r.getCell(4).value = m.impactoEstoque > 0 ? m.impactoEstoque : m.litros;
    r.getCell(5).value = m.galoes;
    r.getCell(6).value = m.operador;
    r.getCell(7).value = m.detalhes;
    styleDataRow(r, 7, idx % 2 === 1, ['center', 'center', 'left', 'right', 'right', 'left', 'left'], [7]);
    r.getCell(4).numFmt = NUM_FORMATS.liters;
    r.getCell(5).numFmt = NUM_FORMATS.integer;
  });
  if (entradasParaTabela.length > 0) {
    const last = cRowIdx - 1;
    const totC = wsCompras.getRow(cRowIdx);
    totC.getCell(1).value = 'TOTAL';
    totC.getCell(3).value = `${entradasParaTabela.length} entradas`;
    totC.getCell(4).value = { formula: `SUM(D${compStart}:D${last})` };
    totC.getCell(5).value = { formula: `SUM(E${compStart}:E${last})` };
    styleTotalRow(totC, 7, ['center', 'center', 'left', 'right', 'right', 'left', 'left']);
    totC.getCell(4).numFmt = NUM_FORMATS.liters;
    totC.getCell(5).numFmt = NUM_FORMATS.integer;
  } else {
    const emptyR = wsCompras.getRow(cRowIdx);
    emptyR.getCell(1).value = 'Nenhuma entrada registrada no período.';
  }
  wsCompras.autoFilter = { from: { row: compHeaderRow, column: 1 }, to: { row: Math.max(compHeaderRow, cRowIdx - 1), column: 7 } };
  configureSheetPrint(wsCompras, compHeaderRow);
  autoFitColumns(wsCompras, 11, 48, compHeaderRow);

  // 4. Aba Fluxo Diário de Estoque (agrupado automaticamente por dia)
  const wsFluxo = wb.addWorksheet(sheetNames?.fluxo || 'Fluxo Diario Estoque');
  addBannerTitle(wsFluxo, 9, 'FLUXO DIÁRIO CONSOLIDADO DE ESTOQUE (POR DIA)', periodSub);
  const flHeaderRow = 4;
  const fh = wsFluxo.getRow(flHeaderRow);
  ['Mês', 'Data', 'Compras / Entradas (L)', 'Transf. Tanque→Píer (L)', 'Abastecimentos / Saídas (L)', 'Estornos (L)', 'Ajustes Saldo (L)', 'Saldo Líquido Dia (L)', 'Qtd Movs'].forEach((h, i) => {
    fh.getCell(i + 1).value = h;
  });
  styleTableHeader(fh, 9);

  const dayMap = new Map<string, { compras: number; transf: number; abast: number; estorno: number; ajuste: number; net: number; qtd: number }>();
  for (const m of movements) {
    const cur = dayMap.get(m.dataYmd) || { compras: 0, transf: 0, abast: 0, estorno: 0, ajuste: 0, net: 0, qtd: 0 };
    cur.qtd++;
    cur.net = roundFuel2(cur.net + m.impactoEstoque);
    if (m.tipoRaw.startsWith('compra')) cur.compras = roundFuel2(cur.compras + m.litros);
    else if (m.tipoRaw === 'transferencia_tanque_pier') cur.transf = roundFuel2(cur.transf + m.litros);
    else if (m.tipoRaw === 'abastecimento_embarcacao') cur.abast = roundFuel2(cur.abast + m.litros);
    else if (m.operacao.startsWith('Estorno')) cur.estorno = roundFuel2(cur.estorno + m.litros);
    else if (m.direcao === 'Ajuste') cur.ajuste = roundFuel2(cur.ajuste + m.impactoEstoque);
    dayMap.set(m.dataYmd, cur);
  }
  const dayEntries = Array.from(dayMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  const flStart = 5;
  let flRowIdx = flStart;
  dayEntries.forEach(([ymd, d], idx) => {
    const r = wsFluxo.getRow(flRowIdx++);
    r.getCell(1).value = ymd.slice(0, 7);
    r.getCell(2).value = formatDateBR(ymd);
    r.getCell(3).value = d.compras;
    r.getCell(4).value = d.transf;
    r.getCell(5).value = d.abast;
    r.getCell(6).value = d.estorno;
    r.getCell(7).value = d.ajuste;
    r.getCell(8).value = d.net;
    r.getCell(9).value = d.qtd;
    styleDataRow(r, 9, idx % 2 === 1, ['center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    [3, 4, 5, 6].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.liters; });
    [7, 8].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.litersSigned; });
    r.getCell(9).numFmt = NUM_FORMATS.integer;
  });
  if (dayEntries.length > 0) {
    const last = flRowIdx - 1;
    const totF = wsFluxo.getRow(flRowIdx);
    totF.getCell(1).value = 'TOTAL';
    totF.getCell(2).value = `${dayEntries.length} dias`;
    totF.getCell(3).value = { formula: `SUM(C${flStart}:C${last})` };
    totF.getCell(4).value = { formula: `SUM(D${flStart}:D${last})` };
    totF.getCell(5).value = { formula: `SUM(E${flStart}:E${last})` };
    totF.getCell(6).value = { formula: `SUM(F${flStart}:F${last})` };
    totF.getCell(7).value = { formula: `SUM(G${flStart}:G${last})` };
    totF.getCell(8).value = { formula: `SUM(H${flStart}:H${last})` };
    totF.getCell(9).value = { formula: `SUM(I${flStart}:I${last})` };
    styleTotalRow(totF, 9, ['center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    [3, 4, 5, 6].forEach(c => { totF.getCell(c).numFmt = NUM_FORMATS.liters; });
    [7, 8].forEach(c => { totF.getCell(c).numFmt = NUM_FORMATS.litersSigned; });
    totF.getCell(9).numFmt = NUM_FORMATS.integer;

    wsFluxo.addConditionalFormatting({
      ref: `H${flStart}:H${last}`,
      rules: [
        { type: 'cellIs', operator: 'greaterThan', formulae: [0], priority: 1, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.greenBg } }, font: { color: { argb: COLORS.greenFont }, bold: true } } },
        { type: 'cellIs', operator: 'lessThan', formulae: [0], priority: 2, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.redBg } }, font: { color: { argb: COLORS.redFont }, bold: true } } },
      ],
    });
  }
  wsFluxo.autoFilter = { from: { row: flHeaderRow, column: 1 }, to: { row: Math.max(flHeaderRow, flRowIdx - 1), column: 9 } };
  configureSheetPrint(wsFluxo, flHeaderRow);
  autoFitColumns(wsFluxo, 12, 30, flHeaderRow);

  // 5. Aba Auditoria Conferências Diárias
  const wsConf = wb.addWorksheet(sheetNames?.auditoria || 'Auditoria Conferencias');
  addBannerTitle(wsConf, 13, 'AUDITORIA DE CONFERÊNCIAS DIÁRIAS (ABERTURA × FECHAMENTO)', periodSub);
  const confHeaderRow = 4;
  const cfh = wsConf.getRow(confHeaderRow);
  ['Data', 'Status', 'Classificação', 'Abertura (L)', 'Entradas (L)', 'Abastec. (L)', 'Esperado (L)', 'Fechamento (L)', 'Dif. Tanque (L)', 'Dif. Píer (L)', 'Dif. Global (L)', 'Custo Est. Perda', 'Local Provável / Obs'].forEach((h, i) => {
    cfh.getCell(i + 1).value = h;
  });
  styleTableHeader(cfh, 13);

  const confStart = 5;
  let cfRowIdx = confStart;
  const classifLabelMap: Record<string, string> = {
    ok: 'Conferido OK',
    sobra: 'Sobra Física',
    atencao: 'Atenção / Divergência',
    perda_critica: 'Perda Crítica',
    em_aberto: 'Dia em Aberto',
    aguardando_abertura: 'Aguardando Abertura',
  };
  const localLabelMap: Record<string, string> = {
    tanque_principal: 'Tanque Principal',
    galoes_pier: 'Galões no Píer',
    transferencia_nao_registrada: 'Transf. Tanque → Píer não registrada',
    ambos: 'Tanque e Galões do Píer',
    nenhum: 'Sem divergência relevante',
  };

  (conferences || []).forEach((c: any, idx: number) => {
    const r = wsConf.getRow(cfRowIdx++);
    r.getCell(1).value = formatDateBR(c.data);
    r.getCell(2).value = c.status === 'fechada' ? 'Fechada' : 'Aberta';
    r.getCell(3).value = classifLabelMap[c.classificacao] || c.classificacao;
    r.getCell(4).value = Number(c.aberturaTotalLitros || 0);
    r.getCell(5).value = roundFuel2(Number(c.entradasTanqueLitros || 0) + Number(c.entradasGaloesLitros || 0));
    r.getCell(6).value = Number(c.saidasLiquidasLitros || 0);
    r.getCell(7).value = Number(c.esperadoTotalLitros || 0);
    r.getCell(8).value = Number(c.fechamentoTotalLitros || 0);
    r.getCell(9).value = Number(c.diferencaTanqueLitros || 0);
    r.getCell(10).value = Number(c.diferencaPierLitros || 0);
    r.getCell(11).value = Number(c.diferencaTotalLitros || 0);
    r.getCell(12).value = Number(c.custoEstimadoPerda || 0);
    r.getCell(13).value = localLabelMap[c.localProvavelPerda] || c.localProvavelPerda || '-';
    styleDataRow(r, 13, idx % 2 === 1, ['center', 'center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'left']);
    [4, 5, 6, 7, 8].forEach(col => { r.getCell(col).numFmt = NUM_FORMATS.liters; });
    [9, 10, 11].forEach(col => { r.getCell(col).numFmt = NUM_FORMATS.litersSigned; });
    r.getCell(12).numFmt = NUM_FORMATS.currency;
  });

  if (conferences && conferences.length > 0) {
    const last = cfRowIdx - 1;
    addTextConditionalRule(wsConf, `C${confStart}:C${last}`, 'Perda Crítica', COLORS.redBg, COLORS.redFont, 1);
    addTextConditionalRule(wsConf, `C${confStart}:C${last}`, 'Atenção', COLORS.amberBg, COLORS.amberFont, 2);
    addTextConditionalRule(wsConf, `C${confStart}:C${last}`, 'Conferido OK', COLORS.greenBg, COLORS.greenFont, 3);
    addTextConditionalRule(wsConf, `C${confStart}:C${last}`, 'Sobra', COLORS.blueBg, COLORS.blueFont, 4);
  } else {
    const emptyConf = wsConf.getRow(cfRowIdx);
    emptyConf.getCell(1).value = 'Nenhuma conferência diária formal (Abertura/Fechamento) registrada até o momento.';
    wsConf.mergeCells(`A${cfRowIdx}:M${cfRowIdx}`);
    emptyConf.getCell(1).font = { italic: true, color: { argb: COLORS.mutedFont } };
  }
  configureSheetPrint(wsConf, confHeaderRow);
  autoFitColumns(wsConf, 12, 34, confHeaderRow);
}

function appendRefuelingsSheetsToWorkbook(
  wb: ExcelJS.Workbook,
  items: NormalizedRefueling[],
  filters: RefuelingsExcelFilters,
  movementsInPeriod?: NormalizedMovement[],
  sheetNames?: {
    resumo?: string;
    detalhado?: string;
    barcos?: string;
    diario?: string;
    pendencias?: string;
  }
) {
  const periodSub = getPeriodSubtitle(filters.dataInicio, filters.dataFim, filters.rotuloPeriodo, filters.desdeIso, filters.ateIso);

  // Agregações por Forma de Pagamento
  const pmOrder: Array<{ key: NormalizedRefueling['formaPagamentoGrupo']; label: string }> = [
    { key: 'pix', label: 'PIX (Digital)' },
    { key: 'dinheiro', label: 'Dinheiro (Caixa Físico)' },
    { key: 'cartao_debito', label: 'Cartão de Débito' },
    { key: 'cartao_credito', label: 'Cartão de Crédito' },
    { key: 'faturado', label: 'Faturado / Administradora' },
    { key: 'sem_cobranca', label: 'Sem Cobrança / A Definir' },
  ];

  const pmStats = pmOrder.map(p => {
    const sub = items.filter(x => x.formaPagamentoGrupo === p.key);
    const litros = roundFuel2(sub.reduce((s, x) => s + x.litros, 0));
    const valor = roundFuel2(sub.reduce((s, x) => s + x.valor, 0));
    const valorPago = roundFuel2(sub.filter(x => x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));
    const valorPendente = roundFuel2(sub.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));
    return {
      ...p,
      qtd: sub.length,
      litros,
      valor,
      valorPago,
      valorPendente,
      precoMedio: litros > 0 ? roundFuel2(valor / litros) : 0,
    };
  });

  const totalQtd = items.length;
  const totalLitros = roundFuel2(items.reduce((s, x) => s + x.litros, 0));
  const totalValorGeral = roundFuel2(items.reduce((s, x) => s + x.valor, 0));
  const totalRecebidoDireto = roundFuel2(
    items.filter(x => x.isPagoOuFaturado && x.formaPagamentoGrupo !== 'faturado').reduce((s, x) => s + x.valor, 0)
  );
  const totalFaturadoAdmin = roundFuel2(
    items.filter(x => x.formaPagamentoGrupo === 'faturado').reduce((s, x) => s + x.valor, 0)
  );
  const totalPendente = roundFuel2(items.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));

  // 1. Aba Resumo Financeiro
  const wsFin = wb.addWorksheet(sheetNames?.resumo || 'Resumo Financeiro');
  let rIdx = addBannerTitle(wsFin, 7, 'RELATÓRIO FINANCEIRO DE ABASTECIMENTOS — MARINA VELHO CHICO', periodSub);

  rIdx = addSectionHeader(wsFin, rIdx, 7, '1. RESUMO EXECUTIVO DE ABASTECIMENTOS E RECEITAS');
  const kpiH = wsFin.getRow(rIdx++);
  ['Indicador', 'Quantidade', 'Volume (L)', 'Valor Financeiro (R$)', '% Receita', 'Ticket Médio (R$)', 'Observação'].forEach((h, i) => {
    kpiH.getCell(i + 1).value = h;
  });
  styleTableHeader(kpiH, 7);

  const kpis: Array<[string, number, number, number, number, number, string]> = [
    ['Total Geral de Abastecimentos (Periodo)', totalQtd, totalLitros, totalValorGeral, 1, totalQtd > 0 ? roundFuel2(totalValorGeral / totalQtd) : 0, 'Pagos + Faturados + Pendentes'],
    ['Recebido Direto na Marina (PIX/Dinheiro/Cartões)', items.filter(x => x.isPagoOuFaturado && x.formaPagamentoGrupo !== 'faturado').length, roundFuel2(items.filter(x => x.isPagoOuFaturado && x.formaPagamentoGrupo !== 'faturado').reduce((s, x) => s + x.litros, 0)), totalRecebidoDireto, totalValorGeral > 0 ? totalRecebidoDireto / totalValorGeral : 0, 0, 'Caixa e contas diretas da Marina'],
    ['Faturado / Enviado para Administradora', items.filter(x => x.formaPagamentoGrupo === 'faturado').length, roundFuel2(items.filter(x => x.formaPagamentoGrupo === 'faturado').reduce((s, x) => s + x.litros, 0)), totalFaturadoAdmin, totalValorGeral > 0 ? totalFaturadoAdmin / totalValorGeral : 0, 0, 'Lançamentos faturados / GEMP / conferência'],
    ['Pendentes / Sem Cobrança / Vencidos (Conferir)', items.filter(x => !x.isPagoOuFaturado).length, roundFuel2(items.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.litros, 0)), totalPendente, totalValorGeral > 0 ? totalPendente / totalValorGeral : 0, 0, 'Inclui reservas sem cobrança valoradas pela tabela'],
  ];

  kpis.forEach((k, idx) => {
    const r = wsFin.getRow(rIdx++);
    r.getCell(1).value = k[0];
    r.getCell(2).value = k[1];
    r.getCell(3).value = k[2];
    r.getCell(4).value = k[3];
    r.getCell(5).value = k[4];
    r.getCell(6).value = k[1] > 0 ? roundFuel2(k[3] / k[1]) : 0;
    r.getCell(7).value = k[6];
    if (idx === 0) styleTotalRow(r, 7, ['left', 'right', 'right', 'right', 'right', 'right', 'left']);
    else styleDataRow(r, 7, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right', 'left']);
    r.getCell(2).numFmt = NUM_FORMATS.integer;
    r.getCell(3).numFmt = NUM_FORMATS.liters;
    r.getCell(4).numFmt = NUM_FORMATS.currency;
    r.getCell(5).numFmt = NUM_FORMATS.percent;
    r.getCell(6).numFmt = NUM_FORMATS.currency;
  });

  rIdx += 1;
  rIdx = addSectionHeader(wsFin, rIdx, 7, '2. BREAKDOWN POR FORMA DE PAGAMENTO');
  const pmH = wsFin.getRow(rIdx++);
  ['Forma de Pagamento', 'Qtd', 'Volume (L)', 'Valor Pago / Lançado (R$)', 'Valor Pendente (R$)', 'Valor Total (R$)', 'Preço Médio / L'].forEach((h, i) => {
    pmH.getCell(i + 1).value = h;
  });
  styleTableHeader(pmH, 7);

  const pmStartRow = rIdx;
  pmStats.forEach((p, idx) => {
    const r = wsFin.getRow(rIdx++);
    r.getCell(1).value = p.label;
    r.getCell(2).value = p.qtd;
    r.getCell(3).value = p.litros;
    r.getCell(4).value = p.valorPago;
    r.getCell(5).value = p.valorPendente;
    r.getCell(6).value = { formula: `D${r.number}+E${r.number}` };
    r.getCell(7).value = { formula: `IFERROR(F${r.number}/C${r.number}, 0)` };
    styleDataRow(r, 7, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right', 'right']);
    r.getCell(2).numFmt = NUM_FORMATS.integer;
    r.getCell(3).numFmt = NUM_FORMATS.liters;
    [4, 5, 6, 7].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
  });

  const pmTotR = wsFin.getRow(rIdx++);
  pmTotR.getCell(1).value = 'TOTAL POR FORMA DE PAGAMENTO';
  pmTotR.getCell(2).value = { formula: `SUM(B${pmStartRow}:B${rIdx - 2})` };
  pmTotR.getCell(3).value = { formula: `SUM(C${pmStartRow}:C${rIdx - 2})` };
  pmTotR.getCell(4).value = { formula: `SUM(D${pmStartRow}:D${rIdx - 2})` };
  pmTotR.getCell(5).value = { formula: `SUM(E${pmStartRow}:E${rIdx - 2})` };
  pmTotR.getCell(6).value = { formula: `SUM(F${pmStartRow}:F${rIdx - 2})` };
  pmTotR.getCell(7).value = { formula: `IFERROR(F${pmTotR.number}/C${pmTotR.number}, 0)` };
  styleTotalRow(pmTotR, 7, ['left', 'right', 'right', 'right', 'right', 'right', 'right']);
  pmTotR.getCell(2).numFmt = NUM_FORMATS.integer;
  pmTotR.getCell(3).numFmt = NUM_FORMATS.liters;
  [4, 5, 6, 7].forEach(c => { pmTotR.getCell(c).numFmt = NUM_FORMATS.currency; });

  // Resumo por Mês
  rIdx += 1;
  rIdx = addSectionHeader(wsFin, rIdx, 7, '3. CONSOLIDADO MENSAL DE ABASTECIMENTOS');
  const mesH = wsFin.getRow(rIdx++);
  ['Mês (AAAA-MM)', 'Qtd', 'Volume (L)', 'Pago / Lançado (R$)', 'Pendente (R$)', 'Total (R$)', 'Preço Médio / L'].forEach((h, i) => {
    mesH.getCell(i + 1).value = h;
  });
  styleTableHeader(mesH, 7);

  const monthMap = new Map<string, { qtd: number; litros: number; pago: number; pend: number }>();
  for (const it of items) {
    const cur = monthMap.get(it.mes) || { qtd: 0, litros: 0, pago: 0, pend: 0 };
    cur.qtd++;
    cur.litros = roundFuel2(cur.litros + it.litros);
    if (it.isPagoOuFaturado) cur.pago = roundFuel2(cur.pago + it.valor);
    else cur.pend = roundFuel2(cur.pend + it.valor);
    monthMap.set(it.mes, cur);
  }
  const mesStart = rIdx;
  Array.from(monthMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .forEach(([mes, st], idx) => {
      const r = wsFin.getRow(rIdx++);
      r.getCell(1).value = mes;
      r.getCell(2).value = st.qtd;
      r.getCell(3).value = st.litros;
      r.getCell(4).value = st.pago;
      r.getCell(5).value = st.pend;
      r.getCell(6).value = { formula: `D${r.number}+E${r.number}` };
      r.getCell(7).value = { formula: `IFERROR(F${r.number}/C${r.number}, 0)` };
      styleDataRow(r, 7, idx % 2 === 1, ['center', 'right', 'right', 'right', 'right', 'right', 'right']);
      r.getCell(2).numFmt = NUM_FORMATS.integer;
      r.getCell(3).numFmt = NUM_FORMATS.liters;
      [4, 5, 6, 7].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
    });
  if (monthMap.size > 0) {
    const mesTot = wsFin.getRow(rIdx++);
    mesTot.getCell(1).value = 'TOTAL';
    mesTot.getCell(2).value = { formula: `SUM(B${mesStart}:B${rIdx - 2})` };
    mesTot.getCell(3).value = { formula: `SUM(C${mesStart}:C${rIdx - 2})` };
    mesTot.getCell(4).value = { formula: `SUM(D${mesStart}:D${rIdx - 2})` };
    mesTot.getCell(5).value = { formula: `SUM(E${mesStart}:E${rIdx - 2})` };
    mesTot.getCell(6).value = { formula: `SUM(F${mesStart}:F${rIdx - 2})` };
    mesTot.getCell(7).value = { formula: `IFERROR(F${mesTot.number}/C${mesTot.number}, 0)` };
    styleTotalRow(mesTot, 7, ['center', 'right', 'right', 'right', 'right', 'right', 'right']);
    mesTot.getCell(2).numFmt = NUM_FORMATS.integer;
    mesTot.getCell(3).numFmt = NUM_FORMATS.liters;
    [4, 5, 6, 7].forEach(c => { mesTot.getCell(c).numFmt = NUM_FORMATS.currency; });
  }

  if (movementsInPeriod && movementsInPeriod.length > 0) {
    const baixaEstoque = roundFuel2(
      movementsInPeriod.filter(m => m.tipoRaw === 'abastecimento_embarcacao').reduce((s, m) => s + m.litros, 0) -
      movementsInPeriod.filter(m => m.operacao.startsWith('Estorno')).reduce((s, m) => s + m.litros, 0)
    );
    const minMovDate = movementsInPeriod[movementsInPeriod.length - 1]?.dataYmd;
    const litrosMesmoPeriodo = roundFuel2(
      items.filter(i => !minMovDate || i.dataYmd >= minMovDate).reduce((s, i) => s + i.litros, 0)
    );
    rIdx += 1;
    rIdx = addSectionHeader(wsFin, rIdx, 7, `4. CRUZAMENTO ESTOQUE × VENDAS (A PARTIR DE ${formatDateBR(minMovDate)})`);
    const crH = wsFin.getRow(rIdx++);
    ['Baixas Líquidas no Estoque (L)', 'Abastecimentos em Vendas/Reservas (L)', 'Diferença (Vendas - Estoque)', 'Observação'].forEach((h, i) => {
      crH.getCell(i + 1).value = h;
    });
    styleTableHeader(crH, 4);
    const crR = wsFin.getRow(rIdx++);
    crR.getCell(1).value = baixaEstoque;
    crR.getCell(2).value = litrosMesmoPeriodo;
    crR.getCell(3).value = roundFuel2(litrosMesmoPeriodo - baixaEstoque);
    crR.getCell(4).value = litrosMesmoPeriodo > baixaEstoque
      ? 'Vendas/reservas acima da baixa no estoque (pode haver abastecimentos sem dedução automática nos galões).'
      : 'Baixas de estoque acima do faturamento registrado (verificar abastecimentos não lançados no financeiro).';
    styleDataRow(crR, 4, false, ['right', 'right', 'right', 'left'], [4]);
    crR.getCell(1).numFmt = NUM_FORMATS.liters;
    crR.getCell(2).numFmt = NUM_FORMATS.liters;
    crR.getCell(3).numFmt = NUM_FORMATS.litersSigned;
  }

  configureSheetPrint(wsFin, 4);
  autoFitColumns(wsFin, 14, 48, 4);

  // 2. Aba Abastecimentos Detalhado
  const wsDet = wb.addWorksheet(sheetNames?.detalhado || 'Abastecimentos');
  addBannerTitle(wsDet, 16, 'LISTAGEM DETALHADA DE ABASTECIMENTOS & COBRANÇAS', periodSub);
  const detHeaderRow = 4;
  const detHeaders = [
    'Mês',
    'Data',
    'ID Registro',
    'Origem',
    'Tipo',
    'Embarcação',
    'Cotista / Cliente',
    'Litros (L)',
    'Preço/L (R$)',
    'Valor Bruto (R$)',
    'Origem Valor',
    'Forma de Pagamento',
    'Status Financeiro',
    'Operador',
    'Observação',
    'Comprovante / Descrição',
  ];
  const dh = wsDet.getRow(detHeaderRow);
  detHeaders.forEach((h, i) => { dh.getCell(i + 1).value = h; });
  styleTableHeader(dh, 16);

  const detStart = 5;
  let dRowIdx = detStart;
  items.forEach((it, idx) => {
    const r = wsDet.getRow(dRowIdx++);
    r.getCell(1).value = it.mes;
    r.getCell(2).value = it.dataBR;
    r.getCell(3).value = it.id;
    r.getCell(4).value = it.origem;
    r.getCell(5).value = it.tipoVenda;
    r.getCell(6).value = it.embarcacaoNome;
    r.getCell(7).value = it.clienteNome;
    r.getCell(8).value = it.litros;
    r.getCell(9).value = it.precoPorLitro;
    r.getCell(10).value = it.valor;
    r.getCell(11).value = it.origemValor;
    r.getCell(12).value = it.formaPagamentoLabel;
    r.getCell(13).value = it.statusLabel;
    r.getCell(14).value = it.operador;
    r.getCell(15).value = it.observacao || '-';
    r.getCell(16).value = `[Comp: ${it.temComprovante}] ${it.descricao}`;
    styleDataRow(
      r,
      16,
      idx % 2 === 1,
      ['center', 'center', 'left', 'center', 'center', 'left', 'left', 'right', 'right', 'right', 'center', 'left', 'center', 'left', 'left', 'left'],
      [15, 16]
    );
    r.getCell(8).numFmt = NUM_FORMATS.liters;
    r.getCell(9).numFmt = NUM_FORMATS.currency;
    r.getCell(10).numFmt = NUM_FORMATS.currency;
  });

  if (items.length > 0) {
    const last = dRowIdx - 1;
    const totD = wsDet.getRow(dRowIdx);
    totD.getCell(1).value = 'TOTAL';
    totD.getCell(6).value = `${items.length} abastecimentos`;
    totD.getCell(8).value = { formula: `SUM(H${detStart}:H${last})` };
    totD.getCell(9).value = { formula: `IFERROR(J${dRowIdx}/H${dRowIdx}, 0)` };
    totD.getCell(10).value = { formula: `SUM(J${detStart}:J${last})` };
    styleTotalRow(totD, 16, ['center', 'center', 'left', 'center', 'center', 'left', 'left', 'right', 'right', 'right', 'center', 'left', 'center', 'left', 'left', 'left']);
    totD.getCell(8).numFmt = NUM_FORMATS.liters;
    totD.getCell(9).numFmt = NUM_FORMATS.currency;
    totD.getCell(10).numFmt = NUM_FORMATS.currency;

    const stRef = `M${detStart}:M${last}`;
    addTextConditionalRule(wsDet, stRef, 'Pago', COLORS.greenBg, COLORS.greenFont, 1);
    addTextConditionalRule(wsDet, stRef, 'Faturado', COLORS.blueBg, COLORS.blueFont, 2);
    addTextConditionalRule(wsDet, stRef, 'Aguard', COLORS.blueBg, COLORS.blueFont, 3);
    addTextConditionalRule(wsDet, stRef, 'Pendente', COLORS.amberBg, COLORS.amberFont, 4);
    addTextConditionalRule(wsDet, stRef, 'Sem Cobrança', COLORS.amberBg, COLORS.amberFont, 5);
    addTextConditionalRule(wsDet, stRef, 'Vencido', COLORS.redBg, COLORS.redFont, 6);
  }

  wsDet.autoFilter = { from: { row: detHeaderRow, column: 1 }, to: { row: Math.max(detHeaderRow, dRowIdx - 1), column: 16 } };
  configureSheetPrint(wsDet, detHeaderRow);
  autoFitColumns(wsDet, 11, 44, detHeaderRow);

  // 3. Aba Ranking Por Embarcação
  const wsBoats = wb.addWorksheet(sheetNames?.barcos || 'Por Embarcacao');
  addBannerTitle(wsBoats, 9, 'RANKING DE ABASTECIMENTO POR EMBARCAÇÃO', periodSub);
  const bHeaderRow = 4;
  const bh = wsBoats.getRow(bHeaderRow);
  ['Embarcação', 'Qtd Abastec.', 'Volume (L)', '% Volume', 'Pago Direto (R$)', 'Faturado Admin (R$)', 'Pendente (R$)', 'Valor Total (R$)', 'Ticket Médio (R$)'].forEach((h, i) => {
    bh.getCell(i + 1).value = h;
  });
  styleTableHeader(bh, 9);

  const boatAgg = new Map<string, { qtd: number; litros: number; pago: number; fat: number; pend: number }>();
  for (const it of items) {
    const key = it.embarcacaoNome || 'Venda Avulsa';
    const cur = boatAgg.get(key) || { qtd: 0, litros: 0, pago: 0, fat: 0, pend: 0 };
    cur.qtd++;
    cur.litros = roundFuel2(cur.litros + it.litros);
    if (!it.isPagoOuFaturado) cur.pend = roundFuel2(cur.pend + it.valor);
    else if (it.formaPagamentoGrupo === 'faturado') cur.fat = roundFuel2(cur.fat + it.valor);
    else cur.pago = roundFuel2(cur.pago + it.valor);
    boatAgg.set(key, cur);
  }
  const boatList = Array.from(boatAgg.entries()).sort((a, b) => (b[1].pago + b[1].fat + b[1].pend) - (a[1].pago + a[1].fat + a[1].pend));
  const bStart = 5;
  let bRowIdx = bStart;
  const bTotRowNum = bStart + boatList.length;
  boatList.forEach(([nome, st], idx) => {
    const r = wsBoats.getRow(bRowIdx++);
    r.getCell(1).value = nome;
    r.getCell(2).value = st.qtd;
    r.getCell(3).value = st.litros;
    r.getCell(4).value = boatList.length > 0 ? { formula: `IFERROR(C${r.number}/$C$${bTotRowNum}, 0)` } : 0;
    r.getCell(5).value = st.pago;
    r.getCell(6).value = st.fat;
    r.getCell(7).value = st.pend;
    r.getCell(8).value = { formula: `E${r.number}+F${r.number}+G${r.number}` };
    r.getCell(9).value = { formula: `IFERROR(H${r.number}/B${r.number}, 0)` };
    styleDataRow(r, 9, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    r.getCell(2).numFmt = NUM_FORMATS.integer;
    r.getCell(3).numFmt = NUM_FORMATS.liters;
    r.getCell(4).numFmt = NUM_FORMATS.percent;
    [5, 6, 7, 8, 9].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
  });
  if (boatList.length > 0) {
    const last = bRowIdx - 1;
    const totB = wsBoats.getRow(bRowIdx);
    totB.getCell(1).value = 'TOTAL';
    totB.getCell(2).value = { formula: `SUM(B${bStart}:B${last})` };
    totB.getCell(3).value = { formula: `SUM(C${bStart}:C${last})` };
    totB.getCell(4).value = { formula: `SUM(D${bStart}:D${last})` };
    totB.getCell(5).value = { formula: `SUM(E${bStart}:E${last})` };
    totB.getCell(6).value = { formula: `SUM(F${bStart}:F${last})` };
    totB.getCell(7).value = { formula: `SUM(G${bStart}:G${last})` };
    totB.getCell(8).value = { formula: `SUM(H${bStart}:H${last})` };
    totB.getCell(9).value = { formula: `IFERROR(H${bRowIdx}/B${bRowIdx}, 0)` };
    styleTotalRow(totB, 9, ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    totB.getCell(2).numFmt = NUM_FORMATS.integer;
    totB.getCell(3).numFmt = NUM_FORMATS.liters;
    totB.getCell(4).numFmt = NUM_FORMATS.percent;
    [5, 6, 7, 8, 9].forEach(c => { totB.getCell(c).numFmt = NUM_FORMATS.currency; });

    wsBoats.addConditionalFormatting({
      ref: `H${bStart}:H${last}`,
      rules: [
        {
          type: 'colorScale',
          priority: 1,
          cfvo: [{ type: 'min' }, { type: 'max' }],
          color: [{ argb: 'FFEFF6FF' }, { argb: 'FF93C5FD' }],
        } as any,
      ],
    });
    wsBoats.addConditionalFormatting({
      ref: `C${bStart}:C${last}`,
      rules: [
        {
          type: 'colorScale',
          priority: 2,
          cfvo: [{ type: 'min' }, { type: 'max' }],
          color: [{ argb: 'FFECFDF5' }, { argb: 'FF6EE7B7' }],
        } as any,
      ],
    });
    wsBoats.addConditionalFormatting({
      ref: `G${bStart}:G${last}`,
      rules: [
        {
          type: 'cellIs',
          operator: 'greaterThan',
          formulae: [0],
          priority: 3,
          style: {
            fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.amberBg } },
            font: { color: { argb: COLORS.amberFont }, bold: true },
          },
        },
      ],
    });
  }
  wsBoats.autoFilter = { from: { row: bHeaderRow, column: 1 }, to: { row: Math.max(bHeaderRow, bRowIdx - 1), column: 9 } };
  configureSheetPrint(wsBoats, bHeaderRow);
  autoFitColumns(wsBoats, 13, 36, bHeaderRow);

  // 4. Aba Fluxo Diário Financeiro
  const wsDaily = wb.addWorksheet(sheetNames?.diario || 'Fluxo Diario Vendas');
  addBannerTitle(wsDaily, 10, 'FLUXO DIÁRIO DE ABASTECIMENTOS POR FORMA DE PAGAMENTO', periodSub);
  const dyHeaderRow = 4;
  const dyh = wsDaily.getRow(dyHeaderRow);
  ['Mês', 'Data', 'Qtd', 'Volume (L)', 'PIX (R$)', 'Dinheiro (R$)', 'Débito (R$)', 'Crédito (R$)', 'Faturado Admin (R$)', 'Pendente (R$)'].forEach((h, i) => {
    dyh.getCell(i + 1).value = h;
  });
  dyh.getCell(11).value = 'Total Dia (R$)';
  styleTableHeader(dyh, 11);

  const dayFinMap = new Map<string, { qtd: number; litros: number; pix: number; din: number; deb: number; cred: number; fat: number; pend: number }>();
  for (const it of items) {
    const cur = dayFinMap.get(it.dataYmd) || { qtd: 0, litros: 0, pix: 0, din: 0, deb: 0, cred: 0, fat: 0, pend: 0 };
    cur.qtd++;
    cur.litros = roundFuel2(cur.litros + it.litros);
    if (!it.isPagoOuFaturado) cur.pend = roundFuel2(cur.pend + it.valor);
    else if (it.formaPagamentoGrupo === 'pix') cur.pix = roundFuel2(cur.pix + it.valor);
    else if (it.formaPagamentoGrupo === 'dinheiro') cur.din = roundFuel2(cur.din + it.valor);
    else if (it.formaPagamentoGrupo === 'cartao_debito') cur.deb = roundFuel2(cur.deb + it.valor);
    else if (it.formaPagamentoGrupo === 'cartao_credito') cur.cred = roundFuel2(cur.cred + it.valor);
    else if (it.formaPagamentoGrupo === 'faturado') cur.fat = roundFuel2(cur.fat + it.valor);
    dayFinMap.set(it.dataYmd, cur);
  }
  const dyStart = 5;
  let dyRowIdx = dyStart;
  const dyEntries = Array.from(dayFinMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  dyEntries.forEach(([ymd, st], idx) => {
    const r = wsDaily.getRow(dyRowIdx++);
    r.getCell(1).value = ymd.slice(0, 7);
    r.getCell(2).value = formatDateBR(ymd);
    r.getCell(3).value = st.qtd;
    r.getCell(4).value = st.litros;
    r.getCell(5).value = st.pix;
    r.getCell(6).value = st.din;
    r.getCell(7).value = st.deb;
    r.getCell(8).value = st.cred;
    r.getCell(9).value = st.fat;
    r.getCell(10).value = st.pend;
    r.getCell(11).value = { formula: `SUM(E${r.number}:J${r.number})` };
    styleDataRow(r, 11, idx % 2 === 1, ['center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    r.getCell(3).numFmt = NUM_FORMATS.integer;
    r.getCell(4).numFmt = NUM_FORMATS.liters;
    [5, 6, 7, 8, 9, 10, 11].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
  });
  if (dyEntries.length > 0) {
    const last = dyRowIdx - 1;
    const totDy = wsDaily.getRow(dyRowIdx);
    totDy.getCell(1).value = 'TOTAL';
    totDy.getCell(2).value = `${dyEntries.length} dias`;
    for (let c = 3; c <= 11; c++) {
      const col = colLetter(c);
      totDy.getCell(c).value = { formula: `SUM(${col}${dyStart}:${col}${last})` };
    }
    styleTotalRow(totDy, 11, ['center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right']);
    totDy.getCell(3).numFmt = NUM_FORMATS.integer;
    totDy.getCell(4).numFmt = NUM_FORMATS.liters;
    [5, 6, 7, 8, 9, 10, 11].forEach(c => { totDy.getCell(c).numFmt = NUM_FORMATS.currency; });
  }
  wsDaily.autoFilter = { from: { row: dyHeaderRow, column: 1 }, to: { row: Math.max(dyHeaderRow, dyRowIdx - 1), column: 11 } };
  configureSheetPrint(wsDaily, dyHeaderRow);
  autoFitColumns(wsDaily, 12, 26, dyHeaderRow);

  // 5. Aba Pendências para Conferência
  const pendItems = items.filter(x => !x.isPagoOuFaturado);
  const wsPend = wb.addWorksheet(sheetNames?.pendencias || 'Conferencia Pendencias');
  addBannerTitle(wsPend, 10, 'PENDÊNCIAS DE COBRANÇA & CONFERÊNCIA (ABASTECIMENTOS EM ABERTO)', periodSub);
  const pHeaderRow = 4;
  const ph = wsPend.getRow(pHeaderRow);
  ['Mês', 'Data', 'Origem', 'Embarcação', 'Cotista / Cliente', 'Litros (L)', 'Valor Estimado/Total (R$)', 'Origem Valor', 'Status Atual', 'Operador / Descrição'].forEach((h, i) => {
    ph.getCell(i + 1).value = h;
  });
  styleTableHeader(ph, 10);

  const pStart = 5;
  let pRowIdx = pStart;
  pendItems.forEach((it, idx) => {
    const r = wsPend.getRow(pRowIdx++);
    r.getCell(1).value = it.mes;
    r.getCell(2).value = it.dataBR;
    r.getCell(3).value = it.origem;
    r.getCell(4).value = it.embarcacaoNome;
    r.getCell(5).value = it.clienteNome;
    r.getCell(6).value = it.litros;
    r.getCell(7).value = it.valor;
    r.getCell(8).value = it.origemValor;
    r.getCell(9).value = it.statusLabel;
    r.getCell(10).value = `${it.operador} • ${it.descricao}`;
    styleDataRow(r, 10, idx % 2 === 1, ['center', 'center', 'center', 'left', 'left', 'right', 'right', 'center', 'center', 'left'], [10]);
    r.getCell(6).numFmt = NUM_FORMATS.liters;
    r.getCell(7).numFmt = NUM_FORMATS.currency;
  });
  if (pendItems.length > 0) {
    const last = pRowIdx - 1;
    const totP = wsPend.getRow(pRowIdx);
    totP.getCell(1).value = 'TOTAL';
    totP.getCell(4).value = `${pendItems.length} pendências`;
    totP.getCell(6).value = { formula: `SUM(F${pStart}:F${last})` };
    totP.getCell(7).value = { formula: `SUM(G${pStart}:G${last})` };
    styleTotalRow(totP, 10, ['center', 'center', 'center', 'left', 'left', 'right', 'right', 'center', 'center', 'left']);
    totP.getCell(6).numFmt = NUM_FORMATS.liters;
    totP.getCell(7).numFmt = NUM_FORMATS.currency;

    addTextConditionalRule(wsPend, `I${pStart}:I${last}`, 'Vencido', COLORS.redBg, COLORS.redFont, 1);
    addTextConditionalRule(wsPend, `I${pStart}:I${last}`, 'Sem Cobrança', COLORS.amberBg, COLORS.amberFont, 2);
    addTextConditionalRule(wsPend, `I${pStart}:I${last}`, 'Pendente', COLORS.amberBg, COLORS.amberFont, 3);
    addTextConditionalRule(wsPend, `I${pStart}:I${last}`, 'Aguard', COLORS.blueBg, COLORS.blueFont, 4);
  }
  wsPend.autoFilter = { from: { row: pHeaderRow, column: 1 }, to: { row: Math.max(pHeaderRow, pRowIdx - 1), column: 10 } };
  configureSheetPrint(wsPend, pHeaderRow);
  autoFitColumns(wsPend, 12, 46, pHeaderRow);
}

// ─── APIs Públicas de Geração de Buffers Excel ──────────────────────────────

export async function buildTanksExcelBuffer(filters: TanksExcelFilters = {}): Promise<Buffer> {
  const confStart = filters.dataInicio || (filters.desdeIso ? getBrasiliaDateYMD(filters.desdeIso) : undefined);
  const confEnd = filters.dataFim || (filters.ateIso ? getBrasiliaDateYMD(filters.ateIso) : undefined);
  // Janela com +-1 dia para cruzar corretamente com transações/reservas financeiras
  const shiftYmd = (ymd: string, delta: number) => {
    const d = new Date(`${ymd}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return ymd;
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  const [inventory, rawHistory, conferences, refuelRes] = await Promise.all([
    getFuelInventoryFromDb(),
    getFuelHistoryFromDb({
      dataInicio: filters.dataInicio,
      dataFim: filters.dataFim,
      desdeIso: filters.desdeIso,
      ateIso: filters.ateIso,
      tipo: filters.tipo,
      limit: 50000,
    }),
    listFuelDailyConferences(confStart, confEnd),
    fetchRefuelingsFromDb({
      dataInicio: confStart ? shiftYmd(confStart, -1) : undefined,
      dataFim: confEnd ? shiftYmd(confEnd, 1) : undefined,
    }),
  ]);

  const baseMovements = normalizeFuelMovements(rawHistory, { busca: filters.busca, tipo: filters.tipo });
  const movements = enrichMovementsWithFinancials(baseMovements, refuelRes.items);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Marina Velho Chico ERP';
  wb.created = new Date();

  appendTanksSheetsToWorkbook(wb, inventory, movements, conferences, filters, {
    resumo: 'Resumo Executivo',
    movs: 'Movimentacoes',
    compras: 'Entradas de Estoque',
    fluxo: 'Fluxo Diario',
    auditoria: 'Auditoria Conferencias',
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildRefuelingsExcelBuffer(filters: RefuelingsExcelFilters = {}): Promise<{
  buffer: Buffer;
  summary: {
    totalRegistros: number;
    totalLitros: number;
    totalValor: number;
    totalRecebidoDireto: number;
    totalFaturado: number;
    totalPendente: number;
  };
}> {
  const { items } = await fetchRefuelingsFromDb(filters);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Marina Velho Chico ERP';
  wb.created = new Date();

  appendRefuelingsSheetsToWorkbook(wb, items, filters);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  const totalLitros = roundFuel2(items.reduce((s, x) => s + x.litros, 0));
  const totalValor = roundFuel2(items.reduce((s, x) => s + x.valor, 0));
  const totalRecebidoDireto = roundFuel2(items.filter(x => x.isPagoOuFaturado && x.formaPagamentoGrupo !== 'faturado').reduce((s, x) => s + x.valor, 0));
  const totalFaturado = roundFuel2(items.filter(x => x.formaPagamentoGrupo === 'faturado').reduce((s, x) => s + x.valor, 0));
  const totalPendente = roundFuel2(items.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));

  return {
    buffer: Buffer.from(arrayBuffer),
    summary: {
      totalRegistros: items.length,
      totalLitros,
      totalValor,
      totalRecebidoDireto,
      totalFaturado,
      totalPendente,
    },
  };
}

export async function buildConsolidatedFuelExcelBuffer(filters: ConsolidatedFuelExcelFilters = {}): Promise<{
  buffer: Buffer;
  stats: any;
}> {
  const confStart = filters.dataInicio || (filters.desdeIso ? getBrasiliaDateYMD(filters.desdeIso) : undefined);
  const confEnd = filters.dataFim || (filters.ateIso ? getBrasiliaDateYMD(filters.ateIso) : undefined);
  const [inventory, rawHistory, conferences, refuelRes] = await Promise.all([
    getFuelInventoryFromDb(),
    getFuelHistoryFromDb({
      dataInicio: filters.dataInicio,
      dataFim: filters.dataFim,
      desdeIso: filters.desdeIso,
      ateIso: filters.ateIso,
      limit: 50000,
    }),
    listFuelDailyConferences(confStart, confEnd),
    fetchRefuelingsFromDb({
      dataInicio: filters.dataInicio,
      dataFim: filters.dataFim,
      desdeIso: filters.desdeIso,
      ateIso: filters.ateIso,
      rotuloPeriodo: filters.rotuloPeriodo,
      incluirGemp: filters.incluirGemp,
    }),
  ]);

  const baseMovements = normalizeFuelMovements(rawHistory);
  const items = refuelRes.items;
  const movements = enrichMovementsWithFinancials(baseMovements, items);
  const periodSub = getPeriodSubtitle(filters.dataInicio, filters.dataFim, filters.rotuloPeriodo, filters.desdeIso, filters.ateIso);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Marina Velho Chico ERP';
  wb.created = new Date();

  // Painel Executivo Consolidado (1ª Aba)
  const wsPainel = wb.addWorksheet('Painel Executivo');
  let rowIdx = addBannerTitle(wsPainel, 6, 'RELATÓRIO EXECUTIVO CONSOLIDADO — TANQUES, ENTRADAS & ABASTECIMENTOS', periodSub);

  const capGalao = Number(inventory?.galoesCapacidadeLitros || 20);
  const tanqueLitros = Number(inventory?.tanquePrincipalLitros ?? 0);
  const galoesCheios = Number(inventory?.galoesPierQuantidade ?? 0);
  const galaoParcial = Number(inventory?.galaoParcialLitros ?? 0);
  const pierTotal = roundFuel2(galoesCheios * capGalao + galaoParcial);
  const estoqueGlobal = roundFuel2(tanqueLitros + pierTotal);

  const totalComprasLitros = roundFuel2(movements.filter(m => m.tipoRaw.startsWith('compra')).reduce((s, m) => s + m.litros, 0));
  const totalTransf = roundFuel2(movements.filter(m => m.tipoRaw === 'transferencia_tanque_pier').reduce((s, m) => s + m.litros, 0));
  const totalBaixasEst = roundFuel2(movements.filter(m => m.tipoRaw === 'abastecimento_embarcacao').reduce((s, m) => s + m.litros, 0));
  const totalValorBrutoBaixas = roundFuel2(movements.filter(m => m.tipoRaw === 'abastecimento_embarcacao').reduce((s, m) => s + m.valorBruto, 0));

  const totalLitrosVendidos = roundFuel2(items.reduce((s, x) => s + x.litros, 0));
  const totalValorVendas = roundFuel2(items.reduce((s, x) => s + x.valor, 0));
  const totalPagoDireto = roundFuel2(items.filter(x => x.isPagoOuFaturado && x.formaPagamentoGrupo !== 'faturado').reduce((s, x) => s + x.valor, 0));
  const totalFaturado = roundFuel2(items.filter(x => x.formaPagamentoGrupo === 'faturado').reduce((s, x) => s + x.valor, 0));
  const totalPendente = roundFuel2(items.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));

  rowIdx = addSectionHeader(wsPainel, rowIdx, 6, '1. VISÃO GERAL — ESTOQUE FÍSICO E MOVIMENTAÇÕES');
  const h1 = wsPainel.getRow(rowIdx++);
  ['Indicador de Estoque / Tanques', 'Volume (L)', 'Detalhe / Unidade', 'Valor Bruto (R$)', 'Status', 'Observação'].forEach((h, i) => { h1.getCell(i + 1).value = h; });
  styleTableHeader(h1, 6);

  const estRows: Array<[string, number, string, number | string, string, string]> = [
    ['Tanque Principal Atual', tanqueLitros, `Capacidade ${inventory?.tanqueCapacidadeMaxima || 1000}L`, '-', tanqueLitros <= Number(inventory?.alertaMinimoTanque || 200) ? 'Crítico' : 'OK', `Alerta mínimo: ${inventory?.alertaMinimoTanque || 200}L`],
    ['Galões no Píer Atual', pierTotal, `${galoesCheios} cheios + ${galaoParcial}L parcial`, '-', 'OK', `Galão padrão ${capGalao}L`],
    ['Estoque Global Disponível', estoqueGlobal, `Atualizado em ${inventory?.ultimaAtualizacao || '-'}`, '-', 'OK', 'Soma física Tanque + Píer'],
    ['Entradas / Abastecimentos do Tanque', totalComprasLitros, `${movements.filter(m => m.tipoRaw.startsWith('compra')).length} entrada(s)`, '-', 'Entrada', 'Entradas registradas no tanque principal'],
    ['Transferências Tanque → Píer', totalTransf, `${movements.filter(m => m.tipoRaw === 'transferencia_tanque_pier').length} transferência(s)`, '-', 'Transferência', 'Enchimento de galões'],
    ['Baixas de Estoque por Abastecimento', totalBaixasEst, `${movements.filter(m => m.tipoRaw === 'abastecimento_embarcacao').length} baixa(s)`, totalValorBrutoBaixas, 'Saída', 'Valor bruto vinculado ao financeiro'],
  ];
  estRows.forEach((d, idx) => {
    const r = wsPainel.getRow(rowIdx++);
    d.forEach((v, c) => { r.getCell(c + 1).value = v; });
    styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'center', 'right', 'center', 'left']);
    r.getCell(2).numFmt = NUM_FORMATS.liters;
    if (typeof d[3] === 'number') r.getCell(4).numFmt = NUM_FORMATS.currency;
  });

  rowIdx += 1;
  rowIdx = addSectionHeader(wsPainel, rowIdx, 6, '2. VISÃO FINANCEIRA — ABASTECIMENTOS E FORMAS DE PAGAMENTO');
  const h2 = wsPainel.getRow(rowIdx++);
  ['Categoria Financeira / Forma de Pagamento', 'Qtd', 'Volume (L)', 'Pago / Lançado (R$)', 'Pendente (R$)', 'Total (R$)'].forEach((h, i) => { h2.getCell(i + 1).value = h; });
  styleTableHeader(h2, 6);

  const finGroups: Array<{ label: string; sub: NormalizedRefueling[] }> = [
    { label: 'PIX (Digital)', sub: items.filter(x => x.formaPagamentoGrupo === 'pix') },
    { label: 'Dinheiro (Caixa Físico)', sub: items.filter(x => x.formaPagamentoGrupo === 'dinheiro') },
    { label: 'Cartão de Débito', sub: items.filter(x => x.formaPagamentoGrupo === 'cartao_debito') },
    { label: 'Cartão de Crédito', sub: items.filter(x => x.formaPagamentoGrupo === 'cartao_credito') },
    { label: 'Faturado / Administradora', sub: items.filter(x => x.formaPagamentoGrupo === 'faturado') },
    { label: 'Sem Cobrança / A Definir (Reservas)', sub: items.filter(x => x.formaPagamentoGrupo === 'sem_cobranca') },
  ];

  const finStart = rowIdx;
  finGroups.forEach((g, idx) => {
    const r = wsPainel.getRow(rowIdx++);
    r.getCell(1).value = g.label;
    r.getCell(2).value = g.sub.length;
    r.getCell(3).value = roundFuel2(g.sub.reduce((s, x) => s + x.litros, 0));
    r.getCell(4).value = roundFuel2(g.sub.filter(x => x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));
    r.getCell(5).value = roundFuel2(g.sub.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0));
    r.getCell(6).value = { formula: `D${r.number}+E${r.number}` };
    styleDataRow(r, 6, idx % 2 === 1, ['left', 'right', 'right', 'right', 'right', 'right']);
    r.getCell(2).numFmt = NUM_FORMATS.integer;
    r.getCell(3).numFmt = NUM_FORMATS.liters;
    [4, 5, 6].forEach(c => { r.getCell(c).numFmt = NUM_FORMATS.currency; });
  });
  const finTot = wsPainel.getRow(rowIdx++);
  finTot.getCell(1).value = 'TOTAL FINANCEIRO DE ABASTECIMENTOS';
  finTot.getCell(2).value = { formula: `SUM(B${finStart}:B${rowIdx - 2})` };
  finTot.getCell(3).value = { formula: `SUM(C${finStart}:C${rowIdx - 2})` };
  finTot.getCell(4).value = { formula: `SUM(D${finStart}:D${rowIdx - 2})` };
  finTot.getCell(5).value = { formula: `SUM(E${finStart}:E${rowIdx - 2})` };
  finTot.getCell(6).value = { formula: `SUM(F${finStart}:F${rowIdx - 2})` };
  styleTotalRow(finTot, 6, ['left', 'right', 'right', 'right', 'right', 'right']);
  finTot.getCell(2).numFmt = NUM_FORMATS.integer;
  finTot.getCell(3).numFmt = NUM_FORMATS.liters;
  [4, 5, 6].forEach(c => { finTot.getCell(c).numFmt = NUM_FORMATS.currency; });

  configureSheetPrint(wsPainel, 4);
  autoFitColumns(wsPainel, 15, 48, 4);

  // Anexar abas detalhadas de Tanques e Abastecimentos
  appendTanksSheetsToWorkbook(wb, inventory, movements, conferences, filters, {
    resumo: 'Resumo Tanques',
    movs: 'Movimentacoes Estoque',
    compras: 'Entradas de Estoque',
    fluxo: 'Fluxo Diario Estoque',
    auditoria: 'Auditoria Conferencias',
  });

  appendRefuelingsSheetsToWorkbook(wb, items, filters, movements, {
    resumo: 'Resumo Financeiro',
    detalhado: 'Abastecimentos Detalhado',
    barcos: 'Por Embarcacao',
    diario: 'Fluxo Diario Vendas',
    pendencias: 'Pendencias Conferencia',
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    stats: {
      estoque: { tanqueLitros, galoesCheios, galaoParcial, pierTotal, estoqueGlobal },
      movimentacoes: {
        totalRegistros: movements.length,
        totalComprasLitros,
        totalTransf,
        totalBaixasEst,
        totalValorBrutoBaixas,
      },
      abastecimentos: {
        totalRegistros: items.length,
        totalLitrosVendidos,
        totalValorVendas,
        totalPagoDireto,
        totalFaturado,
        totalPendente,
        porFormaPagamento: finGroups.map(g => ({
          forma: g.label,
          qtd: g.sub.length,
          litros: roundFuel2(g.sub.reduce((s, x) => s + x.litros, 0)),
          valorPago: roundFuel2(g.sub.filter(x => x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0)),
          valorPendente: roundFuel2(g.sub.filter(x => !x.isPagoOuFaturado).reduce((s, x) => s + x.valor, 0)),
          valorTotal: roundFuel2(g.sub.reduce((s, x) => s + x.valor, 0)),
        })),
      },
    },
  };
}
