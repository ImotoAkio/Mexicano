import { parseAcessoriosSolicitados, getAcessoriosItems } from './acessoriosUtils';

export type ChecklistPhotoMode = 'required' | 'optional' | 'none';

export interface ChecklistAngleConfig {
  id: string;
  angleKey: string;
  name: string;
  description: string;
  enabled: boolean;
  required: boolean;
  isCustom?: boolean;
  allowMultiple?: boolean;
  minPhotos?: number;
}

export interface BoatChecklistItemConfig {
  id: string;
  label: string;
  required?: boolean;
  photoMode?: ChecklistPhotoMode;
  allowMultiplePhotos?: boolean;
  minPhotos?: number;
}

export interface ChecklistRulesOptions {
  requireObsOnIssue?: boolean;
  allowGallery?: boolean;
}

export interface ChecklistTemplateConfig {
  angles: ChecklistAngleConfig[];
  itensSeguranca: BoatChecklistItemConfig[];
  acessorios: BoatChecklistItemConfig[];
  options?: ChecklistRulesOptions;
}

export interface GlobalChecklistConfig {
  version: 2;
  lancha: ChecklistTemplateConfig;
  jet: ChecklistTemplateConfig;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BoatChecklistConfig {
  mode?: 'global' | 'custom';
  configured: boolean;
  angles?: ChecklistAngleConfig[];
  itensSeguranca: BoatChecklistItemConfig[];
  acessorios: BoatChecklistItemConfig[];
  options?: ChecklistRulesOptions;
}

export interface ResolvedBoatChecklistConfig extends BoatChecklistConfig {
  mode: 'global' | 'custom';
  angles: ChecklistAngleConfig[];
  options: Required<ChecklistRulesOptions>;
}

export interface ChecklistSafetyResultItem {
  id: string;
  label: string;
  photoUrl?: string;
  photoUrls?: string[];
  ok: boolean;
  required?: boolean;
  photoMode?: ChecklistPhotoMode;
  checked?: boolean;
  absent?: boolean;
}

export interface ChecklistAccessoryResultItem {
  id: string;
  label: string;
  checked: boolean;
  answered?: boolean;
  photoUrl?: string;
  photoUrls?: string[];
  required?: boolean;
  photoMode?: ChecklistPhotoMode;
  absent?: boolean;
}

export interface ChecklistStageEquipmentData {
  segurancaFotos: Record<string, string | string[]>;
  segurancaItens: ChecklistSafetyResultItem[];
  acessoriosChecks: Record<string, boolean>;
  acessoriosItens: ChecklistAccessoryResultItem[];
  updatedAt?: string;
}

export interface ChecklistEquipamentosPayload {
  version?: 2;
  // Campos legados mantidos para compatibilidade com visores e relatórios antigos
  coletes?: boolean;
  extintor?: boolean;
  cortaCorrente?: boolean;
  ancora?: boolean;
  documento?: boolean;
  boiaCircular?: boolean;
  primeirosSocorros?: boolean;
  som?: boolean;
  boias?: boolean;
  // Estrutura v2: segurança e acessórios com modo de foto e checagem configuráveis
  segurancaFotos?: Record<string, string | string[]>;
  segurancaItens?: ChecklistSafetyResultItem[];
  acessoriosChecks?: Record<string, boolean>;
  acessoriosItens?: ChecklistAccessoryResultItem[];
  porEtapa?: {
    descida?: ChecklistStageEquipmentData;
    subida?: ChecklistStageEquipmentData;
    avulso?: ChecklistStageEquipmentData;
  };
}

export const DEFAULT_CHECKLIST_OPTIONS: Required<ChecklistRulesOptions> = {
  requireObsOnIssue: false,
  allowGallery: true,
};

export const DEFAULT_ANGLE_CATALOG_JET: ChecklistAngleConfig[] = [
  { id: 'frente_superior', angleKey: 'frente_superior', name: 'Frente Parte Superior', description: 'Vista frontal superior do bico, capô e guidão', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'frente_inferior', angleKey: 'frente_inferior', name: 'Frente Parte Inferior (Casco)', description: 'Vista frontal inferior da quilha, olhal e casco', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'diagonal_esquerda_superior', angleKey: 'diagonal_esquerda_superior', name: 'Diagonal Esquerda Superior', description: 'Vista diagonal superior esquerda da embarcação', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'lateral_esquerda_superior', angleKey: 'lateral_esquerda_superior', name: 'Lateral Esquerda Superior', description: 'Costado superior esquerdo completo (bombordo)', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'lateral_esquerda_inferior', angleKey: 'lateral_esquerda_inferior', name: 'Lateral Esquerda Inferior (Casco)', description: "Casco inferior lateral esquerdo e linha d'água", enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'diagonal_direita_superior', angleKey: 'diagonal_direita_superior', name: 'Diagonal Direita Superior', description: 'Vista diagonal superior direita da embarcação', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'lateral_direita_superior', angleKey: 'lateral_direita_superior', name: 'Lateral Direita Superior', description: 'Costado superior direito completo (boreste)', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'lateral_direita_inferior', angleKey: 'lateral_direita_inferior', name: 'Lateral Direita Inferior', description: "Casco inferior lateral direito e linha d'água", enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'traseira_superior', angleKey: 'traseira_superior', name: 'Traseira Superior', description: 'Plataforma de popa, banco e alça traseira', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'traseira_inferior', angleKey: 'traseira_inferior', name: 'Traseira Inferior', description: 'Bocal de turbina, grade, ré e casco traseiro', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'painel', angleKey: 'painel', name: 'Painel', description: 'Display, instrumentos, botões e guidão', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'porta_objetos', angleKey: 'porta_objetos', name: 'Porta-Objetos', description: 'Compartimento porta-objetos aberto', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
  { id: 'bau', angleKey: 'bau', name: 'Baú', description: 'Compartimento dianteiro (baú) aberto', enabled: true, required: true, allowMultiple: false, minPhotos: 1 },
];

export const DEFAULT_ANGLE_CATALOG_LANCHA: ChecklistAngleConfig[] = [
  { id: 'frente_proa', angleKey: 'frente_proa', name: 'Proa (Bico e Convés Frontal)', description: 'Proa, bico, solário frontal e olhal (tire quantas fotos precisar)', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'lat_esquerda', angleKey: 'lat_esquerda', name: 'Lateral Esquerda (Bombordo)', description: 'Costado bombordo completo — pode tirar fotos da proa à popa', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'lat_direita', angleKey: 'lat_direita', name: 'Lateral Direita (Boreste)', description: 'Costado boreste completo — pode tirar fotos da proa à popa', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'traseira_popa', angleKey: 'traseira_popa', name: 'Popa, Plataforma e Motor', description: 'Plataforma de popa, motores, rabeta, hélice e escada', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'interior_estofamento', angleKey: 'interior_estofamento', name: 'Interior, Bancos e Estofamento', description: 'Estofados, piso, área gourmet, targa e toldo', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'painel', angleKey: 'painel', name: 'Painel de Comando e Eletrônica', description: 'Instrumentos, manetes, som, rádio e chaves', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'casco_inferior', angleKey: 'casco_inferior', name: 'Casco Inferior e Hélice', description: "Fundo do casco, quilha, leme, hélice e linha d'água", enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
  { id: 'porta_objetos', angleKey: 'porta_objetos', name: 'Cabine e Compartimentos', description: 'Cabine, paióis, porão e compartimentos abertos', enabled: true, required: true, allowMultiple: true, minPhotos: 1 },
];

export const LEGACY_ANGLE_LABELS: Record<string, string> = {
  frente: 'Frente',
  traseira: 'Traseira',
  lat_esquerda: 'Lateral Esquerda (Bombordo)',
  lat_direita: 'Lateral Direita (Boreste)',
  casco_inferior: 'Casco Inferior',
  casco_traseiro: 'Casco Traseiro',
  frente_conves: 'Frente - Convés',
  traseira_plataforma: 'Traseira - Plataforma',
  lat_esq_proa: 'Lat. Esq - Proa',
  lat_esq_popa: 'Lat. Esq - Popa',
  lat_dir_proa: 'Lat. Dir - Proa',
  lat_dir_popa: 'Lat. Dir - Popa',
};

export const SAFETY_EQUIPMENT_CATALOG_LANCHA: BoatChecklistItemConfig[] = [
  { id: 'coletes', label: 'Coletes Salva-Vidas' },
  { id: 'boiaCircular', label: 'Boia Circular com Retinida' },
  { id: 'extintor', label: 'Extintor de Incêndio' },
  { id: 'ancoraPrincipal', label: 'Âncora Principal (com Corrente/Cabo)' },
  { id: 'ancoraSecundaria', label: 'Âncora Secundária (Reserva)' },
  { id: 'cortaCorrente', label: 'Chave de Segurança / Corta-Corrente' },
  { id: 'documento', label: 'Documentação / TIE a Bordo' },
  { id: 'primeirosSocorros', label: 'Kit de Primeiros Socorros' },
  { id: 'bombaPorao', label: 'Bomba de Porão' },
  { id: 'sinalizadores', label: 'Sinalizadores / Pirotécnicos' },
  { id: 'radioVhf', label: 'Rádio VHF' },
  { id: 'som', label: 'Aparelho de Som / Controle' },
];

export const DEFAULT_LANCHA_SAFETY_IDS: string[] = [
  'coletes',
  'boiaCircular',
  'extintor',
  'ancoraPrincipal',
  'ancoraSecundaria',
  'cortaCorrente',
  'documento',
];

export const SAFETY_EQUIPMENT_CATALOG_JET: BoatChecklistItemConfig[] = [
  { id: 'coletes', label: 'Coletes Salva-Vidas' },
  { id: 'cortaCorrente', label: 'Chave de Segurança / Corta-Corrente' },
  { id: 'documento', label: 'Documentação / TIE a Bordo' },
  { id: 'ancoraCorda', label: 'Âncora e Corda' },
  { id: 'cordaReboque', label: 'Corda de Reboque / Amarração' },
];

export const DEFAULT_JET_SAFETY_IDS: string[] = [
  'coletes',
  'cortaCorrente',
  'documento',
];

export const ACCESSORIES_CATALOG_LANCHA: BoatChecklistItemConfig[] = [
  { id: 'som', label: 'Aparelho de Som / Controle' },
  { id: 'mesa', label: 'Mesa' },
  { id: 'cadeiras', label: 'Cadeiras / Bancos' },
  { id: 'churrasqueira', label: 'Churrasqueira' },
  { id: 'tenda', label: 'Tenda / Toldo / Capota' },
  { id: 'cooler', label: 'Cooler / Caixa Térmica' },
  { id: 'ducha', label: 'Ducha de Água Doce' },
  { id: 'solario', label: 'Solário / Colchonete' },
  { id: 'escada', label: 'Escada de Banho' },
  { id: 'defensas', label: 'Defensas / Cabos' },
  { id: 'tapeteFlutuante', label: 'Tapete Flutuante' },
  { id: 'gelo', label: 'Gelo' },
];

export const ACCESSORIES_CATALOG_JET: BoatChecklistItemConfig[] = [
  { id: 'somJet', label: 'Som Bluetooth / Caixa de Som' },
  { id: 'capaJet', label: 'Capa de Proteção' },
  { id: 'defensasJet', label: 'Defensas de Jet' },
  { id: 'coolerJet', label: 'Cooler / Bolsa Térmica' },
  { id: 'escadaJet', label: 'Escada de Reembarque' },
  { id: 'boiaRebocavel', label: 'Boia Rebocável / Cabo' },
];

function dedupeCatalog(lists: BoatChecklistItemConfig[][]): BoatChecklistItemConfig[] {
  const seen = new Set<string>();
  const out: BoatChecklistItemConfig[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
  }
  return out;
}

export const SAFETY_EQUIPMENT_CATALOG: BoatChecklistItemConfig[] = dedupeCatalog([
  SAFETY_EQUIPMENT_CATALOG_LANCHA,
  SAFETY_EQUIPMENT_CATALOG_JET,
  [{ id: 'ancora', label: 'Âncora, Corrente e Cabos' }],
]);

export const NORMAL_ACCESSORIES_CATALOG: BoatChecklistItemConfig[] = dedupeCatalog([
  ACCESSORIES_CATALOG_LANCHA,
  ACCESSORIES_CATALOG_JET,
]);

export function getSafetyCatalogForBoatType(isJetSki: boolean): BoatChecklistItemConfig[] {
  return isJetSki ? SAFETY_EQUIPMENT_CATALOG_JET : SAFETY_EQUIPMENT_CATALOG_LANCHA;
}

export function getAccessoriesCatalogForBoatType(isJetSki: boolean): BoatChecklistItemConfig[] {
  return isJetSki ? ACCESSORIES_CATALOG_JET : ACCESSORIES_CATALOG_LANCHA;
}

export const LEGACY_SAFETY_LABELS: Record<string, string> = {
  coletes: 'Coletes Salva-Vidas',
  extintor: 'Extintor de Incêndio',
  cortaCorrente: 'Corta-Corrente',
  ancora: 'Âncora e Cabos',
  ancoraPrincipal: 'Âncora Principal',
  ancoraSecundaria: 'Âncora Secundária',
  ancoraCorda: 'Âncora e Corda',
  documento: 'Documentação / TIE',
  boiaCircular: 'Boia Circular',
  primeirosSocorros: 'Primeiros Socorros',
  boias: 'Boias',
  som: 'Aparelho de Som',
};

export function slugifyChecklistItemId(label: string, prefix: 'seg' | 'acc' | 'ang'): string {
  const clean = String(label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `${prefix}_${clean || Date.now().toString(36)}`;
}

function clampMinPhotos(val: unknown, fallback = 1): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(10, Math.floor(n));
}

function normalizePhotoMode(rawMode: any, fallback: ChecklistPhotoMode): ChecklistPhotoMode {
  if (rawMode === 'required' || rawMode === 'optional' || rawMode === 'none') {
    return rawMode;
  }
  return fallback;
}

function sanitizeChecklistItems(
  list: any,
  defaults: { required: boolean; photoMode: ChecklistPhotoMode }
): BoatChecklistItemConfig[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: BoatChecklistItemConfig[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    const label = String(item.label || '').trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    const required = typeof item.required === 'boolean' ? item.required : defaults.required;
    const photoMode = normalizePhotoMode(item.photoMode, defaults.photoMode);
    const allowMultiplePhotos =
      typeof item.allowMultiplePhotos === 'boolean' ? item.allowMultiplePhotos : true;
    const minPhotos = clampMinPhotos(item.minPhotos, 1);
    out.push({ id, label, required, photoMode, allowMultiplePhotos, minPhotos });
  }
  return out;
}

function sanitizeChecklistAngles(list: any, isJetSki: boolean): ChecklistAngleConfig[] {
  const defaultCatalog = isJetSki ? DEFAULT_ANGLE_CATALOG_JET : DEFAULT_ANGLE_CATALOG_LANCHA;
  if (!Array.isArray(list)) {
    return defaultCatalog.map((a) => ({ ...a }));
  }
  const catalogByKey = new Map(defaultCatalog.map((a) => [a.angleKey, a]));
  const seen = new Set<string>();
  const out: ChecklistAngleConfig[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const angleKey = String(item.angleKey || item.id || '').trim();
    const fallbackDef = catalogByKey.get(angleKey);
    const name = String(item.name || fallbackDef?.name || LEGACY_ANGLE_LABELS[angleKey] || '').trim();
    if (!angleKey || !name || seen.has(angleKey)) continue;
    seen.add(angleKey);
    const enabled = typeof item.enabled === 'boolean' ? item.enabled : true;
    const required = typeof item.required === 'boolean' ? item.required : true;
    const allowMultiple =
      typeof item.allowMultiple === 'boolean'
        ? item.allowMultiple
        : fallbackDef?.allowMultiple ?? !isJetSki;
    const minPhotos = clampMinPhotos(item.minPhotos, fallbackDef?.minPhotos ?? 1);
    out.push({
      id: String(item.id || angleKey).trim(),
      angleKey,
      name,
      description: String(item.description ?? fallbackDef?.description ?? '').trim(),
      enabled,
      required,
      isCustom: typeof item.isCustom === 'boolean' ? item.isCustom : !fallbackDef,
      allowMultiple,
      minPhotos: allowMultiple ? minPhotos : 1,
    });
  }

  return out;
}

export function normalizeChecklistOptions(raw: any): Required<ChecklistRulesOptions> {
  return {
    requireObsOnIssue: Boolean(raw?.requireObsOnIssue),
    allowGallery: raw?.allowGallery !== false,
  };
}

export function getDefaultChecklistTemplate(isJetSki: boolean): ChecklistTemplateConfig {
  const angles = (isJetSki ? DEFAULT_ANGLE_CATALOG_JET : DEFAULT_ANGLE_CATALOG_LANCHA).map((a) => ({
    ...a,
  }));

  if (isJetSki) {
    return {
      angles,
      itensSeguranca: [],
      acessorios: [],
      options: { ...DEFAULT_CHECKLIST_OPTIONS },
    };
  }

  const safetyById = new Map(SAFETY_EQUIPMENT_CATALOG_LANCHA.map((i) => [i.id, i]));
  const itensSeguranca: BoatChecklistItemConfig[] = DEFAULT_LANCHA_SAFETY_IDS.flatMap((id) => {
    const found = safetyById.get(id);
    return found
      ? [
          {
            ...found,
            required: true,
            photoMode: 'required' as ChecklistPhotoMode,
            allowMultiplePhotos: true,
            minPhotos: 1,
          },
        ]
      : [];
  });

  return {
    angles,
    itensSeguranca,
    acessorios: [],
    options: { ...DEFAULT_CHECKLIST_OPTIONS },
  };
}

export function getDefaultGlobalChecklistConfig(): GlobalChecklistConfig {
  return {
    version: 2,
    lancha: getDefaultChecklistTemplate(false),
    jet: getDefaultChecklistTemplate(true),
  };
}

export function normalizeChecklistTemplate(raw: any, isJetSki: boolean): ChecklistTemplateConfig {
  if (!raw || typeof raw !== 'object') {
    return getDefaultChecklistTemplate(isJetSki);
  }
  return {
    angles: sanitizeChecklistAngles(raw.angles, isJetSki),
    itensSeguranca: sanitizeChecklistItems(raw.itensSeguranca, {
      required: true,
      photoMode: 'required',
    }),
    acessorios: sanitizeChecklistItems(raw.acessorios, {
      required: false,
      photoMode: 'none',
    }),
    options: normalizeChecklistOptions(raw.options),
  };
}

export function normalizeGlobalChecklistConfig(raw: any): GlobalChecklistConfig {
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return getDefaultGlobalChecklistConfig();
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return getDefaultGlobalChecklistConfig();
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return getDefaultGlobalChecklistConfig();
  }
  return {
    version: 2,
    lancha: normalizeChecklistTemplate(parsed.lancha, false),
    jet: normalizeChecklistTemplate(parsed.jet, true),
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : undefined,
  };
}

export function isBoatUsingCustomChecklist(boat: any): boolean {
  const rawConfig = boat?.acessorios?.checklistConfig;
  if (!rawConfig || typeof rawConfig !== 'object') return false;
  if (rawConfig.mode === 'custom') return true;
  if (rawConfig.mode === 'global') return false;
  return rawConfig.configured === true;
}

function getLegacyBoatAccessories(boat: any): BoatChecklistItemConfig[] {
  const accById = new Map(ACCESSORIES_CATALOG_LANCHA.map((i) => [i.id, i]));
  const legacyAcc = boat?.acessorios || {};
  const acessorios: BoatChecklistItemConfig[] = [];
  const pushAcc = (id: string) => {
    const found = accById.get(id);
    if (found && !acessorios.some((a) => a.id === id)) {
      acessorios.push({
        ...found,
        required: false,
        photoMode: 'none',
        allowMultiplePhotos: true,
        minPhotos: 1,
      });
    }
  };

  if (legacyAcc.mesa) pushAcc('mesa');
  if (legacyAcc.bancosCadeiras) pushAcc('cadeiras');
  if (legacyAcc.churrasqueira) pushAcc('churrasqueira');
  if (legacyAcc.tenda) pushAcc('tenda');
  if (legacyAcc.som || boat?.temSom) pushAcc('som');
  if (legacyAcc.ducha) pushAcc('ducha');
  if (legacyAcc.solario) pushAcc('solario');

  return acessorios;
}

/**
 * Resolve a configuração efetiva de checklist para uma embarcação.
 * Combina o padrão global (Lancha ou Jet Ski) com eventual personalização por embarcação,
 * preservando retrocompatibilidade para cadastros e acessórios legados.
 */
export function resolveBoatChecklistConfig(
  boat: any,
  isJetSki: boolean,
  globalConfig?: GlobalChecklistConfig | null
): ResolvedBoatChecklistConfig {
  const globalTemplate = globalConfig
    ? normalizeChecklistTemplate(isJetSki ? globalConfig.jet : globalConfig.lancha, isJetSki)
    : getDefaultChecklistTemplate(isJetSki);

  const rawConfig = boat?.acessorios?.checklistConfig;

  if (isBoatUsingCustomChecklist(boat) && rawConfig && typeof rawConfig === 'object') {
    const angles = Array.isArray(rawConfig.angles)
      ? sanitizeChecklistAngles(rawConfig.angles, isJetSki)
      : globalTemplate.angles.map((a) => ({ ...a }));

    const itensSeguranca = sanitizeChecklistItems(rawConfig.itensSeguranca, {
      required: true,
      photoMode: 'required',
    });
    const acessorios = sanitizeChecklistItems(rawConfig.acessorios, {
      required: false,
      photoMode: 'none',
    });
    const options = normalizeChecklistOptions({
      ...globalTemplate.options,
      ...(rawConfig.options || {}),
    });

    return {
      mode: 'custom',
      configured: true,
      angles,
      itensSeguranca,
      acessorios,
      options,
    };
  }

  let acessorios = globalTemplate.acessorios.map((a) => ({ ...a }));
  if (!globalConfig?.updatedAt && !isJetSki && acessorios.length === 0 && boat) {
    acessorios = getLegacyBoatAccessories(boat);
  }

  return {
    mode: 'global',
    configured: false,
    angles: globalTemplate.angles.map((a) => ({ ...a })),
    itensSeguranca: globalTemplate.itensSeguranca.map((s) => ({ ...s })),
    acessorios,
    options: normalizeChecklistOptions(globalTemplate.options),
  };
}

export function getBoatChecklistEditorValue(
  boat: any,
  isJetSki: boolean,
  globalConfig?: GlobalChecklistConfig | null
): BoatChecklistConfig {
  if (isBoatUsingCustomChecklist(boat)) {
    const resolved = resolveBoatChecklistConfig(boat, isJetSki, globalConfig);
    return {
      mode: 'custom',
      configured: true,
      angles: resolved.angles,
      itensSeguranca: resolved.itensSeguranca,
      acessorios: resolved.acessorios,
      options: resolved.options,
    };
  }
  return {
    mode: 'global',
    configured: false,
    itensSeguranca: [],
    acessorios: [],
  };
}

export function formatChecklistAngleLabel(
  key: string,
  globalConfig?: GlobalChecklistConfig | null,
  boatAngles?: ChecklistAngleConfig[]
): string {
  const lookup = String(key || '').trim();
  if (!lookup) return '';

  const sources: Array<ChecklistAngleConfig[] | undefined> = [
    boatAngles,
    globalConfig?.lancha?.angles,
    globalConfig?.jet?.angles,
    DEFAULT_ANGLE_CATALOG_LANCHA,
    DEFAULT_ANGLE_CATALOG_JET,
  ];

  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    const found = list.find((a) => a.angleKey === lookup || a.id === lookup);
    if (found?.name) return found.name;
  }

  if (LEGACY_ANGLE_LABELS[lookup]) {
    return LEGACY_ANGLE_LABELS[lookup];
  }

  return lookup
    .replace(/^ang_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

export function getChecklistAngleOrder(globalConfig?: GlobalChecklistConfig | null): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const push = (k?: string) => {
    if (!k || seen.has(k)) return;
    seen.add(k);
    keys.push(k);
  };

  globalConfig?.lancha?.angles?.forEach((a) => push(a.angleKey));
  globalConfig?.jet?.angles?.forEach((a) => push(a.angleKey));
  DEFAULT_ANGLE_CATALOG_LANCHA.forEach((a) => push(a.angleKey));
  DEFAULT_ANGLE_CATALOG_JET.forEach((a) => push(a.angleKey));
  Object.keys(LEGACY_ANGLE_LABELS).forEach((k) => push(k));

  return keys;
}

/* ──────────────────────────────────────────────
   HELPERS UNIVERSAIS MULTI-FOTO (RETROCOMPATÍVEIS)
   ────────────────────────────────────────────── */

export function normalizePhotoValueToList(val: unknown): string[] {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed && !trimmed.startsWith('blob:') ? [trimmed] : [];
  }
  if (Array.isArray(val)) {
    return val
      .filter((u): u is string => typeof u === 'string')
      .map((u) => u.trim())
      .filter((u) => u.length > 0 && !u.startsWith('blob:'));
  }
  return [];
}

export function normalizePhotosRecordToArrays(record: any): Record<string, string[]> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, val] of Object.entries(record)) {
    const list = normalizePhotoValueToList(val);
    if (list.length > 0) out[k] = list;
  }
  return out;
}

