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
  Search,
  Ship,
  Sparkles,
  Trash2,
  User,
  Users,
  X
} from 'lucide-react';
import { boatDB, clientDB } from '../db';
import { Cliente, Embarcacao } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import { isInternalMexicano } from '../utils/constants';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import { normalizeHHMM } from '../utils/pierForecastUtils';
import { parseAcessoriosSolicitados } from '../utils/acessoriosUtils';
import logoMarinaSrc from '../../logos/logo_marina.svg';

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

  // Identity fields (editable when Marina/Avulso or admin)
  const [tipo, setTipo] = useState<'marina' | 'avulso'>('marina');
  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [selectedClienteId, setSelectedClienteId] = useState('');
  const [boatSearch, setBoatSearch] = useState('');
  const [isSelectOpen, setIsSelectOpen] = useState(false);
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
    setBoatSearch('');
    setIsSelectOpen(false);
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

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onClose]);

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
    const term = boatSearch.toLowerCase().trim();
    return boats
      .filter((b) => {
        if (!isAdmin && !isBoatMarina(b)) return false;
        return (
          !term ||
          b.nome.toLowerCase().includes(term) ||
          (b.vaga && b.vaga.toLowerCase().includes(term)) ||
          (b.modelo && b.modelo.toLowerCase().includes(term))
        );
      })
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [boats, clients, boatSearch, isAdmin]);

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

  const handleSelectBoat = (boat: Embarcacao) => {
    setSelectedBoatId(boat.id);
    setIsSelectOpen(false);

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
    if (firstClient) {
      setSelectedClienteId(firstClient.id);
    } else {
      setSelectedClienteId('');
    }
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
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => !loading && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editar-plano-title"
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden text-slate-800 flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#B69D74]/15 text-[#B69D74] flex items-center justify-center border border-[#B69D74]/20 shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="editar-plano-title" className="text-base font-bold text-slate-900 leading-tight truncate">
                Editar Plano de Navegação
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {readOnlyBoatCode} · {readOnlyClientName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !loading && onClose()}
            disabled={loading}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-6 overflow-y-auto subtle-scrollbar text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {status === 'cancelado' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3">
              <span className="text-amber-900 font-medium">
                Este registro está marcado como <b>cancelado</b>.
              </span>
              <button
                type="button"
                onClick={() => setStatus('confirmado')}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100 transition-colors inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reativar na fila</span>
              </button>
            </div>
          )}

          {/* Section 1: Embarcação, Cliente e Data */}
          {canEditIdentity ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Tipo de Registro
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setTipo('marina')}
                      className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        tipo === 'marina'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Ship className="w-3.5 h-3.5 text-[#B69D74]" />
                      <span>Embarcação Marina</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipo('avulso')}
                      className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        tipo === 'avulso'
                          ? 'bg-white text-amber-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      <span>Visitante Avulso</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Data da Descida
                  </label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                    <input
                      type="date"
                      value={data}
                      onChange={(e) => setData(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                    />
                  </div>
                </div>
              </div>

              {tipo === 'marina' ? (
                <div className="space-y-3">
                  <div className="relative">
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Embarcação <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsSelectOpen(!isSelectOpen)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-[#B69D74]/20 shadow-xs cursor-pointer"
                    >
                      {selectedBoat ? (
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-extrabold text-slate-900">{selectedBoat.nome}</span>
                          {selectedBoat.vaga && (
                            <span className="text-[#B69D74] font-bold">• Vaga {selectedBoat.vaga}</span>
                          )}
                          {selectedBoat.modelo && (
                            <span className="text-slate-400 font-normal">({selectedBoat.modelo})</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Buscar barco por nome, vaga ou modelo...</span>
                      )}
                      <Search className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>

                    {isSelectOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                        <div className="p-2 border-b border-slate-100 bg-slate-50">
                          <input
                            type="text"
                            autoFocus
                            placeholder="Filtrar barco ou vaga..."
                            value={boatSearch}
                            onChange={(e) => setBoatSearch(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-[#B69D74]"
                          />
                        </div>
                        <div className="max-h-48 overflow-y-auto p-1 space-y-0.5 subtle-scrollbar">
                          {filteredBoats.length > 0 ? (
                            filteredBoats.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => handleSelectBoat(b)}
                                className={`w-full flex items-center justify-between p-2 rounded-lg text-xs text-left cursor-pointer transition-colors ${
                                  b.id === selectedBoatId
                                    ? 'bg-[#B69D74]/10 text-slate-900 font-bold'
                                    : 'hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <div className="truncate font-semibold">{b.nome}</div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {b.vaga && (
                                    <span className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-bold">
                                      Vaga {b.vaga}
                                    </span>
                                  )}
                                  <span className="text-[9px] font-extrabold bg-[#B69D74]/15 text-[#8f774e] px-1.5 py-0.5 rounded uppercase">
                                    Marina
                                  </span>
                                </div>
                              </button>
                            ))
                          ) : (
                            <div className="p-3 text-center text-xs text-slate-400">
                              Nenhuma embarcação encontrada.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {selectedBoat && boatOwners.length === 0 && (
                    <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200/80 space-y-2">
                      <label className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-amber-700" />
                        <span>Responsável / Condutor:</span>
                      </label>
                      <select
                        value={selectedClienteId}
                        onChange={(e) => setSelectedClienteId(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                      >
                        <option value="">Selecione o cliente responsável...</option>
                        {clients
                          .filter((c) => !isInternalMexicano(c.id) && !isInternalMexicano(c.nome))
                          .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome} {c.telefone ? `(${c.telefone})` : ''}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}

                  {selectedBoat && boatOwners.length > 0 && (
                    <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-[#B69D74]" />
                          <span>Responsável / Cotista a Bordo:</span>
                        </label>
                        <span className="text-[10px] text-slate-400">
                          {boatOwners.length > 1
                            ? `${boatOwners.length} cotistas vinculados`
                            : 'Proprietário único'}
                        </span>
                      </div>

                      {boatOwners.length === 1 ? (
                        <div className="flex items-center justify-between px-3 py-2 bg-white rounded-lg border border-slate-200 text-xs">
                          <span className="font-bold text-slate-900">{boatOwners[0].nome}</span>
                          {boatOwners[0].telefone && (
                            <span className="text-slate-500 font-medium">{boatOwners[0].telefone}</span>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {boatOwners.map((owner) => (
                            <button
                              key={owner.id}
                              type="button"
                              onClick={() => setSelectedClienteId(owner.id)}
                              className={`flex items-center justify-between p-2 rounded-lg border text-left transition-all cursor-pointer ${
                                selectedClienteId === owner.id
                                  ? 'bg-[#B69D74]/10 border-[#B69D74] text-slate-900 font-bold'
                                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                              }`}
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
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Nome do Visitante / Dono <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Nome completo do responsável"
                        value={nomeAvulso}
                        onChange={(e) => setNomeAvulso(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Telefone para Contato
                      </label>
                      <input
                        type="text"
                        placeholder="(00) 00000-0000"
                        value={telefoneAvulso}
                        onChange={(e) => setTelefoneAvulso(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Modelo ou Nome da Embarcação <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Lancha Coral 26 / Jet GTI 130"
                        value={modeloAvulso}
                        onChange={(e) => setModeloAvulso(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Tipo de Embarcação
                      </label>
                      <select
                        value={tipoAvulso}
                        onChange={(e) => setTipoAvulso(e.target.value as 'jet' | 'lancha')}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                      >
                        <option value="lancha">Lancha</option>
                        <option value="jet">Jetski</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-slate-900">{readOnlyBoatCode}</span>
                  {selectedBoat?.vaga && (
                    <span className="text-[11px] text-slate-500">· Vaga {selectedBoat.vaga}</span>
                  )}
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 uppercase">
                    {reservation.origem || 'cota'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Comandante: <b>{readOnlyClientName}</b>
                  {data ? ` · Data: ${data.split('-').reverse().join('/')}` : ''}
                </p>
              </div>
              <span className="text-[11px] text-slate-400">
                Editando informações do plano de navegação
              </span>
            </div>
          )}

          {/* Section 2: Dados do Plano de Navegação (NORMAM-211) */}
          <div className="pt-2 border-t border-slate-100 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#B69D74]" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  Plano de Navegação • NORMAM-211
                </span>
              </div>
              <span className="text-[10px] text-slate-400 font-medium">
                Dados oficiais do Anexo 4-A
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Saída Prevista
                </label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                  <input
                    type="time"
                    value={previsaoSaida}
                    onChange={(e) => setPrevisaoSaida(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Retorno Previsto
                </label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                  <input
                    type="time"
                    value={previsaoChegada}
                    onChange={(e) => setPrevisaoChegada(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">Pessoas a Bordo</label>
                  {selectedBoat?.capacidadePassageiros && (
                    <span className="text-[10px] text-slate-400">
                      Cap: {selectedBoat.capacidadePassageiros}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Users className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                  <input
                    type="number"
                    min="1"
                    max={selectedBoat?.capacidadePassageiros || 30}
                    value={pessoasABordo}
                    onChange={(e) => setPessoasABordo(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#B69D74]" />
                  <span>Destino Previsto</span>
                </label>
                <span className="text-[10px] text-slate-400">Clique para preencher rápido</span>
              </div>
              <input
                type="text"
                placeholder="Ex: Ilha do Maroto, Ilha do Rodeadouro, Ponte Presidente Dutra..."
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74] mb-2"
              />
              <div className="flex flex-wrap gap-1.5">
                {DESTINO_SUGESTOES.map((sugestao) => (
                  <button
                    key={sugestao}
                    type="button"
                    onClick={() => setDestino(sugestao)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                      destino === sugestao
                        ? 'bg-[#B69D74] text-white'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {sugestao}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Comandante / Marinheiro Condutor
                </label>
                <input
                  type="text"
                  placeholder="Nome do marinheiro ou 'O próprio cliente'"
                  value={marinheiroPiloto}
                  onChange={(e) => setMarinheiroPiloto(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#B69D74]"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Status do Plano
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'agendado' | 'confirmado' | 'cancelado')}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                >
                  <option value="confirmado">Confirmado</option>
                  <option value="agendado">Aguardando confirmação</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Operação, Combustível, Acessórios e Observações */}
          <div className="pt-2 border-t border-slate-100 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-900 block">
              Preparo de Rampa & Observações
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  <span>Combustível Prévio</span>
                </label>
                <select
                  value={combustivelModo}
                  onChange={(e) => setCombustivelModo(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                >
                  <option value="nivel_atual">Descer no Nível Atual</option>
                  <option value="tanque_cheio">Completar Tanque Cheio</option>
                  <option value="especifico">Abastecer Litros Específicos</option>
                </select>
              </div>

              {combustivelModo === 'especifico' && (
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Litros a Abastecer
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Ex: 40"
                    value={litrosAbastecer}
                    onChange={(e) => setLitrosAbastecer(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#B69D74]"
                  />
                </div>
              )}
            </div>

            {!isJet && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#B69D74]" />
                  <span>Acessórios do Passeio</span>
                </label>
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
                    <button
                      key={item.key}
                      type="button"
                      onClick={item.toggle}
                      className={`px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        item.checked
                          ? 'bg-amber-50 border-amber-300 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {item.checked && <Check className="w-3 h-3 text-amber-700" />}
                      <span>{item.label}</span>
                    </button>
                  ))}

                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-medium text-slate-600">Cad.:</span>
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={acBancos}
                      onChange={(e) => setAcBancos(e.target.value)}
                      className="w-full text-xs font-bold text-slate-900 outline-none bg-transparent text-center"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Observações do Plano / Descida
              </label>
              <textarea
                rows={2}
                placeholder="Ex: Cliente aguardando no píer, cuidados especiais na descida..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl p-3 text-xs font-medium text-slate-800 outline-none focus:border-[#B69D74]"
              />
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            {onRequestDelete && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestDelete(reservation);
                }}
                disabled={loading}
                className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir / Cancelar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleSubmit('save')}
              disabled={loading}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer shadow-xs disabled:opacity-50"
            >
              {loading && loadingAction === 'save' ? (
                <div className="w-3.5 h-3.5 border-2 border-slate-600 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 text-slate-600" />
              )}
              <span>Salvar Alterações</span>
            </button>

            <button
              type="button"
              onClick={() => handleSubmit('print')}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-[#B69D74] hover:bg-[#a38b63] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md shadow-[#B69D74]/20 transition-all cursor-pointer disabled:opacity-50"
            >
              {loading && loadingAction === 'print' ? (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>Salvar e Imprimir NORMAM</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
