import React, { useCallback, useEffect, useState } from 'react';
import {
  Anchor,
  BarChart3,
  CalendarDays,
  Compass,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Ship,
  Users,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  PasseiosValeAgendamento,
  PasseiosValeEmbarcacao,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from '../../types';
import { getAdminToken } from '../../db';
import PlanoNavegacaoModal from '../PlanoNavegacaoModal';
import PasseiosHojeTab from './PasseiosHojeTab';
import PasseiosCalendarioTab from './PasseiosCalendarioTab';
import PasseiosEmbarcacoesTab from './PasseiosEmbarcacoesTab';
import PasseiosEquipeRotasTab from './PasseiosEquipeRotasTab';
import PasseiosGestaoTab from './PasseiosGestaoTab';
import PasseioAgendamentoModal from './PasseioAgendamentoModal';
import { getTodayBrasilia, toPlanoReservation } from './passeiosValeUtils';

type PasseiosTab = 'hoje' | 'calendario' | 'embarcacoes' | 'equipe' | 'gestao';

interface PasseiosValeDashboardProps {
  onLogout?: () => void;
  operadorNome?: string;
  embedded?: boolean;
}

export default function PasseiosValeDashboard({
  onLogout,
  operadorNome,
  embedded = false,
}: PasseiosValeDashboardProps) {
  const [activeTab, setActiveTab] = useState<PasseiosTab>('hoje');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayBrasilia());

  const [embarcacoes, setEmbarcacoes] = useState<PasseiosValeEmbarcacao[]>([]);
  const [marinheiros, setMarinheiros] = useState<PasseiosValeMarinheiro[]>([]);
  const [rotas, setRotas] = useState<PasseiosValeRota[]>([]);
  const [agendamentos, setAgendamentos] = useState<PasseiosValeAgendamento[]>([]);

  const [loading, setLoading] = useState(true);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Modals
  const [agendamentoModal, setAgendamentoModal] = useState<{
    isOpen: boolean;
    editing: PasseiosValeAgendamento | null;
    initialDate?: string;
    initialBoatId?: string;
  }>({ isOpen: false, editing: null });

  const [planoTarget, setPlanoTarget] = useState<PasseiosValeAgendamento | null>(null);

  // Change password modal (standalone only)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3800);
  }, []);

  const loadBootstrap = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const token = getAdminToken();
      if (!token) return;
      const res = await fetch('/api/passeios-vale/bootstrap', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        if (!embedded && onLogout) onLogout();
        return;
      }
      if (!res.ok) throw new Error('Falha ao carregar dados da Passeios do Vale.');
      const json = await res.json();
      setEmbarcacoes(json.embarcacoes || []);
      setMarinheiros(json.marinheiros || []);
      setRotas(json.rotas || []);
      setAgendamentos(json.agendamentos || []);
    } catch (err: any) {
      showToast(err?.message || 'Erro de conexão com o servidor.', 'error');
    } finally {
      setLoading(false);
    }
  }, [embedded, onLogout, showToast]);

  useEffect(() => {
    void loadBootstrap(true);
    const token = getAdminToken();
    if (!token) return;

    const socket = io(window.location.origin, {
      path: '/socket.io',
      auth: { token },
      transports: ['polling', 'websocket'],
    });

    socket.on('connect', () => setIsSocketConnected(true));
    socket.on('disconnect', () => setIsSocketConnected(false));
    socket.on('passeios_vale_update', () => {
      void loadBootstrap(false);
    });
    socket.on('marina_update', (payload: any) => {
      const origem = payload?.reservation?.origem;
      const resId = String(payload?.reservation?.id || '');
      if (!origem || origem === 'passeios_vale' || resId.startsWith('res_pv_')) {
        void loadBootstrap(false);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [loadBootstrap]);

  const handleOpenNew = (dateStr?: string, boatId?: string) => {
    setAgendamentoModal({
      isOpen: true,
      editing: null,
      initialDate: dateStr || selectedDate,
      initialBoatId: boatId,
    });
  };

  const handleOpenEdit = (ag: PasseiosValeAgendamento) => {
    setAgendamentoModal({
      isOpen: true,
      editing: ag,
    });
  };

  const handleChangeStatus = async (
    ag: PasseiosValeAgendamento,
    nextStatus: PasseiosValeAgendamento['status']
  ) => {
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/passeios-vale/agendamentos/${ag.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Falha ao atualizar status.');
      showToast('Status do passeio atualizado.', 'success');
      await loadBootstrap(false);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao atualizar status.', 'error');
    }
  };

  const handleDeleteAgendamento = async (ag: PasseiosValeAgendamento) => {
    if (!confirm(`Deseja excluir o passeio de ${ag.clienteNome} (${ag.embarcacaoNome})?`)) return;
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/passeios-vale/agendamentos/${ag.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Falha ao excluir passeio.');
      showToast('Passeio excluído e removido da fila da Marina.', 'info');
      await loadBootstrap(false);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao excluir passeio.', 'error');
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 6) {
      setPasswordError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('As senhas não coincidem.');
      return;
    }
    setPasswordSaving(true);
    try {
      const token = getAdminToken();
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao alterar senha.');
      showToast('Senha alterada com sucesso.', 'success');
      setPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordError(err?.message || 'Não foi possível alterar a senha.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const navItems: Array<{ id: PasseiosTab; label: string; shortLabel: string; icon: any }> = [
    { id: 'hoje', label: 'Programação do Dia', shortLabel: 'Hoje', icon: Compass },
    { id: 'calendario', label: 'Calendário & Frota', shortLabel: 'Agenda', icon: CalendarDays },
    { id: 'embarcacoes', label: 'Embarcações', shortLabel: 'Barcos', icon: Ship },
    { id: 'equipe', label: 'Marinheiros & Rotas', shortLabel: 'Equipe', icon: Users },
    { id: 'gestao', label: 'Gestão & Relatórios', shortLabel: 'Gestão', icon: BarChart3 },
  ];

  const todayCount = agendamentos.filter(
    (a) => a.data === selectedDate && a.status !== 'cancelado'
  ).length;

  return (
    <div
      className={`${
        embedded ? 'h-full overflow-y-auto bg-[#f4f6f8] subtle-scrollbar' : 'min-h-[100dvh] bg-[#f4f6f8]'
      } flex flex-col md:flex-row text-slate-900 font-sans`}
    >
      {/* Desktop Sidebar */}
      <aside className={`${embedded ? 'hidden lg:flex lg:w-60' : 'hidden md:flex md:w-64'} shrink-0 bg-white border-r border-slate-200 flex-col justify-between`}>
        <div className="p-4 space-y-5">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Anchor className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate leading-tight">
                Passeios do Vale
              </p>
              <p className="text-[11px] font-medium text-teal-700 truncate flex items-center gap-1.5 mt-0.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSocketConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span>Marina Velho Chico</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenNew()}
            className="w-full py-2.5 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Passeio</span>
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'hoje' && todayCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                        active ? 'bg-white/20 text-white' : 'bg-teal-50 text-teal-800'
                      }`}
                    >
                      {todayCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-100 space-y-2 bg-slate-50/70">
          {operadorNome && (
            <div className="px-2 py-1">
              <p className="text-xs font-bold text-slate-800 truncate">{operadorNome}</p>
              <p className="text-[10px] text-slate-500">Painel Parceiro</p>
            </div>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => loadBootstrap(false)}
              className="flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70 flex items-center justify-center gap-1.5 cursor-pointer"
              title="Sincronizar"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </button>
            {!embedded && (
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="p-2 rounded-lg text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                title="Alterar senha"
              >
                <KeyRound className="w-4 h-4" />
              </button>
            )}
            {!embedded && onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="Sair"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header (somente standalone; quando embedded usa barra compacta de abas abaixo) */}
        {!embedded && (
          <header className="md:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
                <Anchor className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate leading-none">
                  Passeios do Vale
                </p>
                <p className="text-[10px] font-medium text-teal-700 mt-0.5 flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSocketConnected ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span>{operadorNome || 'Painel Parceiro'}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => loadBootstrap(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                title="Atualizar"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                title="Alterar senha"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Sair"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          </header>
        )}

        {/* Sub-barra horizontal rolável de navegação quando embedded ou mobile/tablet */}
        <div className={`${embedded ? 'lg:hidden' : 'md:hidden'} sticky top-0 z-20 bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 overflow-x-auto hide-scrollbar`}>
          <button
            type="button"
            onClick={() => handleOpenNew()}
            className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Novo</span>
          </button>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Workspace */}
        <main className={`flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto ${embedded ? 'pb-10' : 'pb-24 md:pb-10'}`}>
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
              <span className="text-xs font-medium">Carregando agenda e embarcações...</span>
            </div>
          ) : (
            <>
              {activeTab === 'hoje' && (
                <PasseiosHojeTab
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  onNewAgendamento={(boatId) => handleOpenNew(selectedDate, boatId)}
                  onEditAgendamento={handleOpenEdit}
                  onChangeStatus={handleChangeStatus}
                  onDeleteAgendamento={handleDeleteAgendamento}
                  onOpenPlano={(ag) => setPlanoTarget(ag)}
                />
              )}

              {activeTab === 'calendario' && (
                <PasseiosCalendarioTab
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  onNewAgendamento={(dateStr, boatId) => handleOpenNew(dateStr, boatId)}
                  onEditAgendamento={handleOpenEdit}
                  onOpenPlano={(ag) => setPlanoTarget(ag)}
                />
              )}

              {activeTab === 'embarcacoes' && (
                <PasseiosEmbarcacoesTab
                  embarcacoes={embarcacoes}
                  onRefresh={() => loadBootstrap(false)}
                  showToast={showToast}
                />
              )}

              {activeTab === 'equipe' && (
                <PasseiosEquipeRotasTab
                  marinheiros={marinheiros}
                  rotas={rotas}
                  agendamentos={agendamentos}
                  onRefresh={() => loadBootstrap(false)}
                  showToast={showToast}
                />
              )}

              {activeTab === 'gestao' && (
                <PasseiosGestaoTab
                  agendamentos={agendamentos}
                  embarcacoes={embarcacoes}
                  marinheiros={marinheiros}
                  onEditAgendamento={handleOpenEdit}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (somente standalone; quando embedded usa a barra superior) */}
      {!embedded && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 safe-area-bottom">
          <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    active ? 'text-teal-700' : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-bold">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-[80] max-w-sm">
          <div
            className={`px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${
              toast.type === 'success'
                ? 'bg-emerald-950 text-emerald-100 border-emerald-700'
                : toast.type === 'error'
                ? 'bg-rose-950 text-rose-100 border-rose-700'
                : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {/* Agendamento Modal */}
      <PasseioAgendamentoModal
        isOpen={agendamentoModal.isOpen}
        onClose={() => setAgendamentoModal({ isOpen: false, editing: null })}
        onSaved={() => loadBootstrap(false)}
        embarcacoes={embarcacoes}
        marinheiros={marinheiros}
        rotas={rotas}
        agendamentosExistentes={agendamentos}
        editingItem={agendamentoModal.editing}
        initialDate={agendamentoModal.initialDate}
        initialEmbarcacaoId={agendamentoModal.initialBoatId}
        showToast={showToast}
      />

      {/* Plano de Navegação Modal */}
      <PlanoNavegacaoModal
        isOpen={!!planoTarget}
        onClose={() => setPlanoTarget(null)}
        reservation={planoTarget ? toPlanoReservation(planoTarget) : null}
      />

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPasswordModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Alterar Senha de Acesso</h2>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePasswordSubmit} className="p-5 space-y-3 text-xs">
              {passwordError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-medium">
                  {passwordError}
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Senha Atual</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nova Senha</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Confirmar Nova Senha</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={passwordSaving}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {passwordSaving ? 'Salvando...' : 'Alterar Senha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
