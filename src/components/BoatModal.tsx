import React, { useState, useEffect, useMemo } from 'react';
import Select from 'react-select';
import { 
  Anchor, X, Ship, Users, Sliders, Calendar, FileText, 
  Trash2, Upload, ImageIcon, Volume2, RefreshCw, MessageSquare, 
  ExternalLink, Clock, Check, Eye, Edit2, Wrench, AlertCircle, AlertTriangle, ClipboardList
} from 'lucide-react';
import { boatDB, clientDB, getAdminToken, syncWithRemote } from '../db';
import { fetchWhatsAppGroups, getCachedWhatsAppGroups, findWhatsAppGroup, WhatsAppGroup } from '../utils/whatsappGroups';
import { Embarcacao, Cliente, RegrasOperacaoEmbarcacao } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano, MEXICANO_INTERNAL_DISPLAY_NAME } from '../utils/constants';
import {
  DEFAULT_TOTAL_COTAS,
  getConfiguredTotalCotas,
  getBoatCotaDiagnostics,
  getClientCotasForBoat,
  isBoatVale
} from '../utils/cotaUtils';
import { getBoatOperationRules, DEFAULT_FLEET_RULES, M62_DEFAULT_RULES, isBoatM62 } from '../utils/boatRules';
import BoatOperationRulesEditor from './shared/BoatOperationRulesEditor';
import BoatChecklistConfigEditor from './shared/BoatChecklistConfigEditor';
import { useChecklistGlobalConfig } from '../hooks/useChecklistGlobalConfig';
import {
  BoatChecklistConfig,
  getBoatChecklistEditorValue,
} from '../utils/checklistConfig';
import { getDaysUntilDate } from '../utils/insuranceAlerts';

interface BoatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (boat: Embarcacao) => void;
  onDelete?: (id: string, name: string) => void;
  editingBoat?: Embarcacao | null;
  clients?: Cliente[];
  showWhatsAppMapping?: boolean;
  userRole?: string;
  lockEmpresa?: string;
  initialMode?: 'view' | 'edit';
}

type TabType = 'ficha' | 'cotistas' | 'documentos' | 'regras' | 'checklist';

