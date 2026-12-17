import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Calendar,
  CalendarDays,
  AlertTriangle,
  CheckCircle2,
  Search,
  ChevronDown,
  ChevronUp,
  Check,
  Send,
  Copy,
  Loader2,
  CalendarOff,
  Anchor,
  Plus,
  Wrench,
  Clock,
  MapPin,
  Users
} from 'lucide-react';
import { Embarcacao, Cliente, Reserva, LeadComercial } from '../../types';
import { boatDB, clientDB, reservationDB, onDbUpdate, syncWithRemote, getAdminToken } from '../../db';
import {
  MEXICANO_INTERNAL_CLIENT_ID,
  MEXICANO_INTERNAL_CLIENT_NAME,
  MEXICANO_INTERNAL_DISPLAY_NAME,
  isInternalMexicano
} from '../../utils/constants';
import { getBoatCode } from '../../utils/boatUtils';
import {
  BoatMexicanoQuotaInfo,
  getBoatsWithMexicanoQuota
} from '../../utils/cotaUtils';
import { createGoogleCalendarEvent } from '../../googleCalendar';
import MonthlyCalendarGenerator from '../MonthlyCalendarGenerator';
import { useMarinaClosedDates, formatClosedDateBR } from '../../hooks/useMarinaClosedDates';

export type FinalidadeComercial = 'sea_trial' | 'evento' | 'midia' | 'institucional';

export const FINALIDADE_LABELS: Record<FinalidadeComercial, string> = {
  sea_trial: 'Test Drive / Demonstração',
  evento: 'Evento Comercial',
  midia: 'Captação de Mídia / Marketing',
  institucional: 'Uso Institucional Mexicano',
};

interface EligibleBoatItem {
  boat: Embarcacao;
  quotaInfo: BoatMexicanoQuotaInfo;
}

interface SearchableEligibleBoatSelectProps {
  items: EligibleBoatItem[];
  selectedBoatId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
  loading?: boolean;
  placeholder?: string;
}

