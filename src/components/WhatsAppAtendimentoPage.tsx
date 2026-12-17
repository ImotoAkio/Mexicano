import React, { useState, useEffect } from 'react';
import { BookOpen, MessageSquare, SlidersHorizontal } from 'lucide-react';
import { fetchWithAuth } from '../utils/apiAuth';
import AtendimentoConfigView, { AgentMode } from './wa-atendimento/AtendimentoConfigView';
import KnowledgeBaseView from './wa-atendimento/KnowledgeBaseView';
import { WhaticketInboxView } from './wa-atendimento/WhaticketInboxView';

const MODE_META: Record<AgentMode, { label: string; dotClass: string; textClass: string }> = {
  desligado: {
    label: 'Desligado',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-600',
  },
  sandbox: {
    label: 'Modo Sandbox',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
  },
  copiloto: {
    label: 'Modo Conferência',
    dotClass: 'bg-[#186b77]',
    textClass: 'text-[#186b77]',
  },
  automatico: {
    label: 'Automático',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700',
  },
};

export default function WhatsAppAtendimentoPage() {
  const [subTab, setSubTab] = useState<'inbox' | 'kb' | 'config'>('inbox');
  const [currentMode, setCurrentMode] = useState<AgentMode>('sandbox');
  const [savingMode, setSavingMode] = useState(false);

  const handleQuickModeChange = async (nextMode: AgentMode) => {
    if (nextMode === currentMode || savingMode) return;
    const prevMode = currentMode;
    setCurrentMode(nextMode);
    setSavingMode(true);
    try {
      const res = await fetchWithAuth('/api/wa-atendimento/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setCurrentMode(prevMode);
      }
    } catch {
      setCurrentMode(prevMode);
    } finally {
      setSavingMode(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchWithAuth('/api/wa-atendimento/config')
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.success && data?.config?.mode) {
          setCurrentMode(data.config.mode as AgentMode);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const modeMeta = MODE_META[currentMode] || MODE_META.sandbox;

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      <header className="bg-white border-b border-slate-200/80 px-4 sm:px-6 h-14 shrink-0 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[15px] font-semibold text-slate-900 truncate">
            Atendimento WhatsApp
          </h1>
          <span className="hidden sm:inline-block h-4 w-px bg-slate-200" aria-hidden="true" />
          <div className="hidden md:flex items-center gap-1 bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 shrink-0">
            {(['desligado', 'sandbox', 'copiloto', 'automatico'] as AgentMode[]).map((m) => {
              const meta = MODE_META[m];
              const active = currentMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={savingMode}
                  onClick={() => handleQuickModeChange(m)}
                  title={`Alternar para ${meta.label}`}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                  <span>{m === 'copiloto' ? 'Conferência' : meta.label.replace('Modo ', '')}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setSubTab('config')}
            title="Alterar modo de operação"
            className="md:hidden inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium hover:bg-slate-100 transition-colors shrink-0"
          >
            <span className={`w-1.5 h-1.5 rounded-full ${modeMeta.dotClass}`} />
            <span className={modeMeta.textClass}>{modeMeta.label}</span>
          </button>
        </div>

        <nav
          aria-label="Seções do atendimento"
          className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-lg border border-slate-200/60 shrink-0"
        >
          <button
            type="button"
            onClick={() => setSubTab('inbox')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#186b77]/30 ${
              subTab === 'inbox'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>Conversas</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('kb')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#186b77]/30 ${
              subTab === 'kb'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">Base de conhecimento</span>
            <span className="sm:hidden">Base</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('config')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#186b77]/30 ${
              subTab === 'config'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">Configurações</span>
            <span className="sm:hidden">Ajustes</span>
          </button>
        </nav>
      </header>

      <div
        className={`flex-1 min-h-0 ${
          subTab === 'inbox' || subTab === 'kb'
            ? 'overflow-hidden flex flex-col'
            : 'overflow-y-auto light-scrollbar p-4 sm:p-6'
        }`}
      >
        {subTab === 'inbox' && <WhaticketInboxView />}

        {subTab === 'kb' && <KnowledgeBaseView />}

        {subTab === 'config' && (
          <div className="max-w-6xl mx-auto">
            <AtendimentoConfigView onModeChanged={(mode) => setCurrentMode(mode)} />
          </div>
        )}
      </div>
    </div>
  );
}
