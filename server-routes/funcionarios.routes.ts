import { Router } from "express";
import bcrypt from "bcryptjs";
import { requireAdminAuth, sensitiveLimiter } from "./middlewares";
import {
  deleteAdmin, updateAdmin, createAdmin, getAllAdmins,
  deleteFolga, upsertFolga,
  deleteMecanico, upsertMecanico,
  deleteFuncionario, upsertFuncionario, getFuncionarios,
  upsertEPI, deleteEPI, saveHistoricoEPI,
  upsertCatalogoEPI, deleteCatalogoEPI,
  getConfigValue, setConfigValue,
  getAllFuncionariosDocumentos, getDocumentosByFuncionario, upsertFuncionarioDocumento, deleteFuncionarioDocumento,
  getAllFuncionariosOcorrencias, getOcorrenciasByFuncionario, upsertFuncionarioOcorrencia, deleteFuncionarioOcorrencia
} from "../server-db";

const router = Router();

const DEFAULT_DP_CONFIG = {
  maxDomingosMes: 1,
  maxSemanasMes: 2,
  bloquearDuplicidadeMesmaData: true,
  alertarCoberturaPorSetor: true,
  maxAusentesPorSetor: {
    Administrativo: 1,
    Operacional: 2,
    Marina: 2,
    Manutenção: 1,
    Atendimento: 1,
    "Serviços Gerais": 1,
    Comercial: 1,
    Financeiro: 1,
  } as Record<string, number>,
  diasAvisoExperiencia: 15,
  diasAvisoDocumentos: 30,
  setores: [
    "Administrativo",
    "Operacional",
    "Marina",
    "Manutenção",
    "Atendimento",
    "Serviços Gerais",
    "Comercial",
    "Financeiro",
  ],
};

// ==========================================
// Admin Users (RH - Access Control)
// ==========================================
router.get("/admin/users", requireAdminAuth, async (req, res) => {
  try {
    const admins = await getAllAdmins();
    res.json(admins);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch admins" });
  }
});

router.post("/admin/users/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      await deleteAdmin(data.id);
    } else if (action === 'upsert') {
      const isPartnerRole = String(data.role || '').toLowerCase().trim() === 'passeios_vale';
      if (!isPartnerRole && !data.funcionarioId) {
        return res.status(400).json({ error: true, message: "É obrigatório associar um colaborador do DP ao usuário." });
      }
      if (data.id) {
        let hash;
        if (data.password) {
          hash = await bcrypt.hash(data.password, 12);
        }
        await updateAdmin(data.id, data.username, hash, data.role, data.funcionarioId || null, data.nome || null);
      } else {
        const hash = await bcrypt.hash(data.password, 12);
        await createAdmin(data.username, hash, data.role || 'admin', data.funcionarioId || null, data.nome || null);
      }
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save admin user" });
  }
});

// ==========================================
// Funcionarios
// ==========================================
router.get("/funcionarios", requireAdminAuth, async (req, res) => {
  try {
    const list = await getFuncionarios();
    res.json(list);
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to fetch funcionarios" });
  }
});

router.post("/funcionarios/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      await deleteFuncionario(data.id);
    } else if (action === 'upsert') {
      await upsertFuncionario(data);
    }
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Funcionario Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Failed to save funcionario" });
  }
});

// ==========================================
// Folgas
// ==========================================
router.post("/folgas/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      await deleteFolga(data.id);
    } else if (action === 'upsert') {
      await upsertFolga(data);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save folga" });
  }
});

// ==========================================
// Mecanicos
// ==========================================
router.post("/mecanicos/save", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  const { action, data } = req.body;
  try {
    if (action === 'delete') {
      await deleteMecanico(data.id);
    } else if (action === 'upsert') {
      await upsertMecanico(data);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: true, message: err.message || "Failed to save mecanico" });
  }
});

// ==========================================
// EPIs (Equipamento de Proteção Individual)
// ==========================================
router.post("/funcionarios/:id/epis", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const { id, ...epiData } = req.body;
    const finalId = id || `epi_${Date.now()}`;
    await upsertEPI(req.params.id, { ...epiData, id: finalId });
    res.json({ success: true, id: finalId });
  } catch (err: any) {
    console.error("[EPI Save Error]", err);
    res.status(500).json({ error: true, message: err.message });
  }
});

