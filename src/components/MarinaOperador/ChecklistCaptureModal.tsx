import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Camera,
  ImagePlus,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Eye,
  ShieldCheck,
  FileText,
  AlertTriangle,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  LayoutGrid,
  Maximize2,
  WifiOff,
  CheckCheck,
  Pencil,
  Cloud,
  Package,
  Layers,
  Ban,
} from 'lucide-react';
import { prepareChecklistPhoto, uploadPhotoToStorage } from '../../utils/checklistStorage';
import { getBoatCode, isJetSkiBoat } from '../../utils/boatUtils';
import {
  ChecklistEquipamentosPayload,
  BoatChecklistItemConfig,
  ChecklistPhotoMode,
  resolveBoatChecklistConfig,
  resolveRequestedAccessoryItems,
  extractStageEquipmentFromReserva,
  buildChecklistEquipamentosPayload,
  normalizePhotosRecordToArrays,
  serializePhotosRecord,
} from '../../utils/checklistConfig';
import { useChecklistGlobalConfig } from '../../hooks/useChecklistGlobalConfig';
import {
  ChecklistTipo,
  ChecklistSafetyItems,
  DraftExtraItem,
  ChecklistDraftRecord,
  DraftLookupParams,
  buildChecklistDraftKey,
  buildAngleBlobKey,
  buildAnglePhotoBlobKey,
  buildSafetyBlobKey,
  buildSafetyPhotoBlobKey,
  buildExtraBlobKey,
  saveDraftBlob,
  getDraftBlob,
  deleteDraftBlob,
  saveChecklistDraft,
  saveChecklistDraftSync,
  loadChecklistDraftSync,
  findChecklistDraftLocal,
  fetchChecklistDraftFromServer,
  syncChecklistDraftToServer,
  mergeChecklistDrafts,
  deleteChecklistDraftEverywhere,
  isDraftNonEmpty,
  slimSnapshotReserva,
  slimSnapshotEmbarcacao,
  setActiveChecklistSession,
} from '../../utils/checklistDraftStore';

import frenteSuperiorJet from '../../assets/images/checklist/jet/frente-superior.webp';
import frenteInferiorJet from '../../assets/images/checklist/jet/frente-inferior.webp';
import diagonalEsquerdaSuperiorJet from '../../assets/images/checklist/jet/diagonal-esquerda-superior.webp';
import lateralEsquerdaSuperiorJet from '../../assets/images/checklist/jet/lateral-esquerda-superior.webp';
import lateralEsquerdaInferiorJet from '../../assets/images/checklist/jet/lateral-esquerda-inferior.webp';
import diagonalDireitaSuperiorJet from '../../assets/images/checklist/jet/diagonal-direita-superior.webp';
import lateralDireitaSuperiorJet from '../../assets/images/checklist/jet/lateral-direita-superior.webp';
import lateralDireitaInferiorJet from '../../assets/images/checklist/jet/lateral-direita-inferior.webp';
import traseiraSuperiorJet from '../../assets/images/checklist/jet/traseira-superior.webp';
import traseiraInferiorJet from '../../assets/images/checklist/jet/traseira-inferior.webp';
import painelJet from '../../assets/images/checklist/jet/painel.webp';
import portaObjetosJet from '../../assets/images/checklist/jet/porta-objetos.webp';
import bauJet from '../../assets/images/checklist/jet/bau.webp';

import proaLancha from '../../assets/images/checklist/lancha/proa.webp';
import popaLancha from '../../assets/images/checklist/lancha/popa.webp';
import esquerdaLancha from '../../assets/images/checklist/lancha/esquerda.webp';
import direitaLancha from '../../assets/images/checklist/lancha/direita.webp';
import painelLancha from '../../assets/images/checklist/lancha/painel.webp';
import cascoLancha from '../../assets/images/checklist/lancha/casco.webp';

/* ──────────────────────────────────────────────
   TYPES
   ────────────────────────────────────────────── */

export interface ChecklistAngle {
  id: string;
  angleKey: string;
  name: string;
  description: string;
  required: boolean;
  allowMultiple?: boolean;
  minPhotos?: number;
  svgPath?: string;
}

export interface ChecklistCaptureData {
  tipo: ChecklistTipo;
  fotos: { [angleKey: string]: string | string[] };
  fotosExtras: string[];
  itensSeguranca?: ChecklistEquipamentosPayload;
  observacoes: string;
}

interface ChecklistCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  tipo: ChecklistTipo;
  reservaTarget?: any;
  embarcacaoTarget?: any;
  selectedDate?: string;
  restoredFromCrash?: boolean;
  onDraftChange?: () => void;
  onSuccess: (data: ChecklistCaptureData) => Promise<void>;
}

type UploadStatus = 'uploading' | 'uploaded' | 'error';

interface PhotoUploadItem {
  id: string;
  url: string;
  status: UploadStatus;
  blobKey?: string;
  file?: File | Blob;
}

type ExtraUploadItem = PhotoUploadItem;

const getAngleMinPhotos = (angle: Pick<ChecklistAngle, 'allowMultiple' | 'minPhotos'>): number =>
  angle.allowMultiple ? Math.max(1, angle.minPhotos || 1) : 1;

const getItemMinPhotos = (item: BoatChecklistItemConfig): number =>
  item.allowMultiplePhotos === false ? 1 : Math.max(1, item.minPhotos || 1);

const getAggregatedPhotoStatus = (items: PhotoUploadItem[]): UploadStatus | undefined => {
  if (!items || items.length === 0) return undefined;
  if (items.some((p) => p.status === 'error')) return 'error';
  if (items.some((p) => p.status === 'uploading')) return 'uploading';
  return 'uploaded';
};

