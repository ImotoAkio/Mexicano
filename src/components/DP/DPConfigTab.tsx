import React, { useEffect, useState } from "react";
import {
  Check,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { DPConfig } from "../../types";
import { DEFAULT_DP_CONFIG } from "../../utils/dpUtils";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardContent,
  Button,
  Input,
  Label,
  Checkbox,
  toast,
} from "@/components/ui";

interface DPConfigTabProps {
  config: DPConfig;
  onSaveConfig: (next: DPConfig) => Promise<void>;
}

export default function DPConfigTab({
  config,
  onSaveConfig,
}: DPConfigTabProps) {
  const [form, setForm] = useState<DPConfig>(config);
  const [newSetor, setNewSetor] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setForm(config);
  }, [config]);

  const handleAddSetor = () => {
    const clean = newSetor.trim();
    if (!clean) return;
    if (form.setores.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setNewSetor("");
      return;
    }
    setForm((prev) => ({
      ...prev,
      setores: [...prev.setores, clean],
      maxAusentesPorSetor: {
        ...prev.maxAusentesPorSetor,
        [clean]: 1,
      },
    }));
    setNewSetor("");
  };

  const handleRemoveSetor = (setorName: string) => {
    if (form.setores.length <= 1) return;
    setForm((prev) => {
      const nextLimits = { ...prev.maxAusentesPorSetor };
      delete nextLimits[setorName];
      return {
        ...prev,
        setores: prev.setores.filter((s) => s !== setorName),
        maxAusentesPorSetor: nextLimits,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onSaveConfig(form);
      toast.success("Regras do DP salvas com sucesso.");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar configurações do DP.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground border border-primary/15">
              <Settings className="size-4" />
            </div>
            <div>
              <CardTitle>Regras de Folgas & Escala</CardTitle>
              <CardDescription>
                Limites mensais padrão aplicados no lançamento de folgas (podem
                ser sobrescritos por colaborador).
              </CardDescription>
            </div>
          </div>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setForm(DEFAULT_DP_CONFIG)}
            >
              <RotateCcw className="size-3.5" />
              <span>Restaurar padrão</span>
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="dp-cfg-dom">Folgas de Domingo / Mês</Label>
              <Input
                id="dp-cfg-dom"
                type="number"
                min={0}
                max={5}
                value={form.maxDomingosMes}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    maxDomingosMes: Math.max(0, Number(e.target.value)),
                  }))
                }
                className="tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dp-cfg-sem">Folgas na Semana / Mês</Label>
              <Input
                id="dp-cfg-sem"
                type="number"
                min={0}
                max={15}
                value={form.maxSemanasMes}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    maxSemanasMes: Math.max(0, Number(e.target.value)),
                  }))
                }
                className="tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dp-cfg-exp">Aviso Fim Experiência (dias)</Label>
              <Input
                id="dp-cfg-exp"
                type="number"
                min={1}
                max={90}
                value={form.diasAvisoExperiencia}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    diasAvisoExperiencia: Math.max(1, Number(e.target.value)),
                  }))
                }
                className="tabular-nums font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dp-cfg-docs">Aviso ASO / CNH / CHA (dias)</Label>
              <Input
                id="dp-cfg-docs"
                type="number"
                min={1}
                max={180}
                value={form.diasAvisoDocumentos}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    diasAvisoDocumentos: Math.max(1, Number(e.target.value)),
                  }))
                }
                className="tabular-nums font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <label className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/40 p-3.5 cursor-pointer">
              <Checkbox
                checked={form.bloquearDuplicidadeMesmaData}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({
                    ...prev,
                    bloquearDuplicidadeMesmaData: Boolean(checked),
                  }))
                }
                className="mt-0.5"
              />
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Bloquear duplicidade na mesma data
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Impede registrar duas folgas ativas para o mesmo colaborador
                  no mesmo dia.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/40 p-3.5 cursor-pointer">
              <Checkbox
                checked={form.alertarCoberturaPorSetor}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({
                    ...prev,
                    alertarCoberturaPorSetor: Boolean(checked),
                  }))
                }
                className="mt-0.5"
              />
              <div>
                <div className="text-xs font-semibold text-foreground">
                  Alertar cobertura mínima por setor
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Destaca dias no calendário e na matriz quando o limite de
                  ausentes do setor é atingido.
                </p>
              </div>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Setores & Limite de Ausentes */}
      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
              </div>
              <div>
                <CardTitle>Setores & Limite de Ausentes por Dia</CardTitle>
                <CardDescription>
                  Defina quantos colaboradores de cada setor podem folgar
                  simultaneamente no mesmo dia.
                </CardDescription>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Input
                type="text"
                placeholder="Novo setor..."
                value={newSetor}
                onChange={(e) => setNewSetor(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSetor();
                  }
                }}
                className="w-44 text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={handleAddSetor}
              >
                <Plus className="size-3.5" />
                <span>Adicionar</span>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {form.setores.map((setor) => (
              <div
                key={setor}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/40 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-foreground">
                    {setor}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Máx. ausentes/dia
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Input
                    type="number"
                    min={0}
                    max={20}
                    value={form.maxAusentesPorSetor?.[setor] ?? 1}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        maxAusentesPorSetor: {
                          ...prev.maxAusentesPorSetor,
                          [setor]: Math.max(0, Number(e.target.value)),
                        },
                      }))
                    }
                    className="h-8 w-14 px-2 text-center text-xs font-semibold tabular-nums"
                  />
                  {form.setores.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleRemoveSetor(setor)}
                      className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      title="Remover setor"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Save bar */}
      <div className="flex justify-end">
        <Button type="submit" isLoading={isSaving}>
          <Check className="size-3.5" />
          <span>Salvar Configurações do DP</span>
        </Button>
      </div>
    </form>
  );
}
