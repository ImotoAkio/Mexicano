import React, { useCallback, useEffect, useState } from "react";
import {
  Droplets,
  FileText,
  Printer,
  RefreshCw,
  CheckCircle2,
  Clock,
  Loader2,
  Anchor,
} from "lucide-react";
import { getAdminToken } from "../../db";
import { formatDateBR } from "../../utils/fuelTransactionUtils";
import { printPartnerFuelInvoice } from "../FuelPartnerInvoicesTab";
import type { FaturaCombustivel, PasseiosValeEmbarcacao } from "../../types";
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
} from "@/components/ui";

interface PasseiosCombustivelTabProps {
  embarcacoes: PasseiosValeEmbarcacao[];
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function PasseiosCombustivelTab({
  embarcacoes,
  showToast,
}: PasseiosCombustivelTabProps) {
  const [loading, setLoading] = useState(true);
  const [abastecimentos, setAbastecimentos] = useState<any[]>([]);
  const [faturas, setFaturas] = useState<FaturaCombustivel[]>([]);
  const [precoPadrao, setPrecoPadrao] = useState<number>(9);
  const [resumo, setResumo] = useState({
    totalLitros: 0,
    litrosAberto: 0,
    litrosPago: 0,
    totalAberto: 0,
    totalPago: 0,
    qtdRegistros: 0,
    qtdFaturasAbertas: 0,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const token = getAdminToken();
      const res = await fetch("/api/passeios-vale/combustivel", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Falha ao carregar abastecimentos.");
      const json = await res.json();
      setAbastecimentos(json.abastecimentos || []);
      setFaturas(json.faturas || []);
      if (json.precoPadraoLitro) setPrecoPadrao(Number(json.precoPadraoLitro));
      if (json.resumo) setResumo(json.resumo);
    } catch (err: any) {
      showToast(err?.message || "Erro ao carregar combustível.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resolveBoatName = (boatId?: string | null, fallback?: string): string => {
    if (boatId) {
      const found = embarcacoes.find((b) => b.id === boatId);
      if (found) return found.nome;
    }
    const m = String(fallback || "").match(/\(([^)]+)\)/);
    return m?.[1] || "Passeios do Vale";
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Combustível & Faturas"
        subtitle={`Acompanhe os abastecimentos das embarcações (valor base: ${money(precoPadrao)}/L) e as faturas emitidas pela Marina.`}
        actions={
          <Button type="button" variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar</span>
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Total Abastecido"
          value={`${Number(resumo.totalLitros || 0).toFixed(1)} L`}
          icon={<Droplets />}
          iconTone="info"
          sublabel={`${resumo.qtdRegistros} registro(s)`}
        />
        <KpiCard
          label="Em Aberto"
          value={money(resumo.totalAberto)}
          icon={<Clock />}
          iconTone="warning"
          sublabel={`${Number(resumo.litrosAberto || 0).toFixed(1)} L`}
        />
        <KpiCard
          label="Faturas Abertas"
          value={resumo.qtdFaturasAbertas}
          icon={<FileText />}
          iconTone="mx"
          sublabel="Aguardando baixa"
        />
        <KpiCard
          label="Total Quitado"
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
                <FileText className="size-4 text-primary" />
                <span>Faturas Emitidas</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {faturas.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  Nenhuma fatura emitida ainda.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {faturas.map((f) => (
                    <div
                      key={f.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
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
                            <span className="text-emerald-700 ml-2">
                              Pago em {formatDateBR(f.dataPagamento)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-bold font-mono">{money(f.valorTotal)}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">
                            {Number(f.totalLitros).toFixed(1)} L ({f.qtdAbastecimentos}x)
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => printPartnerFuelInvoice(f, resolveBoatName, "Passeios do Vale")}
                        >
                          <Printer className="size-3.5" />
                          <span>PDF</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Abastecimentos */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Droplets className="size-4 text-primary" />
                <span>Histórico de Abastecimentos</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {abastecimentos.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Anchor className="size-6" />}
                    title="Nenhum abastecimento registrado"
                    description="Os abastecimentos do Catamarã e da Lancha aparecerão aqui automaticamente."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[10px]">
                        <th className="text-left px-4 py-2.5">Data</th>
                        <th className="text-left px-4 py-2.5">Embarcação</th>
                        <th className="text-left px-4 py-2.5">Observação</th>
                        <th className="text-right px-4 py-2.5">Litros</th>
                        <th className="text-right px-4 py-2.5">Valor</th>
                        <th className="text-center px-4 py-2.5">Fatura / Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {abastecimentos.map((a) => {
                        const isPaid = ["pago", "realizado"].includes(String(a.status || "").toLowerCase());
                        return (
                          <tr key={a.id} className="hover:bg-muted/20">
                            <td className="px-4 py-2.5 font-mono">{formatDateBR(a.data)}</td>
                            <td className="px-4 py-2.5 font-semibold">{a.embarcacaoNome}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{a.observacao || "-"}</td>
                            <td className="px-4 py-2.5 text-right font-mono">{Number(a.litros).toFixed(1)} L</td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold">{money(a.valor)}</td>
                            <td className="px-4 py-2.5 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                {a.faturaNumero && (
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted border border-border">
                                    {a.faturaNumero}
                                  </span>
                                )}
                                <Badge variant={isPaid ? "success" : "warning"}>
                                  {isPaid ? "Pago" : a.faturaNumero ? "Faturado" : "A Faturar"}
                                </Badge>
                              </div>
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
