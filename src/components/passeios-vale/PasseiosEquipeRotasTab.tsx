import React, { useState } from 'react';
import {
  Check,
  Clock,
  Edit2,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Shield,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  PasseiosValeAgendamento,
  PasseiosValeMarinheiro,
  PasseiosValeRota,
} from '../../types';
import { getAdminToken } from '../../db';

interface PasseiosEquipeRotasTabProps {
  marinheiros: PasseiosValeMarinheiro[];
  rotas: PasseiosValeRota[];
  agendamentos: PasseiosValeAgendamento[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export default function PasseiosEquipeRotasTab({
  marinheiros,
  rotas,
  agendamentos,
  onRefresh,
  showToast,
}: PasseiosEquipeRotasTabProps) {
  const [subTab, setSubTab] = useState<'marinheiros' | 'rotas'>('marinheiros');

  // Marinheiro Modal
  const [marModalOpen, setMarModalOpen] = useState(false);
  const [editingMar, setEditingMar] = useState<PasseiosValeMarinheiro | null>(null);
  const [marNome, setMarNome] = useState('');
  const [marTelefone, setMarTelefone] = useState('');
  const [marHabilitacao, setMarHabilitacao] = useState('');
  const [marObs, setMarObs] = useState('');
  const [marAtivo, setMarAtivo] = useState(true);

  // Rota Modal
  const [rotaModalOpen, setRotaModalOpen] = useState(false);
  const [editingRota, setEditingRota] = useState<PasseiosValeRota | null>(null);
  const [rotaNome, setRotaNome] = useState('');
  const [rotaDuracao, setRotaDuracao] = useState('4');
  const [rotaEmbarque, setRotaEmbarque] = useState('Marina Club Velho Chico');
  const [rotaDesc, setRotaDesc] = useState('');
  const [rotaAtivo, setRotaAtivo] = useState(true);

  const [saving, setSaving] = useState(false);

  const openCreateMar = () => {
    setEditingMar(null);
    setMarNome('');
    setMarTelefone('');
    setMarHabilitacao('');
    setMarObs('');
    setMarAtivo(true);
    setMarModalOpen(true);
  };

  const openEditMar = (m: PasseiosValeMarinheiro) => {
    setEditingMar(m);
    setMarNome(m.nome);
    setMarTelefone(m.telefone || '');
    setMarHabilitacao(m.habilitacao || '');
    setMarObs(m.observacoes || '');
    setMarAtivo(m.ativo);
    setMarModalOpen(true);
  };

  const handleSaveMar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!marNome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingMar
        ? `/api/passeios-vale/marinheiros/${editingMar.id}`
        : '/api/passeios-vale/marinheiros';
      const res = await fetch(url, {
        method: editingMar ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: marNome.trim(),
          telefone: marTelefone.trim() || null,
          habilitacao: marHabilitacao.trim() || null,
          observacoes: marObs.trim() || null,
          ativo: marAtivo,
        }),
      });
      if (!res.ok) throw new Error('Falha ao salvar marinheiro.');
      showToast(editingMar ? 'Marinheiro atualizado.' : 'Marinheiro cadastrado.', 'success');
      setMarModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Erro ao salvar marinheiro.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMar = async (m: PasseiosValeMarinheiro) => {
    if (!confirm(`Remover o marinheiro "${m.nome}"?`)) return;
    try {
      const token = getAdminToken();
      await fetch(`/api/passeios-vale/marinheiros/${m.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast('Marinheiro removido.', 'info');
      await onRefresh();
    } catch {
      showToast('Erro ao remover marinheiro.', 'error');
    }
  };

  const openCreateRota = () => {
    setEditingRota(null);
    setRotaNome('');
    setRotaDuracao('4');
    setRotaEmbarque('Marina Club Velho Chico');
    setRotaDesc('');
    setRotaAtivo(true);
    setRotaModalOpen(true);
  };

  const openEditRota = (r: PasseiosValeRota) => {
    setEditingRota(r);
    setRotaNome(r.nome);
    setRotaDuracao(r.duracaoPadraoHoras ? String(r.duracaoPadraoHoras) : '');
    setRotaEmbarque(r.pontoEmbarque || 'Marina Club Velho Chico');
    setRotaDesc(r.descricao || '');
    setRotaAtivo(r.ativo);
    setRotaModalOpen(true);
  };

  const handleSaveRota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotaNome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editingRota
        ? `/api/passeios-vale/rotas/${editingRota.id}`
        : '/api/passeios-vale/rotas';
      const res = await fetch(url, {
        method: editingRota ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: rotaNome.trim(),
          duracaoPadraoHoras: rotaDuracao !== '' ? Number(rotaDuracao) : null,
          pontoEmbarque: rotaEmbarque.trim() || 'Marina Club Velho Chico',
          descricao: rotaDesc.trim() || null,
          ativo: rotaAtivo,
        }),
      });
      if (!res.ok) throw new Error('Falha ao salvar rota.');
      showToast(editingRota ? 'Rota atualizada.' : 'Rota cadastrada.', 'success');
      setRotaModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Erro ao salvar rota.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRota = async (r: PasseiosValeRota) => {
    if (!confirm(`Remover a rota "${r.nome}"?`)) return;
    try {
      const token = getAdminToken();
      await fetch(`/api/passeios-vale/rotas/${r.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast('Rota removida.', 'info');
      await onRefresh();
    } catch {
      showToast('Erro ao remover rota.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Marinheiros & Rotas de Navegação
          </h1>
          <p className="text-xs text-slate-500">
            Cadastre os pilotos disponíveis e os roteiros padrão para agilizar os agendamentos
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setSubTab('marinheiros')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'marinheiros' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              Marinheiros ({marinheiros.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('rotas')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'rotas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              Rotas ({rotas.length})
            </button>
          </div>

          <button
            type="button"
            onClick={subTab === 'marinheiros' ? openCreateMar : openCreateRota}
            className="h-9 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{subTab === 'marinheiros' ? 'Novo Marinheiro' : 'Nova Rota'}</span>
          </button>
        </div>
      </div>

      {subTab === 'marinheiros' ? (
        marinheiros.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
            <User className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-500">
              Nenhum marinheiro cadastrado ainda. Adicione os pilotos da equipe para vincular aos passeios.
            </p>
            <button
              type="button"
              onClick={openCreateMar}
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold cursor-pointer"
            >
              Cadastrar Marinheiro
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {marinheiros.map((m) => {
              const totalTrips = agendamentos.filter(
                (a) => a.marinheiroId === m.id && a.status !== 'cancelado'
              ).length;
              return (
                <div key={m.id} className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center font-bold text-xs shrink-0">
                        {m.nome.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{m.nome}</h3>
                        <p className="text-[11px] text-slate-500">
                          {totalTrips} {totalTrips === 1 ? 'passeio vinculado' : 'passeios vinculados'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        m.ativo
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {m.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600">
                    {m.telefone && (
                      <p className="flex items-center gap-1.5 font-mono">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{m.telefone}</span>
                      </p>
                    )}
                    {m.habilitacao && (
                      <p className="flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-slate-400" />
                        <span>{m.habilitacao}</span>
                      </p>
                    )}
                    {m.observacoes && <p className="text-[11px] text-slate-500">{m.observacoes}</p>}
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditMar(m)}
                      className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMar(m)}
                      className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rotas.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-900 truncate">{r.nome}</h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {r.duracaoPadraoHoras && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-bold inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {r.duracaoPadraoHoras}h
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      r.ativo
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {r.ativo ? 'Ativa' : 'Inativa'}
                  </span>
                </div>
              </div>

              {r.pontoEmbarque && (
                <p className="text-xs text-slate-500">
                  Embarque padrão: <b className="text-slate-700">{r.pontoEmbarque}</b>
                </p>
              )}
              {r.descricao && <p className="text-xs text-slate-600 leading-relaxed">{r.descricao}</p>}

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditRota(r)}
                  className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRota(r)}
                  className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Marinheiro */}
      {marModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMarModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingMar ? 'Editar Marinheiro' : 'Novo Marinheiro'}
              </h2>
              <button
                type="button"
                onClick={() => setMarModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMar} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={marNome}
                  onChange={(e) => setMarNome(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">WhatsApp / Telefone</label>
                <input
                  type="tel"
                  value={marTelefone}
                  onChange={(e) => setMarTelefone(e.target.value)}
                  placeholder="(87) 99999-9999"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Habilitação (CHA / Arrais / Mestre)</label>
                <input
                  type="text"
                  value={marHabilitacao}
                  onChange={(e) => setMarHabilitacao(e.target.value)}
                  placeholder="Ex: Arrais Amador / Aquaviário"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Observações</label>
                <input
                  type="text"
                  value={marObs}
                  onChange={(e) => setMarObs(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={marAtivo}
                  onChange={(e) => setMarAtivo(e.target.checked)}
                  className="w-4 h-4 rounded text-teal-700"
                />
                <span className="font-semibold text-slate-800">Marinheiro ativo</span>
              </label>
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMarModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>Salvar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rota */}
      {rotaModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setRotaModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingRota ? 'Editar Rota' : 'Nova Rota de Navegação'}
              </h2>
              <button
                type="button"
                onClick={() => setRotaModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRota} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome da Rota / Destino *</label>
                <input
                  type="text"
                  required
                  value={rotaNome}
                  onChange={(e) => setRotaNome(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Duração Padrão (h)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={rotaDuracao}
                    onChange={(e) => setRotaDuracao(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ponto de Embarque</label>
                  <input
                    type="text"
                    value={rotaEmbarque}
                    onChange={(e) => setRotaEmbarque(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Paradas & Descrição do Roteiro</label>
                <textarea
                  rows={3}
                  value={rotaDesc}
                  onChange={(e) => setRotaDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600 resize-none"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={rotaAtivo}
                  onChange={(e) => setRotaAtivo(e.target.checked)}
                  className="w-4 h-4 rounded text-teal-700"
                />
                <span className="font-semibold text-slate-800">Rota ativa</span>
              </label>
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRotaModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-teal-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>Salvar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
