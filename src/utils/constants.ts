/**
 * Constantes centralizadas da aplicação.
 * Evitar strings hardcoded espalhadas pelos componentes.
 */

// ─── Chaves do LocalStorage ────────────────────────────────────────────────
export const STORAGE_KEYS = {
  ADMIN_TOKEN: 'admin_token',
  ADMIN_USERNAME: 'admin_username',
  ADMIN_ACTIVE_TAB: 'admin_active_tab',
  CLIENT_TOKEN: 'client_token',
  CLIENT_DATA_CACHE: 'client_data_cache',
} as const;

// ─── Taxas e Constantes Financeiras ───────────────────────────────────────
export const FINANCE = {
  /** Taxa de juros diária aproximada (0,0733% ao dia) */
  TAXA_JUROS_DIARIA: 0.000733,
  /** Limite mínimo de valor para gerar cobrança */
  VALOR_MINIMO_COBRANCA: 0.01,
} as const;

export const FUEL_PRICES = {
  dinheiro: 9,
  pix: 9,
  cartao_debito: 9,
  cartao_credito: 10,
  faturado: 13,
  fatura_passeios_vale: 9,
  fatura_mexicano: 9,
  fatura_pecas_servicos: 9,
} as const;

export type FuelPaymentMethod = keyof typeof FUEL_PRICES;
export type PartnerFuelType = 'passeios_vale' | 'mexicano' | 'pecas_servicos';

export interface PartnerFuelPrices {
  passeios_vale?: number;
  mexicano?: number;
  pecas_servicos?: number;
}

export const PASSEIOS_VALE_CLIENT_ID = 'cliente_passeios_vale';
export const PASSEIOS_VALE_CLIENT_NAME = 'Passeios do Vale';

export const PECAS_SERVICOS_CLIENT_ID = 'cli_1797601089920';
export const PECAS_SERVICOS_CLIENT_NAME = 'Peças e Serviços';

export function isPecasServicosClient(clientOrId?: any): boolean {
  if (!clientOrId) return false;
  const s =
    typeof clientOrId === 'string'
      ? clientOrId.trim().toLowerCase()
      : String(clientOrId.id || clientOrId.nome || '').trim().toLowerCase();
  const nome =
    typeof clientOrId === 'object' && clientOrId !== null
      ? String(clientOrId.nome || '').trim().toLowerCase()
      : '';
  return (
    s === PECAS_SERVICOS_CLIENT_ID ||
    s === 'cliente_pecas_servicos' ||
    s === 'pecas_servicos' ||
    s === 'peças e serviços' ||
    s === 'pecas e servicos' ||
    s.includes('peças e serviços') ||
    s.includes('pecas e servicos') ||
    nome === 'peças e serviços' ||
    nome === 'pecas e servicos' ||
    nome.includes('peças e serviços') ||
    nome.includes('pecas e servicos')
  );
}

export function isPasseiosValeClient(clientOrId?: any): boolean {
  if (!clientOrId) return false;
  const s =
    typeof clientOrId === 'string'
      ? clientOrId.trim().toLowerCase()
      : String(clientOrId.id || clientOrId.nome || '').trim().toLowerCase();
  const nome =
    typeof clientOrId === 'object' && clientOrId !== null
      ? String(clientOrId.nome || '').trim().toLowerCase()
      : '';
  return (
    s === PASSEIOS_VALE_CLIENT_ID ||
    s === 'passeios_vale' ||
    s === 'passeios do vale' ||
    s.includes('passeios do vale') ||
    nome === 'passeios do vale' ||
    nome.includes('passeios do vale')
  );
}

export function isPasseiosValeBoat(boatOrId?: any): boolean {
  if (!boatOrId) return false;
  if (typeof boatOrId === 'string') {
    const s = boatOrId.trim().toLowerCase();
    return s.startsWith('pv_boat_');
  }
  const id = String(boatOrId.id || '').trim().toLowerCase();
  const origem = String(boatOrId.origem || '').trim().toLowerCase();
  return id.startsWith('pv_boat_') || origem === 'passeios_vale';
}

export function isPartnerFuelEntity(ctx: {
  clienteId?: string | null;
  embarcacaoId?: string | null;
  origem?: string | null;
  metodoPagamento?: string | null;
  metadata?: any;
}): PartnerFuelType | null {
  const pm = String(ctx?.metodoPagamento || '').trim().toLowerCase();
  if (pm === 'fatura_passeios_vale') return 'passeios_vale';
  if (pm === 'fatura_mexicano') return 'mexicano';
  if (pm === 'fatura_pecas_servicos') return 'pecas_servicos';

  const metaParceiro = String(ctx?.metadata?.faturaParceiro || '').trim().toLowerCase();
  if (metaParceiro === 'passeios_vale') return 'passeios_vale';
  if (metaParceiro === 'mexicano') return 'mexicano';
  if (metaParceiro === 'pecas_servicos') return 'pecas_servicos';

  const origem = String(ctx?.origem || '').trim().toLowerCase();
  if (origem === 'passeios_vale' || isPasseiosValeBoat(ctx?.embarcacaoId) || isPasseiosValeClient(ctx?.clienteId)) {
    return 'passeios_vale';
  }
  if (origem === 'pecas_servicos' || isPecasServicosClient(ctx?.clienteId)) {
    return 'pecas_servicos';
  }
  if (origem === 'comercial' || isInternalMexicano(ctx?.clienteId)) {
    return 'mexicano';
  }
  return null;
}

