import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface RepasseItemDetail {
  id: string;
  empresa?: string;
  categoria?: string;
  descricao?: string;
  planoContasDescricao?: string | null;
  clienteNome?: string;
  embarcacaoNome?: string | null;
  contaBancariaNome?: string | null;
  dataPagamento?: string;
  metodoPagamento?: string;
  asaasPaymentId?: string | null;
  asaasPaymentUrl?: string | null;
  asaasBatchId?: string | null;
  comprovante?: string | null;
  valorBruto: number;
  taxaGateway: number;
  valorLiquido: number;
}

export interface RepasseLoteRecord {
  id: string;
  destinoId: string;
  destinoNome: string;
  instituicao: string;
  chavePix: string;
  contaBancariaId?: string | null;
  dataRepasse: string;
  valorBruto: number;
  valorTaxas: number;
  valorLiquido: number;
  valorTransferido: number;
  tipoValorTransferido?: string;
  quantidadeItens: number;
  comprovanteUrl?: string | null;
  comprovanteNome?: string | null;
  observacao?: string | null;
  operador?: string | null;
  status?: string;
  destinoTipoCobranca?: string;
  destinoTagCurta?: string;
  itens?: RepasseItemDetail[];
}

export interface RepasseInstituicaoResumo {
  destinoId: string;
  destinoNome: string;
  instituicao: string;
  chavePix: string;
  qtdLotes: number;
  qtdItens: number;
  valorBruto: number;
  valorTaxas: number;
  valorLiquido: number;
  valorTransferido: number;
}

export interface RepasseResumoGeral {
  qtdLotes: number;
  qtdItens: number;
  valorBruto: number;
  valorTaxas: number;
  valorLiquido: number;
  valorTransferido: number;
}

