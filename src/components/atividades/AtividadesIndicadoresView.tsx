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
import {
  Button,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';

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
      <div className="bg-card border border-border rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={preset === item.id ? 'default' : 'outline'}
              onClick={() => applyPreset(item.id)}
              className="rounded-xl text-xs font-bold"
            >
              {item.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={dataInicio}
            onChange={(e) => {
              setPreset('custom');
              if (e.target.value) setDataInicio(e.target.value);
            }}
            className="w-auto h-9 rounded-xl bg-muted/50 text-xs font-bold"
          />
          <span className="text-xs font-semibold text-muted-foreground">até</span>
          <Input
            type="date"
            value={dataFim}
            onChange={(e) => {
              setPreset('custom');
              if (e.target.value) setDataFim(e.target.value);
            }}
            className="w-auto h-9 rounded-xl bg-muted/50 text-xs font-bold"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchMetricas}
            disabled={loading}
            className="rounded-xl text-xs font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {loading && !metricas ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Faixa de KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-card border border-border rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Taxa de Conclusão</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                  {kpis ? `${kpis.taxaConclusaoPct}%` : '--'}
                </span>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {kpis ? `${kpis.concluidas}/${kpis.total}` : ''}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {kpis?.atrasadas ? `${kpis.atrasadas} em atraso no período` : 'Sem atrasos registrados'}
              </p>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Tempo Médio Líquido</span>
                <Timer className="w-4 h-4 text-primary" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                  {formatDuration(kpis?.tempoMedioLiquidoSegundos)}
                </span>
                {kpis?.tempoMedioEstimadoSegundos && (
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    meta {formatDuration(kpis.tempoMedioEstimadoSegundos)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
                Total trabalhado: {formatDuration(kpis?.tempoTotalTrabalhadoSegundos)}
              </p>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Cumprimento de Meta</span>
                <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                  {kpis?.dentroDoEstimadoPct != null ? `${kpis.dentroDoEstimadoPct}%` : '--'}
                </span>
                {kpis?.dentroDoPrazoPct != null && (
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    prazo {kpis.dentroDoPrazoPct}%
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {kpis?.desvioEstimadoPct != null
                  ? `Desvio médio vs. estimado: ${kpis.desvioEstimadoPct > 0 ? '+' : ''}${kpis.desvioEstimadoPct}%`
                  : 'Defina tempo estimado nas rotinas para medir SLA'}
              </p>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Antes &amp; Depois / Qualidade</span>
                <Camera className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-foreground">
                  {kpis ? `${kpis.coberturaAntesDepoisPct}%` : '--'}
                </span>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {kpis ? `${kpis.totalComAntesDepois} pares` : ''}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {kpis?.aprovadas || 0} aprovadas · {kpis?.totalRefacoes || 0} refações ({kpis?.taxaRefacaoPct || 0}%)
              </p>
            </div>
          </div>

          {/* Gráficos */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  Tempo Médio Real vs. Estimado (min)
                </h3>
                <span className="text-[11px] text-muted-foreground">Top processos</span>
              </div>
              {processoChartData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-muted-foreground">
                  Conclua processos com cronômetro para visualizar o comparativo.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={processoChartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" />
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

            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  Execução Diária no Período
                </h3>
                <span className="text-[11px] text-muted-foreground">Concluídas vs. Abertas</span>
              </div>
              {diarioChartData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-muted-foreground">
                  Sem dados no período selecionado.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={diarioChartData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" />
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
          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground">
                  Desempenho por Funcionário
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground font-semibold">Ordenar:</span>
                {(
                  [
                    { id: 'concluidas', label: 'Mais concluídas' },
                    { id: 'tempoMedioSegundos', label: 'Menor tempo médio' },
                    { id: 'dentroEstimadoPct', label: 'Melhor SLA' },
                  ] as const
                ).map((s) => (
                  <Button
                    key={s.id}
                    type="button"
                    size="xs"
                    variant={sortKey === s.id ? 'default' : 'secondary'}
                    onClick={() => setSortKey(s.id)}
                    className="rounded-lg text-[11px] font-bold"
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
            </div>

            {sortedFuncionarios.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Nenhuma execução registrada por colaboradores neste período.
              </div>
            ) : (
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Funcionário</TableHead>
                    <TableHead className="text-right">Concluídas</TableHead>
                    <TableHead className="text-right">Tempo Médio</TableHead>
                    <TableHead className="text-right">Tempo Total</TableHead>
                    <TableHead className="text-right">Dentro da Meta</TableHead>
                    <TableHead className="text-right">Antes &amp; Depois</TableHead>
                    <TableHead className="text-right">Aprovadas / Refação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedFuncionarios.map((f) => (
                    <TableRow key={f.nome}>
                      <TableCell>
                        <div className="font-bold text-foreground">{f.nome}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {f.classeDestino === 'marinheiro' ? 'Marinheiro' : 'Serviços Gerais'}
                          {f.emAndamento + f.pausadas > 0 && ` · ${f.emAndamento + f.pausadas} em curso`}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-bold text-foreground">
                        {f.concluidas}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {formatDuration(f.tempoMedioSegundos)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {formatDuration(f.tempoTotalSegundos)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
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
                          <span className="text-muted-foreground">--</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {f.comAntesDepois}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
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
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Galeria de Auditoria Antes & Depois */}
          <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground">
                  Galeria Recente Antes &amp; Depois
                </h3>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Clique em um processo para abrir a conferência completa
              </span>
            </div>

            {!metricas?.galeriaAntesDepois?.length ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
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
                      className="text-left rounded-xl border border-border bg-muted/40 hover:border-primary p-3 space-y-2.5 transition cursor-pointer"
                    >
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-muted">
                          {fAntes ? (
                            <img src={fAntes.url} alt="Antes" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-muted-foreground">
                              Sem Antes
                            </div>
                          )}
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-amber-300 text-[9px] font-extrabold uppercase">
                            Antes
                          </span>
                        </div>
                        <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-muted">
                          {fDepois ? (
                            <img src={fDepois.url} alt="Depois" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-muted-foreground">
                              Sem Depois
                            </div>
                          )}
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-emerald-300 text-[9px] font-extrabold uppercase">
                            Depois
                          </span>
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-foreground truncate">
                          {atv.titulo}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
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
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-foreground">
                  Resumo por Setor da Marina
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {metricas!.porSetor.map((s) => (
                  <div
                    key={s.setor}
                    className="rounded-xl border border-border p-3 bg-muted/40"
                  >
                    <div className="text-xs font-bold text-foreground truncate">
                      {s.setor}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-muted-foreground mt-1">
                      {s.concluidas}/{s.quantidade} concluídas
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-primary dark:text-teal-400 font-bold mt-0.5">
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
