import React, { useState, useEffect, useMemo } from 'react';
import {
  XCircle,
  Building2,
  Plus,
  Save,
  Trash2,
  Edit2,
  Search,
  Check,
  AlertCircle,
  X,
  CreditCard,
  FileText,
  Wrench
} from 'lucide-react';
import { Fornecedor } from '../../types';
import { fornecedorDB, getAdminToken } from '../../db';

interface FornecedoresModalProps {
  onClose: () => void;
  onSelect?: (fornecedor: Fornecedor) => void;
  selectedId?: string;
  onRefresh?: () => void;
  initialEditFornecedorId?: string;
}

export default function FornecedoresModal({
  onClose,
  onSelect,
  selectedId,
  onRefresh,
  initialEditFornecedorId
}: FornecedoresModalProps) {
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>(() => fornecedorDB.getAll());
  const [searchTerm, setSearchTerm] = useState('');
  const [categoriaFilter, setCategoriaFilter] = useState<'todos' | 'pecas_servicos' | 'geral'>('todos');
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [formData, setFormData] = useState<Partial<Fornecedor>>({
    nomeFantasia: '',
    razaoSocial: '',
    cnpjCpf: '',
    empresaId: 'Vale Administradora',
    dadosBancarios: '',
    status: 'ativo',
    categoria: 'pecas_servicos'
  });

  const fetchFornecedores = async () => {
    try {
      setLoading(true);
      const token = getAdminToken();
      const res = await fetch('/api/financeiro/fornecedores', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setFornecedores(data);
        }
      }
    } catch (err) {
      console.warn('Erro ao carregar fornecedores da API:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFornecedores();
  }, []);

  useEffect(() => {
    if (initialEditFornecedorId && fornecedores.length > 0) {
      const match = fornecedores.find(f => f.id === initialEditFornecedorId);
      if (match) {
        handleEdit(match);
      }
    }
  }, [initialEditFornecedorId, fornecedores]);

  const handleEdit = (forn: Fornecedor) => {
    setFormData({
      id: forn.id,
      nomeFantasia: forn.nomeFantasia || '',
      razaoSocial: forn.razaoSocial || '',
      cnpjCpf: forn.cnpjCpf || '',
      empresaId: forn.empresaId || 'Vale Administradora',
      dadosBancarios: typeof forn.dadosBancarios === 'string'
        ? forn.dadosBancarios
        : (forn.dadosBancarios ? JSON.stringify(forn.dadosBancarios) : ''),
      status: forn.status || 'ativo',
      categoria: forn.categoria || 'geral'
    });
    setEditingId(forn.id);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormData({
      nomeFantasia: '',
      razaoSocial: '',
      cnpjCpf: '',
      empresaId: 'Vale Administradora',
      dadosBancarios: '',
      status: 'ativo',
      categoria: 'pecas_servicos'
    });
    setEditingId(null);
    setIsEditing(false);
  };

  const handleToggleCategoria = async (forn: Fornecedor) => {
    const novaCategoria = forn.categoria === 'pecas_servicos' ? 'geral' : 'pecas_servicos';
    const labelNova = novaCategoria === 'pecas_servicos' ? 'Peças & Serviços' : 'Geral do Sistema';
    try {
      setTogglingId(forn.id);
      await fornecedorDB.update(forn.id, { categoria: novaCategoria });
      await fetchFornecedores();
      if (onRefresh) onRefresh();
    } catch (err) {
      console.error('Erro ao alternar categoria do fornecedor:', err);
      alert('Erro ao atualizar categoria do fornecedor.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.nomeFantasia?.trim()) {
      alert('O Nome Fantasia / Oficina é obrigatório.');
      return;
    }

    setSaving(true);
    try {
      let savedItem: Fornecedor;
      if (isEditing && editingId) {
        savedItem = await fornecedorDB.update(editingId, {
          ...formData,
          nomeFantasia: formData.nomeFantasia.trim()
        });
      } else {
        savedItem = await fornecedorDB.create({
          ...formData,
          nomeFantasia: formData.nomeFantasia.trim()
        });
      }

      await fetchFornecedores();
      handleCancelEdit();
      if (onRefresh) onRefresh();

      if (onSelect) {
        onSelect(savedItem);
        onClose();
      }
    } catch (err) {
      console.error('Erro ao salvar fornecedor:', err);
      alert('Erro ao salvar o fornecedor. Verifique os dados e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, nome: string) => {
    if (!window.confirm(`Tem certeza que deseja excluir o fornecedor "${nome}"?`)) {
      return;
    }

    try {
      await fornecedorDB.delete(id);
      await fetchFornecedores();
      if (editingId === id) {
        handleCancelEdit();
      }
      if (onRefresh) onRefresh();
    } catch (err) {
      console.error('Erro ao excluir fornecedor:', err);
      alert('Erro ao excluir fornecedor.');
    }
  };

  const counts = useMemo(() => {
    let pecas = 0;
    let geral = 0;
    for (const f of fornecedores) {
      if (f.categoria === 'pecas_servicos') pecas++;
      else geral++;
    }
    return { pecas, geral, total: fornecedores.length };
  }, [fornecedores]);

  const filteredFornecedores = useMemo(() => {
    let list = fornecedores;
    if (categoriaFilter === 'pecas_servicos') {
      list = list.filter(f => f.categoria === 'pecas_servicos');
    } else if (categoriaFilter === 'geral') {
      list = list.filter(f => f.categoria !== 'pecas_servicos');
    }

    if (!searchTerm.trim()) return list;
    const term = searchTerm.toLowerCase();
    const cleanTerm = term.replace(/\D/g, '');
    return list.filter(f => {
      const nome = (f.nomeFantasia || '').toLowerCase();
      const razao = (f.razaoSocial || '').toLowerCase();
      const doc = (f.cnpjCpf || '').replace(/\D/g, '');
      return (
        nome.includes(term) ||
        razao.includes(term) ||
        (cleanTerm && doc.includes(cleanTerm)) ||
        (f.cnpjCpf && f.cnpjCpf.toLowerCase().includes(term))
      );
    });
  }, [fornecedores, searchTerm, categoriaFilter]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] border border-slate-200">

        {/* Header */}
        <div className="flex justify-between items-center px-6 py-4 border-b border-slate-200/80 bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Fornecedores e prestadores de serviço
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Gerencie oficinas, fornecedores de peças e prestadores de manutenção
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">

          {/* Form Box (Novo / Editar) */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                {isEditing ? (
                  <>
                    <Edit2 className="w-3.5 h-3.5 text-slate-700" />
                    Editar fornecedor
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 text-slate-700" />
                    Novo fornecedor ou oficina
                  </>
                )}
              </h3>
              {isEditing && (
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar edição
                </button>
              )}
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome fantasia ou oficina *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Mecânica Náutica Silva"
                    value={formData.nomeFantasia || ''}
                    onChange={(e) => setFormData({ ...formData, nomeFantasia: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Razão social
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Silva & Filhos Manutenções Náuticas LTDA"
                    value={formData.razaoSocial || ''}
                    onChange={(e) => setFormData({ ...formData, razaoSocial: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo de fornecedor *
                  </label>
                  <select
                    value={formData.categoria || 'pecas_servicos'}
                    onChange={(e) => setFormData({ ...formData, categoria: e.target.value as any })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none cursor-pointer"
                  >
                    <option value="pecas_servicos">Peças & serviços (oficina)</option>
                    <option value="geral">Geral do sistema</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CNPJ ou CPF
                  </label>
                  <input
                    type="text"
                    placeholder="00.000.000/0000-00 ou CPF"
                    value={formData.cnpjCpf || ''}
                    onChange={(e) => setFormData({ ...formData, cnpjCpf: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none font-mono placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dados bancários ou chave PIX
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Chave PIX ou Banco/Ag/CC"
                    value={formData.dadosBancarios || ''}
                    onChange={(e) => setFormData({ ...formData, dadosBancarios: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={formData.status || 'ativo'}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as 'ativo' | 'inativo' })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none cursor-pointer"
                  >
                    <option value="ativo">Ativo</option>
                    <option value="inativo">Inativo</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {isEditing && (
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-lg border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Salvando...' : isEditing ? 'Atualizar fornecedor' : 'Cadastrar fornecedor'}
                </button>
              </div>
            </form>
          </div>

          {/* Lista de Fornecedores */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  Fornecedores ({filteredFornecedores.length})
                </h3>

                {/* Abas de Filtro por Categoria */}
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setCategoriaFilter('todos')}
                    className={`px-2.5 py-1 rounded text-xs transition-colors cursor-pointer ${
                      categoriaFilter === 'todos'
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todos ({counts.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoriaFilter('pecas_servicos')}
                    className={`px-2.5 py-1 rounded text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                      categoriaFilter === 'pecas_servicos'
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Wrench className="w-3 h-3 text-slate-500" />
                    Peças & serviços ({counts.pecas})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoriaFilter('geral')}
                    className={`px-2.5 py-1 rounded text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                      categoriaFilter === 'geral'
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="w-3 h-3 text-slate-400" />
                    Gerais ({counts.geral})
                  </button>
                </div>
              </div>

              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Buscar por nome ou CNPJ..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:ring-1 focus:ring-slate-900 focus:border-slate-900 outline-none placeholder:text-slate-400"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {filteredFornecedores.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-medium text-slate-700">Nenhum fornecedor encontrado</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Utilize o formulário acima para cadastrar a primeira oficina ou fornecedor.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredFornecedores.map((forn) => {
                  const isCurSelected = selectedId === forn.id;
                  return (
                    <div
                      key={forn.id}
                      className={`p-3.5 rounded-lg border transition-colors flex flex-col justify-between gap-2.5 bg-white ${
                        isCurSelected
                          ? 'border-slate-900 ring-1 ring-slate-900 shadow-xs bg-slate-50/40'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-xs text-slate-900 truncate">
                              {forn.nomeFantasia}
                            </span>
                            <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200">
                              {forn.categoria === 'pecas_servicos' ? 'Peças & serviços' : 'Geral'}
                            </span>
                            <span className={`text-[10px] font-medium px-1.5 py-0.2 rounded border ${
                              forn.status === 'inativo'
                                ? 'bg-slate-100 text-slate-500 border-slate-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200/60'
                            }`}>
                              {forn.status === 'inativo' ? 'Inativo' : 'Ativo'}
                            </span>
                          </div>
                          {forn.razaoSocial && forn.razaoSocial !== forn.nomeFantasia && (
                            <p className="text-[11px] text-slate-500 font-normal truncate mt-0.5">
                              {forn.razaoSocial}
                            </p>
                          )}
                          {forn.cnpjCpf && (
                            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                              CNPJ/CPF: {forn.cnpjCpf}
                            </p>
                          )}
                          {forn.dadosBancarios && (
                            <p className="text-[11px] text-slate-500 truncate mt-1 flex items-center gap-1">
                              <CreditCard className="w-3 h-3 text-slate-400 shrink-0" />
                              {typeof forn.dadosBancarios === 'string'
                                ? forn.dadosBancarios
                                : JSON.stringify(forn.dadosBancarios)}
                            </p>
                          )}

                          {/* Alternância Rápida de Categoria */}
                          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleCategoria(forn)}
                              disabled={togglingId === forn.id}
                              className="text-[11px] font-medium px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                              title={forn.categoria === 'pecas_servicos' ? 'Mudar para fornecedor geral do sistema' : 'Definir como fornecedor frequente de Peças & Serviços'}
                            >
                              {forn.categoria === 'pecas_servicos' ? (
                                <>
                                  <Building2 className="w-2.5 h-2.5 text-slate-500" />
                                  <span>{togglingId === forn.id ? 'Alterando...' : 'Mudar p/ Geral'}</span>
                                </>
                              ) : (
                                <>
                                  <Wrench className="w-2.5 h-2.5 text-slate-500" />
                                  <span>{togglingId === forn.id ? 'Alterando...' : 'Mover p/ Peças & serviços'}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Ações */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEdit(forn)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Editar fornecedor"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(forn.id, forn.nomeFantasia)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Excluir fornecedor"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          {onSelect && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelect(forn);
                                onClose();
                              }}
                              className={`ml-1 px-2.5 py-1 text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors cursor-pointer ${
                                isCurSelected
                                  ? 'bg-slate-900 text-white shadow-xs'
                                  : 'bg-white hover:bg-slate-900 hover:text-white text-slate-700 border border-slate-200'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              {isCurSelected ? 'Selecionado' : 'Selecionar'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200/80 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-lg border border-slate-200 transition-colors cursor-pointer shadow-xs"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
