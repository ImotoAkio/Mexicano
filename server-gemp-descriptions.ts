export type GempEmpresaKey = "MEXICANO" | "VALE_ADMINISTRADORA" | "MARINA";

export type GempReceitaNatureza =
  | "Taxa de Administração"
  | "Serviço"
  | "Abastecimento"
  | "Venda de Cota"
  | "Agenciamento"
  | "Descida Avulsa"
  | "Taxa de Transferência"
  | "Multa"
  | "Crédito / Acerto"
  | "Recebimento";

export interface GempReceitaFormatInput {
  idReceber: number;
  empresaKey: GempEmpresaKey;
  descOriginal: string;
  servicosItens: string;
  refParcela: string;
  codPlano: number | null;
  planoNomeGemp: string | null;
  documento: number;
  doc1?: number;
  numeroParcela: number;
  totalParcelas: number;
  dataVencimento: string;
  embarcacaoNome?: string | null;
}

export interface GempReceitaFormatResult {
  categoriaCanon: GempReceitaNatureza;
  descricao: string;
  regraClassificacao: string;
}

export interface GempDespesaFormatInput {
  idPagar: number;
  descOriginal: string;
  fornecedorNome: string;
  planoNomeGemp: string | null;
  numeroParcela: number;
  totalParcelas: number;
  dataVencimento: string;
}

export interface GempDespesaFormatResult {
  categoriaCanon: string;
  descricao: string;
}

const MESES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const LOWER_PREPOSITIONS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "na",
  "no",
  "com",
  "para",
  "por",
  "a",
  "o",
]);

const UPPER_PRESERVED_WORDS = new Set([
  "IBR",
  "GPS",
  "PIX",
  "JET",
  "SEADOO",
  "YAMAHA",
  "MTA",
  "OS",
  "O.S",
  "O.S.",
]);

const SERVICO_KEYWORDS = [
  "SERVIC",
  "REVIS",
  "MANUTEN",
  "MAO DE OBRA",
  "PECA",
  "RESGATE",
  "FILTRO",
  "VELA",
  "BATERIA",
  "ESTOFADO",
  "TENDA",
  "CASCO",
  "FIBRA",
  "POLIMENTO",
  "ESCAPAMENTO",
  "CHICOTE",
  "CHIC.",
  "BOTAO",
  "BOTOES",
  "PIVO",
  "ANEL DE DESGASTE",
  "COIFA",
  "IBR",
  "MANGOTE",
  "SENSOR",
  "TRIM",
  "RELE",
  "PARTIDA",
  "RETIFICADOR",
  "TUCHO",
  "BICO INJETOR",
  "LIMPEZA DE BICO",
  "MODULO DO SOM",
  "SISTEMA DE SOM",
  "CAPA DA ESCADA",
  "TRAVA",
  "ADESIVO",
  "TROCA DO",
  "TROCA DA",
  "TROCA DOS",
  "SUBST.",
  "SUBSTITUICAO",
  "REFORMA",
  "REFOR.",
  "REP. NO",
  "REPARO",
  "INSTALACAO",
  "ELETRICA",
  "MECANIC",
  "COMPRA DA CHAVE",
  "HABILITACAO",
  "ARRAIS",
  "MOTONAUTA",
  "COLETE",
];

