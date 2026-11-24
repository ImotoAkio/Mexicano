import React, { useState } from 'react';
import { Search, SlidersHorizontal, Bell } from 'lucide-react';
import FinanceKanban from '../finance/FinanceKanban';
import UserAvatarMenu from '../header/UserAvatarMenu';
import SystemSettingsModal from '../header/SystemSettingsModal';

export default function PecasAtividadesPage() {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden font-sans">
      
      {/* Header Padronizado */}
      <header className="bg-slate-50 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 shrink-0 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <nav className="text-xs font-semibold text-slate-500 mb-1 flex items-center gap-1.5">
              <span>Operação</span>
              <span>/</span>
              <span className="text-slate-900 font-semibold">Quadro de Atividades</span>
            </nav>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Quadro de Atividades
            </h1>
          </div>

          {/* Botões Utilitários */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button 
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Buscar"
            >
              <Search className="w-4 h-4" />
            </button>

            <button 
              onClick={() => setIsSettingsOpen(true)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Configurações do Sistema"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button 
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors relative cursor-pointer"
              title="Notificações"
            >
              <Bell className="w-4 h-4" />
              <span className="w-2 h-2 rounded-full bg-slate-900 absolute top-2 right-2 border-2 border-white" />
            </button>

            <UserAvatarMenu />
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <div className="flex-1 min-h-0 p-6 overflow-y-auto custom-scrollbar">
        <FinanceKanban setor="pecas_servicos" />
      </div>

      {/* System Settings & Horímetro Modal */}
      {isSettingsOpen && (
        <SystemSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

    </div>
  );
}
