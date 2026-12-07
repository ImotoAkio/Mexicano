import React from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useAppUpdateState } from '../../lib/appUpdater';

export const AppUpdateBanner: React.FC = () => {
  const { updateAvailable, dismissed, isApplying, applyUpdate, dismiss } = useAppUpdateState();

  if (!updateAvailable || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
      className="fixed left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-1.5rem)] max-w-md pointer-events-auto"
    >
      <div className="flex items-center gap-3 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-2xl backdrop-blur-md px-4 py-3">
        <div className="w-9 h-9 rounded-xl bg-[#B69D74]/20 border border-[#B69D74]/40 flex items-center justify-center shrink-0 text-[#B69D74]">
          <RefreshCw className={`w-4 h-4 ${isApplying ? 'animate-spin' : ''}`} />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-white leading-tight">
            Nova versão disponível
          </p>
          <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
            Atualize para carregar as melhorias mais recentes.
          </p>
        </div>

        <button
          type="button"
          onClick={applyUpdate}
          disabled={isApplying}
          className="px-3 py-1.5 rounded-xl bg-[#B69D74] hover:bg-[#a58c63] disabled:opacity-70 text-slate-950 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0"
        >
          {isApplying ? 'Atualizando...' : 'Atualizar agora'}
        </button>

        {!isApplying && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Fechar aviso de atualização"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default AppUpdateBanner;