export function normalizeGempText(val?: string | null): string {
  if (!val) return "";
  return String(val)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isLegacyConfusingGempDescription(desc?: string | null): boolean {
  const s = String(desc || "").trim();
  if (!s) return true;
  const upper = s.toUpperCase();
  if (
    upper.startsWith("TÍTULO A RECEBER GEMP") ||
    upper.startsWith("TITULO A RECEBER GEMP") ||
    upper.startsWith("O.S VENDA A VISTA") ||
    upper.startsWith("O.S. VENDA A VISTA") ||
    upper.startsWith("07 - VENDA A PRAZO") ||
    upper.startsWith("• CLIENTE GEMP:") ||
    upper.startsWith("(REF A PARCELA") ||
    upper.startsWith("[DOC #")
  ) {
    return true;
  }
  const norm = normalizeGempText(s);
  return norm === "VENDA A VISTA" || norm === "VENDA A PRAZO";
}

export function formatMesAnoPT(isoDate?: string | null): string {
  if (!isoDate) return "";
  const match = String(isoDate).trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return "";
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  const monthName = MESES_PT[monthIdx];
  return monthName ? `${monthName}/${year}` : "";
}

function preserveOrCapitalizeToken(token: string, isFirstWord: boolean): string {
  if (!token) return token;
  const match = token.match(/^([^A-Za-zÀ-ÖØ-öø-ÿ0-9]*)(.*?)([^A-Za-zÀ-ÖØ-öø-ÿ0-9]*)$/);
  if (!match) return token;
  const [, prefix, core, suffix] = match;
  if (!core) return token;

  // Preserve slash-separated subtokens (e.g. "OLEO/FILTRO")
  if (core.includes("/")) {
    return (
      prefix +
      core
        .split("/")
        .map((sub, i) => preserveOrCapitalizeToken(sub, isFirstWord && i === 0))
        .join("/") +
      suffix
    );
  }

  const upperCore = core.toUpperCase();
  const normCore = normalizeGempText(core);

  if (
    UPPER_PRESERVED_WORDS.has(upperCore) ||
    UPPER_PRESERVED_WORDS.has(normCore) ||
    /^M\d{1,3}$/i.test(core) ||
    /^C-?\d+$/i.test(core) ||
    /^NX\d+$/i.test(core) ||
    /^FOCKER\d*$/i.test(core) ||
    /^[24]T$/i.test(core) ||
    /^\d+W\d+$/i.test(core) ||
    /^\d+[,.]?\d*L$/i.test(core)
  ) {
    return prefix + upperCore + suffix;
  }

  const lower = core.toLowerCase();
  if (!isFirstWord && LOWER_PREPOSITIONS.has(lower)) {
    return prefix + lower + suffix;
  }

  return prefix + lower.charAt(0).toUpperCase() + lower.slice(1) + suffix;
}

export function formatSmartPortugueseLabel(raw: string): string {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  // If text already contains lowercase letters, only tidy spacing
  if (/[a-záàâãéêíóôõúç]/.test(cleaned)) {
    return cleaned;
  }

  const words = cleaned.split(" ");
  return words.map((w, idx) => preserveOrCapitalizeToken(w, idx === 0)).join(" ");
}

export function isGenericGempDesc(normDesc: string): boolean {
  if (!normDesc || normDesc === ".") return true;
  if (/^\d{1,3}\s*-\s*VENDA\s+A\s+(PRAZO|VISTA)$/.test(normDesc)) return true;
  if (/^O\.?\s*S\.?(\s+VENDA\s+A\s+(VISTA|PRAZO))?$/.test(normDesc)) return true;
  if (/^VENDA\s+A\s+(VISTA|PRAZO)$/.test(normDesc)) return true;
  if (/^NAO\s+IDENTIFICADO$/.test(normDesc)) return true;
  return false;
}

function cleanItemForCategory(rawItem: string, categoriaCanon: GempReceitaNatureza): string {
  let item = String(rawItem || "").replace(/\s+/g, " ").trim();
  if (!item) return "";

  if (categoriaCanon === "Serviço") {
    item = item
      .replace(/^SERVI[CÇ]OS?\s*[-–:]\s*/i, "")
      .replace(/^SERVI[CÇ]O\s+DE\s+/i, "")
      .trim();
  }

  const normItem = normalizeGempText(item);
  if (
    !normItem ||
    normItem === "SERVICOS" ||
    normItem === "SERVICO" ||
    normItem === "COMBUSTIVEL" ||
    normItem === "ABASTECIMENTO"
  ) {
    return "";
  }

  return formatSmartPortugueseLabel(item);
}

function isMexicanoCotaItem(empresaKey: GempEmpresaKey, normServ: string, codPlano: number | null): boolean {
  if (empresaKey !== "MEXICANO") return false;
  const hasBoatCode = /\bM\d{1,3}\b/.test(normServ);
  const hasVesselWord = normServ.includes("LANCHA") || normServ.includes("JET");
  if (hasBoatCode && hasVesselWord) return true;
  if ((codPlano === 10 || codPlano === 166) && (hasBoatCode || hasVesselWord)) return true;
  return false;
}

export function classifyAndFormatGempReceita(input: GempReceitaFormatInput): GempReceitaFormatResult {
  const normDesc = normalizeGempText(input.descOriginal);
  const normServ = normalizeGempText(input.servicosItens);
  const normPlano = normalizeGempText(input.planoNomeGemp);
  const normCombined = `${normDesc} ${normServ}`.trim();
  const codPlano = input.codPlano ? Number(input.codPlano) : null;

  let categoriaCanon: GempReceitaNatureza;
  let regraClassificacao: string;

  const mexicanoCotaItem = isMexicanoCotaItem(input.empresaKey, normServ, codPlano);

  // 1. Taxa de Transferência
  if (normCombined.includes("TAXA DE TRANSFERENCIA") || normCombined.includes("TX TRANSFERENCIA")) {
    categoriaCanon = "Taxa de Transferência";
    regraClassificacao = "taxa_transferencia";
  }
  // 2. Taxa de Administração (texto)
  else if (
    normDesc.includes("TAXA DE ADMIN") ||
    normDesc.includes("ADMINI9STRA") ||
    normDesc.includes("TAXA ADM") ||
    normDesc.includes("TAXA DE MARINA") ||
    normDesc.includes("CONDOMINIO") ||
    normDesc.includes("MENSALIDADE") ||
    normServ.includes("TAXA DE ADMIN") ||
    normServ.includes("ADMINI9STRA") ||
    normServ.includes("TAXA ADM") ||
    normServ.includes("TAXA DE MARINA") ||
    normServ.includes("CONDOMINIO") ||
    normServ.includes("MENSALIDADE")
  ) {
    categoriaCanon = "Taxa de Administração";
    regraClassificacao = normCombined.includes("TAXA DE MARINA") ? "taxa_marina_texto" : "taxa_administracao_texto";
  }
  // 3. Serviço (O.S. ou palavras-chave de manutenção/peças/habilitação) - ANTES de litros de combustível
  else if (
    !mexicanoCotaItem &&
    ((/^O\.?\s*S\.?\b/.test(normDesc) &&
      normServ !== "COMBUSTIVEL" &&
      normServ !== "GASOLINA" &&
      normServ !== "ABASTECIMENTO") ||
      SERVICO_KEYWORDS.some((kw) => normCombined.includes(kw)))
  ) {
    categoriaCanon = "Serviço";
    regraClassificacao = "servico_os_ou_texto";
  }
  // 4. Abastecimento (texto ou litragem)
  else if (
    !mexicanoCotaItem &&
    (normCombined.includes("COMBUSTIVEL") ||
      normCombined.includes("GASOLINA") ||
      normCombined.includes("DIESEL") ||
      normCombined.includes("ABAST") ||
      /\b\d+[,.]?\d*\s*L(TS|ITROS)?\b/.test(normCombined))
  ) {
    categoriaCanon = "Abastecimento";
    regraClassificacao = "abastecimento_texto";
  }
  // 4b. Planos específicos da MARINA (evita colisão com códigos reduzidos de Mexicano/Vale)
  else if (input.empresaKey === "MARINA" && codPlano === 170) {
    categoriaCanon = "Abastecimento";
    regraClassificacao = "plano_marina_combustivel";
  } else if (input.empresaKey === "MARINA" && codPlano === 172) {
    categoriaCanon = "Descida Avulsa";
    regraClassificacao = "plano_marina_descida";
  } else if (input.empresaKey === "MARINA" && (codPlano === 173 || codPlano === 174 || codPlano === 175)) {
    categoriaCanon = "Serviço";
    regraClassificacao = "plano_marina_oleo";
  } else if (input.empresaKey === "MARINA" && codPlano === 5) {
    categoriaCanon = "Taxa de Administração";
    regraClassificacao = "plano_marina_taxa";
  } else if (input.empresaKey === "MARINA" && codPlano === 176) {
    categoriaCanon = "Crédito / Acerto";
    regraClassificacao = "plano_marina_saldo";
  }
  // 5. Descida Avulsa / Agenciamento / Multa / Crédito
  else if (codPlano === 177 || normCombined.includes("DESCIDA AVULSA")) {
    categoriaCanon = "Descida Avulsa";
    regraClassificacao = "descida_agenciamento_multa";
  } else if (codPlano === 3 || normCombined.includes("AGENCIAMENTO")) {
    categoriaCanon = "Agenciamento";
    regraClassificacao = "descida_agenciamento_multa";
  } else if (codPlano === 175 || normCombined.includes("MULTA")) {
    categoriaCanon = "Multa";
    regraClassificacao = "descida_agenciamento_multa";
  } else if (codPlano === 23) {
    categoriaCanon = "Crédito / Acerto";
    regraClassificacao = "descida_agenciamento_multa";
  }
  // 6. Plano específico do GEMP
  else if (codPlano === 5 || codPlano === 172) {
    categoriaCanon = "Taxa de Administração";
    regraClassificacao = "plano_especifico_gemp";
  } else if (codPlano === 173 || codPlano === 67 || codPlano === 93 || codPlano === 168 || codPlano === 176) {
    categoriaCanon = "Serviço";
    regraClassificacao = "plano_especifico_gemp";
  } else if (codPlano === 171 || codPlano === 61) {
    categoriaCanon = "Abastecimento";
    regraClassificacao = "plano_especifico_gemp";
  } else if (codPlano === 166) {
    categoriaCanon = "Venda de Cota";
    regraClassificacao = "plano_especifico_gemp";
  }
  // 7. Venda de Cota por texto/embarcação
  else if (
    normCombined.includes("VENDA DE COTA") ||
    normCombined.includes("VENDA COTA") ||
    normCombined.includes("RECEBIMENTO COTA") ||
    normCombined.includes("COTA") ||
    (input.empresaKey === "MEXICANO" &&
      (/\bM\d{1,3}\b/.test(normServ) || normServ.includes("JET") || normServ.includes("LANCHA")))
  ) {
    categoriaCanon = "Venda de Cota";
    regraClassificacao = "venda_cota_texto";
  }
  // 8. Vale Administradora ou Marina com descrição genérica + itens
  else if ((input.empresaKey === "VALE_ADMINISTRADORA" || input.empresaKey === "MARINA") && isGenericGempDesc(normDesc) && normServ.length > 0) {
    categoriaCanon = "Serviço";
    regraClassificacao = input.empresaKey === "MARINA" ? "marina_movvenda_servico" : "vale_movvenda_servico";
  }
  // 9. Fallback por empresa
  else {
    categoriaCanon = input.empresaKey === "MEXICANO" ? "Venda de Cota" : "Taxa de Administração";
    regraClassificacao = "fallback_empresa";
  }

  // Montar descrição amigável para o cliente
  const mesAno = formatMesAnoPT(input.dataVencimento);
  const itemLimpo = cleanItemForCategory(input.servicosItens, categoriaCanon);
  const normCat = normalizeGempText(categoriaCanon);

  let baseDesc = "";

  if (isGenericGempDesc(normDesc)) {
    if (itemLimpo) {
      const normItem = normalizeGempText(itemLimpo);
      baseDesc = normItem.startsWith(normCat) ? itemLimpo : `${categoriaCanon} - ${itemLimpo}`;
    } else if (categoriaCanon === "Venda de Cota") {
      if (input.embarcacaoNome) {
        baseDesc = `${categoriaCanon} - ${input.embarcacaoNome}`;
      } else if (input.totalParcelas > 1) {
        baseDesc = "Venda de Cota";
      } else {
        baseDesc = mesAno ? `Venda de Cota - ${mesAno}` : "Venda de Cota";
      }
    } else if (categoriaCanon === "Taxa de Administração") {
      baseDesc = mesAno ? `Taxa de Administração - ${mesAno}` : "Taxa de Administração";
    } else if (categoriaCanon === "Serviço") {
      if (
        normPlano &&
        (normPlano.includes("MANUTENCAO DE EMBARCACAO") ||
          normPlano.includes("PECAS") ||
          normPlano.includes("REVISAO") ||
          normPlano.includes("COLETE"))
      ) {
        baseDesc = `Serviço - ${formatSmartPortugueseLabel(input.planoNomeGemp || "")}`;
      } else {
        baseDesc = mesAno ? `Serviço - ${mesAno}` : "Serviço";
      }
    } else {
      baseDesc = mesAno ? `${categoriaCanon} - ${mesAno}` : categoriaCanon;
    }
  } else {
    // Descrição descritiva no GEMP
    const rawDescTrimmed = String(input.descOriginal || "").replace(/\s+/g, " ").trim();
    const withoutOpPrefix = rawDescTrimmed.replace(/^\d{1,3}\s*-\s*/, "").trim();
    const normCleanDesc = normalizeGempText(withoutOpPrefix);

    if (normCleanDesc === "TAXA DE MARINA") {
      baseDesc = mesAno ? `Taxa de Marina - ${mesAno}` : "Taxa de Marina";
    } else if (
      normCleanDesc === "TAXA ADM" ||
      normCleanDesc === "TAXA ADM." ||
      normCleanDesc === "TAXA DE ADMINISTRACAO"
    ) {
      baseDesc = mesAno ? `Taxa de Administração - ${mesAno}` : "Taxa de Administração";
    } else if (normCleanDesc === "ABASTECIMENTO" || normCleanDesc === "COMBUSTIVEL") {
      baseDesc = mesAno ? `Abastecimento - ${mesAno}` : "Abastecimento";
    } else if (normCleanDesc === "SERVICOS" || normCleanDesc === "SERVICO") {
      baseDesc = itemLimpo ? `Serviço - ${itemLimpo}` : mesAno ? `Serviço - ${mesAno}` : "Serviço";
    } else if (normCleanDesc === "VENDA DE COTA" || normCleanDesc === "VENDA COTA A PRAZO" || normCleanDesc === "VENDA COTA") {
      if (itemLimpo) {
        baseDesc = `Venda de Cota - ${itemLimpo}`;
      } else if (input.embarcacaoNome) {
        baseDesc = `Venda de Cota - ${input.embarcacaoNome}`;
      } else {
        baseDesc = mesAno ? `Venda de Cota - ${mesAno}` : "Venda de Cota";
      }
    } else {
      baseDesc = formatSmartPortugueseLabel(withoutOpPrefix);
      if (itemLimpo) {
        const normBase = normalizeGempText(baseDesc);
        const normItem = normalizeGempText(itemLimpo);
        if (normItem && !normBase.includes(normItem)) {
          baseDesc = `${baseDesc} - ${itemLimpo}`;
        }
      }
    }
  }

  // Parcelamento (apenas se > 1 e ainda não constar na descrição)
  if (input.totalParcelas > 1) {
    const parcTag = `${input.numeroParcela}/${input.totalParcelas}`;
    if (!baseDesc.includes(parcTag)) {
      baseDesc = `${baseDesc} (Parcela ${parcTag})`;
    }
  }

  return {
    categoriaCanon,
    descricao: baseDesc || categoriaCanon,
    regraClassificacao,
  };
}

export function inferCategoriaDespesaGemp(descricaoDespesa: string, fornecedorNome: string): string {
  const combined = normalizeGempText(`${descricaoDespesa} ${fornecedorNome}`);
  if (
    combined.includes("ALIMENTA") ||
    combined.includes("FOLHA") ||
    combined.includes("SALARIO") ||
    combined.includes("FERIAS") ||
    combined.includes("RESCIS") ||
    combined.includes("FGTS") ||
    combined.includes("INSS") ||
    combined.includes("DIARISTA")
  ) {
    return "Salários / RH";
  }
  if (
    combined.includes("COMBUSTIVEL") ||
    combined.includes("POSTO") ||
    combined.includes("GASOLINA") ||
    combined.includes("DIESEL")
  ) {
    return "Combustível";
  }
  if (
    combined.includes("ENERGIA") ||
    combined.includes("AGUA") ||
    combined.includes("INTERNET") ||
    combined.includes("ALUGUEL") ||
    combined.includes("CONDOMINIO")
  ) {
    return "Despesas Fixas / Utilidades";
  }
  if (
    combined.includes("IMPOSTO") ||
    combined.includes("DARF") ||
    combined.includes("SIMPLES") ||
    combined.includes("TAXA") ||
    combined.includes("TARIFA") ||
    combined.includes("BANCO") ||
    combined.includes("TRANSFERENCIA ENTRE CONTAS")
  ) {
    return "Impostos e Taxas";
  }
  if (
    combined.includes("PECA") ||
    combined.includes("OFICINA") ||
    combined.includes("MANUTEN") ||
    combined.includes("OLEO")
  ) {
    return "Peças e Manutenção";
  }
  return "Fornecedores / Despesas Gerais";
}

export function formatGempDespesa(input: GempDespesaFormatInput): GempDespesaFormatResult {
  const categoriaCanon = inferCategoriaDespesaGemp(input.descOriginal, input.fornecedorNome);
  const rawDesc = String(input.descOriginal || "").replace(/\s+/g, " ").trim();
  const fornName = String(input.fornecedorNome || "").replace(/\s+/g, " ").trim();
  const planoName = String(input.planoNomeGemp || "").replace(/\s+/g, " ").trim();

  let baseDesc = "";
  if (rawDesc && rawDesc !== ".") {
    baseDesc = formatSmartPortugueseLabel(rawDesc);
  } else if (planoName && fornName) {
    baseDesc = `${formatSmartPortugueseLabel(planoName)} - ${formatSmartPortugueseLabel(fornName)}`;
  } else if (fornName) {
    baseDesc = `Despesa - ${formatSmartPortugueseLabel(fornName)}`;
  } else if (planoName) {
    baseDesc = formatSmartPortugueseLabel(planoName);
  } else {
    const mesAno = formatMesAnoPT(input.dataVencimento);
    baseDesc = mesAno ? `Despesa - ${mesAno}` : `Despesa #${input.idPagar}`;
  }

  if (input.totalParcelas > 1) {
    const parcTag = `${input.numeroParcela}/${input.totalParcelas}`;
    if (!baseDesc.includes(parcTag)) {
      baseDesc = `${baseDesc} (Parcela ${parcTag})`;
    }
  }

  return {
    categoriaCanon,
    descricao: baseDesc,
  };
}
