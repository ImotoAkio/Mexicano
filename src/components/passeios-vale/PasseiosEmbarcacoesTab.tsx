import React, { useState } from 'react';
import {
  Anchor,
  Check,
  Edit2,
  Loader2,
  Plus,
  Ship,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { PasseiosValeEmbarcacao } from '../../types';
import { getAdminToken } from '../../db';
import { formatCurrencyBRL } from './passeiosValeUtils';

interface PasseiosEmbarcacoesTabProps {
  embarcacoes: PasseiosValeEmbarcacao[];
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const COLOR_PRESETS = ['#0f766e', '#2563eb', '#0369a1', '#7c3aed', '#d97706', '#dc2626'];

export default function PasseiosEmbarcacoesTab({
  embarcacoes,
  onRefresh,
  showToast,
}: PasseiosEmbarcacoesTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PasseiosValeEmbarcacao | null>(null);
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<'lancha' | 'catamara' | 'jet' | 'outro'>('lancha');
  const [capacidadePassageiros, setCapacidadePassageiros] = useState('12');
  const [corCalendario, setCorCalendario] = useState('#0f766e');
  const [sempreNaAgua, setSempreNaAgua] = useState(true);
  const [localAtracao, setLocalAtracao] = useState('Vaga Molhada (Na Água)');
  const [modelo, setModelo] = useState('');
  const [tamanhoPes, setTamanhoPes] = useState('');
  const [valorPadrao, setValorPadrao] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [ativo, setAtivo] = useState(true);
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setNome('');
    setTipo('lancha');
    setCapacidadePassageiros('12');
    setCorCalendario('#0f766e');
    setSempreNaAgua(true);
    setLocalAtracao('Vaga Molhada (Na Água)');
    setModelo('');
    setTamanhoPes('');
    setValorPadrao('');
    setObservacoes('');
    setAtivo(true);
    setModalOpen(true);
  };

  const openEdit = (boat: PasseiosValeEmbarcacao) => {
    setEditing(boat);
    setNome(boat.nome);
    setTipo(boat.tipo);
    setCapacidadePassageiros(String(boat.capacidadePassageiros || 12));
    setCorCalendario(boat.corCalendario || '#0f766e');
    setSempreNaAgua(boat.sempreNaAgua);
    setLocalAtracao(boat.localAtracao || 'Vaga Molhada (Na Água)');
    setModelo(boat.modelo || '');
    setTamanhoPes(boat.tamanhoPes || '');
    setValorPadrao(boat.valorPadrao !== undefined && boat.valorPadrao !== null ? String(boat.valorPadrao) : '');
    setObservacoes(boat.observacoes || '');
    setAtivo(boat.ativo);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) return;
    setSaving(true);
    try {
      const token = getAdminToken();
      const url = editing
        ? `/api/passeios-vale/embarcacoes/${editing.id}`
        : '/api/passeios-vale/embarcacoes';
      const res = await fetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nome: nome.trim(),
          tipo,
          capacidadePassageiros: Math.max(1, Number(capacidadePassageiros) || 12),
          corCalendario,
          sempreNaAgua,
          localAtracao: localAtracao.trim() || 'Vaga Molhada (Na Água)',
          modelo: modelo.trim() || null,
          tamanhoPes: tamanhoPes.trim() || null,
          valorPadrao: valorPadrao !== '' ? Number(valorPadrao) : null,
          observacoes: observacoes.trim() || null,
          ativo,
          ordem: editing?.ordem ?? embarcacoes.length + 1,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao salvar embarcação.');
      showToast(editing ? 'Embarcação atualizada.' : 'Embarcação cadastrada.', 'success');
      setModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Falha ao salvar embarcação.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (boat: PasseiosValeEmbarcacao) => {
    if (!confirm(`Remover ou desativar a embarcação "${boat.nome}"?`)) return;
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/passeios-vale/embarcacoes/${boat.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Erro ao remover.');
      showToast(
        json.deactivated
          ? 'Embarcação desativada para preservar o histórico de passeios.'
          : 'Embarcação removida.',
        'info'
      );
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Erro ao remover embarcação.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Embarcações da Passeios do Vale
          </h1>
          <p className="text-xs text-slate-500">
            Configure lanchas, catamarãs, capacidade, cores do calendário e regime de atracação na água
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Embarcação</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {embarcacoes.map((boat) => (
          <div
            key={boat.id}
            className={`bg-white rounded-2xl border p-4 space-y-3 ${
              boat.ativo ? 'border-slate-200/90' : 'border-slate-200 opacity-65'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: boat.corCalendario || '#0f766e' }}
                >
                  <Ship className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">{boat.nome}</h3>
                  <p className="text-xs text-slate-500 capitalize">
                    {boat.tipo === 'catamara' ? 'Catamarã' : boat.tipo}
                    {boat.modelo ? ` · ${boat.modelo}` : ''}
                    {boat.tamanhoPes ? ` · ${boat.tamanhoPes}` : ''}
                  </p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  boat.ativo
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {boat.ativo ? 'Ativa' : 'Inativa'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                <Users className="w-3.5 h-3.5 text-slate-500" />
                {boat.capacidadePassageiros} passageiros
              </span>
              {boat.sempreNaAgua && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 font-semibold text-sky-800">
                  <Anchor className="w-3.5 h-3.5" />
                  Sempre na água
                </span>
              )}
              {boat.valorPadrao ? (
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 font-mono font-bold text-teal-800">
                  Base: {formatCurrencyBRL(boat.valorPadrao)}
                </span>
              ) : null}
            </div>

            {boat.localAtracao && (
              <p className="text-[11px] text-slate-500">
                Local: <b className="text-slate-700">{boat.localAtracao}</b>
              </p>
            )}
            {boat.observacoes && (
              <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                {boat.observacoes}
              </p>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => openEdit(boat)}
                className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Configurar</span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(boat)}
                className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center cursor-pointer"
                title="Remover ou desativar"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editing ? 'Configurar Embarcação' : 'Nova Embarcação'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs max-h-[82dvh] overflow-y-auto">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome da Embarcação *</label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: Passeios do Vale, Catamarã II..."
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo</label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as any)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold outline-none focus:bg-white focus:border-teal-600"
                  >
                    <option value="lancha">Lancha</option>
                    <option value="catamara">Catamarã</option>
                    <option value="jet">Jet Ski</option>
                    <option value="outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Capacidade (Pessoas) *</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={capacidadePassageiros}
                    onChange={(e) => setCapacidadePassageiros(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modelo</label>
                  <input
                    type="text"
                    value={modelo}
                    onChange={(e) => setModelo(e.target.value)}
                    placeholder="Ex: Focker 275"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tamanho</label>
                  <input
                    type="text"
                    value={tamanhoPes}
                    onChange={(e) => setTamanhoPes(e.target.value)}
                    placeholder="Ex: 28 pés"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Local de Atracação</label>
                  <input
                    type="text"
                    value={localAtracao}
                    onChange={(e) => setLocalAtracao(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Valor Base (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={valorPadrao}
                    onChange={(e) => setValorPadrao(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold outline-none focus:bg-white focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Cor no Calendário</label>
                <div className="flex items-center gap-2">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCorCalendario(c)}
                      className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                        corCalendario === c ? 'border-slate-900 scale-110' : 'border-white'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={corCalendario}
                    onChange={(e) => setCorCalendario(e.target.value)}
                    className="w-8 h-8 rounded border border-slate-200 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:bg-white focus:border-teal-600 resize-none"
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sempreNaAgua}
                    onChange={(e) => setSempreNaAgua(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-700"
                  />
                  <span className="font-semibold text-slate-800">
                    Fica sempre na água (sem necessidade de descida na rampa da Marina)
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ativo}
                    onChange={(e) => setAtivo(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-700"
                  />
                  <span className="font-semibold text-slate-800">Embarcação ativa para novos agendamentos</span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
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
