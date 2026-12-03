import React, { useState, useEffect } from 'react';
import {
  X,
  Bell,
  CheckCheck,
  Volume2,
  VolumeX,
  Smartphone,
  Anchor,
  Navigation,
  CheckCircle2,
  ArrowDownCircle,
  ArrowUpCircle,
  AlertTriangle,
  Droplets,
  Sparkles,
  Clock,
  Vibrate,
  Download,
  Package
} from 'lucide-react';
import {
  MarinaNotificationItem,
  isSoundEnabled,
  setSoundEnabled,
  isVibrationEnabled,
  setVibrationEnabled
} from '../../utils/marinaNotifications';
import type { StaffPushState } from '../../lib/staffPush';

export interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: MarinaNotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectNotification?: (item: MarinaNotificationItem) => void;
  pushState: StaffPushState;
  isActivatingPush?: boolean;
  onEnablePush: () => Promise<void> | void;
  onOpenInstallSheet?: () => void;
  onTestPush: () => Promise<{ ok: boolean; delivered: number; message?: string }>;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onSelectNotification,
  pushState,
  isActivatingPush = false,
  onEnablePush,
  onOpenInstallSheet,
  onTestPush
}) => {
  const [filter, setFilter] = useState<'unread' | 'all'>('unread');
  const [soundActive, setSoundActive] = useState(isSoundEnabled());
  const [vibrationActive, setVibrationActive] = useState(isVibrationEnabled());
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    const syncLocalSettings = () => {
      setSoundActive(isSoundEnabled());
      setVibrationActive(isVibrationEnabled());
    };
    syncLocalSettings();
    window.addEventListener('marina:notification_settings_changed', syncLocalSettings);
    return () => {
      window.removeEventListener('marina:notification_settings_changed', syncLocalSettings);
    };
  }, []);

  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;
  const displayedNotifications = notifications.filter((n) => {
    if (filter === 'unread') return !n.read;
    return true;
  });

  const handleToggleSound = () => {
    const next = !soundActive;
    setSoundActive(next);
    setSoundEnabled(next);
  };

  const handleToggleVibration = () => {
    const next = !vibrationActive;
    setVibrationActive(next);
    setVibrationEnabled(next);
  };

  const handleTestAlert = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await onTestPush();
      if (res.ok && res.delivered > 0) {
        setTestResult(`Push enviado para ${res.delivered} aparelho(s)!`);
      } else if (res.ok) {
        setTestResult('Som/vibração testados! Ative o Push para receber com o app fechado.');
      } else {
        setTestResult(res.message || 'Som e vibração locais disparados.');
      }
      setTimeout(() => setTestResult(null), 4500);
    } catch {
      setTestResult('Erro ao testar alerta.');
    } finally {
      setIsTesting(false);
    }
  };

  const formatRelativeTime = (timestamp: number) => {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);

    if (diff < 60000) return 'Agora mesmo';
    if (minutes < 60) return `Há ${minutes} min`;
    if (hours < 24) {
      const d = new Date(timestamp);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `Hoje às ${hh}:${mm}`;
    }
    const d = new Date(timestamp);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month} às ${hh}:${mm}`;
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'agendamento':
      case 'fila':
        return <Clock className="w-4 h-4 text-blue-600" />;
      case 'confirmacao':
      case 'pronta':
        return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
      case 'cancelamento':
      case 'cancelado':
        return <AlertTriangle className="w-4 h-4 text-rose-600" />;
      case 'descida':
        return <Anchor className="w-4 h-4 text-cyan-600" />;
      case 'abastecimento':
      case 'combustivel':
        return <Droplets className="w-4 h-4 text-amber-600" />;
      case 'saida':
        return <Navigation className="w-4 h-4 text-indigo-600" />;
      case 'chegada':
        return <ArrowDownCircle className="w-4 h-4 text-purple-600" />;
      case 'subida':
        return <ArrowUpCircle className="w-4 h-4 text-teal-600" />;
      default:
        return <Sparkles className="w-4 h-4 text-blue-600" />;
    }
  };

  return (
    <div className="fixed inset-0 z-[9500] flex justify-end animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <div className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-300">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between pt-safe">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black uppercase tracking-tight">Notificações de Hoje</h3>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                    {unreadCount} nova{unreadCount > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 font-medium">Apenas atualizações de hoje não visualizadas</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mobile Settings & Alert Test Bar */}
        <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
          {/* Push status / activation banner */}
          {pushState === 'needs-install' && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Download className="w-4 h-4 text-amber-600 shrink-0" />
                <p className="text-[11px] font-semibold text-amber-950 leading-tight">
                  No iPhone, instale o app na Tela de Início para receber notificações com ele fechado.
                </p>
              </div>
              {onOpenInstallSheet && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenInstallSheet();
                  }}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-black uppercase tracking-wider shrink-0 transition-transform active:scale-95 shadow-sm cursor-pointer"
                >
                  Instalar
                </button>
              )}
            </div>
          )}

          {pushState === 'default' && (
            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
                <p className="text-xs font-semibold text-blue-900 leading-tight truncate">
                  Ativar Push em 2º plano no celular
                </p>
              </div>
              <button
                type="button"
                onClick={onEnablePush}
                disabled={isActivatingPush}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-xs font-black uppercase tracking-wider shrink-0 transition-transform active:scale-95 shadow-sm cursor-pointer"
              >
                {isActivatingPush ? 'Ativando...' : 'Permitir'}
              </button>
            </div>
          )}

          {pushState === 'denied' && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-800">
              Notificações bloqueadas nas permissões do aparelho. Libere nas configurações do navegador/app para receber em segundo plano.
            </div>
          )}

          {/* Quick Controls: Test Button + Sound + Vibration Toggles */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestAlert}
              disabled={isTesting}
              className="flex-1 py-2 px-3 bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <Vibrate className="w-4 h-4 text-blue-600 animate-pulse" />
              <span>{isTesting ? 'Testando...' : 'Testar Push no Celular'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleSound}
              className={`p-2 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                soundActive
                  ? 'bg-blue-50 border-blue-200 text-blue-600'
                  : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
              }`}
              title={soundActive ? 'Som ativado' : 'Som desativado'}
            >
              {soundActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleToggleVibration}
              className={`p-2 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                vibrationActive
                  ? 'bg-blue-50 border-blue-200 text-blue-600'
                  : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
              }`}
              title={vibrationActive ? 'Vibração ativada' : 'Vibração desativada'}
            >
              <Smartphone className={`w-4 h-4 ${vibrationActive ? 'text-blue-600' : ''}`} />
            </button>
          </div>

          {testResult && (
            <p className="text-[11px] font-bold text-center text-emerald-700 bg-emerald-50 py-1.5 px-2 rounded-lg border border-emerald-200 animate-in fade-in">
              {testResult}
            </p>
          )}
        </div>

        {/* Filter and Bulk Actions Bar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setFilter('unread')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filter === 'unread'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              Não lidas ({unreadCount})
            </button>
            <button
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              Hoje ({notifications.length})
            </button>
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                onClick={onMarkAllRead}
                className="px-2 py-1 rounded-lg text-xs font-bold text-blue-600 hover:bg-blue-50 transition-colors flex items-center gap-1 cursor-pointer"
                title="Marcar todas como lidas"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-slate-50/50">
          {displayedNotifications.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-slate-400">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3 text-slate-300">
                <Bell className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-600">
                {filter === 'unread' ? 'Tudo em dia!' : 'Nenhuma notificação hoje'}
              </h4>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                {filter === 'unread'
                  ? 'Você não tem atualizações pendentes de visualização hoje.'
                  : 'Novos eventos operacionais de hoje aparecerão aqui e via notificação Push.'}
              </p>
            </div>
          ) : (
            displayedNotifications.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  if (!item.read) onMarkRead(item.id);
                  if (onSelectNotification) onSelectNotification(item);
                }}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer relative ${
                  item.read
                    ? 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    : 'bg-white border-blue-200 shadow-sm shadow-blue-500/5 ring-1 ring-blue-500/20'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`p-2 rounded-xl shrink-0 mt-0.5 ${
                      item.read ? 'bg-slate-100' : 'bg-blue-50'
                    }`}
                  >
                    {getNotificationIcon(item.type)}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-xs font-black uppercase tracking-wider truncate ${
                            item.read ? 'text-slate-700' : 'text-blue-900 font-extrabold'
                          }`}
                        >
                          {item.operacao || item.title.split('•')[0].trim()}
                        </span>
                        {item.boatCode && (
                          <span className="bg-blue-600 text-white font-mono font-black text-xs px-2 py-0.5 rounded shadow-sm shrink-0">
                            {item.boatCode}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-medium text-slate-400 shrink-0">
                        {formatRelativeTime(item.timestamp)}
                      </span>
                    </div>

                    <div className="space-y-0.5 text-xs text-slate-600">
                      {item.clientName ? (
                        <p className="truncate">
                          <span className="text-[10px] font-bold text-slate-400 uppercase mr-1">Cliente:</span>
                          <span className="font-semibold text-slate-800">{item.clientName}</span>
                        </p>
                      ) : (
                        <p className="truncate text-slate-700 font-medium">{item.message}</p>
                      )}
                      {item.previsaoSaida && (
                        <p className="truncate">
                          <span className="text-[10px] font-bold text-slate-400 uppercase mr-1">Previsão:</span>
                          <span className="font-bold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded font-mono text-[11px]">
                            {item.previsaoSaida}
                          </span>
                        </p>
                      )}
                      {item.acessoriosResumo && (
                        <div className="pt-1">
                          {item.acessoriosResumo === 'Sem acessórios' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-semibold">
                              <Package className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>Sem acessórios</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold max-w-full">
                              <Package className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="truncate">{item.acessoriosResumo}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    {!item.read && (
                      <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse mt-1" />
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