const recordToPhotoItems = (
  record: Record<string, string[]>,
  prefix: string
): Record<string, PhotoUploadItem[]> => {
  const result: Record<string, PhotoUploadItem[]> = {};
  Object.entries(record).forEach(([k, urls]) => {
    if (!Array.isArray(urls) || urls.length === 0) return;
    const valid = urls.filter((u) => typeof u === 'string' && u.length > 0 && !u.startsWith('blob:'));
    if (valid.length > 0) {
      result[k] = valid.map((url, idx) => ({
        id: `${prefix}_${k}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        url,
        status: 'uploaded' as UploadStatus,
      }));
    }
  });
  return result;
};

const DEFAULT_SAFETY: ChecklistSafetyItems = {
  coletes: false,
  extintor: false,
  cortaCorrente: false,
  ancora: false,
  documento: false,
  boiaCircular: false,
  primeirosSocorros: false,
};

/* ──────────────────────────────────────────────
   ANGLE DEFINITIONS
   ────────────────────────────────────────────── */

export const ANGLES_JET: ChecklistAngle[] = [
  { id: 'frente_superior',            angleKey: 'frente_superior',            name: 'Frente Parte Superior',              description: 'Vista frontal superior do bico, capô e guidão',          required: true,  svgPath: frenteSuperiorJet },
  { id: 'frente_inferior',            angleKey: 'frente_inferior',            name: 'Frente Parte Inferior (Casco)',      description: 'Vista frontal inferior da quilha, olhal e casco',        required: true,  svgPath: frenteInferiorJet },
  { id: 'diagonal_esquerda_superior', angleKey: 'diagonal_esquerda_superior', name: 'Diagonal Esquerda Superior',         description: 'Vista diagonal superior esquerda da embarcação',         required: true,  svgPath: diagonalEsquerdaSuperiorJet },
  { id: 'lateral_esquerda_superior',  angleKey: 'lateral_esquerda_superior',  name: 'Lateral Esquerda Superior',          description: 'Costado superior esquerdo completo (bombordo)',          required: true,  svgPath: lateralEsquerdaSuperiorJet },
  { id: 'lateral_esquerda_inferior',  angleKey: 'lateral_esquerda_inferior',  name: 'Lateral Esquerda Inferior (Casco)',  description: 'Casco inferior lateral esquerdo e linha d\'água',        required: true,  svgPath: lateralEsquerdaInferiorJet },
  { id: 'diagonal_direita_superior',  angleKey: 'diagonal_direita_superior',  name: 'Diagonal Direita Superior',          description: 'Vista diagonal superior direita da embarcação',          required: true,  svgPath: diagonalDireitaSuperiorJet },
  { id: 'lateral_direita_superior',   angleKey: 'lateral_direita_superior',   name: 'Lateral Direita Superior',           description: 'Costado superior direito completo (boreste)',            required: true,  svgPath: lateralDireitaSuperiorJet },
  { id: 'lateral_direita_inferior',   angleKey: 'lateral_direita_inferior',   name: 'Lateral Direita Inferior',           description: 'Casco inferior lateral direito e linha d\'água',         required: true,  svgPath: lateralDireitaInferiorJet },
  { id: 'traseira_superior',          angleKey: 'traseira_superior',          name: 'Traseira Superior',                  description: 'Plataforma de popa, banco e alça traseira',              required: true,  svgPath: traseiraSuperiorJet },
  { id: 'traseira_inferior',          angleKey: 'traseira_inferior',          name: 'Traseira Inferior',                  description: 'Bocal de turbina, grade, ré e casco traseiro',           required: true,  svgPath: traseiraInferiorJet },
  { id: 'painel',                     angleKey: 'painel',                     name: 'Painel',                             description: 'Display, instrumentos, botões e guidão',                 required: true,  svgPath: painelJet },
  { id: 'porta_objetos',              angleKey: 'porta_objetos',              name: 'Porta-Objetos',                      description: 'Compartimento porta-objetos aberto',                     required: true,  svgPath: portaObjetosJet },
  { id: 'bau',                        angleKey: 'bau',                        name: 'Baú',                                description: 'Compartimento dianteiro (baú) aberto',                   required: true,  svgPath: bauJet },
];

const ANGLES_LANCHA: ChecklistAngle[] = [
  { id: 'frente_proa',          angleKey: 'frente_proa',          name: 'Proa / Bico / Convés',      description: 'Bico, olhal, âncora de proa, solário e guarda-mancebo',         required: true, allowMultiple: true, minPhotos: 1, svgPath: proaLancha },
  { id: 'lat_esquerda',         angleKey: 'lat_esquerda',         name: 'Lateral Esquerda (Bombordo)', description: 'Costado bombordo completo (proa ao meio e popa)',             required: true, allowMultiple: true, minPhotos: 1, svgPath: esquerdaLancha },
  { id: 'lat_direita',          angleKey: 'lat_direita',          name: 'Lateral Direita (Boreste)', description: 'Costado boreste completo (proa ao meio e popa)',                required: true, allowMultiple: true, minPhotos: 1, svgPath: direitaLancha },
  { id: 'traseira_popa',        angleKey: 'traseira_popa',        name: 'Popa / Plataforma / Motor', description: 'Popa, motores, rabeta, plataforma e escada de banho',           required: true, allowMultiple: true, minPhotos: 1, svgPath: popaLancha },
  { id: 'interior_estofamento', angleKey: 'interior_estofamento', name: 'Interior / Estofamentos / Som', description: 'Bancos, sofá, mesa, som, toldo/capota e iluminação',          required: true, allowMultiple: true, minPhotos: 1, svgPath: proaLancha },
  { id: 'painel',               angleKey: 'painel',               name: 'Painel de Comando',         description: 'Instrumentos, manetes, volante, rádio VHF e eletrônica',        required: true, allowMultiple: true, minPhotos: 1, svgPath: painelLancha },
  { id: 'casco_inferior',       angleKey: 'casco_inferior',       name: 'Casco Inferior / Hélice',   description: 'Fundo do casco, quina, hélice, leme e linha d\'água',           required: true, allowMultiple: true, minPhotos: 1, svgPath: cascoLancha },
  { id: 'porta_objetos',        angleKey: 'porta_objetos',        name: 'Cabine / Paióis / Compart.', description: 'Cabine, porão, paióis, banheiro e compartimentos abertos',     required: true, allowMultiple: true, minPhotos: 1, svgPath: painelLancha },
];

const ANGLE_REFERENCE_IMAGES: Record<string, string> = {
  ...[...ANGLES_JET, ...ANGLES_LANCHA].reduce(
    (acc, item) => {
      if (item.svgPath) acc[item.angleKey] = item.svgPath;
      return acc;
    },
    {} as Record<string, string>
  ),
  // Mapeamentos legados para preservar ícones/guias de referência em configurações antigas
  frente_conves: proaLancha,
  traseira_plataforma: popaLancha,
  lat_esq_proa: esquerdaLancha,
  lat_esq_popa: esquerdaLancha,
  lat_dir_proa: direitaLancha,
  lat_dir_popa: direitaLancha,
  casco_traseiro: cascoLancha,
};

const SAFETY_ITEMS: Array<{ key: keyof ChecklistSafetyItems; label: string }> = [
  { key: 'coletes',           label: 'Coletes Salva-Vidas presentes e conformes' },
  { key: 'extintor',          label: 'Extintor de Incêndio na validade e pressurizado' },
  { key: 'cortaCorrente',     label: 'Chave de segurança / Corta-corrente funcional' },
  { key: 'ancora',            label: 'Âncora, corrente e cabos inspecionados' },
  { key: 'documento',         label: 'Documentação / TIE a bordo' },
  { key: 'boiaCircular',      label: 'Boia circular com retinida' },
  { key: 'primeirosSocorros', label: 'Kit de primeiros socorros' },
];

const QUICK_OBS_PRESETS = [
  'Tudo em ordem e sem avarias',
  'Risco leve pré-existente no casco',
  'Estofamento com marcas de uso',
  'Capa molhada no compartimento',
  'Hélice com pequeno desgaste',
  'Cliente já conferiu no local',
];

export const ChecklistCaptureModal: React.FC<ChecklistCaptureModalProps> = ({
  isOpen,
  onClose,
  tipo,
  reservaTarget,
  embarcacaoTarget,
  selectedDate,
  restoredFromCrash,
  onDraftChange,
  onSuccess,
}) => {
  const [anglePhotos, setAnglePhotos] = useState<Record<string, PhotoUploadItem[]>>({});
  const [selectedAnglePhotoIdx, setSelectedAnglePhotoIdx] = useState<Record<string, number>>({});
  const [extraUploads, setExtraUploads] = useState<ExtraUploadItem[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [waitingForUploadsToFinish, setWaitingForUploadsToFinish] = useState(false);

  // Step wizard: 0 = fotos, 1 = equipamentos, 2/1 = observações, 3/2 = revisão
  const [step, setStep] = useState(0);
  const [activeAngleIdx, setActiveAngleIdx] = useState(0);
  const [photoViewMode, setPhotoViewMode] = useState<'focus' | 'grid'>('focus');

  // Preview, guide and dialogs
  const [previewState, setPreviewState] = useState<{ url: string; label?: string; angleIdx?: number } | null>(null);
  const [refGuideAngle, setRefGuideAngle] = useState<ChecklistAngle | null>(null);
  const [showExtraSourceMenu, setShowExtraSourceMenu] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

  // Feedback & resilience UI state
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [draftRestoredBanner, setDraftRestoredBanner] = useState<string | null>(null);
  const [isDraftSaved, setIsDraftSaved] = useState(false);
  const [syncBadge, setSyncBadge] = useState<'local' | 'cloud' | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const [itensSeguranca, setItensSeguranca] = useState<ChecklistSafetyItems>({ ...DEFAULT_SAFETY });
  const [itemPhotos, setItemPhotos] = useState<Record<string, PhotoUploadItem[]>>({});
  const [acessoriosChecks, setAcessoriosChecks] = useState<Record<string, boolean>>({});
  const [observacoes, setObservacoes] = useState('');

  // Hidden file inputs mounted at modal root
  const angleCameraInputRef = useRef<HTMLInputElement | null>(null);
  const angleGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const safetyCameraInputRef = useRef<HTMLInputElement | null>(null);
  const safetyGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const extraCameraInputRef = useRef<HTMLInputElement | null>(null);
  const extraGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const pendingAngleKeyRef = useRef<string | null>(null);
  const pendingSafetyIdRef = useRef<string | null>(null);
  const thumbnailRefs = useRef<{ [idx: number]: HTMLButtonElement | null }>({});
  const touchSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Lifecycle, blob cleanup, race condition & draft sync refs
  const isMountedRef = useRef(true);
  const isDraftHydratedRef = useRef(false);
  const hasDirtyChangesRef = useRef(false);
  const hasExistingDraftRef = useRef(false);

  const anglePhotosRef = useRef<Record<string, PhotoUploadItem[]>>({});
  const localAngleBlobsRef = useRef<Record<string, Blob>>({});
  const itemPhotosRef = useRef<Record<string, PhotoUploadItem[]>>({});
  const localSafetyBlobsRef = useRef<Record<string, Blob>>({});
  const acessoriosChecksRef = useRef<Record<string, boolean>>({});
  const extraUploadsRef = useRef<ExtraUploadItem[]>([]);
  const localExtraBlobsRef = useRef<Record<string, Blob>>({});
  const itensSegurancaRef = useRef<ChecklistSafetyItems>({ ...DEFAULT_SAFETY });
  const observacoesRef = useRef('');
  const stepRef = useRef(0);
  const activeAngleIdxRef = useRef(0);

  const blobUrlsRef = useRef<Set<string>>(new Set());
  const angleGenerationRef = useRef<Record<string, number>>({});
  const angleTimestampsRef = useRef<Record<string, number>>({});
  const deletedAnglesRef = useRef<Record<string, number>>({});
  const sessionTouchedAnglesRef = useRef<Set<string>>(new Set());
  const safetyGenerationRef = useRef<Record<string, number>>({});
  const safetyTimestampsRef = useRef<Record<string, number>>({});
  const deletedSafetyFotosRef = useRef<Record<string, number>>({});
  const sessionTouchedSafetyRef = useRef<Set<string>>(new Set());
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipUnmountFlushRef = useRef<boolean>(false);

  const embarcacao = embarcacaoTarget || reservaTarget?.embarcacao || {};
  const isJetSki =
    isJetSkiBoat(embarcacao) ||
    reservaTarget?.tipoAvulso === 'jet' ||
    reservaTarget?.embarcacaoTipo === 'jet';
  const boatCode = getBoatCode(embarcacao);
  const effectiveDate = selectedDate || reservaTarget?.data || reservaTarget?.date || new Date().toISOString().split('T')[0];

  const { config: globalChecklistConfig } = useChecklistGlobalConfig();
  const boatChecklistConfig = useMemo(
    () => resolveBoatChecklistConfig(embarcacao, isJetSki, globalChecklistConfig),
    [embarcacao, isJetSki, globalChecklistConfig]
  );

  const angles: ChecklistAngle[] = useMemo(
    () =>
      boatChecklistConfig.angles
        .filter((a) => a.enabled)
        .map((a) => {
          const allowMultiple = typeof a.allowMultiple === 'boolean' ? a.allowMultiple : !isJetSki;
          const minPhotos = allowMultiple ? Math.max(1, Number(a.minPhotos) || 1) : 1;
          return {
            id: a.id,
            angleKey: a.angleKey,
            name: a.name,
            description: a.description,
            required: a.required,
            allowMultiple,
            minPhotos,
            svgPath: ANGLE_REFERENCE_IMAGES[a.angleKey],
          };
        }),
    [boatChecklistConfig.angles, isJetSki]
  );

  const totalRequired = angles.filter((a) => a.required).length;
  const hasPhotoAnglesStep = angles.length > 0;
  const safetyItems = boatChecklistConfig.itensSeguranca;
  const accessoryItems = useMemo(
    () => resolveRequestedAccessoryItems(reservaTarget, boatChecklistConfig.acessorios),
    [reservaTarget, boatChecklistConfig.acessorios]
  );
  const hasEquipmentStep = safetyItems.length > 0 || accessoryItems.length > 0;
  const allowGallery = boatChecklistConfig.options?.allowGallery !== false;
  const requireObsOnIssue = Boolean(boatChecklistConfig.options?.requireObsOnIssue);

  const STEP_FOTOS = hasPhotoAnglesStep ? 0 : -1;
  const STEP_SEGURANCA = hasEquipmentStep ? (hasPhotoAnglesStep ? 1 : 0) : -1;
  const STEP_OBS = (hasPhotoAnglesStep ? 1 : 0) + (hasEquipmentStep ? 1 : 0);
  const STEP_REVIEW = STEP_OBS + 1;
  const totalSteps = STEP_REVIEW + 1;
  const stepLabels = [
    ...(hasPhotoAnglesStep ? ['Fotos'] : []),
    ...(hasEquipmentStep ? ['Equipamentos'] : []),
    'Observações',
    'Revisão',
  ];

  useEffect(() => {
    if (angles.length > 0 && activeAngleIdx >= angles.length) {
      activeAngleIdxRef.current = 0;
      setActiveAngleIdx(0);
    }
  }, [angles.length, activeAngleIdx]);

  const draftKey = useMemo(
    () =>
      buildChecklistDraftKey(
        tipo,
        reservaTarget?.id,
        embarcacao?.id || reservaTarget?.embarcacaoId,
        effectiveDate
      ),
    [tipo, reservaTarget?.id, embarcacao?.id, reservaTarget?.embarcacaoId, effectiveDate]
  );

  const lookupParams: DraftLookupParams = useMemo(
    () => ({
      draftKey,
      tipo,
      reservaId: reservaTarget?.id ?? null,
      embarcacaoId: embarcacao?.id || reservaTarget?.embarcacaoId || null,
      selectedDate: effectiveDate,
    }),
    [draftKey, tipo, reservaTarget?.id, embarcacao?.id, reservaTarget?.embarcacaoId, effectiveDate]
  );

  // Sync refs with state
  useEffect(() => { anglePhotosRef.current = anglePhotos; }, [anglePhotos]);
  useEffect(() => { itemPhotosRef.current = itemPhotos; }, [itemPhotos]);
  useEffect(() => { extraUploadsRef.current = extraUploads; }, [extraUploads]);
  useEffect(() => { itensSegurancaRef.current = itensSeguranca; }, [itensSeguranca]);
  useEffect(() => { acessoriosChecksRef.current = acessoriosChecks; }, [acessoriosChecks]);
  useEffect(() => { observacoesRef.current = observacoes; }, [observacoes]);
  useEffect(() => { stepRef.current = step; }, [step]);
  useEffect(() => { activeAngleIdxRef.current = activeAngleIdx; }, [activeAngleIdx]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      if (serverSyncTimerRef.current) clearTimeout(serverSyncTimerRef.current);
      blobUrlsRef.current.forEach((url) => {
        try { URL.revokeObjectURL(url); } catch {}
      });
      blobUrlsRef.current.clear();
    };
  }, []);

  const registerBlobUrl = useCallback((url: string) => {
    if (url.startsWith('blob:')) {
      blobUrlsRef.current.add(url);
    }
    return url;
  }, []);

  const revokeBlobUrl = useCallback((url?: string | null) => {
    if (url && url.startsWith('blob:')) {
      try { URL.revokeObjectURL(url); } catch {}
      blobUrlsRef.current.delete(url);
    }
  }, []);

  const revokeAllBlobs = useCallback(() => {
    blobUrlsRef.current.forEach((url) => {
      try { URL.revokeObjectURL(url); } catch {}
    });
    blobUrlsRef.current.clear();
  }, []);

  const hasProgressNow = useCallback(() => {
    const hasAngleFoto = Object.values(anglePhotosRef.current).some((list) => list.length > 0);
    const hasSafetyFoto = Object.values(itemPhotosRef.current).some((list) => list.length > 0);
    const hasAccCheck = Object.keys(acessoriosChecksRef.current).length > 0;
    const hasExtra = extraUploadsRef.current.length > 0;
    const hasObs = observacoesRef.current.trim().length > 0;
    const hasSafety = hasEquipmentStep && Object.values(itensSegurancaRef.current).some(Boolean);
    return (
      hasAngleFoto ||
      hasSafetyFoto ||
      hasAccCheck ||
      hasExtra ||
      hasObs ||
      hasSafety
    );
  }, [hasEquipmentStep]);

  const buildDraftRecord = useCallback((): ChecklistDraftRecord => {
    const anglePhotoItems: Record<string, DraftExtraItem[]> = {};
    const remoteFotos: Record<string, string> = {};
    const pendingAngleBlobs: Record<string, string> = {};

    Object.entries(anglePhotosRef.current).forEach(([k, list]) => {
      if (!list || list.length === 0) return;
      anglePhotoItems[k] = list.map((item) => {
        const isRemote = item.url && !item.url.startsWith('blob:');
        return {
          id: item.id,
          remoteUrl: isRemote ? item.url : undefined,
          blobKey: !isRemote ? item.blobKey : undefined,
          status: isRemote ? 'uploaded' : item.status,
        };
      });
      const firstRemote = list.find((item) => item.url && !item.url.startsWith('blob:'));
      if (firstRemote) {
        remoteFotos[k] = firstRemote.url;
      } else if (list[0]?.blobKey) {
        pendingAngleBlobs[k] = list[0].blobKey;
      }
    });

    const safetyPhotoItems: Record<string, DraftExtraItem[]> = {};
    const remoteSafetyFotos: Record<string, string> = {};
    const pendingSafetyBlobs: Record<string, string> = {};

    Object.entries(itemPhotosRef.current).forEach(([k, list]) => {
      if (!list || list.length === 0) return;
      safetyPhotoItems[k] = list.map((item) => {
        const isRemote = item.url && !item.url.startsWith('blob:');
        return {
          id: item.id,
          remoteUrl: isRemote ? item.url : undefined,
          blobKey: !isRemote ? item.blobKey : undefined,
          status: isRemote ? 'uploaded' : item.status,
        };
      });
      const firstRemote = list.find((item) => item.url && !item.url.startsWith('blob:'));
      if (firstRemote) {
        remoteSafetyFotos[k] = firstRemote.url;
      } else if (list[0]?.blobKey) {
        pendingSafetyBlobs[k] = list[0].blobKey;
      }
    });

    const extraItems: DraftExtraItem[] = extraUploadsRef.current.map((item) => {
      const isRemote = item.url && !item.url.startsWith('blob:');
      return {
        id: item.id,
        remoteUrl: isRemote ? item.url : undefined,
        blobKey: !isRemote ? item.blobKey : undefined,
        status: isRemote ? 'uploaded' : item.status,
      };
    });

    return {
      draftKey,
      tipo,
      reservaId: reservaTarget?.id ?? null,
      embarcacaoId: embarcacao?.id || reservaTarget?.embarcacaoId || null,
      selectedDate: effectiveDate,
      boatCode,
      boatName: embarcacao?.nome || reservaTarget?.barcoNome || 'Embarcação',
      boatTipo: embarcacao?.tipo || reservaTarget?.tipoAvulso,
      isJetSki,
      totalRequired,
      reservaSnapshot: slimSnapshotReserva(reservaTarget),
      embarcacaoSnapshot: slimSnapshotEmbarcacao(embarcacao?.id ? embarcacao : null),
      step: stepRef.current,
      activeAngleIdx: activeAngleIdxRef.current,
      remoteFotos,
      pendingAngleBlobs,
      anglePhotoItems,
      extraItems,
      itensSeguranca: itensSegurancaRef.current,
      remoteSafetyFotos,
      pendingSafetyBlobs,
      safetyPhotoItems,
      safetyTimestamps: { ...safetyTimestampsRef.current },
      deletedSafetyFotos: { ...deletedSafetyFotosRef.current },
      acessoriosChecks: { ...acessoriosChecksRef.current },
      observacoes: observacoesRef.current,
      angleTimestamps: { ...angleTimestampsRef.current },
      deletedAngles: { ...deletedAnglesRef.current },
      updatedAt: Date.now(),
    };
  }, [draftKey, tipo, reservaTarget, embarcacao, effectiveDate, boatCode, isJetSki, totalRequired]);

  const persistDraftSyncOnly = useCallback(() => {
    if (!isOpen || !isDraftHydratedRef.current) return;
    if (!hasProgressNow()) return;
    if (!hasDirtyChangesRef.current && !hasExistingDraftRef.current) return;

    const record = buildDraftRecord();
    saveChecklistDraftSync(record);
    hasExistingDraftRef.current = true;
    if (isMountedRef.current) {
      setIsDraftSaved(true);
      setSyncBadge((prev) => prev || 'local');
    }
  }, [isOpen, hasProgressNow, buildDraftRecord]);

  const persistDraftNow = useCallback(async (options?: { syncServer?: boolean; keepalive?: boolean }) => {
    if (!isOpen || !isDraftHydratedRef.current) return;
    if (!hasProgressNow()) return;
    if (!hasDirtyChangesRef.current && !hasExistingDraftRef.current) return;

    const record = buildDraftRecord();
    await saveChecklistDraft(record);
    if (isMountedRef.current) {
      hasExistingDraftRef.current = true;
      setIsDraftSaved(true);
      setSyncBadge((prev) => prev || 'local');
      onDraftChange?.();
    }

    if (options?.syncServer) {
      if (serverSyncTimerRef.current) {
        clearTimeout(serverSyncTimerRef.current);
        serverSyncTimerRef.current = null;
      }
      const synced = await syncChecklistDraftToServer(record, { keepalive: options?.keepalive });
      if (synced && isMountedRef.current) {
        setSyncBadge('cloud');
      }
    } else {
      if (serverSyncTimerRef.current) clearTimeout(serverSyncTimerRef.current);
      serverSyncTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current || skipUnmountFlushRef.current) return;
        const latest = buildDraftRecord();
        if (!isDraftNonEmpty(latest)) return;
        void syncChecklistDraftToServer(latest).then((ok) => {
          if (ok && isMountedRef.current) {
            setSyncBadge('cloud');
          }
        });
      }, 500);
    }
  }, [isOpen, hasProgressNow, buildDraftRecord, onDraftChange]);

  const scheduleDraftSave = useCallback((delayMs = 250) => {
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = setTimeout(() => {
      void persistDraftNow({ syncServer: false });
    }, delayMs);
  }, [persistDraftNow]);

  const fotosExtras = useMemo(
    () => extraUploads.map((item) => item.url),
    [extraUploads]
  );

  // Preload reference images for instant angle switching
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      angles.forEach((angle) => {
        if (angle.svgPath) {
          const img = new Image();
          img.decoding = 'async';
          img.src = angle.svgPath;
        }
      });
    }, 50);
    return () => clearTimeout(timer);
  }, [isOpen, angles]);

  // Auto-scroll active thumbnail into view
  useEffect(() => {
    if (!isOpen || step !== 0 || photoViewMode !== 'focus') return;
    const el = thumbnailRefs.current[activeAngleIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeAngleIdx, isOpen, step, photoViewMode]);

  // Screen Wake Lock while checklist is open
  useEffect(() => {
    if (!isOpen) return;
    let wakeLockSentinel: any = null;
    let cancelled = false;

    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        const wl = (navigator as any).wakeLock;
        if (wl && typeof wl.request === 'function') {
          wakeLockSentinel = await wl.request('screen');
        }
      } catch {
        // Ignora silenciosamente quando não suportado ou negado pelo SO
      }
    };

    void requestWakeLock();
    const handleVisForWakeLock = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisForWakeLock);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisForWakeLock);
      if (wakeLockSentinel && typeof wakeLockSentinel.release === 'function') {
        wakeLockSentinel.release().catch(() => {});
      }
    };
  }, [isOpen]);

  const findNextMissingAngleIdx = useCallback(
    (updatedAnglePhotos: Record<string, PhotoUploadItem[]>, fromIdx: number) => {
      for (let i = fromIdx + 1; i < angles.length; i++) {
        const a = angles[i];
        if (a.required && (updatedAnglePhotos[a.angleKey]?.length || 0) < getAngleMinPhotos(a)) {
          return i;
        }
      }
      for (let i = 0; i < fromIdx; i++) {
        const a = angles[i];
        if (a.required && (updatedAnglePhotos[a.angleKey]?.length || 0) < getAngleMinPhotos(a)) {
          return i;
        }
      }
      return -1;
    },
    [angles]
  );

  /* ── UPLOAD RUNNERS (OPTIMISTIC + BACKGROUND QUEUE + INDEXEDDB) ── */

  const startMultiAngleUpload = useCallback(async (
    angleKey: string,
    photoId: string,
    file: File | Blob,
    previewUrl: string,
    blobKey: string | undefined,
    gen: number
  ) => {
    try {
      const remoteUrl = await uploadPhotoToStorage(file);

      if (!isMountedRef.current || (angleGenerationRef.current[angleKey] || 0) !== gen) {
        revokeBlobUrl(previewUrl);
        if (blobKey) await deleteDraftBlob(blobKey);
        return;
      }

      const currentList = anglePhotosRef.current[angleKey] || [];
      const stillExists = currentList.some((p) => p.id === photoId);
      if (!stillExists) {
        revokeBlobUrl(previewUrl);
        if (blobKey) await deleteDraftBlob(blobKey);
        return;
      }

      const updatedList = currentList.map((p) =>
        p.id === photoId ? { id: p.id, url: remoteUrl, status: 'uploaded' as UploadStatus } : p
      );
      const nextMap = { ...anglePhotosRef.current, [angleKey]: updatedList };
      anglePhotosRef.current = nextMap;
      angleTimestampsRef.current[angleKey] = Math.max(
        angleTimestampsRef.current[angleKey] || 0,
        Date.now()
      );
      delete deletedAnglesRef.current[angleKey];
      setAnglePhotos(nextMap);
      delete localAngleBlobsRef.current[photoId];
      revokeBlobUrl(previewUrl);

      if (blobKey) await deleteDraftBlob(blobKey);
      await persistDraftNow({ syncServer: true });
    } catch (err) {
      console.error(`Erro ao enviar foto (${angleKey}):`, err);
      if (!isMountedRef.current || (angleGenerationRef.current[angleKey] || 0) !== gen) {
        return;
      }
      localAngleBlobsRef.current[photoId] = file;
      const currentList = anglePhotosRef.current[angleKey] || [];
      if (currentList.some((p) => p.id === photoId)) {
        const updatedList = currentList.map((p) =>
          p.id === photoId
            ? { ...p, status: 'error' as UploadStatus, file, blobKey: p.blobKey || blobKey }
            : p
        );
        const nextMap = { ...anglePhotosRef.current, [angleKey]: updatedList };
        anglePhotosRef.current = nextMap;
        setAnglePhotos(nextMap);
      }
      await persistDraftNow({ syncServer: false });
    }
  }, [persistDraftNow, revokeBlobUrl]);

  const startMultiItemUpload = useCallback(async (
    itemId: string,
    photoId: string,
    file: File | Blob,
    previewUrl: string,
    blobKey: string | undefined,
    gen: number
  ) => {
    try {
      const remoteUrl = await uploadPhotoToStorage(file);

      if (!isMountedRef.current || (safetyGenerationRef.current[itemId] || 0) !== gen) {
        revokeBlobUrl(previewUrl);
        if (blobKey) await deleteDraftBlob(blobKey);
        return;
      }

      const currentList = itemPhotosRef.current[itemId] || [];
      const stillExists = currentList.some((p) => p.id === photoId);
      if (!stillExists) {
        revokeBlobUrl(previewUrl);
        if (blobKey) await deleteDraftBlob(blobKey);
        return;
      }

      const updatedList = currentList.map((p) =>
        p.id === photoId ? { id: p.id, url: remoteUrl, status: 'uploaded' as UploadStatus } : p
      );
      const nextMap = { ...itemPhotosRef.current, [itemId]: updatedList };
      itemPhotosRef.current = nextMap;
      safetyTimestampsRef.current[itemId] = Math.max(
        safetyTimestampsRef.current[itemId] || 0,
        Date.now()
      );
      delete deletedSafetyFotosRef.current[itemId];
      setItemPhotos(nextMap);
      delete localSafetyBlobsRef.current[photoId];
      revokeBlobUrl(previewUrl);

      if (blobKey) await deleteDraftBlob(blobKey);
      await persistDraftNow({ syncServer: true });
    } catch (err) {
      console.error(`Erro ao enviar foto de equipamento (${itemId}):`, err);
      if (!isMountedRef.current || (safetyGenerationRef.current[itemId] || 0) !== gen) {
        return;
      }
      localSafetyBlobsRef.current[photoId] = file;
      const currentList = itemPhotosRef.current[itemId] || [];
      if (currentList.some((p) => p.id === photoId)) {
        const updatedList = currentList.map((p) =>
          p.id === photoId
            ? { ...p, status: 'error' as UploadStatus, file, blobKey: p.blobKey || blobKey }
            : p
        );
        const nextMap = { ...itemPhotosRef.current, [itemId]: updatedList };
        itemPhotosRef.current = nextMap;
        setItemPhotos(nextMap);
      }
      await persistDraftNow({ syncServer: false });
    }
  }, [persistDraftNow, revokeBlobUrl]);

  const startExtraUpload = useCallback(async (
    extraId: string,
    file: File | Blob,
    previewUrl: string,
    blobKey?: string
  ) => {
    try {
      const remoteUrl = await uploadPhotoToStorage(file);
      if (!isMountedRef.current) {
        revokeBlobUrl(previewUrl);
        return;
      }

      const stillExists = extraUploadsRef.current.some((item) => item.id === extraId);
      if (!stillExists) {
        revokeBlobUrl(previewUrl);
        if (blobKey) await deleteDraftBlob(blobKey);
        return;
      }

      const updatedList: ExtraUploadItem[] = extraUploadsRef.current.map((item) =>
        item.id === extraId
          ? { id: item.id, url: remoteUrl, status: 'uploaded' as UploadStatus }
          : item
      );
      extraUploadsRef.current = updatedList;
      setExtraUploads(updatedList);
      delete localExtraBlobsRef.current[extraId];
      revokeBlobUrl(previewUrl);

      if (blobKey) await deleteDraftBlob(blobKey);
      await persistDraftNow({ syncServer: true });
    } catch (err) {
      console.error('Erro ao enviar foto extra:', err);
      if (!isMountedRef.current) return;
      localExtraBlobsRef.current[extraId] = file;
      const updatedList: ExtraUploadItem[] = extraUploadsRef.current.map((item) =>
        item.id === extraId
          ? { ...item, status: 'error' as UploadStatus, file, blobKey: blobKey || item.blobKey }
          : item
      );
      extraUploadsRef.current = updatedList;
      setExtraUploads(updatedList);
      await persistDraftNow({ syncServer: false });
    }
  }, [persistDraftNow, revokeBlobUrl]);

  const retryFailedUploads = useCallback(async () => {
    if (!isMountedRef.current) return;

    // 1. Retentar fotos de seções/ângulos com falha
    for (const [angleKey, list] of Object.entries(anglePhotosRef.current)) {
      const gen = angleGenerationRef.current[angleKey] || 0;
      for (const item of list) {
        if (item.status !== 'error') continue;
        let blob: File | Blob | undefined = item.file || localAngleBlobsRef.current[item.id];
        if (!blob) {
          const bk = item.blobKey || buildAnglePhotoBlobKey(draftKey, angleKey, item.id);
          const stored = await getDraftBlob(bk) || await getDraftBlob(buildAngleBlobKey(draftKey, angleKey));
          if (stored) blob = stored;
        }
        if (!blob || !isMountedRef.current) continue;

        let previewUrl = item.url;
        if (!previewUrl) {
          previewUrl = registerBlobUrl(URL.createObjectURL(blob));
        }

        const currentList = anglePhotosRef.current[angleKey] || [];
        const updatedList = currentList.map((p) =>
          p.id === item.id ? { ...p, url: previewUrl, status: 'uploading' as UploadStatus, file: blob } : p
        );
        const nextMap = { ...anglePhotosRef.current, [angleKey]: updatedList };
        anglePhotosRef.current = nextMap;
        setAnglePhotos(nextMap);

        void startMultiAngleUpload(angleKey, item.id, blob, previewUrl, item.blobKey, gen);
      }
    }

    // 2. Retentar fotos extras
    for (const item of extraUploadsRef.current) {
      if (item.status !== 'error') continue;
      let blob: File | Blob | undefined = item.file || localExtraBlobsRef.current[item.id];
      if (!blob && item.blobKey) {
        const stored = await getDraftBlob(item.blobKey);
        if (stored) blob = stored;
      }
      if (!blob || !isMountedRef.current) continue;

      const updatedList = extraUploadsRef.current.map((x) =>
        x.id === item.id ? { ...x, status: 'uploading' as UploadStatus, file: blob } : x
      );
      extraUploadsRef.current = updatedList;
      setExtraUploads(updatedList);
      void startExtraUpload(item.id, blob, item.url, item.blobKey);
    }

    // 3. Retentar fotos de equipamentos com falha
    for (const [itemId, list] of Object.entries(itemPhotosRef.current)) {
      const gen = safetyGenerationRef.current[itemId] || 0;
      for (const item of list) {
        if (item.status !== 'error') continue;
        let blob: File | Blob | undefined = item.file || localSafetyBlobsRef.current[item.id];
        if (!blob) {
          const bk = item.blobKey || buildSafetyPhotoBlobKey(draftKey, itemId, item.id);
          const stored = await getDraftBlob(bk) || await getDraftBlob(buildSafetyBlobKey(draftKey, itemId));
          if (stored) blob = stored;
        }
        if (!blob || !isMountedRef.current) continue;

        let previewUrl = item.url;
        if (!previewUrl) {
          previewUrl = registerBlobUrl(URL.createObjectURL(blob));
        }

        const currentList = itemPhotosRef.current[itemId] || [];
        const updatedList = currentList.map((p) =>
          p.id === item.id ? { ...p, url: previewUrl, status: 'uploading' as UploadStatus, file: blob } : p
        );
        const nextMap = { ...itemPhotosRef.current, [itemId]: updatedList };
        itemPhotosRef.current = nextMap;
        setItemPhotos(nextMap);

        void startMultiItemUpload(itemId, item.id, blob, previewUrl, item.blobKey, gen);
      }
    }
  }, [draftKey, registerBlobUrl, startMultiAngleUpload, startMultiItemUpload, startExtraUpload]);

  // Hidratação instantânea em 3 fases (0ms localStorage -> IndexedDB blobs -> Servidor MySQL)
  useEffect(() => {
    if (!isOpen) {
      isDraftHydratedRef.current = false;
      revokeAllBlobs();
      return;
    }

    let cancelled = false;
    isDraftHydratedRef.current = false;
    hasDirtyChangesRef.current = false;
    hasExistingDraftRef.current = false;
    skipUnmountFlushRef.current = false;

    revokeAllBlobs();
    angleGenerationRef.current = {};
    angleTimestampsRef.current = {};
    deletedAnglesRef.current = {};
    sessionTouchedAnglesRef.current = new Set();
    localAngleBlobsRef.current = {};
    safetyGenerationRef.current = {};
    safetyTimestampsRef.current = {};
    deletedSafetyFotosRef.current = {};
    sessionTouchedSafetyRef.current = new Set();
    localSafetyBlobsRef.current = {};
    localExtraBlobsRef.current = {};

    setPhotoViewMode('focus');
    setSelectedAnglePhotoIdx({});
    setIsSubmitting(false);
    setWaitingForUploadsToFinish(false);
    setPreviewState(null);
    setRefGuideAngle(null);
    setShowExtraSourceMenu(false);
    setShowCloseConfirm(false);
    setInlineError(null);
    setDraftRestoredBanner(null);
    setIsDraftSaved(false);
    setSyncBadge(null);

    // 1. Base server values from reservaTarget
    let rawBaseFotos: any = undefined;
    let baseFotosExtras: string[] = [];
    let baseObs = '';
    let baseSafety: ChecklistSafetyItems = { ...DEFAULT_SAFETY };
    const stageEquip = extractStageEquipmentFromReserva(reservaTarget, tipo);
    const baseItemPhotos = recordToPhotoItems(stageEquip.safetyFotos, 'srv_saf');
    const baseAccChecks: Record<string, boolean> = { ...stageEquip.acessoriosChecks };

    if (reservaTarget) {
      if (tipo === 'descida') {
        rawBaseFotos = reservaTarget.fotosChecklistDescida;
        if (Array.isArray(reservaTarget.fotosExtrasDescida)) {
          baseFotosExtras = [...reservaTarget.fotosExtrasDescida];
        }
        baseObs = reservaTarget.checklistObservacoes || '';
        if (reservaTarget.checklistEquipamentos) {
          baseSafety = { ...baseSafety, ...reservaTarget.checklistEquipamentos };
        }
      } else if (tipo === 'subida') {
        rawBaseFotos = reservaTarget.fotosChecklistSubida;
        if (Array.isArray(reservaTarget.fotosExtrasSubida)) {
          baseFotosExtras = [...reservaTarget.fotosExtrasSubida];
        }
        baseObs = reservaTarget.observacoesSubida || '';
        if (reservaTarget.checklistEquipamentos) {
          baseSafety = { ...baseSafety, ...reservaTarget.checklistEquipamentos };
        }
      } else if (tipo === 'saida') {
        rawBaseFotos = reservaTarget.fotosChecklistSaida;
        if (Array.isArray(reservaTarget.fotosExtrasSaida)) {
          baseFotosExtras = [...reservaTarget.fotosExtrasSaida];
        }
      } else if (tipo === 'retorno') {
        rawBaseFotos = reservaTarget.fotosChecklistChegada;
        if (Array.isArray(reservaTarget.fotosExtrasChegada)) {
          baseFotosExtras = [...reservaTarget.fotosExtrasChegada];
        }
      } else {
        rawBaseFotos = reservaTarget.fotosAvulsas;
        if (Array.isArray(reservaTarget.fotosExtrasAvulsas)) {
          baseFotosExtras = [...reservaTarget.fotosExtrasAvulsas];
        }
      }
    }

    const baseAnglePhotos = recordToPhotoItems(normalizePhotosRecordToArrays(rawBaseFotos), 'srv_ang');
    const totalStepsForBoat = (hasPhotoAnglesStep ? 1 : 0) + (hasEquipmentStep ? 1 : 0) + 2;

    // FASE 0 (SÍNCRONA, 0ms): Pré-popula imediatamente com o espelho de localStorage
    const syncMirror = loadChecklistDraftSync(lookupParams);
    let syncStep = 0;
    let syncAngleIdx = 0;
    const syncAnglePhotos: Record<string, PhotoUploadItem[]> = { ...baseAnglePhotos };
    const syncItemPhotos: Record<string, PhotoUploadItem[]> = { ...baseItemPhotos };
    let syncAccChecks: Record<string, boolean> = { ...baseAccChecks };
    let syncObs = baseObs;
    let syncSafety = { ...baseSafety };

    if (syncMirror && isDraftNonEmpty(syncMirror)) {
      hasExistingDraftRef.current = true;
      hasDirtyChangesRef.current = true;
      angleTimestampsRef.current = { ...(syncMirror.angleTimestamps || {}) };
      deletedAnglesRef.current = { ...(syncMirror.deletedAngles || {}) };
      safetyTimestampsRef.current = { ...(syncMirror.safetyTimestamps || {}) };
      deletedSafetyFotosRef.current = { ...(syncMirror.deletedSafetyFotos || {}) };

      Object.entries(deletedAnglesRef.current).forEach(([k, delTs]) => {
        const ts = angleTimestampsRef.current[k] || 0;
        if (delTs > ts) delete syncAnglePhotos[k];
      });
      if (syncMirror.anglePhotoItems) {
        Object.entries(syncMirror.anglePhotoItems).forEach(([k, list]) => {
          const validRemotes = (list || [])
            .filter((item) => item.remoteUrl && !item.remoteUrl.startsWith('blob:'))
            .map((item) => ({ id: item.id, url: item.remoteUrl!, status: 'uploaded' as UploadStatus }));
          if (validRemotes.length > 0) syncAnglePhotos[k] = validRemotes;
        });
      }
      Object.entries(syncMirror.remoteFotos || {}).forEach(([k, url]) => {
        if (!syncMirror.anglePhotoItems?.[k] && url && !url.startsWith('blob:')) {
          syncAnglePhotos[k] = [{ id: `sync_ang_${k}`, url, status: 'uploaded' }];
        }
      });

      Object.entries(deletedSafetyFotosRef.current).forEach(([k, delTs]) => {
        const ts = safetyTimestampsRef.current[k] || 0;
        if (delTs > ts) delete syncItemPhotos[k];
      });
      if (syncMirror.safetyPhotoItems) {
        Object.entries(syncMirror.safetyPhotoItems).forEach(([k, list]) => {
          const validRemotes = (list || [])
            .filter((item) => item.remoteUrl && !item.remoteUrl.startsWith('blob:'))
            .map((item) => ({ id: item.id, url: item.remoteUrl!, status: 'uploaded' as UploadStatus }));
          if (validRemotes.length > 0) syncItemPhotos[k] = validRemotes;
        });
      }
      Object.entries(syncMirror.remoteSafetyFotos || {}).forEach(([k, url]) => {
        if (!syncMirror.safetyPhotoItems?.[k] && url && !url.startsWith('blob:')) {
          syncItemPhotos[k] = [{ id: `sync_saf_${k}`, url, status: 'uploaded' }];
        }
      });

      if (syncMirror.acessoriosChecks) {
        syncAccChecks = { ...syncAccChecks, ...syncMirror.acessoriosChecks };
      }
      if (typeof syncMirror.observacoes === 'string') syncObs = syncMirror.observacoes;
      if (syncMirror.itensSeguranca) syncSafety = { ...syncSafety, ...syncMirror.itensSeguranca };
      if (typeof syncMirror.step === 'number') {
        syncStep = Math.max(0, Math.min(totalStepsForBoat - 1, syncMirror.step));
      }
      if (typeof syncMirror.activeAngleIdx === 'number') {
        syncAngleIdx = Math.max(0, Math.min(angles.length - 1, syncMirror.activeAngleIdx));
      }
      setIsDraftSaved(true);
      setSyncBadge('local');
    }

    anglePhotosRef.current = syncAnglePhotos;
    itemPhotosRef.current = syncItemPhotos;
    acessoriosChecksRef.current = syncAccChecks;
    itensSegurancaRef.current = syncSafety;
    observacoesRef.current = syncObs;
    stepRef.current = syncStep;
    activeAngleIdxRef.current = syncAngleIdx;

    setAnglePhotos(syncAnglePhotos);
    setItemPhotos(syncItemPhotos);
    setAcessoriosChecks(syncAccChecks);
    setObservacoes(syncObs);
    setItensSeguranca(syncSafety);
    setStep(syncStep);
    setActiveAngleIdx(syncAngleIdx);

    void (async () => {
      // FASE 1 (LOCAL COMPLETA): IndexedDB + Blobs pendentes
      const localDraft = await findChecklistDraftLocal(lookupParams);
      if (cancelled || !isMountedRef.current) return;

      const initialAnglePhotos: Record<string, PhotoUploadItem[]> = { ...baseAnglePhotos };
      const initialItemPhotos: Record<string, PhotoUploadItem[]> = { ...baseItemPhotos };
      let initialAccChecks: Record<string, boolean> = { ...baseAccChecks };

      let initialObs = baseObs;
      let initialSafety: ChecklistSafetyItems = { ...baseSafety };
      let initialExtraItems: ExtraUploadItem[] = baseFotosExtras
        .filter((u) => typeof u === 'string' && u.length > 0)
        .map((url, idx) => ({
          id: `init_extra_${idx}_${Date.now()}`,
          url,
          status: 'uploaded' as UploadStatus,
        }));

      const anglesToReupload: Array<{ angleKey: string; photoId: string; blob: Blob; url: string; blobKey?: string }> = [];
      const itemsToReupload: Array<{ itemId: string; photoId: string; blob: Blob; url: string; blobKey?: string }> = [];
      const extrasToReupload: Array<{ extraId: string; blob: Blob; url: string; blobKey: string }> = [];
      const onlineNow = typeof navigator === 'undefined' || navigator.onLine;

      let restoredStep = 0;
      let restoredAngleIdx = 0;

      if (localDraft) {
        hasExistingDraftRef.current = true;
        hasDirtyChangesRef.current = true;
        angleTimestampsRef.current = { ...(localDraft.angleTimestamps || {}) };
        deletedAnglesRef.current = { ...(localDraft.deletedAngles || {}) };
        safetyTimestampsRef.current = { ...(localDraft.safetyTimestamps || {}) };
        deletedSafetyFotosRef.current = { ...(localDraft.deletedSafetyFotos || {}) };

        // Aplica exclusões explícitas registradas no rascunho
        Object.entries(deletedAnglesRef.current).forEach(([k, delTs]) => {
          const ts = angleTimestampsRef.current[k] || 0;
          if (delTs > ts) {
            delete initialAnglePhotos[k];
          }
        });

        // Restaurar anglePhotoItems (multi-foto)
        if (localDraft.anglePhotoItems) {
          for (const [k, items] of Object.entries(localDraft.anglePhotoItems)) {
            const rebuilt: PhotoUploadItem[] = [];
            for (const item of items || []) {
              if (item.remoteUrl && !item.remoteUrl.startsWith('blob:')) {
                rebuilt.push({ id: item.id, url: item.remoteUrl, status: 'uploaded' });
              } else if (item.blobKey) {
                const blob = await getDraftBlob(item.blobKey);
                if (cancelled || !isMountedRef.current) return;
                if (blob) {
                  const url = registerBlobUrl(URL.createObjectURL(blob));
                  localAngleBlobsRef.current[item.id] = blob;
                  rebuilt.push({
                    id: item.id,
                    url,
                    blobKey: item.blobKey,
                    status: onlineNow ? 'uploading' : 'error',
                    file: blob,
                  });
                  if (onlineNow) {
                    anglesToReupload.push({ angleKey: k, photoId: item.id, blob, url, blobKey: item.blobKey });
                  }
                }
              }
            }
            if (rebuilt.length > 0) {
              initialAnglePhotos[k] = rebuilt;
            }
          }
        }

        // Fallback legado para remoteFotos / pendingAngleBlobs quando anglePhotoItems não existe para a chave
        Object.entries(localDraft.remoteFotos || {}).forEach(([k, url]) => {
          if (!localDraft.anglePhotoItems?.[k] && url && !url.startsWith('blob:')) {
            initialAnglePhotos[k] = [{ id: `leg_ang_${k}`, url, status: 'uploaded' }];
          }
        });
        for (const [angleKey, blobKey] of Object.entries(localDraft.pendingAngleBlobs || {})) {
          if (localDraft.anglePhotoItems?.[angleKey] || !blobKey || Boolean(localDraft.remoteFotos?.[angleKey])) continue;
          const blob = await getDraftBlob(blobKey);
          if (cancelled || !isMountedRef.current) return;
          if (blob) {
            const photoId = `leg_ang_${angleKey}_${Date.now()}`;
            const url = registerBlobUrl(URL.createObjectURL(blob));
            localAngleBlobsRef.current[photoId] = blob;
            initialAnglePhotos[angleKey] = [{
              id: photoId,
              url,
              blobKey,
              status: onlineNow ? 'uploading' : 'error',
              file: blob,
            }];
            if (onlineNow) {
              anglesToReupload.push({ angleKey, photoId, blob, url, blobKey });
            }
          }
        }

        // Aplica exclusões explícitas de fotos de equipamentos
        Object.entries(deletedSafetyFotosRef.current).forEach(([k, delTs]) => {
          const ts = safetyTimestampsRef.current[k] || 0;
          if (delTs > ts) {
            delete initialItemPhotos[k];
          }
        });

        // Restaurar safetyPhotoItems (multi-foto)
        if (localDraft.safetyPhotoItems) {
          for (const [k, items] of Object.entries(localDraft.safetyPhotoItems)) {
            const rebuilt: PhotoUploadItem[] = [];
            for (const item of items || []) {
              if (item.remoteUrl && !item.remoteUrl.startsWith('blob:')) {
                rebuilt.push({ id: item.id, url: item.remoteUrl, status: 'uploaded' });
              } else if (item.blobKey) {
                const blob = await getDraftBlob(item.blobKey);
                if (cancelled || !isMountedRef.current) return;
                if (blob) {
                  const url = registerBlobUrl(URL.createObjectURL(blob));
                  localSafetyBlobsRef.current[item.id] = blob;
                  rebuilt.push({
                    id: item.id,
                    url,
                    blobKey: item.blobKey,
                    status: onlineNow ? 'uploading' : 'error',
                    file: blob,
                  });
                  if (onlineNow) {
                    itemsToReupload.push({ itemId: k, photoId: item.id, blob, url, blobKey: item.blobKey });
                  }
                }
              }
            }
            if (rebuilt.length > 0) {
              initialItemPhotos[k] = rebuilt;
            }
          }
        }

        // Fallback legado para remoteSafetyFotos / pendingSafetyBlobs
        Object.entries(localDraft.remoteSafetyFotos || {}).forEach(([k, url]) => {
          if (!localDraft.safetyPhotoItems?.[k] && url && !url.startsWith('blob:')) {
            initialItemPhotos[k] = [{ id: `leg_saf_${k}`, url, status: 'uploaded' }];
          }
        });
        for (const [safetyId, blobKey] of Object.entries(localDraft.pendingSafetyBlobs || {})) {
          if (localDraft.safetyPhotoItems?.[safetyId] || !blobKey || Boolean(localDraft.remoteSafetyFotos?.[safetyId])) continue;
          const blob = await getDraftBlob(blobKey);
          if (cancelled || !isMountedRef.current) return;
          if (blob) {
            const photoId = `leg_saf_${safetyId}_${Date.now()}`;
            const url = registerBlobUrl(URL.createObjectURL(blob));
            localSafetyBlobsRef.current[photoId] = blob;
            initialItemPhotos[safetyId] = [{
              id: photoId,
              url,
              blobKey,
              status: onlineNow ? 'uploading' : 'error',
              file: blob,
            }];
            if (onlineNow) {
              itemsToReupload.push({ itemId: safetyId, photoId, blob, url, blobKey });
            }
          }
        }

        if (localDraft.acessoriosChecks) {
          initialAccChecks = { ...initialAccChecks, ...localDraft.acessoriosChecks };
        }

        // Restore extra items from draft
        if (Array.isArray(localDraft.extraItems)) {
          const rebuiltExtras: ExtraUploadItem[] = [];
          for (const item of localDraft.extraItems) {
            if (item.remoteUrl && !item.remoteUrl.startsWith('blob:')) {
              rebuiltExtras.push({
                id: item.id,
                url: item.remoteUrl,
                status: 'uploaded',
              });
            } else if (item.blobKey) {
              const blob = await getDraftBlob(item.blobKey);
              if (cancelled || !isMountedRef.current) return;
              if (blob) {
                const url = registerBlobUrl(URL.createObjectURL(blob));
                localExtraBlobsRef.current[item.id] = blob;
                rebuiltExtras.push({
                  id: item.id,
                  url,
                  blobKey: item.blobKey,
                  status: onlineNow ? 'uploading' : 'error',
                  file: blob,
                });
                if (onlineNow) {
                  extrasToReupload.push({ extraId: item.id, blob, url, blobKey: item.blobKey });
                }
              }
            }
          }
          initialExtraItems = rebuiltExtras;
        }

        if (typeof localDraft.observacoes === 'string') {
          initialObs = localDraft.observacoes;
        }
        if (localDraft.itensSeguranca) {
          initialSafety = { ...initialSafety, ...localDraft.itensSeguranca };
        }
        if (typeof localDraft.step === 'number') {
          restoredStep = Math.max(0, Math.min(totalStepsForBoat - 1, localDraft.step));
        }
        if (typeof localDraft.activeAngleIdx === 'number') {
          restoredAngleIdx = Math.max(0, Math.min(angles.length - 1, localDraft.activeAngleIdx));
        }

        // Se estava na etapa de fotos e a seção salva já cumpriu o mínimo de fotos, pula para a próxima pendente
        const currentSavedAngle = angles[restoredAngleIdx];
        if (
          restoredStep === 0 &&
          currentSavedAngle &&
          (initialAnglePhotos[currentSavedAngle.angleKey]?.length || 0) >= getAngleMinPhotos(currentSavedAngle)
        ) {
          const nextMissing = findNextMissingAngleIdx(initialAnglePhotos, restoredAngleIdx);
          if (nextMissing !== -1) {
            restoredAngleIdx = nextMissing;
          }
        }

        const restoredCount = angles.filter(
          (a) => a.required && (initialAnglePhotos[a.angleKey]?.length || 0) >= getAngleMinPhotos(a)
        ).length;
        const totalPhotoCount = Object.values(initialAnglePhotos).reduce((acc, l) => acc + l.length, 0);
        if (
          restoredFromCrash ||
          totalPhotoCount > 0 ||
          initialExtraItems.length > 0 ||
          initialObs.trim().length > 0 ||
          Object.values(initialSafety).some(Boolean) ||
          Object.keys(initialItemPhotos).length > 0 ||
          Object.keys(initialAccChecks).length > 0
        ) {
          setDraftRestoredBanner(
            `Progresso restaurado automaticamente (${restoredCount}/${totalRequired} seções · ${totalPhotoCount} foto(s))`
          );
          setIsDraftSaved(true);
          setSyncBadge('local');
        }
      }

      anglePhotosRef.current = initialAnglePhotos;
      itemPhotosRef.current = initialItemPhotos;
      acessoriosChecksRef.current = initialAccChecks;
      extraUploadsRef.current = initialExtraItems;
      itensSegurancaRef.current = initialSafety;
      observacoesRef.current = initialObs;
      stepRef.current = restoredStep;
      activeAngleIdxRef.current = restoredAngleIdx;

      setAnglePhotos(initialAnglePhotos);
      setItemPhotos(initialItemPhotos);
      setAcessoriosChecks(initialAccChecks);
      setExtraUploads(initialExtraItems);
      setObservacoes(initialObs);
      setItensSeguranca(initialSafety);
      setStep(restoredStep);
      setActiveAngleIdx(restoredAngleIdx);

      isDraftHydratedRef.current = true;

      // Retomar uploads pendentes em 2º plano
      for (const item of anglesToReupload) {
        const gen = angleGenerationRef.current[item.angleKey] || 0;
        void startMultiAngleUpload(item.angleKey, item.photoId, item.blob, item.url, item.blobKey, gen);
      }
      for (const sItem of itemsToReupload) {
        const gen = safetyGenerationRef.current[sItem.itemId] || 0;
        void startMultiItemUpload(sItem.itemId, sItem.photoId, sItem.blob, sItem.url, sItem.blobKey, gen);
      }
      for (const extra of extrasToReupload) {
        void startExtraUpload(extra.extraId, extra.blob, extra.url, extra.blobKey);
      }

      // FASE 2 (SERVIDOR EM BACKGROUND): Mescla progresso da nuvem sem sobrescrever toques locais desta sessão
      const serverDraft = await fetchChecklistDraftFromServer(lookupParams);
      if (cancelled || !isMountedRef.current || !serverDraft || !isDraftNonEmpty(serverDraft)) {
        return;
      }

      const touched = sessionTouchedAnglesRef.current;
      const touchedSafety = sessionTouchedSafetyRef.current;
      const filteredServerDraft: ChecklistDraftRecord = {
        ...serverDraft,
        remoteFotos: Object.fromEntries(
          Object.entries(serverDraft.remoteFotos || {}).filter(([k]) => !touched.has(k))
        ),
        anglePhotoItems: serverDraft.anglePhotoItems
          ? Object.fromEntries(
              Object.entries(serverDraft.anglePhotoItems).filter(([k]) => !touched.has(k))
            )
          : undefined,
        angleTimestamps: Object.fromEntries(
          Object.entries(serverDraft.angleTimestamps || {}).filter(([k]) => !touched.has(k))
        ),
        deletedAngles: Object.fromEntries(
          Object.entries(serverDraft.deletedAngles || {}).filter(([k]) => !touched.has(k))
        ),
        remoteSafetyFotos: Object.fromEntries(
          Object.entries(serverDraft.remoteSafetyFotos || {}).filter(([k]) => !touchedSafety.has(k))
        ),
        safetyPhotoItems: serverDraft.safetyPhotoItems
          ? Object.fromEntries(
              Object.entries(serverDraft.safetyPhotoItems).filter(([k]) => !touchedSafety.has(k))
            )
          : undefined,
        safetyTimestamps: Object.fromEntries(
          Object.entries(serverDraft.safetyTimestamps || {}).filter(([k]) => !touchedSafety.has(k))
        ),
        deletedSafetyFotos: Object.fromEntries(
          Object.entries(serverDraft.deletedSafetyFotos || {}).filter(([k]) => !touchedSafety.has(k))
        ),
      };

      const currentLive = buildDraftRecord();
      const merged = mergeChecklistDrafts(currentLive, filteredServerDraft);

      let changedByServer = false;
      const nextAnglePhotos: Record<string, PhotoUploadItem[]> = { ...anglePhotosRef.current };

      if (merged.anglePhotoItems) {
        Object.entries(merged.anglePhotoItems).forEach(([k, items]) => {
          if (touched.has(k)) return;
          const existing = nextAnglePhotos[k] || [];
          const existingIds = new Set(existing.map((p) => p.id));
          const existingUrls = new Set(existing.map((p) => p.url));
          const additions: PhotoUploadItem[] = [];
          for (const it of items || []) {
            if (it.remoteUrl && !it.remoteUrl.startsWith('blob:') && !existingIds.has(it.id) && !existingUrls.has(it.remoteUrl)) {
              additions.push({ id: it.id, url: it.remoteUrl, status: 'uploaded' });
            }
          }
          if (additions.length > 0) {
            nextAnglePhotos[k] = [...existing, ...additions];
            changedByServer = true;
          }
        });
      }
      Object.entries(merged.remoteFotos || {}).forEach(([k, url]) => {
        if (touched.has(k)) return;
        const existing = nextAnglePhotos[k] || [];
        if (url && !url.startsWith('blob:') && existing.length === 0) {
          nextAnglePhotos[k] = [{ id: `srv_ang_${k}`, url, status: 'uploaded' }];
          changedByServer = true;
        }
      });

      // Respeitar exclusões mais recentes vindas do servidor
      Object.entries(merged.deletedAngles || {}).forEach(([k, delTs]) => {
        if (touched.has(k)) return;
        const ts = merged.angleTimestamps?.[k] || 0;
        if (delTs > ts && nextAnglePhotos[k]?.length) {
          nextAnglePhotos[k].forEach((p) => {
            if (p.url.startsWith('blob:')) revokeBlobUrl(p.url);
          });
          delete nextAnglePhotos[k];
          changedByServer = true;
        }
      });

      angleTimestampsRef.current = { ...(merged.angleTimestamps || {}), ...angleTimestampsRef.current };
      deletedAnglesRef.current = { ...(merged.deletedAngles || {}), ...deletedAnglesRef.current };

      if (changedByServer) {
        anglePhotosRef.current = nextAnglePhotos;
        setAnglePhotos(nextAnglePhotos);
      }

      // Aplicar fotos de equipamentos vindas do servidor (para itens não tocados nesta sessão)
      const nextItemPhotos: Record<string, PhotoUploadItem[]> = { ...itemPhotosRef.current };
      let safetyChangedByServer = false;

      if (merged.safetyPhotoItems) {
        Object.entries(merged.safetyPhotoItems).forEach(([k, items]) => {
          if (touchedSafety.has(k)) return;
          const existing = nextItemPhotos[k] || [];
          const existingIds = new Set(existing.map((p) => p.id));
          const existingUrls = new Set(existing.map((p) => p.url));
          const additions: PhotoUploadItem[] = [];
          for (const it of items || []) {
            if (it.remoteUrl && !it.remoteUrl.startsWith('blob:') && !existingIds.has(it.id) && !existingUrls.has(it.remoteUrl)) {
              additions.push({ id: it.id, url: it.remoteUrl, status: 'uploaded' });
            }
          }
          if (additions.length > 0) {
            nextItemPhotos[k] = [...existing, ...additions];
            safetyChangedByServer = true;
          }
        });
      }
      Object.entries(merged.remoteSafetyFotos || {}).forEach(([k, url]) => {
        if (touchedSafety.has(k)) return;
        const existing = nextItemPhotos[k] || [];
        if (url && !url.startsWith('blob:') && existing.length === 0) {
          nextItemPhotos[k] = [{ id: `srv_saf_${k}`, url, status: 'uploaded' }];
          safetyChangedByServer = true;
        }
      });

      Object.entries(merged.deletedSafetyFotos || {}).forEach(([k, delTs]) => {
        if (touchedSafety.has(k)) return;
        const ts = merged.safetyTimestamps?.[k] || 0;
        if (delTs > ts && nextItemPhotos[k]?.length) {
          nextItemPhotos[k].forEach((p) => {
            if (p.url.startsWith('blob:')) revokeBlobUrl(p.url);
          });
          delete nextItemPhotos[k];
          safetyChangedByServer = true;
        }
      });

      safetyTimestampsRef.current = { ...(merged.safetyTimestamps || {}), ...safetyTimestampsRef.current };
      deletedSafetyFotosRef.current = { ...(merged.deletedSafetyFotos || {}), ...deletedSafetyFotosRef.current };

      if (safetyChangedByServer) {
        itemPhotosRef.current = nextItemPhotos;
        setItemPhotos(nextItemPhotos);
        changedByServer = true;
      }

      // Mesclar extras remotos do servidor que ainda não existem localmente
      const existingExtraIds = new Set(extraUploadsRef.current.map((e) => e.id));
      const newServerExtras: ExtraUploadItem[] = [];
      for (const item of filteredServerDraft.extraItems || []) {
        if (item.remoteUrl && !item.remoteUrl.startsWith('blob:') && !existingExtraIds.has(item.id)) {
          newServerExtras.push({ id: item.id, url: item.remoteUrl, status: 'uploaded' });
        }
      }
      if (newServerExtras.length > 0) {
        const combinedExtras = [...extraUploadsRef.current, ...newServerExtras];
        extraUploadsRef.current = combinedExtras;
        setExtraUploads(combinedExtras);
        changedByServer = true;
      }

      if (!hasDirtyChangesRef.current) {
        if (typeof merged.observacoes === 'string' && merged.observacoes !== observacoesRef.current) {
          observacoesRef.current = merged.observacoes;
          setObservacoes(merged.observacoes);
          changedByServer = true;
        }
        if (merged.itensSeguranca) {
          const nextSaf = { ...initialSafety, ...merged.itensSeguranca };
          itensSegurancaRef.current = nextSaf;
          setItensSeguranca(nextSaf);
        }
        if (merged.acessoriosChecks) {
          const nextAcc = { ...initialAccChecks, ...merged.acessoriosChecks };
          acessoriosChecksRef.current = nextAcc;
          setAcessoriosChecks(nextAcc);
        }
        if (!localDraft && typeof merged.step === 'number') {
          const clampedStep = Math.max(0, Math.min(totalStepsForBoat - 1, merged.step));
          stepRef.current = clampedStep;
          setStep(clampedStep);
        }
        if (!localDraft && typeof merged.activeAngleIdx === 'number') {
          let targetIdx = Math.max(0, Math.min(angles.length - 1, merged.activeAngleIdx));
          const targetAngle = angles[targetIdx];
          if (targetAngle && (nextAnglePhotos[targetAngle.angleKey]?.length || 0) >= getAngleMinPhotos(targetAngle)) {
            const nxt = findNextMissingAngleIdx(nextAnglePhotos, targetIdx);
            if (nxt !== -1) targetIdx = nxt;
          }
          activeAngleIdxRef.current = targetIdx;
          setActiveAngleIdx(targetIdx);
        }
      }

      if (changedByServer || !localDraft) {
        hasExistingDraftRef.current = true;
        hasDirtyChangesRef.current = true;
        await saveChecklistDraft(merged);
        if (isMountedRef.current) {
          const count = angles.filter(
            (a) => a.required && (nextAnglePhotos[a.angleKey]?.length || 0) >= getAngleMinPhotos(a)
          ).length;
          setDraftRestoredBanner(`Progresso restaurado da nuvem (${count}/${totalRequired} seções)`);
          setIsDraftSaved(true);
          onDraftChange?.();
        }
      }
      if (isMountedRef.current) {
        setSyncBadge('cloud');
      }
    })();

    return () => {
      cancelled = true;
      // Flush síncrono + keepalive ao desmontar, exceto após conclusão/descarte explícito
      if (
        !skipUnmountFlushRef.current &&
        isDraftHydratedRef.current &&
        hasProgressNow() &&
        (hasDirtyChangesRef.current || hasExistingDraftRef.current)
      ) {
        const rec = buildDraftRecord();
        saveChecklistDraftSync(rec);
        void syncChecklistDraftToServer(rec, { keepalive: true });
      }
    };
  }, [isOpen, draftKey, lookupParams, tipo, isJetSki, angles.length, totalRequired, restoredFromCrash, registerBlobUrl, revokeAllBlobs, findNextMissingAngleIdx]);

  // Auto-hide restored banner after 5s
  useEffect(() => {
    if (!draftRestoredBanner) return;
    const t = setTimeout(() => setDraftRestoredBanner(null), 5000);
    return () => clearTimeout(t);
  }, [draftRestoredBanner]);

  // Debounced auto-save for step, active angle, safety toggles, accessories and observations
  useEffect(() => {
    if (!isOpen || !isDraftHydratedRef.current) return;
    scheduleDraftSave(250);
  }, [isOpen, step, activeAngleIdx, itensSeguranca, acessoriosChecks, observacoes, scheduleDraftSave]);

  // Immediate flush on lock/background/unload/beforeunload + online/visibility auto-retry
  useEffect(() => {
    if (!isOpen) return;

    const flushEverywhere = () => {
      if (
        skipUnmountFlushRef.current ||
        !isDraftHydratedRef.current ||
        !hasProgressNow() ||
        (!hasDirtyChangesRef.current && !hasExistingDraftRef.current)
      ) {
        return;
      }
      persistDraftSyncOnly();
      const rec = buildDraftRecord();
      void saveChecklistDraft(rec);
      void syncChecklistDraftToServer(rec, { keepalive: true });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushEverywhere();
      } else if (document.visibilityState === 'visible') {
        if (navigator.onLine) {
          setIsOnline(true);
          void retryFailedUploads();
        }
      }
    };

    const handlePageHide = () => {
      flushEverywhere();
    };

    const handleOnline = () => {
      setIsOnline(true);
      void retryFailedUploads();
      if (
        isDraftHydratedRef.current &&
        hasProgressNow() &&
        (hasDirtyChangesRef.current || hasExistingDraftRef.current)
      ) {
        void persistDraftNow({ syncServer: true });
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [isOpen, hasProgressNow, persistDraftSyncOnly, buildDraftRecord, persistDraftNow, retryFailedUploads]);

  const getItemPhotoMode = (item: BoatChecklistItemConfig, isSafety: boolean): ChecklistPhotoMode =>
    item.photoMode ?? (isSafety ? 'required' : 'none');
  const getItemRequired = (item: BoatChecklistItemConfig, isSafety: boolean): boolean =>
    typeof item.required === 'boolean' ? item.required : isSafety;

  const allEquipmentDescriptors = useMemo(() => {
    return [
      ...safetyItems.map((item) => ({
        item,
        isSafety: true,
        photoMode: getItemPhotoMode(item, true),
        required: getItemRequired(item, true),
      })),
      ...accessoryItems.map((item) => ({
        item,
        isSafety: false,
        photoMode: getItemPhotoMode(item, false),
        required: getItemRequired(item, false),
      })),
    ];
  }, [safetyItems, accessoryItems]);

  const requiredPhotoItems = allEquipmentDescriptors.filter(
    (d) => d.photoMode === 'required' && d.required
  );
  const missingRequiredItemPhotos = requiredPhotoItems.filter((d) => {
    const isAbsent = acessoriosChecks[d.item.id] === false && (itemPhotos[d.item.id]?.length || 0) === 0;
    if (isAbsent) return false;
    return (itemPhotos[d.item.id]?.length || 0) < getItemMinPhotos(d.item);
  }).length;

  const requiredCheckItems = allEquipmentDescriptors.filter(
    (d) => d.photoMode !== 'required' && d.required
  );
  const missingRequiredItemChecks = requiredCheckItems.filter(
    (d) => !(d.item.id in acessoriosChecks)
  ).length;

  const hasReportedIssue = allEquipmentDescriptors.some(
    (d) => acessoriosChecks[d.item.id] === false
  );
  const missingRequiredObs =
    requireObsOnIssue && hasReportedIssue && observacoes.trim().length === 0;

  const filledRequired = angles.filter(
    (a) => a.required && (anglePhotos[a.angleKey]?.length || 0) >= getAngleMinPhotos(a)
  ).length;
  const isPhotosComplete = filledRequired >= totalRequired;
  const isEquipmentComplete =
    missingRequiredItemPhotos === 0 && missingRequiredItemChecks === 0;
  const isComplete = isPhotosComplete && isEquipmentComplete && !missingRequiredObs;

  const allAngleItems = Object.values(anglePhotos).flat();
  const allSafetyItemsList = Object.values(itemPhotos).flat();
  const uploadingAnglesCount = allAngleItems.filter((p) => p.status === 'uploading').length;
  const uploadingSafetyCount = allSafetyItemsList.filter((p) => p.status === 'uploading').length;
  const uploadingExtrasCount = extraUploads.filter((item) => item.status === 'uploading').length;
  const uploadingCount = uploadingAnglesCount + uploadingSafetyCount + uploadingExtrasCount;

  const failedAngleCount = allAngleItems.filter((p) => p.status === 'error').length;
  const failedSafetyCount = allSafetyItemsList.filter((p) => p.status === 'error').length;
  const failedExtrasCount = extraUploads.filter((item) => item.status === 'error').length;
  const errorCount = failedAngleCount + failedSafetyCount + failedExtrasCount;

  const isUploadingBlob =
    uploadingCount > 0 ||
    allAngleItems.some((p) => p.url.startsWith('blob:')) ||
    allSafetyItemsList.some((p) => p.url.startsWith('blob:')) ||
    fotosExtras.some((url) => url.startsWith('blob:'));

  const executeSubmit = useCallback(async () => {
    if (!isPhotosComplete) {
      setInlineError(`Por favor, capture as fotos obrigatórias de todas as ${totalRequired} seções antes de concluir.`);
      return;
    }

    if (missingRequiredItemPhotos > 0) {
      setInlineError(`Capture as fotos obrigatórias de todos os itens exigidos (${missingRequiredItemPhotos} pendente(s)) antes de concluir.`);
      return;
    }

    if (missingRequiredItemChecks > 0) {
      setInlineError(`Responda todos os itens obrigatórios de equipamentos/acessórios (${missingRequiredItemChecks} pendente(s)) antes de concluir.`);
      return;
    }

    if (missingRequiredObs) {
      setInlineError('Informe uma observação descrevendo a falta ou avaria apontada antes de concluir.');
      return;
    }

    const hasPendingLocalBlob =
      Object.values(anglePhotosRef.current).flat().some((p) => p.url.startsWith('blob:')) ||
      Object.values(itemPhotosRef.current).flat().some((p) => p.url.startsWith('blob:')) ||
      extraUploadsRef.current.some((item) => item.url.startsWith('blob:'));

    if (hasPendingLocalBlob) {
      setInlineError('Ainda existem fotos pendentes de envio. Verifique sua conexão e tente novamente.');
      setWaitingForUploadsToFinish(false);
      void retryFailedUploads();
      return;
    }

    try {
      setInlineError(null);
      setIsSubmitting(true);

      const serializedAngleFotos = serializePhotosRecord(
        Object.fromEntries(
          Object.entries(anglePhotosRef.current).map(([k, list]) => [k, list.map((p) => p.url)])
        )
      );
      const serializedItemFotos = serializePhotosRecord(
        Object.fromEntries(
          Object.entries(itemPhotosRef.current).map(([k, list]) => [k, list.map((p) => p.url)])
        )
      );

      await onSuccess({
        tipo,
        fotos: serializedAngleFotos,
        fotosExtras: extraUploadsRef.current.map((item) => item.url),
        itensSeguranca: hasEquipmentStep
          ? buildChecklistEquipamentosPayload({
              safetyItems,
              accessoryItems,
              safetyFotos: serializedItemFotos,
              acessoriosChecks: acessoriosChecksRef.current,
            })
          : undefined,
        observacoes: observacoesRef.current,
      });

      skipUnmountFlushRef.current = true;
      await deleteChecklistDraftEverywhere(lookupParams);
      setActiveChecklistSession(null);
      onDraftChange?.();
      onClose();
    } catch (err: any) {
      console.error('Erro ao salvar checklist:', err);
      setInlineError(
        err?.message ||
          'Erro ao sincronizar checklist com o servidor. Suas fotos continuam salvas neste aparelho — toque em Concluir para tentar novamente.'
      );
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
        setWaitingForUploadsToFinish(false);
      }
    }
  }, [
    isPhotosComplete,
    missingRequiredItemPhotos,
    missingRequiredItemChecks,
    missingRequiredObs,
    totalRequired,
    safetyItems,
    accessoryItems,
    hasEquipmentStep,
    onSuccess,
    tipo,
    lookupParams,
    onDraftChange,
    onClose,
    retryFailedUploads,
  ]);

  // Se o operador clicou em Concluir enquanto as últimas fotos subiam em 2º plano, finaliza assim que acabarem
  useEffect(() => {
    if (!waitingForUploadsToFinish) return;
    if (errorCount > 0) {
      setWaitingForUploadsToFinish(false);
      return;
    }
    if (uploadingCount === 0 && !isUploadingBlob && !isSubmitting) {
      void executeSubmit();
    }
  }, [waitingForUploadsToFinish, uploadingCount, errorCount, isUploadingBlob, isSubmitting, executeSubmit]);

  if (!isOpen) return null;

  const getTipoLabel = () => {
    switch (tipo) {
      case 'descida': return { label: 'Checklist de Descida', sub: 'Descida para a água / Rampa', color: 'bg-blue-100 text-blue-700 border-blue-300' };
      case 'subida':  return { label: 'Checklist de Subida', sub: 'Retorno da água / Vaga Seca', color: 'bg-emerald-100 text-emerald-700 border-emerald-300' };
      case 'saida':   return { label: 'Checklist de Saída', sub: 'Partida para navegação no mar', color: 'bg-cyan-100 text-cyan-700 border-cyan-300' };
      case 'retorno': return { label: 'Checklist de Chegada', sub: 'Retorno da navegação', color: 'bg-amber-100 text-amber-700 border-amber-300' };
      default:        return { label: 'Checklist Operacional', sub: 'Vistoria e Registro', color: 'bg-purple-100 text-purple-700 border-purple-300' };
    }
  };

  /* ── HANDLERS ── */

  const changeStep = (nextStep: number) => {
    const clamped = Math.max(0, Math.min(totalSteps - 1, nextStep));
    stepRef.current = clamped;
    setStep(clamped);
    persistDraftSyncOnly();
    void persistDraftNow({ syncServer: false });
  };

  const triggerSafetyCamera = (safetyId: string) => {
    pendingSafetyIdRef.current = safetyId;
    safetyCameraInputRef.current?.click();
  };

  const triggerSafetyGallery = (safetyId: string, allowMultiple = true) => {
    pendingSafetyIdRef.current = safetyId;
    if (safetyGalleryInputRef.current) {
      safetyGalleryInputRef.current.multiple = allowMultiple;
    }
    safetyGalleryInputRef.current?.click();
  };

  const handleSafetyFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    const itemId = pendingSafetyIdRef.current;
    if (rawFiles.length === 0 || !itemId) return;

    const itemDescriptor = allEquipmentDescriptors.find((d) => d.item.id === itemId);
    const allowMultiple = itemDescriptor ? itemDescriptor.item.allowMultiplePhotos !== false : true;
    const filesToProcess = allowMultiple ? rawFiles : rawFiles.slice(0, 1);

    setInlineError(null);
    hasDirtyChangesRef.current = true;

    let gen = safetyGenerationRef.current[itemId] || 0;
    if (!allowMultiple) {
      gen += 1;
      safetyGenerationRef.current[itemId] = gen;
      const prevItems = itemPhotosRef.current[itemId] || [];
      for (const prev of prevItems) {
        revokeBlobUrl(prev.url);
        delete localSafetyBlobsRef.current[prev.id];
        if (prev.blobKey) await deleteDraftBlob(prev.blobKey);
      }
      await deleteDraftBlob(buildSafetyBlobKey(draftKey, itemId));
      const clearedMap = { ...itemPhotosRef.current };
      delete clearedMap[itemId];
      itemPhotosRef.current = clearedMap;
      setItemPhotos(clearedMap);
    }

    for (const file of filesToProcess) {
      const compressedBlob = await prepareChecklistPhoto(file);
      if (!isMountedRef.current || (safetyGenerationRef.current[itemId] || 0) !== gen) return;

      const photoId = `saf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const blobKey = buildSafetyPhotoBlobKey(draftKey, itemId, photoId);
      await saveDraftBlob(blobKey, compressedBlob);
      if (!isMountedRef.current || (safetyGenerationRef.current[itemId] || 0) !== gen) return;

      const previewUrl = registerBlobUrl(URL.createObjectURL(compressedBlob));
      localSafetyBlobsRef.current[photoId] = compressedBlob;
      safetyTimestampsRef.current[itemId] = Date.now();
      delete deletedSafetyFotosRef.current[itemId];
      sessionTouchedSafetyRef.current.add(itemId);

      if (acessoriosChecksRef.current[itemId] === false) {
        const nextChecks = { ...acessoriosChecksRef.current };
        delete nextChecks[itemId];
        acessoriosChecksRef.current = nextChecks;
        setAcessoriosChecks(nextChecks);
      }

      const newPhotoItem: PhotoUploadItem = {
        id: photoId,
        url: previewUrl,
        blobKey,
        status: 'uploading',
        file: compressedBlob,
      };
      const existingList = allowMultiple ? (itemPhotosRef.current[itemId] || []) : [];
      const updatedList = [...existingList, newPhotoItem];
      const nextMap = { ...itemPhotosRef.current, [itemId]: updatedList };
      itemPhotosRef.current = nextMap;
      setItemPhotos(nextMap);

      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: false });
      void startMultiItemUpload(itemId, photoId, compressedBlob, previewUrl, blobKey, gen);
    }
  };

  const handleRetryItemPhoto = async (itemId: string, photoId?: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const list = itemPhotosRef.current[itemId] || [];
    const targets = photoId ? list.filter((p) => p.id === photoId) : list.filter((p) => p.status === 'error');
    const gen = safetyGenerationRef.current[itemId] || 0;

    for (const item of targets) {
      let file: File | Blob | undefined = item.file || localSafetyBlobsRef.current[item.id];
      if (!file) {
        const bk = item.blobKey || buildSafetyPhotoBlobKey(draftKey, itemId, item.id);
        const stored = (await getDraftBlob(bk)) || (await getDraftBlob(buildSafetyBlobKey(draftKey, itemId)));
        if (stored) file = stored;
      }
      if (!file || !isMountedRef.current) continue;

      const previewUrl = item.url || registerBlobUrl(URL.createObjectURL(file));
      const updatedList = (itemPhotosRef.current[itemId] || []).map((p) =>
        p.id === item.id ? { ...p, url: previewUrl, status: 'uploading' as UploadStatus, file } : p
      );
      const nextMap = { ...itemPhotosRef.current, [itemId]: updatedList };
      itemPhotosRef.current = nextMap;
      setItemPhotos(nextMap);

      void startMultiItemUpload(itemId, item.id, file, previewUrl, item.blobKey, gen);
    }
  };

  const handleDeleteItemPhoto = async (itemId: string, photoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    hasDirtyChangesRef.current = true;
    sessionTouchedSafetyRef.current.add(itemId);

    const existing = itemPhotosRef.current[itemId] || [];
    const target = existing.find((p) => p.id === photoId);
    if (target) {
      revokeBlobUrl(target.url);
      delete localSafetyBlobsRef.current[target.id];
      if (target.blobKey) await deleteDraftBlob(target.blobKey);
    }

    const remaining = existing.filter((p) => p.id !== photoId);
    const nextMap = { ...itemPhotosRef.current };
    if (remaining.length > 0) {
      nextMap[itemId] = remaining;
      safetyTimestampsRef.current[itemId] = Date.now();
    } else {
      delete nextMap[itemId];
      delete safetyTimestampsRef.current[itemId];
      deletedSafetyFotosRef.current[itemId] = Date.now();
      safetyGenerationRef.current[itemId] = (safetyGenerationRef.current[itemId] || 0) + 1;
      await deleteDraftBlob(buildSafetyBlobKey(draftKey, itemId));
    }
    itemPhotosRef.current = nextMap;
    setItemPhotos(nextMap);

    if (hasProgressNow()) {
      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: true });
    } else {
      await deleteChecklistDraftEverywhere(lookupParams);
      hasExistingDraftRef.current = false;
      setIsDraftSaved(false);
      setSyncBadge(null);
      onDraftChange?.();
    }
  };

  const changeActiveAngle = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(angles.length - 1, nextIdx));
    activeAngleIdxRef.current = clamped;
    setActiveAngleIdx(clamped);
    persistDraftSyncOnly();
    void persistDraftNow({ syncServer: false });
  };

  const triggerAngleCamera = (angleKey: string) => {
    pendingAngleKeyRef.current = angleKey;
    angleCameraInputRef.current?.click();
  };

  const triggerAngleGallery = (angleKey: string) => {
    pendingAngleKeyRef.current = angleKey;
    const angleObj = angles.find((a) => a.angleKey === angleKey);
    if (angleGalleryInputRef.current) {
      angleGalleryInputRef.current.multiple = angleObj?.allowMultiple ?? !isJetSki;
    }
    angleGalleryInputRef.current?.click();
  };

  const triggerExtraCamera = () => {
    setShowExtraSourceMenu(false);
    extraCameraInputRef.current?.click();
  };

  const triggerExtraGallery = () => {
    setShowExtraSourceMenu(false);
    extraGalleryInputRef.current?.click();
  };

  const handleAngleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (rawFiles.length === 0) return;

    const currentActiveAngle = angles[activeAngleIdxRef.current];
    const angleKey = pendingAngleKeyRef.current || currentActiveAngle?.angleKey;
    if (!angleKey) return;

    const angleObj = angles.find((a) => a.angleKey === angleKey) || currentActiveAngle;
    const allowMultiple = angleObj?.allowMultiple ?? !isJetSki;
    const filesToProcess = allowMultiple ? rawFiles : rawFiles.slice(0, 1);

    setInlineError(null);
    hasDirtyChangesRef.current = true;

    let gen = angleGenerationRef.current[angleKey] || 0;
    if (!allowMultiple) {
      gen += 1;
      angleGenerationRef.current[angleKey] = gen;
      const prevItems = anglePhotosRef.current[angleKey] || [];
      for (const prev of prevItems) {
        revokeBlobUrl(prev.url);
        delete localAngleBlobsRef.current[prev.id];
        if (prev.blobKey) await deleteDraftBlob(prev.blobKey);
      }
      await deleteDraftBlob(buildAngleBlobKey(draftKey, angleKey));
      const clearedMap = { ...anglePhotosRef.current };
      delete clearedMap[angleKey];
      anglePhotosRef.current = clearedMap;
      setAnglePhotos(clearedMap);
    }

    let latestMap = anglePhotosRef.current;

    for (const file of filesToProcess) {
      const compressedBlob = await prepareChecklistPhoto(file);
      if (!isMountedRef.current || (angleGenerationRef.current[angleKey] || 0) !== gen) return;

      const photoId = `ang_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const blobKey = buildAnglePhotoBlobKey(draftKey, angleKey, photoId);
      await saveDraftBlob(blobKey, compressedBlob);
      if (!isMountedRef.current || (angleGenerationRef.current[angleKey] || 0) !== gen) return;

      const previewUrl = registerBlobUrl(URL.createObjectURL(compressedBlob));
      localAngleBlobsRef.current[photoId] = compressedBlob;
      angleTimestampsRef.current[angleKey] = Date.now();
      delete deletedAnglesRef.current[angleKey];
      sessionTouchedAnglesRef.current.add(angleKey);

      const newPhotoItem: PhotoUploadItem = {
        id: photoId,
        url: previewUrl,
        blobKey,
        status: 'uploading',
        file: compressedBlob,
      };
      const existingList = allowMultiple ? (anglePhotosRef.current[angleKey] || []) : [];
      const updatedList = [...existingList, newPhotoItem];
      latestMap = { ...anglePhotosRef.current, [angleKey]: updatedList };
      anglePhotosRef.current = latestMap;
      setAnglePhotos(latestMap);
      setSelectedAnglePhotoIdx((prev) => ({ ...prev, [angleKey]: updatedList.length - 1 }));

      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: false });
      void startMultiAngleUpload(angleKey, photoId, compressedBlob, previewUrl, blobKey, gen);
    }

    // Só auto-avança quando a seção é de foto única (ex.: Jet Ski)
    if (!allowMultiple) {
      const capturedIdx = angles.findIndex((a) => a.angleKey === angleKey);
      const baseIdx = capturedIdx >= 0 ? capturedIdx : activeAngleIdxRef.current;
      const nextIdx = findNextMissingAngleIdx(latestMap, baseIdx);
      if (nextIdx !== -1 && capturedIdx === activeAngleIdxRef.current) {
        activeAngleIdxRef.current = nextIdx;
        setActiveAngleIdx(nextIdx);
      }
    }
  };

  const handleRetryAngle = async (angleKey: string, photoId?: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const list = anglePhotosRef.current[angleKey] || [];
    const targets = photoId ? list.filter((p) => p.id === photoId) : list.filter((p) => p.status === 'error');
    const gen = angleGenerationRef.current[angleKey] || 0;

    for (const item of targets) {
      let file: File | Blob | undefined = item.file || localAngleBlobsRef.current[item.id];
      if (!file) {
        const bk = item.blobKey || buildAnglePhotoBlobKey(draftKey, angleKey, item.id);
        const stored = (await getDraftBlob(bk)) || (await getDraftBlob(buildAngleBlobKey(draftKey, angleKey)));
        if (stored) file = stored;
      }
      if (!file || !isMountedRef.current) continue;

      const previewUrl = item.url || registerBlobUrl(URL.createObjectURL(file));
      const updatedList = (anglePhotosRef.current[angleKey] || []).map((p) =>
        p.id === item.id ? { ...p, url: previewUrl, status: 'uploading' as UploadStatus, file } : p
      );
      const nextMap = { ...anglePhotosRef.current, [angleKey]: updatedList };
      anglePhotosRef.current = nextMap;
      setAnglePhotos(nextMap);

      void startMultiAngleUpload(angleKey, item.id, file, previewUrl, item.blobKey, gen);
    }
  };

  const handleCaptureExtra = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setInlineError(null);
    hasDirtyChangesRef.current = true;

    for (const file of files) {
      const compressedBlob = await prepareChecklistPhoto(file);
      if (!isMountedRef.current) return;

      const extraId = `extra_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const blobKey = buildExtraBlobKey(draftKey, extraId);
      await saveDraftBlob(blobKey, compressedBlob);
      if (!isMountedRef.current) return;

      const previewUrl = registerBlobUrl(URL.createObjectURL(compressedBlob));
      localExtraBlobsRef.current[extraId] = compressedBlob;

      const newItem: ExtraUploadItem = {
        id: extraId,
        url: previewUrl,
        blobKey,
        status: 'uploading',
        file: compressedBlob,
      };
      const updatedList = [...extraUploadsRef.current, newItem];
      extraUploadsRef.current = updatedList;
      setExtraUploads(updatedList);

      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: false });
      void startExtraUpload(extraId, compressedBlob, previewUrl, blobKey);
    }
  };

  const handleRetryExtra = async (extraId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = extraUploadsRef.current.find((item) => item.id === extraId);
    if (!target) return;

    let blob: File | Blob | undefined = target.file || localExtraBlobsRef.current[extraId];
    if (!blob && target.blobKey) {
      const stored = await getDraftBlob(target.blobKey);
      if (stored) blob = stored;
    }
    if (!blob || !isMountedRef.current) return;

    const updatedList = extraUploadsRef.current.map((item) =>
      item.id === extraId ? { ...item, status: 'uploading' as UploadStatus, file: blob } : item
    );
    extraUploadsRef.current = updatedList;
    setExtraUploads(updatedList);
    void startExtraUpload(extraId, blob, target.url, target.blobKey);
  };

  const handleRetryAllFailed = () => {
    setInlineError(null);
    void retryFailedUploads();
  };

  const handleDeleteAnglePhotoItem = async (angleKey: string, photoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    hasDirtyChangesRef.current = true;
    sessionTouchedAnglesRef.current.add(angleKey);

    const existing = anglePhotosRef.current[angleKey] || [];
    const target = existing.find((p) => p.id === photoId);
    if (target) {
      revokeBlobUrl(target.url);
      delete localAngleBlobsRef.current[target.id];
      if (target.blobKey) await deleteDraftBlob(target.blobKey);
    }

    const remaining = existing.filter((p) => p.id !== photoId);
    const nextMap = { ...anglePhotosRef.current };
    if (remaining.length > 0) {
      nextMap[angleKey] = remaining;
      angleTimestampsRef.current[angleKey] = Date.now();
      setSelectedAnglePhotoIdx((prev) => ({
        ...prev,
        [angleKey]: Math.min(prev[angleKey] ?? remaining.length - 1, remaining.length - 1),
      }));
    } else {
      delete nextMap[angleKey];
      delete angleTimestampsRef.current[angleKey];
      deletedAnglesRef.current[angleKey] = Date.now();
      angleGenerationRef.current[angleKey] = (angleGenerationRef.current[angleKey] || 0) + 1;
      await deleteDraftBlob(buildAngleBlobKey(draftKey, angleKey));
    }
    anglePhotosRef.current = nextMap;
    setAnglePhotos(nextMap);

    if (hasProgressNow()) {
      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: true });
    } else {
      await deleteChecklistDraftEverywhere(lookupParams);
      hasExistingDraftRef.current = false;
      setIsDraftSaved(false);
      setSyncBadge(null);
      onDraftChange?.();
    }
  };

  const handleDeleteExtraPhoto = async (extraId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    hasDirtyChangesRef.current = true;

    const target = extraUploadsRef.current.find((x) => x.id === extraId);
    if (target) revokeBlobUrl(target.url);
    delete localExtraBlobsRef.current[extraId];

    const updatedList = extraUploadsRef.current.filter((x) => x.id !== extraId);
    extraUploadsRef.current = updatedList;
    setExtraUploads(updatedList);

    if (target?.blobKey) {
      await deleteDraftBlob(target.blobKey);
    }

    if (hasProgressNow()) {
      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: true });
    } else {
      await deleteChecklistDraftEverywhere(lookupParams);
      hasExistingDraftRef.current = false;
      setIsDraftSaved(false);
      setSyncBadge(null);
      onDraftChange?.();
    }
  };

  const handleRequestClose = async () => {
    if (!hasProgressNow() || (!hasDirtyChangesRef.current && !hasExistingDraftRef.current)) {
      if (!hasExistingDraftRef.current) {
        skipUnmountFlushRef.current = true;
        await deleteChecklistDraftEverywhere(lookupParams);
      }
      setActiveChecklistSession(null);
      onDraftChange?.();
      onClose();
      return;
    }
    setShowCloseConfirm(true);
  };

  const handlePauseAndKeepDraft = async () => {
    skipUnmountFlushRef.current = true;
    await persistDraftNow({ syncServer: true, keepalive: true });
    setActiveChecklistSession(null);
    setShowCloseConfirm(false);
    onDraftChange?.();
    onClose();
  };

  const handleDiscardDraftAndClose = async () => {
    skipUnmountFlushRef.current = true;
    await deleteChecklistDraftEverywhere(lookupParams);
    hasExistingDraftRef.current = false;
    setIsDraftSaved(false);
    setSyncBadge(null);
    setActiveChecklistSession(null);
    setShowCloseConfirm(false);
    onDraftChange?.();
    onClose();
  };

  const handleSubmit = async () => {
    if (!isPhotosComplete) {
      setInlineError(`Por favor, capture todas as ${totalRequired} fotos obrigatórias da embarcação antes de finalizar.`);
      return;
    }

    if (missingRequiredItemPhotos > 0) {
      setInlineError(`Capture a foto obrigatória de todos os itens exigidos (${missingRequiredItemPhotos} pendente(s)) antes de finalizar.`);
      return;
    }

    if (missingRequiredItemChecks > 0) {
      setInlineError(`Responda todos os itens obrigatórios de equipamentos/acessórios (${missingRequiredItemChecks} pendente(s)) antes de finalizar.`);
      return;
    }

    if (missingRequiredObs) {
      setInlineError('Informe uma observação descrevendo a falta ou avaria apontada antes de finalizar.');
      return;
    }

    if (errorCount > 0) {
      void retryFailedUploads();
      setWaitingForUploadsToFinish(true);
      return;
    }

    if (uploadingCount > 0 || isUploadingBlob) {
      setWaitingForUploadsToFinish(true);
      return;
    }

    await executeSubmit();
  };

  const typeInfo = getTipoLabel();
  const activeAngle = hasPhotoAnglesStep ? (angles[activeAngleIdx] || angles[0]) : undefined;
  const activeAngleItems = activeAngle ? (anglePhotos[activeAngle.angleKey] || []) : [];
  const activeSelectedIdx = activeAngle
    ? Math.max(0, Math.min(selectedAnglePhotoIdx[activeAngle.angleKey] ?? (activeAngleItems.length - 1), activeAngleItems.length - 1))
    : 0;
  const activePhotoItem = activeAngleItems.length > 0 ? activeAngleItems[activeSelectedIdx] : undefined;
  const activePhotoUrl = activePhotoItem?.url;
  const activeStatus = activeAngle ? getAggregatedPhotoStatus(activeAngleItems) : undefined;
  const totalPhotos = allAngleItems.length;
  const canAdvanceFromPhotos = isPhotosComplete;

  const handleNextStep = () => {
    if (step < totalSteps - 1) changeStep(step + 1);
  };
  const handlePrevStep = () => {
    if (step > 0) changeStep(step - 1);
  };

  const goToAngle = (idx: number) => {
    if (!hasPhotoAnglesStep) return;
    const clamped = Math.max(0, Math.min(angles.length - 1, idx));
    activeAngleIdxRef.current = clamped;
    setActiveAngleIdx(clamped);
    setPhotoViewMode('focus');
    changeStep(STEP_FOTOS);
  };

  const setItemCheckValue = (itemId: string, nextVal: boolean | null) => {
    hasDirtyChangesRef.current = true;
    const nextMap: Record<string, boolean> = { ...acessoriosChecksRef.current };
    if (nextVal === null) {
      delete nextMap[itemId];
    } else {
      nextMap[itemId] = nextVal;
    }
    acessoriosChecksRef.current = nextMap;
    setAcessoriosChecks(nextMap);
    persistDraftSyncOnly();
    void persistDraftNow({ syncServer: true });
  };

  const toggleItemAbsent = async (itemId: string) => {
    hasDirtyChangesRef.current = true;
    const isCurrentlyAbsent = acessoriosChecksRef.current[itemId] === false;
    const nextChecks: Record<string, boolean> = { ...acessoriosChecksRef.current };

    if (isCurrentlyAbsent) {
      delete nextChecks[itemId];
      acessoriosChecksRef.current = nextChecks;
      setAcessoriosChecks(nextChecks);
    } else {
      nextChecks[itemId] = false;
      acessoriosChecksRef.current = nextChecks;
      setAcessoriosChecks(nextChecks);

      const existingPhotos = itemPhotosRef.current[itemId] || [];
      if (existingPhotos.length > 0) {
        safetyGenerationRef.current[itemId] = (safetyGenerationRef.current[itemId] || 0) + 1;
        deletedSafetyFotosRef.current[itemId] = Date.now();
        delete safetyTimestampsRef.current[itemId];
        sessionTouchedSafetyRef.current.add(itemId);
        for (const p of existingPhotos) {
          revokeBlobUrl(p.url);
          delete localSafetyBlobsRef.current[p.id];
          if (p.blobKey) await deleteDraftBlob(p.blobKey);
        }
        await deleteDraftBlob(buildSafetyBlobKey(draftKey, itemId));
        const nextPhotos = { ...itemPhotosRef.current };
        delete nextPhotos[itemId];
        itemPhotosRef.current = nextPhotos;
        setItemPhotos(nextPhotos);
      }
    }

    if (hasProgressNow()) {
      persistDraftSyncOnly();
      await persistDraftNow({ syncServer: true });
    } else {
      await deleteChecklistDraftEverywhere(lookupParams);
      hasExistingDraftRef.current = false;
      setIsDraftSaved(false);
      setSyncBadge(null);
      onDraftChange?.();
    }
  };

  const checkableSafetyItems = safetyItems.filter(
    (item) => getItemPhotoMode(item, true) !== 'required'
  );
  const checkableAccessoryItems = accessoryItems.filter(
    (item) => getItemPhotoMode(item, false) !== 'required'
  );

  const allSafetyCheckablesOk =
    checkableSafetyItems.length > 0 &&
    checkableSafetyItems.every((item) => acessoriosChecks[item.id] === true);
  const allAccessoriesChecked =
    checkableAccessoryItems.length > 0 &&
    checkableAccessoryItems.every((item) => acessoriosChecks[item.id] === true);
  const checkedAccessoriesCount = accessoryItems.filter((item) => {
    const pm = getItemPhotoMode(item, false);
    return pm === 'required'
      ? (itemPhotos[item.id]?.length || 0) >= getItemMinPhotos(item)
      : acessoriosChecks[item.id] === true;
  }).length;

  const handleToggleAllCheckables = (
    items: BoatChecklistItemConfig[],
    allCurrentlyOk: boolean
  ) => {
    hasDirtyChangesRef.current = true;
    const nextMap: Record<string, boolean> = { ...acessoriosChecksRef.current };
    items.forEach((item) => {
      if (allCurrentlyOk) {
        delete nextMap[item.id];
      } else {
        nextMap[item.id] = true;
      }
    });
    acessoriosChecksRef.current = nextMap;
    setAcessoriosChecks(nextMap);
    persistDraftSyncOnly();
    void persistDraftNow({ syncServer: true });
  };

  const handleCardTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchSwipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleCardTouchEnd = (e: React.TouchEvent) => {
    const start = touchSwipeStartRef.current;
    touchSwipeStartRef.current = null;
    if (!start || e.changedTouches.length === 0) return;

    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && activeAngleIdx < angles.length - 1) {
        changeActiveAngle(activeAngleIdx + 1);
      } else if (dx > 0 && activeAngleIdx > 0) {
        changeActiveAngle(activeAngleIdx - 1);
      }
    }
  };

  const firstMissingIdx = angles.findIndex(
    (a) => a.required && (anglePhotos[a.angleKey]?.length || 0) < getAngleMinPhotos(a)
  );
  const nextMissingIdx = findNextMissingAngleIdx(anglePhotos, activeAngleIdx);

  /* ── RENDER ── */

  return (
    <div
      className="fixed inset-0 z-50 h-[100dvh] bg-white flex flex-col overflow-hidden"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* ═══════ INPUTS OCULTOS SEMPRE MONTADOS NA RAIZ DO MODAL ═══════ */}
      <input
        ref={angleCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleAngleFileSelected}
      />
      <input
        ref={angleGalleryInputRef}
        type="file"
        accept="image/*"
        multiple={activeAngle?.allowMultiple ?? !isJetSki}
        className="hidden"
        onChange={handleAngleFileSelected}
      />
      <input
        ref={safetyCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleSafetyFileSelected}
      />
      <input
        ref={safetyGalleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleSafetyFileSelected}
      />
      <input
        ref={extraCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleCaptureExtra}
      />
      <input
        ref={extraGalleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleCaptureExtra}
      />

      {/* ═══════ NATIVE-STYLE TOP BAR ═══════ */}
      <div className="bg-white border-b border-slate-100 shrink-0">
        <div className="px-3 sm:px-4 pt-2.5 pb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={step === 0 ? handleRequestClose : handlePrevStep}
            className="min-h-[40px] min-w-[40px] px-1 flex items-center gap-1 text-blue-600 font-semibold text-sm active:opacity-60 transition cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>{step === 0 ? 'Fechar' : 'Voltar'}</span>
          </button>

          <div className="text-center flex-1 min-w-0 px-1">
            <div className="flex items-center justify-center gap-1.5">
              <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {embarcacao.nome || 'Embarcação'}
                {boatCode && <span className="text-slate-400 font-mono text-xs sm:text-sm ml-1">#{boatCode}</span>}
              </h1>
              {isDraftSaved && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-black uppercase tracking-wider shrink-0 ${
                    syncBadge === 'cloud'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-sky-50 text-sky-700 border-sky-200'
                  }`}
                >
                  {syncBadge === 'cloud' && <Cloud className="w-2.5 h-2.5" />}
                  {syncBadge === 'cloud' ? 'Salvo na nuvem' : 'Salvo no aparelho'}
                </span>
              )}
            </div>
            <div className="flex items-center justify-center gap-1.5 mt-0.5">
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${typeInfo.color}`}>
                {typeInfo.label}
              </span>
              {hasPhotoAnglesStep && (
                <span className="text-[11px] font-mono font-bold text-slate-500">
                  {filledRequired}/{totalRequired}{totalPhotos !== filledRequired ? ` (${totalPhotos} ft)` : ''}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {step === STEP_FOTOS && hasPhotoAnglesStep && (
              <button
                type="button"
                onClick={() => setPhotoViewMode((m) => (m === 'focus' ? 'grid' : 'focus'))}
                title={photoViewMode === 'focus' ? 'Ver grade de ângulos' : 'Voltar ao modo foco'}
                className={`min-h-[40px] min-w-[40px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition cursor-pointer ${
                  photoViewMode === 'grid'
                    ? 'bg-blue-600 border-blue-700 text-white shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {photoViewMode === 'focus' ? (
                  <>
                    <LayoutGrid className="w-4 h-4" />
                    <span className="hidden sm:inline">Grade</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4" />
                    <span className="hidden sm:inline">Foco</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              className="min-h-[40px] min-w-[40px] p-2 text-slate-400 hover:text-slate-700 active:opacity-60 transition flex items-center justify-center cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Step indicator pills */}
        <div className="px-4 pb-2.5 flex items-center gap-2">
          {stepLabels.map((label, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (i <= step || (i > 0 && canAdvanceFromPhotos)) changeStep(i);
              }}
              className="flex-1 flex flex-col items-center gap-1 cursor-pointer"
            >
              <div
                className={`h-1.5 w-full rounded-full transition-colors duration-300 ${
                  i < step ? 'bg-emerald-500' : i === step ? 'bg-blue-600' : 'bg-slate-200'
                }`}
              />
              <span
                className={`text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  i === step ? 'text-blue-600' : i < step ? 'text-emerald-600' : 'text-slate-400'
                }`}
              >
                {label}
              </span>
            </button>
          ))}
        </div>

        {/* Status / Offline / Error / Restored Banners */}
        {!isOnline && (
          <div className="px-4 py-1.5 bg-amber-50 text-amber-800 border-t border-amber-200 flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
              <span>Sem internet — fotos salvas neste aparelho; envio automático ao reconectar.</span>
            </span>
          </div>
        )}

        {draftRestoredBanner && (
          <div className="px-4 py-1.5 bg-emerald-50 text-emerald-800 border-t border-emerald-200 flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{draftRestoredBanner}</span>
            </span>
            <button type="button" onClick={() => setDraftRestoredBanner(null)} className="p-0.5 text-emerald-700 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {inlineError && (
          <div className="px-4 py-2 bg-rose-50 text-rose-800 border-t border-rose-200 flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{inlineError}</span>
            </span>
            <button type="button" onClick={() => setInlineError(null)} className="p-1 text-rose-600 cursor-pointer shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {(errorCount > 0 || uploadingCount > 0) && (
          <div
            className={`px-4 py-1.5 flex items-center justify-between gap-2 text-xs font-bold border-t ${
              errorCount > 0
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-blue-50 text-blue-700 border-blue-100'
            }`}
          >
            {errorCount > 0 ? (
              <>
                <span className="flex items-center gap-1.5 truncate">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{errorCount} foto(s) pendente(s) de envio</span>
                </span>
                <button
                  type="button"
                  onClick={handleRetryAllFailed}
                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 shrink-0 active:scale-95 transition cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Reenviar
                </button>
              </>
            ) : (
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                <span>Enviando {uploadingCount} foto(s) em 2º plano — pode continuar</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* ═══════ MAIN SCROLLABLE CONTENT AREA ═══════ */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden ios-scroll overscroll-contain">

        {/* ────────── STEP: FOTOS ────────── */}
        {step === STEP_FOTOS && hasPhotoAnglesStep && activeAngle && photoViewMode === 'focus' && (() => {
          const activeMinPhotos = getAngleMinPhotos(activeAngle);
          const isActiveSatisfied = activeAngleItems.length >= activeMinPhotos;
          return (
          <div className="min-h-full flex flex-col justify-between">
            <div className="px-4 pt-3 pb-2 flex-1 flex flex-col gap-2.5">
              {/* Header do Ângulo / Seção acima do card */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight truncate">
                      {activeAngle.name}
                    </h2>
                    {activeAngle.allowMultiple && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${
                          isActiveSatisfied
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        {activeMinPhotos > 1
                          ? `${activeAngleItems.length}/${activeMinPhotos} fotos`
                          : activeAngleItems.length > 0
                          ? `${activeAngleItems.length} foto${activeAngleItems.length > 1 ? 's' : ''}`
                          : 'Várias fotos'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5 truncate">
                    {activeAngle.required
                      ? activeMinPhotos > 1
                        ? `Mínimo ${activeMinPhotos} fotos`
                        : 'Obrigatória'
                      : 'Opcional'}{' '}
                    · {activeAngleIdx + 1} de {angles.length} · {activeAngle.description}
                  </p>
                </div>
                {activeAngle.svgPath && (
                  <button
                    type="button"
                    onClick={() => setRefGuideAngle(activeAngle)}
                    className="py-1.5 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-full font-bold text-xs flex items-center gap-1.5 shrink-0 active:scale-95 transition cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Exemplo</span>
                  </button>
                )}
              </div>

              {/* Card Principal da Foto / Referência com Swipe Horizontal */}
              <div
                onTouchStart={handleCardTouchStart}
                onTouchEnd={handleCardTouchEnd}
                className={`relative flex-1 min-h-[220px] sm:min-h-[280px] rounded-2xl overflow-hidden border-2 transition-all ${
                  activePhotoItem
                    ? activePhotoItem.status === 'error'
                      ? 'border-rose-400 bg-rose-50'
                      : activePhotoItem.status === 'uploading'
                      ? 'border-blue-400 bg-blue-50'
                      : isActiveSatisfied
                      ? 'border-emerald-400 bg-emerald-50'
                      : 'border-amber-400 bg-amber-50'
                    : 'border-dashed border-slate-300 bg-slate-50'
                }`}
              >
                {activePhotoItem && activePhotoUrl ? (
                  <>
                    <img
                      src={activePhotoUrl}
                      alt={activeAngle.name}
                      onClick={() =>
                        setPreviewState({
                          url: activePhotoUrl,
                          label:
                            activeAngleItems.length > 1
                              ? `${activeAngle.name} (${activeSelectedIdx + 1}/${activeAngleItems.length})`
                              : activeAngle.name,
                          angleIdx: activeAngleIdx,
                        })
                      }
                      className="w-full h-full object-cover absolute inset-0 cursor-pointer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/25 pointer-events-none" />

                    {/* Top Left Status Badge */}
                    <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap">
                      {activePhotoItem.status === 'uploading' ? (
                        <span className="bg-blue-600 text-white text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-lg">
                          <Loader2 className="w-4 h-4 animate-spin" /> Enviando...
                        </span>
                      ) : activePhotoItem.status === 'error' ? (
                        <span className="bg-rose-600 text-white text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-lg">
                          <AlertCircle className="w-4 h-4" /> Salva no aparelho (reenviar)
                        </span>
                      ) : (
                        <span className="bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-lg">
                          <CheckCircle2 className="w-4 h-4" /> Foto salva
                        </span>
                      )}
                      {activeAngleItems.length > 1 && (
                        <span className="bg-black/65 text-white text-xs font-black px-2.5 py-1.5 rounded-full backdrop-blur-xs shadow">
                          {activeSelectedIdx + 1}/{activeAngleItems.length}
                        </span>
                      )}
                    </div>

                    {/* Top Right Delete Button (exclui apenas a foto selecionada) */}
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteAnglePhotoItem(activeAngle.angleKey, activePhotoItem.id, e)}
                      title="Excluir esta foto"
                      className="absolute top-3 right-3 p-2.5 bg-black/65 hover:bg-red-600 text-white rounded-full shadow-lg active:scale-95 transition backdrop-blur-sm cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>

                    {/* Bottom Action Buttons sobre a foto */}
                    <div className="absolute bottom-3 left-3 right-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewState({
                            url: activePhotoUrl,
                            label: activeAngle.name,
                            angleIdx: activeAngleIdx,
                          })
                        }
                        className="py-2.5 px-3 bg-white/95 text-slate-800 rounded-xl font-bold text-xs flex items-center justify-center gap-1 shadow-md active:scale-[0.97] transition backdrop-blur-sm cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Ver</span>
                      </button>

                      {activePhotoItem.status === 'error' ? (
                        <button
                          type="button"
                          onClick={(e) => void handleRetryAngle(activeAngle.angleKey, activePhotoItem.id, e)}
                          className="flex-1 py-2.5 px-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-[0.97] transition cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Reenviar</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => triggerAngleCamera(activeAngle.angleKey)}
                          className="flex-1 py-2.5 px-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-[0.97] transition cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>{activeAngle.allowMultiple ? '+ Foto' : 'Refazer'}</span>
                        </button>
                      )}

                      {allowGallery && (
                        <button
                          type="button"
                          onClick={() => triggerAngleGallery(activeAngle.angleKey)}
                          className="py-2.5 px-3 bg-white/95 hover:bg-white text-slate-800 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-[0.97] transition backdrop-blur-sm cursor-pointer"
                        >
                          <ImagePlus className="w-4 h-4 text-blue-600" />
                          <span>{activeAngle.allowMultiple ? '+ Galeria' : 'Galeria'}</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  /* Empty — clean reference & tap to open camera */
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => triggerAngleCamera(activeAngle.angleKey)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') triggerAngleCamera(activeAngle.angleKey);
                    }}
                    className="absolute inset-0 flex flex-col items-center justify-between p-4 bg-gradient-to-b from-slate-50/70 via-white to-slate-50/90 active:bg-blue-50/40 transition cursor-pointer"
                  >
                    <div className="w-full flex items-center justify-between">
                      <span className="bg-white text-slate-700 border border-slate-200 text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1.5 shadow-2xs">
                        <Camera className="w-3.5 h-3.5 text-blue-600" />
                        <span>Seção {activeAngleIdx + 1} de {angles.length}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">
                        Deslize ← →
                      </span>
                    </div>

                    <div className="flex-1 w-full flex items-center justify-center p-2 my-1">
                      {activeAngle.svgPath ? (
                        <img
                          key={activeAngle.angleKey}
                          src={activeAngle.svgPath}
                          alt={`Referência ${activeAngle.name}`}
                          className="max-h-[190px] sm:max-h-[220px] w-auto max-w-full object-contain mix-blend-multiply drop-shadow-xs"
                          loading="eager"
                          decoding="async"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-full bg-blue-50 border-2 border-blue-200 flex items-center justify-center">
                          <Camera className="w-10 h-10 text-blue-500" />
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 font-semibold text-center bg-slate-100/90 px-3.5 py-1.5 rounded-full border border-slate-200/80">
                      {activeAngle.allowMultiple
                        ? allowGallery
                          ? 'Toque para fotografar — esta seção aceita várias fotos'
                          : 'Toque para fotografar — pode tirar várias fotos nesta seção'
                        : allowGallery
                        ? 'Toque aqui para abrir a câmera ou escolha na galeria abaixo'
                        : 'Toque aqui para abrir a câmera'}
                    </p>
                  </div>
                )}
              </div>

              {/* Galeria da Seção (quando multi-foto ou 2+ fotos na mesma seção) */}
              {(activeAngle.allowMultiple || activeAngleItems.length > 1) && activeAngleItems.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 hide-scrollbar">
                  {activeAngleItems.map((pItem, pIdx) => {
                    const isSel = pIdx === activeSelectedIdx;
                    return (
                      <div
                        key={pItem.id}
                        className={`relative shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 transition ${
                          isSel
                            ? 'border-blue-600 ring-2 ring-blue-200'
                            : pItem.status === 'error'
                            ? 'border-rose-500'
                            : 'border-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedAnglePhotoIdx((prev) => ({ ...prev, [activeAngle.angleKey]: pIdx }))
                          }
                          className="w-full h-full block cursor-pointer"
                        >
                          <img src={pItem.url} alt="" className="w-full h-full object-cover" />
                          {pItem.status === 'uploading' && (
                            <span className="absolute inset-0 bg-black/40 flex items-center justify-center">
                              <Loader2 className="w-4 h-4 text-white animate-spin" />
                            </span>
                          )}
                          {pItem.status === 'error' && (
                            <span className="absolute inset-0 bg-rose-700/75 flex items-center justify-center text-white">
                              <AlertCircle className="w-4 h-4" />
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleDeleteAnglePhotoItem(activeAngle.angleKey, pItem.id, e)}
                          className="absolute top-0.5 right-0.5 p-0.5 bg-black/70 hover:bg-red-600 text-white rounded-full cursor-pointer"
                          title="Excluir foto"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => triggerAngleCamera(activeAngle.angleKey)}
                    className="shrink-0 w-14 h-14 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50 hover:bg-blue-100/70 text-blue-700 flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition"
                    title="Adicionar mais uma foto nesta seção"
                  >
                    <Camera className="w-4 h-4" />
                    <span className="text-[9px] font-extrabold">+ Foto</span>
                  </button>
                </div>
              )}
            </div>

            {/* Faixa horizontal de miniaturas das seções/ângulos */}
            <div className="border-t border-slate-100 bg-white px-2.5 py-2.5 shrink-0">
              <div className="flex gap-2 overflow-x-auto pb-1 snap-x snap-mandatory hide-scrollbar">
                {angles.map((angle, idx) => {
                  const items = anglePhotos[angle.angleKey] || [];
                  const photoUrl = items[items.length - 1]?.url;
                  const hasPhoto = items.length > 0;
                  const minRequired = getAngleMinPhotos(angle);
                  const isSatisfied = items.length >= minRequired;
                  const status = getAggregatedPhotoStatus(items);
                  const isActive = idx === activeAngleIdx;

                  return (
                    <button
                      key={angle.id}
                      type="button"
                      ref={(el) => { thumbnailRefs.current[idx] = el; }}
                      onClick={() => changeActiveAngle(idx)}
                      className={`shrink-0 snap-center w-16 h-16 rounded-xl overflow-hidden border-2 transition-all active:scale-95 relative cursor-pointer ${
                        isActive
                          ? 'border-blue-600 shadow-md shadow-blue-200'
                          : status === 'error'
                          ? 'border-rose-500'
                          : status === 'uploading'
                          ? 'border-blue-400'
                          : isSatisfied
                          ? 'border-emerald-400'
                          : hasPhoto
                          ? 'border-amber-400'
                          : 'border-slate-200'
                      }`}
                    >
                      {hasPhoto && photoUrl ? (
                        <>
                          <img src={photoUrl} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                          <div className="absolute top-0.5 right-0.5">
                            {status === 'uploading' ? (
                              <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              </span>
                            ) : status === 'error' ? (
                              <span className="w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center shadow">
                                <AlertCircle className="w-3 h-3" />
                              </span>
                            ) : isSatisfied ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 drop-shadow bg-white rounded-full" />
                            ) : (
                              <span className="text-[9px] font-black px-1 rounded bg-amber-500 text-white shadow">
                                {items.length}/{minRequired}
                              </span>
                            )}
                          </div>
                          {(items.length > 1 || (angle.allowMultiple && isSatisfied && minRequired > 1)) && status === 'uploaded' && (
                            <span className="absolute bottom-0.5 right-0.5 text-[9px] font-black px-1 rounded bg-slate-900/80 text-white">
                              {items.length}
                            </span>
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-white p-1">
                          {angle.svgPath ? (
                            <img src={angle.svgPath} alt="" className="w-full h-full object-contain mix-blend-multiply opacity-80" loading="lazy" decoding="async" />
                          ) : (
                            <Camera className="w-5 h-5 text-slate-300" />
                          )}
                        </div>
                      )}
                      <span
                        className={`absolute bottom-0.5 left-0.5 text-[9px] font-black px-1 rounded ${
                          isActive ? 'bg-blue-600 text-white' : 'bg-black/55 text-white'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}

                {/* + Extra tile opens source chooser (Câmera / Galeria) or câmera direta */}
                <button
                  type="button"
                  onClick={() => (allowGallery ? setShowExtraSourceMenu(true) : triggerExtraCamera())}
                  title={allowGallery ? 'Adicionar foto extra (câmera ou galeria)' : 'Adicionar foto extra com câmera'}
                  className="shrink-0 snap-center w-16 h-16 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 hover:bg-amber-100/60 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition cursor-pointer relative"
                >
                  <Camera className="w-4 h-4 text-amber-600" />
                  <span className="text-[8px] font-bold text-amber-700 uppercase">+ Extra</span>
                  {extraUploads.length > 0 && (
                    <span className="text-[9px] font-black text-amber-800">{extraUploads.length}</span>
                  )}
                  {uploadingExtrasCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ────────── STEP: FOTOS (MODO GRADE) ────────── */}
        {step === STEP_FOTOS && hasPhotoAnglesStep && photoViewMode === 'grid' && (
          <div className="p-4 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {isJetSki ? 'Todos os Ângulos' : 'Seções da Lancha'}
                </h2>
                <p className="text-xs text-slate-500 font-medium">Toque em uma seção para capturar ou adicionar fotos</p>
              </div>
              <span className={`text-xs font-black px-2.5 py-1 rounded-full shrink-0 ${isPhotosComplete ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>
                {filledRequired}/{totalRequired} seções · {totalPhotos} ft
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {angles.map((angle, idx) => {
                const items = anglePhotos[angle.angleKey] || [];
                const photoUrl = items[items.length - 1]?.url;
                const hasPhoto = items.length > 0;
                const minRequired = getAngleMinPhotos(angle);
                const isSatisfied = items.length >= minRequired;
                const status = getAggregatedPhotoStatus(items);
                const isActive = idx === activeAngleIdx;

                return (
                  <button
                    key={angle.id}
                    type="button"
                    onClick={() => goToAngle(idx)}
                    className={`aspect-square rounded-2xl overflow-hidden border-2 relative transition active:scale-95 cursor-pointer ${
                      status === 'error'
                        ? 'border-rose-500 bg-rose-50'
                        : status === 'uploading'
                        ? 'border-blue-400 bg-blue-50'
                        : isSatisfied
                        ? 'border-emerald-400 bg-emerald-50'
                        : hasPhoto
                        ? 'border-amber-400 bg-amber-50'
                        : isActive
                        ? 'border-blue-500 bg-blue-50/40'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    {hasPhoto && photoUrl ? (
                      <img src={photoUrl} alt={angle.name} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-2 bg-white">
                        {angle.svgPath ? (
                          <img src={angle.svgPath} alt="" className="w-full h-full object-contain mix-blend-multiply opacity-65" loading="lazy" decoding="async" />
                        ) : (
                          <Camera className="w-6 h-6 text-slate-300" />
                        )}
                      </div>
                    )}

                    <span className="absolute top-1.5 left-1.5 text-[10px] font-black px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white">
                      {idx + 1}
                    </span>

                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                      {(items.length > 1 || (angle.allowMultiple && minRequired > 1)) && (
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-slate-900/80 text-white">
                          {minRequired > 1 ? `${items.length}/${minRequired}` : `${items.length}`}
                        </span>
                      )}
                      {status === 'uploading' ? (
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                          <Loader2 className="w-3 h-3 animate-spin" />
                        </span>
                      ) : status === 'error' ? (
                        <span className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow">
                          <AlertCircle className="w-3 h-3" />
                        </span>
                      ) : isSatisfied ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500 bg-white rounded-full shadow" />
                      ) : null}
                    </div>

                    <div className="absolute inset-x-0 bottom-0 bg-black/65 text-white text-[9px] font-bold px-1.5 py-1 truncate text-center">
                      {angle.name}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Fotos Extras na Grade */}
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Fotos Extras ({extraUploads.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={triggerExtraCamera}
                    className="py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Câmera
                  </button>
                  {allowGallery && (
                    <button
                      type="button"
                      onClick={triggerExtraGallery}
                      className="py-1.5 px-3 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" /> Galeria
                    </button>
                  )}
                </div>
              </div>
              {extraUploads.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {extraUploads.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => item.status === 'error' ? void handleRetryExtra(item.id) : setPreviewState({ url: item.url, label: 'Foto Extra' })}
                      className={`shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 relative cursor-pointer ${
                        item.status === 'error' ? 'border-rose-500' : item.status === 'uploading' ? 'border-blue-400' : 'border-emerald-400'
                      }`}
                    >
                      <img src={item.url} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteExtraPhoto(item.id, e)}
                        className="absolute top-0.5 right-0.5 p-0.5 bg-red-500 text-white rounded-full shadow cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ────────── STEP: SEGURANÇA & ACESSÓRIOS (CONFIGURÁVEL) ────────── */}
        {step === STEP_SEGURANCA && hasEquipmentStep && (() => {
          const renderEquipmentItemCard = (item: BoatChecklistItemConfig, isSafety: boolean) => {
            const photoMode = getItemPhotoMode(item, isSafety);
            const isReq = getItemRequired(item, isSafety);
            const photos = itemPhotos[item.id] || [];
            const allowMultiple = item.allowMultiplePhotos !== false;
            const minPhotos = getItemMinPhotos(item);
            const hasMinPhotos = photos.length >= minPhotos;
            const status = getAggregatedPhotoStatus(photos);
            const firstPhoto = photos[0];
            const hasAnswered = item.id in acessoriosChecks;
            const checkVal = acessoriosChecks[item.id];

            if (photoMode === 'required') {
              const isAbsent = checkVal === false && photos.length === 0;
              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-2xl border-2 transition-all space-y-3 ${
                    status === 'error'
                      ? 'bg-rose-50/70 border-rose-300'
                      : isAbsent
                      ? 'bg-rose-50/70 border-rose-300'
                      : hasMinPhotos
                      ? isSafety
                        ? 'bg-emerald-50/60 border-emerald-400'
                        : 'bg-blue-50/60 border-blue-400'
                      : photos.length > 0
                      ? 'bg-amber-50/60 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 leading-snug">
                          {item.label}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            isReq ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isReq ? 'Obrigatório' : 'Opcional'}
                        </span>
                        {allowMultiple && !isAbsent && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                            {minPhotos > 1 ? `${photos.length}/${minPhotos} fotos` : `${photos.length} foto(s)`}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold mt-0.5 block">
                        {isAbsent ? (
                          <span className="text-rose-600">✗ Ausente — não está na embarcação</span>
                        ) : photos.length === 0 ? (
                          <span className={isReq ? 'text-amber-600' : 'text-slate-500'}>
                            {isReq
                              ? minPhotos > 1
                                ? `Obrigatório: envie pelo menos ${minPhotos} fotos ou marque Ausente`
                                : 'Foto obrigatória pendente (ou marque Ausente)'
                              : 'Foto opcional'}
                          </span>
                        ) : status === 'error' ? (
                          <span className="text-rose-600">Falha no envio — toque em Reenviar</span>
                        ) : status === 'uploading' ? (
                          <span className="text-blue-600">Enviando {photos.length} foto(s)...</span>
                        ) : !hasMinPhotos ? (
                          <span className="text-amber-700">
                            Faltam {minPhotos - photos.length} foto(s) ({photos.length}/{minPhotos})
                          </span>
                        ) : (
                          <span className="text-emerald-700">
                            ✓ Validado com {photos.length} foto{photos.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </span>
                    </div>

                    {firstPhoto && photos.length === 1 && !allowMultiple && (
                      <button
                        type="button"
                        onClick={() => setPreviewState({ url: firstPhoto.url, label: item.label })}
                        className="w-14 h-14 rounded-xl overflow-hidden border border-slate-200 shrink-0 relative cursor-pointer bg-slate-100"
                        title="Ampliar foto"
                      >
                        <img src={firstPhoto.url} alt={item.label} className="w-full h-full object-cover" />
                        {firstPhoto.status === 'uploading' && (
                          <div className="absolute inset-0 bg-slate-900/50 flex items-center justify-center">
                            <Loader2 className="w-4 h-4 text-white animate-spin" />
                          </div>
                        )}
                      </button>
                    )}
                  </div>

                  {photos.length > 0 && (allowMultiple || photos.length > 1) && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {photos.map((p, pIdx) => (
                        <div
                          key={p.id}
                          className={`relative shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 bg-slate-100 ${
                            p.status === 'error'
                              ? 'border-rose-500'
                              : p.status === 'uploading'
                              ? 'border-blue-400'
                              : 'border-emerald-400'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              p.status === 'error'
                                ? void handleRetryItemPhoto(item.id, p.id)
                                : setPreviewState({
                                    url: p.url,
                                    label: photos.length > 1 ? `${item.label} (${pIdx + 1}/${photos.length})` : item.label,
                                  })
                            }
                            className="w-full h-full block cursor-pointer"
                          >
                            <img src={p.url} alt={item.label} className="w-full h-full object-cover" />
                            {p.status === 'uploading' && (
                              <span className="absolute inset-0 bg-black/45 flex items-center justify-center">
                                <Loader2 className="w-4 h-4 text-white animate-spin" />
                              </span>
                            )}
                            {p.status === 'error' && (
                              <span className="absolute inset-0 bg-rose-700/80 flex items-center justify-center text-white">
                                <RotateCcw className="w-4 h-4" />
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => void handleDeleteItemPhoto(item.id, p.id, e)}
                            className="absolute top-0.5 right-0.5 p-0.5 bg-red-600 text-white rounded-full shadow cursor-pointer"
                            title="Excluir foto"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {isAbsent ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void toggleItemAbsent(item.id)}
                        className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer shadow-xs"
                      >
                        <Ban className="w-4 h-4 shrink-0" />
                        <span>Ausente (desfazer)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerSafetyCamera(item.id)}
                        className="py-2.5 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>Tirar Foto</span>
                      </button>
                    </div>
                  ) : photos.length === 0 ? (
                    <div className="space-y-2">
                      <div className={allowGallery ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
                        <button
                          type="button"
                          onClick={() => triggerSafetyCamera(item.id)}
                          className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer shadow-xs"
                        >
                          <Camera className="w-4 h-4 shrink-0" />
                          <span>Tirar Foto</span>
                        </button>
                        {allowGallery && (
                          <button
                            type="button"
                            onClick={() => triggerSafetyGallery(item.id, allowMultiple)}
                            className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
                          >
                            <ImagePlus className="w-4 h-4 text-blue-600 shrink-0" />
                            <span>Galeria</span>
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleItemAbsent(item.id)}
                        className="w-full py-2 px-3 rounded-xl bg-rose-50/70 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5 shrink-0" />
                        <span>Ausente (não está na embarcação)</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 flex-wrap">
                      {status === 'error' && (
                        <button
                          type="button"
                          onClick={(e) => void handleRetryItemPhoto(item.id, undefined, e)}
                          className="py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reenviar</span>
                        </button>
                      )}
                      {allowMultiple ? (
                        <>
                          <button
                            type="button"
                            onClick={() => triggerSafetyCamera(item.id)}
                            className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-blue-600" />
                            <span>+ Foto</span>
                          </button>
                          {allowGallery && (
                            <button
                              type="button"
                              onClick={() => triggerSafetyGallery(item.id, true)}
                              className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
                              <span>+ Galeria</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => triggerSafetyCamera(item.id)}
                            className="flex-1 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-blue-600" />
                            <span>Refazer Foto</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => firstPhoto && void handleDeleteItemPhoto(item.id, firstPhoto.id, e)}
                            className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                            title="Excluir foto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            // photoMode === 'optional' || photoMode === 'none'
            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-2xl border-2 transition-all space-y-3 ${
                  hasAnswered
                    ? checkVal
                      ? isSafety
                        ? 'bg-emerald-50/60 border-emerald-400'
                        : 'bg-blue-50/60 border-blue-400'
                      : 'bg-rose-50/70 border-rose-300'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold text-slate-900 leading-snug">
                        {item.label}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isReq ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isReq ? 'Obrigatório' : 'Opcional'}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold mt-0.5 block">
                      {!hasAnswered ? (
                        <span className={isReq ? 'text-amber-600' : 'text-slate-400'}>
                          {isReq ? 'Toque em OK ou Ausente' : 'Não conferido'}
                        </span>
                      ) : checkVal ? (
                        <span className={isSafety ? 'text-emerald-700' : 'text-blue-700'}>
                          ✓ Conferido (OK){photos.length > 0 ? ` · ${photos.length} foto(s)` : ''}
                        </span>
                      ) : (
                        <span className="text-rose-600">
                          ✗ Ausente / Falta{photos.length > 0 ? ` · ${photos.length} foto(s)` : ''}
                        </span>
                      )}
                    </span>
                  </div>

                  {firstPhoto && photos.length === 1 && !allowMultiple && (
                    <button
                      type="button"
                      onClick={() => setPreviewState({ url: firstPhoto.url, label: item.label })}
                      className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 relative cursor-pointer bg-slate-100"
                      title="Ampliar foto"
                    >
                      <img src={firstPhoto.url} alt={item.label} className="w-full h-full object-cover" />
                      {firstPhoto.status === 'uploading' && (
                        <div className="absolute inset-0 bg-slate-900/50 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 text-white animate-spin" />
                        </div>
                      )}
                    </button>
                  )}
                </div>

                {/* Botões táteis OK / Ausente */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setItemCheckValue(item.id, hasAnswered && checkVal ? null : true)}
                    className={`py-2.5 px-3 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer ${
                      hasAnswered && checkVal
                        ? isSafety
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                          : 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>OK</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemCheckValue(item.id, hasAnswered && !checkVal ? null : false)}
                    className={`py-2.5 px-3 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer ${
                      hasAnswered && !checkVal
                        ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-rose-300'
                    }`}
                  >
                    <Ban className="w-4 h-4" />
                    <span>Ausente / Falta</span>
                  </button>
                </div>

                {/* Foto opcional quando photoMode === 'optional' */}
                {photoMode === 'optional' && (
                  <>
                    {photos.length > 0 && (allowMultiple || photos.length > 1) && (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {photos.map((p, pIdx) => (
                          <div
                            key={p.id}
                            className={`relative shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 bg-slate-100 ${
                              p.status === 'error'
                                ? 'border-rose-500'
                                : p.status === 'uploading'
                                ? 'border-blue-400'
                                : 'border-emerald-400'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                p.status === 'error'
                                  ? void handleRetryItemPhoto(item.id, p.id)
                                  : setPreviewState({
                                      url: p.url,
                                      label: photos.length > 1 ? `${item.label} (${pIdx + 1}/${photos.length})` : item.label,
                                    })
                              }
                              className="w-full h-full block cursor-pointer"
                            >
                              <img src={p.url} alt={item.label} className="w-full h-full object-cover" />
                              {p.status === 'uploading' && (
                                <span className="absolute inset-0 bg-black/45 flex items-center justify-center">
                                  <Loader2 className="w-4 h-4 text-white animate-spin" />
                                </span>
                              )}
                              {p.status === 'error' && (
                                <span className="absolute inset-0 bg-rose-700/80 flex items-center justify-center text-white">
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => void handleDeleteItemPhoto(item.id, p.id, e)}
                              className="absolute top-0.5 right-0.5 p-0.5 bg-red-600 text-white rounded-full shadow cursor-pointer"
                              title="Excluir foto"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {photos.length === 0 ? (
                      <div className={allowGallery ? 'grid grid-cols-2 gap-2 pt-1' : 'grid grid-cols-1 gap-2 pt-1'}>
                        <button
                          type="button"
                          onClick={() => triggerSafetyCamera(item.id)}
                          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5 text-blue-600" />
                          <span>Anexar foto opcional</span>
                        </button>
                        {allowGallery && (
                          <button
                            type="button"
                            onClick={() => triggerSafetyGallery(item.id, allowMultiple)}
                            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
                            <span>Galeria (opcional)</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        {status === 'error' && (
                          <button
                            type="button"
                            onClick={(e) => void handleRetryItemPhoto(item.id, undefined, e)}
                            className="py-1.5 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reenviar</span>
                          </button>
                        )}
                        {allowMultiple ? (
                          <>
                            <button
                              type="button"
                              onClick={() => triggerSafetyCamera(item.id)}
                              className="flex-1 py-1.5 px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5 text-blue-600" />
                              <span>+ Foto</span>
                            </button>
                            {allowGallery && (
                              <button
                                type="button"
                                onClick={() => triggerSafetyGallery(item.id, true)}
                                className="flex-1 py-1.5 px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
                                <span>+ Galeria</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => triggerSafetyCamera(item.id)}
                              className="flex-1 py-1.5 px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5 text-blue-600" />
                              <span>Refazer Foto</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => firstPhoto && void handleDeleteItemPhoto(item.id, firstPhoto.id, e)}
                              className="py-1.5 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-[11px] font-bold flex items-center justify-center cursor-pointer"
                              title="Excluir foto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          };

          return (
          <div className="px-4 py-5 space-y-6">
            {safetyItems.length > 0 && (
              <div className="space-y-3">
                <div className="text-center mb-2">
                  <div className="w-14 h-14 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-3">
                    <ShieldCheck className="w-8 h-8 text-emerald-600" />
                  </div>
                  <h2 className="text-xl font-extrabold text-slate-900">Equipamentos de Segurança</h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1">
                    Confira os itens solicitados para a embarcação
                  </p>
                </div>

                {checkableSafetyItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleToggleAllCheckables(checkableSafetyItems, allSafetyCheckablesOk)}
                    className={`w-full py-2.5 px-4 rounded-xl border-2 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer ${
                      allSafetyCheckablesOk
                        ? 'bg-slate-100 border-slate-300 text-slate-700'
                        : 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                    }`}
                  >
                    <CheckCheck className="w-4 h-4" />
                    <span>{allSafetyCheckablesOk ? 'Desmarcar itens de checagem' : 'Marcar todos como OK'}</span>
                  </button>
                )}

                <div className="space-y-3">
                  {safetyItems.map((item) => renderEquipmentItemCard(item, true))}
                </div>
              </div>
            )}

            {accessoryItems.length > 0 && (
              <div className={`space-y-3 ${safetyItems.length > 0 ? 'pt-5 border-t border-slate-200' : ''}`}>
                <div className="text-center mb-1">
                  <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-2">
                    <Package className="w-6 h-6 text-blue-600" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900">Acessórios Solicitados</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Solicitados pelo cliente na reserva · {checkedAccessoriesCount}/{accessoryItems.length} OK
                  </p>
                </div>

                {checkableAccessoryItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleToggleAllCheckables(checkableAccessoryItems, allAccessoriesChecked)}
                    className={`w-full py-3 px-4 rounded-xl border-2 text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer ${
                      allAccessoriesChecked
                        ? 'bg-slate-100 border-slate-300 text-slate-700'
                        : 'bg-blue-600 border-blue-700 text-white shadow-sm'
                    }`}
                  >
                    <CheckCheck className="w-4 h-4" />
                    <span>{allAccessoriesChecked ? 'Desmarcar acessórios' : 'Marcar todos como OK'}</span>
                  </button>
                )}

                <div className="space-y-3">
                  {accessoryItems.map((item) => renderEquipmentItemCard(item, false))}
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {/* ────────── STEP: OBSERVAÇÕES ────────── */}
        {step === STEP_OBS && (
          <div className="px-4 py-5 space-y-5">
            <div className="text-center mb-2">
              <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-3">
                <FileText className="w-8 h-8 text-blue-600" />
              </div>
              <h2 className="text-xl font-extrabold text-slate-900">Observações</h2>
              <p className="text-sm text-slate-500 mt-1">Adicione notas sobre o estado da embarcação</p>
            </div>

            {requireObsOnIssue && hasReportedIssue && (
              <div className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                observacoes.trim().length === 0
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}>
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  {observacoes.trim().length === 0
                    ? 'Observação obrigatória: você apontou falta/avaria em um equipamento ou acessório.'
                    : 'Observação preenchida para a falta/avaria apontada.'}
                </span>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 block">Notas rápidas</label>
              <div className="flex flex-wrap gap-2">
                {QUICK_OBS_PRESETS.map((preset, idx) => {
                  const isSelected = observacoes.includes(preset);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        hasDirtyChangesRef.current = true;
                        const prevObs = observacoesRef.current;
                        const nextObs = isSelected
                          ? prevObs.replace(preset, '').replace(/\.\s*\./g, '.').replace(/^\.\s*/, '').trim()
                          : (prevObs ? `${prevObs}. ${preset}` : preset);
                        observacoesRef.current = nextObs;
                        setObservacoes(nextObs);
                        persistDraftSyncOnly();
                        void persistDraftNow({ syncServer: true });
                      }}
                      className={`px-4 py-2.5 rounded-full text-sm font-semibold transition active:scale-95 cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {isSelected ? '✓ ' : '+ '}{preset}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 block">Observação livre</label>
              <textarea
                rows={4}
                placeholder="Descreva detalhes do estado da embarcação..."
                value={observacoes}
                onChange={(e) => {
                  hasDirtyChangesRef.current = true;
                  const nextObs = e.target.value;
                  observacoesRef.current = nextObs;
                  setObservacoes(nextObs);
                  persistDraftSyncOnly();
                  scheduleDraftSave(350);
                }}
                className="w-full bg-white border-2 border-slate-200 rounded-2xl px-4 py-3.5 text-base text-slate-800 placeholder-slate-400 font-medium focus:outline-none focus:border-blue-500 resize-none transition"
              />
            </div>

            {/* Fotos Extras com Câmera e Galeria funcionando em qualquer etapa */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  Fotos Extras ({extraUploads.length})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={triggerExtraCamera}
                    className="py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs font-bold flex items-center gap-1 active:scale-95 transition cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Câmera
                  </button>
                  {allowGallery && (
                    <button
                      type="button"
                      onClick={triggerExtraGallery}
                      className="py-1.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-full text-xs font-bold flex items-center gap-1 active:scale-95 transition cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" /> Galeria
                    </button>
                  )}
                </div>
              </div>

              {extraUploads.length > 0 ? (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {extraUploads.map((item) => (
                    <div
                      key={item.id}
                      className={`shrink-0 w-20 h-20 rounded-xl overflow-hidden border-2 relative group cursor-pointer ${
                        item.status === 'error'
                          ? 'border-rose-500'
                          : item.status === 'uploading'
                          ? 'border-blue-400'
                          : 'border-slate-200'
                      }`}
                      onClick={() => setPreviewState({ url: item.url, label: 'Foto Extra' })}
                    >
                      <img src={item.url} alt="" className="w-full h-full object-cover" />
                      {item.status === 'uploading' && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 text-white animate-spin" />
                        </div>
                      )}
                      {item.status === 'error' && (
                        <button
                          type="button"
                          onClick={(e) => void handleRetryExtra(item.id, e)}
                          title="Reenviar foto extra"
                          className="absolute inset-0 bg-rose-900/70 text-white flex flex-col items-center justify-center gap-0.5 text-[9px] font-bold cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Reenviar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteExtraPhoto(item.id, e)}
                        className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full shadow cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">
                  Nenhuma foto extra adicionada. Use câmera ou galeria para registrar avarias pré-existentes ou detalhes.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ────────── STEP: REVISÃO FINAL ────────── */}
        {step === STEP_REVIEW && (
          <div className="px-4 py-5 space-y-5">
            <div className="text-center mb-2">
              <div
                className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3 ${
                  errorCount > 0 ? 'bg-rose-50' : isComplete ? 'bg-emerald-50' : 'bg-amber-50'
                }`}
              >
                {errorCount > 0 ? (
                  <AlertCircle className="w-8 h-8 text-rose-600" />
                ) : isComplete ? (
                  <CheckCircle2 className="w-8 h-8 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-8 h-8 text-amber-600" />
                )}
              </div>
              <h2 className="text-xl font-extrabold text-slate-900">Revisão Final</h2>
              <p className="text-sm text-slate-500 mt-1">{typeInfo.label} — {embarcacao.nome || 'Embarcação'}</p>
            </div>

            {hasPhotoAnglesStep && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Fotos ({totalPhotos} capturadas)
                </span>
                <span className={`text-xs font-bold ${isPhotosComplete ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {filledRequired}/{totalRequired} seções
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {angles.map((angle, idx) => {
                  const items = anglePhotos[angle.angleKey] || [];
                  const photoUrl = items[items.length - 1]?.url;
                  const hasPhoto = items.length > 0;
                  const minRequired = getAngleMinPhotos(angle);
                  const isSatisfied = items.length >= minRequired;
                  const status = getAggregatedPhotoStatus(items);

                  return (
                    <button
                      key={angle.id}
                      type="button"
                      onClick={() => {
                        if (status === 'error') {
                          void handleRetryAngle(angle.angleKey);
                        } else if (hasPhoto && photoUrl && items.length === 1) {
                          setPreviewState({ url: photoUrl, label: angle.name, angleIdx: idx });
                        } else {
                          goToAngle(idx);
                        }
                      }}
                      className={`aspect-square rounded-xl overflow-hidden border-2 relative transition active:scale-95 cursor-pointer ${
                        status === 'error'
                          ? 'border-rose-500 bg-rose-50'
                          : status === 'uploading'
                          ? 'border-blue-400'
                          : isSatisfied
                          ? 'border-emerald-400'
                          : hasPhoto
                          ? 'border-amber-400 bg-amber-50'
                          : angle.required
                          ? 'border-red-300 bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      {hasPhoto && photoUrl ? (
                        <>
                          <img src={photoUrl} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                          <div className="absolute top-1 right-1 flex items-center gap-0.5">
                            {(items.length > 1 || (angle.allowMultiple && minRequired > 1)) && (
                              <span className="text-[9px] font-black px-1 py-0.5 rounded bg-slate-900/80 text-white shadow">
                                {minRequired > 1 ? `${items.length}/${minRequired}` : items.length}
                              </span>
                            )}
                            {status === 'uploading' ? (
                              <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                                <Loader2 className="w-3 h-3 animate-spin" />
                              </span>
                            ) : status === 'error' ? (
                              <span className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow">
                                <RotateCcw className="w-3 h-3" />
                              </span>
                            ) : isSatisfied ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 drop-shadow bg-white rounded-full" />
                            ) : null}
                          </div>
                          <div className={`absolute inset-x-0 bottom-0 text-white text-[9px] font-bold px-1 py-0.5 truncate text-center ${
                            status === 'error' ? 'bg-rose-600/90' : !isSatisfied ? 'bg-amber-600/90' : 'bg-black/65'
                          }`}>
                            {status === 'error'
                              ? 'Toque p/ reenviar'
                              : !isSatisfied
                              ? `Faltam ${minRequired - items.length}`
                              : angle.name}
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-1">
                          <Camera className="w-5 h-5 text-slate-300 mb-1" />
                          <span className="text-[8px] font-bold text-slate-400 text-center leading-tight">{angle.name}</span>
                          {angle.required && (
                            <span className="text-[8px] font-bold text-red-400 mt-0.5">
                              {minRequired > 1 ? `Mín. ${minRequired}` : 'Faltando'}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            )}

            {extraUploads.length > 0 && (
              <div className="bg-amber-50/70 rounded-2xl p-3.5 border border-amber-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                    Fotos Extras ({extraUploads.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => changeStep(STEP_OBS)}
                    className="text-xs font-bold text-amber-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" /> Editar
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {extraUploads.map((item) => (
                    <div
                      key={item.id}
                      onClick={() =>
                        item.status === 'error'
                          ? void handleRetryExtra(item.id)
                          : setPreviewState({ url: item.url, label: 'Foto Extra' })
                      }
                      className={`shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 relative cursor-pointer ${
                        item.status === 'error'
                          ? 'border-rose-500'
                          : item.status === 'uploading'
                          ? 'border-blue-400'
                          : 'border-emerald-400'
                      }`}
                    >
                      <img src={item.url} alt="" className="w-full h-full object-cover" />
                      {item.status === 'uploading' && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 text-white animate-spin" />
                        </div>
                      )}
                      {item.status === 'error' && (
                        <div className="absolute inset-0 bg-rose-700/80 text-white flex items-center justify-center">
                          <RotateCcw className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasEquipmentStep && (
              <div className="space-y-3">
                {safetyItems.length > 0 && (
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Equipamentos de Segurança
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => changeStep(STEP_SEGURANCA)}
                          className="text-xs font-bold text-blue-600 flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Editar
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {safetyItems.map((item) => {
                        const photoMode = getItemPhotoMode(item, true);
                        const isReq = getItemRequired(item, true);
                        const photos = itemPhotos[item.id] || [];
                        const minPhotos = getItemMinPhotos(item);
                        const url = photos[0]?.url;
                        const hasMin = photos.length >= minPhotos;
                        const hasAnswered = item.id in acessoriosChecks;
                        const checkVal = acessoriosChecks[item.id];

                        let statusText = '';
                        let cardTone = 'bg-white border-slate-200';
                        let textTone = 'text-slate-500';
                        const isAbsent = photoMode === 'required' && checkVal === false && photos.length === 0;

                        if (photoMode === 'required') {
                          if (isAbsent) {
                            statusText = '✗ Ausente (não está na embarcação)';
                            cardTone = 'bg-rose-50 border-rose-200';
                            textTone = 'text-rose-600';
                          } else if (hasMin) {
                            statusText = photos.length > 1 ? `✓ ${photos.length} fotos OK` : '✓ Foto OK';
                            cardTone = 'bg-emerald-50 border-emerald-200';
                            textTone = 'text-emerald-700';
                          } else if (isReq) {
                            statusText =
                              photos.length > 0
                                ? `Faltam ${minPhotos - photos.length} foto(s) (${photos.length}/${minPhotos})`
                                : minPhotos > 1
                                ? `Sem fotos (mín. ${minPhotos})`
                                : 'Sem foto (obrigatório)';
                            cardTone = 'bg-rose-50 border-rose-200';
                            textTone = 'text-rose-600';
                          } else {
                            statusText = photos.length > 0 ? `${photos.length} foto(s)` : 'Opcional — sem foto';
                            cardTone = 'bg-slate-100 border-slate-200';
                            textTone = 'text-slate-500';
                          }
                        } else {
                          if (hasAnswered && checkVal) {
                            statusText = photos.length > 0 ? `✓ OK (${photos.length} foto${photos.length > 1 ? 's' : ''})` : '✓ OK';
                            cardTone = 'bg-emerald-50 border-emerald-200';
                            textTone = 'text-emerald-700';
                          } else if (hasAnswered && !checkVal) {
                            statusText = photos.length > 0 ? `✗ Ausente / Falta (${photos.length} foto${photos.length > 1 ? 's' : ''})` : '✗ Ausente / Falta';
                            cardTone = 'bg-rose-50 border-rose-200';
                            textTone = 'text-rose-600';
                          } else if (isReq) {
                            statusText = 'Pendente (obrigatório)';
                            cardTone = 'bg-amber-50 border-amber-200';
                            textTone = 'text-amber-700';
                          } else {
                            statusText = 'Opcional — não conferido';
                            cardTone = 'bg-slate-100 border-slate-200';
                            textTone = 'text-slate-500';
                          }
                        }

                        return (
                          <div
                            key={item.id}
                            onClick={() => url ? setPreviewState({ url, label: item.label }) : changeStep(STEP_SEGURANCA)}
                            className={`p-2 rounded-xl border flex items-center gap-2 cursor-pointer ${cardTone}`}
                          >
                            {url ? (
                              <div className="relative shrink-0">
                                <img src={url} alt={item.label} className="w-9 h-9 rounded-lg object-cover border border-emerald-200" />
                                {photos.length > 1 && (
                                  <span className="absolute -top-1 -right-1 px-1 rounded-full bg-slate-900 text-white text-[9px] font-black">
                                    +{photos.length - 1}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-white/80 text-slate-500 flex items-center justify-center shrink-0 border border-slate-200">
                                {photoMode === 'required' ? <Camera className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                              </div>
                            )}
                            <div className="min-w-0">
                              <span className="text-[11px] font-bold text-slate-800 block truncate">{item.label}</span>
                              <span className={`text-[10px] font-semibold ${textTone}`}>{statusText}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {accessoryItems.length > 0 && (
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-blue-600" /> Acessórios
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-blue-600">
                          {checkedAccessoriesCount}/{accessoryItems.length} conferidos
                        </span>
                        <button
                          type="button"
                          onClick={() => changeStep(STEP_SEGURANCA)}
                          className="text-xs font-bold text-blue-600 flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Editar
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {accessoryItems.map((item) => {
                        const photoMode = getItemPhotoMode(item, false);
                        const isReq = getItemRequired(item, false);
                        const photos = itemPhotos[item.id] || [];
                        const minPhotos = getItemMinPhotos(item);
                        const url = photos[0]?.url;
                        const hasMin = photos.length >= minPhotos;
                        const hasAnswered = item.id in acessoriosChecks;
                        const checkVal = acessoriosChecks[item.id];

                        const isAbsent = photoMode === 'required' && checkVal === false && photos.length === 0;
                        const isOk = photoMode === 'required' ? (!isAbsent && hasMin) : hasAnswered && checkVal;
                        const isFail =
                          (photoMode === 'required' && (isAbsent || (!hasMin && isReq))) ||
                          (photoMode !== 'required' && hasAnswered && !checkVal);
                        const isPendingReq = photoMode !== 'required' && !hasAnswered && isReq;

                        return (
                          <span
                            key={item.id}
                            onClick={() => url ? setPreviewState({ url, label: item.label }) : changeStep(STEP_SEGURANCA)}
                            className={`text-xs font-semibold px-2.5 py-1 rounded-full cursor-pointer ${
                              isOk
                                ? 'bg-blue-100 text-blue-800'
                                : isFail
                                ? 'bg-rose-100 text-rose-800'
                                : isPendingReq
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {isOk ? '✓' : isFail ? '✗' : '•'} {item.label}
                            {photos.length > 1 ? ` (${photos.length} ft)` : ''}
                            {isAbsent
                              ? ' (ausente)'
                              : photoMode === 'required' && !hasMin && isReq
                              ? minPhotos > 1
                                ? ` (${photos.length}/${minPhotos})`
                                : ' (sem foto)'
                              : ''}
                            {isPendingReq ? ' (pendente)' : ''}
                            {photoMode !== 'required' && hasAnswered && !checkVal ? ' (ausente)' : ''}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className={`rounded-2xl p-4 border ${
              missingRequiredObs ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'
            }`}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Observações</span>
                <button
                  type="button"
                  onClick={() => changeStep(STEP_OBS)}
                  className="text-xs font-bold text-blue-600 flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" /> Editar
                </button>
              </div>
              <p className="text-sm text-slate-700 font-medium">
                {observacoes.trim() ? observacoes : (
                  <span className={missingRequiredObs ? 'text-amber-700 font-bold' : 'text-slate-400 italic'}>
                    {missingRequiredObs
                      ? 'Observação obrigatória: descreva a falta/avaria apontada.'
                      : 'Nenhuma observação informada.'}
                  </span>
                )}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* ═══════ FIXED BOTTOM DOCK (SEMPRE VISÍVEL FORA DO SCROLL) ═══════ */}
      {step === STEP_FOTOS && hasPhotoAnglesStep && activeAngle ? (
        photoViewMode === 'focus' ? (
          <div className="border-t border-slate-100 bg-white px-3 py-3 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => changeActiveAngle(Math.max(0, activeAngleIdx - 1))}
              disabled={activeAngleIdx === 0}
              className="w-12 h-14 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center active:scale-95 transition disabled:opacity-30 cursor-pointer shrink-0"
              title="Ângulo anterior"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            {!activePhotoUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => triggerAngleCamera(activeAngle.angleKey)}
                  className="flex-1 h-14 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 active:scale-[0.97] transition shadow-md cursor-pointer"
                >
                  <Camera className="w-5 h-5 shrink-0" />
                  <span>Tirar Foto</span>
                </button>
                {allowGallery && (
                  <button
                    type="button"
                    onClick={() => triggerAngleGallery(activeAngle.angleKey)}
                    className="h-14 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 border-2 border-slate-300 text-slate-800 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-[0.97] transition cursor-pointer shrink-0"
                  >
                    <ImagePlus className="w-5 h-5 text-blue-600 shrink-0" />
                    <span>Galeria</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {activeAngle.allowMultiple && (
                  <button
                    type="button"
                    onClick={() => triggerAngleCamera(activeAngle.angleKey)}
                    className="h-14 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-[0.97] transition shadow-md cursor-pointer shrink-0"
                    title="Capturar outra foto nesta seção"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>+ Foto</span>
                  </button>
                )}
                {canAdvanceFromPhotos ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="flex-1 h-14 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.97] transition shadow-md cursor-pointer"
                  >
                    <span>Avançar</span>
                    <ChevronRight className="w-5 h-5" />
                  </button>
                ) : activeAngleIdx < angles.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => changeActiveAngle(nextMissingIdx !== -1 ? nextMissingIdx : activeAngleIdx + 1)}
                    className="flex-1 h-14 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-[0.97] transition shadow-md cursor-pointer"
                  >
                    <span className="truncate">Próx. pendente ({totalRequired - filledRequired})</span>
                    <ChevronRight className="w-5 h-5 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (firstMissingIdx !== -1) changeActiveAngle(firstMissingIdx);
                    }}
                    className="flex-1 h-14 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-[0.97] transition shadow-md cursor-pointer"
                  >
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <span className="truncate">Próx. pendente ({totalRequired - filledRequired})</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => changeActiveAngle(Math.min(angles.length - 1, activeAngleIdx + 1))}
              disabled={activeAngleIdx === angles.length - 1}
              className="w-12 h-14 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center active:scale-95 transition disabled:opacity-30 cursor-pointer shrink-0"
              title="Próximo ângulo"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        ) : (
          <div className="border-t border-slate-100 bg-white p-3 sm:p-4 shrink-0">
            {canAdvanceFromPhotos ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition shadow-md cursor-pointer"
              >
                <span>Avançar para próxima etapa</span>
                <ChevronRight className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => goToAngle(firstMissingIdx !== -1 ? firstMissingIdx : 0)}
                className="w-full h-14 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 active:scale-[0.98] transition shadow-md cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                <span>Ir para próxima foto pendente (faltam {totalRequired - filledRequired})</span>
              </button>
            )}
          </div>
        )
      ) : (
        <div className="border-t border-slate-100 bg-white p-3 sm:p-4 shrink-0">
          {step === STEP_REVIEW ? (
            errorCount > 0 ? (
              <button
                type="button"
                onClick={handleRetryAllFailed}
                className="w-full h-14 rounded-2xl font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.98] bg-amber-500 hover:bg-amber-600 text-white shadow-lg shadow-amber-200 cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                Reenviar {errorCount} foto(s) com falha
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!isComplete || isSubmitting || waitingForUploadsToFinish}
                className={`w-full h-14 rounded-2xl font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.98] ${
                  isComplete && !isSubmitting && !waitingForUploadsToFinish
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-200 cursor-pointer'
                    : isComplete && (isSubmitting || waitingForUploadsToFinish)
                    ? 'bg-emerald-600 text-white opacity-90 cursor-wait'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Gravando...
                  </>
                ) : waitingForUploadsToFinish ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Finalizando envio de {uploadingCount || 1} foto(s)...
                  </>
                ) : isComplete ? (
                  <>
                    <CheckCircle2 className="w-6 h-6" />
                    Concluir e Salvar Checklist
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <span className="truncate text-sm">
                      {!isPhotosComplete
                        ? `Faltam ${totalRequired - filledRequired} foto(s) obrigatória(s)`
                        : missingRequiredItemPhotos > 0
                        ? `Faltam ${missingRequiredItemPhotos} foto(s) de equipamentos`
                        : missingRequiredItemChecks > 0
                        ? `Faltam ${missingRequiredItemChecks} item(ns) obrigatório(s)`
                        : 'Preencha uma observação para a avaria'}
                    </span>
                  </>
                )}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={handleNextStep}
              className="w-full h-14 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.97] transition shadow-sm cursor-pointer"
            >
              Continuar <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* ═══════ EXTRA PHOTO SOURCE CHOOSER SHEET ═══════ */}
      {showExtraSourceMenu && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
          onClick={() => setShowExtraSourceMenu(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-sm p-5 space-y-3 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">Adicionar Foto Extra</h3>
              <button
                type="button"
                onClick={() => setShowExtraSourceMenu(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 font-medium">
              Escolha como deseja anexar fotos extras de avarias ou detalhes.
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={triggerExtraCamera}
                className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                <span>Tirar Foto com Câmera</span>
              </button>
              <button
                type="button"
                onClick={triggerExtraGallery}
                className="w-full py-3.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
              >
                <ImagePlus className="w-5 h-5 text-blue-600" />
                <span>Escolher da Galeria (várias)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════ SAFE CLOSE / PAUSE DIALOG ═══════ */}
      {showCloseConfirm && (
        <div
          className="fixed inset-0 z-[9996] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCloseConfirm(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-sm p-5 space-y-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="font-extrabold text-base text-slate-900">Pausar checklist?</h3>
              <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">
                Você já registrou {filledRequired} de {totalRequired} fotos obrigatórias. Pode pausar e continuar depois de onde parou.
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handlePauseAndKeepDraft()}
                className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase tracking-wider active:scale-[0.98] transition cursor-pointer"
              >
                Pausar e manter rascunho
              </button>
              <button
                type="button"
                onClick={() => setShowCloseConfirm(false)}
                className="w-full py-3.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs uppercase tracking-wider active:scale-[0.98] transition cursor-pointer"
              >
                Continuar preenchendo
              </button>
              <button
                type="button"
                onClick={() => void handleDiscardDraftAndClose()}
                className="w-full py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs uppercase tracking-wider active:scale-[0.98] transition cursor-pointer"
              >
                Descartar rascunho
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════ FULLSCREEN IMAGE PREVIEW ═══════ */}
      {previewState && (
        <div
          className="fixed inset-0 z-[9999] bg-black/95 flex flex-col items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => setPreviewState(null)}
        >
          <div
            className="w-full max-w-2xl flex items-center justify-between mb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-sm font-bold truncate pr-2">
              {previewState.label || 'Visualização'}
            </span>
            <button
              type="button"
              onClick={() => setPreviewState(null)}
              className="p-2.5 bg-white/20 text-white rounded-full backdrop-blur-md active:opacity-60 transition shadow-xl cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          <img
            src={previewState.url}
            alt="Preview"
            className="w-full max-h-[75vh] object-contain rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />

          <div
            className="mt-4 flex items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {typeof previewState.angleIdx === 'number' && (
              <button
                type="button"
                onClick={() => {
                  const targetIdx = previewState.angleIdx!;
                  setPreviewState(null);
                  goToAngle(targetIdx);
                }}
                className="py-2.5 px-5 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs font-extrabold flex items-center gap-1.5 shadow-lg active:scale-95 transition cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Trocar foto</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewState(null)}
              className="text-white/80 text-xs font-bold bg-white/15 px-4 py-2.5 rounded-full cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* ═══════ MODAL GUIA DE EXEMPLO DO ÂNGULO ═══════ */}
      {refGuideAngle && (
        <div
          className="fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setRefGuideAngle(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Foto de Exemplo — {refGuideAngle.name}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {refGuideAngle.description}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRefGuideAngle(null)}
                className="p-2 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 bg-slate-50 flex items-center justify-center min-h-[240px] max-h-[48vh] border-b border-slate-100">
              {refGuideAngle.svgPath ? (
                <img
                  src={refGuideAngle.svgPath}
                  alt={refGuideAngle.name}
                  className="max-h-[42vh] w-auto max-w-full object-contain drop-shadow-md"
                  loading="eager"
                />
              ) : (
                <div className="text-center text-slate-400">
                  <Camera className="w-12 h-12 mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-semibold">Exemplo não disponível</p>
                </div>
              )}
            </div>

            <div className="p-4 bg-white space-y-3">
              <p className="text-xs text-slate-600 font-medium text-center">
                {allowGallery
                  ? 'Enquadre a câmera semelhante a este exemplo ou selecione uma foto da galeria.'
                  : 'Enquadre a câmera semelhante a este exemplo para fotografar.'}
              </p>
              <div className={allowGallery ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
                <button
                  type="button"
                  onClick={() => {
                    const key = refGuideAngle.angleKey;
                    setRefGuideAngle(null);
                    triggerAngleCamera(key);
                  }}
                  className="py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Fotografar</span>
                </button>
                {allowGallery && (
                  <button
                    type="button"
                    onClick={() => {
                      const key = refGuideAngle.angleKey;
                      setRefGuideAngle(null);
                      triggerAngleGallery(key);
                    }}
                    className="py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4 text-blue-600" />
                    <span>Da Galeria</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
