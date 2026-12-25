import React, { useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Ship,
  User as UserIcon,
  Clock,
  Search,
  Layers,
  Eye,
  Download,
  Check,
  X,
  Share2,
  Shield,
  Plus,
  Loader2,
  Save,
  ArrowUpCircle,
  ArrowDownCircle,
  Sliders
} from 'lucide-react';
import { Cliente, Embarcacao, Reserva } from '../types';
import { getBoatCode, matchesBoatSearch } from '../utils/boatUtils';
import { generateAdminReportPDF } from '../utils/pdfGenerator';
import { ZoomableImage } from './ZoomableImage';
import { logAction } from '../db';
import { uploadPhotoToStorage } from '../utils/checklistStorage';
import ChecklistEquipmentSummary from './shared/ChecklistEquipmentSummary';
import ChecklistConfigPanel from './shared/ChecklistConfigPanel';
import { useChecklistGlobalConfig } from '../hooks/useChecklistGlobalConfig';
import { parseChecklistPhotosWithLabels } from '../utils/checklistConfig';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  KpiCard,
  Label,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast
} from './ui';

const CHECKLIST_ANGLES = [
  { id: 'painel', label: 'Painel', icon: Ship },
  { id: 'lateral_direita', label: 'Lateral Direita', icon: Camera },
  { id: 'lateral_esquerda', label: 'Lateral Esquerda', icon: Camera },
  { id: 'casco', label: 'Casco', icon: Layers },
  { id: 'superior', label: 'Superior', icon: ArrowUpCircle },
  { id: 'frontal_45_dir', label: '45° Frontal Direita', icon: Camera },
  { id: 'frontal_45_esq', label: '45° Frontal Esquerda', icon: Camera },
  { id: 'traseira_45_dir', label: '45° Traseira Direita', icon: Camera },
  { id: 'traseira_45_esq', label: '45° Traseira Esquerda', icon: Camera },
  { id: 'traseira_inf', label: 'Traseira Inferior', icon: ArrowDownCircle }
];

interface MarinaChecklistsViewProps {
  data: {
    reservations?: Reserva[];
    boats?: Embarcacao[];
    clients?: Cliente[];
  };
  operadorNome?: string;
  setData?: React.Dispatch<React.SetStateAction<any>>;
  reloadData?: () => void;
  isAdmin?: boolean;
}

