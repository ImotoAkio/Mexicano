import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  Compass,
  Droplets,
  MapPin,
  Package,
  Printer,
  RotateCcw,
  Save,
  Ship,
  Sparkles,
  Trash2,
  User,
  Users,
  Loader2,
} from 'lucide-react';
import { boatDB, clientDB } from '../db';
import { Cliente, Embarcacao } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano } from '../utils/constants';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import { normalizeHHMM } from '../utils/pierForecastUtils';
import { parseAcessoriosSolicitados } from '../utils/acessoriosUtils';
import logoMarinaSrc from '../../logos/logo_marina.svg';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Badge,
  Input,
  Textarea,
  Label,
  Combobox,
  type ComboboxOption,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface EditarPlanoNavegacaoModalProps {
  isOpen: boolean;
  onClose: () => void;
  reservation: any | null;
  boats?: Embarcacao[];
  clients?: Cliente[];
  onSaved: (updatedReservation: any) => void;
  onRequestDelete?: (reservation: any) => void;
}

const DESTINO_SUGESTOES = [
  'Ilha do Rodeadouro',
  'Ilha do Maroto',
  'Ponte Presidente Dutra',
  'Orla (Petrolina / Juazeiro)'
];

export default function EditarPlanoNavegacaoModal({
  isOpen,
  onClose,
  reservation,
  boats: propBoats,
  clients: propClients,
  onSaved,
  onRequestDelete
}: EditarPlanoNavegacaoModalProps) {
  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);

  const [tipo, setTipo] = useState<'marina' | 'avulso'>('marina');
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClienteId, setSelectedClienteId] = useState('');
  const [data, setData] = useState('');

  // Avulso fields
  const [nomeAvulso, setNomeAvulso] = useState('');
  const [telefoneAvulso, setTelefoneAvulso] = useState('');
  const [modeloAvulso, setModeloAvulso] = useState('');
  const [tipoAvulso, setTipoAvulso] = useState<'jet' | 'lancha'>('lancha');

  // Navigation Plan Fields (NORMAM-211)
  const [previsaoSaida, setPrevisaoSaida] = useState('');
  const [previsaoChegada, setPrevisaoChegada] = useState('');
  const [destino, setDestino] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState<string>('2');
  const [marinheiroPiloto, setMarinheiroPiloto] = useState('');

  // Operational Prep
  const [combustivelModo, setCombustivelModo] = useState<'nivel_atual' | 'tanque_cheio' | 'especifico'>('nivel_atual');
  const [litrosAbastecer, setLitrosAbastecer] = useState('');
  const [observacoes, setObservacoes] = useState('');

  // Accessories
  const [acTenda, setAcTenda] = useState(false);
  const [acMesa, setAcMesa] = useState(false);
  const [acChurrasqueira, setAcChurrasqueira] = useState(false);
  const [acGelo, setAcGelo] = useState(false);
  const [acBancos, setAcBancos] = useState('0');
  const [hadOriginalAcessorios, setHadOriginalAcessorios] = useState(false);

  // Status
  const [status, setStatus] = useState<'agendado' | 'confirmado' | 'cancelado'>('confirmado');

  const [loading, setLoading] = useState(false);
  const [loadingAction, setLoadingAction] = useState<'save' | 'print' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const userRole = (typeof window !== 'undefined' ? localStorage.getItem('admin_role') || '' : '').toLowerCase().trim();
  const isAdmin = userRole === 'admin';

  const isMarinaOrAvulso = useMemo(() => {
    if (!reservation) return false;
    return (
      reservation.origem === 'marina' ||
      reservation.origem === 'avulso' ||
      String(reservation.id || '').startsWith('res_fila_') ||
      String(reservation.id || '').startsWith('res_marina_')
    );
  }, [reservation]);

  const canEditIdentity = isAdmin || isMarinaOrAvulso;

  useEffect(() => {
    if (!isOpen || !reservation) return;

    const allBoats = propBoats && propBoats.length > 0 ? propBoats : (boatDB.getAll() || []);
    const allClients = propClients && propClients.length > 0 ? propClients : (clientDB.getAll() || []);
    setBoats(allBoats);
    setClients(allClients);

    const isAv = reservation.origem === 'avulso' || reservation.embarcacaoId === 'embarcacao_avulsa';
    setTipo(isAv ? 'avulso' : 'marina');
    setSelectedBoatId(isAv ? '' : (reservation.embarcacaoId || ''));
    setSelectedClienteId(isAv ? '' : (reservation.clienteId || ''));
    setData(reservation.data || '');

    setNomeAvulso(reservation.nomeAvulso || '');
    setTelefoneAvulso(reservation.telefoneAvulso || '');
    setModeloAvulso(reservation.modeloAvulso || '');
    setTipoAvulso(reservation.tipoAvulso === 'jet' ? 'jet' : 'lancha');

    setPrevisaoSaida(normalizeHHMM(reservation.previsaoSaida) || '');
    setPrevisaoChegada(normalizeHHMM(reservation.previsaoChegada) || '');
    setDestino(reservation.destino || '');
    setPessoasABordo(reservation.pessoasABordo ? String(reservation.pessoasABordo) : '2');
    setMarinheiroPiloto(reservation.marinheiroPiloto || '');

    const combMode =
      reservation.combustivelInicial === 'tanque_cheio'
        ? 'tanque_cheio'
        : reservation.litrosAbastecerPrevio && Number(reservation.litrosAbastecerPrevio) > 0
          ? 'especifico'
          : 'nivel_atual';
    setCombustivelModo(combMode);
    setLitrosAbastecer(
      reservation.litrosAbastecerPrevio ? String(reservation.litrosAbastecerPrevio) : ''
    );

    const parsedAc = parseAcessoriosSolicitados(reservation.acessoriosSolicitados);
    setHadOriginalAcessorios(parsedAc !== null);
    setAcTenda(Boolean(parsedAc?.tenda));
    setAcMesa(Boolean(parsedAc?.mesa));
    setAcChurrasqueira(Boolean(parsedAc?.churrasqueira));
    setAcGelo(Boolean(parsedAc?.gelo));
    setAcBancos(parsedAc?.bancos ? String(parsedAc.bancos) : '0');

    setObservacoes(
      reservation.observações ||
        reservation.observacoes ||
        reservation.observacoesDescida ||
        ''
    );

    const st = reservation.status;
    setStatus(st === 'cancelado' ? 'cancelado' : st === 'agendado' ? 'agendado' : 'confirmado');
    setErrorMsg('');
  }, [isOpen, reservation, propBoats, propClients]);

  const isBoatMarina = (b: Embarcacao) => {
    const bEmpresas = b.empresas || ['VALE'];
    if (bEmpresas.includes('MARINA')) return true;
    return clients.some(
      (c) =>
        (c.embarcacaoId === b.id ||
          (Array.isArray(c.embarcacoes) && c.embarcacoes.some((eb) => eb.embarcacaoId === b.id)) ||
          (Array.isArray(b.donos) && b.donos.includes(c.id))) &&
        (c.empresas || ['VALE']).includes('MARINA')
    );
  };

  const filteredBoats = useMemo(() => {
    return boats
      .filter((b) => isAdmin || isBoatMarina(b))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [boats, clients, isAdmin]);

  const boatOptions: ComboboxOption[] = useMemo(() => {
    return filteredBoats.map((b) => ({
      value: b.id,
      label: b.nome,
      sublabel: [b.vaga ? `Vaga ${b.vaga}` : '', b.modelo || ''].filter(Boolean).join(' • ') || undefined,
      keywords: `${b.nome} ${b.vaga || ''} ${b.modelo || ''}`,
      badge: <Badge variant="warning" className="text-[9px] uppercase">Marina</Badge>,
    }));
  }, [filteredBoats]);

  const selectedBoat = boats.find((b) => b.id === selectedBoatId);

  const boatOwners = useMemo(() => {
    if (!selectedBoat) return [];
    const directOwners: string[] = Array.isArray(selectedBoat.donos)
      ? selectedBoat.donos.filter((id) => !isInternalMexicano(id))
      : [];
    if (
      selectedBoat.clienteId &&
      !directOwners.includes(selectedBoat.clienteId) &&
      !isInternalMexicano(selectedBoat.clienteId)
    ) {
      directOwners.push(selectedBoat.clienteId);
    }
    return clients.filter(
      (c) =>
        !isInternalMexicano(c.id) &&
        !isInternalMexicano(c.nome) &&
        (directOwners.includes(c.id) ||
          (Array.isArray(c.embarcacoes) &&
            c.embarcacoes.some((eb) => eb.embarcacaoId === selectedBoat.id)))
    );
  }, [selectedBoat, clients]);

  const handleSelectBoat = (boatId: string) => {
    setSelectedBoatId(boatId);
    const boat = boats.find((b) => b.id === boatId);
    if (!boat) {
      setSelectedClienteId('');
      return;
    }

    const owners: string[] = Array.isArray(boat.donos)
      ? boat.donos.filter((id) => !isInternalMexicano(id))
      : [];
    if (boat.clienteId && !owners.includes(boat.clienteId) && !isInternalMexicano(boat.clienteId)) {
      owners.push(boat.clienteId);
    }
    const firstClient = clients.find(
      (c) =>
        !isInternalMexicano(c.id) &&
        !isInternalMexicano(c.nome) &&
        (owners.includes(c.id) ||
          (Array.isArray(c.embarcacoes) && c.embarcacoes.some((eb) => eb.embarcacaoId === boat.id)))
    );
    setSelectedClienteId(firstClient ? firstClient.id : '');
  };

  if (!isOpen || !reservation) return null;

  const selectedClient = clients.find((c) => c.id === selectedClienteId);

  const effectiveRawTipo = (
    tipo === 'avulso'
      ? tipoAvulso
      : selectedBoat?.tipo || reservation.embarcacaoTipo || reservation.tipoAvulso || ''
  ).toLowerCase();
  const isJet = effectiveRawTipo === 'jet';

  const readOnlyBoatName =
    selectedBoat?.nome ||
    reservation.modeloAvulso ||
    reservation.barcoNome ||
    reservation.embarcacaoNome ||
    'Embarcação';
  const readOnlyBoatCode = selectedBoat
    ? getBoatCode(selectedBoat)
    : readOnlyBoatName;
  const readOnlyClientName =
    selectedClient?.nome || reservation.nomeAvulso || reservation.clienteNome || 'Cliente';

  const handleSubmit = async (action: 'save' | 'print') => {
    setErrorMsg('');

    if (canEditIdentity) {
      if (tipo === 'marina' && !selectedBoatId) {
        setErrorMsg('Selecione uma embarcação.');
        return;
      }
      if (tipo === 'avulso') {
        if (!nomeAvulso.trim()) {
          setErrorMsg('Informe o nome do visitante / dono.');
          return;
        }
        if (!modeloAvulso.trim()) {
          setErrorMsg('Informe o modelo ou nome da embarcação.');
          return;
        }
      }
      if (!data) {
        setErrorMsg('Informe a data da saída.');
        return;
      }
    }

    if (combustivelModo === 'especifico' && (!litrosAbastecer || Number(litrosAbastecer) <= 0)) {
      setErrorMsg('Informe a quantidade de litros a abastecer.');
      return;
    }

    const bancosCount = Math.max(0, Number(acBancos) || 0);
    const hasAnyAccessory = acTenda || acMesa || acChurrasqueira || acGelo || bancosCount > 0;
    const acessoriosPayload =
      !hasAnyAccessory && !hadOriginalAcessorios
        ? null
        : {
            levarAcessorios: hasAnyAccessory,
            tenda: acTenda,
            mesa: acMesa,
            churrasqueira: acChurrasqueira,
            gelo: acGelo,
            bancos: bancosCount
          };

    const payload: any = {
      previsaoSaida: normalizeHHMM(previsaoSaida) || null,
      previsaoChegada: normalizeHHMM(previsaoChegada) || null,
      destino: destino.trim() || null,
      pessoasABordo: pessoasABordo ? Math.max(1, Number(pessoasABordo) || 2) : null,
      marinheiroPiloto: marinheiroPiloto.trim() || null,
      combustivelInicial:
        combustivelModo === 'tanque_cheio'
          ? 'tanque_cheio'
          : combustivelModo === 'especifico'
            ? 'abastecer_previamente'
            : 'descer_como_esta',
      litrosAbastecerPrevio:
        combustivelModo === 'especifico' && litrosAbastecer ? String(litrosAbastecer) : null,
      acessoriosSolicitados: isJet ? null : acessoriosPayload,
      observacoes: observacoes.trim() || null,
      observacoesDescida: observacoes.trim() || null,
      status
    };

    if (canEditIdentity) {
      payload.data = data;
      payload.origem = tipo;
      payload.embarcacaoId = tipo === 'marina' ? selectedBoatId : 'embarcacao_avulsa';
      payload.clienteId =
        tipo === 'marina'
          ? selectedClienteId ||
            selectedBoat?.donos?.find((id) => !isInternalMexicano(id)) ||
            (!isInternalMexicano(selectedBoat?.clienteId) ? selectedBoat?.clienteId : null) ||
            'cliente_marina'
          : 'cliente_avulso';
      payload.nomeAvulso = tipo === 'avulso' ? nomeAvulso.trim() : null;
      payload.telefoneAvulso = tipo === 'avulso' ? telefoneAvulso.trim() || null : null;
      payload.modeloAvulso = tipo === 'avulso' ? modeloAvulso.trim() : null;
      payload.tipoAvulso = tipo === 'avulso' ? tipoAvulso : selectedBoat?.tipo || 'lancha';
    }

    setLoading(true);
    setLoadingAction(action);

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch(`/api/marina/agendamentos/${reservation.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || 'Erro ao salvar alterações do plano de navegação.');
      }

      const updated = json.reservation;

      if (action === 'print') {
        try {
          const effectiveDateStr =
            (updated?.data || data || reservation.data || '').slice(0, 10) ||
            new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
          const parts = effectiveDateStr.split('-');
          const formattedDate =
            parts.length === 3 ? `${parts[2]} / ${parts[1]} / ${parts[0]}` : effectiveDateStr;

          const effectiveClientName =
            tipo === 'avulso'
              ? nomeAvulso.trim() || 'Visitante Avulso'
              : selectedClient?.nome || updated?.clienteNome || readOnlyClientName;

          const effectiveBoatCode =
            tipo === 'avulso'
              ? modeloAvulso.trim() || 'Embarcação'
              : selectedBoat
                ? getBoatCode(selectedBoat)
                : updated?.embarcacaoNome || readOnlyBoatCode;

          const effectiveBoatType =
            effectiveRawTipo === 'jet'
              ? 'Jetski'
              : effectiveRawTipo === 'catamara'
                ? 'Catamarã'
                : 'Lancha';

          const savedLogo = localStorage.getItem('avisos_saida_customLogo');
          const savedLogoOption = localStorage.getItem('avisos_saida_logoOption');
          let effectiveLogo: string | undefined;
          if (savedLogoOption === 'empty') {
            effectiveLogo = 'empty';
          } else if (savedLogoOption === 'custom' && savedLogo) {
            effectiveLogo = savedLogo;
          } else {
            effectiveLogo = logoMarinaSrc;
          }

          const effectiveBanner =
            localStorage.getItem('avisos_saida_bannerText') || 'MARINA CLUB VELHO CHICO';

          await generateAvisoSaidaPDF(
            {
              data: formattedDate,
              nome: effectiveClientName,
              tipo: effectiveBoatType,
              nomeEmbarcacao: effectiveBoatCode,
              pessoasABordo: String(pessoasABordo || '02').padStart(2, '0'),
              destino: destino.trim() || 'Não informado',
              previsaoSaida: normalizeHHMM(previsaoSaida) || '09:00',
              previsaoChegada: normalizeHHMM(previsaoChegada) || '17:00',
              observacao: observacoes.trim() || 'Nenhuma'
            },
            {
              autoPrint: true,
              logoUrl: effectiveLogo,
              bannerText: effectiveBanner
            }
          );
        } catch (pdfErr) {
          console.error('Erro ao gerar PDF atualizado do Plano de Navegação:', pdfErr);
        }
      }

      onSaved(updated);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao atualizar plano de navegação.');
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  return (
    <Dialog
      open={isOpen && Boolean(reservation)}
      onOpenChange={(open) => {
        if (!open && !loading) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border bg-muted/40 shrink-0 pr-12">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#B69D74]/15 text-[#B69D74] flex items-center justify-center border border-[#B69D74]/25 shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base truncate">Editar Plano de Navegação</DialogTitle>
              <DialogDescription className="text-xs truncate">
                {readOnlyBoatCode} · {readOnlyClientName}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Form Body */}
        <div className="p-6 space-y-6 overflow-y-auto subtle-scrollbar text-xs flex-1 min-h-0">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {status === 'cancelado' && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
              <span className="text-amber-900 dark:text-amber-200 font-medium">
                Este registro está marcado como <b>cancelado</b>.
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setStatus('confirmado')}
                className="shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reativar na fila</span>
              </Button>
            </div>
          )}

          {/* Section 1 */}
          {canEditIdentity ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-xs font-bold">Tipo de Registro</Label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-xl border border-border">
                    <Button
                      type="button"
                      size="sm"
                      variant={tipo === 'marina' ? 'secondary' : 'ghost'}
                      onClick={() => setTipo('marina')}
                      className={cn('gap-1.5 font-bold', tipo === 'marina' && 'bg-card shadow-2xs')}
                    >
                      <Ship className="w-3.5 h-3.5 text-[#B69D74]" />
                      <span>Embarcação Marina</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={tipo === 'avulso' ? 'secondary' : 'ghost'}
                      onClick={() => setTipo('avulso')}
                      className={cn(
                        'gap-1.5 font-bold',
                        tipo === 'avulso' && 'bg-card text-amber-700 dark:text-amber-300 shadow-2xs'
                      )}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      <span>Visitante Avulso</span>
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-bold">Data da Descida</Label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <Input
                      type="date"
                      value={data}
                      onChange={(e) => setData(e.target.value)}
                      className="pl-9 text-xs"
                    />
                  </div>
                </div>
              </div>

              {tipo === 'marina' ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      Embarcação <span className="text-destructive">*</span>
                    </Label>
                    <Combobox
                      options={boatOptions}
                      value={selectedBoatId}
                      onValueChange={handleSelectBoat}
                      placeholder="Buscar barco por nome, vaga ou modelo..."
                      searchPlaceholder="Filtrar barco ou vaga..."
                      emptyText="Nenhuma embarcação encontrada."
                      clearable
                    />
                  </div>

                  {selectedBoat && boatOwners.length === 0 && (
                    <div className="bg-amber-500/10 p-3 rounded-xl border border-amber-500/30 space-y-2">
                      <Label className="text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                        <span>Responsável / Condutor:</span>
                      </Label>
                      <Select
                        value={selectedClienteId || '__none__'}
                        onValueChange={(v) => setSelectedClienteId(v === '__none__' ? '' : v)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o cliente responsável..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Selecione o cliente responsável...</SelectItem>
                          {clients
                            .filter((c) => !isInternalMexicano(c.id) && !isInternalMexicano(c.nome))
                            .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
                            .map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.nome} {c.telefone ? `(${c.telefone})` : ''}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {selectedBoat && boatOwners.length > 0 && (
                    <div className="bg-muted/50 p-3 rounded-xl border border-border space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-[11px] font-bold flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-[#B69D74]" />
                          <span>Responsável / Cotista a Bordo:</span>
                        </Label>
                        <span className="text-[10px] text-muted-foreground">
                          {boatOwners.length > 1
                            ? `${boatOwners.length} cotistas vinculados`
                            : 'Proprietário único'}
                        </span>
                      </div>

                      {boatOwners.length === 1 ? (
                        <div className="flex items-center justify-between px-3 py-2 bg-card rounded-lg border border-border text-xs">
                          <span className="font-bold text-foreground">{boatOwners[0].nome}</span>
                          {boatOwners[0].telefone && (
                            <span className="text-muted-foreground font-medium">{boatOwners[0].telefone}</span>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {boatOwners.map((owner) => (
                            <button
                              key={owner.id}
                              type="button"
                              onClick={() => setSelectedClienteId(owner.id)}
                              className={cn(
                                'flex items-center justify-between p-2 rounded-lg border text-left transition-all cursor-pointer',
                                selectedClienteId === owner.id
                                  ? 'bg-[#B69D74]/15 border-[#B69D74] text-foreground font-bold'
                                  : 'bg-card border-border text-muted-foreground hover:text-foreground'
                              )}
                            >
                              <span className="truncate">{owner.nome}</span>
                              {selectedClienteId === owner.id && (
                                <Check className="w-3.5 h-3.5 text-[#B69D74] shrink-0 ml-1.5" />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-bold">
                        Nome do Visitante / Dono <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="Nome completo do responsável"
                        value={nomeAvulso}
                        onChange={(e) => setNomeAvulso(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold">Telefone para Contato</Label>
                      <Input
                        type="text"
                        placeholder="(00) 00000-0000"
                        value={telefoneAvulso}
                        onChange={(e) => setTelefoneAvulso(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1">
                      <Label className="text-xs font-bold">
                        Modelo ou Nome da Embarcação <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="Ex: Lancha Coral 26 / Jet GTI 130"
                        value={modeloAvulso}
                        onChange={(e) => setModeloAvulso(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold">Tipo de Embarcação</Label>
                      <Select value={tipoAvulso} onValueChange={(v) => setTipoAvulso(v as 'jet' | 'lancha')}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="lancha">Lancha</SelectItem>
                          <SelectItem value="jet">Jetski</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-muted/50 border border-border flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-foreground">{readOnlyBoatCode}</span>
                  {selectedBoat?.vaga && (
                    <span className="text-[11px] text-muted-foreground">· Vaga {selectedBoat.vaga}</span>
                  )}
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {reservation.origem || 'cota'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Comandante: <b className="text-foreground">{readOnlyClientName}</b>
                  {data ? ` · Data: ${data.split('-').reverse().join('/')}` : ''}
                </p>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Editando informações do plano de navegação
              </span>
            </div>
          )}

          {/* Section 2 */}
          <div className="pt-4 border-t border-border space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#B69D74]" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Plano de Navegação • NORMAM-211
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground font-medium">
                Dados oficiais do Anexo 4-A
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Saída Prevista</Label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="time"
                    value={previsaoSaida}
                    onChange={(e) => setPrevisaoSaida(e.target.value)}
                    className="pl-9 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold">Retorno Previsto</Label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="time"
                    value={previsaoChegada}
                    onChange={(e) => setPrevisaoChegada(e.target.value)}
                    className="pl-9 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold">Pessoas a Bordo</Label>
                  {selectedBoat?.capacidadePassageiros && (
                    <span className="text-[10px] text-muted-foreground">
                      Cap: {selectedBoat.capacidadePassageiros}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Users className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="number"
                    min="1"
                    max={selectedBoat?.capacidadePassageiros || 30}
                    value={pessoasABordo}
                    onChange={(e) => setPessoasABordo(e.target.value)}
                    className="pl-9 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#B69D74]" />
                  <span>Destino Previsto</span>
                </Label>
                <span className="text-[10px] text-muted-foreground">Clique para preencher rápido</span>
              </div>
              <Input
                type="text"
                placeholder="Ex: Ilha do Maroto, Ilha do Rodeadouro, Ponte Presidente Dutra..."
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {DESTINO_SUGESTOES.map((sugestao) => (
                  <Button
                    key={sugestao}
                    type="button"
                    size="xs"
                    variant={destino === sugestao ? 'default' : 'secondary'}
                    onClick={() => setDestino(sugestao)}
                  >
                    {sugestao}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Comandante / Marinheiro Condutor</Label>
                <Input
                  type="text"
                  placeholder="Nome do marinheiro ou 'O próprio cliente'"
                  value={marinheiroPiloto}
                  onChange={(e) => setMarinheiroPiloto(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold">Status do Plano</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setStatus(v as 'agendado' | 'confirmado' | 'cancelado')}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="confirmado">Confirmado</SelectItem>
                    <SelectItem value="agendado">Aguardando confirmação</SelectItem>
                    <SelectItem value="cancelado">Cancelado</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Section 3 */}
          <div className="pt-4 border-t border-border space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-foreground block">
              Preparo de Rampa & Observações
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Combustível Prévio</span>
                </Label>
                <Select value={combustivelModo} onValueChange={(v) => setCombustivelModo(v as any)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nivel_atual">Descer no Nível Atual</SelectItem>
                    <SelectItem value="tanque_cheio">Completar Tanque Cheio</SelectItem>
                    <SelectItem value="especifico">Abastecer Litros Específicos</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {combustivelModo === 'especifico' && (
                <div className="space-y-1">
                  <Label className="text-xs font-bold">Litros a Abastecer</Label>
                  <Input
                    type="number"
                    min="1"
                    placeholder="Ex: 40"
                    value={litrosAbastecer}
                    onChange={(e) => setLitrosAbastecer(e.target.value)}
                  />
                </div>
              )}
            </div>

            {!isJet && (
              <div className="space-y-2">
                <Label className="text-xs font-bold flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#B69D74]" />
                  <span>Acessórios do Passeio</span>
                </Label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { key: 'tenda', label: 'Tenda', checked: acTenda, toggle: () => setAcTenda((v) => !v) },
                    { key: 'mesa', label: 'Mesa', checked: acMesa, toggle: () => setAcMesa((v) => !v) },
                    {
                      key: 'churrasqueira',
                      label: 'Churrasq.',
                      checked: acChurrasqueira,
                      toggle: () => setAcChurrasqueira((v) => !v)
                    },
                    { key: 'gelo', label: 'Gelo', checked: acGelo, toggle: () => setAcGelo((v) => !v) }
                  ].map((item) => (
                    <Button
                      key={item.key}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={item.toggle}
                      className={cn(
                        'justify-center gap-1.5 text-xs',
                        item.checked &&
                          'bg-amber-500/15 border-amber-500/40 text-amber-900 dark:text-amber-200 hover:bg-amber-500/20'
                      )}
                    >
                      {item.checked && <Check className="w-3 h-3" />}
                      <span>{item.label}</span>
                    </Button>
                  ))}

                  <div className="flex items-center gap-1.5 bg-card border border-input rounded-lg px-2.5 h-8">
                    <span className="text-[11px] font-medium text-muted-foreground">Cad.:</span>
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={acBancos}
                      onChange={(e) => setAcBancos(e.target.value)}
                      className="w-full text-xs font-bold text-foreground outline-none bg-transparent text-center"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Observações do Plano / Descida</Label>
              <Textarea
                rows={2}
                placeholder="Ex: Cliente aguardando no píer, cuidados especiais na descida..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
              />
            </div>
          </div>
        </div>

        <DialogFooter className="px-6 py-4 border-t border-border bg-muted/40 flex flex-row flex-wrap items-center sm:justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            {onRequestDelete && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  onClose();
                  onRequestDelete(reservation);
                }}
                disabled={loading}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir / Cancelar</span>
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={loading}>
              Cancelar
            </Button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleSubmit('save')}
              disabled={loading}
            >
              {loading && loadingAction === 'save' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Salvar Alterações</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => handleSubmit('print')}
              disabled={loading}
            >
              {loading && loadingAction === 'print' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>Salvar e Imprimir NORMAM</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
