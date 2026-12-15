export interface FuelReadingInput {
  tanqueLitros: number;
  galoesCheios: number;
  galaoParcialLitros: number;
}

export interface FuelReadingTotals extends FuelReadingInput {
  pierLitros: number;
  totalLitros: number;
}

export interface FuelDayMovement {
  id: string;
  tipo: string;
  litros: number;
  galoes?: number;
  diferencaLitros?: number;
  barcoNome?: string;
  operador?: string;
  dataHora: string;
  dataHoraIso?: string;
  detalhes?: string;
  fornecedor?: string;
  notaFiscal?: string;
  valorTotal?: number;
}

export interface FuelSalesCrossCheckRecord {
  id: string;
  barcoNome: string;
  litros: number;
  origem: 'transacao' | 'reserva';
  operador?: string;
}

export interface FuelSalesCrossCheck {
  totalLitrosFaturados: number;
  qtdRegistros: number;
  registros: FuelSalesCrossCheckRecord[];
}

export type FuelDiagnosisSeverity = 'ok' | 'info' | 'warning' | 'critical';

export interface FuelDiagnosisItem {
  severidade: FuelDiagnosisSeverity;
  codigo: string;
  titulo: string;
  detalhe: string;
}

export type FuelLossLocation =
  | 'nenhum'
  | 'tanque_principal'
  | 'galoes_pier'
  | 'transferencia_nao_registrada'
  | 'ambos';

export type FuelConferenceClassification =
  | 'aguardando_abertura'
  | 'em_aberto'
  | 'ok'
  | 'atencao'
  | 'perda_critica'
  | 'sobra';

export interface DailyFuelReconciliationParams {
  data: string;
  galoesCapacidade?: number;
  precoMedioLitro?: number;
  toleranciaLitros?: number;
  abertura?: FuelReadingInput | null;
  fechamento?: FuelReadingInput | null;
  fechamentoAnterior?: FuelReadingInput | null;
  movements: FuelDayMovement[];
  salesCrossCheck?: FuelSalesCrossCheck | null;
}

export interface DailyFuelReconciliationResult {
  data: string;
  galoesCapacidade: number;
  precoMedioLitro: number;
  toleranciaLitros: number;
  abertura: FuelReadingTotals | null;
  fechamentoAnterior: FuelReadingTotals | null;
  quebraNoturna: {
    disponivel: boolean;
    tanqueLitros: number;
    pierLitros: number;
    totalLitros: number;
    temDivergencia: boolean;
  };
  movimentos: {
    entradasTanqueLitros: number;
    entradasGaloesLitros: number;
    totalEntradasLitros: number;
    transferenciasTanquePierLitros: number;
    saidasAbastecimentoLitros: number;
    estornosLitros: number;
    saidasLiquidasLitros: number;
    ajustesManuaisLitros: number;
    qtdCompras: number;
    qtdTransferencias: number;
    qtdAbastecimentos: number;
    qtdEstornos: number;
  };
  cruzamentoVendas: {
    totalLitrosFaturados: number;
    qtdRegistros: number;
    diferencaEstoqueVsVendas: number;
    temDivergenciaVendas: boolean;
    registros: FuelSalesCrossCheckRecord[];
  };
  esperado: {
    tanqueLitros: number;
    pierLitros: number;
    totalLitros: number;
  } | null;
  fechamento: FuelReadingTotals | null;
  resultado: {
    diferencaTanqueLitros: number;
    diferencaPierLitros: number;
    diferencaTotalLitros: number;
    perdaLitros: number;
    sobraLitros: number;
    percentualDivergencia: number;
    custoEstimadoPerda: number;
    localProvavel: FuelLossLocation;
    classificacao: FuelConferenceClassification;
  };
  diagnosticos: FuelDiagnosisItem[];
}

export function roundFuel2(val: number): number {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function getBrasiliaDateYMD(input?: Date | string | null): string {
  const formatDateObj = (d: Date): string => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    } catch {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  };

  if (!input) {
    return formatDateObj(new Date());
  }

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? formatDateObj(new Date()) : formatDateObj(input);
  }

  const str = String(input).trim();
  if (!str) return formatDateObj(new Date());

  // Already YYYY-MM-DD (without time)
  const ymdOnly = str.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (ymdOnly) return ymdOnly[1];

  // BR format: DD/MM/YYYY [HH:mm]
  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  // ISO datetime string -> convert in America/Sao_Paulo
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateObj(parsed);
  }

  const isoPrefix = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];

  return formatDateObj(new Date());
}

