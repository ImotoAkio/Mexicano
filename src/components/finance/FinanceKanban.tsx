import React, { useState, useEffect } from 'react';
import { AtividadeFinanceira } from '../../types';
import { Plus, GripVertical, Clock, CheckCircle, Circle, Trash2, RefreshCw } from 'lucide-react';

export default function FinanceKanban({ setor = 'financeiro' }: { setor?: 'financeiro' | 'pecas_servicos' }) {
  const [atividades, setAtividades] = useState<AtividadeFinanceira[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showRecentConcluido, setShowRecentConcluido] = useState(false);
  const [editingItem, setEditingItem] = useState<AtividadeFinanceira | null>(null);
  const [formData, setFormData] = useState<{ titulo: string; descricao: string; status: 'a_fazer' | 'em_andamento' | 'concluido'; setor?: 'financeiro' | 'pecas_servicos' }>({
    titulo: '',
    descricao: '',
    status: 'a_fazer',
    setor: setor
  });

  const fetchAtividades = async (isManualRefresh = false) => {
    if (isManualRefresh) setIsRefreshing(true);
    try {
      const token = localStorage.getItem('admin_token');
      if (!token || token === 'null' || token === 'undefined') {
        setAtividades([]);
        return;
      }
      const res = await fetch(`/api/financeiro/atividades?setor=${setor}`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json'
        }
      });
      if (res.ok) {
        const contentType = res.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const data = await res.json();
          setAtividades(Array.isArray(data) ? data : []);
        } else {
          const text = await res.text();
          try {
            const data = text ? JSON.parse(text) : [];
            setAtividades(Array.isArray(data) ? data : []);
          } catch {
            setAtividades([]);
          }
        }
      } else {
        setAtividades([]);
      }
    } catch (err) {
      console.error('Erro ao carregar atividades:', err);
      setAtividades([]);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAtividades();
  }, []);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('atividadeId', id);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent, newStatus: 'a_fazer' | 'em_andamento' | 'concluido') => {
    e.preventDefault();
    const id = e.dataTransfer.getData('atividadeId');
    if (!id) return;

    const atividade = atividades.find(a => a.id === id);
    if (!atividade || atividade.status === newStatus) return;

    const updatedAtividade = { ...atividade, status: newStatus, updatedAt: new Date().toISOString() };
    
    // Update UI immediately (optimistic UI)
    setAtividades(prev => prev.map(a => a.id === id ? updatedAtividade : a));

    // Save to backend
    try {
      const token = localStorage.getItem('admin_token');
      await fetch('/api/financeiro/atividades/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: updatedAtividade })
      });
    } catch (err) {
      console.error(err);
      fetchAtividades(); // revert on failure
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const isEditing = !!editingItem;
    const now = new Date().toISOString();
    
    const payload: AtividadeFinanceira = {
      id: isEditing ? editingItem.id : `kanban_${Date.now()}`,
      titulo: formData.titulo,
      descricao: formData.descricao,
      status: formData.status,
      createdAt: isEditing ? editingItem.createdAt : now,
      updatedAt: now
    };

    try {
      const token = localStorage.getItem('admin_token');
      const res = await fetch('/api/financeiro/atividades/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'upsert', data: payload })
      });
      
      if (res.ok) {
        setIsModalOpen(false);
        fetchAtividades();
      }
    } catch (err) {
      console.error("Failed to save", err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Tem certeza que deseja excluir esta atividade?")) return;
    
    try {
      const token = localStorage.getItem('admin_token');
      await fetch('/api/financeiro/atividades/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'delete', data: { id } })
      });
      fetchAtividades();
    } catch (err) {
      console.error(err);
    }
  };

  const openModal = (item?: AtividadeFinanceira) => {
    if (item) {
      setEditingItem(item);
      setFormData({ titulo: item.titulo, descricao: item.descricao || '', status: item.status, setor: item.setor || setor });
    } else {
      setEditingItem(null);
      setFormData({ titulo: '', descricao: '', status: 'a_fazer', setor: setor });
    }
    setIsModalOpen(true);
  };

  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'a_fazer': return { label: 'A Fazer', color: 'border-slate-200 bg-slate-50', icon: Circle, iconColor: 'text-slate-400' };
      case 'em_andamento': return { label: 'Em Andamento', color: 'border-slate-200 bg-slate-50', icon: Clock, iconColor: 'text-amber-500' };
      case 'concluido': return { label: 'Concluído', color: 'border-slate-200 bg-slate-50', icon: CheckCircle, iconColor: 'text-emerald-600' };
      default: return { label: 'A Fazer', color: 'border-slate-200 bg-slate-50', icon: Circle, iconColor: 'text-slate-400' };
    }
  };

  const columns: Array<'a_fazer' | 'em_andamento' | 'concluido'> = ['a_fazer', 'em_andamento', 'concluido'];

  if (loading) {
    return (
      <div className="flex justify-center p-12">
        <div className="w-6 h-6 border-2 border-slate-200 border-t-slate-900 rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900">Quadro de Atividades</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchAtividades(true)}
            className={`p-1.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-lg transition-all flex items-center justify-center cursor-pointer ${isRefreshing ? 'opacity-50 cursor-not-allowed' : ''}`}
            title="Atualizar quadro"
            disabled={isRefreshing}
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-slate-900' : ''}`} />
          </button>
          <button
            onClick={() => openModal()}
            className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova Atividade
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start">
        {columns.map(status => {
          const config = getStatusConfig(status);
          let columnItems = atividades.filter(a => a.status === status);

          if (status === 'concluido' && showRecentConcluido) {
            const now = new Date();
            columnItems = columnItems.filter(a => {
              const dateToCompare = new Date(a.updatedAt || a.createdAt);
              const diffHours = (now.getTime() - dateToCompare.getTime()) / (1000 * 60 * 60);
              return diffHours <= 48;
            });
          }

          return (
            <div 
              key={status}
              className="flex-1 w-full bg-slate-100/70 rounded-xl p-3 border border-slate-200 min-h-[500px] flex flex-col"
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, status)}
            >
              <div className="flex items-center gap-2 mb-3 px-1">
                <config.icon className={`w-4 h-4 ${config.iconColor}`} />
                <h3 className="font-semibold text-xs text-slate-800">{config.label}</h3>
                
                {status === 'concluido' && (
                  <button
                    onClick={() => setShowRecentConcluido(!showRecentConcluido)}
                    className={`ml-1 text-[10px] font-mono font-medium px-1.5 py-0.2 rounded border transition-all cursor-pointer ${
                      showRecentConcluido 
                        ? 'bg-slate-900 text-white border-slate-900' 
                        : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800'
                    }`}
                    title={showRecentConcluido ? "Mostrando últimas 48h. Clique para ver todos." : "Mostrar apenas atividades das últimas 48h"}
                  >
                    48h
                  </button>
                )}

                <span className="ml-auto bg-white text-slate-600 text-xs font-mono font-medium px-2 py-0.2 rounded border border-slate-200">
                  {columnItems.length}
                </span>
              </div>

              <div className="flex-1 space-y-2">
                {columnItems.map(item => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, item.id)}
                    className="bg-white p-3 rounded-lg border border-slate-200 hover:border-slate-300 shadow-2xs cursor-grab active:cursor-grabbing transition-all group"
                  >
                    <div className="flex gap-2">
                      <div className="mt-0.5 text-slate-300 group-hover:text-slate-500 transition-colors cursor-move">
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1" onClick={() => openModal(item)}>
                        <h4 className="font-medium text-slate-900 text-xs">{item.titulo}</h4>
                        {item.descricao && (
                          <p className="text-slate-500 text-[11px] mt-1 line-clamp-2 leading-relaxed">{item.descricao}</p>
                        )}
                        <div className="text-[10px] font-mono text-slate-400 mt-2">
                          {new Date(item.createdAt).toLocaleDateString('pt-BR')}
                        </div>
                      </div>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleDelete(item.id); }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl w-full max-w-md shadow-xl border border-slate-200 overflow-hidden font-sans" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-3.5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingItem ? 'Editar Atividade' : 'Nova Atividade'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer text-lg leading-none">
                &times;
              </button>
            </div>
            
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Título</label>
                <input
                  type="text"
                  required
                  value={formData.titulo}
                  onChange={e => setFormData({...formData, titulo: e.target.value})}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium text-slate-800"
                  placeholder="Ex: Revisar óleo do Jet Ski M05"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Descrição (opcional)</label>
                <textarea
                  value={formData.descricao}
                  onChange={e => setFormData({...formData, descricao: e.target.value})}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-800"
                  placeholder="Detalhes adicionais..."
                  rows={3}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={formData.status}
                  onChange={e => setFormData({...formData, status: e.target.value as any})}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium text-slate-800"
                >
                  <option value="a_fazer">A Fazer</option>
                  <option value="em_andamento">Em Andamento</option>
                  <option value="concluido">Concluído</option>
                </select>
              </div>

              <div className="pt-2 border-t border-slate-100 flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg font-medium text-xs hover:bg-slate-50 transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-xs transition-all cursor-pointer shadow-xs"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
