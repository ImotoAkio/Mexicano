import React, { useState, useEffect } from 'react';
import { Bot, Settings, BookOpen, MessageSquare } from 'lucide-react';
import { fetchWithAuth } from '../utils/apiAuth';
import AtendimentoConfigView, { AgentMode } from './wa-atendimento/AtendimentoConfigView';
import KnowledgeBaseView from './wa-atendimento/KnowledgeBaseView';
import { WhaticketInboxView } from './wa-atendimento/WhaticketInboxView';

const MODE_BADGES: Record<AgentMode, { label: string; cls: string }> = {
  desligado: { label: 'Desligado', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  sandbox: { label: 'Modo Sandbox', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  copiloto: { label: 'Modo Copiloto', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  automatico: { label: 'Automático (Produção)', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
};

export default function WhatsAppAtendimentoPage() {
  const [subTab, setSubTab] = useState<'inbox' | 'kb' | 'config'>('inbox');
  const [currentMode, setCurrentMode] = useState<AgentMode>('sandbox');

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

  const modeBadge = MODE_BADGES[currentMode] || MODE_BADGES.sandbox;

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Cabeçalho */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900">
                  Atendimento IA (WhatsApp)
                </h1>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${modeBadge.cls}`}>
                  {modeBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Central estilo Whaticket integrada à Evolution API, Copiloto IA e Raio-X do Cotista
              </p>
            </div>
          </div>

          {/* Sub-abas */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('inbox')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'inbox'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Central de Atendimento
            </button>
            <button
              type="button"
              onClick={() => setSubTab('kb')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'kb'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Base de Conhecimento & Simulador
            </button>
            <button
              type="button"
              onClick={() => setSubTab('config')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                subTab === 'config'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-3.5 h-3.5" /> Configurações & IA
            </button>
          </div>
        </div>
      </div>

      {/* Conteúdo */}
      <div
        className={`flex-1 min-h-0 ${
          subTab === 'inbox' ? 'overflow-hidden p-3 sm:p-4' : 'overflow-y-auto subtle-scrollbar p-4 sm:p-6'
        }`}
      >
        <div className={subTab === 'inbox' ? 'h-full flex flex-col max-w-[1600px] mx-auto' : 'max-w-7xl mx-auto'}>
          {subTab === 'inbox' && <WhaticketInboxView />}

          {subTab === 'kb' && <KnowledgeBaseView />}

          {subTab === 'config' && (
            <AtendimentoConfigView onModeChanged={(mode) => setCurrentMode(mode)} />
          )}
        </div>
      </div>
    </div>
  );
}