export function serializePhotosRecord(
  map: Record<string, string[]>
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, list] of Object.entries(map || {})) {
    const clean = normalizePhotoValueToList(list);
    if (clean.length === 1) out[k] = clean[0];
    else if (clean.length > 1) out[k] = clean;
  }
  return out;
}

export function parseChecklistPhotosWithLabels(
  fotosStr: any,
  extras: any = [],
  globalConfig?: GlobalChecklistConfig | null,
  boatAngles?: ChecklistAngleConfig[]
): { label: string; url: string }[] {
  const arr: { label: string; url: string }[] = [];
  const order = getChecklistAngleOrder(globalConfig);

  const extractFromValue = (val: any) => {
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach((u, i) => {
        if (typeof u === 'string' && u.trim().length > 0 && !u.startsWith('blob:')) {
          arr.push({ label: `Foto ${i + 1}`, url: u.trim() });
        }
      });
    } else if (typeof val === 'object') {
      Object.entries(val)
        .sort(([a], [b]) => {
          const idxA = order.indexOf(a);
          const idxB = order.indexOf(b);
          return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
        })
        .forEach(([k, v]) => {
          const urls = normalizePhotoValueToList(v);
          const baseLabel = formatChecklistAngleLabel(k, globalConfig, boatAngles);
          if (urls.length === 1) {
            arr.push({ label: baseLabel, url: urls[0] });
          } else if (urls.length > 1) {
            urls.forEach((u, idx) => {
              arr.push({ label: `${baseLabel} (${idx + 1}/${urls.length})`, url: u });
            });
          }
        });
    } else if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return;
      try {
        const parsed = JSON.parse(trimmed);
        extractFromValue(parsed);
      } catch {
        trimmed
          .split(',')
          .map((f) => f.trim())
          .filter((f) => f.length > 0 && !f.startsWith('blob:'))
          .forEach((u, i) => {
            arr.push({ label: `Foto ${i + 1}`, url: u });
          });
      }
    }
  };

  extractFromValue(fotosStr);

  if (Array.isArray(extras)) {
    extras.forEach((url, i) => {
      if (typeof url === 'string' && url.trim().length > 0 && !url.startsWith('blob:')) {
        arr.push({ label: `Extra ${i + 1}`, url: url.trim() });
      }
    });
  }

  return arr;
}

