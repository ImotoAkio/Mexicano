import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Search,
  ChevronDown,
  X,
  Check,
  Wrench,
  Building2,
  Plus,
  Edit2,
  Trash2,
  ArrowRight
} from 'lucide-react';
import { Fornecedor } from '../../types';

interface SearchableFornecedorSelectProps {
  value?: string;
  onChange: (fornecedorId: string, fornecedor?: Fornecedor) => void;
  fornecedores: Fornecedor[];
  onAddNew: () => void;
  onEdit?: (fornecedorId: string) => void;
  onDelete?: (fornecedorId: string) => void;
  onPromoteToPecas?: (fornecedor: Fornecedor) => Promise<void>;
  placeholder?: string;
  fallbackNome?: string;
}

export default function SearchableFornecedorSelect({
  value,
  onChange,
  fornecedores,
  onAddNew,
  onEdit,
  onDelete,
  onPromoteToPecas,
  placeholder = 'Selecione ou pesquise o fornecedor...',
  fallbackNome
}: SearchableFornecedorSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTab, setSelectedTab] = useState<'pecas_servicos' | 'geral' | 'todos'>('pecas_servicos');
  const [isPromoting, setIsPromoting] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Fornecedor atualmente selecionado
  const selectedFornecedor = useMemo(() => {
    if (!value) return null;
    return fornecedores.find(f => f.id === value) || null;
  }, [value, fornecedores]);

  // Se o fornecedor selecionado for da categoria 'geral', mudar a aba inicial para 'todos' ou 'geral' quando abrir se quiser
  // mas o padrão ideal é 'pecas_servicos'

  // Fechar ao clicar fora ou apertar Esc
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Contagens por categoria
  const counts = useMemo(() => {
    let pecas = 0;
    let geral = 0;
    for (const f of fornecedores) {
      if (f.status === 'inativo') continue;
      if (f.categoria === 'pecas_servicos') {
        pecas++;
      } else {
        geral++;
      }
    }
    return { pecas, geral, total: pecas + geral };
  }, [fornecedores]);

  // Filtragem dos fornecedores
  const { filteredList, foundInOtherCategoryCount } = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    // Filtra ativos
    const active = fornecedores.filter(f => f.status !== 'inativo');

    // Fornecedores que batem com o termo
    const matching = active.filter(f => {
      if (!term) return true;
      const nome = (f.nomeFantasia || '').toLowerCase();
      const razao = (f.razaoSocial || '').toLowerCase();
      const doc = (f.cnpjCpf || '').replace(/\D/g, '');
      const cleanTerm = term.replace(/\D/g, '');
      return (
        nome.includes(term) ||
        razao.includes(term) ||
        (cleanTerm && doc.includes(cleanTerm)) ||
        (f.cnpjCpf && f.cnpjCpf.toLowerCase().includes(term))
      );
    });

    let result = matching;
    let otherCount = 0;

    if (selectedTab === 'pecas_servicos') {
      result = matching.filter(f => f.categoria === 'pecas_servicos');
      if (term && result.length === 0) {
        otherCount = matching.filter(f => f.categoria !== 'pecas_servicos').length;
      }
    } else if (selectedTab === 'geral') {
      result = matching.filter(f => f.categoria !== 'pecas_servicos');
    }

    return { filteredList: result, foundInOtherCategoryCount: otherCount };
  }, [fornecedores, searchTerm, selectedTab]);

  const handleSelect = (f: Fornecedor) => {
    onChange(f.id, f);
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('', undefined);
  };

  const handlePromote = async (e: React.MouseEvent, f: Fornecedor) => {
    e.stopPropagation();
    if (!onPromoteToPecas) return;
    try {
      setIsPromoting(f.id);
      await onPromoteToPecas(f);
      setSelectedTab('pecas_servicos');
    } finally {
      setIsPromoting(null);
    }
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      {/* Gatilho principal do Select com botões de ação */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 bg-white border rounded-lg text-left transition-colors cursor-pointer shadow-xs ${
            isOpen
              ? 'border-slate-900 ring-1 ring-slate-900'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {selectedFornecedor ? (
              <>
                <div className="w-6 h-6 rounded bg-slate-100 flex items-center justify-center shrink-0 text-slate-600 text-xs">
                  {selectedFornecedor.categoria === 'pecas_servicos' ? (
                    <Wrench className="w-3.5 h-3.5" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {selectedFornecedor.nomeFantasia || selectedFornecedor.razaoSocial}
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                      {selectedFornecedor.categoria === 'pecas_servicos' ? 'Peças & serviços' : 'Geral'}
                    </span>
                  </div>
                  {selectedFornecedor.cnpjCpf && (
                    <span className="text-[11px] text-slate-500 font-mono block truncate">
                      {selectedFornecedor.cnpjCpf}
                    </span>
                  )}
                </div>
              </>
            ) : fallbackNome && value ? (
              <>
                <div className="w-6 h-6 rounded bg-slate-100 flex items-center justify-center shrink-0 text-slate-600 text-xs">
                  <Building2 className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-semibold text-slate-900 truncate block">
                    {fallbackNome}
                  </span>
                  <span className="text-[11px] text-slate-500 block">Fornecedor vinculado</span>
                </div>
              </>
            ) : (
              <span className="text-xs text-slate-400 font-normal">{placeholder}</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 text-slate-400">
            {(value || fallbackNome) && (
              <span
                onClick={handleClear}
                className="p-1 hover:text-rose-600 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                title="Limpar fornecedor selecionado"
              >
                <X className="w-3.5 h-3.5" />
              </span>
            )}
            <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${isOpen ? 'rotate-180 text-slate-900' : ''}`} />
          </div>
        </button>

        {/* Botões de Ação ao lado do Select: Editar e Excluir */}
        {value && (
          <div className="flex items-center gap-1 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(value)}
                className="p-2 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg shadow-xs transition-colors cursor-pointer"
                title="Editar dados deste fornecedor"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(value)}
                className="p-2 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 rounded-lg shadow-xs transition-colors cursor-pointer"
                title="Excluir este fornecedor"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sugestão de promoção caso o fornecedor selecionado seja 'geral' */}
      {selectedFornecedor && selectedFornecedor.categoria !== 'pecas_servicos' && onPromoteToPecas && (
        <div className="mt-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-600">
            Fornecedor do cadastro <strong>Geral</strong>. Fixar como Peças & Serviços?
          </span>
          <button
            type="button"
            onClick={(e) => handlePromote(e, selectedFornecedor)}
            disabled={isPromoting === selectedFornecedor.id}
            className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-white rounded font-medium text-[11px] shrink-0 transition-colors cursor-pointer disabled:opacity-50"
          >
            {isPromoting === selectedFornecedor.id ? 'Salvando...' : 'Mover p/ Peças & Serviços'}
          </button>
        </div>
      )}

      {/* Dropdown Popover */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-[100] bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
          {/* Campo de Busca no Topo */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar por nome, oficina, CNPJ..."
                className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-normal text-slate-900 outline-none focus:ring-1 focus:ring-slate-900 focus:border-slate-900 placeholder:text-slate-400"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Abas de Categoria */}
            <div className="flex items-center gap-1 mt-2 bg-slate-100 p-0.5 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setSelectedTab('pecas_servicos')}
                className={`flex-1 py-1 px-2 rounded flex items-center justify-center gap-1 transition-colors cursor-pointer text-xs font-medium ${
                  selectedTab === 'pecas_servicos'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Wrench className="w-3 h-3 text-slate-500" />
                <span>Peças & serviços</span>
                <span className="text-[10px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                  {counts.pecas}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedTab('geral')}
                className={`flex-1 py-1 px-2 rounded flex items-center justify-center gap-1 transition-colors cursor-pointer text-xs font-medium ${
                  selectedTab === 'geral'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3 h-3 text-slate-500" />
                <span>Gerais</span>
                <span className="text-[10px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                  {counts.geral}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedTab('todos')}
                className={`py-1 px-2 rounded flex items-center justify-center gap-1 transition-colors cursor-pointer text-xs font-medium ${
                  selectedTab === 'todos'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Todos</span>
                <span className="text-[10px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                  {counts.total}
                </span>
              </button>
            </div>
          </div>

          {/* Dica de busca em outra aba */}
          {foundInOtherCategoryCount > 0 && selectedTab === 'pecas_servicos' && (
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">
                Nenhuma oficina encontrada, mas há <strong>{foundInOtherCategoryCount}</strong> no cadastro <strong>Geral</strong>.
              </span>
              <button
                type="button"
                onClick={() => setSelectedTab('geral')}
                className="text-slate-900 font-semibold hover:underline flex items-center gap-0.5 shrink-0 cursor-pointer"
              >
                Ver em Gerais <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Lista com Scroll */}
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 p-1">
            {filteredList.length === 0 ? (
              <div className="p-6 text-center text-slate-500 space-y-2">
                <Building2 className="w-6 h-6 text-slate-300 mx-auto" />
                <p className="text-xs font-medium text-slate-700">Nenhum fornecedor encontrado</p>
                <p className="text-[11px] text-slate-400">
                  {selectedTab === 'pecas_servicos'
                    ? 'Nenhum fornecedor de Peças e Serviços cadastrado com esses termos.'
                    : 'Nenhum fornecedor encontrado.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onAddNew();
                  }}
                  className="mt-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Cadastrar novo fornecedor
                </button>
              </div>
            ) : (
              filteredList.map((forn) => {
                const isSelected = forn.id === value;
                const isPecas = forn.categoria === 'pecas_servicos';

                return (
                  <div
                    key={forn.id}
                    onClick={() => handleSelect(forn)}
                    className={`p-2.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100 text-slate-900 font-medium'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold truncate">
                          {forn.nomeFantasia || forn.razaoSocial}
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200">
                          {isPecas ? 'Peças & serviços' : 'Geral'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 font-normal truncate mt-0.5">
                        {forn.razaoSocial && forn.razaoSocial !== forn.nomeFantasia && (
                          <span className="truncate">{forn.razaoSocial}</span>
                        )}
                        {forn.cnpjCpf && (
                          <span className="font-mono text-slate-400">
                            {forn.cnpjCpf}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isPecas && onPromoteToPecas && (
                        <button
                          type="button"
                          onClick={(e) => handlePromote(e, forn)}
                          disabled={isPromoting === forn.id}
                          className="px-2 py-0.5 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium rounded border border-slate-200 transition-colors flex items-center gap-1 cursor-pointer"
                          title="Tornar este fornecedor fixo de Peças & Serviços"
                        >
                          <Wrench className="w-2.5 h-2.5 text-slate-500" />
                          <span className="hidden sm:inline">Definir oficina</span>
                        </button>
                      )}

                      {isSelected && (
                        <div className="w-4 h-4 rounded-full bg-slate-900 text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Rodapé Fixo do Dropdown */}
          <div className="p-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400 pl-1 font-mono">
              {filteredList.length} exibido(s)
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onAddNew();
              }}
              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Novo fornecedor
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