export const getFuelPrice = (method: string, partnerPrices?: PartnerFuelPrices): number => {
  const normalized = String(method || '').toLowerCase().trim();
  if (normalized === 'debito') return FUEL_PRICES.cartao_debito;
  if (normalized === 'credito') return FUEL_PRICES.cartao_credito;
  if (normalized === 'fatura_passeios_vale') {
    const p = Number(partnerPrices?.passeios_vale);
    return Number.isFinite(p) && p > 0 ? p : FUEL_PRICES.fatura_passeios_vale;
  }
  if (normalized === 'fatura_mexicano') {
    const p = Number(partnerPrices?.mexicano);
    return Number.isFinite(p) && p > 0 ? p : FUEL_PRICES.fatura_mexicano;
  }
  if (normalized === 'fatura_pecas_servicos') {
    const p = Number(partnerPrices?.pecas_servicos);
    return Number.isFinite(p) && p > 0 ? p : FUEL_PRICES.fatura_pecas_servicos;
  }
  return FUEL_PRICES[normalized as FuelPaymentMethod] || 9;
};

export const getFuelPaymentLabel = (method: string): string => {
  const normalized = String(method || '').toLowerCase().trim();
  switch (normalized) {
    case '':
    case 'sem_cobranca':
    case 'pendente':
      return 'Sem cobrança (Conferir)';
    case 'dinheiro':
      return 'Dinheiro (Caixa Físico)';
    case 'cartao_credito':
    case 'credito':
      return 'Cartão de Crédito';
    case 'cartao_debito':
    case 'debito':
      return 'Cartão de Débito';
    case 'faturado':
      return 'Faturado / Administradora';
    case 'fatura_passeios_vale':
      return 'Fatura Passeios do Vale';
    case 'fatura_mexicano':
      return 'Fatura El Mexicano';
    case 'fatura_pecas_servicos':
      return 'Fatura Peças e Serviços';
    case 'pix':
    default:
      return 'PIX (Digital)';
  }
};

// ─── Configurações de UI ───────────────────────────────────────────────────
export const UI = {
  /** Duração padrão dos toasts em ms */
  TOAST_DURATION_MS: 3000,
  /** Intervalo de polling de dados do cliente em ms */
  CLIENT_POLL_INTERVAL_MS: 15000,
} as const;

// ─── Roles de Usuário ──────────────────────────────────────────────────────
export const USER_ROLES = {
  ADMIN: 'admin',
  MARINA: 'marina',
  MARINA_OPERADOR: 'marina_operador',
  MARINA_GERENTE: 'marina_gerente',
  FINANCEIRO: 'financeiro',
  PECAS_SERVICOS: 'pecas_servicos',
  COMERCIAL: 'comercial',
  CLIENT: 'client',
} as const;

export type UserRole = typeof USER_ROLES[keyof typeof USER_ROLES];

// ─── Entidade Interna El Mexicano (Cotista Padrão / Estoque Comercial) ────────
export const MEXICANO_INTERNAL_CLIENT_ID = 'cli_112';
export const DEFAULT_MEXICANO_CLIENT_ID = MEXICANO_INTERNAL_CLIENT_ID;
export const MEXICANO_INTERNAL_CLIENT_NAME = 'MEXICANO LANCHAS LTDA';
export const MEXICANO_INTERNAL_DISPLAY_NAME = 'El Mexicano';

/**
 * Verifica se um determinado ID ou nome refere-se à entidade interna El Mexicano.
 */
export function isInternalMexicano(clienteIdOrNome?: string | null): boolean {
  if (!clienteIdOrNome) return false;
  const s = String(clienteIdOrNome).trim().toLowerCase();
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

export const isMexicanoClient = (clientOrId?: any): boolean => {
  if (!clientOrId) return false;
  if (typeof clientOrId === 'string') return isInternalMexicano(clientOrId);
  return isInternalMexicano(clientOrId.id) || isInternalMexicano(clientOrId.nome);
};

// ─── Formatação de Nomes de Embarcações ─────────────────────────────────
/**
 * Formata o nome da embarcação para exibição comercial e em documentos.
 * Converte "M00", "M01", "M02", "M-00", "M 00" para "EL MEXICANO 00", "EL MEXICANO 01", etc.
 */
export function formatBoatName(nome?: any): string {
  if (nome === null || nome === undefined) return '';
  // Se for passado um objeto com propriedade nome (ex: objeto Embarcacao)
  const raw = typeof nome === 'object' && nome !== null && 'nome' in nome ? (nome as any).nome : nome;
  if (raw === null || raw === undefined) return '';
  const str = typeof raw === 'string' ? raw : String(raw);
  const trimmed = str.trim();
  const match = trimmed.match(/^M[-_\s]*(\d+)(.*)$/i);
  if (match) {
    const num = match[1];
    const rest = match[2] ? match[2] : '';
    return `EL MEXICANO ${num}${rest}`;
  }
  return trimmed;
}
