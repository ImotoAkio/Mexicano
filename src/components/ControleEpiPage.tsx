import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  FileText,
  Plus,
  Printer,
  Settings,
  Shield,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { catalogoEpiDB, epiDB, funcionarioDB, historicoEpiDB, isDbLoaded, onDbUpdate, syncWithRemote } from '../db';
import { CatalogoEpi, EpiEntrega, Funcionario } from '../types';
import { formatDateBR, getTodayLocalISO } from '../utils/dpUtils';

interface ControleEpiPageProps {
  embedded?: boolean;
  initialFuncionarioId?: string;
}

type EpiActionModalState =
  | { type: 'entregar'; epi: EpiEntrega }
  | { type: 'devolver'; epi: EpiEntrega }
  | { type: 'substituir'; epi: EpiEntrega }
  | null;

export default function ControleEpiPage({
  embedded = false,
  initialFuncionarioId,
}: ControleEpiPageProps = {}) {
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [selectedFuncId, setSelectedFuncId] = useState<string>(initialFuncionarioId || '');
  const [epiList, setEpiList] = useState<EpiEntrega[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogoEpi[]>([]);
  const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
  const [isAddEpiModalOpen, setIsAddEpiModalOpen] = useState(false);

  // Catalog management modal
  const [newCatalogName, setNewCatalogName] = useState('');
  const [newCatalogCA, setNewCatalogCA] = useState('');

  // Add EPIs modal
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<Set<string>>(new Set());

  // History modal
  const [epiWithHistory, setEpiWithHistory] = useState<EpiEntrega | null>(null);

  // Clean action modal (replaces window.prompt)
  const [actionModal, setActionModal] = useState<EpiActionModalState>(null);
  const [actionDate1, setActionDate1] = useState(getTodayLocalISO());
  const [actionDate2, setActionDate2] = useState(getTodayLocalISO());
  const [actionCA, setActionCA] = useState('');

  // Dados fixos da empresa
  const EMPRESA = 'C L S DE CASTRO VILA NÁUTICA VELHO CHICO';
  const CNPJ = '65.614.161/0001-10';

  const loadFuncionarios = () => {
    setFuncionarios(funcionarioDB.getAll());
    setCatalogItems(catalogoEpiDB.getAll());
  };

  useEffect(() => {
    if (initialFuncionarioId) {
      setSelectedFuncId(initialFuncionarioId);
    }
  }, [initialFuncionarioId]);

  useEffect(() => {
    let mounted = true;
    loadFuncionarios();
    const unsub = onDbUpdate(() => {
      if (!mounted) return;
      loadFuncionarios();
      if (selectedFuncId) {
        setEpiList(epiDB.getByFuncionarioId(selectedFuncId));
      }
    });

    if (!isDbLoaded) {
      syncWithRemote().then(() => {
        if (mounted) loadFuncionarios();
      });
    }

    return () => {
      mounted = false;
      unsub();
    };
  }, [selectedFuncId]);

  useEffect(() => {
    if (selectedFuncId) {
      setEpiList(epiDB.getByFuncionarioId(selectedFuncId) || []);
    } else {
      setEpiList([]);
    }
  }, [selectedFuncId]);

  // Catalog Management
  const handleAddCatalogItem = async () => {
    if (!newCatalogName) return;
    await catalogoEpiDB.create({ nome: newCatalogName, caPadrao: newCatalogCA });
    setNewCatalogName('');
    setNewCatalogCA('');
    setCatalogItems(catalogoEpiDB.getAll());
  };

  const handleDeleteCatalogItem = async (id: string) => {
    if (confirm('Tem certeza que deseja remover este EPI do catálogo?')) {
      await catalogoEpiDB.delete(id);
      setCatalogItems(catalogoEpiDB.getAll());
    }
  };

  // Fixed List Management
  const openAddEpiModal = () => {
    setSelectedCatalogIds(new Set());
    setIsAddEpiModalOpen(true);
  };

  const toggleCatalogSelection = (id: string) => {
    const newSet = new Set(selectedCatalogIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedCatalogIds(newSet);
  };

  const selectAllCatalog = () => {
    if (selectedCatalogIds.size === catalogItems.length) {
      setSelectedCatalogIds(new Set());
    } else {
      setSelectedCatalogIds(new Set(catalogItems.map(c => c.id)));
    }
  };

  const handleAddSelectedEpis = async () => {
    if (!selectedFuncId) return;
    const newEpis: EpiEntrega[] = [];

    for (const catId of Array.from(selectedCatalogIds)) {
      const catItem = catalogItems.find(c => c.id === catId);
      if (!catItem) continue;

      const newEpi: any = {
        id: `epi_${Date.now()}_${Math.random().toString(36).substring(2)}`,
        funcionarioId: selectedFuncId,
        quantidade: '1',
        descricao: catItem.nome,
        ca: catItem.caPadrao || '',
        dataEntrega: '',
        dataDevolucao: '',
        status: 'pendente',
        geradoEm: new Date().toISOString(),
      };

      const saved = await epiDB.create(selectedFuncId, newEpi);
      if (saved) newEpis.push(saved);
    }

    setEpiList([...epiList, ...newEpis]);
    setIsAddEpiModalOpen(false);
  };

  const handleRemoveEpi = async (id: string) => {
    if (confirm('Remover este item da lista do funcionário?')) {
      await epiDB.delete(id);
      setEpiList(epiList.filter(item => item.id !== id));
    }
  };

  const openActionModal = (type: 'entregar' | 'devolver' | 'substituir', epi: EpiEntrega) => {
    const today = getTodayLocalISO();
    setActionDate1(today);
    setActionDate2(today);
    setActionCA(epi.ca || '');
    setActionModal({ type, epi });
  };

  const handleConfirmActionModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal || !selectedFuncId) return;
    const { type, epi } = actionModal;

    let updatedEpi: EpiEntrega;
    if (type === 'entregar') {
      updatedEpi = {
        ...epi,
        dataEntrega: actionDate1,
        dataDevolucao: '',
        ca: actionCA || epi.ca,
        status: 'em_uso',
      };
    } else if (type === 'devolver') {
      updatedEpi = {
        ...epi,
        dataDevolucao: actionDate1,
        status: 'devolvido',
      };
    } else {
      const trocaRecord = {
        ca: epi.ca,
        dataEntrega: epi.dataEntrega,
        dataDevolucao: actionDate1,
      };
      updatedEpi = {
        ...epi,
        dataEntrega: actionDate2,
        dataDevolucao: '',
        ca: actionCA || epi.ca,
        status: 'em_uso',
        historicoTrocas: [...(epi.historicoTrocas || []), trocaRecord],
      };
    }

    const saved = await epiDB.create(selectedFuncId, updatedEpi);
    if (saved) {
      setEpiList(epiList.map(item => (item.id === epi.id ? saved : item)));
    }
    setActionModal(null);
  };

  const selectedFunc = funcionarios.find(f => f.id === selectedFuncId);
  const [isSaving, setIsSaving] = useState(false);

  const handlePrint = async () => {
    if (!selectedFunc || epiList.length === 0) {
      alert('Selecione um funcionário e adicione EPIs na lista dele primeiro.');
      return;
    }

    setIsSaving(true);
    try {
      const mesAno = new Date().toISOString().substring(0, 7);
      await historicoEpiDB.create(selectedFuncId, {
        id: `hist_epi_${Date.now()}`,
        mesAno,
        dadosSnapshot: JSON.stringify(epiList),
      });
    } catch (e) {
      console.error('Error saving EPI log', e);
    }
    setIsSaving(false);

    const element = document.getElementById('print-section');
    if (!element) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita popups neste site para imprimir.');
      return;
    }

    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map(style => style.outerHTML)
      .join('\n');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Ficha de Controle de EPI</title>
          ${styles}
          <style>
            body { background: white; margin: 0; padding: 0; }
            #print-section { 
              position: static !important; 
              width: 100% !important; 
              z-index: 1 !important; 
              display: block !important; 
            }
            @media print {
              @page { size: A4 portrait; margin: 5mm; }
              body { margin: 0; padding: 0; }
            }
          </style>
        </head>
        <body>
          ${element.outerHTML}
          <script>
            setTimeout(() => {
              window.print();
              window.close();
            }, 500);
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className={embedded ? 'space-y-4 relative' : 'flex-1 flex flex-col min-h-full relative'}>
      {/* Header */}
      <div className="bg-white border border-stone-200/80 rounded-xl px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-600 shrink-0" />
            Controle de Entrega de EPI
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Gerencie a posse de equipamentos e emita a ficha mensal em A4 do colaborador.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/simulador-epi"
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold inline-flex items-center border border-stone-200/80 transition-colors"
          >
            Fichas Antigas (Simulador)
          </a>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!selectedFunc || isSaving || epiList.length === 0}
            className="h-9 px-4 rounded-lg bg-mx-ink hover:bg-mx-ink-700 disabled:bg-stone-300 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {isSaving ? 'Registrando...' : 'Gerar Ficha Mensal'}
          </button>
        </div>
      </div>

      {/* Seleção de Funcionário */}
      <div className="bg-white rounded-xl border border-stone-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-mx-ink" />
          <h3 className="text-sm font-bold text-stone-900">Selecione o Colaborador</h3>
        </div>

        <select
          value={selectedFuncId}
          onChange={e => setSelectedFuncId(e.target.value)}
          className="w-full h-10 px-3.5 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-mx-ink/20 focus:border-mx-ink outline-none text-xs font-semibold text-stone-900"
        >
          <option value="">Selecione um colaborador...</option>
          {funcionarios.map(f => (
            <option key={f.id} value={f.id}>
              {f.nome} — {f.cargo} ({f.setor})
            </option>
          ))}
        </select>

        {selectedFunc && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-stone-50 rounded-lg p-3 border border-stone-200/70 flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-stone-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase text-stone-400">CPF</div>
                <div className="text-xs font-semibold text-stone-800 truncate tabular-nums">
                  {selectedFunc.cpf || 'Não informado'}
                </div>
              </div>
            </div>
            <div className="bg-stone-50 rounded-lg p-3 border border-stone-200/70 flex items-center gap-2.5">
              <Briefcase className="w-4 h-4 text-stone-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase text-stone-400">Cargo</div>
                <div className="text-xs font-semibold text-stone-800 truncate">
                  {selectedFunc.cargo || 'Não informado'}
                </div>
              </div>
            </div>
            <div className="bg-stone-50 rounded-lg p-3 border border-stone-200/70 flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-stone-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase text-stone-400">Admissão</div>
                <div className="text-xs font-semibold text-stone-800 tabular-nums">
                  {formatDateBR(selectedFunc.admissao)}
                </div>
              </div>
            </div>
            <div className="bg-stone-50 rounded-lg p-3 border border-stone-200/70 flex items-center gap-2.5">
              <User className="w-4 h-4 text-stone-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase text-stone-400">Setor</div>
                <div className="text-xs font-semibold text-stone-800 truncate">
                  {selectedFunc.setor || 'Não informado'}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Lista de EPIs do Funcionário */}
      {selectedFuncId && (
        <div className="bg-white rounded-xl border border-stone-200/80 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <Shield className="w-4 h-4 text-mx-ink shrink-0" />
                Lista Fixa de EPIs
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Gerencie entregas, devoluções e trocas de equipamentos do colaborador.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsCatalogModalOpen(true)}
                className="h-9 px-3 rounded-lg text-xs font-semibold text-stone-700 bg-stone-50 hover:bg-stone-100 border border-stone-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                Catálogo Geral
              </button>
              <button
                type="button"
                onClick={openAddEpiModal}
                className="h-9 px-3.5 rounded-lg text-xs font-semibold text-white bg-mx-ink hover:bg-mx-ink-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Equipamentos
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {epiList.map(epi => (
              <div
                key={epi.id}
                className="grid grid-cols-12 gap-3 items-center bg-stone-50/70 border border-stone-200/80 rounded-xl p-3.5"
              >
                <div className="col-span-12 sm:col-span-4">
                  <div className="text-[10px] font-semibold text-stone-400 uppercase">Descrição do EPI</div>
                  <div className="text-xs font-bold text-stone-900 mt-0.5">{epi.descricao}</div>
                </div>

                <div className="col-span-6 sm:col-span-2">
                  <div className="text-[10px] font-semibold text-stone-400 uppercase">C.A.</div>
                  <div className="text-xs font-medium text-stone-700 mt-0.5 tabular-nums">{epi.ca || '—'}</div>
                </div>

                <div className="col-span-6 sm:col-span-2">
                  <div className="text-[10px] font-semibold text-stone-400 uppercase">Status</div>
                  <div className="mt-0.5">
                    {epi.status === 'pendente' && (
                      <span className="px-2 py-0.5 bg-red-50 text-red-700 border border-red-200 rounded-full text-[10px] font-semibold inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Pendente
                      </span>
                    )}
                    {epi.status === 'em_uso' && (
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-semibold inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> Em Uso
                      </span>
                    )}
                    {epi.status === 'devolvido' && (
                      <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[10px] font-semibold inline-flex items-center gap-1">
                        <CheckSquare className="w-3 h-3" /> Devolvido
                      </span>
                    )}
                  </div>
                </div>

                <div className="col-span-10 sm:col-span-3 flex flex-wrap justify-start sm:justify-end gap-1.5">
                  {epi.status === 'pendente' && (
                    <button
                      type="button"
                      onClick={() => openActionModal('entregar', epi)}
                      className="h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      Registrar Entrega
                    </button>
                  )}
                  {epi.status === 'em_uso' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openActionModal('substituir', epi)}
                        className="h-8 px-3 rounded-lg text-xs font-semibold bg-mx-ink text-white hover:bg-mx-ink-700 cursor-pointer"
                      >
                        Substituir
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionModal('devolver', epi)}
                        className="h-8 px-3 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                      >
                        Devolver
                      </button>
                    </>
                  )}
                  {epi.status === 'devolvido' && (
                    <button
                      type="button"
                      onClick={() => openActionModal('entregar', epi)}
                      className="h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      Nova Entrega
                    </button>
                  )}
                </div>

                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleRemoveEpi(epi.id)}
                    className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    title="Remover item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {(epi.dataEntrega || epi.dataDevolucao || (epi.historicoTrocas && epi.historicoTrocas.length > 0)) && (
                  <div className="col-span-12 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/70 text-[11px] text-stone-500">
                    <div className="flex flex-wrap gap-4 tabular-nums">
                      {epi.dataEntrega && (
                        <span>
                          <strong className="text-stone-700">Entregue em:</strong> {formatDateBR(epi.dataEntrega)}
                        </span>
                      )}
                      {epi.dataDevolucao && (
                        <span>
                          <strong className="text-stone-700">Devolvido em:</strong> {formatDateBR(epi.dataDevolucao)}
                        </span>
                      )}
                    </div>
                    {epi.historicoTrocas && epi.historicoTrocas.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setEpiWithHistory(epi)}
                        className="text-xs font-semibold text-mx-ink hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3 h-3" />
                        Ver Histórico ({epi.historicoTrocas.length})
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {epiList.length === 0 && (
              <div className="text-center py-10 bg-stone-50 border border-dashed border-stone-200 rounded-xl space-y-2">
                <Shield className="w-9 h-9 text-stone-300 mx-auto" />
                <div className="text-xs font-semibold text-stone-700">Nenhum EPI vinculado a este colaborador</div>
                <p className="text-xs text-stone-500 max-w-sm mx-auto">
                  Adicione os equipamentos do catálogo geral para controlar entregas e gerar a ficha A4.
                </p>
                <button
                  type="button"
                  onClick={openAddEpiModal}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-white bg-mx-ink hover:bg-mx-ink-700 cursor-pointer"
                >
                  Adicionar Equipamentos
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW DE IMPRESSÃO A4 */}
      <div
        id="print-section"
        className="absolute left-[-9999px] top-0 w-[794px] bg-white p-8 font-sans text-black z-[-10] print:!text-black"
        style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
      >
        <div className="flex items-center justify-between mb-4 border-b-2 border-emerald-700 pb-3">
          <div className="w-24">
            <img src="/cipa.png" alt="CIPA" className="w-16 h-16 object-contain" onError={e => (e.currentTarget.style.display = 'none')} />
          </div>
          <div className="text-center flex-1 px-2">
            <h1 className="text-xl font-bold uppercase mb-1 tracking-wider text-emerald-800">
              Ficha de Controle e Termo de Posse Mensal de EPI
            </h1>
            <p className="text-[10px] font-bold uppercase bg-emerald-700 text-white inline-block px-3 py-0.5 mt-1">
              (Com base na CLT e nas Normas Regulamentadoras NR 01 e NR 16, do MTE)
            </p>
          </div>
          <div className="w-24 flex justify-end">
            <img src="/assets/vale_nauticos_logo_1780256879963-XjhI_CnN.png" alt="Logo" className="w-16 h-16 object-contain" onError={e => (e.currentTarget.style.display = 'none')} />
          </div>
        </div>

        <div className="border-2 border-emerald-700 mb-4 rounded-sm overflow-hidden">
          <div className="grid grid-cols-12 border-b border-emerald-700">
            <div className="col-span-8 p-1.5 border-r border-emerald-700 flex items-center bg-emerald-50/30">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">Empresa:</span>
              <span className="text-xs uppercase font-medium">{EMPRESA}</span>
            </div>
            <div className="col-span-4 p-1.5 flex items-center bg-emerald-50/30">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">CNPJ:</span>
              <span className="text-xs font-medium">{CNPJ}</span>
            </div>
          </div>
          <div className="grid grid-cols-12 border-b border-emerald-700">
            <div className="col-span-8 p-1.5 border-r border-emerald-700 flex items-center">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">Colaborador:</span>
              <span className="text-xs uppercase font-medium">{selectedFunc?.nome || ''}</span>
            </div>
            <div className="col-span-4 p-1.5 flex items-center">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">CPF:</span>
              <span className="text-xs font-medium">{selectedFunc?.cpf || ''}</span>
            </div>
          </div>
          <div className="grid grid-cols-12">
            <div className="col-span-8 p-1.5 border-r border-emerald-700 flex items-center bg-emerald-50/30">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">Cargo:</span>
              <span className="text-xs uppercase font-medium">{selectedFunc?.cargo || ''}</span>
            </div>
            <div className="col-span-4 p-1.5 flex items-center bg-emerald-50/30">
              <span className="font-bold mr-2 text-xs uppercase text-emerald-900">Admissão:</span>
              <span className="text-xs font-medium">{selectedFunc?.admissao ? selectedFunc.admissao.split('-').reverse().join('/') : ''}</span>
            </div>
          </div>
        </div>

        <table className="w-full border-2 border-emerald-700 mb-4 text-sm rounded-sm">
          <thead>
            <tr className="bg-emerald-700 text-white">
              <th className="border border-emerald-700 p-1 text-center w-12 text-[10px] uppercase leading-tight">Qtd</th>
              <th className="border border-emerald-700 p-1 text-center text-[10px] uppercase leading-tight">Descrição do Equipamento de Proteção Individual (EPI)</th>
              <th className="border border-emerald-700 p-1 text-center w-16 text-[10px] uppercase leading-tight">C.A.</th>
              <th className="border border-emerald-700 p-1 text-center w-16 text-[10px] uppercase leading-tight">Entrega</th>
              <th className="border border-emerald-700 p-1 text-center w-16 text-[10px] uppercase leading-tight">Devol.</th>
              <th className="border border-emerald-700 p-1 text-center w-16 text-[10px] uppercase leading-tight">Status</th>
              <th className="border border-emerald-700 p-1 text-center w-24 text-[10px] uppercase leading-tight">Assinatura</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.max(7, epiList.length) }).map((_, i) => {
              const item = epiList[i];
              return (
                <tr key={item ? item.id : `empty-${i}`} className="even:bg-emerald-50/20">
                  <td className="border border-emerald-700 p-1 text-center text-[11px] h-7 text-emerald-900 font-medium">{item?.quantidade || ''}</td>
                  <td className="border border-emerald-700 p-1 text-[11px] h-7 text-emerald-900">{item?.descricao || ''}</td>
                  <td className="border border-emerald-700 p-1 text-center text-[11px] h-7 text-emerald-900">{item?.ca || ''}</td>
                  <td className="border border-emerald-700 p-1 text-center text-[11px] h-7 text-emerald-900">{item?.dataEntrega ? item.dataEntrega.split('-').reverse().join('/') : ''}</td>
                  <td className="border border-emerald-700 p-1 text-center text-[11px] h-7 text-emerald-900">{item?.dataDevolucao ? item.dataDevolucao.split('-').reverse().join('/') : ''}</td>
                  <td className="border border-emerald-700 p-1 text-center text-[10px] h-7 text-emerald-900 font-bold uppercase">{item ? (item.status === 'em_uso' ? 'Em Uso' : item.status === 'pendente' ? 'Pendente' : 'Devolvido') : ''}</td>
                  <td className="border border-emerald-700 p-1 text-center h-7"></td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="text-[9px] leading-tight text-justify space-y-1 mb-6 mt-2">
          <h3 className="font-bold text-center text-[11px] mb-2">Declaro estar de posse e ter recebido treinamento quanto ao uso dos EPIs listados como "Em Uso".</h3>
          <p className="font-bold uppercase mb-2 text-[8px]">DECLARO PARA TODOS EFEITOS LEGAIS QUE ESTOU EM POSSE E/OU RECEBI OS EQUIPAMENTOS DE PROTEÇÃO INDIVIDUAL CONSTANTES NA LISTA ACIMA COMO "EM USO", EM PERFEITAS CONDIÇÕES DE USO, E QUE ESTOU CIENTE DAS OBRIGAÇÕES DESCRITAS NA NR 06, BAIXADA PELA PORTARIA MTB 3214/78, SUB-ITEM 6.7, A SABER:</p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold mb-1">NR 06: 6.6 Responsabilidades do trabalhador.</p>
              <p>a) usar o fornecido pela organização, observado o disposto no item 6.5.2;</p>
              <p>b) utilizar apenas para a finalidade a que se destina;</p>
              <p>c) responsabilizar-se pela limpeza, guarda e conservação;</p>
              <p>d) comunicar à organização quando extraviado, danificado ou qualquer alteração que o torne impróprio para uso; e</p>
              <p>e) cumprir as determinações da organização sobre o uso adequado.</p>
            </div>
            <div>
              <p className="font-bold uppercase text-[8px] mb-2">DECLARO AINDA QUE ESTOU CIENTE DAS DISPOSIÇÕES DO ARTIGO 158, ALÍNEA 'A', DA CLT, E DO ITEM 1.8 DA NR 01, EM ESPECIAL DAQUELA DO SUBITEM 1.8.1.</p>
              <p className="font-bold mb-1">NR 01: 1.4.2 Cabe ao trabalhador:</p>
              <p>a) cumprir as disposições legais e regulamentares sobre segurança e saúde no trabalho;</p>
              <p>b) submeter-se aos exames médicos previstos nas NR;</p>
              <p>c) colaborar com a organização na aplicação das NR; e usar o EPI fornecido.</p>
              <p>1.4.2.1 Constitui ato faltoso a recusa injustificada do empregado.</p>
            </div>
          </div>
          <p className="mt-2 font-medium">Declaro, também, que estou ciente das disposições do Art. 462 e § 1º da CLT, e autorizo o desconto salarial proporcional aos custos de reparação do dano que os EPI's aos meus cuidados venham apresentar. (CLT, Art. 462 e § 1º - em caso de dano causado pelo empregado, o desconto será lícito).</p>
        </div>

        <div className="mt-12 pt-6">
          <div className="flex justify-between items-end px-8">
            <div className="w-[40%] text-center border-t border-emerald-700 pt-1">
              <span className="font-bold uppercase text-[10px] text-emerald-900">(Assinatura do colaborador)</span>
            </div>
            <div className="w-[40%] text-center border-t border-emerald-700 pt-1">
              <span className="font-bold uppercase text-[10px] text-emerald-900">(Assinatura do responsável)</span>
            </div>
          </div>
          <div className="text-center mt-8 text-emerald-900">
            <span className="text-[11px] font-medium">_____________________________ de ___________________________________ de 20________</span>
          </div>
        </div>
      </div>

      {/* Modal Ação de EPI (Entrega / Devolução / Substituição) */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-md border border-stone-200/90 shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200/80 bg-stone-50/70 flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">
                {actionModal.type === 'entregar'
                  ? 'Registrar Entrega de EPI'
                  : actionModal.type === 'devolver'
                  ? 'Registrar Devolução de EPI'
                  : 'Substituir EPI'}
              </h3>
              <button type="button" onClick={() => setActionModal(null)} className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmActionModal} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 text-xs font-semibold text-stone-800">
                {actionModal.epi.descricao}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  {actionModal.type === 'entregar'
                    ? 'Data de Entrega *'
                    : actionModal.type === 'devolver'
                    ? 'Data de Devolução *'
                    : 'Data de Devolução do Item Antigo *'}
                </label>
                <input
                  type="date"
                  required
                  value={actionDate1}
                  onChange={e => setActionDate1(e.target.value)}
                  className="w-full h-9 px-3 text-xs bg-stone-50 border border-stone-200 rounded-lg text-stone-900"
                />
              </div>

              {actionModal.type === 'substituir' && (
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    Data de Entrega do Novo Item *
                  </label>
                  <input
                    type="date"
                    required
                    value={actionDate2}
                    onChange={e => setActionDate2(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-stone-50 border border-stone-200 rounded-lg text-stone-900"
                  />
                </div>
              )}

              {actionModal.type !== 'devolver' && (
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    {actionModal.type === 'substituir' ? 'C.A. do Novo Equipamento' : 'C.A. do Equipamento'}
                  </label>
                  <input
                    type="text"
                    value={actionCA}
                    onChange={e => setActionCA(e.target.value)}
                    placeholder="Ex: 12345"
                    className="w-full h-9 px-3 text-xs bg-stone-50 border border-stone-200 rounded-lg text-stone-900"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setActionModal(null)} className="h-9 px-3.5 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 cursor-pointer">
                  Cancelar
                </button>
                <button type="submit" className="h-9 px-4 rounded-lg bg-mx-ink hover:bg-mx-ink-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Check className="w-3.5 h-3.5" />
                  Confirmar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Adicionar EPIs da Lista */}
      {isAddEpiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden flex flex-col border border-stone-200/90 shadow-xl">
            <div className="p-5 border-b border-stone-200/80 flex items-center justify-between bg-stone-50/70">
              <div>
                <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  <Plus className="w-4 h-4 text-mx-ink" />
                  Adicionar à Lista Fixa
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">Selecione os EPIs necessários para este colaborador.</p>
              </div>
              <button type="button" onClick={() => setIsAddEpiModalOpen(false)} className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto max-h-[60vh]">
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-semibold text-stone-700 tabular-nums">{selectedCatalogIds.size} selecionados</span>
                <button type="button" onClick={selectAllCatalog} className="text-xs font-semibold text-mx-ink hover:underline cursor-pointer">
                  {selectedCatalogIds.size === catalogItems.length ? 'Desmarcar Todos' : 'Selecionar Todos'}
                </button>
              </div>
              <div className="space-y-2">
                {catalogItems.map(item => (
                  <label key={item.id} className="flex items-center gap-3 p-3 rounded-lg border border-stone-200 hover:bg-stone-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCatalogIds.has(item.id)}
                      onChange={() => toggleCatalogSelection(item.id)}
                      className="w-4 h-4 text-mx-ink rounded border-stone-300"
                    />
                    <div>
                      <div className="text-xs font-semibold text-stone-900">{item.nome}</div>
                      {item.caPadrao && <div className="text-[11px] text-stone-500">C.A. Padrão: {item.caPadrao}</div>}
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-4 border-t border-stone-200/80 bg-stone-50/70 flex justify-end gap-2">
              <button type="button" onClick={() => setIsAddEpiModalOpen(false)} className="h-9 px-4 bg-white border border-stone-200 text-stone-700 font-semibold rounded-lg text-xs cursor-pointer">
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAddSelectedEpis}
                disabled={selectedCatalogIds.size === 0}
                className="h-9 px-4 bg-mx-ink text-white font-semibold rounded-lg hover:bg-mx-ink-700 disabled:opacity-50 text-xs cursor-pointer"
              >
                Adicionar Selecionados
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Gerenciar Catálogo EPI */}
      {isCatalogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92dvh] overflow-hidden flex flex-col border border-stone-200/90 shadow-xl">
            <div className="p-4 sm:p-5 border-b border-stone-200/80 flex items-center justify-between bg-stone-50/70 shrink-0">
              <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <Settings className="w-4 h-4 text-mx-ink" />
                Catálogo Geral de EPIs
              </h2>
              <button type="button" onClick={() => setIsCatalogModalOpen(false)} className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-5">
              <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-4">
                <h3 className="text-xs font-bold text-stone-800 mb-3">Adicionar Novo EPI ao Catálogo</h3>
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">Nome / Descrição</label>
                    <input
                      type="text"
                      value={newCatalogName}
                      onChange={e => setNewCatalogName(e.target.value)}
                      placeholder="Ex: Luva de Raspa"
                      className="w-full h-9 px-3 bg-white border border-stone-200 rounded-lg text-xs"
                    />
                  </div>
                  <div className="w-full sm:w-40">
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">C.A. Padrão</label>
                    <input
                      type="text"
                      value={newCatalogCA}
                      onChange={e => setNewCatalogCA(e.target.value)}
                      placeholder="Ex: 12345"
                      className="w-full h-9 px-3 bg-white border border-stone-200 rounded-lg text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCatalogItem}
                    disabled={!newCatalogName}
                    className="h-9 px-4 bg-mx-ink text-white text-xs font-semibold rounded-lg hover:bg-mx-ink-700 disabled:opacity-50 cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold text-stone-800 mb-2">EPIs Cadastrados ({catalogItems.length})</h3>
                {catalogItems.length === 0 ? (
                  <p className="text-xs text-stone-500 text-center py-4 bg-stone-50 rounded-lg">Nenhum EPI cadastrado.</p>
                ) : (
                  <div className="border border-stone-200/80 rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-stone-50 text-stone-500 text-[11px] uppercase border-b border-stone-200/80">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Nome / Descrição</th>
                          <th className="px-4 py-2.5 font-semibold">C.A. Padrão</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {catalogItems.map(item => (
                          <tr key={item.id} className="hover:bg-stone-50/70">
                            <td className="px-4 py-2.5 font-semibold text-stone-900">{item.nome}</td>
                            <td className="px-4 py-2.5 text-stone-600 tabular-nums">{item.caPadrao || '—'}</td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteCatalogItem(item.id)}
                                className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                title="Remover"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-stone-200/80 bg-stone-50/70 text-right">
              <button type="button" onClick={() => setIsCatalogModalOpen(false)} className="h-9 px-4 bg-white border border-stone-200 text-stone-700 font-semibold rounded-lg text-xs cursor-pointer">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Histórico de Trocas */}
      {epiWithHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden flex flex-col border border-stone-200/90 shadow-xl">
            <div className="p-5 border-b border-stone-200/80 flex items-center justify-between bg-stone-50/70">
              <div>
                <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-mx-ink" />
                  Histórico de Trocas
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">{epiWithHistory.descricao}</p>
              </div>
              <button type="button" onClick={() => setEpiWithHistory(null)} className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto max-h-[60vh] space-y-3">
              {epiWithHistory.historicoTrocas?.map((troca, index) => (
                <div key={index} className="bg-stone-50 p-3.5 rounded-xl border border-stone-200/80 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-stone-900">Troca #{index + 1} · C.A. {troca.ca || 'N/A'}</div>
                    <div className="text-[11px] text-stone-600 mt-0.5 tabular-nums">
                      Entregue: {formatDateBR(troca.dataEntrega)} · Devolvido: {formatDateBR(troca.dataDevolucao)}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-stone-200/80 bg-stone-50/70 text-right">
              <button type="button" onClick={() => setEpiWithHistory(null)} className="h-9 px-4 bg-white border border-stone-200 text-stone-700 font-semibold rounded-lg text-xs cursor-pointer">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
