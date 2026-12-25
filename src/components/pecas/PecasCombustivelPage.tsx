import React, { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import {
  Droplets,
  FileText,
  Printer,
  RefreshCw,
  CheckCircle2,
  Clock,
  Loader2,
  Wrench,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from "lucide-react";
import { getAdminToken } from "../../db";
import { formatDateBR, getCanonicalFuelDate, getFuelLiters, getFuelObservation } from "../../utils/fuelTransactionUtils";
import { printPartnerFuelInvoice } from "../FuelPartnerInvoicesTab";
import { PECAS_SERVICOS_CLIENT_NAME } from "../../utils/constants";
import type { FaturaCombustivel } from "../../types";
import {
  PageHeader,
  KpiCard,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Button,
  Badge,
  EmptyState,
  toast,
} from "@/components/ui";

const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function PecasCombustivelPage() {
  const [loading, setLoading] = useState(true);
  const [abastecimentos, setAbastecimentos] = useState<any[]>([]);
  const [faturas, setFaturas] = useState<FaturaCombustivel[]>([]);
  const [precoPadrao, setPrecoPadrao] = useState<number>(9);
  const [expandedFaturaId, setExpandedFaturaId] = useState<string | null>(null);
  const [resumo, setResumo] = useState({
    totalLitros: 0,
    litrosAberto: 0,
    litrosPago: 0,
    totalAberto: 0,
    totalPago: 0,
    qtdRegistros: 0,
    qtdFaturasAbertas: 0,
  });

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch("/api/fuel/parceiro/pecas_servicos", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message || "Falha ao carregar abastecimentos.");
      }
      const json = await res.json();
      setAbastecimentos(json.abastecimentos || []);
      setFaturas(json.faturas || []);
      if (json.precoPadraoLitro) setPrecoPadrao(Number(json.precoPadraoLitro));
      if (json.resumo) setResumo(json.resumo);
    } catch (err: any) {
      if (!silent) toast.error(err?.message || "Erro ao carregar combustível.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const socket = io({ transports: ["websocket", "polling"] });
    const handleRefresh = () => {
      void loadData(true);
    };
    socket.on("finance_updated", handleRefresh);
    socket.on("fuel_faturas_updated", handleRefresh);
    return () => {
      socket.off("finance_updated", handleRefresh);
      socket.off("fuel_faturas_updated", handleRefresh);
      socket.disconnect();
    };
  }, [loadData]);

  const resolveBoatName = (boatId?: string | null, fallback?: string): string => {
    if (boatId) {
      const found = abastecimentos.find((a) => a.embarcacaoId === boatId);
      if (found?.embarcacaoNome) return found.embarcacaoNome;
    }
    const fb = String(fallback || "");
    const m = fb.match(/\(([^)]+)\)/);
    if (m?.[1]) return m[1];
    return `${PECAS_SERVICOS_CLIENT_NAME} (Oficina)`;
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Combustível & Faturas"
        subtitle={`Acompanhe o consumo de combustível de ${PECAS_SERVICOS_CLIENT_NAME} (valor base: ${money(precoPadrao)}/L) e as faturas emitidas pela Marina.`}
        actions={
          <Button type="button" variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar</span>
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Total Consumido"
          value={`${Number(resumo.totalLitros || 0).toFixed(1)} L`}
          icon={<Droplets />}
          iconTone="info"
          sublabel={`${resumo.qtdRegistros} registro(s)`}
        />
        <KpiCard
          label="Em Aberto / A Pagar"
          value={money(resumo.totalAberto)}
          icon={<Clock />}
          iconTone="warning"
          sublabel={`${Number(resumo.litrosAberto || 0).toFixed(1)} L`}
        />
        <KpiCard
          label="Faturas em Aberto"
          value={resumo.qtdFaturasAbertas}
          icon={<FileText />}
          iconTone="mx"
          sublabel="Aguardando baixa"
        />
        <KpiCard
          label="Total Pago"
          value={money(resumo.totalPago)}
          icon={<CheckCircle2 />}
          iconTone="success"
          sublabel={`${Number(resumo.litrosPago || 0).toFixed(1)} L`}
        />
      </div>

      {loading ? (
        <Card>
          <CardContent className="p-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>Carregando registros de combustível...</span>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Faturas Emitidas */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <FileText className="size-4 text-amber-600 dark:text-amber-400" />
                <span>Faturas Emitidas</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {faturas.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  Nenhuma fatura emitida ainda para {PECAS_SERVICOS_CLIENT_NAME}.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {faturas.map((f) => {
                    const isExpanded = expandedFaturaId === f.id;
                    return (
                      <div key={f.id} className="p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold">{f.numero}</span>
                              <Badge variant={f.status === "paga" ? "success" : f.status === "cancelada" ? "secondary" : "warning"}>
                                {f.status === "paga" ? "Paga" : f.status === "cancelada" ? "Cancelada" : "Em Aberto"}
                              </Badge>
                            </div>
                            <div className="text-xs text-muted-foreground">
                              Período: {formatDateBR(f.periodoInicio)} a {formatDateBR(f.periodoFim)} · Venc.:{" "}
                              <strong>{formatDateBR(f.dataVencimento)}</strong>
                              {f.dataPagamento && (
                                <span className="text-emerald-700 dark:text-emerald-400 ml-2">
                                  Pago em {formatDateBR(f.dataPagamento)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="text-right mr-1">
                              <div className="text-sm font-bold font-mono">{money(f.valorTotal)}</div>
                              <div className="text-[11px] text-muted-foreground font-mono">
                                {Number(f.totalLitros).toFixed(1)} L ({f.qtdAbastecimentos}x)
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => printPartnerFuelInvoice(f, resolveBoatName, PECAS_SERVICOS_CLIENT_NAME)}
                            >
                              <Printer className="size-3.5" />
                              <span>PDF</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setExpandedFaturaId(isExpanded ? null : f.id)}
                              title="Ver itens da fatura"
                            >
                              {isExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                            </Button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="bg-muted/30 rounded-xl border border-border overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-border bg-muted/60 text-muted-foreground uppercase text-[10px]">
                                  <th className="text-left px-3 py-2">Data</th>
                                  <th className="text-left px-3 py-2">Embarcação / Destino</th>
                                  <th className="text-left px-3 py-2">Observação</th>
                                  <th className="text-right px-3 py-2">Litros</th>
                                  <th className="text-right px-3 py-2">Valor</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/60">
                                {(f.transacoes || []).map((tx: any) => (
                                  <tr key={tx.id}>
                                    <td className="px-3 py-2 font-mono">{formatDateBR(getCanonicalFuelDate(tx))}</td>
                                    <td className="px-3 py-2 font-semibold">{resolveBoatName(tx.embarcacaoId, tx.descricao)}</td>
                                    <td className="px-3 py-2 text-muted-foreground">{getFuelObservation(tx) || "-"}</td>
                                    <td className="px-3 py-2 text-right font-mono">{getFuelLiters(tx).toFixed(1)} L</td>
                                    <td className="px-3 py-2 text-right font-mono font-bold">{money(tx.valor)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {f.observacao && (
                              <div className="px-3 py-2 border-t border-border text-[11px] text-muted-foreground bg-card">
                                <strong className="text-foreground">Obs. Fatura:</strong> {f.observacao}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Histórico de Abastecimentos */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Droplets className="size-4 text-amber-600 dark:text-amber-400" />
                <span>Histórico de Abastecimentos</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {abastecimentos.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Wrench className="size-6" />}
                    title="Nenhum abastecimento registrado"
                    description="Os abastecimentos da oficina e embarcações em serviço aparecerão aqui automaticamente."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[10px]">
                        <th className="text-left px-4 py-2.5">Data</th>
                        <th className="text-left px-4 py-2.5">Embarcação / Destino</th>
                        <th className="text-right px-4 py-2.5">Litros</th>
                        <th className="text-right px-4 py-2.5">R$/L</th>
                        <th className="text-right px-4 py-2.5">Valor</th>
                        <th className="text-center px-4 py-2.5">Fatura / Status</th>
                        <th className="text-left px-4 py-2.5">Observação</th>
                        <th className="text-center px-4 py-2.5">Comprovante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {abastecimentos.map((a) => {
                        const isPaid = ["pago", "realizado"].includes(String(a.status || "").toLowerCase());
                        return (
                          <tr key={a.id} className="hover:bg-muted/20">
                            <td className="px-4 py-2.5 font-mono whitespace-nowrap">{formatDateBR(a.data)}</td>
                            <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{a.embarcacaoNome}</td>
                            <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">{Number(a.litros || 0).toFixed(1)} L</td>
                            <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">{money(a.precoPorLitro)}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold whitespace-nowrap">{money(a.valor)}</td>
                            <td className="px-4 py-2.5 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {a.faturaNumero && (
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                                    {a.faturaNumero}
                                  </span>
                                )}
                                <Badge variant={isPaid ? "success" : "warning"}>
                                  {isPaid ? "Pago" : a.faturaNumero ? "Faturado" : "A Faturar"}
                                </Badge>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground max-w-[220px] truncate" title={a.observacao || ""}>
                              {a.observacao || "-"}
                            </td>
                            <td className="px-4 py-2.5 text-center whitespace-nowrap">
                              {a.comprovanteUrl ? (
                                <a
                                  href={a.comprovanteUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline font-semibold"
                                >
                                  <ExternalLink className="size-3" />
                                  <span>Ver</span>
                                </a>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