export default function BoatModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  editingBoat = null,
  clients: propClients,
  showWhatsAppMapping = true,
  userRole,
  lockEmpresa,
  initialMode = 'view'
}: BoatModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('ficha');
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [clients, setClients] = useState<Cliente[]>([]);
  const [selectedPhotoPreview, setSelectedPhotoPreview] = useState<string | null>(null);
  
  // Identificação e especificações
  const [tipo, setTipo] = useState<'jet' | 'lancha'>('lancha');
  const [nome, setNome] = useState('');
  const [numero, setNumero] = useState('');
  const [modelo, setModelo] = useState('');
  const [fabricante, setFabricante] = useState('');
  const [ano, setAno] = useState<number>(new Date().getFullYear());
  const [vaga, setVaga] = useState('');
  const [horasMotor, setHorasMotor] = useState<number | ''>('');
  const [tamanho, setTamanho] = useState<string | number>('');
  const [chassi, setChassi] = useState('');
  const [inscricao, setInscricao] = useState('');
  const [tipoPropulsao, setTipoPropulsao] = useState('MOTOR');
  const [capacidadePassageiros, setCapacidadePassageiros] = useState<number | ''>('');
  const [potencia, setPotencia] = useState('');
  
  // Cotistas & Cotas
  const [selectedDonos, setSelectedDonos] = useState<string[]>([]);
  const [totalCotas, setTotalCotas] = useState<number>(DEFAULT_TOTAL_COTAS);
  const [isReorganizingCotas, setIsReorganizingCotas] = useState(false);
  
  // Status Operacionais
  const [status, setStatus] = useState<'ativo' | 'inativo'>('ativo');
  const [emManutencao, setEmManutencao] = useState(false);
  const [temSom, setTemSom] = useState(false);
  
  // Integrações
  const [googleCalendarId, setGoogleCalendarId] = useState('');
  const [whatsappGroupId, setWhatsappGroupId] = useState('');
  const [availableGroups, setAvailableGroups] = useState<WhatsAppGroup[]>(() => getCachedWhatsAppGroups());
  const [isManualInput, setIsManualInput] = useState(false);
  const [isFetchingGroups, setIsFetchingGroups] = useState(false);
  
  // Documentos, Validades & Mídia
  const [validadeSeguro, setValidadeSeguro] = useState('');
  const [validadeExtintor, setValidadeExtintor] = useState('');
  const [validadeTie, setValidadeTie] = useState('');
  const [documentoUrl, setDocumentoUrl] = useState('');
  const [isUploadingDocumento, setIsUploadingDocumento] = useState(false);
  const [seguroUrl, setSeguroUrl] = useState('');
  const [isUploadingSeguro, setIsUploadingSeguro] = useState(false);
  const [imagemUrl, setImagemUrl] = useState('');
  const [fotos, setFotos] = useState<string[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  
  // Regras de Operação
  const [regrasOperacao, setRegrasOperacao] = useState<RegrasOperacaoEmbarcacao>(() => ({ ...DEFAULT_FLEET_RULES }));
  const [hasEditedRules, setHasEditedRules] = useState(false);

  const { config: globalChecklistConfig } = useChecklistGlobalConfig();

  // Configuração de Checklist & Acessórios
  const [checklistConfig, setChecklistConfig] = useState<BoatChecklistConfig>(() =>
    getBoatChecklistEditorValue(null, false, globalChecklistConfig)
  );
  
  // Toast & Loading
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const getValidityBadge = (dateStr?: string) => {
    if (!dateStr) {
      return (
        <span className="inline-flex items-center text-[10px] font-medium text-slate-400 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200">
          Não cadastrado
        </span>
      );
    }
    const diffDays = getDaysUntilDate(dateStr);
    if (diffDays === null) {
      return (
        <span className="inline-flex items-center text-[10px] font-medium text-slate-400 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200">
          Data inválida
        </span>
      );
    }

    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-md border border-red-200">
          <AlertCircle className="w-3 h-3 text-red-500" /> Vencido há {Math.abs(diffDays)}d
        </span>
      );
    }
    if (diffDays === 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
          <Clock className="w-3 h-3 text-amber-600" /> Vence hoje
        </span>
      );
    }
    if (diffDays <= 30) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
          <Clock className="w-3 h-3 text-amber-600" /> Vence em {diffDays}d
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
        <Check className="w-3 h-3 text-slate-600" /> Em dia ({diffDays}d)
      </span>
    );
  };

  const resetFormToBoat = (boat: Embarcacao) => {
    setTipo(boat.tipo || 'lancha');
    setNome(boat.nome || '');
    setNumero(boat.numero || '');
    setModelo(boat.modelo || '');
    setFabricante(boat.fabricante || '');
    setAno(boat.ano || new Date().getFullYear());
    setVaga(boat.vaga || '');
    setHorasMotor(boat.horasMotor !== undefined ? boat.horasMotor : '');
    setTamanho(boat.tamanho || (boat.comprimento ? String(boat.comprimento) : '') || '');
    setChassi(boat.chassi || '');
    setInscricao(boat.inscricao || '');
    setTipoPropulsao(boat.tipo_propulsao || 'MOTOR');
    setCapacidadePassageiros(boat.capacidadePassageiros || '');
    setPotencia(boat.potencia || '');
    setTotalCotas(getConfiguredTotalCotas(boat));
    setSelectedDonos((boat.donos || []).filter(id => !isInternalMexicano(id)));
    
    let mappedId = boat.googleCalendarId || '';
    if (!mappedId) {
      try {
        const mappingsStr = localStorage.getItem('nautical_calendar_mappings');
        if (mappingsStr) {
          const mappings = JSON.parse(mappingsStr);
          mappedId = mappings[boat.nome] || mappings[boat.id] || '';
        }
      } catch (e) {}
    }
    setGoogleCalendarId(mappedId);
    setWhatsappGroupId(boat.whatsappGroupId || '');
    setStatus(boat.status === 'inativo' ? 'inativo' : 'ativo');
    setEmManutencao(Boolean(boat.emManutencao));
    setTemSom(Boolean(boat.temSom));
    
    const loadedFotos: string[] = [];
    if (boat.imagemUrl && boat.imagemUrl.trim()) loadedFotos.push(boat.imagemUrl.trim());
    if (Array.isArray(boat.fotos)) {
      boat.fotos.forEach(f => {
        if (f && typeof f === 'string' && f.trim() && !loadedFotos.includes(f.trim())) loadedFotos.push(f.trim());
      });
    }
    setFotos(loadedFotos);
    setImagemUrl(loadedFotos[0] || boat.imagemUrl || '');
    setDocumentoUrl(boat.documentoUrl || '');
    setSeguroUrl(boat.seguroUrl || '');
    setValidadeTie(boat.validadeTie || boat.validadeDocumento || (boat.acessorios as any)?.validadeTie || (boat.acessorios as any)?.validadeDocumento || '');
    setValidadeSeguro(boat.validadeSeguro || (boat.acessorios as any)?.validadeSeguro || '');
    setValidadeExtintor(boat.validadeExtintor || (boat.acessorios as any)?.validadeExtintor || '');
    setRegrasOperacao(getBoatOperationRules(boat));
    setHasEditedRules(true);
    setChecklistConfig(getBoatChecklistEditorValue(boat, boat.tipo === 'jet', globalChecklistConfig));
  };

  const resetFormNew = () => {
    setTipo('lancha');
    setNome('');
    setNumero('');
    setModelo('');
    setFabricante('');
    setAno(new Date().getFullYear());
    setVaga('');
    setHorasMotor('');
    setTamanho('');
    setChassi('');
    setInscricao('');
    setTipoPropulsao('MOTOR');
    setCapacidadePassageiros('');
    setPotencia('');
    setTotalCotas(DEFAULT_TOTAL_COTAS);
    setSelectedDonos([]);
    setGoogleCalendarId('');
    setWhatsappGroupId('');
    setStatus('ativo');
    setEmManutencao(false);
    setTemSom(false);
    setImagemUrl('');
    setFotos([]);
    setDocumentoUrl('');
    setSeguroUrl('');
    setValidadeTie('');
    setValidadeSeguro('');
    setValidadeExtintor('');
    setRegrasOperacao({ ...DEFAULT_FLEET_RULES });
    setHasEditedRules(false);
    setChecklistConfig(getBoatChecklistEditorValue(null, false, globalChecklistConfig));
  };

  useEffect(() => {
    if (propClients && propClients.length > 0) {
      setClients(propClients);
    } else {
      setClients(clientDB.getAll());
    }
  }, [propClients, isOpen]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab('ficha');
      setSelectedPhotoPreview(null);
      if (editingBoat) {
        setIsEditing(initialMode === 'edit');
        resetFormToBoat(editingBoat);
      } else {
        setIsEditing(true);
        resetFormNew();
      }

      const cached = getCachedWhatsAppGroups();
      if (cached && cached.length > 0) {
        setAvailableGroups(cached);
      } else {
        setIsFetchingGroups(true);
        fetchWhatsAppGroups().then(groups => {
          if (groups && groups.length > 0) setAvailableGroups(groups);
        }).finally(() => {
          setIsFetchingGroups(false);
        });
      }
    }
  }, [isOpen, editingBoat, initialMode]);

  useEffect(() => {
    if (isOpen && !editingBoat && !hasEditedRules) {
      if (isBoatM62({ nome, numero })) {
        setRegrasOperacao({ ...M62_DEFAULT_RULES });
      }
    }
  }, [isOpen, editingBoat, hasEditedRules, nome, numero]);

  const handleFetchGroups = async (notify = true) => {
    setIsFetchingGroups(true);
    try {
      const groups = await fetchWhatsAppGroups(true);
      setAvailableGroups(groups);
      if (notify) {
        if (groups.length > 0) {
          showToast(`Foram carregados ${groups.length} grupos do WhatsApp.`);
        } else {
          showToast('Nenhum grupo encontrado na API.', 'error');
        }
      }
    } catch (err: any) {
      if (notify) showToast(err.message || 'Erro ao conectar à API de grupos', 'error');
    } finally {
      setIsFetchingGroups(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploadingImage(true);
    const uploaded: string[] = [];

    try {
      const token = localStorage.getItem('admin_token');
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.size > 8 * 1024 * 1024) {
          showToast(`A imagem "${file.name}" não pode ter mais que 8MB.`, 'error');
          continue;
        }
        const formData = new FormData();
        formData.append('image', file);
        const res = await fetch('/api/upload/boat-image', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`
          },
          body: formData
        });
        const data = await res.json();
        if (res.ok && data.success && data.imageUrl) {
          uploaded.push(data.imageUrl);
        } else {
          showToast(data.message || 'Erro ao fazer upload da imagem', 'error');
        }
      }
      if (uploaded.length > 0) {
        const nextFotos = [...fotos];
        uploaded.forEach(u => {
          if (!nextFotos.includes(u)) nextFotos.push(u);
        });
        setFotos(nextFotos);
        setImagemUrl(nextFotos[0] || '');
        showToast(uploaded.length === 1 ? 'Foto adicionada à galeria.' : `${uploaded.length} fotos adicionadas com sucesso.`);
      }
    } catch (err: any) {
      showToast('Falha na comunicação com o servidor para envio de imagem', 'error');
    } finally {
      setIsUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: 'documento' | 'seguro') => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (docType === 'documento') setIsUploadingDocumento(true);
    else setIsUploadingSeguro(true);

    const formData = new FormData();
    formData.append('document', file);

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/upload/boat-document', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });

      const data = await res.json();
      if (res.ok && data.success) {
        if (docType === 'documento') setDocumentoUrl(data.documentUrl);
        else setSeguroUrl(data.documentUrl);
        showToast('Documento anexado com sucesso.');
      } else {
        showToast(data.message || 'Erro ao fazer upload do arquivo', 'error');
      }
    } catch (err: any) {
      showToast('Falha na comunicação com o servidor', 'error');
    } finally {
      if (docType === 'documento') setIsUploadingDocumento(false);
      else setIsUploadingSeguro(false);
      e.target.value = '';
    }
  };

  const selectableClients = useMemo(
    () => clients.filter(c => c.status !== 'inativo' && !isInternalMexicano(c.id) && !isInternalMexicano(c.nome)),
    [clients]
  );

  const diagnostics = useMemo(() => {
    if (!editingBoat) return null;
    return getBoatCotaDiagnostics(editingBoat.id, clients, {
      ...editingBoat,
      totalCotas
    });
  }, [editingBoat, clients, totalCotas]);

  const isLocalOverCapacity = selectedDonos.length > totalCotas;
  const effectiveOverCapacity = isLocalOverCapacity || Boolean(diagnostics?.isOverCapacity);
  const boatIsVale = isBoatVale(editingBoat || { empresas: ['VALE'] });
  const occupiedCountForStock = Math.max(selectedDonos.length, diagnostics?.realOccupiedCount || 0);
  const mexicanoFreeCotasCount = boatIsVale ? Math.max(0, totalCotas - occupiedCountForStock) : 0;

  const handleReorganizeCotas = async () => {
    if (!editingBoat) return;
    setIsReorganizingCotas(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/db/boats/${editingBoat.id}/reorganize-cotas`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.message || 'Falha ao reorganizar cotas da embarcação.');
      }
      await syncWithRemote(true);
      const refreshedClients = clientDB.getAll();
      setClients([...refreshedClients]);
      const refreshedBoat = boatDB.getById(editingBoat.id);
      if (refreshedBoat) {
        setSelectedDonos((refreshedBoat.donos || []).filter(id => !isInternalMexicano(id)));
        onSave(refreshedBoat);
      } else {
        onSave(editingBoat);
      }
      showToast(
        data.changes?.length > 0
          ? `Cotas reorganizadas (${data.changes.length} ajuste(s)) e estoque El Mexicano sincronizado.`
          : 'Vínculos e estoque El Mexicano sincronizados com sucesso.'
      );
    } catch (err: any) {
      showToast(err.message || 'Erro ao reorganizar cotas.', 'error');
    } finally {
      setIsReorganizingCotas(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditing) return;

    if (!nome.trim() || !numero.trim()) {
      showToast('Nome e número do veículo são obrigatórios.', 'error');
      setActiveTab('ficha');
      return;
    }

    const cleanNum = numero.trim().toUpperCase().replace(/M/g, '').replace(/\D/g, '');
    if (!cleanNum) {
      showToast('Informe uma numeração válida para a embarcação.', 'error');
      setActiveTab('ficha');
      return;
    }

    const safeTotalCotas = Math.max(1, Math.floor(Number(totalCotas) || DEFAULT_TOTAL_COTAS));
    const cleanedSelectedDonos = selectedDonos.filter(id => !isInternalMexicano(id));

    if (cleanedSelectedDonos.length > safeTotalCotas) {
      showToast(
        `Limite excedido: ${cleanedSelectedDonos.length} cotistas selecionados para uma embarcação de ${safeTotalCotas} cotas. Remova os excedentes ou aumente o total de cotas.`,
        'error'
      );
      setActiveTab('cotistas');
      return;
    }

    if (diagnostics) {
      const removedClientIds = new Set(
        (editingBoat?.donos || [])
          .filter(id => !isInternalMexicano(id) && !cleanedSelectedDonos.includes(id))
      );
      const remainingEntries = diagnostics.realEntries.filter(
        entry => !removedClientIds.has(entry.clienteId)
      ).length;
      if (remainingEntries > safeTotalCotas) {
        showToast(
          `Bloqueado: esta embarcação ainda possui ${remainingEntries} cotas ocupadas por clientes ativos (acima do limite de ${safeTotalCotas}). Remova o(s) cotista(s) excedente(s) ou aumente o total de cotas.`,
          'error'
        );
        setActiveTab('cotistas');
        return;
      }
    }

    setIsSaving(true);
    try {
      let savedBoat: Embarcacao;
      const boatPayload: any = {
        ...(editingBoat || {}),
        tipo,
        nome: nome.trim(),
        numero: cleanNum,
        modelo: modelo.trim(),
        fabricante: fabricante.trim(),
        ano,
        vaga: vaga.trim() || undefined,
        horasMotor: horasMotor === '' ? 0 : Number(horasMotor),
        tamanho: tamanho !== '' ? tamanho : undefined,
        comprimento: tamanho !== '' ? tamanho : undefined,
        chassi: chassi.trim() || undefined,
        inscricao: inscricao.trim() || undefined,
        tipo_propulsao: tipoPropulsao.trim() || undefined,
        capacidadePassageiros: capacidadePassageiros === '' ? undefined : capacidadePassageiros,
        totalCotas: safeTotalCotas,
        potencia: potencia.trim() || undefined,
        donos: cleanedSelectedDonos,
        googleCalendarId: googleCalendarId.trim() || undefined,
        whatsappGroupId: whatsappGroupId.trim() || undefined,
        status,
        emManutencao,
        temSom,
        imagemUrl: fotos[0] || imagemUrl || undefined,
        fotos: fotos.length > 0 ? fotos : (imagemUrl ? [imagemUrl] : undefined),
        documentoUrl: documentoUrl || undefined,
        seguroUrl: seguroUrl || undefined,
        validadeDocumento: validadeTie || undefined,
        validadeTie: validadeTie || undefined,
        validadeSeguro: validadeSeguro || undefined,
        validadeExtintor: validadeExtintor || undefined,
        empresas: editingBoat?.empresas || ['VALE'],
        regrasOperacao,
        acessorios: (() => {
          const baseAcc = {
            ...(editingBoat?.acessorios || {}),
            regrasOperacao,
          };
          if (checklistConfig.mode === 'custom') {
            const accIds = new Set(checklistConfig.acessorios.map((a) => a.id));
            return {
              ...baseAcc,
              tenda: accIds.has('tenda'),
              mesa: accIds.has('mesa'),
              bancosCadeiras: accIds.has('cadeiras'),
              churrasqueira: accIds.has('churrasqueira'),
              som: accIds.has('som') || temSom,
              ducha: accIds.has('ducha'),
              solario: accIds.has('solario'),
              extintores: checklistConfig.itensSeguranca.some((s) => s.id === 'extintor'),
              checklistConfig: {
                ...checklistConfig,
                mode: 'custom' as const,
                configured: true,
              },
            };
          }
          return {
            ...baseAcc,
            som: baseAcc.som || temSom,
            checklistConfig: {
              mode: 'global' as const,
              configured: false,
              itensSeguranca: [],
              acessorios: [],
            },
          };
        })(),
      };

      if (editingBoat) {
        boatPayload.id = editingBoat.id;
        savedBoat = boatDB.update(editingBoat.id, boatPayload) as Embarcacao;
      } else {
        const newId = `boat_${Date.now()}`;
        boatPayload.id = newId;
        savedBoat = boatDB.create(boatPayload) as Embarcacao;
      }

      showToast(editingBoat ? 'Embarcação atualizada com sucesso.' : 'Embarcação cadastrada com sucesso.');
      onSave(savedBoat);
      setIsEditing(false);
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar embarcação.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div id="boat-modal" className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
      
      {/* Toast Feedback */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[70] px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold animate-in fade-in slide-in-from-top-2 max-w-md ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Lightbox / Preview de Foto Ampliada */}
      {selectedPhotoPreview && (
        <div 
          onClick={() => setSelectedPhotoPreview(null)}
          className="fixed inset-0 z-[80] bg-slate-950/80 flex items-center justify-center p-4 backdrop-blur-xs cursor-pointer animate-in fade-in duration-150"
        >
          <div className="relative max-w-4xl max-h-[85vh] rounded-2xl overflow-hidden bg-white shadow-2xl">
            <img src={selectedPhotoPreview} alt="Foto Ampliada" className="w-full h-full object-contain" />
            <button
              onClick={() => setSelectedPhotoPreview(null)}
              className="absolute top-3 right-3 p-2 bg-slate-900/70 text-white rounded-full hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150">
        
        {/* Header Superior Monocromático & Limpo */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white shrink-0">
          <div className="flex items-center space-x-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
              <Anchor className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-900 text-base leading-tight">
                  {editingBoat 
                    ? (isEditing ? `Editar: ${nome || 'Embarcação'}` : nome || 'Detalhes da Embarcação') 
                    : 'Nova Embarcação'}
                </h3>
                {numero && (
                  <span className="text-[11px] font-mono font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                    M{numero.padStart(2, '0')}
                  </span>
                )}
                <span className="text-[10px] font-medium uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                  {isEditing ? 'Edição' : 'Visualização'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isEditing
                  ? 'Altere as informações desejadas e salve as alterações.'
                  : 'Ficha técnica, cotistas, validades e regras de agendamento.'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0 ml-auto">
            {/* Botão de Edição no Topo */}
            {editingBoat && !isEditing && (
              <button
                type="button"
                id="btn-edit-boat-header"
                onClick={() => setIsEditing(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-xs active:scale-95"
                title="Editar informações desta embarcação"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Editar</span>
              </button>
            )}

            {/* Botão de Retornar à Visualização quando estiver em edição */}
            {editingBoat && isEditing && (
              <button
                type="button"
                id="btn-view-boat-header"
                onClick={() => {
                  resetFormToBoat(editingBoat);
                  setIsEditing(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 border border-slate-200"
                title="Cancelar edição e voltar à visualização"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Visualizar</span>
              </button>
            )}

            {editingBoat && onDelete && (
              <button 
                type="button"
                onClick={() => onDelete(editingBoat.id, editingBoat.nome)}
                className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                title="Excluir Embarcação"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button 
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation Monocromática */}
        <div className="px-6 border-b border-slate-200 bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto subtle-scrollbar -mb-px">
            <button
              type="button"
              onClick={() => setActiveTab('ficha')}
              className={`py-3 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'ficha'
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Ship className="w-3.5 h-3.5" />
              <span>1. Ficha Náutica</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cotistas')}
              className={`py-3 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'cotistas'
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>2. Cotistas & Operação</span>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
                  effectiveOverCapacity
                    ? 'bg-rose-100 text-rose-700'
                    : diagnostics?.hasDisconnection
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {occupiedCountForStock}/{totalCotas}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('documentos')}
              className={`py-3 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'documentos'
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>3. Validades & Mídia</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('regras')}
              className={`py-3 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'regras'
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>4. Integrações & Regras</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('checklist')}
              className={`py-3 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'checklist'
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>5. Checklist & Acessórios</span>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
                  checklistConfig.mode === 'custom'
                    ? 'bg-violet-100 text-violet-700'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {checklistConfig.mode === 'custom' ? 'Personalizado' : 'Global'}
              </span>
            </button>
          </div>
        </div>

        {/* Form Body com Espaçamentos Amplos e Coerentes */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 sm:p-7 space-y-6 subtle-scrollbar">
          {/* Alerta Sério Global de Excesso / Desconexão de Cotas */}
          {(effectiveOverCapacity || diagnostics?.hasDisconnection) && (
            <div
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                effectiveOverCapacity
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    effectiveOverCapacity ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
                <div className="space-y-0.5">
                  <span className="font-bold block">
                    {effectiveOverCapacity
                      ? `ALERTA SÉRIO DE CAPACIDADE: Mais cotistas associados do que o limite de ${totalCotas} cotas`
                      : 'Desconexão detectada nas cotas desta embarcação'}
                  </span>
                  <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                    {isLocalOverCapacity && (!diagnostics || !diagnostics.isOverCapacity) && (
                      <li>{selectedDonos.length} cotistas selecionados para um limite de {totalCotas} cotas.</li>
                    )}
                    {diagnostics?.issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeTab !== 'cotistas' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('cotistas')}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Ver Cotistas
                  </button>
                )}
                {editingBoat && diagnostics?.canAutoReorganize && (
                  <button
                    type="button"
                    onClick={handleReorganizeCotas}
                    disabled={isReorganizingCotas}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isReorganizingCotas ? 'animate-spin' : ''}`} />
                    <span>{isReorganizingCotas ? 'Reorganizando...' : `Reorganizar (C1–C${totalCotas})`}</span>
                  </button>
                )}
              </div>
            </div>
          )}
          
          {/* ============================================================== */}
          {/* ABA 1: FICHA NÁUTICA                                           */}
          {/* ============================================================== */}
          {activeTab === 'ficha' && (
            <div className="space-y-6 animate-in fade-in-50 duration-150">
              
              {/* Seção Identificação Principal */}
              <div className="space-y-3">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Identificação Principal
                  </h4>
                </div>

                {isEditing ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                      <div className="sm:col-span-6">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nome da Embarcação *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Ex: EL MEXICANO 99"
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium text-slate-800"
                          autoFocus
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Código / N° *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Ex: 99"
                          value={numero}
                          onChange={(e) => setNumero(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 font-mono font-medium text-slate-800"
                        />
                        <span className="text-[10px] text-slate-400 mt-1 block">
                          Prefixo: M{numero || '00'}
                        </span>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo de Veículo *
                        </label>
                        <select
                          value={tipo}
                          onChange={(e) => setTipo(e.target.value as 'jet' | 'lancha')}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium text-slate-800 cursor-pointer"
                        >
                          <option value="lancha">Lancha</option>
                          <option value="jet">Jet Ski</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Fabricante</label>
                        <input
                          type="text"
                          placeholder="Ex: Yamaha, Fibrafort"
                          value={fabricante}
                          onChange={(e) => setFabricante(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Modelo</label>
                        <input
                          type="text"
                          placeholder="Ex: Focker 290"
                          value={modelo}
                          onChange={(e) => setModelo(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Ano</label>
                        <input
                          type="number"
                          placeholder="Ex: 2024"
                          value={ano || ''}
                          onChange={(e) => setAno(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-6 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Nome</span>
                      <span className="text-sm font-bold text-slate-900 block">{nome || '-'}</span>
                    </div>

                    <div className="sm:col-span-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Código</span>
                      <span className="text-sm font-mono font-bold text-slate-900 block">M{numero || '00'}</span>
                    </div>

                    <div className="sm:col-span-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Tipo</span>
                      <span className="text-sm font-semibold text-slate-800 block">{tipo === 'jet' ? 'Jet Ski' : 'Lancha'}</span>
                    </div>

                    <div className="sm:col-span-4 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Fabricante</span>
                      <span className="text-xs font-semibold text-slate-800">{fabricante || 'Não informado'}</span>
                    </div>

                    <div className="sm:col-span-4 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Modelo</span>
                      <span className="text-xs font-semibold text-slate-800">{modelo || 'Não informado'}</span>
                    </div>

                    <div className="sm:col-span-4 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Ano</span>
                      <span className="text-xs font-semibold text-slate-800">{ano || 'Não informado'}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Seção Porte, Vaga & Horímetro */}
              <div className="space-y-3 pt-1">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Dimensões, Vaga & Horímetro
                  </h4>
                </div>

                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Vaga na Marina</label>
                      <input
                        type="text"
                        placeholder="Ex: Vaga 12 ou P-03"
                        value={vaga}
                        onChange={(e) => setVaga(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Comprimento / Porte (Pés)</label>
                      <input
                        type="text"
                        placeholder="Ex: 29 pés"
                        value={tamanho}
                        onChange={(e) => setTamanho(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Horímetro Atual (Horas)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        placeholder="Ex: 123.5"
                        value={horasMotor}
                        onChange={(e) => setHorasMotor(e.target.value === '' ? '' : Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800 font-mono"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Vaga</span>
                      <span className="text-xs font-semibold text-slate-800">{vaga || 'Não informada'}</span>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Porte</span>
                      <span className="text-xs font-semibold text-slate-800">
                        {tamanho ? `${tamanho} ${String(tamanho).includes('pé') ? '' : 'pés'}` : 'Não informado'}
                      </span>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Horímetro</span>
                      <span className="text-xs font-mono font-bold text-slate-800">
                        {horasMotor !== '' ? `${horasMotor} h` : '0 h'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Seção Especificações Técnicas (Contrato) */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Especificações Técnicas (Contratos)
                </h4>

                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">N° do Chassi (HIN)</label>
                      <input
                        type="text"
                        placeholder="Ex: BR-MEX12345"
                        value={chassi}
                        onChange={(e) => setChassi(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 font-mono text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">N° Inscrição Marinha</label>
                      <input
                        type="text"
                        placeholder="Ex: 401-123456-7"
                        value={inscricao}
                        onChange={(e) => setInscricao(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 font-mono text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Propulsão</label>
                      <input
                        type="text"
                        placeholder="Ex: MOTOR"
                        value={tipoPropulsao}
                        onChange={(e) => setTipoPropulsao(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Potência (HP / CV)</label>
                      <input
                        type="text"
                        placeholder="Ex: 250 HP"
                        value={potencia}
                        onChange={(e) => setPotencia(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Capacidade (Passageiros)</label>
                      <input
                        type="number"
                        placeholder="Ex: 10"
                        value={capacidadePassageiros}
                        onChange={(e) => setCapacidadePassageiros(e.target.value ? Number(e.target.value) : '')}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Total de Cotas (C1..CN) *</label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        required
                        value={totalCotas}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(24, parseInt(e.target.value, 10) || 1));
                          setTotalCotas(val);
                        }}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800 font-mono font-bold"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">N° Chassi</span>
                      <span className="text-xs font-mono font-medium text-slate-800 truncate block">{chassi || 'N/I'}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Inscrição</span>
                      <span className="text-xs font-mono font-medium text-slate-800 truncate block">{inscricao || 'N/I'}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Propulsão</span>
                      <span className="text-xs font-medium text-slate-800 truncate block">{tipoPropulsao || 'MOTOR'}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Potência</span>
                      <span className="text-xs font-medium text-slate-800 truncate block">{potencia || 'N/I'}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Capacidade</span>
                      <span className="text-xs font-medium text-slate-800 truncate block">{capacidadePassageiros ? `${capacidadePassageiros} pessoas` : 'N/I'}</span>
                    </div>
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">Total de Cotas</span>
                      <span className="text-xs font-mono font-bold text-slate-900 truncate block">{totalCotas} cotas</span>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 2: COTISTAS & OPERAÇÃO (SEM CAMPOS DE EMPRESA)             */}
          {/* ============================================================== */}
          {activeTab === 'cotistas' && (
            <div className="space-y-6 animate-in fade-in-50 duration-150">
              
              {/* Coproprietários */}
              <div className="space-y-3">
                <div className="border-b border-slate-100 pb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Coproprietários (Clientes Cotistas)
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Clientes reais associados às cotas (máximo de {totalCotas} cotas)
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded border ${
                      effectiveOverCapacity
                        ? 'text-rose-800 bg-rose-50 border-rose-200'
                        : 'text-slate-600 bg-slate-100 border-slate-200'
                    }`}
                  >
                    {occupiedCountForStock}/{totalCotas} {totalCotas === 1 ? 'cota ocupada' : 'cotas ocupadas'}
                  </span>
                </div>

                {isEditing ? (
                  selectableClients.length === 0 ? (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                      Nenhum cliente ativo cadastrado no sistema.
                    </div>
                  ) : (
                    <div>
                      <Select
                        isMulti
                        options={selectableClients.map(c => ({ value: c.id, label: `${c.nome} ${c.cpf ? `(${c.cpf})` : ''}` }))}
                        value={selectableClients
                          .filter(c => selectedDonos.includes(c.id))
                          .map(c => ({ value: c.id, label: `${c.nome} ${c.cpf ? `(${c.cpf})` : ''}` }))}
                        onChange={(selected: any) => {
                          const nextIds = selected ? selected.map((s: any) => s.value) : [];
                          if (nextIds.length > selectedDonos.length && nextIds.length > totalCotas) {
                            showToast(
                              `Limite de ${totalCotas} cotas atingido! Remova um cotista ou aumente o total de cotas na Ficha Náutica.`,
                              'error'
                            );
                            return;
                          }
                          setSelectedDonos(nextIds);
                        }}
                        placeholder="Pesquisar e selecionar cotistas..."
                        className="react-select-container text-xs"
                        classNamePrefix="react-select"
                        noOptionsMessage={() => "Nenhum cliente encontrado"}
                        styles={{
                          control: (base, state) => ({
                            ...base,
                            backgroundColor: '#ffffff',
                            borderColor: state.isFocused ? '#0f172a' : '#cbd5e1',
                            borderRadius: '0.5rem',
                            minHeight: '40px',
                            boxShadow: 'none',
                          }),
                          multiValue: (base) => ({
                            ...base,
                            backgroundColor: '#f1f5f9',
                            borderRadius: '0.375rem',
                            padding: '1px 3px'
                          }),
                          multiValueLabel: (base) => ({
                            ...base,
                            color: '#0f172a',
                            fontWeight: '500'
                          })
                        }}
                      />
                    </div>
                  )
                ) : (
                  selectedDonos.length === 0 ? (
                    <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl text-center">
                      <p className="text-xs font-semibold text-slate-600">Nenhum cotista real vinculado a esta embarcação.</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Clique em "Editar" para associar sócios cotistas.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {selectedDonos.map(id => {
                        const cliente = clients.find(c => c.id === id);
                        const cotasCliente = editingBoat && cliente
                          ? getClientCotasForBoat(cliente, editingBoat.id, clients, { ...editingBoat, totalCotas })
                          : [];
                        return (
                          <div key={id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0">
                                {cliente?.nome ? cliente.nome.substring(0, 2).toUpperCase() : 'CO'}
                              </div>
                              <div className="overflow-hidden">
                                <span className="text-xs font-semibold text-slate-900 block truncate">
                                  {cliente?.nome || `Cliente ID: ${id}`}
                                </span>
                                {cliente?.cpf && (
                                  <span className="text-[10px] text-slate-500 font-mono block">
                                    CPF: {cliente.cpf}
                                  </span>
                                )}
                              </div>
                            </div>
                            {cotasCliente.length > 0 && (
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">
                                {cotasCliente.join(', ')}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                )}

                {/* Resumo do Estoque Automático El Mexicano */}
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-semibold text-slate-800 block">
                      {boatIsVale
                        ? `Estoque Automático (${MEXICANO_INTERNAL_DISPLAY_NAME})`
                        : 'Embarcação Exclusiva da Marina'}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {!boatIsVale
                        ? 'Cotas livres não são transferidas para a El Mexicano.'
                        : mexicanoFreeCotasCount > 0
                        ? `${mexicanoFreeCotasCount} de ${totalCotas} cota(s) não preenchida(s) transferida(s) automaticamente para ${MEXICANO_INTERNAL_DISPLAY_NAME}.`
                        : `Todas as ${totalCotas} cotas estão preenchidas — nenhuma cota transferida para ${MEXICANO_INTERNAL_DISPLAY_NAME}.`}
                    </span>
                  </div>
                  {boatIsVale && (
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 ${
                        mexicanoFreeCotasCount > 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {mexicanoFreeCotasCount} {mexicanoFreeCotasCount === 1 ? 'livre' : 'livres'}
                    </span>
                  )}
                </div>
              </div>

              {/* Status Operacionais & Checklists */}
              <div className="space-y-3 pt-1">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Status Operacional & Vistoria
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Toggle Manutenção */}
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-slate-600" />
                        Em Manutenção
                      </span>
                      {isEditing ? (
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={emManutencao}
                            onChange={(e) => setEmManutencao(e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-900"></div>
                        </label>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                          {emManutencao ? 'Ativo' : 'Inativo'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {emManutencao 
                        ? 'Embarcação bloqueada para agendamentos e passeios operacionais.'
                        : 'Embarcação liberada para agendamentos normais.'}
                    </p>
                  </div>

                  {/* Toggle Som */}
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-slate-600" />
                        Sistema de Som Náutico
                      </span>
                      {isEditing ? (
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={temSom}
                            onChange={(e) => setTemSom(e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-900"></div>
                        </label>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                          {temSom ? 'Ativo' : 'Inativo'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {temSom
                        ? 'Exige vistoria técnica e assinatura do termo de responsabilidade no check-in.'
                        : 'Checklist padrão sem exigência de conferência de som.'}
                    </p>
                  </div>
                </div>

                {/* Status na Administradora (Ativa vs Inativa) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Ship className="w-3.5 h-3.5 text-slate-600" />
                      Status na Administradora
                    </span>
                    {isEditing ? (
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={status === 'ativo'}
                          onChange={(e) => setStatus(e.target.checked ? 'ativo' : 'inativo')}
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-900"></div>
                      </label>
                    ) : (
                      <span className="text-[10px] font-semibold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {status === 'ativo' ? 'Ativa' : 'Inativa'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {status === 'ativo'
                      ? 'Embarcação ativa na frota e visível nos controles operacionais.'
                      : 'Embarcação inativa (não faz parte da administradora); oculta da lista padrão preservando o histórico de reservas.'}
                  </p>
                </div>
              </div>

            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 3: VALIDADES, DOCUMENTOS & MÍDIA                           */}
          {/* ============================================================== */}
          {activeTab === 'documentos' && (
            <div className="space-y-6 animate-in fade-in-50 duration-150">
              
              {/* Prazos & Regularidade */}
              <div className="space-y-3">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Validades & Regularidade Náutica
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {/* Validade do Seguro */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">Seguro Náutico</label>
                      {getValidityBadge(validadeSeguro)}
                    </div>
                    {isEditing ? (
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="date"
                          value={validadeSeguro}
                          onChange={(e) => setValidadeSeguro(e.target.value)}
                          className="w-full pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-mono font-medium text-slate-800">
                        {validadeSeguro ? validadeSeguro.split('-').reverse().join('/') : 'Não informada'}
                      </p>
                    )}
                    <span className="text-[10px] text-slate-400 block">Apólice náutica / DPEM</span>
                  </div>

                  {/* Validade do Extintor */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">Carga Extintor</label>
                      {getValidityBadge(validadeExtintor)}
                    </div>
                    {isEditing ? (
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="date"
                          value={validadeExtintor}
                          onChange={(e) => setValidadeExtintor(e.target.value)}
                          className="w-full pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-mono font-medium text-slate-800">
                        {validadeExtintor ? validadeExtintor.split('-').reverse().join('/') : 'Não informada'}
                      </p>
                    )}
                    <span className="text-[10px] text-slate-400 block">Inspeção periódica</span>
                  </div>

                  {/* Validade do TIE */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">Documento TIE</label>
                      {getValidityBadge(validadeTie)}
                    </div>
                    {isEditing ? (
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="date"
                          value={validadeTie}
                          onChange={(e) => setValidadeTie(e.target.value)}
                          className="w-full pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-mono font-medium text-slate-800">
                        {validadeTie ? validadeTie.split('-').reverse().join('/') : 'Não informada'}
                      </p>
                    )}
                    <span className="text-[10px] text-slate-400 block">Capitania dos Portos</span>
                  </div>
                </div>
              </div>

              {/* Anexos de Arquivos Oficiais */}
              <div className="space-y-3 pt-1">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Arquivos Oficiais Anexados
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Arquivo TIE */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">Documento da Marinha (TIE)</span>
                      {documentoUrl && (
                        <span className="text-[10px] font-medium text-slate-600 bg-slate-200 px-2 py-0.5 rounded">
                          Anexado
                        </span>
                      )}
                    </div>

                    {documentoUrl ? (
                      <div className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-lg">
                        <div className="flex items-center gap-2 overflow-hidden">
                          <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                          <span className="text-xs text-slate-800 truncate block">TIE_Documento.pdf</span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          <a
                            href={documentoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-medium transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Visualizar</span>
                          </a>
                          {isEditing && (
                            <button
                              type="button"
                              onClick={() => setDocumentoUrl('')}
                              className="p-1 hover:bg-slate-100 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                              title="Remover documento"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : isEditing ? (
                      <div className="relative border border-dashed border-slate-300 rounded-lg p-3 text-center bg-white hover:border-slate-400 transition-colors">
                        <input
                          type="file"
                          accept="application/pdf, image/png, image/jpeg"
                          onChange={(e) => handleDocumentUpload(e, 'documento')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                        {isUploadingDocumento ? (
                          <div className="flex items-center justify-center gap-2 text-xs text-slate-600 py-1">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Enviando documento...</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-600">
                            <Upload className="w-3.5 h-3.5 text-slate-400" />
                            <span>Clique para anexar o TIE</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">Nenhum documento anexado.</p>
                    )}
                  </div>

                  {/* Arquivo Seguro */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">Apólice de Seguro</span>
                      {seguroUrl && (
                        <span className="text-[10px] font-medium text-slate-600 bg-slate-200 px-2 py-0.5 rounded">
                          Anexado
                        </span>
                      )}
                    </div>

                    {seguroUrl ? (
                      <div className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-lg">
                        <div className="flex items-center gap-2 overflow-hidden">
                          <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                          <span className="text-xs text-slate-800 truncate block">Apolice_Seguro.pdf</span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          <a
                            href={seguroUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-medium transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Visualizar</span>
                          </a>
                          {isEditing && (
                            <button
                              type="button"
                              onClick={() => setSeguroUrl('')}
                              className="p-1 hover:bg-slate-100 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                              title="Remover seguro"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : isEditing ? (
                      <div className="relative border border-dashed border-slate-300 rounded-lg p-3 text-center bg-white hover:border-slate-400 transition-colors">
                        <input
                          type="file"
                          accept="application/pdf, image/png, image/jpeg"
                          onChange={(e) => handleDocumentUpload(e, 'seguro')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                        {isUploadingSeguro ? (
                          <div className="flex items-center justify-center gap-2 text-xs text-slate-600 py-1">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Enviando apólice...</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-600">
                            <Upload className="w-3.5 h-3.5 text-slate-400" />
                            <span>Clique para anexar a apólice</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">Nenhuma apólice anexada.</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Galeria de Fotos */}
              <div className="space-y-3 pt-1">
                <div className="border-b border-slate-100 pb-2 flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Galeria de Fotos
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Clique sobre qualquer foto para ampliá-la
                    </p>
                  </div>
                  <span className="text-xs text-slate-500">
                    {fotos.length} {fotos.length === 1 ? 'foto' : 'fotos'}
                  </span>
                </div>

                {isEditing && (
                  <div className="relative border border-dashed border-slate-300 rounded-xl p-4 text-center bg-slate-50 hover:bg-slate-100/50 transition-colors">
                    <input 
                      type="file" 
                      multiple
                      accept="image/png, image/jpeg, image/jpg, image/webp" 
                      onChange={handleImageUpload}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                    {isUploadingImage ? (
                      <div className="flex items-center justify-center gap-2 py-2 text-xs text-slate-600">
                        <RefreshCw className="w-4 h-4 animate-spin text-slate-700" />
                        <span>Enviando fotos...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center py-1">
                        <Upload className="w-4 h-4 text-slate-400 mb-1" />
                        <span className="text-xs font-medium text-slate-700">Clique ou arraste fotos para adicionar à galeria</span>
                        <span className="text-[10px] text-slate-400">PNG, JPG ou WebP (até 8MB)</span>
                      </div>
                    )}
                  </div>
                )}

                {fotos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 pt-1">
                    {fotos.map((url, idx) => (
                      <div 
                        key={`${url}-${idx}`} 
                        className="relative group rounded-lg overflow-hidden border border-slate-200 aspect-4/3 bg-slate-100 cursor-pointer"
                        onClick={() => setSelectedPhotoPreview(url)}
                      >
                        <img src={url} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                        
                        {idx === 0 && (
                          <span className="absolute top-1 left-1 text-[9px] font-semibold bg-slate-900/80 text-white px-1.5 py-0.2 rounded z-10">
                            Capa
                          </span>
                        )}

                        {isEditing && (
                          <div 
                            onClick={(e) => e.stopPropagation()}
                            className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5"
                          >
                            {idx !== 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const reordered = [url, ...fotos.filter((_, i) => i !== idx)];
                                  setFotos(reordered);
                                  setImagemUrl(url);
                                }}
                                className="px-1.5 py-0.5 bg-white text-slate-800 rounded text-[10px] font-medium hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                Capa
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const next = fotos.filter((_, i) => i !== idx);
                                setFotos(next);
                                setImagemUrl(next[0] || '');
                              }}
                              className="p-1 bg-slate-900/80 hover:bg-red-600 text-white rounded transition-colors cursor-pointer"
                              title="Remover foto"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center text-xs text-slate-400">
                    Nenhuma foto cadastrada na galeria deste veículo.
                  </div>
                )}
              </div>

            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 4: INTEGRAÇÕES & REGRAS DE OPERAÇÃO                         */}
          {/* ============================================================== */}
          {activeTab === 'regras' && (
            <div className="space-y-6 animate-in fade-in-50 duration-150">
              
              {/* WhatsApp Evolution API */}
              {showWhatsAppMapping && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-slate-700" />
                        Grupo do WhatsApp (Evolution API)
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Disparo automático de comunicados e confirmações da embarcação
                      </p>
                    </div>

                    {isEditing && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsManualInput(!isManualInput)}
                          className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
                        >
                          {isManualInput ? 'Escolher da Lista' : 'Inserir ID Manual'}
                        </button>
                        <button 
                          type="button" 
                          onClick={() => handleFetchGroups(true)}
                          disabled={isFetchingGroups}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 rounded-md text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${isFetchingGroups ? 'animate-spin' : ''}`} />
                          <span>Atualizar</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    isManualInput ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">ID JID do Grupo WhatsApp</label>
                        <input
                          type="text"
                          placeholder="Ex: 120363123456789012@g.us"
                          value={whatsappGroupId}
                          onChange={(e) => setWhatsappGroupId(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 font-mono text-slate-800"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Grupo Vinculado</label>
                        <select
                          value={whatsappGroupId}
                          onChange={(e) => setWhatsappGroupId(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800 cursor-pointer"
                        >
                          <option value="">-- Sem Grupo Associado --</option>
                          {whatsappGroupId && !availableGroups.some(g => (g.id || g.jid) === whatsappGroupId) && (
                            <option value={whatsappGroupId}>
                              [Grupo Atual: {whatsappGroupId}]
                            </option>
                          )}
                          {availableGroups.map((g: any, idx: number) => {
                            const gid = g.id || g.jid;
                            return (
                              <option key={gid ? `grp-${gid}-${idx}` : `grp-${idx}`} value={gid}>
                                {g.subject || g.name || gid}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )
                  ) : null}

                  {whatsappGroupId ? (
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200 text-slate-800">
                      <div className="flex items-center gap-2 overflow-hidden">
                        <MessageSquare className="w-4 h-4 text-slate-500 shrink-0" />
                        <div className="overflow-hidden">
                          <span className="font-semibold text-xs block truncate">
                            {findWhatsAppGroup(whatsappGroupId, availableGroups)?.subject || findWhatsAppGroup(whatsappGroupId, availableGroups)?.name || 'Grupo Vinculado'}
                          </span>
                          <span className="block text-[10px] text-slate-400 font-mono truncate">
                            ID: {whatsappGroupId}
                          </span>
                        </div>
                      </div>
                      {isEditing && (
                        <button
                          type="button"
                          onClick={() => setWhatsappGroupId('')}
                          className="text-xs text-slate-600 hover:text-red-600 px-2 py-0.5 rounded border border-slate-200 hover:border-red-200 transition-colors cursor-pointer shrink-0 ml-2"
                        >
                          Desvincular
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Nenhum grupo vinculado no momento.
                    </p>
                  )}
                </div>
              )}

              {/* Google Calendar */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                <div className="border-b border-slate-200 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-700" />
                    ID da Agenda no Google Calendar (Opcional)
                  </h4>
                </div>

                {isEditing ? (
                  <div>
                    <input
                      type="text"
                      placeholder="Ex: c_xxxxxxxxxx@group.calendar.google.com"
                      value={googleCalendarId}
                      onChange={(e) => setGoogleCalendarId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-slate-900 font-mono text-slate-800"
                    />
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Deixe vazio para usar a agenda padrão da frota.
                    </span>
                  </div>
                ) : (
                  <p className="text-xs font-mono text-slate-800">
                    {googleCalendarId || 'Agenda compartilhada padrão da frota'}
                  </p>
                )}
              </div>

              {/* Regras Operacionais */}
              <div className="space-y-3 pt-1">
                <div className="border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Regras de Operação e Reserva
                  </h4>
                </div>

                <BoatOperationRulesEditor
                  value={regrasOperacao}
                  onChange={(next) => {
                    if (isEditing) {
                      setHasEditedRules(true);
                      setRegrasOperacao(next);
                    }
                  }}
                  boatCode={numero ? getBoatCode({ nome, numero }) : nome || undefined}
                  compact={false}
                  disabled={!isEditing}
                />
              </div>

            </div>
          )}

          {/* ============================================================== */}
          {/* ABA 5: CHECKLIST & ACESSÓRIOS                                  */}
          {/* ============================================================== */}
          {activeTab === 'checklist' && (
            <div className="space-y-4 animate-in fade-in-50 duration-150">
              <BoatChecklistConfigEditor
                value={checklistConfig}
                onChange={(next) => {
                  if (isEditing) {
                    setChecklistConfig(next);
                  }
                }}
                isJetSki={tipo === 'jet'}
                disabled={!isEditing}
              />
            </div>
          )}

          {/* Action Buttons (Sticky Footer Limpo) */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 shrink-0">
            <div>
              {editingBoat && onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(editingBoat.id, editingBoat.nome)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-500 hover:text-red-600 hover:bg-red-50 border border-slate-200 rounded-xl transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir Embarcação</span>
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2.5 w-full sm:w-auto justify-end">
              {!isEditing ? (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 sm:flex-initial sm:w-28 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer text-center"
                  >
                    Fechar
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="flex-1 sm:flex-initial sm:w-44 inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-1.5" />
                    <span>Editar Informações</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingBoat) {
                        resetFormToBoat(editingBoat);
                        setIsEditing(false);
                      } else {
                        onClose();
                      }
                    }}
                    className="flex-1 sm:flex-initial sm:w-32 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer text-center"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 sm:flex-initial sm:w-44 inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        <span>Salvando...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5 mr-1.5" />
                        <span>Salvar Alterações</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

        </form>
      </div>
    </div>
  );
}