export function countChecklistPhotos(fotosStr: any, extras: any = []): number {
  let mainCount = 0;
  if (Array.isArray(fotosStr)) {
    mainCount = fotosStr.filter((u) => typeof u === 'string' && u.trim().length > 0).length;
  } else if (fotosStr && typeof fotosStr === 'object') {
    for (const v of Object.values(fotosStr)) {
      mainCount += normalizePhotoValueToList(v).length;
    }
  } else if (typeof fotosStr === 'string' && fotosStr.trim()) {
    try {
      return countChecklistPhotos(JSON.parse(fotosStr), extras);
    } catch {
      mainCount = fotosStr
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0).length;
    }
  }

  const extrasCount = Array.isArray(extras)
    ? extras.filter((u) => typeof u === 'string' && u.trim().length > 0).length
    : 0;

  return mainCount + extrasCount;
}

/**
 * Retorna exclusivamente os acessórios solicitados pelo cliente na confirmação da reserva,
 * herdando regras (foto, obrigatoriedade, múltiplas fotos) do template configurado quando existir.
 */
export function resolveRequestedAccessoryItems(
  reserva: any,
  configuredAccessories: BoatChecklistItemConfig[] = []
): BoatChecklistItemConfig[] {
  const parsed = parseAcessoriosSolicitados(reserva?.acessoriosSolicitados);
  const requested = getAcessoriosItems(parsed);
  if (requested.length === 0) return [];

  const lookupMap: Record<
    'tenda' | 'mesa' | 'churrasqueira' | 'bancos' | 'gelo',
    { canonicalId: string; lookupIds: string[] }
  > = {
    tenda: { canonicalId: 'tenda', lookupIds: ['tenda'] },
    mesa: { canonicalId: 'mesa', lookupIds: ['mesa'] },
    churrasqueira: { canonicalId: 'churrasqueira', lookupIds: ['churrasqueira'] },
    bancos: { canonicalId: 'cadeiras', lookupIds: ['cadeiras', 'bancos', 'bancosCadeiras'] },
    gelo: { canonicalId: 'gelo', lookupIds: ['gelo'] },
  };

  return requested.map((badge) => {
    const spec = lookupMap[badge.key];
    const matchedConfig = configuredAccessories.find((cfg) => spec.lookupIds.includes(cfg.id));
    return {
      id: matchedConfig?.id || spec.canonicalId,
      label: badge.label,
      required: typeof matchedConfig?.required === 'boolean' ? matchedConfig.required : true,
      photoMode: normalizePhotoMode(matchedConfig?.photoMode, 'optional'),
      allowMultiplePhotos:
        typeof matchedConfig?.allowMultiplePhotos === 'boolean'
          ? matchedConfig.allowMultiplePhotos
          : true,
      minPhotos: clampMinPhotos(matchedConfig?.minPhotos, 1),
    };
  });
}