export default function MarinaChecklistsView({
  data,
  operadorNome,
  setData,
  reloadData,
  isAdmin
}: MarinaChecklistsViewProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const date = new Date();
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [photoFilter, setPhotoFilter] = useState<'todos' | 'casco' | 'completos' | 'pendentes'>('todos');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Lightbox State
  const [lightbox, setLightbox] = useState<{
    photos: { url: string; title: string; time: string; operador: string; phase: string }[];
    currentIndex: number;
  } | null>(null);

  // Inspection Modal State
  const [inspectionReserva, setInspectionReserva] = useState<Reserva | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyShareLink = (id: string) => {
    const link = `${window.location.origin}/checklist/share/${id}`;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    toast.success('Link da vistoria copiado!');
    setTimeout(() => setCopiedLink(false), 3000);
  };

  // New Checklist Modal State
  const [isNewChecklistOpen, setIsNewChecklistOpen] = useState(false);
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [checklistMode, setChecklistMode] = useState<'descida' | 'chegada' | 'subida'>('descida');
  const [checklistFotos, setChecklistFotos] = useState<Record<string, string[]>>({});
  const [checklistObservacoes, setChecklistObservacoes] = useState('');
  const [uploadingAngle, setUploadingAngle] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const { config: globalChecklistConfig } = useChecklistGlobalConfig();
  const canConfigureChecklist =
    Boolean(isAdmin) ||
    ['admin', 'marina_gerente'].includes(
      (localStorage.getItem('admin_role') || '').toLowerCase()
    );

  const boatOptions = useMemo(
    () =>
      (data?.boats || []).map((b) => ({
        value: b.id,
        label: getBoatCode(b),
        sublabel: b.vaga ? `Vaga ${b.vaga}` : 'Sem vaga',
        keywords: `${b.nome || ''} ${b.modelo || ''} ${b.vaga || ''}`
      })),
    [data?.boats]
  );

  const parseFotosWithLabels = (fotosStr: any, extras?: any): { url: string; label: string }[] =>
    parseChecklistPhotosWithLabels(fotosStr, extras, globalChecklistConfig);

  const parseFotos = (fotosStr: any, fallbackStr?: any): string[] => {
    const primary = parseFotosWithLabels(fotosStr).map((f) => f.url);
    if (primary.length > 0 || !fallbackStr) return primary;
    return parseFotosWithLabels(fallbackStr).map((f) => f.url);
  };

  const getPhaseFotosDetailed = (r: Reserva, phase: string): { url: string; label: string }[] => {
    if (phase === 'descida') {
      const desc = parseFotosWithLabels(r.fotosChecklistDescida, (r as any).fotosExtrasDescida);
      if (desc.length > 0) return desc;
      return parseFotosWithLabels(r.fotosChecklistSaida, (r as any).fotosExtrasSaida);
    }
    if (phase === 'chegada') {
      return parseFotosWithLabels(r.fotosChecklistChegada, (r as any).fotosExtrasChegada);
    }
    return parseFotosWithLabels(r.fotosChecklistSubida, (r as any).fotosExtrasSubida);
  };

  const getEmbarcacao = (id: string) => data?.boats?.find((b) => b.id === id);
  const getCliente = (id: string) => data?.clients?.find((c) => c.id === id);

  const openLightboxForPhase = (phase: string, startIndex: number) => {
    if (!inspectionReserva) return;
    const allPhotos: any[] = [];
    ['descida', 'chegada', 'subida'].forEach((p) => {
      const pFotos = getPhaseFotosDetailed(inspectionReserva, p);
      const time =
        p === 'descida'
          ? inspectionReserva.horaDescida
          : p === 'chegada'
          ? inspectionReserva.horaChegada
          : inspectionReserva.horaSubida;
      const operador =
        p === 'descida'
          ? inspectionReserva.operadorDescida || inspectionReserva.operadorSaida || 'Desconhecido'
          : p === 'chegada'
          ? inspectionReserva.operadorChegada || 'Desconhecido'
          : inspectionReserva.operadorSubida || 'Desconhecido';
      pFotos.forEach((item) => {
        allPhotos.push({
          url: item.url,
          title: `Checklist de ${p.charAt(0).toUpperCase() + p.slice(1)} • ${item.label}`,
          time: time || '--:--',
          operador,
          phase: p
        });
      });
    });

    let absIndex = 0;
    let found = false;
    for (let i = 0; i < allPhotos.length; i++) {
      if (allPhotos[i].phase === phase) {
        if (startIndex === 0) {
          absIndex = i;
          found = true;
          break;
        } else {
          startIndex--;
        }
      }
    }

    setLightbox({
      photos: allPhotos,
      currentIndex: found ? absIndex : 0
    });
  };

  const handlePrevDay = () => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const displayDateStr = new Date(selectedDate + 'T12:00:00').toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  // Filtered Checklists
  const filteredChecklists = (data?.reservations || []).filter((r) => {
    if (r.status === 'cancelado') return false;

    const matchesDate = r.data === selectedDate;
    if (!matchesDate) return false;

    const boat = getEmbarcacao(r.embarcacaoId);
    const client = getCliente(r.clienteId);

    const term = searchTerm.toLowerCase();
    const matchesSearch =
      !term ||
      matchesBoatSearch(searchTerm, boat, client, r) ||
      client?.cpf?.includes(term) ||
      r.operadorDescida?.toLowerCase().includes(term) ||
      r.operadorSubida?.toLowerCase().includes(term);

    if (!matchesSearch) return false;

    const descidaFotos = parseFotos(r.fotosChecklistDescida, r.fotosChecklistSaida);
    const subidaFotos = parseFotos(r.fotosChecklistSubida);
    const totalFotos = descidaFotos.concat(subidaFotos);

    if (photoFilter === 'casco') {
      const hasCascoKey =
        typeof r.fotosChecklistDescida === 'object' &&
        r.fotosChecklistDescida !== null &&
        !Array.isArray(r.fotosChecklistDescida)
          ? Object.keys(r.fotosChecklistDescida).some((k) => k.toLowerCase().includes('casco'))
          : false;
      return hasCascoKey || totalFotos.some((url) => url.toLowerCase().includes('casco'));
    } else if (photoFilter === 'completos') {
      return descidaFotos.length >= 4 || subidaFotos.length >= 4;
    } else if (photoFilter === 'pendentes') {
      return totalFotos.length === 0;
    }

    return true;
  });

  // Calculate Metrics for KPI Cards
  const totalCount = filteredChecklists.length;
  const cascoCount = filteredChecklists.filter((r) => {
    const fotos = getPhaseFotosDetailed(r, 'descida').concat(getPhaseFotosDetailed(r, 'subida'));
    return fotos.some(
      (u) => u.url.toLowerCase().includes('casco') || u.label.toLowerCase().includes('casco')
    );
  }).length;
  const completosCount = filteredChecklists.filter(
    (r) =>
      parseFotos(r.fotosChecklistDescida, r.fotosChecklistSaida).length > 0 &&
      parseFotos(r.fotosChecklistSubida).length > 0
  ).length;
  const naAguaCount = filteredChecklists.filter((r) => r.horaDescida && !r.horaSubida).length;

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredChecklists.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredChecklists.map((r) => r.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>, angleId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingAngle(angleId);
    try {
      const uploadedUrl = await uploadPhotoToStorage(file);

      setChecklistFotos((prev) => ({
        ...prev,
        [angleId]: [...(prev[angleId] || []), uploadedUrl]
      }));
    } catch {
      toast.error('Erro ao enviar foto.');
    } finally {
      setUploadingAngle(null);
    }
  };

  const handleSaveAvulsoChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBoatId) {
      toast.warning('Selecione uma embarcação.');
      return;
    }

    setIsSubmitting(true);
    const allPhotoUrls = Object.values(checklistFotos).flat();
    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    const newReserva: Partial<Reserva> = {
      id: `chk_${Date.now()}`,
      data: selectedDate,
      embarcacaoId: selectedBoatId,
      clienteId: selectedClientId || getEmbarcacao(selectedBoatId)?.donos?.[0] || '',
      status: 'confirmado',
      ...(checklistMode === 'subida'
        ? { statusMarina: 'guardada' }
        : checklistMode === 'chegada'
        ? { statusMarina: 'chegada' }
        : {}),
      createdAt: new Date().toISOString()
    };

    if (checklistMode === 'descida') {
      newReserva.fotosChecklistDescida = allPhotoUrls;
      newReserva.observacoesChecklistDescida = checklistObservacoes;
      newReserva.operadorDescida = operadorNome || 'Operador';
    } else if (checklistMode === 'chegada') {
      newReserva.horaChegada = horaAtual;
      newReserva.fotosChecklistChegada = allPhotoUrls;
      newReserva.observacoesChecklistChegada = checklistObservacoes;
      newReserva.operadorChegada = operadorNome || 'Operador';
    } else {
      newReserva.horaSubida = horaAtual;
      newReserva.fotosChecklistSubida = allPhotoUrls;
      newReserva.observacoesChecklistSubida = checklistObservacoes;
      newReserva.operadorSubida = operadorNome || 'Operador';
    }

    try {
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('admin_token')}`
        },
        body: JSON.stringify({ type: 'reservations', action: 'upsert', data: newReserva })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || 'Erro ao salvar checklist.');
      }

      if (setData) {
        setData((prev: any) => ({
          ...prev,
          reservations: [...(prev.reservations || []), newReserva]
        }));
      }

      await logAction(`Checklist ${checklistMode}`, `Checklist salvo avulso.`, selectedBoatId, operadorNome);
      setIsNewChecklistOpen(false);
      toast.success('Checklist salvo com sucesso!');
    } catch {
      toast.error('Erro ao salvar checklist.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 font-sans relative pb-24">
      <Card className="bg-card rounded-2xl p-4 sm:p-6 border-border shadow-xs space-y-6">
        {/* Page Top Header */}
        <PageHeader
          title="Checklists & Vistorias"
          subtitle="Gerencie auditorias fotográficas nos 6 ângulos (incluindo o Casco) e relatórios de conservação."
          className="pb-4 border-b border-border"
          actions={
            <div className="flex items-center gap-2.5 flex-wrap">
              {canConfigureChecklist && (
                <Button
                  type="button"
                  size="sm"
                  variant={showConfigPanel ? 'default' : 'outline'}
                  onClick={() => setShowConfigPanel((v) => !v)}
                  className="gap-2"
                >
                  <Sliders className="w-4 h-4" />
                  <span>{showConfigPanel ? 'Voltar aos Checklists' : 'Configurar Checklist'}</span>
                </Button>
              )}

              {!showConfigPanel && (
                <>
                  {/* Date Navigator Pill */}
                  <div className="flex items-center bg-muted border border-border rounded-lg p-0.5 h-9">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={handlePrevDay}
                      aria-label="Dia anterior"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                    <span className="px-2.5 text-xs font-semibold text-foreground font-mono capitalize tabular-nums">
                      {displayDateStr}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={handleNextDay}
                      aria-label="Próximo dia"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const columns = ['Embarcação', 'Cliente', 'Operador (Subida/Descida)', 'Status', 'Fotos', 'Observações'];
                      const rows = filteredChecklists.map((r) => {
                        const boat = getEmbarcacao(r.embarcacaoId);
                        const client = getCliente(r.clienteId);
                        const boatName = boat ? `${boat.nome} (${getBoatCode(boat)})` : 'N/A';
                        const clientName = client ? client.nome : 'N/A';
                        const operador = `${r.operadorSubida || 'N/A'} / ${r.operadorDescida || 'N/A'}`;
                        const fotosDesc = parseFotos(r.fotosChecklistDescida).length;
                        const fotosSub = parseFotos(r.fotosChecklistSubida).length;
                        const totalFotos = fotosDesc + fotosSub;

                        return [
                          boatName,
                          clientName,
                          operador,
                          r.statusMarina || r.status,
                          totalFotos > 0 ? `${totalFotos} fotos (Sub: ${fotosSub}, Desc: ${fotosDesc})` : 'Nenhuma',
                          [r.observacoesChecklistDescida, r.observacoesChecklistSubida, r.observações].filter(Boolean).join(' | ') || '-'
                        ];
                      });

                      const metrics = [
                        { label: 'Total Checklists', value: String(totalCount) },
                        { label: 'Checklists Completos', value: String(completosCount) },
                        { label: 'Com Foto (Casco)', value: String(cascoCount) },
                        { label: 'Atualmente na Água', value: String(naAguaCount) }
                      ];

                      generateAdminReportPDF(
                        'VILA NÁUTICA - RELATÓRIO DE CHECKLISTS E INSPEÇÕES',
                        `Data Referência: ${displayDateStr}`,
                        columns,
                        rows,
                        metrics
                      );
                    }}
                    className="h-9 gap-2 print:hidden"
                  >
                    <Download className="w-4 h-4 text-muted-foreground" />
                    <span>Exportar</span>
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setSelectedBoatId('');
                      setSelectedClientId('');
                      setChecklistMode('descida');
                      setChecklistFotos({});
                      setChecklistObservacoes('');
                      setIsNewChecklistOpen(true);
                    }}
                    className="h-9 gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Novo Checklist</span>
                  </Button>
                </>
              )}
            </div>
          }
        />

        {showConfigPanel && canConfigureChecklist ? (
          <ChecklistConfigPanel boats={data?.boats || []} reloadData={reloadData} />
        ) : (
          <>
            {/* 4 Executive KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard
                label="Total Checklists"
                value={totalCount}
                icon={<Camera />}
                iconTone="mx"
                sublabel="Registros no dia selecionado"
              />
              <KpiCard
                label="Fotos de Casco"
                value={cascoCount}
                icon={<Layers />}
                iconTone="info"
                sublabel="Vistorias com ângulo inferior"
              />
              <KpiCard
                label="Completos (Entrada/Saída)"
                value={completosCount}
                icon={<CheckCircle2 />}
                iconTone="success"
                sublabel="Descida e subida registradas"
              />
              <KpiCard
                label="Embarcações na Água"
                value={naAguaCount}
                icon={<Ship />}
                iconTone="warning"
                sublabel="Saídas ainda em navegação"
              />
            </div>

            {/* Search & Tabs Bar */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pt-1">
              <div className="relative flex-1 max-w-lg">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <Input
                  type="text"
                  placeholder="Pesquisar por barco, cliente ou código..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="h-9 pl-9 pr-8 text-xs bg-muted/40"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Limpar busca"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 bg-muted border border-border p-1 rounded-xl w-full lg:w-auto overflow-x-auto subtle-scrollbar">
                {[
                  { id: 'todos', label: 'Todos' },
                  { id: 'casco', label: 'Com Foto do Casco' },
                  { id: 'completos', label: 'Completos' },
                  { id: 'pendentes', label: 'Pendentes' }
                ].map((tab) => (
                  <Button
                    key={tab.id}
                    type="button"
                    size="xs"
                    variant={photoFilter === tab.id ? 'secondary' : 'ghost'}
                    onClick={() => setPhotoFilter(tab.id as any)}
                    className={`rounded-lg px-3 whitespace-nowrap ${
                      photoFilter === tab.id
                        ? 'bg-card text-foreground shadow-xs hover:bg-card font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
            </div>

            {/* Clean Data Table */}
            <div className="border border-border rounded-xl overflow-hidden bg-card">
              {filteredChecklists.length === 0 ? (
                <EmptyState
                  icon={<Camera />}
                  title="Nenhum registro encontrado com a busca atual"
                  description="Tente ajustar seus filtros de busca ou selecionar outro período."
                  className="py-14"
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border bg-muted/60 hover:bg-muted/60 text-[11px] uppercase tracking-wider">
                        <TableHead className="p-3.5 w-10 text-center">
                          <Checkbox
                            checked={
                              selectedIds.length === filteredChecklists.length &&
                              filteredChecklists.length > 0
                            }
                            onCheckedChange={toggleSelectAll}
                            aria-label="Selecionar todos"
                          />
                        </TableHead>
                        <TableHead className="p-3.5">Embarcação</TableHead>
                        <TableHead className="p-3.5">Código & Data</TableHead>
                        <TableHead className="p-3.5">Cliente</TableHead>
                        <TableHead className="p-3.5 text-center">Fotos por Ângulo</TableHead>
                        <TableHead className="p-3.5 text-right">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="text-xs font-medium">
                      {filteredChecklists.map((reserva) => {
                        const boat = getEmbarcacao(reserva.embarcacaoId);
                        const client = getCliente(reserva.clienteId);
                        const isSelected = selectedIds.includes(reserva.id);

                        const descidaFotos = getPhaseFotosDetailed(reserva, 'descida');
                        const subidaFotos = getPhaseFotosDetailed(reserva, 'subida');
                        const totalFotos = descidaFotos.concat(subidaFotos);

                        const hasCasco = totalFotos.some(
                          (f) =>
                            f.url.toLowerCase().includes('casco') ||
                            f.label.toLowerCase().includes('casco')
                        );

                        return (
                          <TableRow
                            key={reserva.id}
                            className={`transition-colors hover:bg-muted/40 ${
                              isSelected ? 'bg-primary/5' : ''
                            }`}
                          >
                            <TableCell className="p-3.5 text-center">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleSelectOne(reserva.id)}
                                aria-label={`Selecionar ${getBoatCode(boat)}`}
                              />
                            </TableCell>

                            <TableCell className="p-3.5">
                              <div className="flex items-center gap-3">
                                {boat?.imagemUrl ? (
                                  <img
                                    src={boat.imagemUrl}
                                    alt={boat.nome}
                                    className="w-9 h-9 rounded-xl object-cover border border-border shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-xl bg-muted text-foreground flex items-center justify-center font-bold text-xs shrink-0 border border-border">
                                    {boat?.nome ? boat.nome.substring(0, 2).toUpperCase() : 'BT'}
                                  </div>
                                )}
                                <div>
                                  <span className="font-bold text-foreground block text-sm">
                                    {getBoatCode(boat)}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground font-medium block">
                                    Vaga: {boat?.vaga || 'N/A'} • {boat?.modelo || 'Lancha'}
                                  </span>
                                </div>
                              </div>
                            </TableCell>

                            <TableCell className="p-3.5">
                              <span className="font-mono font-bold text-foreground block text-[11px]">
                                #{reserva.id.substring(reserva.id.length - 8)}
                              </span>
                              <span className="text-[11px] text-muted-foreground font-medium block">
                                {reserva.data}
                              </span>
                            </TableCell>

                            <TableCell className="p-3.5">
                              <span className="font-semibold text-foreground block">
                                {client?.nome || 'Cliente'}
                              </span>
                              <span className="text-[11px] text-muted-foreground font-mono block">
                                CPF: {client?.cpf || 'N/I'}
                              </span>
                            </TableCell>

                            <TableCell className="p-3.5 text-center">
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                <Badge
                                  variant="outline"
                                  className={`rounded-full text-[10px] font-bold ${
                                    descidaFotos.length > 0
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60'
                                      : 'bg-muted text-muted-foreground border-border'
                                  }`}
                                >
                                  Descida ({descidaFotos.length})
                                </Badge>

                                <Badge
                                  variant="outline"
                                  className={`rounded-full text-[10px] font-bold ${
                                    subidaFotos.length > 0
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800/60'
                                      : 'bg-muted text-muted-foreground border-border'
                                  }`}
                                >
                                  Subida ({subidaFotos.length})
                                </Badge>

                                {hasCasco && (
                                  <Badge
                                    variant="outline"
                                    className="rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800/60 gap-1"
                                  >
                                    <Layers className="w-3 h-3" />
                                    <span>Casco</span>
                                  </Badge>
                                )}
                              </div>
                            </TableCell>

                            <TableCell className="p-3.5 text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => setInspectionReserva(reserva)}
                                className="gap-1.5"
                              >
                                <Eye className="w-3.5 h-3.5 text-muted-foreground" />
                                <span>Inspecionar</span>
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </>
        )}
      </Card>

      {/* Floating Action Bar at Bottom (When 1+ Items Selected) */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:bottom-6 z-50 bg-card border border-border shadow-2xl rounded-2xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between sm:justify-start gap-2 sm:gap-4">
          <span className="text-xs font-bold text-foreground">
            {selectedIds.length} Selecionado(s)
          </span>
          <div className="h-4 w-px bg-border" />
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => {
              const selectedReservas = filteredChecklists.filter((r) => selectedIds.includes(r.id));
              const columns = ['Embarcação', 'Cliente', 'Operador (Sub/Desc)', 'Status', 'Fotos', 'Observações'];
              const rows = selectedReservas.map((r) => {
                const boat = getEmbarcacao(r.embarcacaoId);
                const client = getCliente(r.clienteId);
                const boatName = boat ? `${boat.nome} (${getBoatCode(boat)})` : 'N/A';
                const clientName = client ? client.nome : 'N/A';
                const operador = `${r.operadorSubida || 'N/A'} / ${r.operadorDescida || 'N/A'}`;
                const fotosDesc = parseFotos(r.fotosChecklistDescida).length;
                const fotosSub = parseFotos(r.fotosChecklistSubida).length;
                const totalFotos = fotosDesc + fotosSub;

                return [
                  boatName,
                  clientName,
                  operador,
                  r.statusMarina || r.status,
                  totalFotos > 0 ? `${totalFotos} fotos (Sub: ${fotosSub}, Desc: ${fotosDesc})` : 'Nenhuma',
                  [r.observacoesChecklistDescida, r.observacoesChecklistSubida, r.observações].filter(Boolean).join(' | ') || '-'
                ];
              });

              generateAdminReportPDF(
                'VILA NÁUTICA - CHECKLISTS SELECIONADOS',
                `Data Referência: ${displayDateStr}`,
                columns,
                rows,
                [{ label: 'Total Selecionados', value: String(selectedReservas.length) }]
              );
            }}
            className="gap-1.5 print:hidden"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar PDF</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setSelectedIds([])}
            aria-label="Limpar seleção"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      )}

      {/* Modal de Inspeção HD */}
      <Dialog
        open={Boolean(inspectionReserva)}
        onOpenChange={(open) => {
          if (!open) setInspectionReserva(null);
        }}
      >
        <DialogContent className="max-w-4xl w-[95vw] max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden bg-card border-border">
          {inspectionReserva && (
            <>
              <DialogHeader className="p-4 sm:p-5 border-b border-border bg-muted/40 flex flex-row flex-wrap items-start justify-between gap-3 shrink-0 space-y-0 pr-12">
                <div className="space-y-1 text-left">
                  <Badge variant="secondary" className="text-[10px] font-bold uppercase tracking-wider text-primary">
                    Relatório de Vistoria Fotográfica
                  </Badge>
                  <DialogTitle className="text-lg font-bold text-foreground">
                    {getBoatCode(getEmbarcacao(inspectionReserva.embarcacaoId))}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    Cliente: {getCliente(inspectionReserva.clienteId)?.nome || 'Cliente'} • Data: {inspectionReserva.data}
                  </DialogDescription>
                </div>

                <Button
                  type="button"
                  variant={copiedLink ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => handleCopyShareLink(inspectionReserva.id)}
                  className={`gap-1.5 ${
                    copiedLink
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/35 dark:border-emerald-800 dark:text-emerald-200'
                      : ''
                  }`}
                  title="Copiar Link Compartilhável da Vistoria"
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-muted-foreground" />
                  )}
                  <span>{copiedLink ? 'Link Copiado!' : 'Gerar Link'}</span>
                </Button>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 subtle-scrollbar">
                {['descida', 'chegada', 'subida'].map((phase) => {
                  const photos = getPhaseFotosDetailed(inspectionReserva, phase);
                  if (photos.length === 0) return null;

                  return (
                    <div key={phase} className="space-y-3">
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <h4 className="font-bold text-sm text-foreground capitalize flex items-center gap-2">
                          <Camera className="w-4 h-4 text-primary" />
                          <span>
                            Checklist de {phase} ({photos.length} Fotos)
                          </span>
                        </h4>
                        <span className="text-xs font-mono font-bold text-muted-foreground">
                          {phase === 'descida'
                            ? inspectionReserva.horaDescida
                            : phase === 'chegada'
                            ? inspectionReserva.horaChegada
                            : inspectionReserva.horaSubida}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {photos.map((photo, i) => (
                          <div
                            key={i}
                            className="group relative rounded-xl overflow-hidden border border-border bg-muted aspect-video shadow-2xs hover:shadow-md transition-all cursor-pointer"
                            onClick={() => openLightboxForPhase(phase, i)}
                          >
                            <img
                              src={photo.url}
                              alt={photo.label || `Foto ${i + 1}`}
                              onError={(e) => {
                                const target = e.currentTarget;
                                if (photo.url.startsWith('/uploads/') && !target.dataset.fallbackApplied) {
                                  target.dataset.fallbackApplied = 'true';
                                  target.src = `https://mexicano.echo.dev.br${photo.url}`;
                                }
                              }}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            {photo.label && (
                              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-transparent px-2.5 py-1.5 text-[10px] font-bold text-white truncate pointer-events-none">
                                {photo.label}
                              </div>
                            )}
                            <div className="absolute inset-0 bg-slate-900/40 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center justify-center text-white font-bold text-xs gap-1.5">
                              <Eye className="w-3.5 h-3.5" /> Ampliar
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* Equipamentos & Segurança da Lancha */}
                {(() => {
                  const boat = getEmbarcacao(inspectionReserva.embarcacaoId);
                  const isJet = boat
                    ? boat.tipo === 'jet' || (boat.nome || '').toLowerCase().includes('jet')
                    : (inspectionReserva as any)?.embarcacaoTipo === 'jet' ||
                      ((inspectionReserva as any)?.barcoNome || (inspectionReserva as any)?.embarcacaoNome || '')
                        .toLowerCase()
                        .includes('jet');

                  const hasEquipment = Boolean(
                    inspectionReserva.checklistEquipamentos &&
                      typeof inspectionReserva.checklistEquipamentos === 'object' &&
                      Object.keys(inspectionReserva.checklistEquipamentos).length > 0
                  );

                  if (isJet && !hasEquipment) {
                    return inspectionReserva.checklistObservacoes ? (
                      <div className="space-y-3 pt-3 border-t border-border">
                        <div className="bg-muted/50 p-3 rounded-xl border border-border text-xs text-foreground font-medium">
                          <span className="font-bold text-foreground block text-xs uppercase mb-1">
                            Observações do Marinheiro:
                          </span>
                          <p className="text-muted-foreground">{inspectionReserva.checklistObservacoes}</p>
                        </div>
                      </div>
                    ) : null;
                  }

                  return (
                    <div className="space-y-3 pt-3 border-t border-border">
                      <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                        <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span>Segurança & Equipamentos da Embarcação</span>
                      </h4>
                      <ChecklistEquipmentSummary
                        checklistEquipamentos={inspectionReserva.checklistEquipamentos}
                        onPhotoClick={(url, label) =>
                          setLightbox({
                            photos: [{ url, title: label, time: '', operador: '', phase: 'seguranca' }],
                            currentIndex: 0
                          })
                        }
                      />
                      {inspectionReserva.checklistObservacoes && (
                        <div className="bg-muted/50 p-3 rounded-xl border border-border text-xs text-foreground font-medium mt-2">
                          <span className="font-bold text-foreground block text-xs uppercase mb-1">
                            Observações do Marinheiro:
                          </span>
                          <p className="text-muted-foreground">{inspectionReserva.checklistObservacoes}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <DialogFooter className="p-4 border-t border-border bg-muted/40 shrink-0">
                <Button type="button" size="sm" onClick={() => setInspectionReserva(null)}>
                  Fechar Vistoria
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Novo Checklist Avulso */}
      <Dialog
        open={isNewChecklistOpen}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) setIsNewChecklistOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden bg-card border-border">
          <DialogHeader className="px-5 py-4 border-b border-border bg-muted/40 space-y-1">
            <DialogTitle className="font-bold text-sm text-foreground flex items-center gap-2">
              <Camera className="w-4 h-4 text-primary" />
              <span>Novo Checklist Fotográfico</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Registre uma vistoria fotográfica avulsa para {displayDateStr}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveAvulsoChecklist} className="p-5 space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">
                Selecione a Embarcação *
              </Label>
              <Combobox
                options={boatOptions}
                value={selectedBoatId}
                onValueChange={(value) => {
                  setSelectedBoatId(value);
                  const b = getEmbarcacao(value);
                  if (b?.donos?.[0]) setSelectedClientId(b.donos[0]);
                }}
                placeholder="Selecione a lancha ou jet..."
                searchPlaceholder="Buscar embarcação ou vaga..."
                emptyText="Nenhuma embarcação encontrada."
                clearable
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Tipo de Checklist *</Label>
              <div className="flex bg-muted p-1 rounded-xl gap-1">
                {(['descida', 'chegada', 'subida'] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    size="xs"
                    variant={checklistMode === mode ? 'default' : 'ghost'}
                    onClick={() => setChecklistMode(mode)}
                    className={`flex-1 capitalize ${
                      checklistMode === mode ? '' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {mode}
                  </Button>
                ))}
              </div>
            </div>

            {/* Upload nos Ângulos */}
            <div className="space-y-2 pt-1">
              <Label className="text-xs font-semibold text-foreground">
                Upload de Fotos nos Ângulos:
              </Label>
              <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-0.5 subtle-scrollbar">
                {CHECKLIST_ANGLES.map((angle) => (
                  <label
                    key={angle.id}
                    className="p-2 border border-border rounded-xl bg-muted/40 hover:bg-muted cursor-pointer flex items-center justify-between gap-2 transition-colors"
                  >
                    <span className="font-medium text-foreground text-[11px] truncate">
                      {angle.label}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => handleUploadPhoto(e, angle.id)}
                    />
                    <span className="text-[10px] font-bold text-primary font-mono shrink-0 flex items-center gap-1">
                      {uploadingAngle === angle.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <>
                          {checklistFotos[angle.id]?.length || 0} <Camera className="w-3 h-3" />
                        </>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="checklist-obs" className="text-xs font-semibold text-foreground">
                Detalhes / Observações
              </Label>
              <Textarea
                id="checklist-obs"
                value={checklistObservacoes}
                onChange={(e) => setChecklistObservacoes(e.target.value)}
                placeholder="Alguma avaria, item faltando, ou observação importante?"
                className="min-h-[80px] resize-none text-xs"
              />
            </div>

            <DialogFooter className="pt-2 border-t border-border flex flex-row justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsNewChecklistOpen(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting || !selectedBoatId}
                className="gap-1.5"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Salvar Checklist</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Lightbox Modal */}
      <Dialog
        open={Boolean(lightbox)}
        onOpenChange={(open) => {
          if (!open) setLightbox(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-w-5xl w-[95vw] h-[90dvh] bg-slate-950/95 border-white/10 text-white p-0 gap-0 overflow-hidden flex flex-col"
        >
          {lightbox && (
            <div className="relative w-full h-full flex flex-col items-center justify-center p-4">
              <DialogTitle className="sr-only">
                {lightbox.photos[lightbox.currentIndex].title}
              </DialogTitle>
              <DialogDescription className="sr-only">
                Visualização ampliada da foto {lightbox.currentIndex + 1} de {lightbox.photos.length}
              </DialogDescription>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setLightbox(null)}
                aria-label="Fechar visualização"
                className="absolute top-3 right-3 z-20 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full h-9 w-9"
              >
                <X className="w-5 h-5" />
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  setLightbox((prev) =>
                    prev ? { ...prev, currentIndex: Math.max(0, prev.currentIndex - 1) } : null
                  )
                }
                disabled={lightbox.currentIndex === 0}
                aria-label="Foto anterior"
                className="absolute left-3 top-1/2 -translate-y-1/2 z-20 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full h-10 w-10"
              >
                <ChevronLeft className="w-7 h-7" />
              </Button>

              <div className="flex-1 w-full relative min-h-[280px] bg-slate-900/50 rounded-lg overflow-hidden border border-white/10 mt-8">
                <ZoomableImage
                  src={lightbox.photos[lightbox.currentIndex].url}
                  alt="Zoomed"
                  className="max-w-full max-h-[70vh] object-contain"
                />
              </div>

              <div className="mt-4 bg-slate-900/80 backdrop-blur-md border border-slate-700/50 rounded-2xl p-4 w-full max-w-2xl shadow-xl flex items-center justify-between text-slate-200 gap-3">
                <div className="min-w-0">
                  <h4 className="font-bold text-white uppercase tracking-wider text-sm truncate">
                    {lightbox.photos[lightbox.currentIndex].title}
                  </h4>
                  <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> {lightbox.photos[lightbox.currentIndex].time}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5" /> {lightbox.photos[lightbox.currentIndex].operador}
                    </span>
                  </div>
                </div>
                <Badge variant="secondary" className="bg-slate-800 text-slate-200 border-slate-700 shrink-0 font-mono">
                  {lightbox.currentIndex + 1} / {lightbox.photos.length}
                </Badge>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() =>
                  setLightbox((prev) =>
                    prev
                      ? { ...prev, currentIndex: Math.min(prev.photos.length - 1, prev.currentIndex + 1) }
                      : null
                  )
                }
                disabled={lightbox.currentIndex === lightbox.photos.length - 1}
                aria-label="Próxima foto"
                className="absolute right-3 top-1/2 -translate-y-1/2 z-20 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full h-10 w-10"
              >
                <ChevronRight className="w-7 h-7" />
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
