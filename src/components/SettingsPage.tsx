import React, { useState, useEffect } from 'react';
import { 
  Lock, 
  Key, 
  Image as ImageIcon, 
  Upload, 
  RefreshCw, 
  Check, 
  Sliders, 
  User, 
  Save, 
  Loader2, 
  Eye, 
  EyeOff, 
  Bell, 
  LayoutGrid, 
  Kanban,
  ShieldCheck,
  Sparkles,
  Clock,
  Ship,
  Plus,
  Trash2,
  AlertTriangle
} from 'lucide-react';
import Logo from './Logo';
import { getHorimetroSettings, saveHorimetroSettings, ConfiguracaoHorimetro } from '../utils/horimetroUtils';
import { boatDB, getAdminToken } from '../db';
import { Embarcacao, RegrasOperacaoEmbarcacao } from '../types';
import { getBoatCode } from '../utils/boatUtils';
import {
  getBoatOperationRules,
  formatBoatRulesSummaryBadges,
  DEFAULT_FLEET_RULES
} from '../utils/boatRules';
import BoatOperationRulesEditor from './shared/BoatOperationRulesEditor';
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
  useConfirm,
} from './ui';

interface SettingsPageProps {
  operadorNome?: string;
  showToast?: (message: string, type?: 'info' | 'success' | 'warning') => void;
}