router.delete("/epis/:id", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    await deleteEPI(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    console.error("[EPI Delete Error]", err);
    res.status(500).json({ error: true, message: err.message });
  }
});

router.post("/funcionarios/:id/historico-epi", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const logData = req.body;
    await saveHistoricoEPI({ 
      ...logData, 
      funcionarioId: req.params.id,
      id: logData.id || `hist_epi_${Date.now()}`
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Historico EPI Save Error]", err);
    res.status(500).json({ error: true, message: err.message });
  }
});

// ==========================================
// Catalogo EPIs
// ==========================================
router.post("/catalogo-epis", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const { id, ...epiData } = req.body;
    const finalId = id || `epi_cat_${Date.now()}_${Math.floor(Math.random()*1000)}`;
    await upsertCatalogoEPI({ ...epiData, id: finalId });
    res.json({ success: true, id: finalId });
  } catch (err: any) {
    console.error("[Catalogo EPI Save Error]", err);
    res.status(500).json({ error: true, message: err.message });
  }
});

router.delete("/catalogo-epis/:id", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    await deleteCatalogoEPI(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Catalogo EPI Delete Error]", err);
    res.status(500).json({ error: true, message: err.message });
  }
});

// ==========================================
// DP Configuracoes & Regras
// ==========================================
router.get("/dp/config", requireAdminAuth, async (req, res) => {
  try {
    const raw = await getConfigValue("dp_config");
    let parsed: Record<string, any> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = {};
      }
    }
    const merged = {
      ...DEFAULT_DP_CONFIG,
      ...parsed,
      maxAusentesPorSetor: {
        ...DEFAULT_DP_CONFIG.maxAusentesPorSetor,
        ...(parsed?.maxAusentesPorSetor || {}),
      },
      setores: Array.isArray(parsed?.setores) && parsed.setores.length > 0
        ? parsed.setores
        : DEFAULT_DP_CONFIG.setores,
    };
    res.json(merged);
  } catch (err: any) {
    console.error("[DP Config Get Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao carregar configurações do DP" });
  }
});

router.post("/dp/config", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const incoming = req.body || {};
    const sanitized = {
      ...DEFAULT_DP_CONFIG,
      maxDomingosMes: Math.max(0, Number(incoming.maxDomingosMes ?? DEFAULT_DP_CONFIG.maxDomingosMes)),
      maxSemanasMes: Math.max(0, Number(incoming.maxSemanasMes ?? DEFAULT_DP_CONFIG.maxSemanasMes)),
      bloquearDuplicidadeMesmaData: incoming.bloquearDuplicidadeMesmaData !== undefined
        ? Boolean(incoming.bloquearDuplicidadeMesmaData)
        : DEFAULT_DP_CONFIG.bloquearDuplicidadeMesmaData,
      alertarCoberturaPorSetor: incoming.alertarCoberturaPorSetor !== undefined
        ? Boolean(incoming.alertarCoberturaPorSetor)
        : DEFAULT_DP_CONFIG.alertarCoberturaPorSetor,
      maxAusentesPorSetor: incoming.maxAusentesPorSetor && typeof incoming.maxAusentesPorSetor === 'object'
        ? incoming.maxAusentesPorSetor
        : DEFAULT_DP_CONFIG.maxAusentesPorSetor,
      diasAvisoExperiencia: Math.max(1, Number(incoming.diasAvisoExperiencia ?? DEFAULT_DP_CONFIG.diasAvisoExperiencia)),
      diasAvisoDocumentos: Math.max(1, Number(incoming.diasAvisoDocumentos ?? DEFAULT_DP_CONFIG.diasAvisoDocumentos)),
      setores: Array.isArray(incoming.setores) && incoming.setores.length > 0
        ? incoming.setores.map((s: any) => String(s).trim()).filter(Boolean)
        : DEFAULT_DP_CONFIG.setores,
    };
    await setConfigValue("dp_config", JSON.stringify(sanitized));
    res.json({ success: true, config: sanitized });
  } catch (err: any) {
    console.error("[DP Config Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar configurações do DP" });
  }
});

