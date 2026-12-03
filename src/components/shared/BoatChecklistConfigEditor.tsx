import React from 'react';
import { Globe, Sliders, RotateCcw, Camera, ShieldCheck, Package } from 'lucide-react';
import {
  BoatChecklistConfig,
  ChecklistTemplateConfig,
  normalizeChecklistTemplate,
} from '../../utils/checklistConfig';
import { useChecklistGlobalConfig } from '../../hooks/useChecklistGlobalConfig';
import ChecklistTemplateEditor from './ChecklistTemplateEditor';

interface BoatChecklistConfigEditorProps {
  value: BoatChecklistConfig;
  onChange: (next: BoatChecklistConfig) => void;
  isJetSki?: boolean;
  disabled?: boolean;
}

export default function BoatChecklistConfigEditor({
  value,
  onChange,
  isJetSki = false,
  disabled = false,
}: BoatChecklistConfigEditorProps) {
  const { config: globalConfig } = useChecklistGlobalConfig();
  const globalTemplate = normalizeChecklistTemplate(
    isJetSki ? globalConfig.jet : globalConfig.lancha,
    isJetSki
  );

  const isCustomMode =
    value.mode === 'custom' || (value.mode !== 'global' && value.configured === true);

  const currentCustomTemplate: ChecklistTemplateConfig = normalizeChecklistTemplate(
    {
      angles: Array.isArray(value.angles) ? value.angles : globalTemplate.angles,
      itensSeguranca: value.itensSeguranca,
      acessorios: value.acessorios,
      options: value.options || globalTemplate.options,
    },
    isJetSki
  );

  const switchToCustom = () => {
    if (disabled) return;
    onChange({
      mode: 'custom',
      configured: true,
      angles: globalTemplate.angles.map((a) => ({ ...a })),
      itensSeguranca: globalTemplate.itensSeguranca.map((s) => ({ ...s })),
      acessorios: globalTemplate.acessorios.map((a) => ({ ...a })),
      options: { ...(globalTemplate.options || {}) },
    });
  };

  const switchToGlobal = () => {
    if (disabled) return;
    onChange({
      mode: 'global',
      configured: false,
      itensSeguranca: [],
      acessorios: [],
    });
  };

  const globalActiveAngles = globalTemplate.angles.filter((a) => a.enabled).length;
  const globalRequiredAngles = globalTemplate.angles.filter((a) => a.enabled && a.required).length;
  const globalMultiAngles = globalTemplate.angles.filter((a) => a.enabled && a.allowMultiple).length;
  const globalPhotoSafety = globalTemplate.itensSeguranca.filter(
    (s) => (s.photoMode || 'required') === 'required'
  ).length;
  const globalCheckSafety = globalTemplate.itensSeguranca.length - globalPhotoSafety;

  return (
    <div className="space-y-4">
      {/* Seletor de Modo (Global vs Personalizado) */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isCustomMode
                ? 'bg-violet-100 text-violet-700'
                : 'bg-blue-100 text-blue-700'
            }`}
          >
            {isCustomMode ? <Sliders className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs font-extrabold text-slate-900 block">
              {isCustomMode
                ? 'Configuração Personalizada desta Embarcação'
                : `Seguindo Padrão Global (${isJetSki ? 'Jet Ski' : 'Lancha'})`}
            </span>
            <span className="text-[11px] text-slate-500 block">
              {isCustomMode
                ? 'Esta embarcação usa regras próprias que sobrescrevem o padrão global.'
                : 'Qualquer alteração no padrão global será aplicada automaticamente a esta embarcação.'}
            </span>
          </div>
        </div>

        {!disabled && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={switchToGlobal}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                !isCustomMode
                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Padrão Global ({isJetSki ? 'Jet Ski' : 'Lancha'})
            </button>
            <button
              type="button"
              onClick={switchToCustom}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                isCustomMode
                  ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Personalizado
            </button>
          </div>
        )}
      </div>

      {!isCustomMode ? (
        <div className="p-5 bg-white border border-slate-200 rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">
                Resumo do Padrão Global ({isJetSki ? 'Jet Ski' : 'Lancha'})
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Itens atualmente exigidos do marinheiro de pátio ao iniciar o checklist desta embarcação.
              </p>
            </div>
            {!disabled && (
              <button
                type="button"
                onClick={switchToCustom}
                className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer shrink-0"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Personalizar esta embarcação</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
                <Camera className="w-4 h-4 text-blue-600" />
                <span>{isJetSki ? 'Ângulos de Foto' : 'Seções de Foto'}</span>
              </div>
              <p className="text-sm font-extrabold text-slate-900">
                {globalActiveAngles} ativo(s)
              </p>
              <p className="text-[11px] text-slate-600">
                {globalRequiredAngles} obrigatória(s)
                {globalMultiAngles > 0 ? ` · ${globalMultiAngles} multi-foto` : ''}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Segurança</span>
              </div>
              <p className="text-sm font-extrabold text-slate-900">
                {globalTemplate.itensSeguranca.length} item(ns)
              </p>
              <p className="text-[11px] text-slate-600">
                {globalPhotoSafety} com foto obrigatória · {globalCheckSafety} checagem
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Package className="w-4 h-4 text-blue-600" />
                <span>Acessórios</span>
              </div>
              <p className="text-sm font-extrabold text-slate-900">
                {globalTemplate.acessorios.length} item(ns)
              </p>
              <p className="text-[11px] text-slate-600">
                {globalTemplate.options?.allowGallery !== false ? 'Galeria liberada' : 'Somente câmera'}
                {globalTemplate.options?.requireObsOnIssue ? ' · Obs. obrigatória em avaria' : ''}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {!disabled && (
            <div className="flex items-center justify-between px-3 py-2 bg-violet-50 border border-violet-200 rounded-xl">
              <span className="text-xs font-bold text-violet-900">
                Modo Personalizado ativo para esta embarcação
              </span>
              <button
                type="button"
                onClick={switchToGlobal}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-[11px] font-bold text-violet-800 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Voltar ao Padrão Global</span>
              </button>
            </div>
          )}

          <ChecklistTemplateEditor
            value={currentCustomTemplate}
            onChange={(nextTemplate) =>
              onChange({
                mode: 'custom',
                configured: true,
                angles: nextTemplate.angles,
                itensSeguranca: nextTemplate.itensSeguranca,
                acessorios: nextTemplate.acessorios,
                options: nextTemplate.options,
              })
            }
            isJetSki={isJetSki}
            disabled={disabled}
          />
        </div>
      )}
    </div>
  );
}
