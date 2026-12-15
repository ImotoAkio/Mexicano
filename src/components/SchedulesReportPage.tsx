import React, { useState, useEffect, useMemo } from 'react';
import { clientDB, boatDB, reservationDB } from '../db';
import { Reserva, Embarcacao, Cliente } from '../types';
import { updateGoogleCalendarEvent, deleteGoogleCalendarEvent, formatEventTimes } from '../googleCalendar';
import { generateAvisoSaidaPDF, generateAdminReportPDF } from '../utils/pdfGenerator';
import {
  Search,
  Ship,
  FileText,
  Download,
  Filter,
  Wrench,
  ShieldAlert,
  CheckCircle2,
  X,
  Trash2,
  RefreshCw,
  XCircle,
  Clock,
  SlidersHorizontal
} from 'lucide-react';
import {
  PageHeader,
  KpiCard,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Button,
  Badge,
  Input,
  Textarea,
  Label,
  Checkbox,
  Combobox,
  type ComboboxOption,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  EmptyState,
  useConfirm,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/utils';

export default function SchedulesReportPage() {
  const { confirm, ConfirmDialogElement } = useConfirm();

  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });

  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    d.setDate(0);
    return d.toISOString().split('T')[0];
  });

  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedPeriodo, setSelectedPeriodo] = useState('');
  const [selectedTipoEmb, setSelectedTipoEmb] = useState('');
  const [searchText, setSearchText] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [results, setResults] = useState<Reserva[]>([]);
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);

  const [isLoading, setIsLoading] = useState(false);

  // Status & Edit states
  const [editModalEvent, setEditModalEvent] = useState<Reserva | null>(null);
  const [editFormData, setEditFormData] = useState({
    clienteId: '',
    data: '',
    periodo: 'dia_inteiro' as 'dia_inteiro' | 'manha' | 'tarde',
    observações: ''
  });

  const [statusModalEvent, setStatusModalEvent] = useState<Reserva | null>(null);
  const [statusVal, setStatusVal] = useState<'Agendado' | 'Confirmado' | 'Cancelado'>('Agendado');
  const [destino, setDestino] = useState('Iate Club - Rodeadouro');
  const [horaSaida, setHoraSaida] = useState('11:30');
  const [horaChegada, setHoraChegada] = useState('17:28');
  const [pessoasABordo, setPessoasABordo] = useState('02');
  const [numObs, setNumObs] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [somRetirado, setSomRetirado] = useState(false);
  const [somTesteSaida, setSomTesteSaida] = useState('nao_realizado');
  const [somTesteRetorno, setSomTesteRetorno] = useState('nao_realizado');

  useEffect(() => {
    setBoats(boatDB.getAll().sort((a, b) => a.nome.localeCompare(b.nome)));
    setClients(clientDB.getAll().sort((a, b) => a.nome.localeCompare(b.nome)));
  }, []);

  useEffect(() => {
    handleSearch();
  }, [startDate, endDate, selectedBoatId, selectedClientId, selectedStatus, selectedPeriodo, selectedTipoEmb, searchText]);

  const getBoatCode = (boat: Embarcacao | undefined) => {
    if (!boat) return 'M00';
    return boat.numero ? `M${(boat.numero || '').padStart(2, '0')}` : boat.nome.split(' ')[0];
  };

  const getOwnerName = (res: Reserva, client: Cliente | undefined) => {
    let ownerName = client ? client.nome : 'Desconhecido';
    if (!client && res.observações?.includes('[NOME_RECUPERADO:')) {
      const match = res.observações.match(/\[NOME_RECUPERADO:(.*?)\]/);
      if (match) ownerName = match[1].trim();
    }
    return ownerName;
  };

  const boatOptions: ComboboxOption[] = useMemo(
    () =>
      boats.map(b => ({
        value: b.id,
        label: `${getBoatCode(b)} - ${b.nome}`,
        keywords: `${getBoatCode(b)} ${b.nome}`,
      })),
    [boats]
  );

  const clientOptions: ComboboxOption[] = useMemo(
    () =>
      clients.map(c => ({
        value: c.id,
        label: c.nome,
        sublabel: c.telefone || undefined,
      })),
    [clients]
  );

  const handleSearch = () => {
    const allRes = reservationDB.getAll();
    const filtered = allRes.filter(res => {
      if (res.data < startDate || res.data > endDate) return false;
      if (selectedBoatId && res.embarcacaoId !== selectedBoatId) return false;
      if (selectedClientId && res.clienteId !== selectedClientId) return false;
      if (selectedStatus && res.status !== selectedStatus) return false;
      if (selectedPeriodo && res.periodo !== selectedPeriodo) return false;

      if (selectedTipoEmb) {
        const boat = boats.find(b => b.id === res.embarcacaoId);
        if (!boat || boat.tipo !== selectedTipoEmb) return false;
      }

      if (searchText.trim()) {
        const q = searchText.toLowerCase().trim();
        const boat = boats.find(b => b.id === res.embarcacaoId);
        const client = clients.find(c => c.id === res.clienteId);
        const boatName = boat ? `${getBoatCode(boat)} ${boat.nome}`.toLowerCase() : '';
        const clientName = client ? client.nome.toLowerCase() : '';
        const obs = (res.observações || '').toLowerCase();
        const dest = (res.destino || '').toLowerCase();
        if (!boatName.includes(q) && !clientName.includes(q) && !obs.includes(q) && !dest.includes(q)) return false;
      }

      return true;
    });
    filtered.sort((a, b) => a.data.localeCompare(b.data));
    setResults(filtered);
  };

  const activeFilterCount = [selectedStatus, selectedPeriodo, selectedTipoEmb, searchText.trim()].filter(Boolean).length;

  const clearAllFilters = () => {
    setSelectedBoatId('');
    setSelectedClientId('');
    setSelectedStatus('');
    setSelectedPeriodo('');
    setSelectedTipoEmb('');
    setSearchText('');
  };

  // ---- Edit Logic ----
  const handleEditClick = (res: Reserva) => {
    setEditFormData({
      clienteId: res.clienteId,
      data: res.data,
      periodo: res.periodo,
      observações: res.observações || ''
    });
    setEditModalEvent(res);
  };

  const handleSaveEdit = async () => {
    if (!editModalEvent) return;
    setIsLoading(true);
    try {
      const updatedRes = {
        ...editModalEvent,
        clienteId: editFormData.clienteId,
        data: editFormData.data,
        periodo: editFormData.periodo,
        observações: editFormData.observações
      };

      reservationDB.update(editModalEvent.id, updatedRes);

      if (editModalEvent.googleEventId && !editModalEvent.googleEventId.startsWith('g_sim_')) {
        const boat = boats.find(b => b.id === editModalEvent.embarcacaoId);
        const client = clients.find(c => c.id === editFormData.clienteId);
        const boatCode = getBoatCode(boat);
        const ownerName = getOwnerName(updatedRes, client);

        const baseTitle = `${boatCode} - ${ownerName}`;
        const finalTitle = editModalEvent.status === 'cancelado' ? `${baseTitle} (CANCELADO)` : baseTitle;

        const lines = [
          'Reservado via Reservas Náuticas',
          `Status: ${editModalEvent.status === 'cancelado' ? 'Cancelado' : editModalEvent.status === 'confirmado' ? 'Confirmado' : 'Agendado'}`,
          `Embarcação: ${boat ? boat.nome : 'N/A'}`,
          `Proprietário: ${ownerName}`,
          `Período: ${editFormData.periodo === 'dia_inteiro' ? 'Dia Inteiro' : editFormData.periodo === 'manha' ? 'Manhã' : 'Tarde'}`,
          `Obs: ${editFormData.observações || 'Nenhuma'}`
        ];

        const times = formatEventTimes(editFormData.data, editFormData.periodo);
        await updateGoogleCalendarEvent(editModalEvent.googleEventId, boatCode, {
          summary: finalTitle,
          description: lines.join('\n'),
          start: times.start,
          end: times.end
        });
      }

      toast.success('Agendamento atualizado com sucesso!');
      setEditModalEvent(null);
      handleSearch();
    } catch (e) {
      console.error(e);
      toast.error('Erro ao atualizar agendamento.');
    } finally {
      setIsLoading(false);
    }
  };

  // ---- Status / View Logic ----
  const openStatusModal = (res: Reserva) => {
    setStatusModalEvent(res);
    setStatusVal(res.status === 'confirmado' ? 'Confirmado' : res.status === 'cancelado' ? 'Cancelado' : 'Agendado');
    setDestino('');
    setHoraSaida('');
    setHoraChegada('');
    setPessoasABordo('');
    setNumObs(res.observações || '');
    setSomRetirado(!!res.somRetirado);
    setSomTesteSaida(res.somTesteSaida || 'nao_realizado');
    setSomTesteRetorno(res.somTesteRetorno || 'nao_realizado');
  };

  const handleUpdateEventStatus = async () => {
    if (!statusModalEvent) return;
    if (statusVal === 'Confirmado' && (!destino || !horaSaida || !horaChegada || !pessoasABordo)) {
      toast.error('Para confirmar a reserva, preencha todos os dados de saída obrigatórios.');
      return;
    }

    setIsUpdatingStatus(true);
    try {
      const res = statusModalEvent;
      const boat = boats.find(b => b.id === res.embarcacaoId);
      const client = clients.find(c => c.id === res.clienteId);
      const boatCode = getBoatCode(boat);
      const ownerName = getOwnerName(res, client);

      const baseTitle = `${boatCode} - ${ownerName}`;
      const finalTitle = statusVal === 'Cancelado' ? `${baseTitle} (CANCELADO)` : baseTitle;

      const lines = [
        'Reservado via Reservas Náuticas',
        `Status: ${statusVal}`
      ];

      if (statusVal === 'Confirmado') {
        lines.push(`Destino: ${destino}`);
        lines.push(`Previsão de Saída: ${horaSaida}`);
        lines.push(`Previsão de Chegada: ${horaChegada}`);
        lines.push(`Pessoas a bordo: ${pessoasABordo}`);
      }

      if (boat) lines.push(`Embarcação: ${boat.nome}`);
      if (client) lines.push(`Proprietário: ${client.nome}`);
      if (client?.telefone) lines.push(`Contato: ${client.telefone}`);
      lines.push(`Período: ${res.periodo === 'dia_inteiro' ? 'Dia Inteiro' : res.periodo === 'manha' ? 'Manhã' : 'Tarde'}`);

      const finalObs = numObs.trim() || res.observações || 'Nenhuma';
      lines.push(`Obs: ${finalObs}`);

      const mappedStatus = statusVal === 'Cancelado' ? 'cancelado' : statusVal === 'Confirmado' ? 'confirmado' : 'agendado';
      reservationDB.update(res.id, {
        status: mappedStatus,
        observações: finalObs,
        somRetirado,
        somTesteSaida,
        somTesteRetorno,
        previsaoSaida: statusVal === 'Confirmado' ? horaSaida : undefined,
        previsaoChegada: statusVal === 'Confirmado' ? horaChegada : undefined,
        destino: statusVal === 'Confirmado' ? destino : undefined,
        pessoasABordo: statusVal === 'Confirmado' ? pessoasABordo : undefined,
        statusMarina: statusVal === 'Confirmado' ? 'agendado' : undefined
      });

      let success = true;
      if (res.googleEventId && !res.googleEventId.startsWith('g_sim_')) {
        success = await updateGoogleCalendarEvent(res.googleEventId, boatCode, {
          summary: finalTitle,
          description: lines.join('\n')
        });
      }

      if (success) {
        if (boat?.temSom) {
          try {
            const dataToSave = {
              id: `som_${Date.now()}`,
              reservaId: res.id,
              embarcacaoId: boatCode,
              clienteId: client?.id || 'N/A',
              data: new Date().toISOString().split('T')[0],
              somRetirado,
              somTesteSaida,
              somTesteRetorno,
              observações: finalObs,
              createdAt: new Date().toISOString()
            };
            const token = localStorage.getItem('admin_token');
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            await fetch('/api/db/save', {
              method: 'POST',
              headers,
              body: JSON.stringify({ type: 'controles_som', action: 'upsert', data: dataToSave })
            });
          } catch (e) { }
        }

        if (statusVal === 'Confirmado') {
          try {
            const boatType = boat ? (boat.tipo === 'jet' ? 'Jetski' : 'Lancha') : 'Lancha';
            let finalDate = res.data;
            if (finalDate.includes('-')) {
              const p = finalDate.split('-');
              finalDate = `${p[2]} / ${p[1]} / ${p[0]}`;
            }
            await generateAvisoSaidaPDF({
              data: finalDate,
              nome: ownerName,
              tipo: boatType,
              nomeEmbarcacao: boatCode,
              pessoasABordo: pessoasABordo || '02',
              destino: destino || 'Iate Club - Rodeadouro',
              previsaoSaida: horaSaida || '11:30',
              previsaoChegada: horaChegada || '17:28',
              observacao: numObs.trim() || 'Nenhuma'
            });

            try {
              const textToCopy = `CONFIRMADO - ${boatCode} - ${ownerName.toUpperCase()}    |  Saída: ${horaSaida || '11:30'}`;
              await navigator.clipboard.writeText(textToCopy);
            } catch (err) {
              console.error('Erro ao copiar para clipboard:', err);
            }

            toast.success('Documento gerado!');
          } catch (pdfErr) {
            console.error('Erro ao gerar PDF', pdfErr);
          }
        }
        toast.success(`Status atualizado para "${statusVal}" com sucesso!`);
      } else {
        toast.error('Atualizado localmente, mas falhou no Google Agenda.');
      }

      setStatusModalEvent(null);
      handleSearch();
    } catch (e: any) {
      console.error(e);
      toast.error(e.message || 'Erro ao salvar alteração.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleDeleteReservation = async (id: string, googleEventId?: string, boatId?: string) => {
    const confirmed = await confirm({
      title: 'Excluir Agendamento',
      description: 'Tem certeza que deseja excluir permanentemente este agendamento?',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });
    if (!confirmed) return;

    setIsLoading(true);
    try {
      if (googleEventId && !googleEventId.startsWith('g_sim_')) {
        const boat = boats.find(b => b.id === boatId);
        const boatCode = getBoatCode(boat);
        await deleteGoogleCalendarEvent(googleEventId, boatCode);
      }
      reservationDB.delete(id);
      toast.success('Agendamento excluído com sucesso!');
      setStatusModalEvent(null);
      handleSearch();
    } catch (e: any) {
      toast.error('Erro ao excluir do Google Agenda. Excluído apenas localmente.');
      reservationDB.delete(id);
      setStatusModalEvent(null);
      handleSearch();
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrintPdf = () => {
    const columns = ['Data', 'Embarcação', 'Cliente', 'Período', 'Status', 'Destino / Observações'];
    const rows = results.map(res => {
      const boat = boats.find(b => b.id === res.embarcacaoId);
      const client = clients.find(c => c.id === res.clienteId);
      const dt = new Date(res.data + 'T12:00:00');
      const formattedDate = isNaN(dt.getTime()) ? res.data : dt.toLocaleDateString('pt-BR');
      const periodMap: Record<string, string> = {
        dia_inteiro: 'Dia Inteiro',
        manha: 'Manhã (08h - 13h)',
        tarde: 'Tarde (13h - 18h)'
      };
      const statusMap: Record<string, string> = {
        agendado: 'Agendado',
        confirmado: 'Confirmado',
        cancelado: 'Cancelado'
      };

      const boatName = boat ? `${boat.nome} ${boat.tipo === 'jet' ? '(Jet)' : '(Lancha)'}` : 'N/A';
      const dest = res.destino ? `Destino: ${res.destino}${res.observações ? ' | ' + res.observações : ''}` : (res.observações || '-');

      return [
        formattedDate,
        boatName,
        client ? client.nome : 'N/A',
        periodMap[res.periodo] || res.periodo,
        statusMap[res.status] || res.status,
        dest
      ];
    });

    const metrics = [
      { label: 'Total de Agendamentos', value: String(results.length) },
      { label: 'Confirmados', value: String(results.filter(r => r.status === 'confirmado').length) },
      { label: 'Agendados (-24h)', value: String(results.filter(r => r.status === 'agendado').length) },
      { label: 'Cancelados', value: String(results.filter(r => r.status === 'cancelado').length) },
    ];

    generateAdminReportPDF(
      'VILA NÁUTICA - RELATÓRIO DE AGENDAMENTOS E HISTÓRICO',
      `Período: ${new Date(startDate + 'T12:00:00').toLocaleDateString('pt-BR')} até ${new Date(endDate + 'T12:00:00').toLocaleDateString('pt-BR')}`,
      columns,
      rows,
      metrics
    );
  };

  return (
    <div className="space-y-6 relative">
      <PageHeader
        title="Relatórios de Agendamentos"
        subtitle="Pesquisa avançada por período, embarcação e proprietário."
        actions={
          <Button type="button" variant="outline" onClick={handlePrintPdf}>
            <Download className="w-4 h-4" />
            Imprimir / PDF
          </Button>
        }
      />

      {/* Filters Card */}
      <Card>
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 text-foreground font-semibold text-sm">
              <Filter className="w-4 h-4 text-primary" />
              Filtros de Pesquisa
            </div>
            <div className="flex items-center gap-2">
              {(selectedBoatId || selectedClientId || selectedStatus || selectedPeriodo || selectedTipoEmb || searchText.trim()) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={clearAllFilters}
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Limpar Filtros
                </Button>
              )}
              <Button
                type="button"
                variant={showAdvancedFilters ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Avançado
                {activeFilterCount > 0 && (
                  <Badge variant="default" className="px-1.5 py-0 text-[10px] leading-none h-4">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </div>
          </div>

          {/* Row 1: Date range + Embarcação + Cliente */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Data Inicial</Label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Data Final</Label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Embarcação</Label>
              <Combobox
                options={boatOptions}
                value={selectedBoatId}
                onValueChange={setSelectedBoatId}
                placeholder="Todas as Embarcações"
                searchPlaceholder="Pesquisar embarcação..."
                clearable
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cliente / Sócio</Label>
              <Combobox
                options={clientOptions}
                value={selectedClientId}
                onValueChange={setSelectedClientId}
                placeholder="Todos os Clientes"
                searchPlaceholder="Pesquisar cliente..."
                clearable
              />
            </div>
          </div>

          {/* Row 2: Advanced filters (collapsible) */}
          {showAdvancedFilters && (
            <div className="mt-4 pt-4 border-t border-border animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</Label>
                  <Select
                    value={selectedStatus || '__all__'}
                    onValueChange={(v) => setSelectedStatus(v === '__all__' ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Todos os Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Todos os Status</SelectItem>
                      <SelectItem value="agendado">Agendado</SelectItem>
                      <SelectItem value="confirmado">Confirmado</SelectItem>
                      <SelectItem value="cancelado">Cancelado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Período</Label>
                  <Select
                    value={selectedPeriodo || '__all__'}
                    onValueChange={(v) => setSelectedPeriodo(v === '__all__' ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Todos os Períodos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Todos os Períodos</SelectItem>
                      <SelectItem value="dia_inteiro">Dia Inteiro</SelectItem>
                      <SelectItem value="manha">Manhã (08h - 13h)</SelectItem>
                      <SelectItem value="tarde">Tarde (13h - 18h)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tipo Embarcação</Label>
                  <Select
                    value={selectedTipoEmb || '__all__'}
                    onValueChange={(v) => setSelectedTipoEmb(v === '__all__' ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Todas (Lancha + Jet)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Todas (Lancha + Jet)</SelectItem>
                      <SelectItem value="lancha">Lanchas</SelectItem>
                      <SelectItem value="jet">Jet Skis</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Busca Livre</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <Input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Nome, destino, obs..."
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>

              {(selectedStatus || selectedPeriodo || selectedTipoEmb || searchText.trim()) && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {selectedStatus && (
                    <Badge variant="secondary" className="gap-1 py-1">
                      Status: {selectedStatus === 'agendado' ? 'Agendado' : selectedStatus === 'confirmado' ? 'Confirmado' : 'Cancelado'}
                      <button type="button" onClick={() => setSelectedStatus('')} className="ml-0.5 hover:text-foreground cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  )}
                  {selectedPeriodo && (
                    <Badge variant="warning" className="gap-1 py-1">
                      Período: {selectedPeriodo === 'dia_inteiro' ? 'Dia Inteiro' : selectedPeriodo === 'manha' ? 'Manhã' : 'Tarde'}
                      <button type="button" onClick={() => setSelectedPeriodo('')} className="ml-0.5 hover:text-foreground cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  )}
                  {selectedTipoEmb && (
                    <Badge variant="info" className="gap-1 py-1">
                      Tipo: {selectedTipoEmb === 'lancha' ? 'Lancha' : 'Jet Ski'}
                      <button type="button" onClick={() => setSelectedTipoEmb('')} className="ml-0.5 hover:text-foreground cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  )}
                  {searchText.trim() && (
                    <Badge variant="outline" className="gap-1 py-1">
                      Busca: "{searchText.trim()}"
                      <button type="button" onClick={() => setSearchText('')} className="ml-0.5 hover:text-foreground cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Summary Metrics Cards */}
      {results.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <KpiCard label="Total" value={results.length} icon={<FileText />} iconTone="neutral" />
          <KpiCard
            label="Confirmados"
            value={results.filter(r => r.status === 'confirmado').length}
            icon={<CheckCircle2 />}
            iconTone="success"
          />
          <KpiCard
            label="Agendados"
            value={results.filter(r => r.status === 'agendado').length}
            icon={<Clock />}
            iconTone="warning"
          />
          <KpiCard
            label="Cancelados"
            value={results.filter(r => r.status === 'cancelado').length}
            icon={<XCircle />}
            iconTone="destructive"
          />
          <KpiCard
            label="Embarcações"
            value={new Set(results.map(r => r.embarcacaoId)).size}
            icon={<Ship />}
            iconTone="mx"
          />
        </div>
      )}

      {/* Results Table */}
      <Card className="overflow-hidden">
        <CardHeader className="px-4 sm:px-6 py-4 border-b border-border flex flex-row flex-wrap items-center justify-between gap-2 bg-muted/40">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="w-5 h-5 text-primary" />
            Resultados da Pesquisa
          </CardTitle>
          <Badge variant="secondary">
            {results.length} registro(s) encontrado(s)
          </Badge>
        </CardHeader>

        {results.length === 0 ? (
          <EmptyState
            icon={<Search />}
            title="Nenhum agendamento encontrado"
            description="Nenhum agendamento encontrado para os filtros selecionados."
            className="border-0 rounded-none"
          />
        ) : (
          <>
            <div className="hidden md:block">
              <Table className="min-w-[800px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Embarcação</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Período</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right print:hidden">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.map(res => {
                    const boat = boats.find(b => b.id === res.embarcacaoId);
                    const client = clients.find(c => c.id === res.clienteId);
                    const isCanceled = res.status === 'cancelado';

                    const dt = new Date(res.data + 'T12:00:00');
                    const formattedDate = isNaN(dt.getTime()) ? res.data : dt.toLocaleDateString('pt-BR');

                    const periodMap: Record<string, string> = {
                      dia_inteiro: 'Dia Inteiro',
                      manha: 'Manhã',
                      tarde: 'Tarde'
                    };

                    return (
                      <TableRow key={res.id} className={isCanceled ? 'opacity-60 bg-muted/30' : ''}>
                        <TableCell className="whitespace-nowrap font-medium">{formattedDate}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary" className="font-mono text-[11px] font-bold">
                              {getBoatCode(boat)}
                            </Badge>
                            <span className="text-sm text-muted-foreground truncate max-w-[150px]">
                              {boat ? boat.nome : 'Desconhecida'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-medium">
                          {getOwnerName(res, client)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge
                            variant={
                              res.periodo === 'dia_inteiro' ? 'info' : res.periodo === 'manha' ? 'warning' : 'secondary'
                            }
                          >
                            {periodMap[res.periodo] || res.periodo}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge
                            variant={isCanceled ? 'destructive' : res.status === 'confirmado' ? 'success' : 'warning'}
                          >
                            {isCanceled ? 'Cancelado' : res.status === 'confirmado' ? 'Confirmado' : 'Agendado'}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right print:hidden">
                          <div className="flex justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleEditClick(res)}
                              title="Editar Agendamento"
                            >
                              <Wrench className="w-4 h-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => openStatusModal(res)}
                              title="Status / Detalhes"
                            >
                              <ShieldAlert className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Operational Cards */}
            <div className="md:hidden divide-y divide-border">
              {results.map(res => {
                const boat = boats.find(b => b.id === res.embarcacaoId);
                const client = clients.find(c => c.id === res.clienteId);
                const isCanceled = res.status === 'cancelado';
                const dt = new Date(res.data + 'T12:00:00');
                const formattedDate = isNaN(dt.getTime()) ? res.data : dt.toLocaleDateString('pt-BR');
                const periodMap: Record<string, string> = {
                  dia_inteiro: 'Dia Inteiro',
                  manha: 'Manhã',
                  tarde: 'Tarde'
                };

                return (
                  <div key={res.id} className={cn('p-3.5 space-y-2.5', isCanceled && 'opacity-65 bg-muted/30')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="secondary" className="font-mono text-[11px] font-bold">
                            {getBoatCode(boat)}
                          </Badge>
                          <span className="text-xs font-bold text-foreground">{formattedDate}</span>
                          <Badge variant={res.periodo === 'dia_inteiro' ? 'info' : res.periodo === 'manha' ? 'warning' : 'secondary'} className="text-[10px]">
                            {periodMap[res.periodo] || res.periodo}
                          </Badge>
                        </div>
                        <p className="text-sm font-semibold text-foreground mt-1 truncate">{getOwnerName(res, client)}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{boat ? boat.nome : 'Desconhecida'}</p>
                      </div>

                      <Badge
                        variant={isCanceled ? 'destructive' : res.status === 'confirmado' ? 'success' : 'warning'}
                        className="shrink-0 text-[10px]"
                      >
                        {isCanceled ? 'Cancelado' : res.status === 'confirmado' ? 'Confirmado' : 'Agendado'}
                      </Badge>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1 print:hidden">
                      <Button type="button" variant="outline" size="xs" onClick={() => handleEditClick(res)}>
                        <Wrench className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </Button>
                      <Button type="button" variant="secondary" size="xs" onClick={() => openStatusModal(res)}>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Status / Detalhes</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {/* Edit Modal */}
      <Dialog
        open={Boolean(editModalEvent)}
        onOpenChange={(open) => {
          if (!open) setEditModalEvent(null);
        }}
      >
        <DialogContent className="max-w-md max-h-[92dvh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Wrench className="w-5 h-5 text-primary" />
              Editar Agendamento
            </DialogTitle>
            <DialogDescription className="sr-only">
              Edite o cliente, data, período e observações do agendamento.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-6 space-y-4 min-h-0 subtle-scrollbar">
            <div className="space-y-1.5">
              <Label>Cliente / Sócio</Label>
              <Combobox
                options={clientOptions}
                value={editFormData.clienteId}
                onValueChange={(val) => setEditFormData({ ...editFormData, clienteId: val })}
                placeholder="Selecione o Cliente"
                searchPlaceholder="Pesquisar cliente..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Data</Label>
              <Input
                type="date"
                value={editFormData.data}
                onChange={(e) => setEditFormData({ ...editFormData, data: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Período</Label>
              <Select
                value={editFormData.periodo}
                onValueChange={(val) => setEditFormData({ ...editFormData, periodo: val as any })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dia_inteiro">Dia Inteiro</SelectItem>
                  <SelectItem value="manha">Manhã (até 13h)</SelectItem>
                  <SelectItem value="tarde">Tarde (após 13h)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Observações</Label>
              <Textarea
                value={editFormData.observações}
                onChange={(e) => setEditFormData({ ...editFormData, observações: e.target.value })}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter className="px-6 py-4 border-t border-border bg-muted/40 flex flex-row gap-3 shrink-0">
            <Button type="button" variant="outline" onClick={() => setEditModalEvent(null)} className="flex-1">
              Cancelar
            </Button>
            <Button type="button" onClick={handleSaveEdit} disabled={isLoading} className="flex-1">
              {isLoading ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Status Details Modal */}
      {(() => {
        const boat = statusModalEvent ? boats.find(b => b.id === statusModalEvent.embarcacaoId) : undefined;
        const hasGoogleEvent = Boolean(
          statusModalEvent?.googleEventId && !statusModalEvent.googleEventId.startsWith('g_sim_')
        );
        const showSoundControls = boat?.temSom || false;

        return (
          <Dialog
            open={Boolean(statusModalEvent)}
            onOpenChange={(open) => {
              if (!open) setStatusModalEvent(null);
            }}
          >
            <DialogContent className="max-w-lg max-h-[92dvh] flex flex-col p-0 gap-0">
              <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
                <DialogTitle className="flex items-center gap-2 text-lg">
                  <ShieldAlert className="w-5 h-5 text-primary" />
                  Detalhes / Status da Reserva
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Atualize o status operacional e controle de som da reserva.
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-6 space-y-6 min-h-0 subtle-scrollbar">
                {/* Status Toggle */}
                <div className="space-y-2">
                  <Label>Alterar Status</Label>
                  <div className="grid grid-cols-3 gap-2 p-1 bg-muted rounded-xl border border-border">
                    <Button
                      type="button"
                      size="sm"
                      variant={statusVal === 'Agendado' ? 'secondary' : 'ghost'}
                      onClick={() => setStatusVal('Agendado')}
                      className={cn(statusVal === 'Agendado' && 'bg-card shadow-xs')}
                    >
                      Agendado
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setStatusVal('Confirmado')}
                      className={cn(
                        statusVal === 'Confirmado' &&
                          'bg-emerald-600 text-white hover:bg-emerald-600 hover:text-white shadow-xs'
                      )}
                    >
                      Confirmado
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setStatusVal('Cancelado')}
                      className={cn(
                        statusVal === 'Cancelado' &&
                          'bg-rose-600 text-white hover:bg-rose-600 hover:text-white shadow-xs'
                      )}
                    >
                      Cancelado
                    </Button>
                  </div>
                </div>

                {/* Confirm Fields */}
                {statusVal === 'Confirmado' && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-top-4 duration-300">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label>Destino *</Label>
                        <Input
                          type="text"
                          value={destino}
                          onChange={e => setDestino(e.target.value)}
                          placeholder="Ex: Iate Club"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Pessoas a bordo *</Label>
                        <Input
                          type="number"
                          value={pessoasABordo}
                          onChange={e => setPessoasABordo(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label>Hora Saída *</Label>
                        <Input
                          type="time"
                          value={horaSaida}
                          onChange={e => setHoraSaida(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Hora Retorno *</Label>
                        <Input
                          type="time"
                          value={horaChegada}
                          onChange={e => setHoraChegada(e.target.value)}
                        />
                      </div>
                    </div>

                    {showSoundControls && (
                      <div className="bg-muted/40 rounded-xl p-4 space-y-4 border border-border mt-4">
                        <h4 className="font-semibold text-foreground text-sm">Controle de Som</h4>
                        <Label className="flex items-center gap-3 cursor-pointer">
                          <Checkbox
                            checked={somRetirado}
                            onCheckedChange={(checked) => setSomRetirado(checked === true)}
                          />
                          <span className="text-sm font-medium text-foreground">Equipamento de Som Removido?</span>
                        </Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">Teste na Saída</Label>
                            <Select value={somTesteSaida} onValueChange={setSomTesteSaida}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="nao_realizado">Não Realizado</SelectItem>
                                <SelectItem value="ok">Ok / Funcionando</SelectItem>
                                <SelectItem value="falha">Apresentou Falha</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">Teste no Retorno</Label>
                            <Select value={somTesteRetorno} onValueChange={setSomTesteRetorno}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="nao_realizado">Não Realizado</SelectItem>
                                <SelectItem value="ok">Ok / Funcionando</SelectItem>
                                <SelectItem value="falha">Apresentou Falha</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Observações (Atual)</Label>
                  <Textarea
                    value={numObs}
                    onChange={e => setNumObs(e.target.value)}
                    rows={2}
                  />
                </div>
              </div>

              <DialogFooter className="p-4 sm:px-6 border-t border-border bg-muted/40 flex flex-row flex-wrap items-center sm:justify-between gap-2 shrink-0">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    statusModalEvent &&
                    handleDeleteReservation(statusModalEvent.id, statusModalEvent.googleEventId, statusModalEvent.embarcacaoId)
                  }
                  disabled={isLoading}
                >
                  <Trash2 className="w-4 h-4" />
                  Apagar
                </Button>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setStatusModalEvent(null)}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleUpdateEventStatus}
                    disabled={isLoading || isUpdatingStatus}
                  >
                    {isUpdatingStatus ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
                    Salvar {hasGoogleEvent ? '& Sincronizar' : ''}
                  </Button>
                </div>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        );
      })()}

      {ConfirmDialogElement}

      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          body * { visibility: hidden; }
          main, main * { visibility: visible; }
          main { position: absolute; left: 0; top: 0; width: 100%; }
          .md\\:hidden, button { display: none !important; }
          aside { display: none !important; }
        }
      ` }} />
    </div>
  );
}