export function computeReadingTotals(
  reading: FuelReadingInput,
  galoesCapacidade: number = 20
): FuelReadingTotals {
  const cap = Number(galoesCapacidade) > 0 ? Number(galoesCapacidade) : 20;
  const tanqueLitros = roundFuel2(Math.max(0, Number(reading?.tanqueLitros || 0)));
  const galoesCheios = Math.max(0, Number(reading?.galoesCheios || 0));
  const galaoParcialLitros = roundFuel2(Math.max(0, Number(reading?.galaoParcialLitros || 0)));
  const pierLitros = roundFuel2(galoesCheios * cap + galaoParcialLitros);
  const totalLitros = roundFuel2(tanqueLitros + pierLitros);

  return {
    tanqueLitros,
    galoesCheios,
    galaoParcialLitros,
    pierLitros,
    totalLitros,
  };
}

export function computeDailyFuelReconciliation(
  params: DailyFuelReconciliationParams
): DailyFuelReconciliationResult {
  const cap = Number(params.galoesCapacidade) > 0 ? Number(params.galoesCapacidade) : 20;
  const precoMedioLitro = roundFuel2(Math.max(0, Number(params.precoMedioLitro ?? 10.5)));
  const toleranciaLitros = roundFuel2(Math.max(0, Number(params.toleranciaLitros ?? 2)));

  const abertura = params.abertura ? computeReadingTotals(params.abertura, cap) : null;
  const fechamento = params.fechamento ? computeReadingTotals(params.fechamento, cap) : null;
  const fechamentoAnterior = params.fechamentoAnterior
    ? computeReadingTotals(params.fechamentoAnterior, cap)
    : null;

  const diagnosticos: FuelDiagnosisItem[] = [];

  // 1. Quebra Noturna (Fechamento Anterior vs Abertura do Dia)
  let quebraNoturnaTanque = 0;
  let quebraNoturnaPier = 0;
  let quebraNoturnaTotal = 0;
  let temQuebraNoturna = false;
  const quebraDisponivel = Boolean(abertura && fechamentoAnterior);

  if (abertura && fechamentoAnterior) {
    quebraNoturnaTanque = roundFuel2(abertura.tanqueLitros - fechamentoAnterior.tanqueLitros);
    quebraNoturnaPier = roundFuel2(abertura.pierLitros - fechamentoAnterior.pierLitros);
    quebraNoturnaTotal = roundFuel2(abertura.totalLitros - fechamentoAnterior.totalLitros);
    temQuebraNoturna = Math.abs(quebraNoturnaTotal) > toleranciaLitros;

    if (temQuebraNoturna) {
      const partes: string[] = [];
      if (Math.abs(quebraNoturnaTanque) > 0.5) {
        partes.push(
          `Tanque: ${quebraNoturnaTanque > 0 ? '+' : ''}${quebraNoturnaTanque}L`
        );
      }
      if (Math.abs(quebraNoturnaPier) > 0.5) {
        partes.push(
          `Píer: ${quebraNoturnaPier > 0 ? '+' : ''}${quebraNoturnaPier}L`
        );
      }
      const direcao = quebraNoturnaTotal < 0 ? 'Falta/Perda noturna' : 'Diferença positiva na abertura';
      diagnosticos.push({
        severidade: quebraNoturnaTotal < -10 ? 'critical' : 'warning',
        codigo: 'QUEBRA_NOTURNA',
        titulo: `${direcao} de ${Math.abs(quebraNoturnaTotal)}L entre o último fechamento e a abertura`,
        detalhe: `Último fechamento: ${fechamentoAnterior.totalLitros}L → Abertura hoje: ${abertura.totalLitros}L (${partes.join(' | ') || 'diferença global'}). Verifique se houve retirada fora do turno ou erro na medição.`,
      });
    }
  }

  // 2. Agregação de Movimentações do Dia
  let entradasTanqueLitros = 0;
  let entradasGaloesLitros = 0;
  let transferenciasTanquePierLitros = 0;
  let saidasAbastecimentoLitros = 0;
  let estornosLitros = 0;
  let ajustesManuaisLitros = 0;
  let qtdCompras = 0;
  let qtdTransferencias = 0;
  let qtdAbastecimentos = 0;
  let qtdEstornos = 0;

  for (const mov of params.movements || []) {
    const tipo = String(mov?.tipo || '').toLowerCase().trim();
    const litros = Math.max(0, Number(mov?.litros || 0));
    const detalhesLower = String(mov?.detalhes || '').toLowerCase();

    if (tipo === 'abertura_dia' || tipo === 'fechamento_turno') {
      continue;
    }

    if (tipo === 'compra_tanque') {
      entradasTanqueLitros = roundFuel2(entradasTanqueLitros + litros);
      qtdCompras++;
    } else if (tipo === 'compra_galoes') {
      entradasGaloesLitros = roundFuel2(entradasGaloesLitros + litros);
      qtdCompras++;
    } else if (tipo === 'transferencia_tanque_pier') {
      transferenciasTanquePierLitros = roundFuel2(transferenciasTanquePierLitros + litros);
      qtdTransferencias++;
    } else if (tipo === 'abastecimento_embarcacao') {
      saidasAbastecimentoLitros = roundFuel2(saidasAbastecimentoLitros + litros);
      qtdAbastecimentos++;
    } else if (
      tipo === 'estorno_abastecimento' ||
      (tipo === 'ajuste_manual' && detalhesLower.startsWith('estorno de combustível'))
    ) {
      estornosLitros = roundFuel2(estornosLitros + litros);
      qtdEstornos++;
    } else if (tipo === 'ajuste_manual') {
      const dif = Number(mov?.diferencaLitros ?? 0);
      if (Number.isFinite(dif)) {
        ajustesManuaisLitros = roundFuel2(ajustesManuaisLitros + dif);
      }
    }
  }

  const totalEntradasLitros = roundFuel2(entradasTanqueLitros + entradasGaloesLitros);
  const saidasLiquidasLitros = roundFuel2(Math.max(0, saidasAbastecimentoLitros - estornosLitros));

  // 3. Cruzamento Estoque x Vendas / Reservas do Dia
  const salesCross = params.salesCrossCheck || {
    totalLitrosFaturados: 0,
    qtdRegistros: 0,
    registros: [],
  };
  const totalLitrosFaturados = roundFuel2(Number(salesCross.totalLitrosFaturados || 0));
  const diferencaEstoqueVsVendas = roundFuel2(saidasLiquidasLitros - totalLitrosFaturados);
  const temDivergenciaVendas =
    (saidasLiquidasLitros > 0 || totalLitrosFaturados > 0) &&
    Math.abs(diferencaEstoqueVsVendas) > 1;

  if (temDivergenciaVendas) {
    if (diferencaEstoqueVsVendas > 1) {
      diagnosticos.push({
        severidade: 'warning',
        codigo: 'ESTOQUE_MAIOR_QUE_VENDAS',
        titulo: `${Math.abs(diferencaEstoqueVsVendas)}L baixados do estoque sem cobrança/reserva correspondente`,
        detalhe: `Foram deduzidos ${saidasLiquidasLitros}L dos galões no píer, enquanto os lançamentos/reservas do dia somam ${totalLitrosFaturados}L. Verifique se algum abastecimento não foi faturado.`,
      });
    } else {
      diagnosticos.push({
        severidade: 'warning',
        codigo: 'VENDAS_MAIOR_QUE_ESTOQUE',
        titulo: `${Math.abs(diferencaEstoqueVsVendas)}L registrados em vendas/reservas sem baixa no estoque`,
        detalhe: `Os lançamentos/reservas somam ${totalLitrosFaturados}L, porém só foram baixados ${saidasLiquidasLitros}L do estoque do píer. Verifique se faltou deduzir algum abastecimento.`,
      });
    }
  }

  // 4. Saldo Esperado ao Fechamento
  const esperado = abertura
    ? {
        tanqueLitros: roundFuel2(
          abertura.tanqueLitros + entradasTanqueLitros - transferenciasTanquePierLitros
        ),
        pierLitros: roundFuel2(
          abertura.pierLitros +
            entradasGaloesLitros +
            transferenciasTanquePierLitros -
            saidasLiquidasLitros
        ),
        totalLitros: roundFuel2(
          abertura.totalLitros +
            totalEntradasLitros -
            saidasLiquidasLitros +
            ajustesManuaisLitros
        ),
      }
    : null;

  // 5. Resultado & Localizador Inteligente de Perdas
  let diferencaTanqueLitros = 0;
  let diferencaPierLitros = 0;
  let diferencaTotalLitros = 0;
  let perdaLitros = 0;
  let sobraLitros = 0;
  let percentualDivergencia = 0;
  let custoEstimadoPerda = 0;
  let localProvavel: FuelLossLocation = 'nenhum';
  let classificacao: FuelConferenceClassification = abertura
    ? 'em_aberto'
    : 'aguardando_abertura';

  if (abertura && esperado && fechamento) {
    diferencaTanqueLitros = roundFuel2(fechamento.tanqueLitros - esperado.tanqueLitros);
    diferencaPierLitros = roundFuel2(fechamento.pierLitros - esperado.pierLitros);
    diferencaTotalLitros = roundFuel2(fechamento.totalLitros - esperado.totalLitros);

    if (diferencaTotalLitros < 0) {
      perdaLitros = roundFuel2(Math.abs(diferencaTotalLitros));
    } else if (diferencaTotalLitros > 0) {
      sobraLitros = roundFuel2(diferencaTotalLitros);
    }

    const baseVolume = Math.max(1, abertura.totalLitros + totalEntradasLitros);
    percentualDivergencia = roundFuel2((diferencaTotalLitros / baseVolume) * 100);
    custoEstimadoPerda = roundFuel2(perdaLitros * precoMedioLitro);

    const transferNaoRegistrada =
      diferencaTanqueLitros <= -10 &&
      diferencaPierLitros >= 10 &&
      Math.abs(diferencaTotalLitros) <= toleranciaLitros;

    const perdaTanque = diferencaTanqueLitros < -toleranciaLitros;
    const perdaPier = diferencaPierLitros < -toleranciaLitros;

    if (transferNaoRegistrada) {
      localProvavel = 'transferencia_nao_registrada';
      classificacao = 'atencao';
      diagnosticos.push({
        severidade: 'warning',
        codigo: 'TRANSFERENCIA_NAO_REGISTRADA',
        titulo: `Possível transferência Tanque → Píer (~${Math.abs(diferencaTanqueLitros)}L) não registrada`,
        detalhe: `O saldo global praticamente fechou (dif. ${diferencaTotalLitros >= 0 ? '+' : ''}${diferencaTotalLitros}L), mas o Tanque Principal fechou com ${diferencaTanqueLitros}L e os Galões do Píer com +${diferencaPierLitros}L. Provavelmente encheram galões do tanque sem lançar em "Encher Galões".`,
      });
    } else {
      if (perdaTanque && perdaPier) {
        localProvavel = 'ambos';
      } else if (perdaPier) {
        localProvavel = 'galoes_pier';
      } else if (perdaTanque) {
        localProvavel = 'tanque_principal';
      } else {
        localProvavel = 'nenhum';
      }

      if (perdaLitros > toleranciaLitros) {
        const isCritica = perdaLitros > 10 || Math.abs(percentualDivergencia) >= 5;
        classificacao = isCritica ? 'perda_critica' : 'atencao';

        const localTexto =
          localProvavel === 'galoes_pier'
            ? 'nos Galões do Píer (possível abastecimento não lançado, vazamento ou erro de contagem)'
            : localProvavel === 'tanque_principal'
            ? 'no Tanque Principal (verifique drenagem, vazamento, transferência não lançada ou erro na régua)'
            : 'tanto no Tanque Principal quanto nos Galões do Píer';

        diagnosticos.push({
          severidade: isCritica ? 'critical' : 'warning',
          codigo: 'PERDA_COMBUSTIVEL',
          titulo: `Perda apurada de ${perdaLitros}L (~R$ ${custoEstimadoPerda.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`,
          detalhe: `Faltaram ${perdaLitros}L no fechamento (Tanque: ${diferencaTanqueLitros >= 0 ? '+' : ''}${diferencaTanqueLitros}L | Píer: ${diferencaPierLitros >= 0 ? '+' : ''}${diferencaPierLitros}L). A divergência está concentrada ${localTexto}.`,
        });
      } else if (sobraLitros > toleranciaLitros) {
        classificacao = 'sobra';
        diagnosticos.push({
          severidade: 'info',
          codigo: 'SOBRA_COMBUSTIVEL',
          titulo: `Sobra física de +${sobraLitros}L no fechamento`,
          detalhe: `O fechamento físico superou o saldo teórico em +${sobraLitros}L (Tanque: ${diferencaTanqueLitros >= 0 ? '+' : ''}${diferencaTanqueLitros}L | Píer: ${diferencaPierLitros >= 0 ? '+' : ''}${diferencaPierLitros}L). Verifique se houve compra ou devolução/estorno não lançado.`,
        });
      } else {
        classificacao = 'ok';
        diagnosticos.push({
          severidade: 'ok',
          codigo: 'FECHAMENTO_OK',
          titulo: 'Fechamento diário conferido e dentro da tolerância',
          detalhe: `Tanque Principal e Galões do Píer bateram com as movimentações do dia (diferença global: ${diferencaTotalLitros >= 0 ? '+' : ''}${diferencaTotalLitros}L, tolerância ±${toleranciaLitros}L).`,
        });
      }
    }

    if (
      esperado.pierLitros < 0 ||
      fechamento.pierLitros < 0 ||
      esperado.tanqueLitros < 0
    ) {
      diagnosticos.push({
        severidade: 'warning',
        codigo: 'SALDO_NEGATIVO_TEORICO',
        titulo: 'Saldo teórico negativo durante o dia',
        detalhe:
          'As saídas registradas no píer ultrapassaram a soma da abertura com as transferências/entradas registradas. Confira se faltou lançar um "Encher Galões" ou compra.',
      });
    }
  } else if (!abertura) {
    diagnosticos.push({
      severidade: 'info',
      codigo: 'AGUARDANDO_ABERTURA',
      titulo: 'Abertura do dia ainda não registrada',
      detalhe: 'Informe a leitura de combustível do início do dia (Tanque + Galões no Píer) para iniciar o controle e apurar quebras noturnas.',
    });
  } else if (!fechamento) {
    diagnosticos.push({
      severidade: 'info',
      codigo: 'AGUARDANDO_FECHAMENTO',
      titulo: 'Aguardando medição física de fechamento do dia',
      detalhe: `Saldo esperado calculado até agora: ${esperado?.totalLitros ?? 0}L (Tanque: ${esperado?.tanqueLitros ?? 0}L | Píer: ${esperado?.pierLitros ?? 0}L).`,
    });
  }

  return {
    data: params.data,
    galoesCapacidade: cap,
    precoMedioLitro,
    toleranciaLitros,
    abertura,
    fechamentoAnterior,
    quebraNoturna: {
      disponivel: quebraDisponivel,
      tanqueLitros: quebraNoturnaTanque,
      pierLitros: quebraNoturnaPier,
      totalLitros: quebraNoturnaTotal,
      temDivergencia: temQuebraNoturna,
    },
    movimentos: {
      entradasTanqueLitros,
      entradasGaloesLitros,
      totalEntradasLitros,
      transferenciasTanquePierLitros,
      saidasAbastecimentoLitros,
      estornosLitros,
      saidasLiquidasLitros,
      ajustesManuaisLitros,
      qtdCompras,
      qtdTransferencias,
      qtdAbastecimentos,
      qtdEstornos,
    },
    cruzamentoVendas: {
      totalLitrosFaturados,
      qtdRegistros: Number(salesCross.qtdRegistros || 0),
      diferencaEstoqueVsVendas,
      temDivergenciaVendas,
      registros: salesCross.registros || [],
    },
    esperado,
    fechamento,
    resultado: {
      diferencaTanqueLitros,
      diferencaPierLitros,
      diferencaTotalLitros,
      perdaLitros,
      sobraLitros,
      percentualDivergencia,
      custoEstimadoPerda,
      localProvavel,
      classificacao,
    },
    diagnosticos,
  };
}