/**
 * Extrai as fotos de segurança e checks de acessórios da etapa sendo editada.
 * Para subida sem registro próprio prévio, começa limpo para validar o retorno.
 */
export function extractStageEquipmentFromReserva(
  reserva: any,
  tipo: string
): { safetyFotos: Record<string, string[]>; acessoriosChecks: Record<string, boolean> } {
  const eq = reserva?.checklistEquipamentos;
  if (!eq || typeof eq !== 'object') {
    return { safetyFotos: {}, acessoriosChecks: {} };
  }

  const stageKey = tipo === 'descida' || tipo === 'subida' || tipo === 'avulso' ? tipo : undefined;
  if (stageKey && eq.porEtapa && eq.porEtapa[stageKey]) {
    const stageData = eq.porEtapa[stageKey];
    return {
      safetyFotos: normalizePhotosRecordToArrays(stageData.segurancaFotos),
      acessoriosChecks: { ...(stageData.acessoriosChecks || {}) },
    };
  }

  if (tipo === 'subida') {
    return { safetyFotos: {}, acessoriosChecks: {} };
  }

  return {
    safetyFotos: normalizePhotosRecordToArrays(eq.segurancaFotos),
    acessoriosChecks: { ...(eq.acessoriosChecks || {}) },
  };
}

