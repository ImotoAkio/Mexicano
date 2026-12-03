import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Droplets,
  Edit2,
  Eye,
  EyeOff,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Ship,
  Trash2,
  User,
  Users,
  CheckCircle2,
} from 'lucide-react';
import { PasseiosValeAgendamento, PasseiosValeEmbarcacao } from '../../types';
import {
  addDays,
  buildWhatsappShareUrl,
  formatCurrencyBRL,
  formatDateBR,
  formatDateLongBR,
  getMarinaSyncBadge,
  getTodayBrasilia,
  PAGAMENTO_META,
  STATUS_PASSEIO_META,
} from './passeiosValeUtils';

interface PasseiosHojeTabProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  agendamentos: PasseiosValeAgendamento[];
  embarcacoes: PasseiosValeEmbarcacao[];
  onNewAgendamento: (boatId?: string) => void;
  onEditAgendamento: (ag: PasseiosValeAgendamento) => void;
  onChangeStatus: (ag: PasseiosValeAgendamento, nextStatus: PasseiosValeAgendamento['status']) => Promise<void>;
  onDeleteAgendamento: (ag: PasseiosValeAgendamento) => Promise<void>;
  onOpenPlano: (ag: PasseiosValeAgendamento) => void;
}

export default function PasseiosHojeTab({
  selectedDate,
  onSelectDate,
  agendamentos,
  embarcacoes,
  onNewAgendamento,
  onEditAgendamento,
  onChangeStatus,
  onDeleteAgendamento,
  onOpenPlano,
}: PasseiosHojeTabProps) {
  const [boatFilter, setBoatFilter] = useState<string>('todas');
  const [showRevenue, setShowRevenue] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const todayStr = getTodayBrasilia();

  const dayList = useMemo(() => {
    return agendamentos
      .filter((a) => a.data === selectedDate)
      .filter((a) => boatFilter === 'todas' || a.embarcacaoId === boatFilter)
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  }, [agendamentos, selectedDate, boatFilter]);

  const metrics = useMemo(() => {
    const activeDay = agendamentos.filter((a) => a.data === selectedDate && a.status !== 'cancelado');
    const passengers = activeDay.reduce((sum, a) => sum + (Number(a.pessoasABordo) || 0), 0);
    const sailing = activeDay.filter((a) => a.status === 'em_navegacao').length;

    const monthPrefix = selectedDate.slice(0, 7);
    const monthRevenue = agendamentos
      .filter((a) => a.data.startsWith(monthPrefix) && a.status !== 'cancelado')
      .reduce((sum, a) => sum + (Number(a.valorTotal) || 0), 0);

    return {
      totalDay: activeDay.length,
      passengers,
      sailing,
      monthRevenue,
    };
  }, [agendamentos, selectedDate]);

  const handleQuickStatus = async (ag: PasseiosValeAgendamento, nextStatus: PasseiosValeAgendamento['status']) => {
    setUpdatingId(ag.id);
    try {
      await onChangeStatus(ag, nextStatus);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Date Navigation & Primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Programação do Dia
          </h1>
          <p className="text-xs text-slate-500 capitalize">
            {formatDateLongBR(selectedDate)}
            {selectedDate === todayStr && ' · Hoje'}
          </p>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
          <div className="inline-flex items-center h-9 bg-slate-50 border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, -1))}
              className="w-8 h-full flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              title="Dia anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && onSelectDate(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-800 px-1.5 outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onSelectDate(addDays(selectedDate, 1))}
              className="w-8 h-full flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              title="Próximo dia"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {selectedDate !== todayStr && (
            <button
              type="button"
              onClick={() => onSelectDate(todayStr)}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Hoje
            </button>
          )}

          <button
            type="button"
            onClick={() => onNewAgendamento(boatFilter !== 'todas' ? boatFilter : undefined)}
            className="h-9 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Passeio</span>
          </button>
        </div>
      </div>

      {/* Compact Operational Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white px-3.5 py-3 rounded-xl border border-slate-200/90">
          <span className="text-[11px] font-medium text-slate-500 block">Passeios no dia</span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{metrics.totalDay}</span>
        </div>
        <div className="bg-white px-3.5 py-3 rounded-xl border border-slate-200/90">
          <span className="text-[11px] font-medium text-slate-500 block">Passageiros previstos</span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{metrics.passengers}</span>
        </div>
        <div className="bg-white px-3.5 py-3 rounded-xl border border-slate-200/90">
          <span className="text-[11px] font-medium text-slate-500 block">Em navegação agora</span>
          <span className="text-xl font-bold font-mono tabular-nums text-teal-700">{metrics.sailing}</span>
        </div>
        <div className="bg-white px-3.5 py-3 rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] font-medium text-slate-500 block">Receita do mês</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 truncate block">
              {showRevenue ? formatCurrencyBRL(metrics.monthRevenue) : 'R$ •••••'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowRevenue((v) => !v)}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            title={showRevenue ? 'Ocultar valor' : 'Mostrar valor'}
          >
            {showRevenue ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Embarcação Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setBoatFilter('todas')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap transition-colors cursor-pointer ${
            boatFilter === 'todas'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Todas ({agendamentos.filter((a) => a.data === selectedDate).length})
        </button>
        {embarcacoes
          .filter((b) => b.ativo)
          .map((boat) => {
            const count = agendamentos.filter((a) => a.data === selectedDate && a.embarcacaoId === boat.id).length;
            const active = boatFilter === boat.id;
            return (
              <button
                key={boat.id}
                type="button"
                onClick={() => setBoatFilter(boat.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: boat.corCalendario || '#0f766e' }}
                />
                <span>{boat.nome}</span>
                <span className={`font-mono text-[11px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                  {count}
                </span>
              </button>
            );
          })}
      </div>

      {/* Agenda Cards */}
      {dayList.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center mx-auto text-slate-400">
            <Ship className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-800">
              Nenhum passeio agendado para {formatDateBR(selectedDate)}
            </h3>
            <p className="text-xs text-slate-500">
              Toque em Novo Passeio para programar uma saída de lancha ou catamarã.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNewAgendamento(boatFilter !== 'todas' ? boatFilter : undefined)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Agendar Passeio</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {dayList.map((ag) => {
            const st = STATUS_PASSEIO_META[ag.status] || STATUS_PASSEIO_META.agendado;
            const pg = PAGAMENTO_META[ag.statusPagamento || 'pendente'];
            const marinaSync = getMarinaSyncBadge(ag);
            const isCanceled = ag.status === 'cancelado';
            const isBusy = updatingId === ag.id;

            return (
              <div
                key={ag.id}
                className={`bg-white rounded-2xl border p-4 space-y-3 transition-colors ${
                  isCanceled ? 'border-rose-200/80 opacity-75' : 'border-slate-200/90'
                }`}
              >
                {/* Top row: Boat + Time + Status */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: ag.embarcacaoCor || '#0f766e' }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">{ag.embarcacaoNome}</span>
                        <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-500" />
                          {ag.horaInicio} – {ag.horaFim}
                        </span>
                        {ag.embarcacaoSempreNaAgua !== false && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                            Sempre na água
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${st.bg} ${st.text} ${st.border}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                      {st.label}
                    </span>
                    {marinaSync && (
                      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border ${marinaSync.cls}`}>
                        {marinaSync.label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Main Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50/80 rounded-xl p-3 border border-slate-100">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Contratante & Grupo
                    </span>
                    <p className="font-bold text-slate-900 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{ag.clienteNome}</span>
                    </p>
                    <div className="flex items-center gap-2.5 text-slate-600 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {ag.pessoasABordo} pess.
                      </span>
                      {ag.clienteTelefone && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {ag.clienteTelefone}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Rota & Embarque
                    </span>
                    <p className="font-bold text-slate-900 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">{ag.rotaNome || 'Rota a definir'}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Embarque: {ag.pontoEmbarque || 'Marina Club Velho Chico'}
                      {ag.pontosParada ? ` · ${ag.pontosParada}` : ''}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Marinheiro & Cobrança
                    </span>
                    <p className="font-bold text-slate-900 truncate">
                      {ag.marinheiroNome ? `Marinheiro: ${ag.marinheiroNome}` : 'Marinheiro não definido'}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${pg.cls}`}>
                        {pg.label}
                      </span>
                      {ag.valorTotal !== undefined && ag.valorTotal !== null && (
                        <span className="font-mono font-bold text-slate-800">
                          {formatCurrencyBRL(ag.valorTotal)}
                        </span>
                      )}
                      {ag.marinaAbastecimentoLitros && Number(ag.marinaAbastecimentoLitros) > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                          <Droplets className="w-3 h-3" /> {ag.marinaAbastecimentoLitros}L
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {ag.observacoesNavegacao && (
                  <p className="text-xs text-slate-600 bg-amber-50/60 border border-amber-200/70 rounded-xl px-3 py-2">
                    <span className="font-bold text-amber-900">Info Navegação: </span>
                    {ag.observacoesNavegacao}
                  </p>
                )}

                {/* Action Bar */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenPlano(ag)}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#B69D74]" />
                      <span>Plano</span>
                    </button>

                    <a
                      href={buildWhatsappShareUrl(ag, ag.marinheiroTelefone ? 'marinheiro' : 'cliente')}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5"
                      title={ag.marinheiroTelefone ? 'Enviar programação ao marinheiro' : 'Compartilhar programação no WhatsApp'}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{ag.marinheiroTelefone ? 'Zap Marinheiro' : 'WhatsApp'}</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => onEditAgendamento(ag)}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    {!isCanceled && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onDeleteAgendamento(ag)}
                        className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Excluir ou cancelar passeio"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Quick 1-tap Status Transitions */}
                  {!isCanceled && ag.status !== 'concluido' && (
                    <div className="flex items-center gap-1.5">
                      {ag.status === 'agendado' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickStatus(ag, 'confirmado')}
                          className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmar</span>
                        </button>
                      )}
                      {(ag.status === 'agendado' || ag.status === 'confirmado') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickStatus(ag, 'em_navegacao')}
                          className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>Iniciar Saída</span>
                        </button>
                      )}
                      {ag.status === 'em_navegacao' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickStatus(ag, 'concluido')}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Concluir Passeio</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