function fmtMoney(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtDateBR(ymd?: string | null): string {
  if (!ymd) return '-';
  const clean = String(ymd).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getAfterTableY(doc: jsPDF, fallbackY: number): number {
  const last = (doc as any).lastAutoTable;
  return last && typeof last.finalY === 'number' ? last.finalY + 7 : fallbackY;
}

function resolveAbsoluteUrl(url: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${url.startsWith('/') ? '' : '/'}${url}`;
  }
  return url;
}

function isImageUrl(url?: string | null, name?: string | null): boolean {
  const target = `${url || ''} ${name || ''}`.toLowerCase();
  if (/\.pdf(\?|$)/i.test(url || '') || /\.pdf$/i.test(name || '')) return false;
  return /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(target) || target.startsWith('data:image/');
}

async function fetchImageAsPngDataUrl(url: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const abs = resolveAbsoluteUrl(url);
    const res = await fetch(abs, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;

    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width || 800;
      canvas.height = img.naturalHeight || img.height || 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.88),
        width: canvas.width,
        height: canvas.height,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

function tipoValorLabel(tipo?: string): string {
  if (tipo === 'bruto') return 'Bruto';
  if (tipo === 'custom') return 'Personalizado';
  return 'Líquido';
}

export async function generateRepasseFinanceiroPDF(params: {
  lotes: RepasseLoteRecord[];
  resumoPorInstituicao: RepasseInstituicaoResumo[];
  resumoGeral: RepasseResumoGeral;
  periodoLabel: string;
  operadorNome?: string;
  titulo?: string;
  filename?: string;
}): Promise<void> {
  const {
    lotes,
    resumoPorInstituicao,
    resumoGeral,
    periodoLabel,
    operadorNome = 'Financeiro',
    titulo = 'Relatório de Repasses Asaas',
    filename,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;

  // Header Banner
  doc.setFillColor(43, 17, 32); // mx-ink
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`MEXICANO / VILA NÁUTICA — ${titulo.toUpperCase()}`, margin, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Período: ${periodoLabel}   |   Responsável: ${operadorNome}`, margin, 17.5);
  doc.text(`Emissão: ${new Date().toLocaleString('pt-BR')}`, pageWidth - margin, 17.5, { align: 'right' });

  let y = 32;

  // KPI Strip
  const kpiCards = [
    { label: 'TOTAL BRUTO', value: fmtMoney(resumoGeral.valorBruto) },
    { label: 'TAXAS ASAAS', value: fmtMoney(resumoGeral.valorTaxas) },
    { label: 'TOTAL LÍQUIDO', value: fmtMoney(resumoGeral.valorLiquido) },
    { label: 'TOTAL TRANSFERIDO', value: fmtMoney(resumoGeral.valorTransferido) },
    { label: 'LOTES / TÍTULOS', value: `${resumoGeral.qtdLotes} / ${resumoGeral.qtdItens}` },
  ];

  const cardGap = 2.5;
  const usableWidth = pageWidth - margin * 2;
  const cardWidth = (usableWidth - cardGap * (kpiCards.length - 1)) / kpiCards.length;

  kpiCards.forEach((kpi, idx) => {
    const x = margin + idx * (cardWidth + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardWidth, 14, 1.5, 1.5, 'FD');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(kpi.label, x + 2.5, y + 4.8);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(kpi.value, x + 2.5, y + 10.8);
  });

  y += 20;

  // Section 1: Resumo por Instituição / Conta Destino
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. Resumo Consolidado por Instituição / Conta Destino', margin, y);
  y += 3;

  const resumoBody = resumoPorInstituicao.map((r) => [
    r.instituicao,
    r.destinoNome,
    r.chavePix,
    String(r.qtdLotes),
    String(r.qtdItens),
    fmtMoney(r.valorBruto),
    fmtMoney(r.valorTaxas),
    fmtMoney(r.valorLiquido),
    fmtMoney(r.valorTransferido),
  ]);

  resumoBody.push([
    'TOTAL GERAL',
    '',
    '',
    String(resumoGeral.qtdLotes),
    String(resumoGeral.qtdItens),
    fmtMoney(resumoGeral.valorBruto),
    fmtMoney(resumoGeral.valorTaxas),
    fmtMoney(resumoGeral.valorLiquido),
    fmtMoney(resumoGeral.valorTransferido),
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Instituição', 'Tipo de Cobrança', 'Chave PIX', 'Lotes', 'Itens', 'Bruto', 'Taxas', 'Líquido', 'Transferido']],
    body: resumoBody,
    theme: 'grid',
    styles: { fontSize: 7.2, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [43, 17, 32], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      2: { cellWidth: 38, fontSize: 6.2 },
      3: { halign: 'center', cellWidth: 11 },
      4: { halign: 'center', cellWidth: 11 },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.row.index === resumoBody.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [241, 245, 249];
      }
    },
  });

  y = getAfterTableY(doc, y + 30);

  // Section 2: Detalhamento por Transferência (Lote)
  if (y > pageHeight - 35) {
    doc.addPage();
    y = 15;
  }

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. Detalhamento por Transferência (Lotes & Títulos Recebidos)', margin, y);
  y += 4;

  for (let i = 0; i < lotes.length; i++) {
    const lote = lotes[i];
    if (y > pageHeight - 42) {
      doc.addPage();
      y = 15;
    }

    // Lote header box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    const boxHeight = lote.observacao ? 21 : 16;
    doc.roundedRect(margin, y, usableWidth, boxHeight, 1.5, 1.5, 'FD');

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(
      `#${i + 1}  ${fmtDateBR(lote.dataRepasse)} — ${lote.instituicao} (${lote.destinoNome})`,
      margin + 3,
      y + 5.2
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 100, 60);
    doc.text(
      `Transferido: ${fmtMoney(lote.valorTransferido)} (${tipoValorLabel(lote.tipoValorTransferido)})`,
      pageWidth - margin - 3,
      y + 5.2,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Chave PIX: ${lote.chavePix}   |   Operador: ${lote.operador || '-'}   |   Bruto: ${fmtMoney(lote.valorBruto)}   |   Taxas: ${fmtMoney(lote.valorTaxas)}`,
      margin + 3,
      y + 10.5
    );

    if (lote.comprovanteUrl) {
      const absComp = resolveAbsoluteUrl(lote.comprovanteUrl);
      doc.setTextColor(37, 99, 235);
      doc.textWithLink(
        `Comprovante anexado: ${lote.comprovanteNome || 'Abrir comprovante'}`,
        margin + 3,
        y + 14.5,
        { url: absComp }
      );
    } else {
      doc.setTextColor(180, 83, 9);
      doc.text('Comprovante: Pendente de anexo', margin + 3, y + 14.5);
    }

    if (lote.observacao) {
      doc.setTextColor(71, 85, 105);
      doc.text(`Obs: ${String(lote.observacao).slice(0, 120)}`, margin + 3, y + 19);
    }

    y += boxHeight + 2;

    const itens = Array.isArray(lote.itens) ? lote.itens : [];
    if (itens.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Pagto', 'Cliente', 'Embarcação', 'Categoria / Descrição', 'Cobrança Asaas', 'Bruto', 'Taxa', 'Líquido']],
        body: itens.map((it) => [
          fmtDateBR(it.dataPagamento),
          it.clienteNome || '-',
          it.embarcacaoNome || '-',
          `${it.categoria || ''}${it.descricao ? ` — ${it.descricao}` : ''}`.slice(0, 75),
          it.asaasPaymentId || '-',
          fmtMoney(it.valorBruto),
          fmtMoney(it.taxaGateway),
          fmtMoney(it.valorLiquido),
        ]),
        theme: 'striped',
        styles: { fontSize: 6.8, cellPadding: 1.6, overflow: 'linebreak' },
        headStyles: { fillColor: [71, 85, 105], textColor: 255, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 17 },
          2: { cellWidth: 22 },
          4: { cellWidth: 28, fontSize: 6 },
          5: { halign: 'right', cellWidth: 18 },
          6: { halign: 'right', cellWidth: 14 },
          7: { halign: 'right', cellWidth: 18, fontStyle: 'bold' },
        },
      });
      y = getAfterTableY(doc, y + 15);
    } else {
      y += 3;
    }
  }

  // Section 3: Anexo de Comprovantes
  const lotesComComprovante = lotes.filter((l) => Boolean(l.comprovanteUrl));
  if (lotesComComprovante.length > 0) {
    doc.addPage();
    let ay = 16;
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('3. Anexo de Comprovantes das Transferências PIX', margin, ay);
    ay += 6;

    for (let i = 0; i < lotesComComprovante.length; i++) {
      const lote = lotesComComprovante[i];
      const absUrl = resolveAbsoluteUrl(lote.comprovanteUrl!);

      if (i > 0 && ay > pageHeight - 105) {
        doc.addPage();
        ay = 16;
      }

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, ay, usableWidth, 14, 1.5, 1.5, 'FD');

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(
        `Comprovante — ${fmtDateBR(lote.dataRepasse)} | ${lote.instituicao} (${lote.destinoNome}) | ${fmtMoney(lote.valorTransferido)}`,
        margin + 3,
        ay + 5.5
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(37, 99, 235);
      doc.textWithLink(`Link direto: ${lote.comprovanteNome || absUrl}`, margin + 3, ay + 10.5, { url: absUrl });

      ay += 17;

      if (isImageUrl(lote.comprovanteUrl, lote.comprovanteNome)) {
        const imgData = await fetchImageAsPngDataUrl(lote.comprovanteUrl!);
        if (imgData) {
          const maxImgW = usableWidth;
          const maxImgH = pageHeight - ay - 16;
          const ratio = imgData.width / imgData.height;
          let drawW = maxImgW;
          let drawH = drawW / ratio;
          if (drawH > maxImgH) {
            drawH = maxImgH;
            drawW = drawH * ratio;
          }
          if (drawH < 30 && ay > 40) {
            doc.addPage();
            ay = 16;
            const retryMaxH = pageHeight - ay - 16;
            drawW = maxImgW;
            drawH = drawW / ratio;
            if (drawH > retryMaxH) {
              drawH = retryMaxH;
              drawW = drawH * ratio;
            }
          }
          const xCentered = margin + (usableWidth - drawW) / 2;
          doc.addImage(imgData.dataUrl, 'JPEG', xCentered, ay, drawW, drawH);
          ay += drawH + 8;
        } else {
          doc.setTextColor(100, 116, 139);
          doc.setFontSize(7.5);
          doc.text('(Visualização da imagem indisponível offline; acesse pelo link direto acima.)', margin + 2, ay + 4);
          ay += 11;
        }
      } else {
        doc.setTextColor(100, 116, 139);
        doc.setFontSize(7.5);
        doc.text('(Comprovante em PDF — clique no link acima para abrir o documento completo.)', margin + 2, ay + 4);
        ay += 11;
      }
    }
  }

  // Page footer on all pages
  const totalPages = doc.getNumberOfPages();
  const generatedAt = new Date().toLocaleString('pt-BR');
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Página ${p} de ${totalPages} • Gerado em ${generatedAt}`,
      pageWidth - margin,
      pageHeight - 6,
      { align: 'right' }
    );
  }

  const outName = filename || `Relatorio_Repasses_Asaas_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(outName);
}

export async function generateSingleLotePDF(lote: RepasseLoteRecord, operadorNome?: string): Promise<void> {
  const resumoInst: RepasseInstituicaoResumo = {
    destinoId: lote.destinoId,
    destinoNome: lote.destinoNome,
    instituicao: lote.instituicao,
    chavePix: lote.chavePix,
    qtdLotes: 1,
    qtdItens: lote.quantidadeItens || lote.itens?.length || 0,
    valorBruto: lote.valorBruto,
    valorTaxas: lote.valorTaxas,
    valorLiquido: lote.valorLiquido,
    valorTransferido: lote.valorTransferido,
  };
  const resumoGeral: RepasseResumoGeral = {
    qtdLotes: 1,
    qtdItens: resumoInst.qtdItens,
    valorBruto: lote.valorBruto,
    valorTaxas: lote.valorTaxas,
    valorLiquido: lote.valorLiquido,
    valorTransferido: lote.valorTransferido,
  };

  await generateRepasseFinanceiroPDF({
    lotes: [lote],
    resumoPorInstituicao: [resumoInst],
    resumoGeral,
    periodoLabel: fmtDateBR(lote.dataRepasse),
    operadorNome: operadorNome || lote.operador || 'Financeiro',
    titulo: `Comprovante de Repasse — ${lote.instituicao}`,
    filename: `Repasse_${lote.instituicao.replace(/\s+/g, '_')}_${lote.dataRepasse}.pdf`,
  });
}

export function exportRepassesExcel(params: {
  lotes: RepasseLoteRecord[];
  resumoPorInstituicao: RepasseInstituicaoResumo[];
  periodoLabel: string;
}): void {
  const { lotes, resumoPorInstituicao, periodoLabel } = params;
  const wb = XLSX.utils.book_new();

  const sheet1Rows = resumoPorInstituicao.map((r) => ({
    Periodo: periodoLabel,
    Instituicao: r.instituicao,
    Tipo_Cobranca: r.destinoNome,
    Chave_PIX: r.chavePix,
    Qtd_Lotes: r.qtdLotes,
    Qtd_Titulos: r.qtdItens,
    Valor_Bruto: r.valorBruto,
    Taxas_Asaas: r.valorTaxas,
    Valor_Liquido: r.valorLiquido,
    Valor_Transferido: r.valorTransferido,
  }));
  const ws1 = XLSX.utils.json_to_sheet(sheet1Rows);
  XLSX.utils.book_append_sheet(wb, ws1, 'Resumo Instituicoes');

  const sheet2Rows = lotes.map((l) => ({
    ID_Lote: l.id,
    Data_Repasse: fmtDateBR(l.dataRepasse),
    Instituicao: l.instituicao,
    Tipo_Cobranca: l.destinoNome,
    Chave_PIX: l.chavePix,
    Qtd_Titulos: l.quantidadeItens,
    Valor_Bruto: l.valorBruto,
    Taxas_Asaas: l.valorTaxas,
    Valor_Liquido: l.valorLiquido,
    Valor_Transferido: l.valorTransferido,
    Tipo_Valor: tipoValorLabel(l.tipoValorTransferido),
    Operador: l.operador || '',
    Observacao: l.observacao || '',
    Comprovante_URL: l.comprovanteUrl ? resolveAbsoluteUrl(l.comprovanteUrl) : '',
  }));
  const ws2 = XLSX.utils.json_to_sheet(sheet2Rows);
  XLSX.utils.book_append_sheet(wb, ws2, 'Transferencias Lotes');

  const sheet3Rows: any[] = [];
  for (const l of lotes) {
    for (const it of l.itens || []) {
      sheet3Rows.push({
        ID_Lote: l.id,
        Data_Repasse: fmtDateBR(l.dataRepasse),
        Instituicao_Destino: l.instituicao,
        Tipo_Destino: l.destinoNome,
        Data_Pagamento: fmtDateBR(it.dataPagamento),
        Cliente: it.clienteNome || '',
        Embarcacao: it.embarcacaoNome || '',
        Categoria: it.categoria || '',
        Descricao: it.descricao || '',
        ID_Cobranca_Asaas: it.asaasPaymentId || '',
        Link_Asaas: it.asaasPaymentUrl || '',
        Valor_Bruto: it.valorBruto,
        Taxa_Asaas: it.taxaGateway,
        Valor_Liquido: it.valorLiquido,
        Comprovante_Transferencia_URL: l.comprovanteUrl ? resolveAbsoluteUrl(l.comprovanteUrl) : '',
      });
    }
  }
  const ws3 = XLSX.utils.json_to_sheet(sheet3Rows);
  XLSX.utils.book_append_sheet(wb, ws3, 'Transacoes Detalhadas');

  XLSX.writeFile(wb, `Repasses_Asaas_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