export function buildChecklistEquipamentosPayload(params: {
  safetyItems: BoatChecklistItemConfig[];
  accessoryItems: BoatChecklistItemConfig[];
  safetyFotos: Record<string, string | string[]>;
  acessoriosChecks: Record<string, boolean>;
}): ChecklistEquipamentosPayload {
  const cleanFotosArrays: Record<string, string[]> = {};
  const cleanChecks: Record<string, boolean> = {};

  const getCleanPhotoUrls = (id: string): string[] => {
    const urls = normalizePhotoValueToList(params.safetyFotos[id]);
    if (urls.length > 0) cleanFotosArrays[id] = urls;
    return urls;
  };

  const segurancaItens: ChecklistSafetyResultItem[] = params.safetyItems.map((item) => {
    const photoMode = normalizePhotoMode(item.photoMode, 'required');
    const required = typeof item.required === 'boolean' ? item.required : true;
    const minPhotos = clampMinPhotos(item.minPhotos, 1);
    const urls = getCleanPhotoUrls(item.id);
    const photoUrl = urls[0];
    const photoUrls = urls.length > 0 ? urls : undefined;

    if (photoMode === 'required') {
      const isAbsent = params.acessoriosChecks[item.id] === false && urls.length === 0;
      if (isAbsent) {
        cleanChecks[item.id] = false;
      }
      return {
        id: item.id,
        label: item.label,
        photoUrl,
        photoUrls,
        ok: !isAbsent && urls.length >= minPhotos,
        required,
        photoMode,
        checked: isAbsent ? false : undefined,
        absent: isAbsent || undefined,
      };
    }

    const answered = item.id in params.acessoriosChecks;
    const checked = answered ? Boolean(params.acessoriosChecks[item.id]) : undefined;
    if (answered) {
      cleanChecks[item.id] = Boolean(checked);
    }
    const ok = answered ? Boolean(checked) : !required;

    return {
      id: item.id,
      label: item.label,
      photoUrl,
      photoUrls,
      ok,
      required,
      photoMode,
      checked,
      absent: answered && !checked ? true : undefined,
    };
  });

  const acessoriosItens: ChecklistAccessoryResultItem[] = params.accessoryItems.map((item) => {
    const photoMode = normalizePhotoMode(item.photoMode, 'none');
    const required = typeof item.required === 'boolean' ? item.required : false;
    const minPhotos = clampMinPhotos(item.minPhotos, 1);
    const urls = getCleanPhotoUrls(item.id);
    const photoUrl = urls[0];
    const photoUrls = urls.length > 0 ? urls : undefined;

    if (photoMode === 'required') {
      const isAbsent = params.acessoriosChecks[item.id] === false && urls.length === 0;
      if (isAbsent) {
        cleanChecks[item.id] = false;
      }
      const hasEnoughPhotos = !isAbsent && urls.length >= minPhotos;
      return {
        id: item.id,
        label: item.label,
        checked: hasEnoughPhotos,
        answered: isAbsent || urls.length > 0,
        photoUrl,
        photoUrls,
        required,
        photoMode,
        absent: isAbsent || undefined,
      };
    }

    const answered = item.id in params.acessoriosChecks;
    const checked = answered ? Boolean(params.acessoriosChecks[item.id]) : false;
    if (answered) {
      cleanChecks[item.id] = checked;
    }

    return {
      id: item.id,
      label: item.label,
      checked,
      answered,
      photoUrl,
      photoUrls,
      required,
      photoMode,
      absent: answered && !checked ? true : undefined,
    };
  });

  const legacyBooleans: Partial<ChecklistEquipamentosPayload> = {};
  const legacyKeys = [
    'coletes',
    'extintor',
    'cortaCorrente',
    'ancora',
    'documento',
    'boiaCircular',
    'primeirosSocorros',
  ] as const;

  for (const k of legacyKeys) {
    const matched = segurancaItens.find((it) => it.id === k);
    if (matched) {
      legacyBooleans[k] = matched.ok;
    }
  }
  const somAcc = acessoriosItens.find((it) => it.id === 'som');
  if (somAcc) {
    legacyBooleans.som = somAcc.checked;
  }
  const boiaAcc = segurancaItens.find((it) => it.id === 'boiaCircular');
  if (boiaAcc) {
    legacyBooleans.boias = boiaAcc.ok;
  }

  return {
    version: 2,
    ...legacyBooleans,
    segurancaFotos: serializePhotosRecord(cleanFotosArrays),
    segurancaItens,
    acessoriosChecks: cleanChecks,
    acessoriosItens,
  };
}

