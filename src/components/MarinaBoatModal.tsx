import React, { useState, useEffect, useRef } from 'react';
import { 
  X, Ship, Anchor, Gauge, Trash2, Upload, Phone, 
  Image as ImageIcon, Lock, Calendar, FileText, Check, Shield, 
  UserPlus, Users, Clock, ShieldAlert, AlertCircle, AlertTriangle, MapPin, Flame,
  Building2, ClipboardList
} from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  Button, Input, Label, Textarea, Badge, Combobox, toast, useConfirm,
  type ComboboxOption
} from '@/components/ui';
import { Embarcacao, Cliente } from '../types';
import { boatDB, getLastRemoteSavePromise, syncWithRemote } from '../db';
import { isInternalMexicano } from '../utils/constants';
import BoatChecklistConfigEditor from './shared/BoatChecklistConfigEditor';
import { useChecklistGlobalConfig } from '../hooks/useChecklistGlobalConfig';
import {
  BoatChecklistConfig,
  getBoatChecklistEditorValue,
} from '../utils/checklistConfig';
import { getDaysUntilDate } from '../utils/insuranceAlerts';
import defaultJetImg from '../assets/images/jet.webp';
import defaultLanchaImg from '../assets/images/lancha.webp';

interface MarinaBoatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave?: (savedBoat: Embarcacao) => void;
  onDelete?: (id: string, name: string) => void;
  editingBoat?: Embarcacao | null;
  clients?: Cliente[];
  isReadOnly?: boolean;
}

