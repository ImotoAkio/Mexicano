import React, { useState } from 'react';
import {
  Camera,
  ShieldCheck,
  Package,
  Sliders,
  Plus,
  X,
  Trash2,
  RotateCcw,
  CheckSquare,
  Check,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import {
  ChecklistTemplateConfig,
  ChecklistAngleConfig,
  BoatChecklistItemConfig,
  ChecklistPhotoMode,
  getSafetyCatalogForBoatType,
  getAccessoriesCatalogForBoatType,
  DEFAULT_LANCHA_SAFETY_IDS,
  DEFAULT_JET_SAFETY_IDS,
  DEFAULT_ANGLE_CATALOG_JET,
  DEFAULT_ANGLE_CATALOG_LANCHA,
  DEFAULT_CHECKLIST_OPTIONS,
  normalizeChecklistOptions,
  slugifyChecklistItemId,
} from '../../utils/checklistConfig';

interface ChecklistTemplateEditorProps {
  value: ChecklistTemplateConfig;
  onChange: (next: ChecklistTemplateConfig) => void;
  isJetSki?: boolean;
  disabled?: boolean;
}

const PHOTO_MODE_OPTIONS: Array<{ value: ChecklistPhotoMode; label: string }> = [
  { value: 'required', label: 'Exigir foto' },
  { value: 'optional', label: 'Foto opcional' },
  { value: 'none', label: 'Sem foto' },
];

export default function ChecklistTemplateEditor({
  value,
  onChange,
  isJetSki = false,
  disabled = false,
}: ChecklistTemplateEditorProps) {
  const [newAngleName, setNewAngleName] = useState('');
  const [newAngleDesc, setNewAngleDesc] = useState('');
  const [newSafetyLabel, setNewSafetyLabel] = useState('');
  const [newAccessoryLabel, setNewAccessoryLabel] = useState('');

  const safetyCatalog = getSafetyCatalogForBoatType(isJetSki);
  const accessoriesCatalog = getAccessoriesCatalogForBoatType(isJetSki);

  const angles = Array.isArray(value.angles) ? value.angles : [];
  const safetyItems = Array.isArray(value.itensSeguranca) ? value.itensSeguranca : [];
  const accessoryItems = Array.isArray(value.acessorios) ? value.acessorios : [];
  const options = normalizeChecklistOptions(value.options || DEFAULT_CHECKLIST_OPTIONS);

  const safetyIds = new Set(safetyItems.map((i) => i.id));
  const accessoryIds = new Set(accessoryItems.map((i) => i.id));

  const activeAnglesCount = angles.filter((a) => a.enabled).length;
  const requiredAnglesCount = angles.filter((a) => a.enabled && a.required).length;

  const updateTemplate = (patch: Partial<ChecklistTemplateConfig>) => {
    if (disabled) return;
    onChange({
      angles,
      itensSeguranca: safetyItems,
      acessorios: accessoryItems,
      options,
      ...patch,
    });
  };

  /* ── ÂNGULOS / SEÇÕES ── */

  const toggleAngleEnabled = (angleKey: string) => {
    updateTemplate({
      angles: angles.map((a) =>
        a.angleKey === angleKey ? { ...a, enabled: !a.enabled } : a
      ),
    });
  };

  const toggleAngleRequired = (angleKey: string) => {
    updateTemplate({
      angles: angles.map((a) =>
        a.angleKey === angleKey ? { ...a, required: !a.required } : a
      ),
    });
  };

  const updateAngle = (angleKey: string, patch: Partial<ChecklistAngleConfig>) => {
    updateTemplate({
      angles: angles.map((a) => (a.angleKey === angleKey ? { ...a, ...patch } : a)),
    });
  };

  const removeCustomAngle = (angleKey: string) => {
    updateTemplate({
      angles: angles.filter((a) => a.angleKey !== angleKey),
    });
  };

  const restoreDefaultAngles = () => {
    const base = isJetSki ? DEFAULT_ANGLE_CATALOG_JET : DEFAULT_ANGLE_CATALOG_LANCHA;
    updateTemplate({
      angles: base.map((a) => ({ ...a })),
    });
  };

  const setAllActiveAnglesRequired = (req: boolean) => {
    updateTemplate({
      angles: angles.map((a) => (a.enabled ? { ...a, required: req } : a)),
    });
  };

  const handleAddCustomAngle = () => {
    if (disabled) return;
    const name = newAngleName.trim();
    if (!name) return;
    const baseKey = slugifyChecklistItemId(name, 'ang');
    const exists = angles.some((a) => a.angleKey === baseKey);
    const angleKey = exists ? `${baseKey}_${Date.now().toString(36)}` : baseKey;
    const newAngle: ChecklistAngleConfig = {
      id: angleKey,
      angleKey,
      name,
      description: newAngleDesc.trim() || 'Seção personalizada solicitada pela administração',
      enabled: true,
      required: true,
      isCustom: true,
      allowMultiple: !isJetSki,
      minPhotos: 1,
    };
    updateTemplate({ angles: [...angles, newAngle] });
    setNewAngleName('');
    setNewAngleDesc('');
  };

  /* ── EQUIPAMENTOS DE SEGURANÇA ── */

  const toggleSafetyCatalogItem = (item: BoatChecklistItemConfig) => {
    if (disabled) return;
    const exists = safetyIds.has(item.id);
    const nextList = exists
      ? safetyItems.filter((i) => i.id !== item.id)
      : [
          ...safetyItems,
          {
            id: item.id,
            label: item.label,
            required: true,
            photoMode: 'required' as ChecklistPhotoMode,
            allowMultiplePhotos: true,
            minPhotos: 1,
          },
        ];
    updateTemplate({ itensSeguranca: nextList });
  };

  const updateSafetyItem = (id: string, patch: Partial<BoatChecklistItemConfig>) => {
    updateTemplate({
      itensSeguranca: safetyItems.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });
  };

  const removeSafetyItem = (id: string) => {
    updateTemplate({
      itensSeguranca: safetyItems.filter((i) => i.id !== id),
    });
  };

  const handleAddCustomSafety = () => {
    if (disabled) return;
    const label = newSafetyLabel.trim();
    if (!label) return;
    const baseId = slugifyChecklistItemId(label, 'seg');
    const id = safetyIds.has(baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId;
    updateTemplate({
      itensSeguranca: [
        ...safetyItems,
        {
          id,
          label,
          required: true,
          photoMode: 'required',
          allowMultiplePhotos: true,
          minPhotos: 1,
        },
      ],
    });
    setNewSafetyLabel('');
  };

  const applySafetyPreset = (preset: 'lancha' | 'jet' | 'clear') => {
    if (disabled) return;
    if (preset === 'clear') {
      updateTemplate({ itensSeguranca: [] });
      return;
    }
    const targetCatalog = getSafetyCatalogForBoatType(preset === 'jet');
    const byId = new Map(targetCatalog.map((i) => [i.id, i]));
    const ids = preset === 'jet' ? DEFAULT_JET_SAFETY_IDS : DEFAULT_LANCHA_SAFETY_IDS;
    const list = ids
      .map((id) => byId.get(id))
      .filter((x): x is BoatChecklistItemConfig => Boolean(x))
      .map((item) => ({
        id: item.id,
        label: item.label,
        required: true,
        photoMode: 'required' as ChecklistPhotoMode,
        allowMultiplePhotos: true,
        minPhotos: 1,
      }));
    updateTemplate({ itensSeguranca: list });
  };

  /* ── ACESSÓRIOS ── */

  const toggleAccessoryCatalogItem = (item: BoatChecklistItemConfig) => {
    if (disabled) return;
    const exists = accessoryIds.has(item.id);
    const nextList = exists
      ? accessoryItems.filter((i) => i.id !== item.id)
      : [
          ...accessoryItems,
          {
            id: item.id,
            label: item.label,
            required: false,
            photoMode: 'none' as ChecklistPhotoMode,
            allowMultiplePhotos: true,
            minPhotos: 1,
          },
        ];
    updateTemplate({ acessorios: nextList });
  };

  const updateAccessoryItem = (id: string, patch: Partial<BoatChecklistItemConfig>) => {
    updateTemplate({
      acessorios: accessoryItems.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });
  };

  const removeAccessoryItem = (id: string) => {
    updateTemplate({
      acessorios: accessoryItems.filter((i) => i.id !== id),
    });
  };

  const handleAddCustomAccessory = () => {
    if (disabled) return;
    const label = newAccessoryLabel.trim();
    if (!label) return;
    const baseId = slugifyChecklistItemId(label, 'acc');
    const id = accessoryIds.has(baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId;
    updateTemplate({
      acessorios: [
        ...accessoryItems,
        {
          id,
          label,
          required: false,
          photoMode: 'none',
          allowMultiplePhotos: true,
          minPhotos: 1,
        },
      ],
    });
    setNewAccessoryLabel('');
  };

  const renderConfiguredItemCard = (
    item: BoatChecklistItemConfig,
    kind: 'safety' | 'accessory'
  ) => {
    const isCustom =
      kind === 'safety'
        ? !safetyCatalog.some((c) => c.id === item.id)
        : !accessoriesCatalog.some((c) => c.id === item.id);
    const isRequired =
      typeof item.required === 'boolean' ? item.required : kind === 'safety';
    const photoMode: ChecklistPhotoMode =
      item.photoMode || (kind === 'safety' ? 'required' : 'none');
    const allowMultiplePhotos = item.allowMultiplePhotos !== false;
    const minPhotos = item.minPhotos && item.minPhotos >= 1 ? item.minPhotos : 1;

    const onUpdate = (patch: Partial<BoatChecklistItemConfig>) =>
      kind === 'safety' ? updateSafetyItem(item.id, patch) : updateAccessoryItem(item.id, patch);
    const onRemove = () =>
      kind === 'safety' ? removeSafetyItem(item.id) : removeAccessoryItem(item.id);

    return (
      <div
        key={item.id}
        className="p-3 bg-white border border-slate-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shadow-2xs"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-800 truncate">{item.label}</span>
          {isCustom && (
            <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-bold shrink-0">
              Personalizado
            </span>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          {/* Obrigatório vs Opcional */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onUpdate({ required: !isRequired })}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
              disabled ? 'cursor-default opacity-80' : 'cursor-pointer'
            } ${
              isRequired
                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
            }`}
            title="Define se o marinheiro é obrigado a preencher este item para concluir"
          >
            {isRequired ? 'Obrigatório' : 'Opcional'}
          </button>

          {/* Modo de Foto */}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            {PHOTO_MODE_OPTIONS.map((opt) => {
              const active = photoMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdate({ photoMode: opt.value })}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all ${
                    disabled ? 'cursor-default' : 'cursor-pointer'
                  } ${
                    active
                      ? opt.value === 'required'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : opt.value === 'optional'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-slate-800 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Múltiplas fotos + mínimo (quando exige/permite foto) */}
          {photoMode !== 'none' && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onUpdate({
                    allowMultiplePhotos: !allowMultiplePhotos,
                    minPhotos: !allowMultiplePhotos ? minPhotos : 1,
                  })
                }
                className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                  disabled ? 'cursor-default opacity-80' : 'cursor-pointer'
                } ${
                  allowMultiplePhotos
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                }`}
                title="Permite enviar várias fotos para este item"
              >
                <Layers className="w-3 h-3" />
                <span>{allowMultiplePhotos ? 'Várias fotos' : '1 foto'}</span>
              </button>

              {photoMode === 'required' && isRequired && allowMultiplePhotos && (
                <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg px-1.5 py-0.5">
                  <span className="text-[10px] font-bold text-slate-500">Mín:</span>
                  {[1, 2, 3].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      disabled={disabled}
                      onClick={() => onUpdate({ minPhotos: qty })}
                      className={`w-5 h-5 rounded text-[10px] font-bold transition-colors ${
                        disabled ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        minPhotos === qty
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {!disabled && (
            <button
              type="button"
              onClick={onRemove}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              title="Remover item"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Seção 1: Ângulos / Seções de Foto da Embarcação */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-blue-600" />
              <span>
                {isJetSki ? 'Ângulos de Foto do Jet Ski' : 'Seções de Foto da Lancha'}
              </span>
              <span className="ml-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-extrabold normal-case">
                {activeAnglesCount} ativos · {requiredAnglesCount} obrigatórias
              </span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-1">
              {isJetSki
                ? 'Ative ou desative ângulos e defina se cada foto é obrigatória ou opcional.'
                : 'Como a lancha é maior, cada seção pode aceitar várias fotos (e você pode definir um mínimo opcional de fotos por seção).'}
            </p>
          </div>

          {!disabled && (
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={restoreDefaultAngles}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restaurar padrão</span>
              </button>
              <button
                type="button"
                onClick={() => setAllActiveAnglesRequired(true)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                Todas obrigatórias
              </button>
              <button
                type="button"
                onClick={() => setAllActiveAnglesRequired(false)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600 cursor-pointer"
              >
                Todas opcionais
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {angles.map((angle) => {
            const allowMultiple = Boolean(angle.allowMultiple);
            const minPhotos = angle.minPhotos && angle.minPhotos >= 1 ? angle.minPhotos : 1;

            return (
              <div
                key={angle.angleKey}
                className={`p-3 rounded-xl border flex flex-col gap-2.5 transition-all ${
                  angle.enabled
                    ? 'bg-white border-slate-200 shadow-2xs'
                    : 'bg-slate-100/80 border-slate-200/70 opacity-65'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleAngleEnabled(angle.angleKey)}
                    className={`flex items-start gap-2.5 min-w-0 flex-1 text-left ${
                      disabled ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors mt-0.5 ${
                        angle.enabled
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-300 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-800 block leading-snug">
                        {angle.name}
                      </span>
                      {angle.description && (
                        <span className="text-[10px] text-slate-500 block leading-snug mt-0.5">
                          {angle.description}
                        </span>
                      )}
                    </div>
                  </button>

                  {angle.isCustom && !disabled && (
                    <button
                      type="button"
                      onClick={() => removeCustomAngle(angle.angleKey)}
                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                      title="Excluir seção/ângulo personalizado"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {angle.enabled ? (
                  <div className="flex items-center flex-wrap gap-1.5 pl-7">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleAngleRequired(angle.angleKey)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                        disabled ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        angle.required
                          ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                          : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {angle.required ? 'Obrigatória' : 'Opcional'}
                    </button>

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        updateAngle(angle.angleKey, {
                          allowMultiple: !allowMultiple,
                          minPhotos: !allowMultiple ? minPhotos : 1,
                        })
                      }
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-colors ${
                        disabled ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        allowMultiple
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                          : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>{allowMultiple ? 'Várias fotos' : '1 foto'}</span>
                    </button>

                    {allowMultiple && angle.required && (
                      <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg px-1.5 py-0.5">
                        <span className="text-[10px] font-bold text-slate-500">Mín:</span>
                        {[1, 2, 3, 4].map((qty) => (
                          <button
                            key={qty}
                            type="button"
                            disabled={disabled}
                            onClick={() => updateAngle(angle.angleKey, { minPhotos: qty })}
                            className={`w-4 h-4 rounded text-[10px] font-bold transition-colors ${
                              disabled ? 'cursor-default' : 'cursor-pointer'
                            } ${
                              minPhotos === qty
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            {qty}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="pl-7">
                    <span className="px-2 py-0.5 rounded-lg bg-slate-200/80 text-slate-500 text-[10px] font-semibold">
                      Desativado
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!disabled && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
            <input
              type="text"
              value={newAngleName}
              onChange={(e) => setNewAngleName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomAngle();
                }
              }}
              placeholder="Nova seção/ângulo personalizado (ex: Área Gourmet / Targa)"
              className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
            />
            <input
              type="text"
              value={newAngleDesc}
              onChange={(e) => setNewAngleDesc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomAngle();
                }
              }}
              placeholder="Descrição curta (opcional)"
              className="sm:w-56 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
            />
            <button
              type="button"
              onClick={handleAddCustomAngle}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar Seção</span>
            </button>
          </div>
        )}
      </div>

      {/* Seção 2: Equipamentos de Segurança */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                Equipamentos de Segurança ({isJetSki ? 'Jet Ski' : 'Lancha'})
              </span>
              <span className="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold normal-case">
                {safetyItems.length} selecionado(s)
              </span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-1">
              Selecione os itens aplicáveis a {isJetSki ? 'Jet Skis' : 'Lanchas'} e configure obrigatoriedade, foto e múltiplas fotos.
            </p>
          </div>

          {!disabled && (
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => applySafetyPreset(isJetSki ? 'jet' : 'lancha')}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isJetSki ? 'Padrão Jet' : 'Padrão Lancha'}</span>
              </button>
              {safetyItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => applySafetyPreset('clear')}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {safetyCatalog.map((item) => {
            const active = safetyIds.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => toggleSafetyCatalogItem(item)}
                className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                  disabled ? 'cursor-default opacity-90' : 'cursor-pointer active:scale-[0.98]'
                } ${
                  active
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900 shadow-2xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">{item.label}</span>
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 text-[10px] font-bold ${
                    active ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {active ? '✓' : '+'}
                </span>
              </button>
            );
          })}
        </div>

        {safetyItems.length > 0 && (
          <div className="space-y-2 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Regras dos itens de segurança ativos
            </span>
            <div className="space-y-2">
              {safetyItems.map((item) => renderConfiguredItemCard(item, 'safety'))}
            </div>
          </div>
        )}

        {!disabled && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newSafetyLabel}
              onChange={(e) => setNewSafetyLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomSafety();
                }
              }}
              placeholder={
                isJetSki
                  ? 'Adicionar outro item de Jet Ski (ex: Apito / Lanterna)'
                  : 'Adicionar outro item de Lancha (ex: Defensas de Reserva)'
              }
              className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
            />
            <button
              type="button"
              onClick={handleAddCustomSafety}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        )}
      </div>

      {/* Seção 3: Acessórios da Embarcação */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
        <div className="border-b border-slate-200 pb-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Package className="w-4 h-4 text-blue-600" />
            <span>
              Acessórios ({isJetSki ? 'Jet Ski' : 'Lancha'})
            </span>
            <span className="ml-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-extrabold normal-case">
              {accessoryItems.length} selecionado(s)
            </span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
            <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>
              No checklist do marinheiro aparecem apenas os acessórios solicitados pelo cliente na confirmação da reserva; as regras configuradas aqui definem foto e obrigatoriedade quando solicitados.
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {accessoriesCatalog.map((item) => {
            const active = accessoryIds.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => toggleAccessoryCatalogItem(item)}
                className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                  disabled ? 'cursor-default opacity-90' : 'cursor-pointer active:scale-[0.98]'
                } ${
                  active
                    ? 'bg-blue-50 border-blue-400 text-blue-950 shadow-2xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">{item.label}</span>
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 text-[10px] font-bold ${
                    active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {active ? '✓' : '+'}
                </span>
              </button>
            );
          })}
        </div>

        {accessoryItems.length > 0 && (
          <div className="space-y-2 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Regras dos acessórios ativos
            </span>
            <div className="space-y-2">
              {accessoryItems.map((item) => renderConfiguredItemCard(item, 'accessory'))}
            </div>
          </div>
        )}

        {!disabled && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newAccessoryLabel}
              onChange={(e) => setNewAccessoryLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomAccessory();
                }
              }}
              placeholder={
                isJetSki
                  ? 'Adicionar outro acessório de Jet Ski (ex: Suporte de Pesca)'
                  : 'Adicionar outro acessório de Lancha (ex: Gelo / Wakeboard)'
              }
              className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
            />
            <button
              type="button"
              onClick={handleAddCustomAccessory}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        )}
      </div>

      {/* Seção 4: Regras Gerais do Checklist */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="border-b border-slate-200 pb-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-slate-700" />
            <span>Regras Gerais do Checklist</span>
          </h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              updateTemplate({
                options: { ...options, requireObsOnIssue: !options.requireObsOnIssue },
              })
            }
            className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all ${
              disabled ? 'cursor-default opacity-80' : 'cursor-pointer'
            } ${
              options.requireObsOnIssue
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
            }`}
          >
            <div>
              <span className="text-xs font-bold block">
                Exigir observação quando houver falta / avaria
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                Se algum item for marcado como Falta/Avaria, o marinheiro precisa preencher uma observação.
              </span>
            </div>
            <span
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                options.requireObsOnIssue ? 'bg-amber-500 justify-end' : 'bg-slate-200 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              updateTemplate({
                options: { ...options, allowGallery: !options.allowGallery },
              })
            }
            className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all ${
              disabled ? 'cursor-default opacity-80' : 'cursor-pointer'
            } ${
              options.allowGallery
                ? 'bg-blue-50 border-blue-300 text-blue-950'
                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
            }`}
          >
            <div className="flex items-start gap-2">
              <ImageIcon className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <span className="text-xs font-bold block">
                  Permitir escolher fotos da galeria do aparelho
                </span>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Quando desativado, o marinheiro só poderá enviar fotos capturadas na hora pela câmera.
                </span>
              </div>
            </div>
            <span
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                options.allowGallery ? 'bg-blue-600 justify-end' : 'bg-slate-200 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