export function mergeChecklistEquipamentosByStage(
  existing: any,
  tipo: 'descida' | 'subida' | 'avulso' | 'saida' | 'retorno',
  incoming?: ChecklistEquipamentosPayload
): ChecklistEquipamentosPayload | undefined {
  if (!incoming) return existing;

  const existingPorEtapa =
    existing && typeof existing === 'object' && existing.porEtapa && typeof existing.porEtapa === 'object'
      ? { ...existing.porEtapa }
      : {};

  const stageKey = tipo === 'descida' || tipo === 'subida' || tipo === 'avulso' ? tipo : 'avulso';
  existingPorEtapa[stageKey] = {
    segurancaFotos: { ...(incoming.segurancaFotos || {}) },
    segurancaItens: Array.isArray(incoming.segurancaItens) ? [...incoming.segurancaItens] : [],
    acessoriosChecks: { ...(incoming.acessoriosChecks || {}) },
    acessoriosItens: Array.isArray(incoming.acessoriosItens) ? [...incoming.acessoriosItens] : [],
    updatedAt: new Date().toISOString(),
  };

  return {
    ...incoming,
    porEtapa: existingPorEtapa,
  };
}

export function getChecklistFailedLabels(eq: any): string[] {
  if (!eq || typeof eq !== 'object') return [];

  if (eq.version === 2 || Array.isArray(eq.segurancaItens) || Array.isArray(eq.acessoriosItens)) {
    const failed: string[] = [];
    if (Array.isArray(eq.segurancaItens)) {
      for (const item of eq.segurancaItens) {
        if (!item || !item.label) continue;
        const photoMode = item.photoMode as ChecklistPhotoMode | undefined;
        if (item.absent || (photoMode === 'required' && item.checked === false)) {
          failed.push(`${item.label} (ausente)`);
        } else if (photoMode === 'none' || photoMode === 'optional') {
          if (item.checked === false) {
            failed.push(`${item.label} (ausente/avaria)`);
          } else if (item.required && item.checked === undefined) {
            failed.push(`${item.label} (não conferido)`);
          }
        } else if (!item.ok && item.required !== false) {
          failed.push(`${item.label} (sem foto)`);
        }
      }
    }
    if (Array.isArray(eq.acessoriosItens)) {
      for (const item of eq.acessoriosItens) {
        if (!item || !item.label) continue;
        const photoMode = item.photoMode as ChecklistPhotoMode | undefined;
        const hasAnyPhoto = Boolean(item.photoUrl) || (Array.isArray(item.photoUrls) && item.photoUrls.length > 0);
        if (item.absent || (photoMode === 'required' && item.answered && !hasAnyPhoto && !item.checked)) {
          failed.push(`${item.label} (ausente)`);
        } else if (photoMode === 'required') {
          if ((!hasAnyPhoto || !item.checked) && item.required !== false) {
            failed.push(`${item.label} (sem foto)`);
          }
        } else if (item.answered !== undefined) {
          if (item.answered && !item.checked) {
            failed.push(`${item.label} (ausente/falta)`);
          } else if (item.required && !item.answered) {
            failed.push(`${item.label} (não conferido)`);
          }
        } else if (!item.checked) {
          failed.push(`${item.label} (não conferido)`);
        }
      }
    }
    return failed;
  }

  const failedLegacy: string[] = [];
  for (const [key, label] of Object.entries(LEGACY_SAFETY_LABELS)) {
    if (eq[key] === false) {
      failedLegacy.push(label);
    }
  }
  return failedLegacy;
}

export function hasChecklistEquipmentIssues(eq: any): boolean {
  return getChecklistFailedLabels(eq).length > 0;
}