export default function MarinaBoatModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  editingBoat = null,
  clients = [],
  isReadOnly = false
}: MarinaBoatModalProps) {
  // Identificação principal
  const [nome, setNome] = useState('');
  const [numero, setNumero] = useState('');
  const [tipo, setTipo] = useState<'lancha' | 'jet'>('lancha');
  const [modelo, setModelo] = useState('');
  const [fabricante, setFabricante] = useState('');
  const [ano, setAno] = useState<number>(new Date().getFullYear());

  // Documentação Náutica & Marinha
  const [inscricao, setInscricao] = useState('');
  const [validadeDocumento, setValidadeDocumento] = useState('');
  const [validadeSeguro, setValidadeSeguro] = useState('');
  const [validadeExtintor, setValidadeExtintor] = useState('');

  // Proprietários / Clientes Vinculados (Múltiplos)
  const [selectedDonoIds, setSelectedDonoIds] = useState<string[]>([]);
  const [clientToAddId, setClientToAddId] = useState<string>('');
  const [clientSourceFilter, setClientSourceFilter] = useState<'marina' | 'vale' | 'todos'>('marina');
  const { confirm, ConfirmDialogElement } = useConfirm();

  // Foto & Mídia
  const [imagemUrl, setImagemUrl] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Especificações Técnicas & Localização
  const [horasMotor, setHorasMotor] = useState<number | ''>('');
  const [potencia, setPotencia] = useState('');
  const [tamanho, setTamanho] = useState('');
  const [capacidadePassageiros, setCapacidadePassageiros] = useState<number | ''>('');
  const [vaga, setVaga] = useState('');
  const [chassi, setChassi] = useState('');

  // Observações
  const [observacoes, setObservacoes] = useState('');
  
  // Feedback e Loading
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Abas e Configuração de Checklist
  const { config: globalChecklistConfig } = useChecklistGlobalConfig();
  const [activeTab, setActiveTab] = useState<'dados' | 'checklist'>('dados');
  const [checklistConfig, setChecklistConfig] = useState<BoatChecklistConfig>(() =>
    getBoatChecklistEditorValue(null, false, globalChecklistConfig)
  );

  // Determina se a embarcação é da Vale Administradora (somente leitura para o Gerente da Marina)
  const isValeOnly = isReadOnly || Boolean(editingBoat && (() => {
    const emp = editingBoat.empresas && editingBoat.empresas.length > 0 ? editingBoat.empresas : ['VALE'];
    return emp.includes('VALE') && !emp.includes('MARINA');
  })());

  const initializedSessionRef = useRef<string | null>(null);
  const clientsRef = useRef<Cliente[]>(clients);
  clientsRef.current = clients;

  useEffect(() => {
    if (!isOpen) {
      initializedSessionRef.current = null;
      return;
    }

    const sessionKey = editingBoat?.id ? `edit:${editingBoat.id}` : 'new';
    if (initializedSessionRef.current === sessionKey) {
      return;
    }
    initializedSessionRef.current = sessionKey;

    setErrorMessage(null);
    setActiveTab('dados');
    setClientToAddId('');
    setClientSourceFilter('marina');

    if (editingBoat) {
      setNome(editingBoat.nome || '');
      setNumero(editingBoat.numero || '');
      setTipo(editingBoat.tipo || 'lancha');
      setModelo(editingBoat.modelo || '');
      setFabricante(editingBoat.fabricante || '');
      setAno(editingBoat.ano || new Date().getFullYear());

      // Documentação
      setInscricao(editingBoat.inscricao || '');
      setValidadeDocumento(editingBoat.validadeDocumento || editingBoat.validadeTie || (editingBoat.acessorios as any)?.validadeDocumento || (editingBoat.acessorios as any)?.validadeTie || '');
      setValidadeSeguro(editingBoat.validadeSeguro || (editingBoat.acessorios as any)?.validadeSeguro || '');
      setValidadeExtintor(editingBoat.validadeExtintor || (editingBoat.acessorios as any)?.validadeExtintor || '');

      // Especificações
      setHorasMotor(editingBoat.horasMotor !== undefined ? editingBoat.horasMotor : (editingBoat.horimetroActual || ''));
      setPotencia(editingBoat.potencia || '');
      setTamanho(editingBoat.tamanho ? String(editingBoat.tamanho) : (editingBoat.comprimento ? String(editingBoat.comprimento) : ''));
      setCapacidadePassageiros(editingBoat.capacidadePassageiros || '');
      setVaga(editingBoat.vaga || '');
      setChassi(editingBoat.chassi || '');

      // Imagem & Observações
      setImagemUrl(editingBoat.imagemUrl || '');
      setObservacoes(editingBoat.observacoes || '');

      // Identificar todos os proprietários vinculados (desconsiderando a entidade interna El Mexicano)
      const initialDonos: string[] = [];
      if (Array.isArray(editingBoat.donos) && editingBoat.donos.length > 0) {
        editingBoat.donos.forEach(id => {
          if (!initialDonos.includes(id) && !isInternalMexicano(id)) initialDonos.push(id);
        });
      }

      // Também buscar clientes vinculados diretamente
      clientsRef.current.forEach(c => {
        if (isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
        const isLinked = 
          c.embarcacaoId === editingBoat.id ||
          (Array.isArray(c.embarcacoes) && c.embarcacoes.some(eb => eb.embarcacaoId === editingBoat.id));
        if (isLinked && !initialDonos.includes(c.id)) {
          initialDonos.push(c.id);
        }
      });

      setSelectedDonoIds(initialDonos);
      setChecklistConfig(
        getBoatChecklistEditorValue(
          editingBoat,
          (editingBoat.tipo || 'lancha') === 'jet',
          globalChecklistConfig
        )
      );
    } else {
      // Criar nova embarcação da Marina
      setNome('');
      setNumero('');
      setTipo('lancha');
      setModelo('');
      setFabricante('');
      setAno(new Date().getFullYear());
      setInscricao('');
      setValidadeDocumento('');
      setValidadeSeguro('');
      setValidadeExtintor('');
      setHorasMotor(0);
      setPotencia('');
      setTamanho('');
      setCapacidadePassageiros('');
      setVaga('');
      setChassi('');
      setSelectedDonoIds([]);
      setImagemUrl('');
      setObservacoes('');
      setChecklistConfig(getBoatChecklistEditorValue(null, false, globalChecklistConfig));
    }
  }, [isOpen, editingBoat]);

  if (!isOpen) return null;

  // Upload Real de Imagem
  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage(`O arquivo "${file.name}" ultrapassa o limite de 10MB.`);
      return;
    }

    setIsUploadingImage(true);
    setErrorMessage(null);

    try {
      const formData = new FormData();
      formData.append('image', file);

      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/upload/boat-image', {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: formData
      });

      const data = await res.json();
      if (res.ok && data.success && data.imageUrl) {
        setImagemUrl(data.imageUrl);
      } else {
        setErrorMessage(data.message || 'Falha ao enviar imagem da embarcação.');
      }
    } catch (err: any) {
      setErrorMessage('Erro de conexão ao enviar imagem.');
    } finally {
      setIsUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddClient = (clientId: string) => {
    if (!clientId) return;
    if (!selectedDonoIds.includes(clientId)) {
      setSelectedDonoIds(prev => [...prev, clientId]);
    }
    setClientToAddId('');
  };

  const handleRemoveClient = (clientId: string) => {
    setSelectedDonoIds(prev => prev.filter(id => id !== clientId));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isValeOnly) return;

    if (!nome.trim()) {
      setErrorMessage('Por favor, informe o nome da embarcação.');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      // Se o usuário selecionou um cliente no dropdown mas não clicou no botão "Vincular", incluir automaticamente
      let finalDonos = [...selectedDonoIds];
      if (clientToAddId && !finalDonos.includes(clientToAddId)) {
        finalDonos.push(clientToAddId);
      }

      const payload: Partial<Embarcacao> = {
        ...(editingBoat || {}),
        nome: nome.trim(),
        numero: numero.trim() || undefined,
        tipo,
        modelo: modelo.trim(),
        fabricante: fabricante.trim(),
        ano: Number(ano) || new Date().getFullYear(),
        inscricao: inscricao.trim(),
        validadeDocumento: validadeDocumento || undefined,
        validadeSeguro: validadeSeguro || undefined,
        validadeExtintor: validadeExtintor || undefined,
        validadeTie: validadeDocumento || undefined,
        horasMotor: horasMotor === '' ? 0 : Number(horasMotor),
        potencia: potencia.trim(),
        tamanho: tamanho.trim(),
        capacidadePassageiros: capacidadePassageiros === '' ? undefined : Number(capacidadePassageiros),
        vaga: vaga.trim(),
        chassi: chassi.trim(),
        imagemUrl: imagemUrl.trim() || undefined,
        observacoes: observacoes.trim() || undefined,
        empresas: ['MARINA'], // Garantido: pertence à frota da Marina Club
        donos: finalDonos,
        acessorios: (() => {
          const baseAcc = { ...(editingBoat?.acessorios || {}) };
          if (checklistConfig.mode === 'custom') {
            const accIds = new Set(checklistConfig.acessorios.map((a) => a.id));
            return {
              ...baseAcc,
              tenda: accIds.has('tenda'),
              mesa: accIds.has('mesa'),
              bancosCadeiras: accIds.has('cadeiras'),
              churrasqueira: accIds.has('churrasqueira'),
              som: accIds.has('som') || baseAcc.som,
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
            checklistConfig: {
              mode: 'global' as const,
              configured: false,
              itensSeguranca: [],
              acessorios: [],
            },
          };
        })(),
      };

      let saved: Embarcacao;
      if (editingBoat?.id) {
        payload.id = editingBoat.id;
        saved = boatDB.update(editingBoat.id, payload) as Embarcacao;
      } else {
        saved = boatDB.create(payload as any);
      }

      const remoteRes = await getLastRemoteSavePromise();
      if (!remoteRes.ok) {
        await syncWithRemote(true).catch(() => {});
        setErrorMessage(remoteRes.error || 'Erro ao salvar embarcação no servidor.');
        return;
      }

      if (onSave) onSave(saved);
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Erro ao salvar embarcação.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingBoat?.id) return;
    if (isValeOnly) {
      toast.error('Embarcações da Vale Administradora não podem ser excluídas pelo Gerente da Marina.');
      return;
    }

    const ok = await confirm({
      title: 'Excluir Embarcação',
      description: `Tem certeza que deseja excluir "${editingBoat.nome}" da frota da Marina Club?`,
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });

    if (ok) {
      try {
        boatDB.delete(editingBoat.id);
        if (onDelete) onDelete(editingBoat.id, editingBoat.nome);
        onClose();
      } catch (err: any) {
        setErrorMessage(err.message || 'Erro ao excluir embarcação.');
      }
    }
  };

  const previewImage = imagemUrl.trim() || (tipo === 'jet' ? defaultJetImg : defaultLanchaImg);

  // Classificação dos clientes entre Marina e Vale
  const isClientMarina = (c: Cliente): boolean => {
    if (Array.isArray(c.empresas) && c.empresas.length > 0) {
      return c.empresas.includes('MARINA');
    }
    return false;
  };

  const isClientVale = (c: Cliente): boolean => {
    if (Array.isArray(c.empresas) && c.empresas.length > 0) {
      return c.empresas.includes('VALE');
    }
    return true; // Padrão histórico
  };

  // Clientes disponíveis desconsiderando clientes já vinculados e a entidade El Mexicano
  const allEligibleClients = (clients || []).filter(c => 
    !selectedDonoIds.includes(c.id) &&
    !isInternalMexicano(c.id) &&
    !isInternalMexicano(c.nome)
  );

  const marinaEligibleClients = allEligibleClients.filter(c => isClientMarina(c));
  const valeEligibleClients = allEligibleClients.filter(c => isClientVale(c));

  // Clientes filtrados de acordo com a opção escolhida pelo usuário (Marina vs Vale vs Todos)
  const displayedClientsToAdd = (() => {
    let list: Cliente[] = [];
    if (clientSourceFilter === 'marina') {
      list = marinaEligibleClients;
    } else if (clientSourceFilter === 'vale') {
      list = valeEligibleClients;
    } else {
      list = allEligibleClients;
    }
    return list.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  })();

  const clientOptionsToAdd: ComboboxOption[] = displayedClientsToAdd.map((c) => {
    const isMarina = isClientMarina(c);
    const isVale = isClientVale(c);
    return {
      value: c.id,
      label: c.nome,
      sublabel: [
        c.telefone || undefined,
        isMarina && isVale ? 'Marina & Vale' : isMarina ? 'Marina Club' : 'Vale Administradora',
      ].filter(Boolean).join(' • '),
      keywords: [c.nome, c.telefone, c.cpf].filter(Boolean).join(' '),
      badge: (
        <Badge
          variant="outline"
          className={`text-[9px] px-1.5 py-0 uppercase ${
            isMarina
              ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300'
              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
          }`}
        >
          {isMarina && isVale ? 'Marina & Vale' : isMarina ? 'Marina' : 'Vale'}
        </Badge>
      ),
    };
  });

  // Badge visual de status da validade
  const getValidityBadge = (dateStr?: string) => {
    if (!dateStr) return null;
    const diffDays = getDaysUntilDate(dateStr);
    if (diffDays === null) return null;

    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-200 dark:text-rose-300 dark:bg-rose-500/15 dark:border-rose-500/30 px-2 py-0.5 rounded-md">
          <AlertCircle className="w-3 h-3" /> VENCIDO
        </span>
      );
    }
    if (diffDays === 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30 px-2 py-0.5 rounded-md">
          <Clock className="w-3 h-3" /> VENCE HOJE
        </span>
      );
    }
    if (diffDays <= 30) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30 px-2 py-0.5 rounded-md">
          <Clock className="w-3 h-3" /> VENCE EM {diffDays}d
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-500/30 px-2 py-0.5 rounded-md">
        <Check className="w-3 h-3" /> EM DIA
      </span>
    );
  };

  return (
    <>
    {ConfirmDialogElement}
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="w-[calc(100%-1.5rem)] max-w-4xl max-h-[94vh] flex flex-col gap-0 p-0 overflow-hidden bg-card border-border text-foreground"
      >
        
        {/* ─── HEADER EXECUTIVO ─── */}
        <DialogHeader className="px-6 py-4 sm:py-5 border-b border-border flex flex-row items-center justify-between gap-3 bg-muted/40 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-xs shrink-0 ${
              isValeOnly 
                ? 'bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' 
                : 'bg-primary text-primary-foreground'
            }`}>
              {tipo === 'jet' ? <Gauge className="w-5 h-5" /> : <Ship className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <DialogTitle className="text-lg font-bold text-foreground tracking-tight">
                  {editingBoat 
                    ? (isValeOnly ? `Ficha Técnica: ${editingBoat.nome}` : `Editar Embarcação: ${editingBoat.nome}`)
                    : 'Cadastrar Nova Embarcação na Marina'
                  }
                </DialogTitle>
                <Badge
                  variant="outline"
                  className={`text-[10px] font-extrabold uppercase tracking-wide ${
                    isValeOnly 
                      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      : 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
                  }`}
                >
                  {isValeOnly ? 'Vale Administradora (Consulta)' : 'Frota Marina Club'}
                </Badge>
              </div>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5 font-medium">
                {isValeOnly 
                  ? 'Embarcação da frota compartilhada Vale Administradora com apoio operacional na Marina.'
                  : 'Cadastro e gestão de dados cadastrais, documentação e clientes vinculados.'}
              </DialogDescription>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Fechar formulário"
            title="Fechar formulário"
          >
            <X className="w-5 h-5" />
          </Button>
        </DialogHeader>

        {/* Alerta de Modo Consulta para Vale Administradora */}
        {isValeOnly && (
          <div className="px-6 py-3 bg-amber-50/90 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Modo de Consulta Operacional:</strong> Os dados técnicos e cotas societárias desta embarcação pertencem à Vale Administradora e estão disponíveis apenas para consulta.
            </span>
          </div>
        )}

        {/* Abas do Formulário */}
        <div className="px-6 border-b border-border bg-card shrink-0 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('dados')}
            className={`py-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'dados'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Ship className="w-3.5 h-3.5" />
            <span>1. Dados da Embarcação</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className={`py-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'checklist'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>2. Checklist & Acessórios</span>
            <span
              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                checklistConfig.mode === 'custom'
                  ? 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {checklistConfig.mode === 'custom' ? 'Personalizado' : 'Global'}
            </span>
          </button>
        </div>

        {/* ─── CORPO DO FORMULÁRIO (HIERARQUIA NATURAL E CORRETA) ─── */}
        <form onSubmit={handleSave} className="overflow-y-auto p-4 sm:p-6 space-y-5 subtle-scrollbar flex-1 bg-background/40">
          {errorMessage && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2.5 shadow-2xs animate-in slide-in-from-top-1">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span className="font-semibold">{errorMessage}</span>
            </div>
          )}

          {activeTab === 'checklist' ? (
            <BoatChecklistConfigEditor
              value={checklistConfig}
              onChange={(next) => {
                if (!isValeOnly) {
                  setChecklistConfig(next);
                }
              }}
              isJetSki={tipo === 'jet'}
              disabled={isValeOnly}
            />
          ) : (
          <>
          {/* ─── 1. IDENTIFICAÇÃO PRINCIPAL DA EMBARCAÇÃO ─── */}
          <div className="p-5 rounded-2xl bg-card border border-border space-y-4 shadow-xs">
            <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
              <Ship className="w-4 h-4 text-primary" />
              Identificação da Embarcação
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              {/* Tipo (Lancha / Jet) */}
              <div className="sm:col-span-4">
                <Label className="block text-xs font-bold text-foreground mb-1.5">Tipo de Veículo</Label>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    disabled={isValeOnly}
                    variant={tipo === 'lancha' ? 'default' : 'outline'}
                    onClick={() => setTipo('lancha')}
                    className="h-10"
                  >
                    <Ship className="w-4 h-4" />
                    <span>Lancha</span>
                  </Button>

                  <Button
                    type="button"
                    disabled={isValeOnly}
                    variant={tipo === 'jet' ? 'default' : 'outline'}
                    onClick={() => setTipo('jet')}
                    className="h-10"
                  >
                    <Gauge className="w-4 h-4" />
                    <span>Jet Ski</span>
                  </Button>
                </div>
              </div>

              {/* Nome da Embarcação */}
              <div className="sm:col-span-6">
                <Label className="block text-xs font-bold text-foreground mb-1.5">
                  Nome da Embarcação <span className="text-primary font-bold">*</span>
                </Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  required
                  value={nome}
                  onChange={e => setNome(e.target.value)}
                  placeholder="Ex: Lancha Blue Marlin, El Mexicano 99"
                  className="h-10 text-xs font-bold"
                />
              </div>

              {/* Código / Número */}
              <div className="sm:col-span-2">
                <Label className="block text-xs font-bold text-foreground mb-1.5">Código / N°</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={numero}
                  onChange={e => setNumero(e.target.value)}
                  placeholder="Ex: M99, 05"
                  className="h-10 text-xs font-bold uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
              {/* Modelo */}
              <div className="sm:col-span-2">
                <Label className="block text-xs font-bold text-foreground mb-1.5">Modelo</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={modelo}
                  onChange={e => setModelo(e.target.value)}
                  placeholder="Ex: Focker 290 Gran Turismo, Sea Doo Wake 170"
                  className="h-10 text-xs font-semibold"
                />
              </div>

              {/* Fabricante / Estaleiro */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Fabricante / Estaleiro</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={fabricante}
                  onChange={e => setFabricante(e.target.value)}
                  placeholder="Ex: Fibrafort, BRP, Real"
                  className="h-10 text-xs font-semibold"
                />
              </div>

              {/* Ano */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Ano Fabricação</Label>
                <Input
                  type="number"
                  disabled={isValeOnly}
                  value={ano}
                  onChange={e => setAno(Number(e.target.value))}
                  className="h-10 text-xs font-bold"
                />
              </div>
            </div>
          </div>

          {/* ─── 2. FOTO DA EMBARCAÇÃO COM UPLOAD REAL ─── */}
          <div className="p-5 rounded-2xl bg-card border border-border space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-primary" />
                Foto da Embarcação
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">Upload de imagem JPG, PNG ou WEBP</span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5">
              {/* Prévia da Foto */}
              <div className="w-36 h-28 rounded-2xl border-2 border-border overflow-hidden bg-muted shrink-0 relative group shadow-xs">
                <img
                  src={previewImage}
                  alt="Prévia da Embarcação"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = tipo === 'jet' ? defaultJetImg : defaultLanchaImg;
                  }}
                />

                {imagemUrl && !isValeOnly && (
                  <button
                    type="button"
                    onClick={() => setImagemUrl('')}
                    className="absolute top-1.5 right-1.5 p-1 bg-rose-600 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shadow-xs"
                    title="Remover foto"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Botão de Upload e URL */}
              <div className="flex-1 w-full space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    disabled={isValeOnly || isUploadingImage}
                    onChange={handleImageFileChange}
                    className="hidden"
                  />

                  {!isValeOnly && (
                    <Button
                      type="button"
                      disabled={isUploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="h-10"
                    >
                      <Upload className={`w-4 h-4 ${isUploadingImage ? 'animate-bounce' : ''}`} />
                      <span>{isUploadingImage ? 'Enviando imagem...' : 'Escolher Foto do Computador'}</span>
                    </Button>
                  )}

                  <span className="text-xs text-muted-foreground font-medium">ou informe uma URL externa:</span>
                </div>

                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={imagemUrl}
                  onChange={e => setImagemUrl(e.target.value)}
                  placeholder="https://exemplo.com/foto-embarcacao.jpg"
                  className="text-xs font-medium"
                />
              </div>
            </div>
          </div>

          {/* ─── 3. DOCUMENTAÇÃO NÁUTICA & MARINHA DO BRASIL ─── */}
          <div className="p-5 rounded-2xl bg-sky-50/40 dark:bg-sky-500/10 border border-sky-200/80 dark:border-sky-500/25 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                <Shield className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Regularidade & Documentação Náutica (Marinha do Brasil)
              </span>
              <Badge variant="outline" className="text-[11px] font-semibold bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                Capitania dos Portos
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* N° de Inscrição na Marinha */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">
                  N° Inscrição na Marinha (TIE / TIEP)
                </Label>
                <div className="relative">
                  <FileText className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    disabled={isValeOnly}
                    value={inscricao}
                    onChange={e => setInscricao(e.target.value)}
                    placeholder="Ex: 401M2023001234, 381-123456"
                    className="h-10 pl-9 text-xs font-bold"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground mt-1 block font-medium">Registro oficial da Capitania dos Portos.</span>
              </div>

              {/* Validade do Documento */}
              <div>
                <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                  <Label className="block text-xs font-bold text-foreground">
                    Validade do Documento (TIE)
                  </Label>
                  {getValidityBadge(validadeDocumento)}
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="date"
                    disabled={isValeOnly}
                    value={validadeDocumento}
                    onChange={e => setValidadeDocumento(e.target.value)}
                    className="h-10 pl-9 text-xs font-bold"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground mt-1 block font-medium">Data de expiração do documento TIE.</span>
              </div>

              {/* Validade do Seguro Náutico */}
              <div>
                <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                  <Label className="block text-xs font-bold text-foreground">
                    Validade do Seguro Náutico / DPEM
                  </Label>
                  {getValidityBadge(validadeSeguro)}
                </div>
                <div className="relative">
                  <ShieldAlert className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="date"
                    disabled={isValeOnly}
                    value={validadeSeguro}
                    onChange={e => setValidadeSeguro(e.target.value)}
                    className="h-10 pl-9 text-xs font-bold"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground mt-1 block font-medium">Vencimento da apólice de seguro contra terceiros.</span>
              </div>

              {/* Validade do Extintor */}
              <div>
                <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                  <Label className="block text-xs font-bold text-foreground">
                    Validade do Extintor
                  </Label>
                  {getValidityBadge(validadeExtintor)}
                </div>
                <div className="relative">
                  <Flame className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-orange-500 dark:text-orange-400 pointer-events-none" />
                  <Input
                    type="date"
                    disabled={isValeOnly}
                    value={validadeExtintor}
                    onChange={e => setValidadeExtintor(e.target.value)}
                    className="h-10 pl-9 text-xs font-bold"
                  />
                </div>
                <span className="text-[10px] text-muted-foreground mt-1 block font-medium">Vencimento da recarga do extintor.</span>
              </div>
            </div>
          </div>

          {/* ─── 4. PROPRIETÁRIOS & CLIENTES VINCULADOS ─── */}
          <div className="p-5 rounded-2xl bg-card border border-border space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                Proprietários & Clientes Responsáveis
              </span>
              <Badge variant="outline" className="text-[11px] font-bold bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30">
                {selectedDonoIds.length} {selectedDonoIds.length === 1 ? 'vinculado' : 'vinculados'}
              </Badge>
            </div>

            {/* Lista dos clientes vinculados */}
            {selectedDonoIds.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {selectedDonoIds.map(donoId => {
                  const clientObj = clients.find(c => c.id === donoId);
                  const nomeCliente = clientObj ? clientObj.nome : `Cliente ID ${donoId}`;
                  const telCliente = clientObj?.telefone;
                  const isMarina = clientObj ? isClientMarina(clientObj) : false;
                  const isVale = clientObj ? isClientVale(clientObj) : false;

                  return (
                    <div 
                      key={donoId}
                      className="p-3 rounded-xl bg-muted/40 border border-border flex items-center justify-between gap-2.5 text-xs shadow-2xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                          isMarina
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                        }`}>
                          {isMarina ? <Anchor className="w-4 h-4" /> : <Ship className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-foreground truncate">{nomeCliente}</span>
                            <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                              isMarina 
                                ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30' 
                                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                            }`}>
                              {isMarina && isVale ? 'Marina & Vale' : isMarina ? 'Marina Club' : 'Vale Náutica'}
                            </span>
                          </div>
                          {telCliente && (
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1 font-medium mt-0.5">
                              <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> {telCliente}
                            </span>
                          )}
                        </div>
                      </div>

                      {!isValeOnly && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleRemoveClient(donoId)}
                          className="hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                          title="Remover vínculo"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-muted/40 border border-dashed border-border text-center text-xs text-muted-foreground font-medium">
                Nenhum proprietário ou cliente vinculado a esta embarcação ainda.
              </div>
            )}

            {/* Adicionar novo cliente à embarcação com 2 opções de origem */}
            {!isValeOnly && (
              <div className="pt-3 border-t border-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-primary" />
                    Opções para vincular cliente:
                  </span>

                  {/* ─── 2 OPÇÕES CLARAS DE SELEÇÃO: CLIENTE DA MARINA vs CLIENTE DA VALE ─── */}
                  <div className="inline-flex flex-wrap rounded-xl bg-muted p-1 border border-border">
                    <Button
                      type="button"
                      size="xs"
                      variant={clientSourceFilter === 'marina' ? 'default' : 'ghost'}
                      onClick={() => { setClientSourceFilter('marina'); setClientToAddId(''); }}
                    >
                      <Anchor className="w-3.5 h-3.5" />
                      <span>Clientes da Marina ({marinaEligibleClients.length})</span>
                    </Button>

                    <Button
                      type="button"
                      size="xs"
                      variant={clientSourceFilter === 'vale' ? 'default' : 'ghost'}
                      onClick={() => { setClientSourceFilter('vale'); setClientToAddId(''); }}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Clientes da Vale ({valeEligibleClients.length})</span>
                    </Button>

                    <Button
                      type="button"
                      size="xs"
                      variant={clientSourceFilter === 'todos' ? 'secondary' : 'ghost'}
                      onClick={() => { setClientSourceFilter('todos'); setClientToAddId(''); }}
                      className={clientSourceFilter === 'todos' ? 'bg-card text-foreground shadow-xs' : ''}
                    >
                      <span>Todos ({allEligibleClients.length})</span>
                    </Button>
                  </div>
                </div>

                {/* Mensagem explicativa */}
                <div className="px-3.5 py-2 rounded-xl bg-muted/40 border border-border text-[11px] text-muted-foreground flex items-center gap-2">
                  {clientSourceFilter === 'marina' && (
                    <>
                      <Anchor className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span><strong className="text-foreground">Clientes da Marina Club:</strong> Clientes cadastrados diretamente na Marina para guarda ou uso de vaga.</span>
                    </>
                  )}
                  {clientSourceFilter === 'vale' && (
                    <>
                      <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span><strong className="text-foreground">Clientes da Vale Administradora:</strong> Cotistas da Vale que possuem embarcação própria guardada na Marina.</span>
                    </>
                  )}
                  {clientSourceFilter === 'todos' && (
                    <>
                      <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span>Exibindo todos os clientes disponíveis na base (Marina Club e Vale Administradora).</span>
                    </>
                  )}
                </div>

                {/* Combobox de Clientes + Botão Vincular */}
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row items-stretch gap-2">
                    <div className="flex-1 min-w-0">
                      <Combobox
                        options={clientOptionsToAdd}
                        value={clientToAddId}
                        onValueChange={setClientToAddId}
                        placeholder={
                          displayedClientsToAdd.length === 0
                            ? 'Nenhum cliente disponível nesta categoria'
                            : clientSourceFilter === 'marina'
                            ? 'Selecione um cliente da Marina...'
                            : clientSourceFilter === 'vale'
                            ? 'Selecione um cliente vinculado à Vale Administradora...'
                            : 'Selecione um cliente para vincular...'
                        }
                        searchPlaceholder="Buscar por nome, telefone ou CPF..."
                        emptyText="Nenhum cliente encontrado."
                        clearable
                        className="h-10"
                      />
                    </div>

                    <Button
                      type="button"
                      disabled={!clientToAddId}
                      onClick={() => handleAddClient(clientToAddId)}
                      className="h-10 px-5 shrink-0"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Vincular</span>
                    </Button>
                  </div>

                  {clientToAddId && (
                    <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-1.5 bg-sky-50/80 dark:bg-sky-500/15 rounded-lg border border-sky-200 dark:border-sky-500/30 text-xs text-sky-900 dark:text-sky-200 animate-in fade-in">
                      <span className="font-semibold">
                        Cliente selecionado: {clients.find(c => c.id === clientToAddId)?.nome}
                      </span>
                      <span className="text-[11px] text-sky-700 dark:text-sky-300">
                        Clique em <strong>Vincular</strong> ou salve a embarcação diretamente.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ─── 5. ESPECIFICAÇÕES TÉCNICAS & OPERAÇÃO ─── */}
          <div className="p-5 rounded-2xl bg-card border border-border space-y-4 shadow-xs">
            <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
              <Gauge className="w-4 h-4 text-primary" />
              Especificações Técnicas & Operação
            </span>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              {/* Horímetro */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Horímetro Atual</Label>
                <div className="relative">
                  <Gauge className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="number"
                    disabled={isValeOnly}
                    value={horasMotor}
                    onChange={e => setHorasMotor(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="0"
                    className="h-10 pl-9 text-xs font-bold"
                  />
                </div>
              </div>

              {/* Potência */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Potência do Motor</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={potencia}
                  onChange={e => setPotencia(e.target.value)}
                  placeholder="Ex: 300 HP, 170 HP"
                  className="h-10 text-xs font-semibold"
                />
              </div>

              {/* Comprimento / Pés */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Comprimento / Pés</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={tamanho}
                  onChange={e => setTamanho(e.target.value)}
                  placeholder="Ex: 29 pés, 24ft"
                  className="h-10 text-xs font-semibold"
                />
              </div>

              {/* Lotação */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Lotação (Passageiros)</Label>
                <Input
                  type="number"
                  disabled={isValeOnly}
                  value={capacidadePassageiros}
                  onChange={e => setCapacidadePassageiros(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Ex: 10"
                  className="h-10 text-xs font-semibold"
                />
              </div>

              {/* Vaga no Pátio */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">Vaga no Pátio / Cais</Label>
                <div className="relative">
                  <MapPin className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="text"
                    disabled={isValeOnly}
                    value={vaga}
                    onChange={e => setVaga(e.target.value)}
                    placeholder="Ex: Seca A-12, Box 04"
                    className="h-10 pl-9 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* N° do Chassi / Casco */}
              <div>
                <Label className="block text-xs font-bold text-foreground mb-1.5">N° Chassi / Casco (HIN)</Label>
                <Input
                  type="text"
                  disabled={isValeOnly}
                  value={chassi}
                  onChange={e => setChassi(e.target.value)}
                  placeholder="Ex: BR-FKB12345J323"
                  className="h-10 text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          {/* ─── 6. OBSERVAÇÕES INTERNAS ─── */}
          <div className="p-5 rounded-2xl bg-card border border-border space-y-2 shadow-xs">
            <Label className="block text-xs font-bold text-foreground">Observações Operacionais da Marina</Label>
            <Textarea
              rows={2}
              disabled={isValeOnly}
              value={observacoes}
              onChange={e => setObservacoes(e.target.value)}
              placeholder="Instruções de manobra, marinheiro particular autorizado, particularidades do motor..."
              className="text-xs resize-none font-medium min-h-[72px]"
            />
          </div>
          </>
          )}
        </form>

        {/* ─── FOOTER DO MODAL ─── */}
        <div className="px-6 py-4 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            {!isValeOnly && editingBoat && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleDelete}
                className="text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:text-rose-400 dark:hover:bg-rose-500/15"
              >
                <Trash2 className="w-4 h-4" />
                <span>Excluir Embarcação</span>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
            >
              {isValeOnly ? 'Fechar Consulta' : 'Cancelar'}
            </Button>

            {!isValeOnly && (
              <Button
                type="button"
                onClick={handleSave}
                isLoading={isSaving}
              >
                {!isSaving && <Check className="w-4 h-4 stroke-[3]" />}
                <span>{isSaving ? 'Salvando...' : 'Salvar Embarcação'}</span>
              </Button>
            )}
          </div>
        </div>

      </DialogContent>
    </Dialog>
    </>
  );
}