// ==========================================
// Folgas em Lote
// ==========================================
router.post("/folgas/batch", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: true, message: "Lista de folgas vazia." });
    }
    for (const item of items) {
      if (!item?.id || !item?.funcionarioId || !item?.data) continue;
      await upsertFolga(item);
    }
    res.json({ success: true, count: items.length });
  } catch (err: any) {
    console.error("[Folgas Batch Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao registrar folgas em lote" });
  }
});

// ==========================================
// Documentos dos Colaboradores
// ==========================================
router.get("/dp/documentos", requireAdminAuth, async (req, res) => {
  try {
    const docs = await getAllFuncionariosDocumentos();
    res.json(docs);
  } catch (err: any) {
    console.error("[DP Documentos All Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao buscar documentos do DP" });
  }
});

router.get("/funcionarios/:id/documentos", requireAdminAuth, async (req, res) => {
  try {
    const docs = await getDocumentosByFuncionario(req.params.id);
    res.json(docs);
  } catch (err: any) {
    console.error("[Funcionario Documentos Get Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao buscar documentos" });
  }
});

router.post("/funcionarios/:id/documentos", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const doc = req.body || {};
    if (!doc.titulo || !doc.url) {
      return res.status(400).json({ error: true, message: "Título e URL do documento são obrigatórios." });
    }
    const finalDoc = {
      ...doc,
      id: doc.id || `doc_dp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      funcionarioId: req.params.id,
      createdAt: doc.createdAt || new Date().toISOString(),
    };
    await upsertFuncionarioDocumento(finalDoc);
    res.json({ success: true, documento: finalDoc });
  } catch (err: any) {
    console.error("[Funcionario Documento Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar documento" });
  }
});

router.delete("/funcionarios/documentos/:docId", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    await deleteFuncionarioDocumento(req.params.docId);
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Funcionario Documento Delete Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao remover documento" });
  }
});

// ==========================================
// Ocorrências & Histórico Funcional
// ==========================================
router.get("/dp/ocorrencias", requireAdminAuth, async (req, res) => {
  try {
    const ocos = await getAllFuncionariosOcorrencias();
    res.json(ocos);
  } catch (err: any) {
    console.error("[DP Ocorrencias All Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao buscar ocorrências do DP" });
  }
});

router.get("/funcionarios/:id/ocorrencias", requireAdminAuth, async (req, res) => {
  try {
    const ocos = await getOcorrenciasByFuncionario(req.params.id);
    res.json(ocos);
  } catch (err: any) {
    console.error("[Funcionario Ocorrencias Get Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao buscar ocorrências" });
  }
});

router.post("/funcionarios/:id/ocorrencias", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    const oco = req.body || {};
    if (!oco.titulo || !oco.data) {
      return res.status(400).json({ error: true, message: "Título e data da ocorrência são obrigatórios." });
    }
    const user = (req as any).user;
    const finalOco = {
      ...oco,
      id: oco.id || `oco_dp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      funcionarioId: req.params.id,
      tipo: oco.tipo || 'anotacao',
      registradoPor: oco.registradoPor || user?.nome || user?.username || 'Admin',
      createdAt: oco.createdAt || new Date().toISOString(),
    };
    await upsertFuncionarioOcorrencia(finalOco);
    res.json({ success: true, ocorrencia: finalOco });
  } catch (err: any) {
    console.error("[Funcionario Ocorrencia Save Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao salvar ocorrência" });
  }
});

router.delete("/funcionarios/ocorrencias/:ocoId", requireAdminAuth, sensitiveLimiter, async (req, res) => {
  try {
    await deleteFuncionarioOcorrencia(req.params.ocoId);
    res.json({ success: true });
  } catch (err: any) {
    console.error("[Funcionario Ocorrencia Delete Error]", err);
    res.status(500).json({ error: true, message: err.message || "Falha ao remover ocorrência" });
  }
});

export default router;
