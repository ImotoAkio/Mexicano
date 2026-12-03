import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
} from '../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getTodayBrasilia,
  PAGAMENTO_META,
  STATUS_PASSEIO_META,
} from './passeiosValeUtils';

interface PasseiosGestaoTabProps {
  agendamentos: PasseiosValeAgendamento[];
  embarcacoes: PasseiosValeEmbarcacao[];
  marinheiros: PasseiosValeMarinheiro[];
  onEditAgendamento: (ag: PasseiosValeAgendamento) => void;
}

export default function PasseiosGestaoTab({
  agendamentos,
  embarcacoes,
  marinheiros,
  onEditAgendamento,
}: PasseiosGestaoTabProps) {
  const [monthFilter, setMonthFilter] = useState<string>(() => getTodayBrasilia().slice(0, 7));
  const [boatFilter, setBoatFilter] = useState<string>('todas');
  const [marinheiroFilter, setMarinheiroFilter] = useState<string>('todos');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [pagFilter, setPagFilter] = useState<string>('todos');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agendamentos
      .filter((a) => {
        if (monthFilter && !a.data.startsWith(monthFilter)) return false;
        if (boatFilter !== 'todas' && a.embarcacaoId !== boatFilter) return false;
        if (marinheiroFilter !== 'todos' && (a.marinheiroId || '') !== marinheiroFilter) return false;
        if (statusFilter !== 'todos' && a.status !== statusFilter) return false;
        if (pagFilter !== 'todos' && (a.statusPagamento || 'pendente') !== pagFilter) return false;
        if (q) {
          const text = `${a.clienteNome} ${a.embarcacaoNome} ${a.rotaNome || ''} ${a.marinheiroNome || ''}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.data.localeCompare(a.data) || b.horaInicio.localeCompare(a.horaInicio));
  }, [agendamentos, monthFilter, boatFilter, marinheiroFilter, statusFilter, pagFilter, search]);

  const summary = useMemo(() => {
    const active = filtered.filter((a) => a.status !== 'cancelado');
    let totalPrevisto = 0;
    let totalRecebido = 0;
    let totalPendente = 0;
    let passageiros = 0;

    const byBoat = new Map<string, { nome: string; cor: string; count: number; receita: number }>();
    const byMarinheiro = new Map<string, { nome: string; count: number }>();

    for (const a of active) {
      passageiros += Number(a.pessoasABordo) || 0;
      const val = Number(a.valorTotal) || 0;
      const sinal = Number(a.valorSinal) || 0;
      totalPrevisto += val;

      if (a.statusPagamento === 'pago') {
        totalRecebido += val;
      } else if (a.statusPagamento === 'sinal_pago') {
        totalRecebido += sinal;
        totalPendente += Math.max(0, val - sinal);
      } else if (a.statusPagamento !== 'cortesia') {
        totalPendente += val;
      }

      const bEntry = byBoat.get(a.embarcacaoId) || {
        nome: a.embarcacaoNome,
        cor: a.embarcacaoCor || '#0f766e',
        count: 0,
        receita: 0,
      };
      bEntry.count += 1;
      bEntry.receita += val;
      byBoat.set(a.embarcacaoId, bEntry);

      const mName = a.marinheiroNome || 'Sem marinheiro';
      const mEntry = byMarinheiro.get(mName) || { nome: mName, count: 0 };
      mEntry.count += 1;
      byMarinheiro.set(mName, mEntry);
    }

    return {
      totalPasseios: active.length,
      passageiros,
      totalPrevisto,
      totalRecebido,
      totalPendente,
      boats: Array.from(byBoat.values()).sort((a, b) => b.count - a.count),
      sailors: Array.from(byMarinheiro.values()).sort((a, b) => b.count - a.count),
    };
  }, [filtered]);

  const handleExportCsv = () => {
    const headers = [
      'Data',
      'Saida',
      'Retorno',
      'Embarcacao',
      'Cliente',
      'Telefone',
      'Passageiros',
      'Marinheiro',
      'Rota',
      'Status',
      'Pagamento',
      'Valor Total',
      'Sinal',
    ];
    const rows = filtered.map((a) => [
      formatDateBR(a.data),
      a.horaInicio,
      a.horaFim,
      a.embarcacaoNome,
      a.clienteNome,
      a.clienteTelefone || '',
      String(a.pessoasABordo),
      a.marinheiroNome || '',
      a.rotaNome || '',
      a.status,
      a.statusPagamento || 'pendente',
      a.valorTotal !== undefined && a.valorTotal !== null ? String(a.valorTotal) : '',
      a.valorSinal !== undefined && a.valorSinal !== null ? String(a.valorSinal) : '',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `passeios-do-vale-${monthFilter || 'geral'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Gestão & Relatórios Passeios do Vale
          </h1>
          <p className="text-xs text-slate-500">
            Faturamento, ocupação por embarcação, escala de marinheiros e histórico completo
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Download className="w-4 h-4 text-teal-700" />
          <span>Exportar CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar cliente, rota ou marinheiro..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
          />
        </div>
        <input
          type="month"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 outline-none focus:bg-white focus:border-teal-600"
        />
        <select
          value={boatFilter}
          onChange={(e) => setBoatFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 outline-none focus:bg-white focus:border-teal-600"
        >
          <option value="todas">Todas embarcações</option>
          {embarcacoes.map((b) => (
            <option key={b.id} value={b.id}>{b.nome}</option>
          ))}
        </select>
        <select
          value={marinheiroFilter}
          onChange={(e) => setMarinheiroFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 outline-none focus:bg-white focus:border-teal-600"
        >
          <option value="todos">Todos marinheiros</option>
          {marinheiros.map((m) => (
            <option key={m.id} value={m.id}>{m.nome}</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 outline-none focus:bg-white focus:border-teal-600"
          >
            <option value="todos">Status</option>
            <option value="agendado">Agendado</option>
            <option value="confirmado">Confirmado</option>
            <option value="em_navegacao">Navegando</option>
            <option value="concluido">Concluído</option>
            <option value="cancelado">Cancelado</option>
          </select>
          <select
            value={pagFilter}
            onChange={(e) => setPagFilter(e.target.value)}
            className="px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 outline-none focus:bg-white focus:border-teal-600"
          >
            <option value="todos">Pgto.</option>
            <option value="pendente">Pendente</option>
            <option value="sinal_pago">Sinal</option>
            <option value="pago">Pago</option>
            <option value="cortesia">Cortesia</option>
          </select>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/90">
          <span className="text-[11px] text-slate-500 font-medium block">Passeios ativos</span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{summary.totalPasseios}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/90">
          <span className="text-[11px] text-slate-500 font-medium block">Passageiros</span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{summary.passageiros}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/90">
          <span className="text-[11px] text-slate-500 font-medium block">Previsto</span>
          <span className="text-lg font-bold font-mono tabular-nums text-slate-900">{formatCurrencyBRL(summary.totalPrevisto)}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/90">
          <span className="text-[11px] text-slate-500 font-medium block">Recebido</span>
          <span className="text-lg font-bold font-mono tabular-nums text-emerald-700">{formatCurrencyBRL(summary.totalRecebido)}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 col-span-2 lg:col-span-1">
          <span className="text-[11px] text-slate-500 font-medium block">A receber</span>
          <span className="text-lg font-bold font-mono tabular-nums text-amber-700">{formatCurrencyBRL(summary.totalPendente)}</span>
        </div>
      </div>

      {/* Breakdown */}
      {(summary.boats.length > 0 || summary.sailors.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Por Embarcação</h3>
            <div className="space-y-2">
              {summary.boats.map((b) => (
                <div key={b.nome} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.cor }} />
                    <span className="font-bold text-slate-800 truncate">{b.nome}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono shrink-0">
                    <span className="text-slate-500">{b.count}x</span>
                    <span className="font-bold text-slate-900">{formatCurrencyBRL(b.receita)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Por Marinheiro</h3>
            <div className="space-y-2">
              {summary.sailors.map((s) => (
                <div key={s.nome} className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 truncate">{s.nome}</span>
                  <span className="font-mono font-bold text-teal-700">{s.count} passeios</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Data / Horário</th>
                <th className="py-3 px-4">Embarcação</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Marinheiro / Rota</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Pagamento</th>
                <th className="py-3 px-4 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Nenhum passeio encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => {
                  const st = STATUS_PASSEIO_META[a.status] || STATUS_PASSEIO_META.agendado;
                  const pg = PAGAMENTO_META[a.statusPagamento || 'pendente'];
                  return (
                    <tr
                      key={a.id}
                      onClick={() => onEditAgendamento(a)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono">
                        <span className="font-bold text-slate-900 block">{formatDateBR(a.data)}</span>
                        <span className="text-[11px] text-slate-500">{a.horaInicio}–{a.horaFim}</span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">{a.embarcacaoNome}</td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-slate-800 block">{a.clienteNome}</span>
                        <span className="text-[11px] text-slate-400">{a.pessoasABordo} pess.</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-slate-800 block">{a.marinheiroNome || '-'}</span>
                        <span className="text-[11px] text-slate-400">{a.rotaNome || '-'}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.bg} ${st.text} ${st.border}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${pg.cls}`}>
                          {pg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                        {a.valorTotal ? formatCurrencyBRL(a.valorTotal) : '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