function SearchableEligibleBoatSelect({
  items,
  selectedBoatId,
  onSelect,
  disabled = false,
  loading = false,
  placeholder = 'Buscar embarcação com cota da El Mexicano...'
}: SearchableEligibleBoatSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedItem = useMemo(
    () => items.find(i => i.boat.id === selectedBoatId) || null,
    [items, selectedBoatId]
  );

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const normalizeStr = (str: string) =>
    (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const filteredItems = useMemo(() => {
    if (!search.trim()) return items;
    const q = normalizeStr(search);
    return items.filter(({ boat }) =>
      normalizeStr(boat.nome).includes(q) ||
      normalizeStr(getBoatCode(boat)).includes(q) ||
      (boat.modelo && normalizeStr(boat.modelo).includes(q))
    );
  }, [items, search]);

  return (
    <div ref={containerRef} className="relative w-full text-xs">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setIsOpen(prev => !prev);
          setSearch('');
        }}
        className={`w-full px-3 py-2.5 border rounded-xl bg-white flex items-center justify-between transition-all text-left ${
          disabled
            ? 'bg-stone-100 border-stone-200 text-stone-500 cursor-not-allowed'
            : isOpen
            ? 'border-[#2D0A16] ring-1 ring-[#2D0A16] shadow-xs cursor-pointer'
            : 'border-stone-200 hover:border-stone-400 cursor-pointer'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {loading ? (
            <div className="flex items-center gap-2 text-stone-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Carregando embarcações...</span>
            </div>
          ) : selectedItem ? (
            <>
              <span className="text-sm shrink-0">
                {selectedItem.boat.tipo === 'jet' ? '🌊' : '🚤'}
              </span>
              <span className="font-mono font-bold text-[11px] text-[#2D0A16] bg-stone-100 px-1.5 py-0.5 rounded shrink-0">
                {getBoatCode(selectedItem.boat)}
              </span>
              <span className="font-semibold text-stone-900 truncate">
                {selectedItem.boat.nome}
              </span>
              {selectedItem.boat.modelo && (
                <span className="text-[11px] text-stone-400 truncate hidden sm:inline">
                  • {selectedItem.boat.modelo}
                </span>
              )}
              <span className="ml-auto shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                {selectedItem.quotaInfo.mexicanoCount}{' '}
                {selectedItem.quotaInfo.mexicanoCount === 1 ? 'cota Mexicano' : 'cotas Mexicano'}
              </span>
            </>
          ) : (
            <span className="text-stone-400 select-none">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-stone-400 shrink-0 ml-2 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-stone-700' : ''
          }`}
        />
      </button>

      {isOpen && !disabled && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-stone-200 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in-50 zoom-in-95 duration-100">
          <div className="p-2 border-b border-stone-100 bg-stone-50/70 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por código, nome ou modelo..."
              className="w-full bg-transparent text-xs text-stone-800 placeholder-stone-400 focus:outline-hidden"
              onClick={e => e.stopPropagation()}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-stone-400 hover:text-stone-600 p-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto p-1 space-y-0.5">
            {filteredItems.length === 0 ? (
              <div className="p-4 text-center text-stone-400 text-xs">
                {search.trim()
                  ? `Nenhuma embarcação elegível encontrada para "${search}"`
                  : 'Nenhuma embarcação com cota da El Mexicano disponível'}
              </div>
            ) : (
              filteredItems.map(({ boat, quotaInfo }) => {
                const isSelected = selectedBoatId === boat.id;
                return (
                  <button
                    key={boat.id}
                    type="button"
                    onClick={() => {
                      onSelect(boat.id);
                      setIsOpen(false);
                      setSearch('');
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer text-xs ${
                      isSelected
                        ? 'bg-[#2D0A16]/5 text-[#2D0A16] font-semibold'
                        : 'text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-sm shrink-0">
                        {boat.tipo === 'jet' ? '🌊' : '🚤'}
                      </span>
                      <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 shrink-0">
                        {getBoatCode(boat)}
                      </span>
                      <span className="truncate font-medium">{boat.nome}</span>
                      {boat.modelo && (
                        <span className="text-[10px] text-stone-400 truncate hidden sm:inline">
                          ({boat.modelo})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {boat.emManutencao && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          <Wrench className="w-2.5 h-2.5" />
                          Manutenção
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 tabular-nums">
                        {quotaInfo.mexicanoCount}{' '}
                        {quotaInfo.mexicanoCount === 1 ? 'cota Mexicano' : 'cotas Mexicano'}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#2D0A16]" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

function getTodayBrasiliaISO(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function extractLeadFromObs(rawObs?: string): { leadName: string; cleanObs: string } {
  const obs = String(rawObs || '').trim();
  if (!obs) return { leadName: '', cleanObs: '' };

  let leadName = '';
  let cleanObs = obs;

  const visitMatch = obs.match(/^\[VISITA COMERCIAL\]\s*Lead:\s*([^-\n]+?)(?:\s*-\s*(.*))?$/i);
  if (visitMatch) {
    leadName = (visitMatch[1] || '').trim();
    cleanObs = (visitMatch[2] || '').trim();
    return { leadName, cleanObs };
  }

  const comMatch = obs.match(/^\[COMERCIAL:[^\]]+\]\s*(.*)$/i);
  if (comMatch) {
    const rest = (comMatch[1] || '').trim();
    const leadInline = rest.match(/^Lead:\s*([^|\n]+?)(?:\s*\|\s*(.*))?$/i);
    if (leadInline) {
      leadName = (leadInline[1] || '').trim();
      cleanObs = (leadInline[2] || '').trim();
    } else {
      cleanObs = rest;
    }
  }

  return { leadName, cleanObs };
}

export interface ComercialReservaModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialBoatId?: string | null;
  initialDate?: string | null;
  initialLead?: LeadComercial | null;
  editingReservation?: Reserva | null;
  providedBoats?: Embarcacao[];
  onSuccess?: (createdOrUpdated: Reserva[]) => void;
}

export default function ComercialReservaModal({
  isOpen,
  onClose,
  initialBoatId,
  initialDate,
  initialLead,
  editingReservation,
  providedBoats,
  onSuccess
}: ComercialReservaModalProps) {
  const isEditing = Boolean(editingReservation);

  const [allBoats, setAllBoats] = useState<Embarcacao[]>(() =>
    providedBoats && providedBoats.length > 0 ? [...providedBoats] : [...boatDB.getAll()]
  );
  const [allClients, setAllClients] = useState<Cliente[]>(() => [...clientDB.getAll()]);
  const [allReservations, setAllReservations] = useState<Reserva[]>(() => [...reservationDB.getAll()]);
  const [loadingBoats, setLoadingBoats] = useState(false);

  const [selectedBoatId, setSelectedBoatId] = useState('');
  const [ineligibleBoatNotice, setIneligibleBoatNotice] = useState<string | null>(null);
  const [finalidadeComercial, setFinalidadeComercial] = useState<FinalidadeComercial>('sea_trial');
  const [cotaUtilizada, setCotaUtilizada] = useState('');
  const [leadNome, setLeadNome] = useState('');

  const [bookingMode, setBookingMode] = useState<'single' | 'distinct'>('single');
  const [singleDate, setSingleDate] = useState(() => getTodayBrasiliaISO());
  const [distinctDates, setDistinctDates] = useState<string[]>([]);
  const [distinctInput, setDistinctInput] = useState(() => getTodayBrasiliaISO());

  const [showNavDetails, setShowNavDetails] = useState(false);
  const [previsaoSaida, setPrevisaoSaida] = useState('');
  const [previsaoChegada, setPrevisaoChegada] = useState('');
  const [destino, setDestino] = useState('');
  const [pessoasABordo, setPessoasABordo] = useState('');
  const [observacoes, setObservacoes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isSuccessState, setIsSuccessState] = useState(false);
  const [savedReservations, setSavedReservations] = useState<Reserva[]>([]);
  const [whatsappStatus, setWhatsappStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [textCopied, setTextCopied] = useState(false);

  const { closedDates: marinaDatasFechadas, getClosedDate } = useMarinaClosedDates();

  // Sync local DB data
  useEffect(() => {
    const refreshLocal = () => {
      const boatsList = providedBoats && providedBoats.length > 0 ? providedBoats : boatDB.getAll();
      setAllBoats([...boatsList]);
      setAllClients([...clientDB.getAll()]);
      setAllReservations([...reservationDB.getAll()]);
    };

    refreshLocal();
    if (isOpen && (boatDB.getAll().length === 0 || clientDB.getAll().length === 0)) {
      setLoadingBoats(true);
      syncWithRemote()
        .then(refreshLocal)
        .catch(() => {})
        .finally(() => setLoadingBoats(false));
    }

    const unsub = onDbUpdate(refreshLocal);
    return unsub;
  }, [isOpen, providedBoats]);

  const eligibleBoats = useMemo(
    () => getBoatsWithMexicanoQuota(allBoats, allClients),
    [allBoats, allClients]
  );

  // Initialize form whenever modal opens or props change
  useEffect(() => {
    if (!isOpen) return;

    setIsSuccessState(false);
    setSavedReservations([]);
    setWhatsappStatus('idle');
    setTextCopied(false);
    setErrorMsg(null);
    setIneligibleBoatNotice(null);

    const defaultDt = (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate))
      ? initialDate
      : getTodayBrasiliaISO();

    if (editingReservation) {
      const targetBoatId = editingReservation.embarcacaoId;
      const eligibleMatch = eligibleBoats.find(e => e.boat.id === targetBoatId);
      if (eligibleMatch) {
        setSelectedBoatId(eligibleMatch.boat.id);
        const rawCota = String(editingReservation.cotaUtilizada || '').trim().toUpperCase();
        setCotaUtilizada(
          rawCota && eligibleMatch.quotaInfo.mexicanoCotas.includes(rawCota)
            ? rawCota
            : eligibleMatch.quotaInfo.mexicanoCotas[0] || 'C1'
        );
      } else {
        setSelectedBoatId('');
        const boatObj = allBoats.find(b => b.id === targetBoatId);
        setIneligibleBoatNotice(
          `A embarcação ${boatObj ? boatObj.nome : targetBoatId} não possui mais cota da El Mexicano disponível.`
        );
      }

      setBookingMode('single');
      setSingleDate(String(editingReservation.data || defaultDt).slice(0, 10));
      setDistinctDates([]);
      setDistinctInput(defaultDt);

      const fin = editingReservation.finalidadeComercial;
      setFinalidadeComercial(
        fin === 'evento' || fin === 'midia' || fin === 'institucional' || fin === 'sea_trial'
          ? fin
          : 'sea_trial'
      );

      const { leadName, cleanObs } = extractLeadFromObs(
        editingReservation.observações || (editingReservation as any).observacoes
      );
      setLeadNome(leadName);
      setObservacoes(cleanObs);
      setPrevisaoSaida(editingReservation.previsaoSaida || '');
      setPrevisaoChegada(editingReservation.previsaoChegada || '');
      setDestino(editingReservation.destino || '');
      setPessoasABordo(
        editingReservation.pessoasABordo !== undefined && editingReservation.pessoasABordo !== null
          ? String(editingReservation.pessoasABordo)
          : ''
      );
      setShowNavDetails(
        Boolean(
          editingReservation.previsaoSaida ||
          editingReservation.previsaoChegada ||
          editingReservation.destino ||
          editingReservation.pessoasABordo
        )
      );
      return;
    }

    // Creation mode
    setBookingMode('single');
    setSingleDate(defaultDt);
    setDistinctDates([]);
    setDistinctInput(defaultDt);
    setPrevisaoSaida('');
    setPrevisaoChegada('');
    setDestino('');
    setPessoasABordo('');
    setObservacoes('');
    setShowNavDetails(false);
    setFinalidadeComercial('sea_trial');
    setLeadNome(initialLead?.nome || '');

    const rawBoatRef =
      initialBoatId ||
      (initialLead?.embarcacoesInteresse && initialLead.embarcacoesInteresse.length > 0
        ? initialLead.embarcacoesInteresse[0]
        : '');

    if (rawBoatRef) {
      const term = rawBoatRef.trim().toLowerCase();
      const matchedEligible =
        eligibleBoats.find(e => e.boat.id === rawBoatRef) ||
        eligibleBoats.find(e => e.boat.id.toLowerCase() === term) ||
        eligibleBoats.find(e => e.boat.nome.toLowerCase() === term) ||
        eligibleBoats.find(e => e.boat.nome.toLowerCase().includes(term));

      if (matchedEligible) {
        setSelectedBoatId(matchedEligible.boat.id);
        setCotaUtilizada(matchedEligible.quotaInfo.mexicanoCotas[0] || 'C1');
      } else {
        setSelectedBoatId('');
        setCotaUtilizada('');
        const rawBoatObj =
          allBoats.find(b => b.id === rawBoatRef) ||
          allBoats.find(b => b.nome.toLowerCase() === term || b.nome.toLowerCase().includes(term));
        if (rawBoatObj) {
          setIneligibleBoatNotice(
            `A embarcação "${rawBoatObj.nome}" não possui cota da El Mexicano disponível para reserva comercial. Selecione uma embarcação elegível abaixo.`
          );
        }
      }
    } else if (eligibleBoats.length > 0) {
      setSelectedBoatId(eligibleBoats[0].boat.id);
      setCotaUtilizada(eligibleBoats[0].quotaInfo.mexicanoCotas[0] || 'C1');
    } else {
      setSelectedBoatId('');
      setCotaUtilizada('');
    }
  }, [isOpen, editingReservation, initialBoatId, initialDate, initialLead, eligibleBoats.length]);

  const selectedEligible = useMemo(
    () => eligibleBoats.find(e => e.boat.id === selectedBoatId) || null,
    [eligibleBoats, selectedBoatId]
  );
  const selectedBoat = selectedEligible?.boat || null;

  // Keep cotaUtilizada aligned when switching boat
  useEffect(() => {
    if (!selectedEligible) return;
    const validCotas = selectedEligible.quotaInfo.mexicanoCotas;
    if (validCotas.length > 0 && !validCotas.includes(cotaUtilizada)) {
      setCotaUtilizada(validCotas[0]);
    }
  }, [selectedEligible, cotaUtilizada]);

  const targetDates = useMemo(() => {
    const raw = isEditing || bookingMode === 'single' ? [singleDate] : distinctDates;
    return Array.from(new Set(raw.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
  }, [isEditing, bookingMode, singleDate, distinctDates]);

  const closedDateConflicts = useMemo(() => {
    return targetDates
      .map(d => getClosedDate(d))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [targetDates, getClosedDate]);

  const reservationConflicts = useMemo(() => {
    if (!selectedBoatId || targetDates.length === 0) return [];
    const conflicts: Array<{ date: string; holderName: string; isCommercial: boolean; reserva: Reserva }> = [];

    for (const d of targetDates) {
      const match = allReservations.find(
        r =>
          r.embarcacaoId === selectedBoatId &&
          r.data === d &&
          r.status !== 'cancelado' &&
          (!editingReservation || r.id !== editingReservation.id)
      );
      if (match) {
        const isCommercial = isInternalMexicano(match.clienteId) || match.origem === 'comercial';
        const clientObj = allClients.find(c => c.id === match.clienteId);
        const holderName = isCommercial
          ? 'Reserva Comercial (El Mexicano)'
          : (clientObj?.nome ? getFirstTwoNames(clientObj.nome) : 'Cotista');
        conflicts.push({ date: d, holderName, isCommercial, reserva: match });
      }
    }
    return conflicts;
  }, [selectedBoatId, targetDates, allReservations, allClients, editingReservation]);

  const hasBlockingConflict = closedDateConflicts.length > 0 || reservationConflicts.length > 0;

  const handleAddDistinctDate = () => {
    if (!distinctInput || !/^\d{4}-\d{2}-\d{2}$/.test(distinctInput)) return;
    setDistinctDates(prev => (prev.includes(distinctInput) ? prev : [...prev, distinctInput].sort()));
  };

  const handleRemoveDistinctDate = (dToRemove: string) => {
    setDistinctDates(prev => prev.filter(d => d !== dToRemove));
  };

  const buildObservacoes = () => {
    const finLabel = FINALIDADE_LABELS[finalidadeComercial] || 'Uso Comercial';
    const cotaTag = cotaUtilizada ? ` • Cota ${cotaUtilizada}` : '';
    const leadPart = leadNome.trim() ? `Lead: ${leadNome.trim()}` : '';
    const notesPart = observacoes.trim();
    const detailText = [leadPart, notesPart].filter(Boolean).join(' | ');
    return `[COMERCIAL: ${finLabel}${cotaTag}]${detailText ? ` ${detailText}` : ''}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedBoat || !selectedEligible) {
      setErrorMsg('Selecione uma embarcação que possua cota da El Mexicano.');
      return;
    }

    if (targetDates.length === 0) {
      setErrorMsg(
        bookingMode === 'distinct' && !isEditing
          ? 'Adicione pelo menos uma data para realizar a reserva.'
          : 'Informe uma data válida para a reserva.'
      );
      return;
    }

    if (closedDateConflicts.length > 0) {
      const first = closedDateConflicts[0];
      setErrorMsg(
        `A Marina estará fechada em ${formatClosedDateBR(first.data)}${first.motivo ? ` (${first.motivo})` : ''}. Não é possível agendar.`
      );
      return;
    }

    if (reservationConflicts.length > 0) {
      const desc = reservationConflicts
        .map(c => `${formatClosedDateBR(c.date)} (${c.holderName})`)
        .join(', ');
      setErrorMsg(`Já existe reserva ativa nesta embarcação em: ${desc}.`);
      return;
    }

    const finalObs = buildObservacoes();
    const finalCota = cotaUtilizada || selectedEligible.quotaInfo.mexicanoCotas[0] || 'C1';
    const parsedPessoas = pessoasABordo.trim() ? Number(pessoasABordo) : undefined;

    setIsSubmitting(true);
    try {
      const results: Reserva[] = [];
      const mexClientObj = (clientDB.getById(MEXICANO_INTERNAL_CLIENT_ID) || {
        id: MEXICANO_INTERNAL_CLIENT_ID,
        nome: leadNome.trim()
          ? `${MEXICANO_INTERNAL_DISPLAY_NAME} (${leadNome.trim()})`
          : MEXICANO_INTERNAL_CLIENT_NAME,
        telefone: '',
        email: '',
        cpf: '',
        status: 'ativo' as const,
        dataCadastro: new Date().toISOString(),
      }) as Cliente;

      if (isEditing && editingReservation) {
        const updated = await reservationDB.updateAsync(editingReservation.id, {
          data: targetDates[0],
          observações: finalObs,
          finalidadeComercial,
          cotaUtilizada: finalCota,
          previsaoSaida: previsaoSaida.trim() || undefined,
          previsaoChegada: previsaoChegada.trim() || undefined,
          destino: destino.trim() || undefined,
          pessoasABordo: parsedPessoas && !isNaN(parsedPessoas) ? parsedPessoas : undefined,
        });
        results.push(updated);
      } else {
        for (const d of targetDates) {
          const payload: Omit<Reserva, 'id' | 'createdAt'> = {
            embarcacaoId: selectedBoat.id,
            clienteId: MEXICANO_INTERNAL_CLIENT_ID,
            data: d,
            periodo: 'dia_inteiro',
            observações: finalObs,
            status: 'agendado',
            statusMarina: 'agendado',
            origem: 'comercial',
            finalidadeComercial,
            cotaUtilizada: finalCota,
            previsaoSaida: previsaoSaida.trim() || undefined,
            previsaoChegada: previsaoChegada.trim() || undefined,
            destino: destino.trim() || undefined,
            pessoasABordo: parsedPessoas && !isNaN(parsedPessoas) ? parsedPessoas : undefined,
            somRetirado: false,
            somTesteSaida: 'nao_realizado',
            somTesteRetorno: 'nao_realizado',
          };

          const created = await reservationDB.createAsync(payload);
          let finalSaved = created;

          try {
            const gResult = await createGoogleCalendarEvent(selectedBoat, mexClientObj, payload);
            if (gResult?.eventId) {
              finalSaved = await reservationDB
                .updateAsync(created.id, { googleEventId: gResult.eventId })
                .catch(() => created);
            }
          } catch (gErr) {
            console.warn('Google Calendar sync skipped:', gErr);
          }

          results.push(finalSaved);
        }

        // Atualiza etapa e timeline do lead se veio do CRM
        if (initialLead?.id && targetDates[0]) {
          try {
            const token = getAdminToken() || localStorage.getItem('admin_token') || '';
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            };
            await fetch(`/api/leads/${initialLead.id}/etapa`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({
                etapaFunil: 'visita_agendada',
                dataVisitaAgendada: `${targetDates[0]}T10:00:00`,
              }),
            });

            const dataBr = formatClosedDateBR(targetDates[0]);
            await fetch(`/api/leads/${initialLead.id}/timeline`, {
              method: 'POST',
              headers,
              body: JSON.stringify({
                tipo: 'visita',
                titulo: 'Reserva Comercial Agendada na Marina',
                descricao: `Reserva criada para ${dataBr} na embarcação ${selectedBoat.nome} (Cota ${finalCota}).${observacoes.trim() ? ` Obs: ${observacoes.trim()}` : ''}`,
                autorNome: 'Comercial',
              }),
            });
          } catch (leadErr) {
            console.warn('Falha ao atualizar timeline do lead:', leadErr);
          }
        }
      }

      setSavedReservations(results);
      onSuccess?.(results);
      setIsSuccessState(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível salvar a reserva comercial.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildShareText = () => {
    if (!selectedBoat) return '';
    const datesFormatted = targetDates.map(formatClosedDateBR).join(', ');
    const finLabel = FINALIDADE_LABELS[finalidadeComercial] || 'Uso Comercial';
    const leadLine = leadNome.trim() ? `👤 *Lead / Interessado:* ${leadNome.trim()}\n` : '';
    const obsLine = observacoes.trim() || finLabel;
    return (
      `⛵ *RESERVA COMERCIAL — EL MEXICANO* ⛵\n` +
      `---------------------------------\n` +
      `🚤 *Embarcação:* ${getBoatCode(selectedBoat)} — ${selectedBoat.nome.toUpperCase()}\n` +
      `🏷️ *Cota Utilizada:* ${cotaUtilizada || 'Estoque El Mexicano'}\n` +
      `🎯 *Finalidade:* ${finLabel}\n` +
      leadLine +
      `📅 *Data(s):* ${datesFormatted}\n` +
      `⏱️ *Período:* Dia Inteiro\n` +
      `📝 *Observações:* ${obsLine}\n` +
      `---------------------------------\n` +
      `_Agenda Náutica El Mexicano_`
    );
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildShareText());
      setTextCopied(true);
      setTimeout(() => setTextCopied(false), 2500);
    } catch {
      setTextCopied(false);
    }
  };

  const handleWhatsAppExport = async (base64: string, boat: Embarcacao) => {
    if (!boat.whatsappGroupId) {
      alert('Grupo de WhatsApp não configurado para esta embarcação.');
      return;
    }
    setWhatsappStatus('sending');
    try {
      const token = getAdminToken() || localStorage.getItem('admin_token') || '';
      const datesFormatted = targetDates.map(formatClosedDateBR).join(', ');
      const res = await fetch('/api/whatsapp/send-calendar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          base64Image: base64,
          groupId: boat.whatsappGroupId,
          boatName: boat.nome,
          clientName: leadNome.trim()
            ? `${MEXICANO_INTERNAL_DISPLAY_NAME} (${leadNome.trim()})`
            : MEXICANO_INTERNAL_DISPLAY_NAME,
          dates: datesFormatted,
          caption: buildShareText(),
        }),
      });
      if (res.ok) {
        setWhatsappStatus('sent');
      } else {
        setWhatsappStatus('error');
      }
    } catch {
      setWhatsappStatus('error');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Tela de Sucesso
  if (isSuccessState && selectedBoat) {
    const datesFormatted = targetDates.map(formatClosedDateBR).join(', ');
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl shadow-2xl border border-stone-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 my-auto"
          onClick={e => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between shrink-0 bg-stone-50/70">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  {isEditing ? 'Reserva Comercial Atualizada!' : 'Reserva Comercial Confirmada!'}
                </h3>
                <p className="text-[11px] text-stone-500">
                  {getBoatCode(selectedBoat)} • {selectedBoat.nome} • Cota {cotaUtilizada} • {datesFormatted}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg hover:bg-stone-200 text-stone-400 hover:text-stone-700 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto flex-1 subtle-scrollbar">
            <div className="p-4 rounded-xl border bg-stone-50/80 border-stone-200/90 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#2D0A16]/10 text-[#2D0A16] flex items-center justify-center shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-bold text-stone-900 text-xs block">
                    Notificação do Grupo no WhatsApp
                  </span>
                  <p className="text-[11px] text-stone-500 mt-0.5">
                    {!selectedBoat.whatsappGroupId
                      ? 'Grupo de WhatsApp não vinculado no cadastro desta embarcação.'
                      : whatsappStatus === 'idle'
                      ? `Calendário atualizado com ${savedReservations.length} ${savedReservations.length === 1 ? 'data reservada' : 'datas reservadas'} pela cota El Mexicano.`
                      : whatsappStatus === 'sending'
                      ? 'Enviando calendário ao grupo...'
                      : whatsappStatus === 'sent'
                      ? 'Calendário e resumo enviados ao grupo com sucesso!'
                      : 'Falha ao enviar ao WhatsApp. Verifique a conexão da instância.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="px-3 py-2 border border-stone-200 hover:bg-stone-100 rounded-xl text-stone-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {textCopied ? 'Copiado!' : 'Copiar Texto'}
                </button>

                {selectedBoat.whatsappGroupId && (
                  <button
                    type="button"
                    onClick={() => {
                      const canvas = document.querySelector('#comercial-reserva-success-calendar-container canvas') as HTMLCanvasElement;
                      if (canvas) {
                        handleWhatsAppExport(canvas.toDataURL('image/png'), selectedBoat);
                      } else {
                        alert('Aguarde o carregamento do calendário para enviar.');
                      }
                    }}
                    disabled={whatsappStatus === 'sending'}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer flex items-center gap-2 shadow-xs ${
                      whatsappStatus === 'sent'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-[#2D0A16] hover:bg-[#3B0D1E] text-white'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    {whatsappStatus === 'sending'
                      ? 'Enviando...'
                      : whatsappStatus === 'sent'
                      ? 'Enviar Novamente'
                      : 'Enviar Calendário ao Grupo'}
                  </button>
                )}
              </div>
            </div>

            <div
              id="comercial-reserva-success-calendar-container"
              className="p-1 border border-stone-200 rounded-xl bg-white shadow-xs overflow-hidden"
            >
              <MonthlyCalendarGenerator
                initialBoatId={selectedBoat.id}
                initialDate={targetDates[0]}
                autoExport={false}
                providedBoats={allBoats}
                providedReservations={reservationDB.getAll()}
                marinaDatasFechadas={marinaDatasFechadas}
                clientName={MEXICANO_INTERNAL_DISPLAY_NAME}
                reservationDates={datesFormatted}
              />
            </div>
          </div>

          <div className="flex justify-end p-4 border-t border-stone-100 bg-stone-50/60 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-[#2D0A16] hover:bg-[#3B0D1E] text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-stone-200/90 w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#2D0A16]/10 text-[#2D0A16] flex items-center justify-center">
              <CalendarDays className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-900">
                {isEditing ? 'Editar Reserva Comercial' : 'Nova Reserva — Cota El Mexicano'}
              </h3>
              <p className="text-[11px] text-stone-500">
                Exclusivo para embarcações com cota ativa da El Mexicano
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg hover:bg-stone-100 text-stone-400 hover:text-stone-700 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0 subtle-scrollbar text-xs">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-snug font-medium">{errorMsg}</span>
              </div>
            )}

            {ineligibleBoatNotice && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-snug">{ineligibleBoatNotice}</span>
              </div>
            )}

            {eligibleBoats.length === 0 && !loadingBoats ? (
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 text-center space-y-1.5">
                <Anchor className="w-6 h-6 text-stone-400 mx-auto" />
                <p className="font-semibold text-stone-800">Nenhuma embarcação elegível no momento</p>
                <p className="text-[11px] text-stone-500">
                  Apenas embarcações administradas pela Vale com cotas disponíveis da El Mexicano podem ser reservadas pelo Comercial.
                </p>
              </div>
            ) : (
              <>
                {/* 1. Embarcação Elegível */}
                <div className="space-y-1.5">
                  <label className="font-semibold text-stone-700 block">
                    Embarcação (Cotas El Mexicano) <span className="text-rose-500">*</span>
                  </label>
                  <SearchableEligibleBoatSelect
                    items={eligibleBoats}
                    selectedBoatId={selectedBoatId}
                    onSelect={id => {
                      setSelectedBoatId(id);
                      setIneligibleBoatNotice(null);
                      setErrorMsg(null);
                    }}
                    disabled={isEditing}
                    loading={loadingBoats}
                  />
                  {selectedBoat?.emManutencao && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2 mt-1.5">
                      <Wrench className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-snug">
                        <span className="font-bold block">Aviso de Manutenção</span>
                        <span>Esta embarcação está marcada como em manutenção. Confirme a liberação com a Marina antes da saída.</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Titularidade & Uso Comercial */}
                {selectedEligible && (
                  <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Anchor className="w-4 h-4 text-[#2D0A16] shrink-0" />
                        <div>
                          <span className="font-bold text-stone-900 block">
                            El Mexicano — Direito de Uso Comercial
                          </span>
                          <span className="text-[10px] text-stone-500">
                            Cotas da El Mexicano neste barco:{' '}
                            <strong className="text-stone-700">
                              {selectedEligible.quotaInfo.mexicanoCotas.join(', ')}
                            </strong>
                          </span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#2D0A16]/10 text-[#2D0A16] shrink-0">
                        {selectedEligible.quotaInfo.mexicanoCount}/{selectedEligible.quotaInfo.totalCotas} cotas
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block mb-1">
                          Finalidade do Uso
                        </label>
                        <select
                          value={finalidadeComercial}
                          onChange={e => setFinalidadeComercial(e.target.value as FinalidadeComercial)}
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                        >
                          <option value="sea_trial">Test Drive / Demonstração</option>
                          <option value="evento">Evento Comercial</option>
                          <option value="midia">Captação de Mídia / Marketing</option>
                          <option value="institucional">Uso Institucional Mexicano</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block mb-1">
                          Cota Utilizada
                        </label>
                        <select
                          value={cotaUtilizada}
                          onChange={e => setCotaUtilizada(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-hidden focus:border-[#2D0A16] cursor-pointer"
                        >
                          {selectedEligible.quotaInfo.mexicanoCotas.map(code => (
                            <option key={code} value={code}>
                              {code} (Cota El Mexicano)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block mb-1">
                        Lead / Interessado {finalidadeComercial === 'sea_trial' ? '(Recomendado)' : '(Opcional)'}
                      </label>
                      <input
                        type="text"
                        value={leadNome}
                        onChange={e => setLeadNome(e.target.value)}
                        placeholder="Ex: Carlos Eduardo Silva"
                        className="w-full h-9 px-3 rounded-lg border border-stone-200 bg-white text-xs text-stone-800 placeholder-stone-400 focus:outline-hidden focus:border-[#2D0A16]"
                      />
                    </div>
                  </div>
                )}

                {/* 3. Datas da Reserva */}
                <div className="space-y-2">
                  {!isEditing && (
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold text-stone-700">
                        Data(s) da Reserva <span className="text-rose-500">*</span>
                      </label>
                      <div className="inline-flex rounded-lg border border-stone-200 p-0.5 bg-stone-50">
                        <button
                          type="button"
                          onClick={() => setBookingMode('single')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            bookingMode === 'single'
                              ? 'bg-[#2D0A16] text-white'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          Um Dia
                        </button>
                        <button
                          type="button"
                          onClick={() => setBookingMode('distinct')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            bookingMode === 'distinct'
                              ? 'bg-[#2D0A16] text-white'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          Dias Distintos
                        </button>
                      </div>
                    </div>
                  )}

                  {isEditing || bookingMode === 'single' ? (
                    <div>
                      {isEditing && (
                        <label className="font-semibold text-stone-700 block mb-1">
                          Data da Reserva <span className="text-rose-500">*</span>
                        </label>
                      )}
                      <input
                        type="date"
                        required
                        value={singleDate}
                        onChange={e => setSingleDate(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-stone-200 bg-white text-xs text-stone-900 focus:outline-hidden focus:border-[#2D0A16]"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="date"
                          value={distinctInput}
                          onChange={e => setDistinctInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddDistinctDate();
                            }
                          }}
                          className="flex-1 h-9 px-3 rounded-xl border border-stone-200 bg-white text-xs text-stone-900 focus:outline-hidden focus:border-[#2D0A16]"
                        />
                        <button
                          type="button"
                          onClick={handleAddDistinctDate}
                          className="h-9 px-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Adicionar</span>
                        </button>
                      </div>

                      {distinctDates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-stone-50 border border-stone-200">
                          {distinctDates.map(dStr => (
                            <span
                              key={dStr}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-[11px] font-medium text-stone-800"
                            >
                              {formatClosedDateBR(dStr)}
                              <button
                                type="button"
                                onClick={() => handleRemoveDistinctDate(dStr)}
                                className="text-stone-400 hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Banners de Validação de Conflito / Marina Fechada */}
                {closedDateConflicts.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
                    <CalendarOff className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug space-y-0.5">
                      <span className="font-bold block">Marina Fechada — Reserva Bloqueada:</span>
                      {closedDateConflicts.map(cd => (
                        <div key={cd.data}>
                          • {formatClosedDateBR(cd.data)}: {cd.motivo || 'Fechamento programado pelo administrador.'}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {reservationConflicts.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug space-y-0.5">
                      <span className="font-bold block">Conflito de Agenda — Data Ocupada:</span>
                      {reservationConflicts.map(cf => (
                        <div key={cf.date}>
                          • {formatClosedDateBR(cf.date)}: Reservada por <strong>{cf.holderName}</strong>.
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!hasBlockingConflict && selectedBoatId && targetDates.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="text-[11px] font-medium">
                      Embarcação disponível nas {targetDates.length === 1 ? 'data selecionada' : `${targetDates.length} datas selecionadas`}.
                    </span>
                  </div>
                )}

                {/* 4. Detalhes Opcionais da Saída */}
                <div className="border border-stone-200/80 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowNavDetails(prev => !prev)}
                    className="w-full px-3.5 py-2.5 bg-stone-50/70 hover:bg-stone-100/70 flex items-center justify-between text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                  >
                    <span>Detalhes opcionais de saída (horário, destino, passageiros)</span>
                    {showNavDetails ? (
                      <ChevronUp className="w-4 h-4 text-stone-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-stone-400" />
                    )}
                  </button>
                  {showNavDetails && (
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-stone-100 bg-white">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-stone-500 flex items-center gap-1 mb-1">
                          <Clock className="w-3 h-3" /> Previsão Saída
                        </label>
                        <input
                          type="time"
                          value={previsaoSaida}
                          onChange={e => setPrevisaoSaida(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-stone-500 flex items-center gap-1 mb-1">
                          <Clock className="w-3 h-3" /> Previsão Retorno
                        </label>
                        <input
                          type="time"
                          value={previsaoChegada}
                          onChange={e => setPrevisaoChegada(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-stone-500 flex items-center gap-1 mb-1">
                          <MapPin className="w-3 h-3" /> Destino / Roteiro
                        </label>
                        <input
                          type="text"
                          value={destino}
                          onChange={e => setDestino(e.target.value)}
                          placeholder="Ex: Ilha do Rodeadouro"
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-stone-500 flex items-center gap-1 mb-1">
                          <Users className="w-3 h-3" /> Pessoas a Bordo
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={pessoasABordo}
                          onChange={e => setPessoasABordo(e.target.value)}
                          placeholder="Ex: 4"
                          className="w-full h-9 px-2.5 rounded-lg border border-stone-200 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. Observações */}
                <div>
                  <label className="font-semibold text-stone-700 block mb-1">
                    Observações <span className="text-stone-400 font-normal">(opcional)</span>
                  </label>
                  <textarea
                    value={observacoes}
                    onChange={e => setObservacoes(e.target.value)}
                    rows={2}
                    placeholder="Ex: Demonstração com cliente interessado na cota C2..."
                    className="w-full p-2.5 rounded-xl border border-stone-200 text-xs focus:outline-hidden focus:border-[#2D0A16] resize-none"
                  />
                </div>
              </>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-stone-100 bg-stone-50/70 flex justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-stone-200 rounded-xl text-stone-600 hover:bg-stone-100 cursor-pointer font-semibold text-xs transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                !selectedBoat ||
                targetDates.length === 0 ||
                hasBlockingConflict
              }
              className="px-4 py-2 bg-[#2D0A16] hover:bg-[#3B0D1E] text-white rounded-xl cursor-pointer font-semibold text-xs shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isSubmitting
                  ? 'Salvando...'
                  : isEditing
                  ? 'Salvar Alterações'
                  : 'Confirmar Reserva'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
