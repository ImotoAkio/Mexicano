import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Clock,
  CheckCircle2,
  Camera,
  RefreshCw,
  AlertTriangle,
  Users,
  TrendingUp,
  RotateCcw,
  Award,
  Timer,
} from 'lucide-react';
import {
  AtividadeOperacional,
  AtividadesMetricasResponse,
  ClasseFuncionarioAtividade,
} from '../../types';
import { getAdminToken } from '../../db';
import {
  addDaysYmd,
  formatDateBR,
  formatDuration,
  getFotosAntes,
  getFotosDepois,
  getTodayYmd,
} from '../../utils/atividadesUtils';

type PeriodPreset = 'hoje' | '7d' | '15d' | '30d' | 'mes' | 'custom';

interface AtividadesIndicadoresViewProps {
  classeFilter: 'todas' | ClasseFuncionarioAtividade;
  onInspectAtividade: (atv: AtividadeOperacional) => void;
}

export const AtividadesIndicadoresView: React.FC<AtividadesIndicadoresViewProps> = ({
  classeFilter,
  onInspectAtividade,
}) => {
  const todayStr = getTodayYmd();
  const [preset, setPreset] = useState<PeriodPreset>('7d');
  const [dataInicio, setDataInicio] = useState<string>(() => addDaysYmd(todayStr, -6));
  const [dataFim, setDataFim] = useState<string>(todayStr);
  const [loading, setLoading] = useState<boolean>(true);
  const [metricas, setMetricas] = useState<AtividadesMetricasResponse | null>(null);
  const [sortKey, setSortKey] = useState<'concluidas' | 'tempoMedioSegundos' | 'dentroEstimadoPct'>('concluidas');

  const applyPreset = (next: PeriodPreset) => {
    setPreset(next);
    const today = getTodayYmd();
    if (next === 'hoje') {
      setDataInicio(today);
      setDataFim(today);
    } else if (next === '7d') {
      setDataInicio(addDaysYmd(today, -6));
      setDataFim(today);
    } else if (next === '15d') {
      setDataInicio(addDaysYmd(today, -14));
      setDataFim(today);
    } else if (next === '30d') {
      setDataInicio(addDaysYmd(today, -29));
      setDataFim(today);
    } else if (next === 'mes') {
      setDataInicio(`${today.slice(0, 7)}-01`);
      setDataFim(today);
    }
  };

  const fetchMetricas = useCallback(async () => {
    setLoading(true);
    try {
      const token = getAdminToken();
      const params = new URLSearchParams({
        dataInicio,
        dataFim,
      });
      if (classeFilter !== 'todas') params.set('classe', classeFilter);
      const res = await fetch(`/api/atividades-operacionais/metricas?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const json = await res.json();
        setMetricas(json);
      }
    } catch (err) {
      console.error('Erro ao carregar indicadores de atividades:', err);
    } finally {
      setLoading(false);
    }
  }, [dataInicio, dataFim, classeFilter]);

  useEffect(() => {
    fetchMetricas();
  }, [fetchMetricas]);

  const kpis = metricas?.kpis;

  const sortedFuncionarios = [...(metricas?.porFuncionario || [])].sort((a, b) => {
    if (sortKey === 'tempoMedioSegundos') {
      return (a.tempoMedioSegundos ?? 999999) - (b.tempoMedioSegundos ?? 999999);
    }
    if (sortKey === 'dentroEstimadoPct') {
      return (b.dentroEstimadoPct ?? -1) - (a.dentroEstimadoPct ?? -1);
    }
    return b.concluidas - a.concluidas;
  });

  const processoChartData = (metricas?.porProcesso || [])
    .filter((p) => p.tempoMedioRealMin != null || p.tempoMedioEstimadoMin != null)
    .slice(0, 8)
    .map((p) => ({
      name: p.titulo.length > 22 ? `${p.titulo.slice(0, 20)}…` : p.titulo,
      RealMin: p.tempoMedioRealMin ?? 0,
      EstimadoMin: p.tempoMedioEstimadoMin ?? 0,
    }));

  const diarioChartData = (metricas?.serieDiaria || []).map((d) => ({
    dia: formatDateBR(d.data).slice(0, 5),
    Concluidas: d.concluidas,
    Pendentes: Math.max(0, d.total - d.concluidas),
  }));

  return (
    <div className="space-y-5">
      {/* Barra de Período */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'hoje', label: 'Hoje' },
              { id: '7d', label: '7 dias' },
              { id: '15d', label: '15 dias' },
              { id: '30d', label: '30 dias' },
              { id: 'mes', label: 'Este mês' },
              { id: 'custom', label: 'Personalizado' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                preset === item.id
                  ? 'bg-[#186b77] text-white border-[#186b77]'
                  : 'bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dataInicio}
            onChange={(e) => {
              setPreset('custom');
              if (e.target.value) setDataInicio(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs font-bold text-slate-900 dark:text-zinc-100"
          />
          <span className="text-xs font-semibold text-slate-500">até</span>
          <input
            type="date"
            value={dataFim}
            onChange={(e) => {
              setPreset('custom');
              if (e.target.value) setDataFim(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs font-bold text-slate-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={fetchMetricas}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {loading && !metricas ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-slate-200/70 dark:bg-zinc-800 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* Faixa de KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-zinc-400">
                <span>Taxa de Conclusão</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {kpis ? `${kpis.taxaConclusaoPct}%` : '--'}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {kpis ? `${kpis.concluidas}/${kpis.total}` : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {kpis?.atrasadas ? `${kpis.atrasadas} em atraso no período` : 'Sem atrasos registrados'}
              </p>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-zinc-400">
                <span>Tempo Médio Líquido</span>
                <Timer className="w-4 h-4 text-[#186b77]" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {formatDuration(kpis?.tempoMedioLiquidoSegundos)}
                </span>
                {kpis?.tempoMedioEstimadoSegundos && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    meta {formatDuration(kpis.tempoMedioEstimadoSegundos)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                Total trabalhado: {formatDuration(kpis?.tempoTotalTrabalhadoSegundos)}
              </p>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-zinc-400">
                <span>Cumprimento de Meta</span>
                <TrendingUp className="w-4 h-4 text-sky-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {kpis?.dentroDoEstimadoPct != null ? `${kpis.dentroDoEstimadoPct}%` : '--'}
                </span>
                {kpis?.dentroDoPrazoPct != null && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    prazo {kpis.dentroDoPrazoPct}%
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {kpis?.desvioEstimadoPct != null
                  ? `Desvio médio vs. estimado: ${kpis.desvioEstimadoPct > 0 ? '+' : ''}${kpis.desvioEstimadoPct}%`
                  : 'Defina tempo estimado nas rotinas para medir SLA'}
              </p>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-zinc-400">
                <span>Antes &amp; Depois / Qualidade</span>
                <Camera className="w-4 h-4 text-amber-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {kpis ? `${kpis.coberturaAntesDepoisPct}%` : '--'}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {kpis ? `${kpis.totalComAntesDepois} pares` : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {kpis?.aprovadas || 0} aprovadas · {kpis?.totalRefacoes || 0} refações ({kpis?.taxaRefacaoPct || 0}%)
              </p>
            </div>
          </div>

          {/* Gráficos */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                  Tempo Médio Real vs. Estimado (min)
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">Top processos</span>
              </div>
              {processoChartData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-slate-500 dark:text-zinc-400">
                  Conclua processos com cronômetro para visualizar o comparativo.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={processoChartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <RechartsTooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="EstimadoMin" name="Estimado (min)" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="RealMin" name="Real Líquido (min)" fill="#186b77" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                  Execução Diária no Período
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">Concluídas vs. Abertas</span>
              </div>
              {diarioChartData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-slate-500 dark:text-zinc-400">
                  Sem dados no período selecionado.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={diarioChartData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <RechartsTooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Concluidas" name="Concluídas" stackId="a" fill="#059669" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="Pendentes" name="Não Concluídas" stackId="a" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Ranking de Desempenho por Funcionário */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#186b77]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                  Desempenho por Funcionário
                </h3>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-zinc-400 font-semibold">Ordenar:</span>
                {(
                  [
                    { id: 'concluidas', label: 'Mais concluídas' },
                    { id: 'tempoMedioSegundos', label: 'Menor tempo médio' },
                    { id: 'dentroEstimadoPct', label: 'Melhor SLA' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortKey(s.id)}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      sortKey === s.id
                        ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {sortedFuncionarios.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                Nenhuma execução registrada por colaboradores neste período.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 text-slate-600 dark:text-zinc-400 font-bold text-[11px]">
                      <th className="px-4 py-3">Funcionário</th>
                      <th className="px-4 py-3 text-right">Concluídas</th>
                      <th className="px-4 py-3 text-right">Tempo Médio</th>
                      <th className="px-4 py-3 text-right">Tempo Total</th>
                      <th className="px-4 py-3 text-right">Dentro da Meta</th>
                      <th className="px-4 py-3 text-right">Antes &amp; Depois</th>
                      <th className="px-4 py-3 text-right">Aprovadas / Refação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {sortedFuncionarios.map((f) => (
                      <tr key={f.nome} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-zinc-100">{f.nome}</div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            {f.classeDestino === 'marinheiro' ? 'Marinheiro' : 'Serviços Gerais'}
                            {f.emAndamento + f.pausadas > 0 && ` · ${f.emAndamento + f.pausadas} em curso`}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-100">
                          {f.concluidas}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          {formatDuration(f.tempoMedioSegundos)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          {formatDuration(f.tempoTotalSegundos)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {f.dentroEstimadoPct != null ? (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                f.dentroEstimadoPct >= 80
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              }`}
                            >
                              {f.dentroEstimadoPct}%
                            </span>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          {f.comAntesDepois}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                            <Award className="w-3.5 h-3.5" />
                            {f.aprovadas}
                          </span>
                          {f.refacoes > 0 && (
                            <span className="ml-2 inline-flex items-center gap-0.5 text-rose-700 dark:text-rose-400 font-bold">
                              <RotateCcw className="w-3 h-3" />
                              {f.refacoes}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Galeria de Auditoria Antes & Depois */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#186b77]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                  Galeria Recente Antes &amp; Depois
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                Clique em um processo para abrir a conferência completa
              </span>
            </div>

            {!metricas?.galeriaAntesDepois?.length ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                Nenhuma conclusão com evidência fotográfica neste período.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {metricas.galeriaAntesDepois.slice(0, 12).map((atv) => {
                  const fAntes = getFotosAntes(atv)[0];
                  const fDepois = getFotosDepois(atv)[0];
                  return (
                    <button
                      key={atv.id}
                      type="button"
                      onClick={() => onInspectAtividade(atv)}
                      className="text-left rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/40 hover:border-[#186b77] p-3 space-y-2.5 transition cursor-pointer"
                    >
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-200 dark:bg-zinc-800">
                          {fAntes ? (
                            <img src={fAntes.url} alt="Antes" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                              Sem Antes
                            </div>
                          )}
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-amber-300 text-[9px] font-extrabold uppercase">
                            Antes
                          </span>
                        </div>
                        <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-200 dark:bg-zinc-800">
                          {fDepois ? (
                            <img src={fDepois.url} alt="Depois" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                              Sem Depois
                            </div>
                          )}
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-emerald-300 text-[9px] font-extrabold uppercase">
                            Depois
                          </span>
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">
                          {atv.titulo}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-zinc-400">
                          <span className="truncate">{atv.executadoPorNome || 'Colaborador'}</span>
                          <span className="font-mono tabular-nums shrink-0 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatDuration(atv.duracaoSegundos)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Gargalos por Setor */}
          {(metricas?.porSetor?.length || 0) > 0 && (
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                  Resumo por Setor da Marina
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {metricas!.porSetor.map((s) => (
                  <div
                    key={s.setor}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-slate-50/70 dark:bg-zinc-950/40"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">
                      {s.setor}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-zinc-400 mt-1">
                      {s.concluidas}/{s.quantidade} concluídas
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#186b77] dark:text-teal-400 font-bold mt-0.5">
                      Média: {s.tempoMedioRealMin != null ? `${s.tempoMedioRealMin} min` : '--'}
                      {s.tempoMedioEstimadoMin != null ? ` (meta ${s.tempoMedioEstimadoMin}m)` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
