import { Router } from "express";
import { requireAdminAuth, requireMarinaManagerOrAdminAuth } from "./middlewares";
import {
  getAtividadesOperacionaisByDate,
  getAtividadesOperacionaisByRange,
  getAllAtividadesProgramadas,
  getAtividadeOperacionalById,
  upsertAtividadeOperacional,
  deleteAtividadeOperacional,
  upsertAtividadeProgramada,
  deleteAtividadeProgramada,
  materializeProgramacoesForDate,
} from "../server-db";

const router = Router();

function getTodayBrazilStr(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
}

function getNowTimeBrazilHHMM(): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function normalizeName(s?: string | null): string {
  return String(s || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function resolveExigenciaFoto(obj: any): "nenhuma" | "depois" | "antes_e_depois" {
  if (
    obj?.exigenciaFoto === "antes_e_depois" ||
    obj?.exigenciaFoto === "depois" ||
    obj?.exigenciaFoto === "nenhuma"
  ) {
    return obj.exigenciaFoto;
  }
  return obj?.fotoObrigatoria ? "depois" : "nenhuma";
}

function sanitizeFotos(list: any, fallbackActor: string): any[] {
  if (!Array.isArray(list)) return [];
  const now = new Date().toISOString();
  const seenUrls = new Set<string>();
  const out: any[] = [];
  for (let i = 0; i < list.length && out.length < 6; i++) {
    const item = list[i];
    const url = typeof item === "string" ? item.trim() : String(item?.url || "").trim();
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);
    out.push({
      id: (typeof item === "object" && item?.id) || `foto_${Date.now()}_${i}`,
      url,
      capturadaEm: (typeof item === "object" && item?.capturadaEm) || now,
      capturadaPor: (typeof item === "object" && item?.capturadaPor) || fallbackActor || null,
      legenda: (typeof item === "object" && item?.legenda) || null,
    });
  }
  return out;
}

function mergeFotos(existingList: any[], incomingList: any[], fallbackActor: string): any[] {
  const cleanExisting = sanitizeFotos(existingList, fallbackActor);
  const cleanIncoming = sanitizeFotos(incomingList, fallbackActor);
  const seen = new Set(cleanExisting.map((f) => f.url));
  const merged = [...cleanExisting];
  for (const item of cleanIncoming) {
    if (!seen.has(item.url) && merged.length < 6) {
      seen.add(item.url);
      merged.push(item);
    }
  }
  return merged;
}

function sanitizeEtapas(list: any, existingEtapas: any[] = []): any[] {
  if (!Array.isArray(list)) return existingEtapas;
  const existingMap = new Map(
    (Array.isArray(existingEtapas) ? existingEtapas : []).map((et: any) => [et.id, et])
  );
  return list
    .map((item: any, idx: number) => {
      if (typeof item === "string") {
        const titulo = item.trim();
        if (!titulo) return null;
        const id = `etapa_${idx + 1}`;
        const prev = existingMap.get(id);
        return {
          id,
          titulo,
          concluida: Boolean(prev?.concluida),
          concluidaEm: prev?.concluidaEm || null,
          concluidaPor: prev?.concluidaPor || null,
        };
      }
      const titulo = String(item?.titulo || "").trim();
      if (!titulo) return null;
      const id = item?.id || `etapa_${idx + 1}`;
      const prev = existingMap.get(id);
      return {
        id,
        titulo,
        concluida: item?.concluida !== undefined ? Boolean(item.concluida) : Boolean(prev?.concluida),
        concluidaEm: item?.concluidaEm !== undefined ? item.concluidaEm : prev?.concluidaEm || null,
        concluidaPor: item?.concluidaPor !== undefined ? item.concluidaPor : prev?.concluidaPor || null,
      };
    })
    .filter(Boolean);
}

function appendEvento(
  existingEvents: any[] | undefined,
  tipo: string,
  atorNome: string,
  detalhe?: string | null
): any[] {
  const base = Array.isArray(existingEvents) ? [...existingEvents] : [];
  base.push({
    id: `evt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    tipo,
    timestamp: new Date().toISOString(),
    atorNome: atorNome || "Sistema",
    detalhe: detalhe || null,
  });
  return base.slice(-80);
}

function isAtividadeAtrasada(atv: any, todayStr: string, nowHHMM: string): boolean {
  if (!atv || atv.status === "concluida") return false;
  if (!atv.dataProgramada) return false;
  if (atv.dataProgramada < todayStr) return true;
  if (atv.dataProgramada === todayStr && atv.horarioLimite && /^\d{2}:\d{2}/.test(atv.horarioLimite)) {
    return nowHHMM > atv.horarioLimite.slice(0, 5);
  }
  return false;
}

function getNetDurationSeconds(atv: any): number | null {
  if (atv.duracaoSegundos != null && atv.duracaoSegundos > 0) return Number(atv.duracaoSegundos);
  return null;
}

function broadcastAtividadesUpdate(req: any, payload: any) {
  if (req.app?.locals?.io) {
    req.app.locals.io.emit("atividades_operacionais_update", payload);
  }
}

// Listar atividades do dia + programações recorrentes
router.get("/", requireAdminAuth, async (req, res) => {
  try {
    const dataStr =
      typeof req.query.data === "string" && req.query.data.trim()
        ? req.query.data.trim()
        : getTodayBrazilStr();
    const classeDestino =
      typeof req.query.classe === "string" && req.query.classe.trim()
        ? req.query.classe.trim()
        : undefined;

    const [atividades, programacoes] = await Promise.all([
      getAtividadesOperacionaisByDate(dataStr, classeDestino),
      getAllAtividadesProgramadas(),
    ]);

    res.json({
      success: true,
      data: dataStr,
      atividades,
      programacoes: classeDestino
        ? programacoes.filter((p: any) => p.classeDestino === classeDestino)
        : programacoes,
    });
  } catch (err: any) {
    console.error("[GET /atividades-operacionais ERROR]:", err);
    res
      .status(500)
      .json({ error: true, message: err.message || "Erro ao carregar atividades operacionais." });
  }
});

// Resumo rápido para badges no app mobile do operador / serviços gerais
router.get("/resumo-operador", requireAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const dataStr =
      typeof req.query.data === "string" && req.query.data.trim()
        ? req.query.data.trim()
        : getTodayBrazilStr();
    const classeDestino =
      typeof req.query.classe === "string" && req.query.classe.trim()
        ? req.query.classe.trim()
        : undefined;
    const operadorNome =
      typeof req.query.operadorNome === "string" && req.query.operadorNome.trim()
        ? req.query.operadorNome.trim()
        : user?.nome || user?.username || "";

    const atividades = await getAtividadesOperacionaisByDate(dataStr, classeDestino);
    const normOp = normalizeName(operadorNome);

    let pendentes = 0;
    let emAndamento = 0;
    let pausadas = 0;
    let refacoes = 0;
    let minhasAbertas = 0;

    for (const a of atividades) {
      if (a.status === "pendente") pendentes++;
      else if (a.status === "em_andamento") emAndamento++;
      else if (a.status === "pausada") pausadas++;

      if (a.status !== "concluida" && a.validacaoStatus === "refacao") {
        refacoes++;
      }

      if (a.status !== "concluida") {
        const destNorm = normalizeName(a.funcionarioDestinoNome);
        const execNorm = normalizeName(a.executadoPorNome);
        const isMineOrFree =
          (!destNorm || destNorm === normOp) && (!execNorm || execNorm === normOp);
        if (isMineOrFree) minhasAbertas++;
      }
    }

    res.json({
      success: true,
      data: dataStr,
      pendentes,
      emAndamento,
      pausadas,
      refacoes,
      minhasAbertas,
      totalAbertas: pendentes + emAndamento + pausadas,
    });
  } catch (err: any) {
    console.error("[GET /atividades-operacionais/resumo-operador ERROR]:", err);
    res
      .status(500)
      .json({ error: true, message: err.message || "Erro ao calcular resumo do operador." });
  }
});

// Métricas e indicadores de desempenho (Gerente Marina & Admin)
router.get("/metricas", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const todayStr = getTodayBrazilStr();
    const nowHHMM = getNowTimeBrazilHHMM();
    const dataFim =
      typeof req.query.dataFim === "string" && req.query.dataFim.trim()
        ? req.query.dataFim.trim()
        : todayStr;
    const dataInicio =
      typeof req.query.dataInicio === "string" && req.query.dataInicio.trim()
        ? req.query.dataInicio.trim()
        : addDaysYmd(dataFim, -6);
    const classeDestino =
      typeof req.query.classe === "string" && req.query.classe.trim() && req.query.classe !== "todas"
        ? req.query.classe.trim()
        : undefined;
    const funcionarioFiltro =
      typeof req.query.funcionario === "string" && req.query.funcionario.trim()
        ? normalizeName(req.query.funcionario)
        : "";

    let registros = await getAtividadesOperacionaisByRange(dataInicio, dataFim, classeDestino);
    if (funcionarioFiltro) {
      registros = registros.filter(
        (a) =>
          normalizeName(a.executadoPorNome) === funcionarioFiltro ||
          normalizeName(a.funcionarioDestinoNome) === funcionarioFiltro
      );
    }

    const total = registros.length;
    const pendentes = registros.filter((a) => a.status === "pendente").length;
    const emAndamento = registros.filter((a) => a.status === "em_andamento").length;
    const pausadas = registros.filter((a) => a.status === "pausada").length;
    const concluidasList = registros.filter((a) => a.status === "concluida");
    const concluidas = concluidasList.length;
    const atrasadas = registros.filter((a) => isAtividadeAtrasada(a, todayStr, nowHHMM)).length;

    const taxaConclusaoPct = total > 0 ? Math.round((concluidas / total) * 1000) / 10 : 0;

    const comDuracao = concluidasList.filter((a) => getNetDurationSeconds(a) != null);
    const tempoTotalTrabalhadoSegundos = comDuracao.reduce(
      (acc, a) => acc + (getNetDurationSeconds(a) || 0),
      0
    );
    const tempoMedioLiquidoSegundos =
      comDuracao.length > 0 ? Math.round(tempoTotalTrabalhadoSegundos / comDuracao.length) : null;

    const comBruto = concluidasList.filter(
      (a) => (a.duracaoBrutaSegundos ?? a.duracaoSegundos) != null && (a.duracaoBrutaSegundos ?? a.duracaoSegundos) > 0
    );
    const tempoMedioBrutoSegundos =
      comBruto.length > 0
        ? Math.round(
            comBruto.reduce((acc, a) => acc + Number(a.duracaoBrutaSegundos ?? a.duracaoSegundos ?? 0), 0) /
              comBruto.length
          )
        : null;

    const comEstimado = concluidasList.filter(
      (a) => a.tempoEstimadoMinutos != null && Number(a.tempoEstimadoMinutos) > 0 && getNetDurationSeconds(a) != null
    );
    const tempoMedioEstimadoSegundos =
      comEstimado.length > 0
        ? Math.round(
            comEstimado.reduce((acc, a) => acc + Number(a.tempoEstimadoMinutos) * 60, 0) / comEstimado.length
          )
        : null;

    let desvioEstimadoPct: number | null = null;
    let dentroDoEstimadoPct: number | null = null;
    if (comEstimado.length > 0) {
      const sumReal = comEstimado.reduce((acc, a) => acc + (getNetDurationSeconds(a) || 0), 0);
      const sumEst = comEstimado.reduce((acc, a) => acc + Number(a.tempoEstimadoMinutos) * 60, 0);
      if (sumEst > 0) {
        desvioEstimadoPct = Math.round(((sumReal - sumEst) / sumEst) * 1000) / 10;
      }
      const withinEst = comEstimado.filter(
        (a) => (getNetDurationSeconds(a) || 0) <= Number(a.tempoEstimadoMinutos) * 60
      ).length;
      dentroDoEstimadoPct = Math.round((withinEst / comEstimado.length) * 1000) / 10;
    }

    const comHorarioLimite = concluidasList.filter(
      (a) => a.horarioLimite && a.concluidoEm && /^\d{2}:\d{2}/.test(a.horarioLimite)
    );
    let dentroDoPrazoPct: number | null = null;
    if (comHorarioLimite.length > 0) {
      const noPrazo = comHorarioLimite.filter((a) => {
        try {
          const dt = new Date(a.concluidoEm);
          const hhmm = new Intl.DateTimeFormat("pt-BR", {
            timeZone: "America/Sao_Paulo",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(dt);
          const concluidoYmd = new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Sao_Paulo",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(dt);
          if (concluidoYmd < a.dataProgramada) return true;
          if (concluidoYmd > a.dataProgramada) return false;
          return hhmm <= a.horarioLimite.slice(0, 5);
        } catch {
          return true;
        }
      }).length;
      dentroDoPrazoPct = Math.round((noPrazo / comHorarioLimite.length) * 1000) / 10;
    }

    const aprovadas = concluidasList.filter((a) => a.validacaoStatus === "aprovada").length;
    const aguardandoConferencia = concluidasList.filter(
      (a) => !a.validacaoStatus || a.validacaoStatus === "pendente"
    ).length;
    const totalRefacoes = registros.reduce((acc, a) => acc + Number(a.contagemRefacoes || 0), 0);
    const taxaRefacaoPct =
      total > 0
        ? Math.round((registros.filter((a) => Number(a.contagemRefacoes || 0) > 0).length / total) * 1000) / 10
        : 0;

    const totalComAntesDepois = concluidasList.filter(
      (a) => (a.fotosAntes?.length || 0) > 0 && (a.fotosDepois?.length || 0) > 0
    ).length;
    const coberturaAntesDepoisPct =
      concluidas > 0 ? Math.round((totalComAntesDepois / concluidas) * 1000) / 10 : 0;

    // Agregação por funcionário
    const funcMap = new Map<string, any>();
    for (const a of registros) {
      const execName = (a.executadoPorNome || a.funcionarioDestinoNome || "").trim();
      if (!execName && a.status === "pendente") continue;
      const key = normalizeName(execName || "Não atribuído");
      if (!funcMap.has(key)) {
        funcMap.set(key, {
          nome: execName || "Não atribuído",
          classeDestino: a.classeDestino,
          concluidas: 0,
          emAndamento: 0,
          pausadas: 0,
          tempoTotalSegundos: 0,
          duracoes: [] as number[],
          estimadosComReal: [] as { real: number; est: number }[],
          comAntesDepois: 0,
          aprovadas: 0,
          refacoes: 0,
        });
      }
      const entry = funcMap.get(key);
      entry.refacoes += Number(a.contagemRefacoes || 0);
      if (a.status === "em_andamento") entry.emAndamento++;
      else if (a.status === "pausada") entry.pausadas++;
      else if (a.status === "concluida") {
        entry.concluidas++;
        const net = getNetDurationSeconds(a);
        if (net != null) {
          entry.tempoTotalSegundos += net;
          entry.duracoes.push(net);
          if (a.tempoEstimadoMinutos && Number(a.tempoEstimadoMinutos) > 0) {
            entry.estimadosComReal.push({ real: net, est: Number(a.tempoEstimadoMinutos) * 60 });
          }
        }
        if ((a.fotosAntes?.length || 0) > 0 && (a.fotosDepois?.length || 0) > 0) {
          entry.comAntesDepois++;
        }
        if (a.validacaoStatus === "aprovada") entry.aprovadas++;
      }
    }

    const porFuncionario = Array.from(funcMap.values())
      .map((f) => ({
        nome: f.nome,
        classeDestino: f.classeDestino,
        concluidas: f.concluidas,
        emAndamento: f.emAndamento,
        pausadas: f.pausadas,
        tempoTotalSegundos: f.tempoTotalSegundos,
        tempoMedioSegundos:
          f.duracoes.length > 0
            ? Math.round(f.duracoes.reduce((a: number, b: number) => a + b, 0) / f.duracoes.length)
            : null,
        dentroEstimadoPct:
          f.estimadosComReal.length > 0
            ? Math.round(
                (f.estimadosComReal.filter((x: any) => x.real <= x.est).length /
                  f.estimadosComReal.length) *
                  1000
              ) / 10
            : null,
        comAntesDepois: f.comAntesDepois,
        aprovadas: f.aprovadas,
        refacoes: f.refacoes,
      }))
      .sort((a, b) => b.concluidas - a.concluidas || a.nome.localeCompare(b.nome));

    // Agregação por Processo (título)
    const procMap = new Map<string, any>();
    for (const a of registros) {
      const titulo = (a.titulo || "Sem título").trim();
      const key = normalizeName(titulo);
      if (!procMap.has(key)) {
        procMap.set(key, {
          titulo,
          setorLocal: a.setorLocal || null,
          quantidade: 0,
          concluidas: 0,
          reaisMin: [] as number[],
          estimadosMin: [] as number[],
          refacoes: 0,
        });
      }
      const p = procMap.get(key);
      p.quantidade++;
      p.refacoes += Number(a.contagemRefacoes || 0);
      if (a.tempoEstimadoMinutos && Number(a.tempoEstimadoMinutos) > 0) {
        p.estimadosMin.push(Number(a.tempoEstimadoMinutos));
      }
      if (a.status === "concluida") {
        p.concluidas++;
        const net = getNetDurationSeconds(a);
        if (net != null) p.reaisMin.push(net / 60);
      }
    }

    const porProcesso = Array.from(procMap.values())
      .map((p) => ({
        titulo: p.titulo,
        setorLocal: p.setorLocal,
        quantidade: p.quantidade,
        concluidas: p.concluidas,
        tempoMedioRealMin:
          p.reaisMin.length > 0
            ? Math.round((p.reaisMin.reduce((x: number, y: number) => x + y, 0) / p.reaisMin.length) * 10) / 10
            : null,
        tempoMedioEstimadoMin:
          p.estimadosMin.length > 0
            ? Math.round(
                (p.estimadosMin.reduce((x: number, y: number) => x + y, 0) / p.estimadosMin.length) * 10
              ) / 10
            : null,
        refacoes: p.refacoes,
      }))
      .sort((a, b) => b.quantidade - a.quantidade)
      .slice(0, 12);

    // Agregação por Setor
    const setorMap = new Map<string, any>();
    for (const a of registros) {
      const setor = (a.setorLocal || "Sem setor definido").trim();
      if (!setorMap.has(setor)) {
        setorMap.set(setor, {
          setor,
          quantidade: 0,
          concluidas: 0,
          reaisMin: [] as number[],
          estimadosMin: [] as number[],
        });
      }
      const s = setorMap.get(setor);
      s.quantidade++;
      if (a.tempoEstimadoMinutos && Number(a.tempoEstimadoMinutos) > 0) {
        s.estimadosMin.push(Number(a.tempoEstimadoMinutos));
      }
      if (a.status === "concluida") {
        s.concluidas++;
        const net = getNetDurationSeconds(a);
        if (net != null) s.reaisMin.push(net / 60);
      }
    }

    const porSetor = Array.from(setorMap.values())
      .map((s) => ({
        setor: s.setor,
        quantidade: s.quantidade,
        concluidas: s.concluidas,
        tempoMedioRealMin:
          s.reaisMin.length > 0
            ? Math.round((s.reaisMin.reduce((x: number, y: number) => x + y, 0) / s.reaisMin.length) * 10) / 10
            : null,
        tempoMedioEstimadoMin:
          s.estimadosMin.length > 0
            ? Math.round(
                (s.estimadosMin.reduce((x: number, y: number) => x + y, 0) / s.estimadosMin.length) * 10
              ) / 10
            : null,
      }))
      .sort((a, b) => b.quantidade - a.quantidade);

    // Série diária
    const dayMap = new Map<string, any>();
    for (const a of registros) {
      const dt = a.dataProgramada || todayStr;
      if (!dayMap.has(dt)) {
        dayMap.set(dt, { data: dt, total: 0, concluidas: 0, reaisMin: [] as number[], refacoes: 0 });
      }
      const d = dayMap.get(dt);
      d.total++;
      d.refacoes += Number(a.contagemRefacoes || 0);
      if (a.status === "concluida") {
        d.concluidas++;
        const net = getNetDurationSeconds(a);
        if (net != null) d.reaisMin.push(net / 60);
      }
    }

    const serieDiaria = Array.from(dayMap.values())
      .sort((a, b) => a.data.localeCompare(b.data))
      .map((d) => ({
        data: d.data,
        total: d.total,
        concluidas: d.concluidas,
        tempoMedioMin:
          d.reaisMin.length > 0
            ? Math.round((d.reaisMin.reduce((x: number, y: number) => x + y, 0) / d.reaisMin.length) * 10) / 10
            : null,
        refacoes: d.refacoes,
      }));

    // Galeria Antes & Depois (últimas 40 concluídas com alguma evidência)
    const galeriaAntesDepois = concluidasList
      .filter((a) => (a.fotosAntes?.length || 0) > 0 || (a.fotosDepois?.length || 0) > 0)
      .slice(0, 40);

    res.json({
      success: true,
      dataInicio,
      dataFim,
      kpis: {
        total,
        pendentes,
        emAndamento,
        pausadas,
        concluidas,
        atrasadas,
        taxaConclusaoPct,
        tempoMedioLiquidoSegundos,
        tempoMedioBrutoSegundos,
        tempoTotalTrabalhadoSegundos,
        tempoMedioEstimadoSegundos,
        desvioEstimadoPct,
        dentroDoEstimadoPct,
        dentroDoPrazoPct,
        aprovadas,
        aguardandoConferencia,
        totalRefacoes,
        taxaRefacaoPct,
        coberturaAntesDepoisPct,
        totalComAntesDepois,
      },
      porFuncionario,
      porProcesso,
      porSetor,
      serieDiaria,
      galeriaAntesDepois,
    });
  } catch (err: any) {
    console.error("[GET /atividades-operacionais/metricas ERROR]:", err);
    res
      .status(500)
      .json({ error: true, message: err.message || "Erro ao calcular métricas de atividades." });
  }
});

// Criar ou editar atividade avulsa ou programação recorrente (Admin ou Gerente Marina)
router.post("/save", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const autorNome = user?.nome || user?.username || "Gestor";
    const { modo, data } = req.body;

    if (!data || !data.titulo || !String(data.titulo).trim()) {
      return res.status(400).json({ error: true, message: "O título da atividade é obrigatório." });
    }

    const exigenciaFoto = resolveExigenciaFoto(data);
    const fotoObrigatoria = exigenciaFoto !== "nenhuma";

    if (modo === "programacao") {
      const etapasPadrao = Array.isArray(data.etapasPadrao)
        ? data.etapasPadrao.map((s: any) => String(s || "").trim()).filter(Boolean)
        : [];
      const savedProg = await upsertAtividadeProgramada({
        ...data,
        exigenciaFoto,
        fotoObrigatoria,
        etapasPadrao,
        criadoPor: data.criadoPor || autorNome,
      });
      const targetDate = data.dataReferencia || data.dataInicio || getTodayBrazilStr();
      await materializeProgramacoesForDate(targetDate);
      broadcastAtividadesUpdate(req, { action: "programacao_upsert", programacao: savedProg });
      return res.json({ success: true, programacao: savedProg });
    } else {
      const existing = data.id ? await getAtividadeOperacionalById(data.id) : null;
      const mergedEtapas =
        data.etapas !== undefined
          ? sanitizeEtapas(data.etapas, existing?.etapas || [])
          : existing?.etapas || [];

      let historicoEventos = existing?.historicoEventos || [];
      if (!existing) {
        historicoEventos = appendEvento([], "criada", autorNome, data.funcionarioDestinoNome ? `Designada para ${data.funcionarioDestinoNome}` : "Aberta para a equipe");
      } else if (
        data.funcionarioDestinoNome !== undefined &&
        normalizeName(data.funcionarioDestinoNome) !== normalizeName(existing.funcionarioDestinoNome)
      ) {
        historicoEventos = appendEvento(
          historicoEventos,
          "reatribuida",
          autorNome,
          data.funcionarioDestinoNome ? `Designada para ${data.funcionarioDestinoNome}` : "Aberta para a equipe"
        );
      }

      const savedAtv = await upsertAtividadeOperacional({
        ...(existing || {}),
        ...data,
        exigenciaFoto,
        fotoObrigatoria,
        etapas: mergedEtapas,
        frequenciaOrigem: data.frequenciaOrigem || existing?.frequenciaOrigem || "avulsa",
        dataProgramada: data.dataProgramada || existing?.dataProgramada || getTodayBrazilStr(),
        // Preserva execução e auditoria ao editar atividade já existente
        status: existing ? existing.status : data.status || "pendente",
        iniciadoEm: existing ? existing.iniciadoEm : data.iniciadoEm || null,
        concluidoEm: existing ? existing.concluidoEm : data.concluidoEm || null,
        pausadoEm: existing ? existing.pausadoEm : null,
        tempoPausadoSegundos: existing ? existing.tempoPausadoSegundos : 0,
        motivoPausa: existing ? existing.motivoPausa : null,
        duracaoSegundos: existing ? existing.duracaoSegundos : null,
        duracaoBrutaSegundos: existing ? existing.duracaoBrutaSegundos : null,
        executadoPorId: existing ? existing.executadoPorId : null,
        executadoPorNome: existing ? existing.executadoPorNome : null,
        fotosAntes: existing ? existing.fotosAntes : sanitizeFotos(data.fotosAntes, autorNome),
        fotosDepois: existing ? existing.fotosDepois : [],
        fotoConferenciaUrl: existing ? existing.fotoConferenciaUrl : null,
        observacaoExecucao: existing ? existing.observacaoExecucao : null,
        validacaoStatus: existing ? existing.validacaoStatus : null,
        validadoPor: existing ? existing.validadoPor : null,
        validadoEm: existing ? existing.validadoEm : null,
        observacaoValidacao: existing ? existing.observacaoValidacao : null,
        contagemRefacoes: existing ? existing.contagemRefacoes : 0,
        historicoEventos,
        criadoPor: existing?.criadoPor || data.criadoPor || autorNome,
      });
      broadcastAtividadesUpdate(req, { action: "atividade_upsert", atividade: savedAtv });
      return res.json({ success: true, atividade: savedAtv });
    }
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/save ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar atividade." });
  }
});

// Excluir atividade ou programação recorrente (Admin ou Gerente Marina)
router.post("/delete", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const { id, modo } = req.body;
    if (!id) {
      return res.status(400).json({ error: true, message: "ID não informado." });
    }

    if (modo === "programacao") {
      await deleteAtividadeProgramada(id);
      broadcastAtividadesUpdate(req, { action: "programacao_delete", id });
    } else {
      await deleteAtividadeOperacional(id);
      broadcastAtividadesUpdate(req, { action: "atividade_delete", id });
    }

    res.json({ success: true });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/delete ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao excluir registro." });
  }
});

// Iniciar atividade (Registra timestamp inicial, foto ANTES se enviada, e trava para um único executor)
router.post("/:id/iniciar", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const executorNome = (req.body?.executorNome || user?.nome || user?.username || "Colaborador").trim();
    const executorId = req.body?.executorId || user?.id || user?.username || "";
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }

    if (existing.status === "concluida") {
      return res.status(409).json({
        error: true,
        message: `Esta atividade já foi concluída por ${existing.executadoPorNome || "outro colaborador"}.`,
      });
    }

    if (
      (existing.status === "em_andamento" || existing.status === "pausada") &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(executorNome)
    ) {
      return res.status(409).json({
        error: true,
        message: `Esta atividade já está sendo realizada por ${existing.executadoPorNome}. Apenas uma pessoa pode executá-la.`,
      });
    }

    if (
      !isManager &&
      existing.funcionarioDestinoNome &&
      normalizeName(existing.funcionarioDestinoNome) !== normalizeName(executorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: `Esta atividade foi direcionada especificamente para ${existing.funcionarioDestinoNome}.`,
      });
    }

    const incomingAntes = Array.isArray(req.body?.fotosAntes)
      ? req.body.fotosAntes
      : req.body?.fotoAntesUrl
      ? [{ url: req.body.fotoAntesUrl }]
      : [];
    const fotosAntes = mergeFotos(existing.fotosAntes || [], incomingAntes, executorNome);

    const exigencia = resolveExigenciaFoto(existing);
    if (!isManager && exigencia === "antes_e_depois" && fotosAntes.length === 0) {
      return res.status(400).json({
        error: true,
        message: "Anexe ao menos 1 foto de ANTES para iniciar este processo.",
      });
    }

    const iniciadoEm = existing.iniciadoEm || new Date().toISOString();
    let historicoEventos = existing.historicoEventos || [];
    if (incomingAntes.length > 0) {
      historicoEventos = appendEvento(
        historicoEventos,
        "foto_antes",
        executorNome,
        `${incomingAntes.length} foto(s) de ANTES registrada(s)`
      );
    }
    historicoEventos = appendEvento(historicoEventos, "iniciada", executorNome);

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "em_andamento",
      iniciadoEm,
      pausadoEm: null,
      motivoPausa: null,
      executadoPorId: executorId,
      executadoPorNome: executorNome,
      fotosAntes,
      validacaoStatus: existing.validacaoStatus === "refacao" ? "pendente" : existing.validacaoStatus,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_iniciada", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/iniciar ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao iniciar atividade." });
  }
});

// Pausar atividade em andamento
router.post("/:id/pausar", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const executorNome = (req.body?.executorNome || user?.nome || user?.username || "Colaborador").trim();
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }
    if (existing.status !== "em_andamento") {
      return res.status(409).json({
        error: true,
        message: "Apenas atividades em execução podem ser pausadas.",
      });
    }
    if (
      !isManager &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(executorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: `Somente ${existing.executadoPorNome} ou a gerência pode pausar esta atividade.`,
      });
    }

    const motivo = typeof req.body?.motivo === "string" && req.body.motivo.trim()
      ? req.body.motivo.trim()
      : "Pausa operacional";
    const pausadoEm = new Date().toISOString();
    const historicoEventos = appendEvento(existing.historicoEventos, "pausada", executorNome, motivo);

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "pausada",
      pausadoEm,
      motivoPausa: motivo,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_pausada", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/pausar ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao pausar atividade." });
  }
});

// Retomar atividade pausada
router.post("/:id/retomar", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const executorNome = (req.body?.executorNome || user?.nome || user?.username || "Colaborador").trim();
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }
    if (existing.status !== "pausada") {
      return res.status(409).json({
        error: true,
        message: "Esta atividade não está pausada.",
      });
    }
    if (
      !isManager &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(executorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: `Somente ${existing.executadoPorNome} ou a gerência pode retomar esta atividade.`,
      });
    }

    const nowMs = Date.now();
    const pausedSinceMs = existing.pausadoEm ? new Date(existing.pausadoEm).getTime() : nowMs;
    const extraPauseSec = isNaN(pausedSinceMs) ? 0 : Math.max(0, Math.round((nowMs - pausedSinceMs) / 1000));
    const tempoPausadoSegundos = Number(existing.tempoPausadoSegundos || 0) + extraPauseSec;
    const historicoEventos = appendEvento(
      existing.historicoEventos,
      "retomada",
      executorNome,
      extraPauseSec > 0 ? `Pausa de ${extraPauseSec}s` : null
    );

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "em_andamento",
      pausadoEm: null,
      motivoPausa: null,
      tempoPausadoSegundos,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_retomada", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/retomar ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao retomar atividade." });
  }
});

// Salvar progresso intermediário em tempo real (etapas, fotos antes/depois, observação)
router.post("/:id/progresso", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const actorNome = (req.body?.executorNome || user?.nome || user?.username || "Colaborador").trim();
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }

    if (
      !isManager &&
      existing.status !== "pendente" &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(actorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: `Somente ${existing.executadoPorNome} ou a gerência pode atualizar este processo.`,
      });
    }

    const fotosAntes =
      req.body?.fotosAntes !== undefined
        ? sanitizeFotos(req.body.fotosAntes, actorNome)
        : existing.fotosAntes || [];
    const fotosDepois =
      req.body?.fotosDepois !== undefined
        ? sanitizeFotos(req.body.fotosDepois, actorNome)
        : existing.fotosDepois || [];
    const etapas =
      req.body?.etapas !== undefined
        ? sanitizeEtapas(req.body.etapas, existing.etapas || [])
        : existing.etapas || [];
    const observacaoExecucao =
      req.body?.observacaoExecucao !== undefined
        ? req.body.observacaoExecucao
        : existing.observacaoExecucao;

    let historicoEventos = existing.historicoEventos || [];
    if (fotosAntes.length > (existing.fotosAntes?.length || 0)) {
      historicoEventos = appendEvento(
        historicoEventos,
        "foto_antes",
        actorNome,
        `${fotosAntes.length} foto(s) de ANTES`
      );
    }
    if (fotosDepois.length > (existing.fotosDepois?.length || 0)) {
      historicoEventos = appendEvento(
        historicoEventos,
        "foto_depois",
        actorNome,
        `${fotosDepois.length} foto(s) de DEPOIS`
      );
    }

    const updated = await upsertAtividadeOperacional({
      ...existing,
      fotosAntes,
      fotosDepois,
      fotoConferenciaUrl: fotosDepois[0]?.url || existing.fotoConferenciaUrl || null,
      etapas,
      observacaoExecucao,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_progresso", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/progresso ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao salvar progresso." });
  }
});

// Concluir atividade (Registra timestamp final, duração líquida/bruta e fotos Antes/Depois)
router.post("/:id/concluir", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const executorNome = (req.body?.executorNome || user?.nome || user?.username || "Colaborador").trim();
    const executorId = req.body?.executorId || user?.id || user?.username || "";
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const { fotoConferenciaUrl, observacaoExecucao, fotosAntes: bodyAntes, fotosDepois: bodyDepois, etapas: bodyEtapas } =
      req.body || {};

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }

    if (existing.status === "concluida") {
      return res.status(409).json({
        error: true,
        message: `Esta atividade já foi concluída por ${existing.executadoPorNome || "outro colaborador"}.`,
      });
    }

    if (
      !isManager &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(executorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: `Somente ${existing.executadoPorNome} (quem iniciou a atividade) ou a gerência pode concluí-la.`,
      });
    }

    const fotosAntes =
      bodyAntes !== undefined
        ? sanitizeFotos(bodyAntes, executorNome)
        : existing.fotosAntes || [];

    const rawDepois =
      bodyDepois !== undefined
        ? bodyDepois
        : fotoConferenciaUrl
        ? [{ url: fotoConferenciaUrl }]
        : existing.fotosDepois || [];
    const fotosDepois = sanitizeFotos(rawDepois, executorNome);
    const finalFotoUrl = fotosDepois[0]?.url || fotoConferenciaUrl || existing.fotoConferenciaUrl || null;

    const exigencia = resolveExigenciaFoto(existing);
    if (exigencia === "antes_e_depois" && !isManager) {
      if (fotosAntes.length === 0) {
        return res.status(400).json({
          error: true,
          message: "Esta atividade exige pelo menos 1 foto de ANTES para ser concluída.",
        });
      }
      if (fotosDepois.length === 0 && !finalFotoUrl) {
        return res.status(400).json({
          error: true,
          message: "Esta atividade exige pelo menos 1 foto de DEPOIS para ser concluída.",
        });
      }
    } else if (exigencia === "depois" && fotosDepois.length === 0 && !finalFotoUrl) {
      return res.status(400).json({
        error: true,
        message: "O envio de pelo menos 1 foto de DEPOIS é obrigatório para finalizar esta atividade.",
      });
    }

    const concluidoEm = new Date().toISOString();
    const concluidoMs = new Date(concluidoEm).getTime();
    const iniciadoEm = existing.iniciadoEm || concluidoEm;
    const iniciadoMs = new Date(iniciadoEm).getTime();

    let tempoPausadoSegundos = Number(existing.tempoPausadoSegundos || 0);
    if (existing.status === "pausada" && existing.pausadoEm) {
      const pausedSinceMs = new Date(existing.pausadoEm).getTime();
      if (!isNaN(pausedSinceMs)) {
        tempoPausadoSegundos += Math.max(0, Math.round((concluidoMs - pausedSinceMs) / 1000));
      }
    }

    const duracaoBrutaSegundos = Math.max(1, Math.round((concluidoMs - iniciadoMs) / 1000));
    const duracaoSegundos = Math.max(1, duracaoBrutaSegundos - tempoPausadoSegundos);

    const etapas =
      bodyEtapas !== undefined
        ? sanitizeEtapas(bodyEtapas, existing.etapas || [])
        : existing.etapas || [];

    const historicoEventos = appendEvento(
      existing.historicoEventos,
      "concluida",
      executorNome,
      `${fotosAntes.length} foto(s) antes · ${fotosDepois.length} foto(s) depois`
    );

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "concluida",
      iniciadoEm,
      concluidoEm,
      pausadoEm: null,
      motivoPausa: null,
      tempoPausadoSegundos,
      duracaoSegundos,
      duracaoBrutaSegundos,
      executadoPorId: existing.executadoPorId || executorId,
      executadoPorNome: existing.executadoPorNome || executorNome,
      fotoConferenciaUrl: finalFotoUrl,
      fotosAntes,
      fotosDepois,
      etapas,
      observacaoExecucao:
        observacaoExecucao !== undefined ? observacaoExecucao : existing.observacaoExecucao,
      validacaoStatus: "pendente",
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_concluida", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/concluir ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao concluir atividade." });
  }
});

// Conferência do Gestor: Aprovar ou Solicitar Refação
router.post("/:id/validar", requireMarinaManagerOrAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const gestorNome = (user?.nome || user?.username || "Gestor").trim();
    const { decisao, observacao } = req.body || {};

    if (decisao !== "aprovada" && decisao !== "refacao") {
      return res.status(400).json({ error: true, message: "Decisão inválida (aprovada ou refacao)." });
    }

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }

    const nowIso = new Date().toISOString();
    const obsClean = typeof observacao === "string" && observacao.trim() ? observacao.trim() : null;

    if (decisao === "aprovada") {
      const historicoEventos = appendEvento(existing.historicoEventos, "aprovada", gestorNome, obsClean);
      const updated = await upsertAtividadeOperacional({
        ...existing,
        validacaoStatus: "aprovada",
        validadoPor: gestorNome,
        validadoEm: nowIso,
        observacaoValidacao: obsClean,
        historicoEventos,
      });
      broadcastAtividadesUpdate(req, { action: "atividade_aprovada", atividade: updated });
      return res.json({ success: true, atividade: updated });
    }

    // Solicitação de refação: preserva histórico + contagem, limpa execução atual e devolve ao funcionário
    if (!obsClean) {
      return res.status(400).json({
        error: true,
        message: "Informe o motivo ou o que precisa ser refeito.",
      });
    }

    const tempoAnterior = existing.duracaoSegundos ? `${existing.duracaoSegundos}s` : "sem tempo";
    const prevExec = existing.executadoPorNome || "colaborador";
    const detalheHistorico = `${obsClean} (Execução anterior por ${prevExec}: ${tempoAnterior})`;
    const historicoEventos = appendEvento(existing.historicoEventos, "refacao", gestorNome, detalheHistorico);

    const etapasReset = (Array.isArray(existing.etapas) ? existing.etapas : []).map((et: any) => ({
      ...et,
      concluida: false,
      concluidaEm: null,
      concluidaPor: null,
    }));

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "pendente",
      iniciadoEm: null,
      concluidoEm: null,
      pausadoEm: null,
      tempoPausadoSegundos: 0,
      motivoPausa: null,
      duracaoSegundos: null,
      duracaoBrutaSegundos: null,
      executadoPorId: null,
      executadoPorNome: null,
      fotoConferenciaUrl: null,
      fotosDepois: [],
      etapas: etapasReset,
      validacaoStatus: "refacao",
      validadoPor: gestorNome,
      validadoEm: nowIso,
      observacaoValidacao: obsClean,
      contagemRefacoes: Number(existing.contagemRefacoes || 0) + 1,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_refacao", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/validar ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao validar atividade." });
  }
});

// Reabrir atividade ou cancelar início
router.post("/:id/reabrir", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = (req as any).user;
    const executorNome = (req.body?.executorNome || user?.nome || user?.username || "").trim();
    const userRole = (user?.role || "").toLowerCase().trim();
    const isManager = userRole === "admin" || userRole === "marina_gerente";

    const existing = await getAtividadeOperacionalById(id);
    if (!existing) {
      return res.status(404).json({ error: true, message: "Atividade não encontrada." });
    }

    if (
      !isManager &&
      existing.executadoPorNome &&
      normalizeName(existing.executadoPorNome) !== normalizeName(executorNome)
    ) {
      return res.status(403).json({
        error: true,
        message: "Apenas quem iniciou a atividade ou o gerente pode reabri-la.",
      });
    }

    const historicoEventos = appendEvento(
      existing.historicoEventos,
      "reaberta",
      executorNome || user?.nome || "Gestor"
    );

    const etapasReset = (Array.isArray(existing.etapas) ? existing.etapas : []).map((et: any) => ({
      ...et,
      concluida: false,
      concluidaEm: null,
      concluidaPor: null,
    }));

    const updated = await upsertAtividadeOperacional({
      ...existing,
      status: "pendente",
      iniciadoEm: null,
      concluidoEm: null,
      pausadoEm: null,
      tempoPausadoSegundos: 0,
      motivoPausa: null,
      duracaoSegundos: null,
      duracaoBrutaSegundos: null,
      executadoPorId: null,
      executadoPorNome: null,
      fotoConferenciaUrl: null,
      fotosAntes: [],
      fotosDepois: [],
      etapas: etapasReset,
      observacaoExecucao: null,
      validacaoStatus: existing.validacaoStatus === "refacao" ? "refacao" : null,
      historicoEventos,
    });

    broadcastAtividadesUpdate(req, { action: "atividade_reaberta", atividade: updated });
    res.json({ success: true, atividade: updated });
  } catch (err: any) {
    console.error("[POST /atividades-operacionais/:id/reabrir ERROR]:", err);
    res.status(500).json({ error: true, message: err.message || "Erro ao reabrir atividade." });
  }
});

export default router;