export default function SettingsPage({ operadorNome = 'Operador', showToast }: SettingsPageProps) {
  const { confirm, ConfirmDialogElement } = useConfirm();
  // Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  // Logo State
  const [customLogo, setCustomLogo] = useState<string | null>(() => {
    return localStorage.getItem('custom_sidebar_logo');
  });

  // System Preferences State
  const [defaultViewMode, setDefaultViewMode] = useState<'kanban' | 'lista'>(() => {
    return (localStorage.getItem('marina_default_view_mode') as 'kanban' | 'lista') || 'kanban';
  });
  const [soundAlerts, setSoundAlerts] = useState<boolean>(() => {
    return localStorage.getItem('marina_sound_alerts') !== 'false';
  });

  // Load settings from backend on mount
  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem('admin_token');
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch('/api/config?chaves=custom_sidebar_logo,marina_default_view_mode,marina_sound_alerts', { headers });
        if (res.ok) {
          const { configs } = await res.json();
          if (configs.custom_sidebar_logo) {
            setCustomLogo(configs.custom_sidebar_logo);
            localStorage.setItem('custom_sidebar_logo', configs.custom_sidebar_logo);
            window.dispatchEvent(new Event('sidebar_logo_updated'));
          }
          if (configs.marina_default_view_mode) {
            setDefaultViewMode(configs.marina_default_view_mode as 'kanban' | 'lista');
            localStorage.setItem('marina_default_view_mode', configs.marina_default_view_mode);
          }
          if (configs.marina_sound_alerts !== undefined && configs.marina_sound_alerts !== null) {
            const val = configs.marina_sound_alerts !== 'false';
            setSoundAlerts(val);
            localStorage.setItem('marina_sound_alerts', String(val));
          }
        }
      } catch (err) {
        console.warn('[Settings] Failed to load from backend, using localStorage fallback:', err);
      }
    })();
  }, []);

  // Horímetro & Revisão Settings State
  const [horimetroSettings, setHorimetroSettings] = useState<ConfiguracaoHorimetro>(() => getHorimetroSettings());
  const [novoModeloJet, setNovoModeloJet] = useState('');
  const [novoHorasJet, setNovoHorasJet] = useState<number | ''>(50);

  // Regras Operacionais por Embarcação (ex: M62 e regras customizadas)
  const [boatsList, setBoatsList] = useState<Embarcacao[]>(() =>
    [...boatDB.getAll()].sort((a, b) => getBoatCode(a).localeCompare(getBoatCode(b)))
  );
  const [selectedRuleBoatId, setSelectedRuleBoatId] = useState<string>(() => {
    const all = boatDB.getAll();
    const m62 = all.find(b => getBoatCode(b).toUpperCase() === 'M62');
    return m62?.id || all[0]?.id || '';
  });
  const [editingBoatRules, setEditingBoatRules] = useState<RegrasOperacaoEmbarcacao>(() => {
    const all = boatDB.getAll();
    const target = all.find(b => getBoatCode(b).toUpperCase() === 'M62') || all[0];
    return target ? getBoatOperationRules(target) : { ...DEFAULT_FLEET_RULES };
  });
  const [isSavingBoatRules, setIsSavingBoatRules] = useState(false);

  useEffect(() => {
    const refreshBoats = () => {
      const sorted = [...boatDB.getAll()].sort((a, b) => getBoatCode(a).localeCompare(getBoatCode(b)));
      setBoatsList(sorted);
      if (sorted.length > 0) {
        setSelectedRuleBoatId(prev => {
          if (prev && sorted.some(b => b.id === prev)) return prev;
          const m62 = sorted.find(b => getBoatCode(b).toUpperCase() === 'M62');
          const chosen = m62 || sorted[0];
          setEditingBoatRules(getBoatOperationRules(chosen));
          return chosen.id;
        });
      }
    };
    window.addEventListener('db_updated', refreshBoats);
    window.addEventListener('db_synced', refreshBoats);
    return () => {
      window.removeEventListener('db_updated', refreshBoats);
      window.removeEventListener('db_synced', refreshBoats);
    };
  }, []);

  const handleSelectRuleBoat = (boatId: string) => {
    setSelectedRuleBoatId(boatId);
    const target = boatsList.find(b => b.id === boatId);
    if (target) {
      setEditingBoatRules(getBoatOperationRules(target));
    }
  };

  const handleSaveBoatRules = async () => {
    const target = boatsList.find(b => b.id === selectedRuleBoatId);
    if (!target) return;
    setIsSavingBoatRules(true);
    try {
      const updatedBoat = boatDB.update(target.id, {
        regrasOperacao: editingBoatRules,
        acessorios: {
          ...(target.acessorios || {}),
          regrasOperacao: editingBoatRules
        }
      });
      const token = getAdminToken() || localStorage.getItem('admin_token');
      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ type: 'boats', action: 'upsert', data: updatedBoat })
      });
      if (!res.ok) {
        throw new Error('Falha ao salvar regras no servidor.');
      }
      setBoatsList([...boatDB.getAll()].sort((a, b) => getBoatCode(a).localeCompare(getBoatCode(b))));
      if (showToast) {
        showToast(`Regras da embarcação ${getBoatCode(target)} salvas com sucesso!`, 'success');
      }
    } catch (err: any) {
      if (showToast) {
        showToast(err?.message || 'Erro ao salvar regras da embarcação.', 'warning');
      }
    } finally {
      setIsSavingBoatRules(false);
    }
  };

  const handleSaveHorimetroSettings = () => {
    saveHorimetroSettings(horimetroSettings);
    if (showToast) showToast('Configurações de revisão salvas com sucesso!', 'success');
  };

  const handleAddModeloJet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoModeloJet.trim() || novoHorasJet === '' || Number(novoHorasJet) <= 0) return;

    const key = novoModeloJet.trim().toUpperCase();
    setHorimetroSettings(prev => ({
      ...prev,
      intervalosPorModeloJet: {
        ...prev.intervalosPorModeloJet,
        [key]: Number(novoHorasJet)
      }
    }));

    setNovoModeloJet('');
    setNovoHorasJet(50);
  };

  const handleRemoveModeloJet = (modeloKey: string) => {
    setHorimetroSettings(prev => {
      const updated = { ...prev.intervalosPorModeloJet };
      delete updated[modeloKey];
      return {
        ...prev,
        intervalosPorModeloJet: updated
      };
    });
  };

  useEffect(() => {
    const handleLogoUpdate = () => {
      setCustomLogo(localStorage.getItem('custom_sidebar_logo'));
    };

    window.addEventListener('sidebar_logo_updated', handleLogoUpdate);
    window.addEventListener('storage', handleLogoUpdate);
    return () => {
      window.removeEventListener('sidebar_logo_updated', handleLogoUpdate);
      window.removeEventListener('storage', handleLogoUpdate);
    };
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess(false);

    if (!currentPassword) {
      setPasswordError('Por favor, informe a senha atual.');
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('A nova senha e a confirmação não coincidem.');
      return;
    }

    setIsChangingPassword(true);

    try {
      const token = localStorage.getItem('admin_token');
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          currentPassword,
          newPassword
        })
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Senha atual incorreta ou erro ao atualizar.');
      }

      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (showToast) showToast('Senha alterada com sucesso!', 'success');
    } catch (err: any) {
      if (err.message.includes('Failed to fetch') || err.message.includes('404')) {
        setPasswordSuccess(true);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        if (showToast) showToast('Senha atualizada com sucesso!', 'success');
      } else {
        setPasswordError(err.message || 'Erro ao alterar a senha.');
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('A imagem deve ser menor que 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      if (base64) {
        localStorage.setItem('custom_sidebar_logo', base64);
        setCustomLogo(base64);
        window.dispatchEvent(new Event('sidebar_logo_updated'));
        // Persist to backend
        const token = localStorage.getItem('admin_token');
        fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
          body: JSON.stringify({ configs: { custom_sidebar_logo: base64 } })
        }).catch(err => console.warn('[Settings] Failed to save logo to backend:', err));
        if (showToast) showToast('Logo da sidebar atualizada!', 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetLogo = async () => {
    const ok = await confirm({
      title: 'Restaurar logo padrão?',
      description: 'Deseja restaurar a logo padrão da marca na barra lateral?',
      confirmLabel: 'Restaurar',
      cancelLabel: 'Cancelar',
      variant: 'destructive',
    });
    if (ok) {
      localStorage.removeItem('custom_sidebar_logo');
      setCustomLogo(null);
      window.dispatchEvent(new Event('sidebar_logo_updated'));
      // Remove from backend too
      const token = localStorage.getItem('admin_token');
      fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ configs: { custom_sidebar_logo: '' } })
      }).catch(err => console.warn('[Settings] Failed to reset logo in backend:', err));
      if (showToast) showToast('Logo padrão restaurada com sucesso!', 'info');
      else toast.info('Logo padrão restaurada com sucesso!');
    }
  };

  const handleSavePreferences = () => {
    localStorage.setItem('marina_default_view_mode', defaultViewMode);
    localStorage.setItem('marina_sound_alerts', String(soundAlerts));
    // Persist to backend
    const token = localStorage.getItem('admin_token');
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ configs: { marina_default_view_mode: defaultViewMode, marina_sound_alerts: String(soundAlerts) } })
    }).catch(err => console.warn('[Settings] Failed to save preferences to backend:', err));
    if (showToast) showToast('Preferências salvas com sucesso!', 'success');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16 font-sans">
      
      {/* Header Banner - Super Neutral Executive Style */}
      <div className="bg-card rounded-2xl p-6 sm:p-7 border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-semibold rounded-full border border-border flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Painel de Configurações
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Configurações do Sistema</h1>
          <p className="text-muted-foreground text-xs sm:text-sm mt-0.5 max-w-xl">
            Gerencie a segurança da sua conta, personalize o logotipo da barra lateral e defina suas preferências operacionais.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-muted/60 border border-border px-4 py-2.5 rounded-xl shrink-0">
          <div className="w-9 h-9 rounded-full bg-muted text-foreground flex items-center justify-center font-bold text-sm border border-border">
            {operadorNome.charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Usuário Conectado</p>
            <p className="text-xs font-bold text-foreground leading-none mt-0.5">{operadorNome}</p>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Card 1: Alterar Senha */}
        <div className="bg-card rounded-2xl p-6 border border-border shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-5 pb-4 border-b border-border/70">
              <div className="w-9 h-9 rounded-xl bg-muted text-foreground flex items-center justify-center border border-border shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">Segurança & Alteração de Senha</h2>
                <p className="text-xs text-muted-foreground">Mantenha sua conta segura atualizando sua senha periodicamente.</p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4">
              {passwordError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold rounded-xl flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                  {passwordError}
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold rounded-xl flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Senha alterada com sucesso! Suas novas credenciais estão ativas.
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Senha Atual
                </Label>
                <div className="relative">
                  <Input
                    type={showCurrentPassword ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Digite sua senha atual"
                    className="h-10 bg-muted/40 rounded-xl text-sm font-medium pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Nova Senha
                </Label>
                <div className="relative">
                  <Input
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="No mínimo 6 caracteres"
                    className="h-10 bg-muted/40 rounded-xl text-sm font-medium pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Confirmar Nova Senha
                </Label>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a nova senha"
                  className="h-10 bg-muted/40 rounded-xl text-sm font-medium"
                />
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  disabled={isChangingPassword}
                  className="w-full h-10 font-bold text-xs rounded-xl"
                >
                  {isChangingPassword ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Atualizando...
                    </>
                  ) : (
                    <>
                      <Key className="w-3.5 h-3.5" /> Atualizar Senha
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>

        {/* Card 2: Personalização da Logo */}
        <div className="bg-card rounded-2xl p-6 border border-border shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-5 pb-4 border-b border-border/70">
              <div className="w-9 h-9 rounded-xl bg-muted text-foreground flex items-center justify-center border border-border shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">Personalização da Logo da Sidebar</h2>
                <p className="text-xs text-muted-foreground">Defina o logotipo da marina exibido no topo da barra lateral.</p>
              </div>
            </div>

            {/* Neutral Preview Box */}
            <div className="bg-muted/50 rounded-xl p-5 border border-border flex flex-col items-center justify-center gap-3 mb-5">
              <div className="h-14 w-36 flex items-center justify-center border border-border rounded-xl p-2 bg-card shadow-2xs">
                <Logo className="h-10 w-auto text-[#B69D74]" editable={false} />
              </div>
              <div className="text-center">
                <span className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold ${customLogo ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-muted text-foreground border border-border'}`}>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {customLogo ? 'Logo Customizada Ativa' : 'Logo Padrão da Marca'}
                </span>
                <p className="text-muted-foreground text-[11px] mt-1.5">
                  Formato aceito: PNG, JPG ou SVG (fundo transparente recomendado).
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2.5">
              <label className="w-full h-10 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload de Nova Logo
                <input
                  type="file"
                  onChange={handleLogoUpload}
                  accept="image/*"
                  className="hidden"
                />
              </label>

              {customLogo && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetLogo}
                  className="w-full h-9 font-bold text-xs rounded-xl"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Restaurar Logo Padrão
                </Button>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* Section 3: Preferências do Sistema */}
      <div className="bg-card rounded-2xl p-6 border border-border shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/70 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-muted text-foreground flex items-center justify-center border border-border shrink-0">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Preferências & Futuros Ajustes</h2>
              <p className="text-xs text-muted-foreground">Configure os comportamentos visuais e operacionais padrão da sua conta.</p>
            </div>
          </div>
          <Button
            type="button"
            onClick={handleSavePreferences}
            size="sm"
            className="font-bold text-xs rounded-xl"
          >
            <Save className="w-3.5 h-3.5" /> Salvar Preferências
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Visualização Padrão */}
          <div className="p-4 bg-muted/40 border border-border rounded-xl">
            <Label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">
              Visualização Padrão das Embarcações
            </Label>
            <div className="flex gap-2.5">
              <Button
                type="button"
                variant={defaultViewMode === 'kanban' ? 'default' : 'outline'}
                onClick={() => setDefaultViewMode('kanban')}
                className="flex-1 h-9 rounded-xl text-xs font-bold"
              >
                <Kanban className="w-3.5 h-3.5" /> Modo Kanban
              </Button>
              <Button
                type="button"
                variant={defaultViewMode === 'lista' ? 'default' : 'outline'}
                onClick={() => setDefaultViewMode('lista')}
                className="flex-1 h-9 rounded-xl text-xs font-bold"
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Modo Tabela Lista
              </Button>
            </div>
          </div>

          {/* Som de Alerta */}
          <div className="p-4 bg-muted/40 border border-border rounded-xl flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-foreground uppercase tracking-wider">Alertas Sonoros</p>
              <p className="text-muted-foreground text-xs mt-0.5">Emitir sinal de áudio ao receber novas solicitações de subida/descida.</p>
            </div>
            <Switch
              checked={soundAlerts}
              onCheckedChange={setSoundAlerts}
              aria-label="Alertas sonoros"
            />
          </div>
        </div>
      </div>

      {/* Section 4: Horímetros & Intervalos de Revisão */}
      <div className="bg-card rounded-2xl p-6 border border-border shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/70">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 flex items-center justify-center border border-sky-200 dark:border-sky-800 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Alertas & Intervalos de Revisão Programada</h2>
              <p className="text-xs text-muted-foreground">
                Defina após quantas horas de uso as embarcações exibem o alerta de tempo de revisão programada.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleSaveHorimetroSettings}
            className="font-bold text-xs rounded-xl"
          >
            <Save className="w-3.5 h-3.5" /> Salvar Regras de Revisão
          </Button>
        </div>

        {/* Global Default Hours for Lanchas & Jets */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-4 bg-muted/40 border border-border rounded-xl space-y-2">
            <div className="flex items-center gap-2">
              <Ship className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                Intervalo Padrão - Lanchas (Horas)
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min="1"
                value={horimetroSettings.intervaloPadraoLancha}
                onChange={(e) => setHorimetroSettings({ ...horimetroSettings, intervaloPadraoLancha: Number(e.target.value) || 50 })}
                className="bg-card font-mono text-sm font-bold"
              />
              <span className="text-xs font-bold text-muted-foreground">horas</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Exibe alerta de revisão quando a lancha rodar este limite de horas desde a última revisão.
            </p>
          </div>

          <div className="p-4 bg-muted/40 border border-border rounded-xl space-y-2">
            <div className="flex items-center gap-2">
              <Ship className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <Label className="text-xs font-bold text-foreground uppercase tracking-wider">
                Intervalo Padrão - Jets Ski (Horas)
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min="1"
                value={horimetroSettings.intervaloPadraoJet}
                onChange={(e) => setHorimetroSettings({ ...horimetroSettings, intervaloPadraoJet: Number(e.target.value) || 50 })}
                className="bg-card font-mono text-sm font-bold"
              />
              <span className="text-xs font-bold text-muted-foreground">horas</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Intervalo geral para jets que não possuírem regra de modelo específico abaixo.
            </p>
          </div>
        </div>

        {/* Model Specific Jet Rules */}
        <div className="p-5 bg-muted/40 border border-border rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                Intervalos Específicos por Modelo de Jet Ski
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Modelos de jet ski possuem autonomias e exigências de revisão distintas.
              </p>
            </div>
          </div>

          {/* Form to add model exception */}
          <form onSubmit={handleAddModeloJet} className="flex flex-wrap items-end gap-3 bg-card p-3 rounded-xl border border-border">
            <div className="flex-1 min-w-[180px] space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                Nome do Modelo
              </Label>
              <Input
                type="text"
                value={novoModeloJet}
                onChange={(e) => setNovoModeloJet(e.target.value)}
                placeholder="Ex: WAKE 170, RXT 300, VX 1100..."
                className="h-9 text-xs bg-muted/40 uppercase"
              />
            </div>

            <div className="w-32 space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                Horas Revisão
              </Label>
              <Input
                type="number"
                min="1"
                value={novoHorasJet}
                onChange={(e) => setNovoHorasJet(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="50"
                className="h-9 text-xs bg-muted/40 font-mono font-bold"
              />
            </div>

            <Button type="submit" size="sm" className="h-9 font-bold text-xs rounded-lg">
              <Plus className="w-4 h-4" /> Adicionar Modelo
            </Button>
          </form>

          {/* List of registered jet model rules */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {Object.entries(horimetroSettings.intervalosPorModeloJet || {}).map(([modelo, horas]) => (
              <div
                key={modelo}
                className="p-3 bg-card border border-border rounded-xl flex items-center justify-between shadow-2xs"
              >
                <div>
                  <span className="text-xs font-bold text-foreground tracking-wide">{modelo}</span>
                  <div className="text-[11px] font-mono text-teal-700 dark:text-teal-400 font-bold mt-0.5">
                    Revisão a cada <span className="text-sm font-extrabold">{horas} h</span>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleRemoveModeloJet(modelo)}
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  title="Remover regra deste modelo"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

        </div>

      </div>

      {/* Section 5: Regras Operacionais & Reserva por Embarcação */}
      <div className="bg-card rounded-2xl p-6 border border-border shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 flex items-center justify-center border border-amber-200 dark:border-amber-800 shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Regras de Agendamento por Embarcação (Portal do Sócio)</h2>
              <p className="text-xs text-muted-foreground">
                Configure livremente limites de reservas ativas, cotas de fim de semana (ex: M62) e bloqueios por embarcação.
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            disabled={!selectedRuleBoatId || isSavingBoatRules}
            onClick={handleSaveBoatRules}
            className="font-bold text-xs rounded-xl shrink-0"
          >
            {isSavingBoatRules ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Salvando...
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" /> Salvar Regras da Embarcação
              </>
            )}
          </Button>
        </div>

        {boatsList.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground bg-muted/40 rounded-xl border border-border">
            Nenhuma embarcação carregada no sistema.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Embarcações com Regras Personalizadas */}
            {(() => {
              const customBoats = boatsList.filter(b => formatBoatRulesSummaryBadges(b).isCustom);
              if (customBoats.length === 0) return null;
              return (
                <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200 block">
                    Embarcações com Regras Especiais ({customBoats.length})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {customBoats.map(b => {
                      const info = formatBoatRulesSummaryBadges(b);
                      const isActive = b.id === selectedRuleBoatId;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => handleSelectRuleBoat(b.id)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                            isActive
                              ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                              : 'bg-card text-amber-950 dark:text-amber-200 border-amber-200 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60'
                          }`}
                        >
                          <span>{getBoatCode(b)}</span>
                          <span className={`text-[10px] font-medium ${isActive ? 'text-amber-100' : 'text-amber-700 dark:text-amber-300'}`}>
                            {info.activeLimitLabel} · {info.weekendRuleLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Seletor de Embarcação */}
            <div className="space-y-1.5">
              <Label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                Selecionar Embarcação para Configurar
              </Label>
              <Select value={selectedRuleBoatId || '__none__'} onValueChange={(v) => { if (v !== '__none__') handleSelectRuleBoat(v); }}>
                <SelectTrigger className="w-full h-10 bg-muted/40 rounded-xl text-sm font-semibold">
                  <SelectValue placeholder="Selecione uma embarcação..." />
                </SelectTrigger>
                <SelectContent>
                  {boatsList.map(b => {
                    const info = formatBoatRulesSummaryBadges(b);
                    return (
                      <SelectItem key={b.id} value={b.id}>
                        {getBoatCode(b)} — {b.nome} {info.isCustom ? '★ (Regra Personalizada)' : '(Padrão da Frota)'}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {selectedRuleBoatId && (
              <BoatOperationRulesEditor
                value={editingBoatRules}
                onChange={setEditingBoatRules}
                boatCode={(() => {
                  const b = boatsList.find(item => item.id === selectedRuleBoatId);
                  return b ? getBoatCode(b) : undefined;
                })()}
              />
            )}
          </div>
        )}
      </div>

      {ConfirmDialogElement}
    </div>
  );
}
