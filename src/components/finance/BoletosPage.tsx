import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  UploadCloud,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  XCircle,
  Search,
  Calendar,
  FileText,
  EyeOff,
  Eye,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Smartphone,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  Layers,
  Check,
  Copy,
  Pause,
  Play,
  Sliders,
  Shuffle,
  Download,
  RotateCcw,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { clientDB, boatDB, onDbUpdate, getAdminToken } from '../../db';
import { Cliente, Embarcacao } from '../../types';
import { getBoatCode } from '../../utils/boatUtils';
import Select from 'react-select';
import { PageHeader } from '../tailadmin';

interface BoletoFile {
  id: string;
  pageNumber?: number;
  originalName: string;
  payerName: string;
  payerCpfCnpj?: string;
  valorDocumento?: string;
  vencimento?: string;
  nossoNumero?: string;
  demonstrativo?: string;
  tempFileName: string;
  tempPath: string;
  localPath: string;
  clientIdEncontrado?: string;
  suggestedClientId?: string;
  confidence: 'alta' | 'media' | 'baixa' | 'none';
  matchReason?: string;
  needsConfirmation?: boolean;
  warnings?: string[];
  userConfirmedInactive?: boolean;
  userConfirmedCpfMismatch?: boolean;
  ignored?: boolean;
  sendStatus?: 'pending' | 'sending' | 'success' | 'error';
  sendError?: string;
  sentNumber?: string;
}

interface AntiBlockConfig {
  enabled: boolean;
  profile: 'safe' | 'moderate' | 'fast' | 'custom';
  minDelaySec: number;
  maxDelaySec: number;
  pauseEvery: number;
  pauseDurationSec: number;
  simulateTyping: boolean;
  useSpintax: boolean;
  antiHash: boolean;
}

const DEFAULT_ANTIBLOCK_PROFILES: Record<'safe' | 'moderate' | 'fast', Omit<AntiBlockConfig, 'enabled' | 'profile'>> = {
  safe: {
    minDelaySec: 8,
    maxDelaySec: 16,
    pauseEvery: 8,
    pauseDurationSec: 30,
    simulateTyping: true,
    useSpintax: true,
    antiHash: true
  },
  moderate: {
    minDelaySec: 5,
    maxDelaySec: 10,
    pauseEvery: 15,
    pauseDurationSec: 20,
    simulateTyping: true,
    useSpintax: true,
    antiHash: true
  },
  fast: {
    minDelaySec: 2,
    maxDelaySec: 5,
    pauseEvery: 25,
    pauseDurationSec: 10,
    simulateTyping: false,
    useSpintax: false,
    antiHash: false
  }
};

const PRESET_TEMPLATES = [
  {
    id: 'taxa_padrao',
    label: 'Taxa Administrativa (Padrão)',
    text: "{Olá|Oi|Prezado(a)} {nome}! 👋\n\n{Segue|Encaminhamos|Conforme combinado, segue} o boleto referente à *Taxa Administrativa* de {mes}/{ano}.\n\n{Qualquer dúvida, estamos à disposição!|Ficamos à total disposição para esclarecimentos.|Estamos ao seu dispor para qualquer dúvida.}\nGrupo Villa Náutica 🚤"
  },
  {
    id: 'aviso_vencimento',
    label: 'Lembrete Amigável',
    text: "{Olá|Oi|Prezado cotista} {nome}! {Tudo bem?|Esperamos que esteja bem!}\n\nEncaminhamos o seu boleto de *Taxa Administrativa* de {mes}/{ano}.\n\n{Contamos com sua pontualidade para mantermos as embarcações sempre prontas.|Agradecemos pela pontualidade de sempre!} Bom passeio!\nVilla Náutica ⛵"
  },
  {
    id: 'segunda_via',
    label: 'Segunda Via / Atualização',
    text: "{Olá|Oi|Prezado} {nome}!\n\nSegue a 2ª via atualizada do boleto de {mes}/{ano}.\n\n{Caso já tenha realizado o pagamento, por favor desconsidere este aviso.|Se o pagamento já foi efetuado, pedimos gentilmente desconsiderar.}\nAtenciosamente, Financeiro Villa Náutica 🚤"
  }
];

function cleanDigits(str?: string | null): string {
  return String(str || '').replace(/\D/g, '');
}

