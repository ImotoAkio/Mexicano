import React, { useState, useEffect, useMemo } from 'react';
import {
  Ship, User, Sparkles, Check, AlertCircle, ArrowDownCircle,
  Compass, Printer, Clock, MapPin, Users, Loader2
} from 'lucide-react';
import { boatDB, clientDB } from '../db';
import { Embarcacao, Cliente } from '../types';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano } from '../utils/constants';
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

interface AdicionarFilaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (reserva: any) => void;
  targetDate?: string;
  allowFinancialOverride?: boolean;
}

const DESTINO_SUGESTOES = [
  'Ilha do Maroto',
  'Ilha do Rodeadouro',
  'Ponte Presidente Dutra',
  'Orla (Petrolina / Juazeiro)'
];

export default function AdicionarFilaModal({
  isOpen,
  onClose,
  onSuccess,
  targetDate,
  allowFinancialOverride = false,
}: AdicionarFilaModalProps) {
  const [tipo, setTipo] = useState<'marina' | 'avulso'>('marina');

  // Marina boat
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClienteId, setSelectedClienteId] = useState('');

  // Avulso fields
  const [nomeAvulso, setNomeAvulso] = useState('');
  const [telefoneAvulso, setTelefoneAvulso] = useState('');
  const [modeloAvulso, setModeloAvulso] = useState('');
  const [tipoAvulso, setTipoAvulso] = useState<'jet' | 'lancha'>('lancha');

  // Navigation Plan Fields (NORMAM-211)
  const [previsaoSaida, setPrevisaoSaida] = useState('');
  const [previsaoChegada, setPrevisaoChegada] = useState('17:00');
  const [destino, setDestino] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState<number | string>(2);
  const [marinheiroPiloto, setMarinheiroPiloto] = useState('');

  // Marina Operational fields
  const [combustivelModo, setCombustivelModo] = useState<'nivel_atual' | 'tanque_cheio' | 'especifico'>('nivel_atual');
  const [litrosAbastecer, setLitrosAbastecer] = useState('');
  const [observacoesDescida, setObservacoesDescida] = useState('');

  const [loading, setLoading] = useState(false);
  const [loadingAction, setLoadingAction] = useState<'save' | 'print' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [boatBlocks, setBoatBlocks] = useState<{ byBoatId: Record<string, any>; byBoatClient: Record<string, any> }>({
    byBoatId: {},
    byBoatClient: {},
  });

  const [boats, setBoats] = useState<Embarcacao[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);

  useEffect(() => {
    if (isOpen) {
      setBoats(boatDB.getAll() || []);
      setClients(clientDB.getAll() || []);
      setSelectedBoatId('');
      setSelectedClienteId('');
      setNomeAvulso('');
      setTelefoneAvulso('');
      setModeloAvulso('');
      setTipoAvulso('lancha');
      setCombustivelModo('nivel_atual');
      setLitrosAbastecer('');
      setObservacoesDescida('');
      setDestino('Ilha do Rodeadouro');
      setPessoasABordo(2);
      setMarinheiroPiloto('');
      setErrorMsg('');

      const now = new Date();
      const currentHour = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      setPrevisaoSaida(currentHour);

      const returnTime = new Date(now.getTime() + 4 * 60 * 60 * 1000);
      setPrevisaoChegada(returnTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));

      const token = localStorage.getItem('admin_token');
      if (token) {
        fetch('/api/marina/bloqueios-financeiros', {
          headers: { Authorization: `Bearer ${token}` }
        })
          .then(r => r.ok ? r.json() : null)
          .then(d => {
            if (d) setBoatBlocks({ byBoatId: d.byBoatId || {}, byBoatClient: d.byBoatClient || {} });
          })
          .catch(() => {});
      }
    }
  }, [isOpen]);

  const isBoatMarina = (b: Embarcacao) => {
    const bEmpresas = b.empresas || ['VALE'];
    if (bEmpresas.includes('MARINA')) return true;
    return clients.some(c =>
      (c.embarcacaoId === b.id ||
        (Array.isArray(c.embarcacoes) && c.embarcacoes.some(eb => eb.embarcacaoId === b.id)) ||
        (Array.isArray(b.donos) && b.donos.includes(c.id))) &&
      (c.empresas || ['VALE']).includes('MARINA')
    );
  };

  const marinaBoats = useMemo(() => {
    return boats
      .filter(b => isBoatMarina(b))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [boats, clients]);

  const boatOptions: ComboboxOption[] = useMemo(() => {
    return marinaBoats.map(b => {
      const bBlock = boatBlocks.byBoatId[b.id];
      return {
        value: b.id,
        label: b.nome,
        sublabel: [b.vaga ? `Vaga ${b.vaga}` : '', b.modelo || ''].filter(Boolean).join(' • ') || undefined,
        keywords: `${b.nome} ${b.vaga || ''} ${b.modelo || ''}`,
        badge: (
          <div className="flex items-center gap-1">
            {bBlock?.isBoatWideBlock && (
              <Badge variant="destructive" className="text-[9px] uppercase">Bloqueada</Badge>
            )}
            <Badge variant="warning" className="text-[9px] uppercase">Marina</Badge>
          </div>
        ),
      };
    });
  }, [marinaBoats, boatBlocks]);

  const selectedBoat = boats.find(b => b.id === selectedBoatId);

  const boatOwners = useMemo(() => {
    if (!selectedBoat) return [];
    const directOwners: string[] = Array.isArray(selectedBoat.donos)
      ? selectedBoat.donos.filter(id => !isInternalMexicano(id))
      : [];
    if (selectedBoat.clienteId && !directOwners.includes(selectedBoat.clienteId) && !isInternalMexicano(selectedBoat.clienteId)) {
      directOwners.push(selectedBoat.clienteId);
    }
    return clients.filter(c =>
      !isInternalMexicano(c.id) && !isInternalMexicano(c.nome) &&
      (directOwners.includes(c.id) ||
        (Array.isArray(c.embarcacoes) && c.embarcacoes.some(eb => eb.embarcacaoId === selectedBoat.id)))
    );
  }, [selectedBoat, clients]);

  const handleSelectBoat = (boatId: string) => {
    setSelectedBoatId(boatId);
    const boat = boats.find(b => b.id === boatId);
    if (!boat) {
      setSelectedClienteId('');
      setMarinheiroPiloto('');
      return;
    }

    const owners: string[] = Array.isArray(boat.donos)
      ? boat.donos.filter(id => !isInternalMexicano(id))
      : [];
    if (boat.clienteId && !owners.includes(boat.clienteId) && !isInternalMexicano(boat.clienteId)) {
      owners.push(boat.clienteId);
    }
    const firstClient = clients.find(c =>
      !isInternalMexicano(c.id) && !isInternalMexicano(c.nome) &&
      (owners.includes(c.id) || (Array.isArray(c.embarcacoes) && c.embarcacoes.some(eb => eb.embarcacaoId === boat.id)))
    );
    if (firstClient) {
      setSelectedClienteId(firstClient.id);
      setMarinheiroPiloto(firstClient.nome);
    } else {
      setSelectedClienteId('');
      setMarinheiroPiloto('');
    }

    if (boat.capacidadePassageiros) {
      setPessoasABordo(Math.min(2, boat.capacidadePassageiros));
    }
  };

  const selectedClient = clients.find(c => c.id === selectedClienteId);

  const activeBlockInfo = useMemo(() => {
    if (tipo !== 'marina' || !selectedBoatId) return null;
    if (selectedClienteId && boatBlocks.byBoatClient[`${selectedBoatId}::${selectedClienteId}`]?.blocked) {
      return boatBlocks.byBoatClient[`${selectedBoatId}::${selectedClienteId}`];
    }
    if (boatBlocks.byBoatId[selectedBoatId]?.isBoatWideBlock) {
      return boatBlocks.byBoatId[selectedBoatId];
    }
    return null;
  }, [tipo, selectedBoatId, selectedClienteId, boatBlocks]);

  const isHardBlocked = Boolean(activeBlockInfo?.blocked) && !allowFinancialOverride;

  const handleSubmit = async (action: 'save' | 'print') => {
    setErrorMsg('');

    if (isHardBlocked) {
      setErrorMsg(activeBlockInfo?.motivo || 'Embarcação bloqueada por pendência financeira.');
      return;
    }

    if (tipo === 'marina' && !selectedBoatId) {
      setErrorMsg('Selecione uma embarcação da marina.');
      return;
    }

    if (tipo === 'avulso') {
      if (!nomeAvulso.trim()) {
        setErrorMsg('Informe o nome do cliente.');
        return;
      }
      if (!modeloAvulso.trim()) {
        setErrorMsg('Informe o modelo/nome do barco.');
        return;
      }
    }

    setLoading(true);
    setLoadingAction(action);

    const payload = {
      embarcacaoId: tipo === 'marina' ? selectedBoatId : 'embarcacao_avulsa',
      clienteId: tipo === 'marina' ? (selectedClienteId || (selectedBoat?.donos?.find(id => !isInternalMexicano(id))) || (!isInternalMexicano(selectedBoat?.clienteId) ? selectedBoat?.clienteId : null) || 'cliente_marina') : 'cliente_avulso',
      origem: tipo,
      data: targetDate || undefined,
      nomeAvulso: tipo === 'avulso' ? nomeAvulso.trim() : null,
      telefoneAvulso: tipo === 'avulso' ? telefoneAvulso.trim() : null,
      modeloAvulso: tipo === 'avulso' ? modeloAvulso.trim() : null,
      tipoAvulso: tipo === 'avulso' ? tipoAvulso : (selectedBoat?.tipo || 'lancha'),
      previsaoSaida: previsaoSaida || null,
      previsaoChegada: previsaoChegada || null,
      destino: destino.trim() || 'Ilha do Rodeadouro',
      pessoasABordo: pessoasABordo ? Number(pessoasABordo) : 2,
      marinheiroPiloto: marinheiroPiloto.trim() || null,
      acessoriosSolicitados: null,
      combustivelInicial: combustivelModo === 'tanque_cheio' ? 'tanque_cheio' : combustivelModo === 'especifico' ? 'abastecer_previamente' : 'descer_como_esta',
      litrosAbastecerPrevio: combustivelModo === 'especifico' && litrosAbastecer ? litrosAbastecer : null,
      observacoesDescida: observacoesDescida.trim() || null
    };

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/marina/fila/adicionar-imediato', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Erro ao colocar barco na fila.');

      if (action === 'print') {
        try {
          const effectiveDateStr = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
            ? targetDate
            : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
          const [year, month, day] = effectiveDateStr.split('-');
          const formattedDate = `${day} / ${month} / ${year}`;

          const effectiveClientName = tipo === 'marina'
            ? (selectedClient?.nome || selectedBoat?.nome || 'Cliente')
            : (nomeAvulso.trim() || 'Visitante Avulso');

          const effectiveBoatCode = tipo === 'marina' && selectedBoat
            ? getBoatCode(selectedBoat)
            : (modeloAvulso.trim() || 'Embarcação');

          const effectiveBoatType = (tipo === 'avulso' ? tipoAvulso : selectedBoat?.tipo) === 'jet' ? 'Jetski' : 'Lancha';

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

          const effectiveBanner = localStorage.getItem('avisos_saida_bannerText') || 'MARINA CLUB VELHO CHICO';

          await generateAvisoSaidaPDF({
            data: formattedDate,
            nome: effectiveClientName,
            tipo: effectiveBoatType,
            nomeEmbarcacao: effectiveBoatCode,
            pessoasABordo: String(pessoasABordo || '02').padStart(2, '0'),
            destino: destino.trim() || 'Ilha do Rodeadouro',
            previsaoSaida: previsaoSaida || '09:00',
            previsaoChegada: previsaoChegada || '17:00',
            observacao: observacoesDescida.trim() || 'Nenhuma'
          }, {
            autoPrint: true,
            logoUrl: effectiveLogo,
            bannerText: effectiveBanner
          });
        } catch (pdfErr) {
          console.error('Erro ao gerar PDF do aviso de saída:', pdfErr);
        }
      }

      onSuccess(json.reservation);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao processar inclusão na fila.');
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  if (!isOpen) return null;

  const todayBr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !loading) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border bg-muted/40 shrink-0 pr-12">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#B69D74]/15 text-[#B69D74] flex items-center justify-center border border-[#B69D74]/25 shrink-0">
              <ArrowDownCircle className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base">Inserir Embarcação na Fila de Descida</DialogTitle>
              <DialogDescription className="text-xs">
                Inclusão imediata no trator com Plano de Navegação (NORMAM-211)
              </DialogDescription>
              {targetDate && targetDate !== todayBr && (
                <Badge variant="warning" className="mt-1.5 text-[11px]">
                  Data selecionada: {targetDate.split('-').reverse().join('/')}
                </Badge>
              )}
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

          {/* Origem Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-muted rounded-xl border border-border">
            <Button
              type="button"
              size="sm"
              variant={tipo === 'marina' ? 'secondary' : 'ghost'}
              onClick={() => setTipo('marina')}
              className={cn('gap-2 font-bold', tipo === 'marina' && 'bg-card shadow-2xs')}
            >
              <Ship className="w-4 h-4 text-[#B69D74]" />
              <span>Embarcação da Marina</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tipo === 'avulso' ? 'secondary' : 'ghost'}
              onClick={() => setTipo('avulso')}
              className={cn(
                'gap-2 font-bold',
                tipo === 'avulso' && 'bg-card text-amber-700 dark:text-amber-300 shadow-2xs'
              )}
            >
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Visitante Avulso / Rampa</span>
            </Button>
          </div>

          {/* Section 1: Embarcação e Cliente */}
          {tipo === 'marina' ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">
                  Selecione o Barco da Marina <span className="text-destructive">*</span>
                </Label>
                <Combobox
                  options={boatOptions}
                  value={selectedBoatId}
                  onValueChange={handleSelectBoat}
                  placeholder="Buscar barco por nome, vaga ou modelo..."
                  searchPlaceholder="Filtrar barco ou vaga..."
                  emptyText="Nenhuma embarcação vinculada à Marina encontrada."
                  clearable
                />
              </div>

              {selectedBoat && boatOwners.length === 0 && (
                <div className="bg-amber-500/10 p-3 rounded-xl border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>Responsável / Condutor na Descida:</span>
                    </Label>
                    <Badge variant="warning" className="text-[10px]">Sem dono vinculado</Badge>
                  </div>
                  <Select
                    value={selectedClienteId || '__none__'}
                    onValueChange={(val) => {
                      const cId = val === '__none__' ? '' : val;
                      setSelectedClienteId(cId);
                      const cli = clients.find(c => c.id === cId);
                      if (cli) setMarinheiroPiloto(cli.nome);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione o cliente responsável para este passeio..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Selecione o cliente responsável para este passeio...</SelectItem>
                      {clients
                        .filter(c => !isInternalMexicano(c.id) && !isInternalMexicano(c.nome))
                        .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
                        .map(c => (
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
                      {boatOwners.length > 1 ? `${boatOwners.length} cotistas vinculados` : 'Proprietário único'}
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
                      {boatOwners.map(owner => (
                        <button
                          key={owner.id}
                          type="button"
                          onClick={() => {
                            setSelectedClienteId(owner.id);
                            setMarinheiroPiloto(owner.nome);
                          }}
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
                    onChange={(e) => {
                      setNomeAvulso(e.target.value);
                      if (!marinheiroPiloto) setMarinheiroPiloto(e.target.value);
                    }}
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
                  <Select value={tipoAvulso} onValueChange={(v) => setTipoAvulso(v as any)}>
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

          {/* Section 2: Dados do Plano de Navegação */}
          <div className="pt-4 border-t border-border space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#B69D74]" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Plano de Navegação • NORMAM-211
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground font-medium">
                Geração automática do Anexo 4-A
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
                    max={selectedBoat?.capacidadePassageiros || 20}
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
                {DESTINO_SUGESTOES.map(sugestao => (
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

            <div className="space-y-1">
              <Label className="text-xs font-bold">Comandante / Marinheiro Condutor</Label>
              <Input
                type="text"
                placeholder="Nome do marinheiro ou 'O próprio cliente'"
                value={marinheiroPiloto}
                onChange={(e) => setMarinheiroPiloto(e.target.value)}
              />
            </div>
          </div>

          {/* Section 3: Operação da Marina */}
          <div className="pt-4 border-t border-border space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-foreground block">
              Instruções de Rampa / Trator
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Combustível Prévio</Label>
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

              {combustivelModo === 'especifico' ? (
                <div className="space-y-1">
                  <Label className="text-xs font-bold">Litros a Abastecer:</Label>
                  <Input
                    type="number"
                    placeholder="Ex: 40"
                    value={litrosAbastecer}
                    onChange={(e) => setLitrosAbastecer(e.target.value)}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label className="text-xs font-bold">Observação de Descida</Label>
                  <Input
                    type="text"
                    placeholder="Ex: Cliente aguardando no píer..."
                    value={observacoesDescida}
                    onChange={(e) => setObservacoesDescida(e.target.value)}
                  />
                </div>
              )}
            </div>

            {combustivelModo === 'especifico' && (
              <div className="space-y-1">
                <Label className="text-xs font-bold">Observação de Descida</Label>
                <Input
                  type="text"
                  placeholder="Ex: Cliente aguardando no píer..."
                  value={observacoesDescida}
                  onChange={(e) => setObservacoesDescida(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>

        {activeBlockInfo?.blocked && (
          <div className="mx-6 mb-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-900 dark:text-rose-200 space-y-2 shrink-0">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider">
                  {allowFinancialOverride
                    ? 'Alerta Financeiro — Embarcação/Cliente Inadimplente'
                    : 'Bloqueio Financeiro — Descida Impedida'}
                </div>
                <p className="text-xs font-medium mt-0.5 opacity-90">{activeBlockInfo.motivo}</p>
                {allowFinancialOverride && (
                  <p className="text-[11px] font-semibold mt-1 text-rose-800 dark:text-rose-300">
                    Movimentação liberada para a gerência da marina. Confira com o financeiro antes de autorizar a descida.
                  </p>
                )}
              </div>
            </div>
            {Array.isArray(activeBlockInfo.titulos) && activeBlockInfo.titulos.length > 0 && (
              <div className="pl-6 space-y-1">
                {activeBlockInfo.titulos.slice(0, 4).map((t: any) => (
                  <div key={t.id} className="text-[11px] bg-card/80 border border-rose-500/25 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-foreground">
                      {t.descricao} <span className="text-rose-600 dark:text-rose-400 font-normal">({t.empresa || 'Financeiro'})</span>
                    </span>
                    <span className="shrink-0 font-mono font-bold text-rose-700 dark:text-rose-400">
                      Venc. {t.dataVencimento ? t.dataVencimento.split('-').reverse().join('/') : '—'} • R$ {Number(t.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="px-6 py-4 border-t border-border bg-muted/40 flex flex-row flex-wrap items-center sm:justify-between gap-3 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleSubmit('save')}
              disabled={loading || isHardBlocked}
            >
              {loading && loadingAction === 'save' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowDownCircle className="w-4 h-4" />
              )}
              <span>{activeBlockInfo?.blocked && allowFinancialOverride ? 'Adicionar na Fila (c/ Alerta)' : 'Adicionar na Fila'}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => handleSubmit('print')}
              disabled={loading || isHardBlocked}
            >
              {loading && loadingAction === 'print' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>Adicionar e Imprimir Plano NORMAM</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
