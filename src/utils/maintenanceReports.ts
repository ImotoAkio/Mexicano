import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Chamado, Embarcacao, Fornecedor, Manutencao } from '../types';
import { getBoatCode } from './boatUtils';
import {
  BoatConsolidatedDossier,
  BoatMaintenanceSummary,
  extractIsoYmd,
  getRecordRefDateIso,
  MaintenanceKPIs,
  resolveSupplierIdentity,
  SupplierPerformanceItem,
} from './maintenanceAnalytics';

const formatBRL = (val: number | undefined | null): string =>
  (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatDatePtBr = (iso?: string | null): string => {
  if (!iso) return '—';
  const ymd = extractIsoYmd(iso);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
};

const formatDays = (val: number | null | undefined): string =>
  val === null || val === undefined ? '—' : `${val.toFixed(1)}d`;

const formatPct = (val: number | null | undefined): string =>
  val === null || val === undefined ? '—' : `${val.toFixed(1)}%`;

const STATUS_LABELS: Record<string, string> = {
  pendente: 'Pendente',
  em_analise: 'Em Análise',
  os_gerada: 'OS Gerada',
  concluido: 'Concluído',
  rejeitado: 'Rejeitado',
  descartado: 'Descartado',
  aguardando_orcamento: 'Aguard. Orçamento',
  aguardando_aprovacao: 'Aguard. Aprovação',
  aguardando_peca: 'Aguard. Peça',
  em_execucao: 'Em Execução',
  reprovado: 'Reprovado',
};

function labelStatus(status: string): string {
  return STATUS_LABELS[status] || status;
}

function getAfterTableY(doc: jsPDF, fallbackY: number): number {
  const last = (doc as any).lastAutoTable;
  return last && typeof last.finalY === 'number' ? last.finalY + 8 : fallbackY;
}

export function generateMaintenanceExecutivePDF(params: {
  periodLabel: string;
  filterSummary: string;
  kpis: MaintenanceKPIs;
  boatRanking: BoatMaintenanceSummary[];
  suppliers: SupplierPerformanceItem[];
  manutencoes: Manutencao[];
  embarcacoes: Embarcacao[];
  fornecedores: Fornecedor[];
}) {
  const {
    periodLabel,
    filterSummary,
    kpis,
    boatRanking,
    suppliers,
    manutencoes,
    embarcacoes,
    fornecedores,
  } = params;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Header bar
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('RELATÓRIO GERENCIAL — PEÇAS & SERVIÇOS', margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Período: ${periodLabel}  |  Filtros: ${filterSummary || 'Todos'}`, margin, 18);
  doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')}`, pageWidth - margin, 18, { align: 'right' });

  let y = 32;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Indicadores Consolidados & SLA', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Indicador', 'Valor', 'Indicador Operacional / SLA', 'Valor']],
    body: [
      ['Total de O.S. no Período', String(kpis.totalOS), 'SLA Médio — Orçamento (Triagem → Envio)', formatDays(kpis.avgDaysOrcamento)],
      ['O.S. Concluídas / Abertas / Atrasadas', `${kpis.concludedOS} / ${kpis.openOS} / ${kpis.overdueOS}`, 'SLA Médio — Aprovação dos Sócios', formatDays(kpis.avgDaysAprovacao)],
      ['Revisões Periódicas / Achados Extras', `${kpis.revisoesCount} / ${kpis.achadosCount}`, 'SLA Médio — Execução na Oficina', formatDays(kpis.avgDaysExecucao)],
      ['Custo Real (O.S. Concluídas)', formatBRL(kpis.custoRealConcluido), 'SLA Médio — Ciclo Completo', formatDays(kpis.avgDaysTotal)],
      ['Valor Repassado (O.S. Concluídas)', formatBRL(kpis.valorRepassadoConcluido), 'Pontualidade de Entrega (No Prazo)', formatPct(kpis.onTimeRate)],
      ['Margem do Setor', `${formatBRL(kpis.margemConcluida)} (${formatPct(kpis.margemPercentual)})`, 'Taxa de Aprovação / Bloqueio da Frota', `${formatPct(kpis.taxaAprovacao)} | ${kpis.totalBoatDowntimeDays}d`],
      ['Dano Individual / Carteira em Aberto', `${formatBRL(kpis.valorDanoIndividual)} / ${formatBRL(kpis.valorEmAberto)}`, 'Chamados em Triagem Aberta', String(kpis.openChamados)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 68 },
      1: { cellWidth: 60 },
      2: { fontStyle: 'bold', cellWidth: 78 },
      3: { cellWidth: 63 },
    },
  });

  y = getAfterTableY(doc, y + 50);

  if (boatRanking.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('2. Consolidado por Embarcação (Top 20 por Valor Repassado)', margin, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Código', 'Embarcação', 'Horímetro', 'O.S. (Conc./Ab.)', 'Revisões', 'Danos', 'Custo Real', 'Repassado', 'Margem', 'Bloqueio']],
      body: boatRanking.slice(0, 20).map((b) => [
        b.boatCode,
        b.boatName,
        `${b.horasMotor}h`,
        `${b.totalOS} (${b.concludedOS}/${b.openOS})`,
        String(b.revisoesCount),
        String(b.danoCount),
        formatBRL(b.custoReal),
        formatBRL(b.valorRepassado),
        formatBRL(b.margem),
        `${b.downtimeDays}d`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 2 },
    });

    y = getAfterTableY(doc, y + 40);
  }

  if (suppliers.length > 0) {
    if (y > 160) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('3. Desempenho de Fornecedores / Oficinas', margin, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Fornecedor / Oficina', 'Total O.S.', 'Concluídas', 'Abertas (Atraso)', 'Prazo Médio Exec.', 'Pontualidade', 'Custo Real', 'Repassado', 'Margem']],
      body: suppliers.slice(0, 25).map((s) => [
        s.nome,
        String(s.totalOS),
        String(s.concludedOS),
        `${s.openOS} (${s.overdueOpenCount})`,
        formatDays(s.avgExecDays),
        formatPct(s.onTimeRate),
        formatBRL(s.custoReal),
        formatBRL(s.valorRepassado),
        formatBRL(s.margem),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 2 },
    });

    y = getAfterTableY(doc, y + 40);
  }

  if (manutencoes.length > 0) {
    if (y > 155) {
      doc.addPage();
      y = 18;
    }
    const boatMap = new Map(embarcacoes.map(b => [b.id, b]));
    const fornMap = new Map(fornecedores.map(f => [f.id, f]));

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`4. Relação Detalhada de Ordens de Serviço (${manutencoes.length})`, margin, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Código', 'Data Ref.', 'Barco', 'Título / Serviço', 'Oficina / Fornecedor', 'Status', 'Custo Real', 'Repasse']],
      body: manutencoes.slice(0, 120).map((os) => {
        const boat = boatMap.get(os.embarcacaoId);
        const sup = resolveSupplierIdentity(os, fornMap);
        const custo = os.status === 'reprovado' ? 0 : (Number(os.custoReal ?? os.custo ?? 0) || 0);
        const rep = os.status === 'reprovado' || os.modalidadeCobranca === 'garantia_sem_custo'
          ? 0
          : (Number(os.valorRepassado ?? os.orcamento ?? os.custoTotal ?? 0) || 0);
        return [
          os.codigoOS || os.id.slice(0, 8),
          formatDatePtBr(getRecordRefDateIso(os)),
          boat ? getBoatCode(boat) : os.embarcacaoId,
          (os.tituloChamado || os.titulo || 'Serviço').slice(0, 48),
          sup.nome.slice(0, 30),
          labelStatus(os.status),
          formatBRL(custo),
          formatBRL(rep),
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7, cellPadding: 1.8 },
    });
  }

  const blob = doc.output('blob');
  window.open(URL.createObjectURL(blob), '_blank');
}