function formatCpfCnpj(digits?: string | null): string {
  const clean = cleanDigits(digits);
  if (clean.length === 11) {
    return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (clean.length === 14) {
    return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return digits || '';
}

function hasValidPhoneNumber(client?: Cliente | null): boolean {
  return cleanDigits(client?.telefone).length >= 10;
}

function doCpfsConflict(boletoCpf?: string | null, clientCpf?: string | null): boolean {
  const b = cleanDigits(boletoCpf);
  const c = cleanDigits(clientCpf);
  const bValid = b.length === 11 || b.length === 14;
  const cValid = c.length === 11 || c.length === 14;
  if (!bValid || !cValid) return false;
  return b !== c;
}

// Helper: Spintax resolver {A|B|C}. When random=false, deterministically picks the first option so raw {A|B} is never sent.
export function parseSpintax(text: string, random: boolean = true): string {
  return text.replace(/\{([^{}]+)\}/g, (match, contents) => {
    if (['nome', 'mes', 'ano'].includes(contents.toLowerCase())) {
      return match;
    }
    if (contents.includes('|')) {
      const parts = contents.split('|');
      if (random) {
        return parts[Math.floor(Math.random() * parts.length)].trim();
      }
      return parts[0].trim();
    }
    return match;
  });
}

// Helper: Micro zero-width hash-breaker
function appendAntiHash(text: string, index: number): string {
  const zeroWidths = ['\u200B', '\u200C', '\u200D', '\uFEFF'];
  const count = (index % 4) + 1;
  const invisiblePad = Array.from({ length: count }, (_, i) => zeroWidths[(index + i) % zeroWidths.length]).join('');
  return text + invisiblePad;
}

export default function BoletosPage() {
  const [step, setStep] = useState<'upload' | 'review' | 'message'>('upload');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // WhatsApp connection state
  const [instanceName, setInstanceName] = useState<string>(() => {
    return localStorage.getItem('finance_whatsapp_instance') || 'financeiro';
  });
  const [waStatus, setWaStatus] = useState<'checking' | 'open' | 'close' | 'error'>('checking');

  // Data state
  const [boletos, setBoletos] = useState<BoletoFile[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>(() => clientDB.getAll());
  const [embarcacoes, setEmbarcacoes] = useState<Embarcacao[]>(() => boatDB.getAll());

  // Review state
  const [currentReviewIndex, setCurrentReviewIndex] = useState<number>(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [reviewFilter, setReviewFilter] = useState<'todos' | 'prontos' | 'atencao' | 'enviados' | 'ignorados'>('todos');
  const [showPdfPreview, setShowPdfPreview] = useState<boolean>(true);
  const [expandedPdfPreview, setExpandedPdfPreview] = useState<boolean>(false);

  // Month reference
  const [monthYear, setMonthYear] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  });

  // Message template
  const [messageTemplate, setMessageTemplate] = useState<string>(PRESET_TEMPLATES[0].text);
  const [previewSeed, setPreviewSeed] = useState<number>(0);

  // Anti-Block Settings
  const [antiBlock, setAntiBlock] = useState<AntiBlockConfig>({
    enabled: true,
    profile: 'safe',
    ...DEFAULT_ANTIBLOCK_PROFILES.safe
  });
  const [showAntiBlockDetails, setShowAntiBlockDetails] = useState(false);

  // Sending state & controls
  const [sendingState, setSendingState] = useState<'idle' | 'sending' | 'cooling' | 'paused' | 'completed'>('idle');
  const [sendResults, setSendResults] = useState<Array<{
    boletoId: string;
    clientId: string;
    payerName?: string;
    clientName?: string;
    number?: string;
    valorDocumento?: string;
    status: 'success' | 'error';
    error?: string;
  }>>([]);
  const [sendProgress, setSendProgress] = useState(0);
  const [totalToSendCount, setTotalToSendCount] = useState(0);
  const [currentSendingName, setCurrentSendingName] = useState<string>('');
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [countdownLabel, setCountdownLabel] = useState<string>('');

  // Control refs
  const isCancelledRef = useRef(false);
  const isPausedRef = useRef(false);

  const clientMap = useMemo(() => {
    const map = new Map<string, Cliente>();
    for (const c of clientes) {
      map.set(c.id, c);
    }
    return map;
  }, [clientes]);

  const checkWhatsAppStatus = async (overrideInstance?: string) => {
    try {
      setWaStatus('checking');
      const token = getAdminToken() || localStorage.getItem('admin_token');
      const inst = overrideInstance || localStorage.getItem('finance_whatsapp_instance') || instanceName || 'financeiro';
      const res = await fetch(`/api/whatsapp/status?instance=${encodeURIComponent(inst)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        const state = data?.instance?.state || 'close';
        setWaStatus(state === 'open' ? 'open' : 'close');
      } else {
        setWaStatus('close');
      }
    } catch {
      setWaStatus('error');
    }
  };

  useEffect(() => {
    setClientes(clientDB.getAll());
    setEmbarcacoes(boatDB.getAll());

    const unsubscribe = onDbUpdate(() => {
      const freshClients = clientDB.getAll();
      if (freshClients.length > 0) {
        setClientes(prev => {
          const merged = new Map<string, Cliente>();
          for (const c of prev) merged.set(c.id, c);
          for (const c of freshClients) merged.set(c.id, c);
          return Array.from(merged.values());
        });
      }
      setEmbarcacoes(boatDB.getAll());
    });

    // Fetch central config for finance_whatsapp_instance
    (async () => {
      let activeInst = localStorage.getItem('finance_whatsapp_instance') || 'financeiro';
      try {
        const token = getAdminToken() || localStorage.getItem('admin_token');
        const cfgRes = await fetch('/api/config', {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          if (cfg?.finance_whatsapp_instance && typeof cfg.finance_whatsapp_instance === 'string') {
            activeInst = cfg.finance_whatsapp_instance.trim();
            localStorage.setItem('finance_whatsapp_instance', activeInst);
            setInstanceName(activeInst);
          }
        }
      } catch {
        // Fallback to localStorage/default
      }
      await checkWhatsAppStatus(activeInst);
    })();

    return unsubscribe;
  }, []);

  // Helper: evaluate readiness & issues of each boleto
  const getBoletoAssessment = (b: BoletoFile) => {
    if (b.ignored) {
      return {
        category: 'ignorado' as const,
        isReady: false,
        needsAttention: false,
        reasons: [] as string[],
        client: b.clientIdEncontrado ? clientMap.get(b.clientIdEncontrado) || null : null,
        suggestedClient: b.suggestedClientId ? clientMap.get(b.suggestedClientId) || null : null
      };
    }

    if (b.sendStatus === 'success') {
      return {
        category: 'enviado' as const,
        isReady: false,
        needsAttention: false,
        reasons: [] as string[],
        client: b.clientIdEncontrado ? clientMap.get(b.clientIdEncontrado) || null : null,
        suggestedClient: null
      };
    }

    const client = b.clientIdEncontrado ? clientMap.get(b.clientIdEncontrado) || null : null;
    const suggestedClient = b.suggestedClientId ? clientMap.get(b.suggestedClientId) || null : null;
    const reasons: string[] = [];

    if (!client) {
      if (suggestedClient) {
        reasons.push(
          suggestedClient.status === 'inativo'
            ? 'Cliente inativo — confirme manualmente'
            : 'Sugestão por similaridade — confirme o cliente'
        );
      } else {
        reasons.push('Nenhum cliente associado');
      }
    } else {
      if (b.needsConfirmation) {
        reasons.push('Aguardando confirmação do vínculo');
      }
      if (client.status === 'inativo' && !b.userConfirmedInactive) {
        reasons.push('Cliente está INATIVO no cadastro');
      }
      if (doCpfsConflict(b.payerCpfCnpj, client.cpf) && !b.userConfirmedCpfMismatch) {
        reasons.push('CPF/CNPJ do boleto difere do cadastro do cliente');
      }
      if (!hasValidPhoneNumber(client)) {
        reasons.push('Cliente sem telefone WhatsApp válido');
      }
    }

    const isReady = Boolean(client) && reasons.length === 0;
    return {
      category: isReady ? ('pronto' as const) : ('atencao' as const),
      isReady,
      needsAttention: !isReady,
      reasons,
      client,
      suggestedClient
    };
  };

  // Count active/ready occurrences per clientId to warn about duplicate boletos in batch
  const clientBatchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of boletos) {
      if (!b.ignored && b.clientIdEncontrado) {
        counts.set(b.clientIdEncontrado, (counts.get(b.clientIdEncontrado) || 0) + 1);
      }
    }
    return counts;
  }, [boletos]);

  const readyBoletos = useMemo(() => {
    return boletos.filter(b => getBoletoAssessment(b).isReady);
  }, [boletos, clientMap]);

  const attentionBoletos = useMemo(() => {
    return boletos.filter(b => getBoletoAssessment(b).needsAttention);
  }, [boletos, clientMap]);

  const sentBoletos = useMemo(() => {
    return boletos.filter(b => b.sendStatus === 'success');
  }, [boletos]);

  const failedBoletos = useMemo(() => {
    return boletos.filter(b => !b.ignored && b.sendStatus === 'error');
  }, [boletos]);

  const ignoradosBoletos = useMemo(() => {
    return boletos.filter(b => b.ignored);
  }, [boletos]);

  const filteredBoletos = useMemo(() => {
    return boletos
      .map((row, idx) => ({ row, idx, assessment: getBoletoAssessment(row) }))
      .filter(({ row, assessment }) => {
        if (reviewFilter === 'prontos' && !assessment.isReady) return false;
        if (reviewFilter === 'atencao' && !assessment.needsAttention) return false;
        if (reviewFilter === 'enviados' && row.sendStatus !== 'success') return false;
        if (reviewFilter === 'ignorados' && !row.ignored) return false;

        if (!searchTerm) return true;
        const q = searchTerm.toLowerCase();
        const payer = (row.payerName || '').toLowerCase();
        const cpf = (row.payerCpfCnpj || '').toLowerCase();
        const file = (row.originalName || '').toLowerCase();
        const clientName = (assessment.client?.nome || assessment.suggestedClient?.nome || '').toLowerCase();
        return payer.includes(q) || cpf.includes(q) || file.includes(q) || clientName.includes(q);
      });
  }, [boletos, reviewFilter, searchTerm, clientMap]);

  const handleSelectAntiBlockProfile = (profile: 'safe' | 'moderate' | 'fast') => {
    setAntiBlock(prev => ({
      ...prev,
      profile,
      ...DEFAULT_ANTIBLOCK_PROFILES[profile]
    }));
  };

  const processUploadedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (files.length === 0) {
      alert('Por favor selecione arquivos válidos em formato PDF.');
      return;
    }

    setIsProcessing(true);
    const formData = new FormData();
    files.forEach(f => formData.append('boletos', f));

    try {
      const token = getAdminToken() || localStorage.getItem('admin_token');
      const resUpload = await fetch('/api/boletos/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const dataUpload = await resUpload.json();

      if (!dataUpload.success) {
        alert('Erro no upload: ' + (dataUpload.message || 'Falha ao processar arquivos.'));
        setIsProcessing(false);
        return;
      }

      const uploadedBoletos = dataUpload.boletos || [];
      if (uploadedBoletos.length === 0) {
        alert('Nenhum boleto válido foi identificado nos arquivos enviados.');
        setIsProcessing(false);
        return;
      }

      const itemsToMatch = uploadedBoletos.map((b: any) => ({
        payerName: b.payerName || '',
        payerCpfCnpj: b.payerCpfCnpj || ''
      }));

      const resMatch = await fetch('/api/boletos/match-clients', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ items: itemsToMatch })
      });
      const dataMatch = await resMatch.json();

      if (dataMatch.success) {
        // Sync fresh server clients into component state so phones/CPFs/new clients are immediately up to date
        if (Array.isArray(dataMatch.clients) && dataMatch.clients.length > 0) {
          setClientes(prev => {
            const merged = new Map<string, Cliente>();
            for (const c of prev) merged.set(c.id, c);
            for (const c of dataMatch.clients) {
              const existing = merged.get(c.id);
              merged.set(c.id, existing ? { ...existing, ...c } : c);
            }
            return Array.from(merged.values());
          });
        }

        const enrichedBoletos: BoletoFile[] = uploadedBoletos.map((b: any, index: number) => {
          const matchResult = dataMatch.matches ? dataMatch.matches[index] : null;
          return {
            ...b,
            id: b.id || `${Date.now()}_${index}`,
            tempFileName: b.tempFileName || b.localPath,
            clientIdEncontrado: matchResult?.match?.id || undefined,
            suggestedClientId: matchResult?.suggestedMatch?.id || undefined,
            confidence: matchResult?.confidence || 'none',
            matchReason: matchResult?.matchReason || 'nao_encontrado',
            needsConfirmation: Boolean(matchResult?.needsConfirmation),
            warnings: Array.isArray(matchResult?.warnings) ? matchResult.warnings : [],
            ignored: false,
            sendStatus: 'pending'
          };
        });

        setBoletos(enrichedBoletos);
        setSendResults([]);
        setSendingState('idle');
        setSendProgress(0);
        setReviewFilter('todos');
        setStep('review');
        setCurrentReviewIndex(0);
      } else {
        alert('Erro ao associar clientes aos boletos.');
      }
    } catch (err) {
      console.error(err);
      alert('Erro de comunicação ao processar os boletos.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFilesDrop = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      processUploadedFiles(e.target.files);
    }
  };

  const handleDropArea = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      processUploadedFiles(e.dataTransfer.files);
    }
  };

  const handleUpdateBoleto = (index: number, updates: Partial<BoletoFile>) => {
    setBoletos(prev => {
      const next = [...prev];
      if (!next[index]) return prev;
      next[index] = { ...next[index], ...updates };
      return next;
    });
  };

  const setPresetMonth = (type: 'current' | 'next' | 'prev') => {
    const d = new Date();
    if (type === 'next') d.setMonth(d.getMonth() + 1);
    if (type === 'prev') d.setMonth(d.getMonth() - 1);
    setMonthYear(`${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`);
  };

  const buildPersonalizedMessage = (clientId: string, itemIndex: number = 0, forPreview: boolean = false) => {
    const client = clientMap.get(clientId) || clientDB.getById(clientId);
    const firstName = client?.nome ? client.nome.trim().split(/\s+/)[0] : 'Cotista';
    const [mes, ano] = monthYear.split('/');

    let text = messageTemplate;

    // Always resolve {A|B|C}: random when useSpintax or preview, deterministic first option otherwise
    text = parseSpintax(text, Boolean(antiBlock.useSpintax || forPreview));

    text = text.replace(/\{nome\}/g, firstName);
    text = text.replace(/\{mes\}/g, mes || '');
    text = text.replace(/\{ano\}/g, ano || '');

    if (antiBlock.antiHash && !forPreview) {
      text = appendAntiHash(text, itemIndex);
    }

    return text;
  };

  const waitWithCountdown = async (seconds: number, label: string) => {
    setCountdownLabel(label);
    for (let s = seconds; s > 0; s--) {
      if (isCancelledRef.current) break;
      while (isPausedRef.current && !isCancelledRef.current) {
        setSendingState('paused');
        await new Promise(r => setTimeout(r, 400));
      }
      setCountdownSec(s);
      await new Promise(r => setTimeout(r, 1000));
    }
    setCountdownSec(0);
    setCountdownLabel('');
  };

  const handleGoToMessageStep = () => {
    if (readyBoletos.length === 0) return;
    if (attentionBoletos.length > 0) {
      const ok = confirm(
        `Atenção: existem ${attentionBoletos.length} boleto(s) que precisam de revisão (sem cliente, sugestão não confirmada, cliente inativo, CPF divergente ou sem telefone) e NÃO serão enviados.\n\nDeseja prosseguir apenas com os ${readyBoletos.length} boleto(s) prontos?`
      );
      if (!ok) {
        setReviewFilter('atencao');
        return;
      }
    }
    setStep('message');
  };

  const handleStartSending = async (onlyFailed: boolean = false) => {
    const queue = onlyFailed ? failedBoletos : readyBoletos;
    if (queue.length === 0) return;

    const inst = localStorage.getItem('finance_whatsapp_instance') || instanceName || 'financeiro';
    try {
      const token = getAdminToken() || localStorage.getItem('admin_token');
      const statusRes = await fetch(`/api/whatsapp/status?instance=${encodeURIComponent(inst)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        const state = statusData?.instance?.state || 'close';
        if (state !== 'open') {
          alert('O WhatsApp não está conectado! Por favor conecte a instância antes de disparar os boletos.');
          return;
        }
      }
    } catch {
      alert('Aviso: Não foi possível checar o status da API do WhatsApp. Tentando disparo direto...');
    }

    isCancelledRef.current = false;
    isPausedRef.current = false;
    setSendingState('sending');
    setSendProgress(0);
    setTotalToSendCount(queue.length);
    if (!onlyFailed) {
      setSendResults([]);
    }

    const [mes, ano] = monthYear.split('/');
    const token = getAdminToken() || localStorage.getItem('admin_token');
    const batchResults: typeof sendResults = onlyFailed
      ? sendResults.filter(r => r.status === 'success')
      : [];

    // Track per-client index inside the queue so clients with 2+ boletos get unique PDF filenames
    const clientSeenCount = new Map<string, number>();

    for (let i = 0; i < queue.length; i++) {
      if (isCancelledRef.current) break;

      while (isPausedRef.current && !isCancelledRef.current) {
        setSendingState('paused');
        await new Promise(r => setTimeout(r, 400));
      }
      if (isCancelledRef.current) break;

      const boleto = queue[i];
      const client = clientMap.get(boleto.clientIdEncontrado!) || clientDB.getById(boleto.clientIdEncontrado!);
      if (!client) continue;

      const firstName = client.nome ? client.nome.trim().split(/\s+/)[0] : 'Cotista';
      const totalForClient = clientBatchCounts.get(client.id) || 1;
      const clientOccurrence = (clientSeenCount.get(client.id) || 0) + 1;
      clientSeenCount.set(client.id, clientOccurrence);

      const suffix = totalForClient > 1
        ? (boleto.nossoNumero ? ` (${boleto.nossoNumero.slice(-5)})` : ` (${clientOccurrence})`)
        : '';
      const fileName = `${firstName} - Taxa Administrativa ${mes || ''}-${ano || ''}${suffix}.pdf`;
      const textMessage = buildPersonalizedMessage(client.id, i, false);

      setCurrentSendingName(client.nome);
      setSendingState('sending');
      setBoletos(prev => prev.map(item => (item.id === boleto.id ? { ...item, sendStatus: 'sending', sendError: undefined } : item)));

      let itemResult: {
        boletoId: string;
        clientId: string;
        payerName?: string;
        clientName?: string;
        number?: string;
        valorDocumento?: string;
        status: 'success' | 'error';
        error?: string;
      };

      try {
        const res = await fetch('/api/boletos/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            instanceName: inst,
            simulateTyping: antiBlock.simulateTyping,
            boletos: [{
              boletoId: boleto.id,
              clientId: client.id,
              number: client.telefone,
              text: textMessage,
              tempFileName: boleto.tempFileName,
              localPath: boleto.localPath,
              fileName
            }]
          })
        });

        let data: any = null;
        try {
          data = await res.json();
        } catch {
          data = { success: false, message: `Resposta inválida do servidor (HTTP ${res.status})` };
        }

        const r0 = data?.results?.[0];
        if (data?.success && r0) {
          itemResult = {
            boletoId: boleto.id,
            clientId: client.id,
            payerName: boleto.payerName,
            clientName: client.nome,
            number: r0.number || client.telefone,
            valorDocumento: boleto.valorDocumento,
            status: r0.status,
            error: r0.error
          };
        } else {
          itemResult = {
            boletoId: boleto.id,
            clientId: client.id,
            payerName: boleto.payerName,
            clientName: client.nome,
            number: client.telefone,
            valorDocumento: boleto.valorDocumento,
            status: 'error',
            error: data?.message || `Falha HTTP ${res.status}`
          };
        }
      } catch (err: any) {
        itemResult = {
          boletoId: boleto.id,
          clientId: client.id,
          payerName: boleto.payerName,
          clientName: client.nome,
          number: client.telefone,
          valorDocumento: boleto.valorDocumento,
          status: 'error',
          error: err?.message || 'Falha de rede com o servidor'
        };
      }

      batchResults.push(itemResult);
      setBoletos(prev =>
        prev.map(item =>
          item.id === boleto.id
            ? {
                ...item,
                sendStatus: itemResult.status,
                sendError: itemResult.error,
                sentNumber: itemResult.number
              }
            : item
        )
      );
      setSendResults([...batchResults]);
      setSendProgress(Math.round(((i + 1) / queue.length) * 100));

      const isLastItem = i === queue.length - 1;
      if (isLastItem || isCancelledRef.current) break;

      const countInBatch = i + 1;
      if (antiBlock.enabled && antiBlock.pauseEvery > 0 && countInBatch % antiBlock.pauseEvery === 0) {
        setSendingState('cooling');
        await waitWithCountdown(
          antiBlock.pauseDurationSec,
          `Pausa de resfriamento anti-bloqueio (${countInBatch}/${queue.length} processados)`
        );
      } else if (antiBlock.enabled) {
        const minD = Math.max(2, antiBlock.minDelaySec);
        const maxD = Math.max(minD, antiBlock.maxDelaySec);
        const randomDelay = Math.floor(Math.random() * (maxD - minD + 1)) + minD;

        await waitWithCountdown(
          randomDelay,
          `Aguardando intervalo randômico de proteção (${randomDelay}s)...`
        );
      } else {
        await waitWithCountdown(2, 'Intervalo padrão...');
      }
    }

    setSendingState('completed');
  };

  const handlePauseSending = () => {
    isPausedRef.current = true;
    setSendingState('paused');
  };

  const handleResumeSending = () => {
    isPausedRef.current = false;
    setSendingState('sending');
  };

  const handleCancelSending = () => {
    if (confirm('Deseja interromper o envio restante? Os boletos já enviados permanecerão marcados como enviados.')) {
      isCancelledRef.current = true;
      isPausedRef.current = false;
    }
  };

  const handleResetBatch = () => {
    if (boletos.length > 0) {
      if (!confirm('Tem certeza que deseja descartar este lote e começar novamente?')) return;
    }
    setStep('upload');
    setBoletos([]);
    setCurrentReviewIndex(0);
    setSendingState('idle');
    setSendResults([]);
    setSendProgress(0);
  };

  const handleExportCsvReport = () => {
    const header = ['Pagina/Arquivo', 'Pagador PDF', 'CPF/CNPJ PDF', 'Valor', 'Vencimento', 'Cliente Vinculado', 'Telefone', 'Status', 'Detalhe'];
    const rows = boletos.map(b => {
      const c = b.clientIdEncontrado ? clientMap.get(b.clientIdEncontrado) : null;
      const statusLabel = b.ignored
        ? 'Ignorado'
        : b.sendStatus === 'success'
        ? 'Enviado'
        : b.sendStatus === 'error'
        ? 'Erro'
        : getBoletoAssessment(b).isReady
        ? 'Pronto (nao enviado)'
        : 'Pendente/Revisao';
      const detail = b.sendError || getBoletoAssessment(b).reasons.join('; ') || '';
      return [
        b.originalName,
        b.payerName || '',
        formatCpfCnpj(b.payerCpfCnpj),
        b.valorDocumento || '',
        b.vencimento || '',
        c?.nome || '',
        b.sentNumber || c?.telefone || '',
        statusLabel,
        detail
      ].map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';');
    });

    const csv = '\uFEFF' + [header.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-boletos-${monthYear.replace('/', '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clientOptions = useMemo(() => {
    return clientes.map(c => {
      const boat = c.embarcacaoId ? embarcacoes.find(b => b.id === c.embarcacaoId) : null;
      const boatLabel = boat ? ` • ${getBoatCode(boat)}` : '';
      const inactiveTag = c.status === 'inativo' ? ' [INATIVO]' : '';
      const telTag = c.telefone ? ` (${c.telefone})` : ' [Sem Tel]';
      return {
        value: c.id,
        label: `${c.nome}${inactiveTag}${telTag}${boatLabel}`,
        searchText: `${c.nome || ''} ${cleanDigits(c.cpf)} ${c.cpf || ''} ${cleanDigits(c.telefone)} ${c.telefone || ''}`.toLowerCase(),
        client: c
      };
    });
  }, [clientes, embarcacoes]);

  // RENDER STEP 1: UPLOAD
  const renderUploadStep = () => (
    <div className="space-y-6">
      <div
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDropArea}
        className={`bg-white rounded-2xl border-2 border-dashed p-8 sm:p-12 text-center transition-all duration-200 shadow-xs flex flex-col items-center justify-center ${
          isDragging
            ? 'border-stone-900 bg-stone-50/80 scale-[0.99]'
            : 'border-stone-200/90 hover:border-stone-400 bg-gradient-to-b from-stone-50/40 via-white to-stone-50/20'
        }`}
      >
        <div className="w-16 h-16 rounded-2xl bg-stone-900 text-white flex items-center justify-center mb-5 shadow-sm ring-4 ring-stone-100">
          <UploadCloud className="w-8 h-8 text-stone-100" />
        </div>

        <h3 className="text-xl font-bold text-stone-900 tracking-tight mb-2">
          Carregar Arquivos de Boletos (PDF)
        </h3>
        <p className="text-xs sm:text-sm text-stone-500 max-w-lg mb-6 leading-relaxed">
          Arraste e solte um arquivo PDF único com múltiplas páginas ou vários PDFs individuais.
          O sistema separa as páginas automaticamente e faz a conciliação prioritariamente pelo CPF/CNPJ do pagador.
        </p>

        <div className="w-full max-w-md bg-stone-50 border border-stone-200/90 rounded-2xl p-4 mb-6 shadow-2xs text-left">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-bold text-stone-700 flex items-center gap-1.5 uppercase tracking-wider">
              <Calendar className="w-3.5 h-3.5 text-stone-500" />
              Mês / Ano de Referência
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPresetMonth('prev')}
                className="px-2 py-0.5 text-[10px] font-semibold text-stone-600 hover:text-stone-900 bg-white rounded border border-stone-200 shadow-2xs cursor-pointer"
              >
                Mês Ant.
              </button>
              <button
                type="button"
                onClick={() => setPresetMonth('current')}
                className="px-2 py-0.5 text-[10px] font-semibold text-stone-600 hover:text-stone-900 bg-white rounded border border-stone-200 shadow-2xs cursor-pointer"
              >
                Atual
              </button>
              <button
                type="button"
                onClick={() => setPresetMonth('next')}
                className="px-2 py-0.5 text-[10px] font-semibold text-stone-600 hover:text-stone-900 bg-white rounded border border-stone-200 shadow-2xs cursor-pointer"
              >
                Próximo
              </button>
            </div>
          </div>
          <input
            type="text"
            placeholder="MM/AAAA (ex: 11/2026)"
            value={monthYear}
            onChange={(e) => setMonthYear(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl px-3.5 py-2 text-sm font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
          />
        </div>

        <label className="cursor-pointer inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-bold shadow-sm transition-all duration-150 active:scale-98">
          {isProcessing ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-stone-300" />
              <span>Processando e Dividindo PDFs...</span>
            </>
          ) : (
            <>
              <FileText className="w-4 h-4 text-stone-200" />
              <span>Selecionar Arquivos PDF do Computador</span>
            </>
          )}
          <input
            type="file"
            accept=".pdf"
            multiple
            className="hidden"
            onChange={handleFilesDrop}
            disabled={isProcessing}
          />
        </label>

        {isProcessing && (
          <div className="mt-6 flex flex-col items-center gap-2 text-xs text-stone-500 font-medium animate-pulse">
            <p>Separando páginas, extraindo CPF/CNPJ e cruzando com o cadastro atualizado do banco...</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-stone-100 text-stone-800 flex items-center justify-center mb-3">
            <Layers className="w-5 h-5 text-stone-700" />
          </div>
          <h4 className="text-sm font-bold text-stone-900 mb-1">Divisão Multipáginas</h4>
          <p className="text-xs text-stone-500 leading-relaxed">
            Envie um PDF consolidado do banco ou vários PDFs individuais. Cada página é isolada e inspecionável antes do envio.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3 border border-emerald-100">
            <Sparkles className="w-5 h-5 text-emerald-600" />
          </div>
          <h4 className="text-sm font-bold text-stone-900 mb-1">Vínculo Seguro por CPF/CNPJ</h4>
          <p className="text-xs text-stone-500 leading-relaxed">
            Prioriza CPF/CNPJ exato do pagador e bloqueia trocas entre clientes distintos. Sugestões por nome exigem sua confirmação.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3 border border-emerald-100">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>
          <h4 className="text-sm font-bold text-stone-900 mb-1">Escudo Anti-Bloqueio & Reenvio</h4>
          <p className="text-xs text-stone-500 leading-relaxed">
            Intervalos dinâmicos, ajuste automático do 9º dígito no WhatsApp e relatório completo com reenvio só das falhas.
          </p>
        </div>
      </div>
    </div>
  );

  // RENDER STEP 2: REVIEW
  const renderReviewStep = () => {
    const currentRow = boletos[currentReviewIndex];
    const currentAssessment = currentRow ? getBoletoAssessment(currentRow) : null;
    const currentClient = currentAssessment?.client || null;
    const currentSuggestedClient = currentAssessment?.suggestedClient || null;
    const currentBoat = currentClient?.embarcacaoId
      ? embarcacoes.find(b => b.id === currentClient.embarcacaoId)
      : null;
    const cpfConflict = currentRow && currentClient ? doCpfsConflict(currentRow.payerCpfCnpj, currentClient.cpf) : false;
    const duplicateCountForClient = currentClient ? (clientBatchCounts.get(currentClient.id) || 0) : 0;

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-stone-900 tracking-tight flex items-center gap-2 flex-wrap">
              <span>Revisão e Vínculo de Clientes</span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                {readyBoletos.length} de {boletos.length} prontos para envio
              </span>
              {attentionBoletos.length > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  {attentionBoletos.length} precisam de revisão
                </span>
              )}
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Nenhum cliente é ignorado automaticamente. Confira os itens em &quot;Atenção&quot; antes de prosseguir.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 bg-stone-50 hover:bg-stone-100 border border-stone-200 transition-colors cursor-pointer"
            >
              Voltar ao Upload
            </button>
            <button
              type="button"
              onClick={handleGoToMessageStep}
              disabled={readyBoletos.length === 0}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-stone-900 hover:bg-stone-800 disabled:opacity-40 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>Avançar para Mensagem ({readyBoletos.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: List */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-xs flex flex-col">
            <div className="p-3 border-b border-stone-100 bg-stone-50/60 flex items-center gap-1 overflow-x-auto">
              <button
                type="button"
                onClick={() => setReviewFilter('todos')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  reviewFilter === 'todos'
                    ? 'bg-white text-stone-900 shadow-2xs border border-stone-200'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                Todos ({boletos.length})
              </button>
              <button
                type="button"
                onClick={() => setReviewFilter('prontos')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  reviewFilter === 'prontos'
                    ? 'bg-white text-emerald-800 shadow-2xs border border-emerald-200'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                Prontos ({readyBoletos.length})
              </button>
              <button
                type="button"
                onClick={() => setReviewFilter('atencao')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  reviewFilter === 'atencao'
                    ? 'bg-white text-amber-800 shadow-2xs border border-amber-200'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                Atenção ({attentionBoletos.length})
              </button>
              {sentBoletos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReviewFilter('enviados')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    reviewFilter === 'enviados'
                      ? 'bg-white text-sky-800 shadow-2xs border border-sky-200'
                      : 'text-stone-500 hover:text-stone-900'
                  }`}
                >
                  Enviados ({sentBoletos.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setReviewFilter('ignorados')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  reviewFilter === 'ignorados'
                    ? 'bg-white text-stone-700 shadow-2xs border border-stone-200'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                Ignorados ({ignoradosBoletos.length})
              </button>
            </div>

            <div className="p-3 border-b border-stone-100 bg-white">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  placeholder="Buscar por pagador, CPF/CNPJ, cliente ou arquivo..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:bg-white focus:outline-none focus:ring-1 focus:ring-stone-900/20"
                />
              </div>
            </div>

            <div className="max-h-[620px] overflow-y-auto divide-y divide-stone-100">
              {filteredBoletos.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-400">
                  Nenhum boleto encontrado com este filtro.
                </div>
              ) : (
                filteredBoletos.map(({ row, idx, assessment }) => {
                  const isSelected = idx === currentReviewIndex;
                  const matchedClient = assessment.client;
                  const suggestedClient = assessment.suggestedClient;
                  const dupCount = matchedClient ? (clientBatchCounts.get(matchedClient.id) || 0) : 0;

                  return (
                    <div
                      key={row.id || idx}
                      onClick={() => setCurrentReviewIndex(idx)}
                      className={`p-3.5 flex items-start gap-3 cursor-pointer transition-colors border-l-3 ${
                        isSelected
                          ? 'bg-stone-100/70 border-l-stone-900'
                          : 'hover:bg-stone-50 border-l-transparent'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={!row.ignored}
                        disabled={row.sendStatus === 'success'}
                        onChange={(e) => {
                          e.stopPropagation();
                          handleUpdateBoleto(idx, { ignored: !e.target.checked });
                        }}
                        className="w-4 h-4 mt-0.5 rounded border-stone-300 text-stone-900 focus:ring-stone-900 cursor-pointer disabled:opacity-40"
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <p className={`text-xs font-bold truncate ${row.ignored ? 'line-through text-stone-400' : 'text-stone-900'}`}>
                            {row.payerName || <span className="text-rose-600 italic">Pagador não lido ({row.originalName})</span>}
                          </p>
                          <span className="text-[10px] text-stone-400 shrink-0 font-mono">
                            #{idx + 1}
                          </span>
                        </div>

                        {(row.valorDocumento || row.vencimento || row.payerCpfCnpj) && (
                          <p className="text-[10px] text-stone-400 truncate mb-1 font-mono">
                            {row.payerCpfCnpj ? `${formatCpfCnpj(row.payerCpfCnpj)}` : 'Sem CPF/CNPJ'}
                            {row.valorDocumento ? ` • R$ ${row.valorDocumento}` : ''}
                            {row.vencimento ? ` • Venc ${row.vencimento}` : ''}
                          </p>
                        )}

                        <p className="text-[11px] text-stone-500 truncate mb-1.5">
                          {matchedClient ? (
                            <span className="font-medium text-stone-700">
                              ✓ {matchedClient.nome}
                            </span>
                          ) : suggestedClient ? (
                            <span className="text-amber-700 font-medium">
                              ? Sugestão: {suggestedClient.nome}
                            </span>
                          ) : (
                            <span className="text-rose-600 font-medium">
                              ⚠ Não associado a cliente
                            </span>
                          )}
                        </p>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {row.ignored ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-stone-100 text-stone-500">
                              <EyeOff className="w-2.5 h-2.5" /> Ignorado
                            </span>
                          ) : row.sendStatus === 'success' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/70">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Enviado
                            </span>
                          ) : row.sendStatus === 'error' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/70">
                              <XCircle className="w-2.5 h-2.5" /> Falha no Envio
                            </span>
                          ) : assessment.isReady ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                              <CheckCircle className="w-2.5 h-2.5" />
                              {row.matchReason === 'cpf_exato'
                                ? 'CPF Exato'
                                : row.matchReason === 'nome_exato'
                                ? 'Nome Exato'
                                : 'Confirmado'}
                            </span>
                          ) : suggestedClient ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              {suggestedClient.status === 'inativo' ? 'Cliente Inativo' : 'Sugestão — Confirmar'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/60">
                              <AlertCircle className="w-2.5 h-2.5" /> Revisar
                            </span>
                          )}

                          {matchedClient && !hasValidPhoneNumber(matchedClient) && !row.ignored && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/60">
                              Sem Telefone
                            </span>
                          )}

                          {matchedClient && doCpfsConflict(row.payerCpfCnpj, matchedClient.cpf) && !row.userConfirmedCpfMismatch && !row.ignored && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/60">
                              CPF Divergente
                            </span>
                          )}

                          {matchedClient && matchedClient.status === 'inativo' && !row.userConfirmedInactive && !row.ignored && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/60">
                              Inativo
                            </span>
                          )}

                          {dupCount > 1 && !row.ignored && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                              {dupCount}x no lote
                            </span>
                          )}

                          {matchedClient && hasValidPhoneNumber(matchedClient) && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 text-stone-600">
                              <Smartphone className="w-2.5 h-2.5 text-emerald-600" />
                              WhatsApp
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Boleto Detail Inspector */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-xs flex flex-col">
            {currentRow ? (
              <>
                <div className="p-4 border-b border-stone-100 bg-stone-50/60 flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-stone-900 tracking-tight">
                      Detalhes do Boleto #{currentReviewIndex + 1}
                    </h4>
                    <p className="text-xs text-stone-500">
                      Confira o documento, CPF/CNPJ e cliente vinculado antes do disparo
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentReviewIndex === 0}
                      onClick={() => setCurrentReviewIndex(p => Math.max(0, p - 1))}
                      className="p-1.5 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-30 cursor-pointer shadow-2xs"
                      title="Boleto Anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-semibold text-stone-600 px-1 font-mono">
                      {currentReviewIndex + 1} / {boletos.length}
                    </span>
                    <button
                      type="button"
                      disabled={currentReviewIndex >= boletos.length - 1}
                      onClick={() => setCurrentReviewIndex(p => Math.min(boletos.length - 1, p + 1))}
                      className="p-1.5 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-30 cursor-pointer shadow-2xs"
                      title="Próximo Boleto"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-5 space-y-5">
                  {/* PDF Extracted Metadata */}
                  <div className="bg-stone-50 rounded-xl p-4 border border-stone-200/80 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-stone-600 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-stone-500" />
                        Dados Extraídos do PDF
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setShowPdfPreview(p => !p)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700 hover:text-stone-900 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{showPdfPreview ? 'Ocultar Prévia' : 'Visualizar PDF'}</span>
                        </button>
                        {currentRow.tempPath && (
                          <a
                            href={currentRow.tempPath}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-bold text-stone-900 hover:underline cursor-pointer"
                          >
                            <span>Abrir em nova aba</span>
                            <ExternalLink className="w-3 h-3 text-stone-400" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                      <div>
                        <p className="text-[11px] text-stone-400 font-medium">Sacado / Pagador no PDF</p>
                        <p className="text-xs font-bold text-stone-900">
                          {currentRow.payerName || <span className="text-rose-600 italic">Não identificado no PDF</span>}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-stone-400 font-medium">CPF / CNPJ no PDF</p>
                        <p className="text-xs font-bold font-mono text-stone-900">
                          {currentRow.payerCpfCnpj ? formatCpfCnpj(currentRow.payerCpfCnpj) : <span className="text-stone-400 font-sans font-normal">Não encontrado</span>}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-stone-400 font-medium">Valor / Vencimento</p>
                        <p className="text-xs font-bold text-stone-900">
                          {currentRow.valorDocumento ? `R$ ${currentRow.valorDocumento}` : '—'}
                          {currentRow.vencimento ? ` • ${currentRow.vencimento}` : ''}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-stone-400 font-medium">Nosso Número</p>
                        <p className="text-xs font-mono text-stone-700">{currentRow.nossoNumero || '—'}</p>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-[11px] text-stone-400 font-medium">Demonstrativo / Arquivo</p>
                        <p className="text-xs text-stone-700 truncate" title={currentRow.demonstrativo || currentRow.originalName}>
                          {currentRow.demonstrativo || currentRow.originalName}
                        </p>
                      </div>
                    </div>

                    {showPdfPreview && currentRow.tempPath && (
                      <div className="pt-2">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-semibold text-stone-500">Prévia do Boleto</span>
                          <button
                            type="button"
                            onClick={() => setExpandedPdfPreview(p => !p)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
                          >
                            {expandedPdfPreview ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                            <span>{expandedPdfPreview ? 'Reduzir' : 'Expandir'}</span>
                          </button>
                        </div>
                        <iframe
                          src={`${currentRow.tempPath}#toolbar=0&navpanes=0`}
                          title={`Prévia ${currentRow.originalName}`}
                          className={`w-full rounded-xl border border-stone-200 bg-white transition-all ${
                            expandedPdfPreview ? 'h-[520px]' : 'h-[260px]'
                          }`}
                        />
                      </div>
                    )}
                  </div>

                  {/* Suggestion confirmation card when backend did NOT auto-confirm */}
                  {!currentClient && currentSuggestedClient && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0 text-xs">
                          <p className="font-bold text-amber-950">
                            {currentSuggestedClient.status === 'inativo'
                              ? 'Cliente encontrado pelo CPF está INATIVO no sistema'
                              : 'Sugestão de cliente por similaridade de nome'}
                          </p>
                          <p className="text-amber-800 mt-1">
                            Cadastro sugerido: <strong>{currentSuggestedClient.nome}</strong>
                            {currentSuggestedClient.cpf ? ` • CPF/CNPJ: ${formatCpfCnpj(currentSuggestedClient.cpf)}` : ''}
                            {currentSuggestedClient.telefone ? ` • Tel: ${currentSuggestedClient.telefone}` : ' • [Sem telefone]'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateBoleto(currentReviewIndex, {
                              clientIdEncontrado: currentSuggestedClient.id,
                              suggestedClientId: undefined,
                              needsConfirmation: false,
                              userConfirmedInactive: currentSuggestedClient.status === 'inativo',
                              confidence: 'alta',
                              ignored: false
                            });
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-amber-900 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirmar este Cliente</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateBoleto(currentReviewIndex, {
                              suggestedClientId: undefined,
                              needsConfirmation: false
                            });
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold cursor-pointer"
                        >
                          Descartar Sugestão
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Manual Client Selector */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-stone-800 block uppercase tracking-wider">
                      Vincular ao Cliente do Sistema
                    </label>

                    <Select
                      options={clientOptions}
                      value={
                        currentRow.clientIdEncontrado
                          ? clientOptions.find(opt => opt.value === currentRow.clientIdEncontrado) || null
                          : null
                      }
                      filterOption={(option, rawInput) => {
                        if (!rawInput) return true;
                        const q = rawInput.toLowerCase().trim();
                        const qDigits = cleanDigits(rawInput);
                        if (option.data.searchText.includes(q)) return true;
                        if (qDigits && cleanDigits(option.data.searchText).includes(qDigits)) return true;
                        return false;
                      }}
                      onChange={(opt: any) => {
                        const selected: Cliente | undefined = opt?.client;
                        handleUpdateBoleto(currentReviewIndex, {
                          clientIdEncontrado: opt?.value || undefined,
                          suggestedClientId: undefined,
                          needsConfirmation: false,
                          userConfirmedInactive: selected?.status === 'inativo' ? false : undefined,
                          userConfirmedCpfMismatch: false,
                          matchReason: opt?.value ? 'manual' : 'nao_encontrado',
                          confidence: opt?.value ? 'alta' : 'none',
                          ignored: false
                        });
                      }}
                      placeholder="Pesquisar cliente pelo nome, CPF ou telefone..."
                      isClearable
                      className="text-xs"
                      styles={{
                        control: (base, state) => ({
                          ...base,
                          minHeight: '40px',
                          borderRadius: '0.75rem',
                          borderColor: currentRow.clientIdEncontrado ? '#e7e5e4' : '#fca5a5',
                          boxShadow: state.isFocused ? '0 0 0 2px rgba(28, 25, 23, 0.1)' : 'none',
                          '&:hover': {
                            borderColor: '#a8a29e'
                          }
                        })
                      }}
                    />
                  </div>

                  {/* Duplicate client warning in batch */}
                  {currentClient && duplicateCountForClient > 1 && (
                    <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Múltiplos boletos no lote:</strong> este cliente está vinculado a{' '}
                        <strong>{duplicateCountForClient}</strong> boletos neste lote (ex.: múltiplas cotas ou embarcações).
                        Cada boleto será enviado com nome de arquivo distinto.
                      </div>
                    </div>
                  )}

                  {/* CPF Mismatch Warning */}
                  {currentClient && cpfConflict && (
                    <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 space-y-2.5 text-xs">
                      <div className="flex items-start gap-2.5">
                        <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-rose-900">
                            ATENÇÃO: CPF/CNPJ do boleto difere do cadastro do cliente!
                          </p>
                          <p className="text-rose-800 mt-0.5">
                            Boleto: <strong className="font-mono">{formatCpfCnpj(currentRow.payerCpfCnpj)}</strong> | Cadastro:{' '}
                            <strong className="font-mono">{formatCpfCnpj(currentClient.cpf)}</strong>
                          </p>
                        </div>
                      </div>
                      {!currentRow.userConfirmedCpfMismatch && (
                        <button
                          type="button"
                          onClick={() => handleUpdateBoleto(currentReviewIndex, { userConfirmedCpfMismatch: true })}
                          className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                        >
                          Confirmo que o vínculo está correto mesmo assim
                        </button>
                      )}
                    </div>
                  )}

                  {/* Inactive Client Warning */}
                  {currentClient && currentClient.status === 'inativo' && !currentRow.userConfirmedInactive && (
                    <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-rose-900">Cliente marcado como INATIVO no cadastro</p>
                          <p className="text-rose-800">Confirme se realmente deseja enviar este boleto para ele.</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateBoleto(currentReviewIndex, { userConfirmedInactive: true })}
                        className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold shrink-0 cursor-pointer"
                      >
                        Liberar Envio
                      </button>
                    </div>
                  )}

                  {currentClient ? (
                    <div className={`border rounded-2xl p-4 space-y-3 ${
                      currentAssessment?.isReady
                        ? 'bg-emerald-50/70 border-emerald-200/80'
                        : 'bg-amber-50/60 border-amber-200/80'
                    }`}>
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className={`w-10 h-10 rounded-xl text-white font-bold flex items-center justify-center text-sm shadow-2xs ${
                            currentAssessment?.isReady ? 'bg-emerald-600' : 'bg-amber-600'
                          }`}>
                            {currentClient.nome ? currentClient.nome.charAt(0).toUpperCase() : 'C'}
                          </div>
                          <div>
                            <h5 className="text-sm font-bold text-stone-900 leading-tight">
                              {currentClient.nome}
                            </h5>
                            <p className="text-xs text-stone-500 mt-0.5">
                              {currentBoat ? (
                                <span className="font-semibold text-stone-700">
                                  Embarcação: {getBoatCode(currentBoat)} (Cota {currentClient.cota || 'N/A'})
                                </span>
                              ) : (
                                <span>Cota {currentClient.cota || 'N/A'}</span>
                              )}
                            </p>
                          </div>
                        </div>

                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          currentAssessment?.isReady
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          <Check className="w-3 h-3" />
                          {currentAssessment?.isReady ? 'Pronto p/ Envio' : 'Requer Atenção'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-black/10 text-xs">
                        <div className="flex items-center gap-1.5 text-stone-700">
                          <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="font-medium">Telefone:</span>
                          <span className="font-bold text-stone-900">
                            {hasValidPhoneNumber(currentClient)
                              ? currentClient.telefone
                              : <span className="text-rose-600 font-semibold">Sem telefone válido</span>}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-stone-700">
                          <span className="font-medium text-stone-500">CPF/CNPJ:</span>
                          <span className="font-mono text-stone-900">
                            {currentClient.cpf ? formatCpfCnpj(currentClient.cpf) : 'Não cadastrado'}
                          </span>
                          {!cpfConflict && cleanDigits(currentRow.payerCpfCnpj) && cleanDigits(currentClient.cpf) && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              Confere
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-rose-50/70 border border-rose-200/80 rounded-2xl p-4 flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="text-xs">
                        <p className="font-bold text-rose-900 mb-0.5">Boleto sem cliente vinculado</p>
                        <p className="text-rose-700">
                          Selecione um cliente no campo acima para associar este boleto e liberar o envio por WhatsApp.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="pt-4 border-t border-stone-100 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={currentRow.sendStatus === 'success'}
                      onClick={() => handleUpdateBoleto(currentReviewIndex, { ignored: !currentRow.ignored })}
                      className={`px-4 py-2 text-xs font-bold rounded-xl border transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                        currentRow.ignored
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {currentRow.ignored ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Incluir no Lote de Envio</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Ignorar Envio deste Boleto</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={currentReviewIndex >= boletos.length - 1}
                      onClick={() => setCurrentReviewIndex(p => Math.min(boletos.length - 1, p + 1))}
                      className="px-4 py-2 text-xs font-bold rounded-xl bg-stone-900 hover:bg-stone-800 text-white disabled:opacity-30 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <span>Próximo Boleto</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-12 text-center text-xs text-stone-400">
                Selecione um boleto na lista ao lado para inspecionar.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // RENDER STEP 3: MESSAGE & SEND WITH ANTIBLOCK
  const renderMessageStep = () => {
    if (sendingState === 'sending' || sendingState === 'cooling' || sendingState === 'paused' || sendingState === 'completed') {
      const successCount = sendResults.filter(r => r.status === 'success').length;
      const errorCount = sendResults.filter(r => r.status === 'error').length;

      return (
        <div className="bg-white rounded-2xl border border-stone-200/80 p-4 sm:p-8 shadow-xs max-w-3xl mx-auto text-center space-y-5 sm:space-y-6">
          {sendingState !== 'completed' ? (
            <>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold bg-stone-100 text-stone-800 border border-stone-200/80">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Escudo Anti-Bloqueio Ativo</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              </div>

              <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
                <div className={`w-28 h-28 rounded-full border-4 ${
                  sendingState === 'cooling'
                    ? 'border-amber-400 border-t-amber-600 animate-pulse'
                    : sendingState === 'paused'
                    ? 'border-stone-300'
                    : 'border-emerald-200 border-t-emerald-600 animate-spin'
                }`} />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-black text-stone-900 tabular-nums">
                    {countdownSec > 0 ? `${countdownSec}s` : `${sendProgress}%`}
                  </span>
                  <span className="text-[10px] font-bold text-stone-400 uppercase">
                    {countdownSec > 0 ? 'Pausa' : 'Progresso'}
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-xl font-bold text-stone-900 tracking-tight">
                  {sendingState === 'cooling'
                    ? 'Pausa de Resfriamento da Conexão'
                    : sendingState === 'paused'
                    ? 'Envio Pausado'
                    : 'Disparando Boletos via WhatsApp'}
                </h3>

                <p className="text-xs text-stone-600 font-medium mt-1">
                  {countdownLabel || (
                    <>
                      Enviando para: <span className="font-bold text-stone-900">{currentSendingName || 'Cotista'}</span>
                    </>
                  )}
                </p>

                <p className="text-[11px] text-stone-400 mt-1">
                  {sendResults.length} de {totalToSendCount} boletos processados ({successCount} enviados, {errorCount} falhas)
                </p>
              </div>

              <div className="w-full bg-stone-100 h-2.5 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 rounded-full ${
                    sendingState === 'cooling' ? 'bg-amber-500' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${sendProgress}%` }}
                />
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                {sendingState === 'paused' ? (
                  <button
                    type="button"
                    onClick={handleResumeSending}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>Retomar Envio</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePauseSending}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 shadow-2xs flex items-center gap-2 cursor-pointer"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Pausar Disparo</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCancelSending}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Interromper Restante</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center shadow-xs border ${
                errorCount > 0
                  ? 'bg-amber-50 text-amber-600 border-amber-200'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200'
              }`}>
                {errorCount > 0 ? <AlertTriangle className="w-8 h-8" /> : <CheckCircle2 className="w-8 h-8" />}
              </div>

              <div>
                <h3 className="text-xl font-bold text-stone-900 tracking-tight">
                  {errorCount > 0 ? 'Disparo Finalizado com Pendências' : 'Disparo Concluído com Sucesso!'}
                </h3>
                <p className="text-xs text-stone-500 mt-1">
                  {successCount} enviado(s) • {errorCount} falha(s) • {attentionBoletos.length} em revisão
                </p>
              </div>

              <div className="border border-stone-200/80 rounded-xl overflow-hidden text-left max-h-80 overflow-y-auto divide-y divide-stone-100">
                {sendResults.map((r, i) => {
                  const client = clientMap.get(r.clientId) || clientDB.getById(r.clientId);
                  return (
                    <div key={r.boletoId || i} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {r.status === 'success' ? (
                          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-stone-800 truncate">
                            {r.clientName || client?.nome || 'Cliente'}
                            {r.valorDocumento ? <span className="text-stone-400 font-normal"> • R$ {r.valorDocumento}</span> : null}
                          </p>
                          <p className="text-[11px] text-stone-400 truncate font-mono">
                            {r.number || client?.telefone || 'Sem número'}
                            {r.payerName ? ` • PDF: ${r.payerName}` : ''}
                          </p>
                        </div>
                      </div>
                      <span
                        title={r.error || ''}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded max-w-[150px] sm:max-w-[260px] truncate shrink-0 ${
                          r.status === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {r.status === 'success' ? 'Enviado' : (r.error || 'Falha')}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-2.5 pt-2 flex-wrap">
                {failedBoletos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartSending(true)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reenviar Apenas Falhas ({failedBoletos.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSendingState('idle');
                    setStep('review');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-50 border border-stone-200 hover:bg-stone-100 cursor-pointer"
                >
                  Voltar à Revisão
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = sendResults.map(r => {
                      const c = clientMap.get(r.clientId) || clientDB.getById(r.clientId);
                      return `${r.status === 'success' ? 'OK' : 'ERRO'} | ${r.clientName || c?.nome} | ${r.number || ''} | ${r.error || ''}`;
                    }).join('\n');
                    navigator.clipboard.writeText('Relatório de Envio:\n' + text);
                    alert('Relatório copiado!');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-50 border border-stone-200 hover:bg-stone-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-stone-500" />
                  <span>Copiar Relatório</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsvReport}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-50 border border-stone-200 hover:bg-stone-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-stone-500" />
                  <span>Exportar CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetBatch}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-stone-900 hover:bg-stone-800 shadow-xs cursor-pointer"
                >
                  Novo Lote de Boletos
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    // NORMAL COMPOSER VIEW
    const sampleBoleto = readyBoletos[0];
    const sampleClient = sampleBoleto?.clientIdEncontrado
      ? clientMap.get(sampleBoleto.clientIdEncontrado) || null
      : null;
    const previewMessage = sampleClient
      ? buildPersonalizedMessage(sampleClient.id, previewSeed, true)
      : parseSpintax(messageTemplate, true);

    const [mes, ano] = monthYear.split('/');
    const sampleFileName = sampleClient
      ? `${sampleClient.nome.trim().split(/\s+/)[0]} - Taxa Administrativa ${mes || ''}-${ano || ''}.pdf`
      : 'Boleto.pdf';

    return (
      <div className="space-y-5">
        <div className="bg-white rounded-2xl border border-stone-200/80 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-stone-900 tracking-tight">
              Personalização da Mensagem & Proteção Anti-Bloqueio
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Defina o texto, as variações de saudação e os parâmetros de segurança para o envio oficial
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStep('review')}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 bg-stone-50 hover:bg-stone-100 border border-stone-200 transition-colors cursor-pointer"
            >
              Voltar à Revisão
            </button>
          </div>
        </div>

        {attentionBoletos.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                <strong>{attentionBoletos.length} boleto(s)</strong> estão em &quot;Atenção&quot; (sem vínculo confirmado ou sem telefone) e ficarão de fora deste disparo.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setReviewFilter('atencao');
                setStep('review');
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-900 text-white font-bold shrink-0 cursor-pointer"
            >
              Revisar Agora
            </button>
          </div>
        )}

        <div className="bg-gradient-to-r from-emerald-950 via-stone-900 to-stone-900 text-white rounded-2xl p-5 shadow-xs border border-emerald-900/60">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0 text-emerald-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold tracking-tight text-white">
                    Escudo Anti-Bloqueio WhatsApp (Anti-Ban Guard)
                  </h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Ativo
                  </span>
                </div>
                <p className="text-xs text-stone-300 mt-1 max-w-2xl leading-relaxed">
                  Evita o banimento da linha simulando digitação humana, aplicando intervalos dinâmicos com jitter aleatório e alternando variações no texto das mensagens.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-xl border border-white/10 shrink-0 self-start md:self-auto">
              {(['safe', 'moderate', 'fast'] as const).map(prof => (
                <button
                  key={prof}
                  type="button"
                  onClick={() => handleSelectAntiBlockProfile(prof)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    antiBlock.profile === prof
                      ? 'bg-emerald-500 text-stone-950 shadow-xs'
                      : 'text-stone-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {prof === 'safe' ? 'Seguro (Recomendado)' : prof === 'moderate' ? 'Moderado' : 'Rápido'}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setShowAntiBlockDetails(prev => !prev)}
                className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  showAntiBlockDetails ? 'bg-white/20 text-white' : 'text-stone-400 hover:text-white'
                }`}
                title="Configurações avançadas do anti-bloqueio"
              >
                <Sliders className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-center gap-3 text-xs text-stone-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              Intervalo: <strong className="text-white">{antiBlock.minDelaySec}s a {antiBlock.maxDelaySec}s</strong> randômicos
            </span>
            <span className="text-stone-600">•</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Pause className="w-3.5 h-3.5 text-amber-400" />
              Resfriamento: pausa de <strong className="text-white">{antiBlock.pauseDurationSec}s</strong> a cada <strong className="text-white">{antiBlock.pauseEvery} envios</strong>
            </span>
            <span className="text-stone-600">•</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              Status <strong className="text-white">&quot;Digitando...&quot;</strong>: {antiBlock.simulateTyping ? 'Ativo' : 'Desligado'}
            </span>
            <span className="text-stone-600">•</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Shuffle className="w-3.5 h-3.5 text-emerald-400" />
              Spintax: {antiBlock.useSpintax ? 'Aleatório' : 'Fixo (1ª opção)'}
            </span>
          </div>

          {showAntiBlockDetails && (
            <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <label className="text-[11px] text-stone-400 block mb-1">Intervalo Mínimo (segundos)</label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={antiBlock.minDelaySec}
                  onChange={(e) => setAntiBlock(p => ({ ...p, profile: 'custom', minDelaySec: Math.max(2, parseInt(e.target.value) || 2) }))}
                  className="w-full bg-stone-900 border border-white/20 rounded-lg px-2.5 py-1 text-white font-bold"
                />
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <label className="text-[11px] text-stone-400 block mb-1">Intervalo Máximo (segundos)</label>
                <input
                  type="number"
                  min={antiBlock.minDelaySec}
                  max={120}
                  value={antiBlock.maxDelaySec}
                  onChange={(e) => setAntiBlock(p => ({ ...p, profile: 'custom', maxDelaySec: Math.max(p.minDelaySec, parseInt(e.target.value) || p.minDelaySec) }))}
                  className="w-full bg-stone-900 border border-white/20 rounded-lg px-2.5 py-1 text-white font-bold"
                />
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <label className="text-[11px] text-stone-400 block mb-1">Pausa de Lote a cada N envios</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={antiBlock.pauseEvery}
                  onChange={(e) => setAntiBlock(p => ({ ...p, profile: 'custom', pauseEvery: parseInt(e.target.value) || 10 }))}
                  className="w-full bg-stone-900 border border-white/20 rounded-lg px-2.5 py-1 text-white font-bold"
                />
              </div>

              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <label className="text-[11px] text-stone-400 block mb-1">Duração da Pausa (segundos)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={antiBlock.pauseDurationSec}
                  onChange={(e) => setAntiBlock(p => ({ ...p, profile: 'custom', pauseDurationSec: parseInt(e.target.value) || 30 }))}
                  className="w-full bg-stone-900 border border-white/20 rounded-lg px-2.5 py-1 text-white font-bold"
                />
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-stone-200/80 p-5 shadow-xs space-y-5">
            <div>
              <label className="text-xs font-bold text-stone-700 uppercase tracking-wider block mb-2">
                Modelos com Anti-Bloqueio Integrado
              </label>
              <div className="flex flex-wrap gap-2">
                {PRESET_TEMPLATES.map(tpl => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setMessageTemplate(tpl.text)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-700 transition-colors cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                  Texto da Mensagem
                </label>
                <span className="text-[11px] text-stone-400">
                  Suporta Spintax: <code className="text-stone-700 font-mono">{'{Opção 1|Opção 2}'}</code>
                </span>
              </div>

              <textarea
                rows={7}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
                className="w-full bg-stone-50 border border-stone-200 rounded-xl p-3.5 text-xs sm:text-sm font-medium text-stone-800 leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10 resize-none font-mono"
              />

              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-stone-400 mr-1">Inserir:</span>
                {['{nome}', '{mes}', '{ano}', '{Olá|Oi|Prezado(a)}', '{Segue|Encaminhamos}'].map(chip => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setMessageTemplate(prev => prev + ' ' + chip)}
                    className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 border border-stone-200 text-stone-700 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-stone-50 rounded-xl p-4 border border-stone-200/80 space-y-2 text-xs">
              <span className="font-bold text-stone-700 uppercase tracking-wider block">
                Resumo da Operação
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-stone-600">
                <div>
                  <span className="text-stone-400">Boletos prontos:</span>{' '}
                  <span className="font-bold text-stone-900">{readyBoletos.length} arquivos</span>
                </div>
                <div>
                  <span className="text-stone-400">Mês de Referência:</span>{' '}
                  <span className="font-bold text-stone-900">{monthYear}</span>
                </div>
                <div>
                  <span className="text-stone-400">Perfil de Proteção:</span>{' '}
                  <span className="font-bold text-emerald-700 uppercase">
                    {antiBlock.profile === 'safe'
                      ? 'Seguro'
                      : antiBlock.profile === 'moderate'
                      ? 'Moderado'
                      : antiBlock.profile === 'custom'
                      ? 'Personalizado'
                      : 'Rápido'}
                  </span>
                </div>
                <div>
                  <span className="text-stone-400">Instância WhatsApp:</span>{' '}
                  <span className="font-mono text-stone-800">{instanceName}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleStartSending(false)}
              disabled={readyBoletos.length === 0}
              className="w-full py-4 rounded-xl font-bold text-sm text-white bg-emerald-600 hover:bg-emerald-700 active:scale-98 transition-all shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-200" />
              <span>Iniciar Disparo com Anti-Bloqueio ({readyBoletos.length} boletos)</span>
            </button>
          </div>

          <div className="lg:col-span-5 bg-stone-100 rounded-3xl p-3 border-4 border-stone-200 shadow-md">
            <div className="bg-[#075E54] rounded-2xl px-4 py-3 text-white flex items-center justify-between shadow-sm mb-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold">
                  VN
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold leading-tight truncate">Grupo Villa Náutica</p>
                  <p className="text-[10px] text-emerald-100 leading-none">Online • Prévia Real</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPreviewSeed(p => p + 1)}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                title="Gera uma nova variação para testar o Spintax"
              >
                <Shuffle className="w-3 h-3" />
                <span>Testar Variação</span>
              </button>
            </div>

            <div
              className="bg-[#efeae2] rounded-2xl p-4 min-h-[360px] flex flex-col justify-end space-y-3 relative"
              style={{
                backgroundImage: `radial-gradient(#d1d5db 1px, transparent 1px)`,
                backgroundSize: '16px 16px'
              }}
            >
              <div className="self-center bg-white/80 backdrop-blur-xs text-[10px] font-medium text-stone-600 px-2.5 py-1 rounded-full shadow-2xs">
                Hoje • Prévia para {sampleClient?.nome ? sampleClient.nome.trim().split(/\s+/)[0] : 'Cotista'}
              </div>

              <div className="self-end bg-[#dcf8c6] max-w-[90%] rounded-2xl rounded-tr-none p-2.5 shadow-2xs border border-emerald-100/50 space-y-2">
                <div className="bg-white/80 rounded-xl p-2.5 flex items-center gap-2.5 border border-black/5">
                  <div className="w-9 h-9 rounded-lg bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="text-xs font-bold text-stone-900 truncate">
                      {sampleFileName}
                    </p>
                    <p className="text-[10px] text-stone-500 uppercase font-semibold">
                      PDF • Boleto Registrado
                    </p>
                  </div>
                </div>

                <p className="text-xs text-stone-800 whitespace-pre-wrap leading-relaxed text-left px-1">
                  {previewMessage}
                </p>

                <div className="flex items-center justify-end gap-1 text-[10px] text-stone-400 px-1">
                  <span>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  <CheckCircle className="w-3 h-3 text-sky-500" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-6 pb-12">
      <PageHeader
        pageTitle="Boletos & Cobrança em Lote"
        subtitle="Divisão automática de PDFs multipáginas, conciliação por CPF/CNPJ e disparo com validação rígida e reenvio"
        breadcrumbs={[
          { label: 'Financeiro' },
          { label: 'Recebíveis & Cobrança' },
          { label: 'Boletos & Cobrança' }
        ]}
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => checkWhatsAppStatus()}
              title={`Instância: ${instanceName} (clique para atualizar status)`}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-stone-200/80 text-xs shadow-2xs cursor-pointer hover:bg-stone-50"
            >
              <span className={`w-2 h-2 rounded-full ${
                waStatus === 'open'
                  ? 'bg-emerald-500 animate-pulse'
                  : waStatus === 'checking'
                  ? 'bg-amber-400'
                  : 'bg-rose-500'
              }`} />
              <span className="font-semibold text-stone-700">
                {waStatus === 'open' ? `WhatsApp Online (${instanceName})` : waStatus === 'checking' ? 'Checando WhatsApp...' : `WhatsApp Offline (${instanceName})`}
              </span>
            </button>

            {step !== 'upload' && (
              <button
                type="button"
                onClick={handleResetBatch}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-stone-500" />
                <span>Novo Lote</span>
              </button>
            )}
          </div>
        }
      />

      <div className="bg-white rounded-2xl border border-stone-200/80 p-2 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setStep('upload')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              step === 'upload'
                ? 'bg-stone-900 text-white shadow-2xs'
                : 'text-stone-500 hover:text-stone-900 hover:bg-stone-50'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              step === 'upload' ? 'bg-white text-stone-900' : 'bg-stone-200 text-stone-700'
            }`}>
              1
            </span>
            <span className="truncate">1. Upload & Divisão</span>
          </button>

          <button
            type="button"
            disabled={boletos.length === 0}
            onClick={() => setStep('review')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-all ${
              step === 'review'
                ? 'bg-stone-900 text-white shadow-2xs cursor-pointer'
                : boletos.length === 0
                ? 'text-stone-300 cursor-not-allowed'
                : 'text-stone-500 hover:text-stone-900 hover:bg-stone-50 cursor-pointer'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              step === 'review' ? 'bg-white text-stone-900' : 'bg-stone-200 text-stone-700'
            }`}>
              2
            </span>
            <span className="truncate">2. Revisão & Vínculos ({boletos.length})</span>
          </button>

          <button
            type="button"
            disabled={readyBoletos.length === 0 && sendingState === 'idle'}
            onClick={() => {
              if (sendingState !== 'idle') setStep('message');
              else handleGoToMessageStep();
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-all ${
              step === 'message'
                ? 'bg-stone-900 text-white shadow-2xs cursor-pointer'
                : readyBoletos.length === 0 && sendingState === 'idle'
                ? 'text-stone-300 cursor-not-allowed'
                : 'text-stone-500 hover:text-stone-900 hover:bg-stone-50 cursor-pointer'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              step === 'message' ? 'bg-white text-stone-900' : 'bg-stone-200 text-stone-700'
            }`}>
              3
            </span>
            <span className="truncate">3. Mensagem & Disparo</span>
          </button>
        </div>
      </div>

      {boletos.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white border border-stone-200/80 rounded-2xl p-4 shadow-2xs">
            <p className="text-[11px] font-medium text-stone-400 uppercase tracking-wider">Total Lidos</p>
            <div className="flex items-baseline justify-between mt-1">
              <p className="text-2xl font-black text-stone-900 tabular-nums">{boletos.length}</p>
              <span className="text-[11px] font-semibold text-stone-600 bg-stone-100 px-2 py-0.5 rounded-md">
                PDFs
              </span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">Páginas ou arquivos carregados</p>
          </div>

          <div className="bg-white border border-stone-200/80 rounded-2xl p-4 shadow-2xs">
            <p className="text-[11px] font-medium text-stone-400 uppercase tracking-wider">Prontos p/ Disparo</p>
            <div className="flex items-baseline justify-between mt-1">
              <p className="text-2xl font-black text-emerald-700 tabular-nums">{readyBoletos.length}</p>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 rounded-md">
                Validados
              </span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">Com cliente e WhatsApp válido</p>
          </div>

          <div className="bg-white border border-stone-200/80 rounded-2xl p-4 shadow-2xs">
            <p className="text-[11px] font-medium text-stone-400 uppercase tracking-wider">Atenção / Revisar</p>
            <div className="flex items-baseline justify-between mt-1">
              <p className="text-2xl font-black text-amber-700 tabular-nums">{attentionBoletos.length}</p>
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/60 px-2 py-0.5 rounded-md">
                Revisão
              </span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">Pendentes, sugestões ou sem tel.</p>
          </div>

          <div className="bg-white border border-stone-200/80 rounded-2xl p-4 shadow-2xs">
            <p className="text-[11px] font-medium text-stone-400 uppercase tracking-wider">Enviados / Ignorados</p>
            <div className="flex items-baseline justify-between mt-1">
              <p className="text-2xl font-black text-stone-700 tabular-nums">
                {sentBoletos.length} <span className="text-sm font-semibold text-stone-400">/ {ignoradosBoletos.length}</span>
              </p>
              <span className="text-[11px] font-semibold text-stone-600 bg-stone-100 px-2 py-0.5 rounded-md">
                Concluídos
              </span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">Disparados e desmarcados</p>
          </div>
        </div>
      )}

      {step === 'upload' && renderUploadStep()}
      {step === 'review' && renderReviewStep()}
      {step === 'message' && renderMessageStep()}
    </div>
  );
}
