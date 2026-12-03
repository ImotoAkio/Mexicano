import React, { useState, useEffect, useMemo } from 'react';
import {
  Ship,
  Gauge,
  Sliders,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Search,
} from 'lucide-react';
import { Embarcacao } from '../../types';
import { boatDB, getAdminToken } from '../../db';
import { getBoatCode, isJetSkiBoat } from '../../utils/boatUtils';
import {
  BoatChecklistConfig,
  GlobalChecklistConfig,
  ChecklistTemplateConfig,
  getBoatChecklistEditorValue,
  isBoatUsingCustomChecklist,
  normalizeGlobalChecklistConfig,
} from '../../utils/checklistConfig';
import { useChecklistGlobalConfig } from '../../hooks/useChecklistGlobalConfig';
import ChecklistTemplateEditor from './ChecklistTemplateEditor';
import BoatChecklistConfigEditor from './BoatChecklistConfigEditor';

interface ChecklistConfigPanelProps {
  boats: Embarcacao[];
  reloadData?: () => void;
}

export default function ChecklistConfigPanel({
  boats,
  reloadData,
}: ChecklistConfigPanelProps) {
  const { config: serverGlobalConfig, saveGlobalConfig } = useChecklistGlobalConfig();
  const [subTab, setSubTab] = useState<'lancha' | 'jet' | 'embarcacao'>('lancha');

  // Estado editável da configuração global
  const [draftGlobal, setDraftGlobal] = useState<GlobalChecklistConfig>(() =>
    normalizeGlobalChecklistConfig(serverGlobalConfig)
  );
  const [isSavingGlobal, setIsSavingGlobal] = useState(false);
  const [globalFeedback, setGlobalFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setDraftGlobal(normalizeGlobalChecklistConfig(serverGlobalConfig));
  }, [serverGlobalConfig]);

  // Estado da aba "Por Embarcação"
  const sortedBoats = useMemo(
    () => [...(boats || [])].sort((a, b) => getBoatCode(a).localeCompare(getBoatCode(b))),
    [boats]
  );
  const [boatSearch, setBoatSearch] = useState('');
  const [selectedBoatId, setSelectedBoatId] = useState<string>(() => sortedBoats[0]?.id || '');

  useEffect(() => {
    if (!selectedBoatId && sortedBoats.length > 0) {
      setSelectedBoatId(sortedBoats[0].id);
    }
  }, [selectedBoatId, sortedBoats]);

  const filteredBoats = useMemo(() => {
    const q = boatSearch.trim().toLowerCase();
    if (!q) return sortedBoats;
    return sortedBoats.filter(
      (b) =>
        (b.nome || '').toLowerCase().includes(q) ||
        (b.numero || '').toLowerCase().includes(q) ||
        getBoatCode(b).toLowerCase().includes(q) ||
        (b.modelo || '').toLowerCase().includes(q)
    );
  }, [sortedBoats, boatSearch]);

  const selectedBoat = useMemo(
    () => sortedBoats.find((b) => b.id === selectedBoatId) || null,
    [sortedBoats, selectedBoatId]
  );
  const selectedBoatIsJet = selectedBoat ? isJetSkiBoat(selectedBoat) : false;

  const [boatConfigDraft, setBoatConfigDraft] = useState<BoatChecklistConfig>(() =>
    getBoatChecklistEditorValue(selectedBoat, selectedBoatIsJet, serverGlobalConfig)
  );
  const [isSavingBoat, setIsSavingBoat] = useState(false);
  const [boatFeedback, setBoatFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setBoatConfigDraft(
      getBoatChecklistEditorValue(selectedBoat, selectedBoatIsJet, serverGlobalConfig)
    );
    setBoatFeedback(null);
  }, [selectedBoat, selectedBoatIsJet, serverGlobalConfig]);

  const handleSaveGlobal = async () => {
    setIsSavingGlobal(true);
    setGlobalFeedback(null);
    try {
      const saved = await saveGlobalConfig(draftGlobal);
      setDraftGlobal(saved);
      setGlobalFeedback({
        type: 'success',
        message: 'Padrão global salvo e aplicado imediatamente para os marinheiros de pátio!',
      });
    } catch (err: any) {
      setGlobalFeedback({
        type: 'error',
        message: err?.message || 'Não foi possível salvar o padrão global.',
      });
    } finally {
      setIsSavingGlobal(false);
    }
  };

  const handleSaveBoatConfig = async () => {
    if (!selectedBoat) return;
    setIsSavingBoat(true);
    setBoatFeedback(null);
    try {
      const isCustom = boatConfigDraft.mode === 'custom';
      const nextAcessorios: any = { ...(selectedBoat.acessorios || {}) };

      if (isCustom) {
        const accIds = new Set(boatConfigDraft.acessorios.map((a) => a.id));
        nextAcessorios.tenda = accIds.has('tenda');
        nextAcessorios.mesa = accIds.has('mesa');
        nextAcessorios.bancosCadeiras = accIds.has('cadeiras');
        nextAcessorios.churrasqueira = accIds.has('churrasqueira');
        nextAcessorios.som = accIds.has('som') || Boolean(selectedBoat.temSom);
        nextAcessorios.ducha = accIds.has('ducha');
        nextAcessorios.solario = accIds.has('solario');
        nextAcessorios.extintores = boatConfigDraft.itensSeguranca.some((s) => s.id === 'extintor');
        nextAcessorios.checklistConfig = {
          ...boatConfigDraft,
          mode: 'custom',
          configured: true,
        };
      } else {
        nextAcessorios.checklistConfig = {
          mode: 'global',
          configured: false,
          itensSeguranca: [],
          acessorios: [],
        };
      }

      const updatedBoat = boatDB.update(selectedBoat.id, {
        acessorios: nextAcessorios,
      });

      const token = getAdminToken() || localStorage.getItem('admin_token');
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ type: 'boats', action: 'upsert', data: updatedBoat }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || 'Falha ao salvar configuração da embarcação.');
      }

      reloadData?.();
      setBoatFeedback({
        type: 'success',
        message: `Checklist da embarcação ${getBoatCode(selectedBoat)} atualizado com sucesso!`,
      });
    } catch (err: any) {
      setBoatFeedback({
        type: 'error',
        message: err?.message || 'Erro ao salvar configuração da embarcação.',
      });
    } finally {
      setIsSavingBoat(false);
    }
  };

  const updateTemplate = (target: 'lancha' | 'jet', next: ChecklistTemplateConfig) => {
    setGlobalFeedback(null);
    setDraftGlobal((prev) => ({
      ...prev,
      [target]: next,
    }));
  };

  const formattedUpdatedAt = serverGlobalConfig.updatedAt
    ? new Date(serverGlobalConfig.updatedAt).toLocaleString('pt-BR')
    : null;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-6 space-y-6">
      {/* Header + Sub-abas */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="w-5 h-5 text-blue-600" />
            <span>Configuração do Checklist do Marinheiro</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Defina os ângulos de foto, itens de segurança, acessórios e obrigatoriedade no checklist de pátio.
            {formattedUpdatedAt && (
              <span className="ml-1.5 text-slate-400">
                (Última atualização: {formattedUpdatedAt}
                {serverGlobalConfig.updatedBy ? ` por ${serverGlobalConfig.updatedBy}` : ''})
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0 self-start lg:self-auto flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('lancha')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'lancha'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Ship className="w-3.5 h-3.5" />
            <span>Padrão Lanchas</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('jet')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'jet'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Padrão Jet Skis</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('embarcacao')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subTab === 'embarcacao'
                ? 'bg-white text-violet-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Por Embarcação</span>
          </button>
        </div>
      </div>

      {/* Conteúdo: Padrão Lanchas ou Jet Skis */}
      {(subTab === 'lancha' || subTab === 'jet') && (
        <div className="space-y-5">
          {globalFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                globalFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {globalFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              )}
              <span>{globalFeedback.message}</span>
            </div>
          )}

          <ChecklistTemplateEditor
            value={subTab === 'lancha' ? draftGlobal.lancha : draftGlobal.jet}
            onChange={(next) => updateTemplate(subTab, next)}
            isJetSki={subTab === 'jet'}
          />

          <div className="flex justify-end pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => void handleSaveGlobal()}
              disabled={isSavingGlobal}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
            >
              {isSavingGlobal ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {isSavingGlobal ? 'Salvando...' : 'Salvar Padrão Global'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Conteúdo: Por Embarcação */}
      {subTab === 'embarcacao' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Lista pesquisável de embarcações */}
          <div className="lg:col-span-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={boatSearch}
                onChange={(e) => setBoatSearch(e.target.value)}
                placeholder="Buscar embarcação por código ou nome..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
              />
            </div>

            <div className="border border-slate-200 rounded-xl max-h-[520px] overflow-y-auto divide-y divide-slate-100 bg-slate-50/40">
              {filteredBoats.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Nenhuma embarcação encontrada.
                </div>
              ) : (
                filteredBoats.map((b) => {
                  const active = b.id === selectedBoatId;
                  const isJet = isJetSkiBoat(b);
                  const isCustom = isBoatUsingCustomChecklist(b);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBoatId(b.id)}
                      className={`w-full p-3 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active ? 'bg-blue-50/90 border-l-4 border-l-blue-600' : 'hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {getBoatCode(b)}
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium shrink-0">
                            {isJet ? 'Jet Ski' : 'Lancha'}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {b.nome}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          isCustom
                            ? 'bg-violet-100 text-violet-800'
                            : 'bg-slate-200/80 text-slate-600'
                        }`}
                      >
                        {isCustom ? 'Personalizado' : 'Global'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Editor da embarcação selecionada */}
          <div className="lg:col-span-8 space-y-4">
            {selectedBoat ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      {getBoatCode(selectedBoat)} — {selectedBoat.nome}
                    </h4>
                    <p className="text-xs text-slate-500">
                      {selectedBoatIsJet ? 'Jet Ski' : 'Lancha'} ·{' '}
                      {boatConfigDraft.mode === 'custom'
                        ? 'Regras personalizadas para esta embarcação'
                        : 'Usando o padrão global'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleSaveBoatConfig()}
                    disabled={isSavingBoat}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {isSavingBoat ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSavingBoat ? 'Salvando...' : 'Salvar Configuração da Embarcação'}
                    </span>
                  </button>
                </div>

                {boatFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      boatFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {boatFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                    )}
                    <span>{boatFeedback.message}</span>
                  </div>
                )}

                <BoatChecklistConfigEditor
                  value={boatConfigDraft}
                  onChange={(next) => {
                    setBoatFeedback(null);
                    setBoatConfigDraft(next);
                  }}
                  isJetSki={selectedBoatIsJet}
                />
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                Selecione uma embarcação à esquerda para configurar seu checklist.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
