import React, { useMemo, useState } from "react";
import {
  Compass,
  Download,
  Search,
  Users,
  DollarSign,
  CheckCircle2,
  Clock,
} from "lucide-react";
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
} from "../../types";
import {
  formatCurrencyBRL,
  formatDateBR,
  getTodayBrasilia,
  PAGAMENTO_META,
  STATUS_PASSEIO_META,
} from "./passeiosValeUtils";
import {
  PageHeader,
  KpiCard,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  EmptyState,
} from "@/components/ui";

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
  const [monthFilter, setMonthFilter] = useState<string>(() =>
    getTodayBrasilia().slice(0, 7)
  );
  const [boatFilter, setBoatFilter] = useState<string>("todas");
  const [marinheiroFilter, setMarinheiroFilter] = useState<string>("todos");
  const [statusFilter, setStatusFilter] = useState<string>("todos");
  const [pagFilter, setPagFilter] = useState<string>("todos");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agendamentos
      .filter((a) => {
        if (monthFilter && !a.data.startsWith(monthFilter)) return false;
        if (boatFilter !== "todas" && a.embarcacaoId !== boatFilter)
          return false;
        if (
          marinheiroFilter !== "todos" &&
          (a.marinheiroId || "") !== marinheiroFilter
        )
          return false;
        if (statusFilter !== "todos" && a.status !== statusFilter)
          return false;
        if (
          pagFilter !== "todos" &&
          (a.statusPagamento || "pendente") !== pagFilter
        )
          return false;
        if (q) {
          const text = `${a.clienteNome} ${a.embarcacaoNome} ${
            a.rotaNome || ""
          } ${a.marinheiroNome || ""}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.data.localeCompare(a.data) ||
          b.horaInicio.localeCompare(a.horaInicio)
      );
  }, [
    agendamentos,
    monthFilter,
    boatFilter,
    marinheiroFilter,
    statusFilter,
    pagFilter,
    search,
  ]);

  const summary = useMemo(() => {
    const active = filtered.filter((a) => a.status !== "cancelado");
    let totalPrevisto = 0;
    let totalRecebido = 0;
    let totalPendente = 0;
    let passageiros = 0;

    const byBoat = new Map<
      string,
      { nome: string; cor: string; count: number; receita: number }
    >();
    const byMarinheiro = new Map<string, { nome: string; count: number }>();

    for (const a of active) {
      passageiros += Number(a.pessoasABordo) || 0;
      const val = Number(a.valorTotal) || 0;
      const sinal = Number(a.valorSinal) || 0;
      totalPrevisto += val;

      if (a.statusPagamento === "pago") {
        totalRecebido += val;
      } else if (a.statusPagamento === "sinal_pago") {
        totalRecebido += sinal;
        totalPendente += Math.max(0, val - sinal);
      } else if (a.statusPagamento !== "cortesia") {
        totalPendente += val;
      }

      const bEntry = byBoat.get(a.embarcacaoId) || {
        nome: a.embarcacaoNome,
        cor: a.embarcacaoCor || "#2b1120",
        count: 0,
        receita: 0,
      };
      bEntry.count += 1;
      bEntry.receita += val;
      byBoat.set(a.embarcacaoId, bEntry);

      const mName = a.marinheiroNome || "Sem marinheiro";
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
      sailors: Array.from(byMarinheiro.values()).sort(
        (a, b) => b.count - a.count
      ),
    };
  }, [filtered]);

  const handleExportCsv = () => {
    const headers = [
      "Data",
      "Saida",
      "Retorno",
      "Embarcacao",
      "Cliente",
      "Telefone",
      "Passageiros",
      "Marinheiro",
      "Rota",
      "Status",
      "Pagamento",
      "Valor Total",
      "Sinal",
    ];
    const rows = filtered.map((a) => [
      formatDateBR(a.data),
      a.horaInicio,
      a.horaFim,
      a.embarcacaoNome,
      a.clienteNome,
      a.clienteTelefone || "",
      String(a.pessoasABordo),
      a.marinheiroNome || "",
      a.rotaNome || "",
      a.status,
      a.statusPagamento || "pendente",
      a.valorTotal !== undefined && a.valorTotal !== null
        ? String(a.valorTotal)
        : "",
      a.valorSinal !== undefined && a.valorSinal !== null
        ? String(a.valorSinal)
        : "",
    ]);
    const csv = [headers, ...rows]
      .map((r) =>
        r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")
      )
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `passeios-do-vale-${monthFilter || "geral"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Gestão & Relatórios Passeios do Vale"
        subtitle="Faturamento, ocupação por embarcação, escala de marinheiros e histórico completo"
        actions={
          <Button type="button" variant="outline" onClick={handleExportCsv}>
            <Download className="size-4 text-primary" />
            <span>Exportar CSV</span>
          </Button>
        }
      />

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar cliente, rota ou marinheiro..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 text-xs"
            />
          </div>

          <Input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="text-xs font-medium"
          />

          <Select value={boatFilter} onValueChange={setBoatFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Todas embarcações" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas embarcações</SelectItem>
              {embarcacoes.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={marinheiroFilter}
            onValueChange={setMarinheiroFilter}
          >
            <SelectTrigger>
              <SelectValue placeholder="Todos marinheiros" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos marinheiros</SelectItem>
              {marinheiros.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="grid grid-cols-2 gap-1.5">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Status</SelectItem>
                <SelectItem value="agendado">Agendado</SelectItem>
                <SelectItem value="confirmado">Confirmado</SelectItem>
                <SelectItem value="em_navegacao">Navegando</SelectItem>
                <SelectItem value="concluido">Concluído</SelectItem>
                <SelectItem value="cancelado">Cancelado</SelectItem>
              </SelectContent>
            </Select>

            <Select value={pagFilter} onValueChange={setPagFilter}>
              <SelectTrigger>
                <SelectValue placeholder="Pgto." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Pgto.</SelectItem>
                <SelectItem value="pendente">Pendente</SelectItem>
                <SelectItem value="sinal_pago">Sinal</SelectItem>
                <SelectItem value="pago">Pago</SelectItem>
                <SelectItem value="cortesia">Cortesia</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard
          label="Passeios ativos"
          value={summary.totalPasseios}
          icon={<Compass />}
          iconTone="neutral"
        />
        <KpiCard
          label="Passageiros"
          value={summary.passageiros}
          icon={<Users />}
          iconTone="info"
        />
        <KpiCard
          label="Previsto"
          value={formatCurrencyBRL(summary.totalPrevisto)}
          icon={<DollarSign />}
          iconTone="mx"
        />
        <KpiCard
          label="Recebido"
          value={formatCurrencyBRL(summary.totalRecebido)}
          icon={<CheckCircle2 />}
          iconTone="success"
        />
        <KpiCard
          label="A receber"
          value={formatCurrencyBRL(summary.totalPendente)}
          icon={<Clock />}
          iconTone="warning"
          className="col-span-2 lg:col-span-1"
        />
      </div>

      {/* Breakdown */}
      {(summary.boats.length > 0 || summary.sailors.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">
                Por Embarcação
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-2 space-y-2">
              {summary.boats.map((b) => (
                <div
                  key={b.nome}
                  className="flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: b.cor }}
                    />
                    <span className="font-semibold text-foreground truncate">
                      {b.nome}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono shrink-0 tabular-nums">
                    <span className="text-muted-foreground">{b.count}x</span>
                    <span className="font-bold text-foreground">
                      {formatCurrencyBRL(b.receita)}
                    </span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">
                Por Marinheiro
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-2 space-y-2">
              {summary.sailors.map((s) => (
                <div
                  key={s.nome}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="font-semibold text-foreground truncate">
                    {s.nome}
                  </span>
                  <span className="font-mono font-bold text-primary tabular-nums">
                    {s.count} passeios
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Table */}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Compass />}
                title="Nenhum passeio encontrado"
                description="Nenhum registro corresponde aos filtros aplicados."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data / Horário</TableHead>
                  <TableHead>Embarcação</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Marinheiro / Rota</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pagamento</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((a) => {
                  const st =
                    STATUS_PASSEIO_META[a.status] ||
                    STATUS_PASSEIO_META.agendado;
                  const pg = PAGAMENTO_META[a.statusPagamento || "pendente"];
                  return (
                    <TableRow
                      key={a.id}
                      onClick={() => onEditAgendamento(a)}
                      className="cursor-pointer"
                    >
                      <TableCell className="font-mono tabular-nums">
                        <span className="font-bold text-foreground block">
                          {formatDateBR(a.data)}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {a.horaInicio}–{a.horaFim}
                        </span>
                      </TableCell>
                      <TableCell className="font-semibold">
                        {a.embarcacaoNome}
                      </TableCell>
                      <TableCell>
                        <span className="font-semibold text-foreground block">
                          {a.clienteNome}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {a.pessoasABordo} pess.
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-foreground block">
                          {a.marinheiroNome || "-"}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {a.rotaNome || "-"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.variant} size="sm">
                          {st.label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={pg.variant} size="sm">
                          {pg.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold tabular-nums">
                        {a.valorTotal ? formatCurrencyBRL(a.valorTotal) : "-"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