export function generateBoatDossierPDF(
  dossier: BoatConsolidatedDossier,
  options?: { modoCotista?: boolean }
) {
  const modoCotista = Boolean(options?.modoCotista);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(`DOSSIÊ DE MANUTENÇÃO — ${dossier.boatCode}`, margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${dossier.summary.boatName} • ${dossier.summary.modelo} • Horímetro atual: ${dossier.summary.horasMotor}h`,
    margin,
    17
  );
  doc.text(
    modoCotista ? 'Informativo aos Cotistas (Sem Custos Internos)' : 'Visão Interna Completa (Administração)',
    margin,
    22
  );
  doc.text(`Emissão: ${new Date().toLocaleDateString('pt-BR')}`, pageWidth - margin, 22, { align: 'right' });

  const s = dossier.summary;
  const summaryRows = modoCotista
    ? [
        ['Ordens de Serviço (Total / Concluídas / Abertas)', `${s.totalOS} / ${s.concludedOS} / ${s.openOS}`],
        ['Revisões Periódicas / Chamados em Triagem', `${s.revisoesCount} / ${s.openChamados}`],
        ['Valor Total Repassado nas Manutenções', formatBRL(s.valorRepassado)],
        ['Dias de Indisponibilidade Registrados', `${s.downtimeDays} dias`],
      ]
    : [
        ['Ordens de Serviço (Total / Concluídas / Abertas)', `${s.totalOS} / ${s.concludedOS} / ${s.openOS}`],
        ['Revisões Periódicas / Danos Individuais / Chamados Abertos', `${s.revisoesCount} / ${s.danoCount} / ${s.openChamados}`],
        ['Custo Real Total / Valor Repassado / Margem', `${formatBRL(s.custoReal)} / ${formatBRL(s.valorRepassado)} / ${formatBRL(s.margem)}`],
        ['Dias de Bloqueio Acumulados', `${s.downtimeDays} dias`],
      ];

  autoTable(doc, {
    startY: 32,
    margin: { left: margin, right: margin },
    head: [['Resumo da Embarcação', 'Consolidado']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 100 },
      1: { cellWidth: 82 },
    },
  });

  const startTableY = getAfterTableY(doc, 74);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Histórico Cronológico (${dossier.entries.length} registros)`, margin, startTableY);

  if (modoCotista) {
    // Nunca inclui custoReal, margem ou fornecedor/oficina
    autoTable(doc, {
      startY: startTableY + 3,
      margin: { left: margin, right: margin },
      head: [['Data', 'Código', 'Serviço / Ocorrência', 'Origem', 'Modalidade', 'Status', 'Valor Repassado']],
      body: dossier.entries.map((e) => [
        formatDatePtBr(e.data),
        e.codigo,
        `${e.titulo}${e.osOrigemCodigo ? ` (Ref: ${e.osOrigemCodigo})` : ''}`.slice(0, 44),
        e.origemLabel,
        e.modalidadeLabel,
        labelStatus(e.status),
        e.kind === 'os' ? formatBRL(e.valorRepassado) : '—',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 2 },
    });
  } else {
    autoTable(doc, {
      startY: startTableY + 3,
      margin: { left: margin, right: margin },
      head: [['Data', 'Código', 'Serviço', 'Oficina', 'Status', 'Custo Real', 'Repassado', 'Margem']],
      body: dossier.entries.map((e) => [
        formatDatePtBr(e.data),
        e.codigo,
        `${e.titulo}${e.osOrigemCodigo ? ` (Ref: ${e.osOrigemCodigo})` : ''}`.slice(0, 36),
        e.fornecedorNome.slice(0, 22),
        labelStatus(e.status),
        e.kind === 'os' ? formatBRL(e.custoReal) : '—',
        e.kind === 'os' ? formatBRL(e.valorRepassado) : '—',
        e.kind === 'os' ? formatBRL(e.margem) : '—',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7, cellPadding: 2 },
    });
  }

  const blob = doc.output('blob');
  window.open(URL.createObjectURL(blob), '_blank');
}

export function buildMaintenanceExcelWorkbook(params: {
  manutencoes: Manutencao[];
  chamados: Chamado[];
  boatRanking: BoatMaintenanceSummary[];
  suppliers: SupplierPerformanceItem[];
  embarcacoes: Embarcacao[];
  fornecedores: Fornecedor[];
}): XLSX.WorkBook {
  const { manutencoes, chamados, boatRanking, suppliers, embarcacoes, fornecedores } = params;
  const boatMap = new Map(embarcacoes.map(b => [b.id, b]));
  const fornMap = new Map(fornecedores.map(f => [f.id, f]));

  const osRows = (manutencoes || []).map((os) => {
    const boat = boatMap.get(os.embarcacaoId);
    const sup = resolveSupplierIdentity(os, fornMap);
    const custoReal = os.status === 'reprovado' ? 0 : (Number(os.custoReal ?? os.custo ?? 0) || 0);
    const repasse = os.status === 'reprovado' || os.modalidadeCobranca === 'garantia_sem_custo'
      ? 0
      : (Number(os.valorRepassado ?? os.orcamento ?? os.custoTotal ?? 0) || 0);
    return {
      Codigo_OS: os.codigoOS || os.id,
      Embarcacao: boat ? getBoatCode(boat) : os.embarcacaoId,
      Nome_Embarcacao: boat?.nome || '',
      Titulo: os.tituloChamado || os.titulo || '',
      Origem: os.origemServico || (os.chamadoId ? 'chamado' : 'avulso'),
      Modalidade: os.modalidadeCobranca || 'rateio_cotistas',
      Status: labelStatus(os.status),
      Urgencia: os.urgencia || 'media',
      Fornecedor_Oficina: sup.nome,
      Localizacao: os.localizacao === 'oficina_externa' ? 'Oficina Externa' : 'Marina',
      Data_Referencia: getRecordRefDateIso(os),
      Data_Envio_Orcamento: extractIsoYmd(os.dataEnvioOrcamento),
      Data_Aprovacao: extractIsoYmd(os.dataAprovacao),
      Prazo_Entrega: extractIsoYmd(os.prazoEntrega || os.previsaoTermino),
      Data_Conclusao: extractIsoYmd(os.dataConclusao),
      Custo_Real_BRL: custoReal,
      Valor_Repassado_BRL: repasse,
      Margem_BRL: Number((repasse - custoReal).toFixed(2)),
    };
  });

  const boatRows = (boatRanking || []).map((b) => ({
    Codigo: b.boatCode,
    Embarcacao: b.boatName,
    Modelo: b.modelo,
    Horimetro_Atual: b.horasMotor,
    Total_OS: b.totalOS,
    Concluidas: b.concludedOS,
    Em_Aberto: b.openOS,
    Chamados_Abertos: b.openChamados,
    Revisoes: b.revisoesCount,
    Danos_Individuais: b.danoCount,
    Custo_Real_BRL: b.custoReal,
    Valor_Repassado_BRL: b.valorRepassado,
    Margem_BRL: b.margem,
    Dias_Bloqueio: b.downtimeDays,
    Ultima_Manutencao: b.lastServiceDate || '',
  }));

  const supplierRows = (suppliers || []).map((s) => ({
    Fornecedor_Oficina: s.nome,
    Total_OS: s.totalOS,
    Concluidas: s.concludedOS,
    Em_Aberto: s.openOS,
    Em_Atraso: s.overdueOpenCount,
    Prazo_Medio_Exec_Dias: s.avgExecDays ?? '',
    Pontualidade_Pct: s.onTimeRate ?? '',
    Custo_Real_BRL: s.custoReal,
    Valor_Repassado_BRL: s.valorRepassado,
    Margem_BRL: s.margem,
  }));

  const chamadoRows = (chamados || []).map((c) => {
    const boat = boatMap.get(c.embarcacaoId);
    return {
      Codigo_Chamado: c.codigoChamado || c.id,
      Embarcacao: boat ? getBoatCode(boat) : c.embarcacaoId,
      Titulo: c.titulo,
      Solicitante: c.solicitanteNome,
      Tipo_Solicitante: c.solicitanteTipo,
      Urgencia: c.urgencia,
      Status: labelStatus(c.status),
      Possivel_Dano_Cliente: c.possivelDanoCliente ? 'Sim' : 'Não',
      Data_Abertura: extractIsoYmd(c.dataAbertura || c.createdAt),
      Data_Resolucao: extractIsoYmd(c.dataResolucao),
    };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(osRows.length > 0 ? osRows : [{ Info: 'Sem O.S. no filtro' }]), 'Ordens de Servico');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(boatRows.length > 0 ? boatRows : [{ Info: 'Sem embarcações no filtro' }]), 'Por Embarcacao');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(supplierRows.length > 0 ? supplierRows : [{ Info: 'Sem fornecedores no filtro' }]), 'Fornecedores');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chamadoRows.length > 0 ? chamadoRows : [{ Info: 'Sem chamados no filtro' }]), 'Chamados');
  return wb;
}

export function exportMaintenanceExcel(params: {
  manutencoes: Manutencao[];
  chamados: Chamado[];
  boatRanking: BoatMaintenanceSummary[];
  suppliers: SupplierPerformanceItem[];
  embarcacoes: Embarcacao[];
  fornecedores: Fornecedor[];
  filenamePrefix?: string;
}) {
  const wb = buildMaintenanceExcelWorkbook(params);
  const dateSuffix = new Date().toISOString().split('T')[0];
  const prefix = params.filenamePrefix || 'relatorio_pecas_servicos';
  XLSX.writeFile(wb, `${prefix}_${dateSuffix}.xlsx`);
}
