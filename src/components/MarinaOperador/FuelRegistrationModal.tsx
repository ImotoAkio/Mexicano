import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Droplets,
  Clock,
  CheckCircle2,
  Banknote,
  QrCode,
  CreditCard,
  Building2,
  Paperclip,
  FileCheck,
  Trash2,
  Loader2,
  Wrench
} from 'lucide-react';
import { uploadPhotoToStorage } from '../../utils/checklistStorage';
import { getBoatCode } from '../../utils/boatUtils';
import { getFuelPrice, isPartnerFuelEntity, type PartnerFuelPrices, type PartnerFuelType } from '../../utils/constants';

export interface FuelRegistrationData {
  liters: number;
  statusCobranca: 'sem_cobranca' | 'pago' | 'pendente' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos';
  paymentType: 'pix' | 'cartao_credito' | 'cartao_debito' | 'dinheiro' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos' | 'sem_cobranca' | null;
  comprovanteUrl: string | null;
  observacao?: string;
  precoPorLitro?: number;
}

interface FuelRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  reservaTarget: any;
  embarcacaoTarget: any;
  onConfirm: (data: FuelRegistrationData) => Promise<void>;
  standaloneMode?: 'embarcacao' | 'avulso' | 'passeios_vale' | 'pecas_servicos';
  avulsoNome?: string;
  standaloneClient?: any;
  partnerPrices?: PartnerFuelPrices;
}

export const FuelRegistrationModal: React.FC<FuelRegistrationModalProps> = ({
  isOpen,
  onClose,
  reservaTarget,
  embarcacaoTarget,
  onConfirm,
  standaloneMode,
  avulsoNome,
  standaloneClient,
  partnerPrices
}) => {
  const [liters, setLiters] = useState<string>('');
  const [statusCobranca, setStatusCobranca] = useState<'sem_cobranca' | 'pago' | 'pendente' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos'>('sem_cobranca');
  const [paymentType, setPaymentType] = useState<'pix' | 'cartao_credito' | 'cartao_debito' | 'dinheiro' | 'faturado' | 'fatura_passeios_vale' | 'fatura_mexicano' | 'fatura_pecas_servicos' | 'sem_cobranca' | null>(null);
  const [comprovanteUrl, setComprovanteUrl] = useState<string | null>(null);
  const [observacao, setObservacao] = useState<string>('');

  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const detectedPartner: PartnerFuelType | null =
    standaloneMode === 'passeios_vale'
      ? 'passeios_vale'
      : standaloneMode === 'pecas_servicos'
        ? 'pecas_servicos'
        : isPartnerFuelEntity({
            clienteId: standaloneClient?.id || reservaTarget?.clienteId,
            embarcacaoId: embarcacaoTarget?.id || reservaTarget?.embarcacaoId,
            origem: reservaTarget?.origem,
            metodoPagamento: reservaTarget?.abastecimentoFormaPagamento,
          });

  useEffect(() => {
    if (isOpen) {
      if (reservaTarget && reservaTarget.abastecimentoLitros) {
        setLiters((reservaTarget.abastecimentoLitros).toString());
        setObservacao(String(reservaTarget.abastecimentoObservacao || ''));
        const pm = String(reservaTarget.abastecimentoFormaPagamento || '').toLowerCase();
        if (pm === 'fatura_passeios_vale') {
          setStatusCobranca('fatura_passeios_vale');
          setPaymentType('fatura_passeios_vale');
        } else if (pm === 'fatura_mexicano') {
          setStatusCobranca('fatura_mexicano');
          setPaymentType('fatura_mexicano');
        } else if (pm === 'fatura_pecas_servicos') {
          setStatusCobranca('fatura_pecas_servicos');
          setPaymentType('fatura_pecas_servicos');
        } else if (reservaTarget.abastecimentoStatusCobranca === 'pago') {
          setStatusCobranca('pago');
          setPaymentType((reservaTarget.abastecimentoFormaPagamento || 'pix') as any);
        } else if (pm === 'faturado') {
          setStatusCobranca('pendente');
          setPaymentType('faturado');
        } else if (detectedPartner === 'passeios_vale') {
          setStatusCobranca('fatura_passeios_vale');
          setPaymentType('fatura_passeios_vale');
        } else if (detectedPartner === 'mexicano') {
          setStatusCobranca('fatura_mexicano');
          setPaymentType('fatura_mexicano');
        } else if (detectedPartner === 'pecas_servicos') {
          setStatusCobranca('fatura_pecas_servicos');
          setPaymentType('fatura_pecas_servicos');
        } else {
          setStatusCobranca('sem_cobranca');
          setPaymentType(null);
        }
        setComprovanteUrl(reservaTarget.abastecimentoComprovanteUrl || null);
      } else {
        setLiters('');
        setObservacao('');
        if (standaloneMode === 'avulso') {
          setStatusCobranca('pago');
          setPaymentType('pix');
        } else if (detectedPartner === 'passeios_vale') {
          setStatusCobranca('fatura_passeios_vale');
          setPaymentType('fatura_passeios_vale');
        } else if (detectedPartner === 'mexicano') {
          setStatusCobranca('fatura_mexicano');
          setPaymentType('fatura_mexicano');
        } else if (detectedPartner === 'pecas_servicos') {
          setStatusCobranca('fatura_pecas_servicos');
          setPaymentType('fatura_pecas_servicos');
        } else {
          setStatusCobranca('sem_cobranca');
          setPaymentType(null);
        }
        setComprovanteUrl(null);
      }
    }
  }, [isOpen, reservaTarget, standaloneMode, detectedPartner]);

  if (!isOpen) return null;

  const embarcacao = embarcacaoTarget || reservaTarget?.embarcacao;
  const cliente = standaloneClient || reservaTarget?.cliente || (embarcacaoTarget as any)?.cliente;

  const effectiveUnitPrice = getFuelPrice(paymentType === 'sem_cobranca' ? 'pix' : (paymentType || 'pix'), partnerPrices);
  const totalValue = Number(liters || 0) * effectiveUnitPrice;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploading(true);
      const url = await uploadPhotoToStorage(file);
      setComprovanteUrl(url);
    } catch (error) {
      console.error('Error uploading receipt:', error);
      alert('Falha ao enviar comprovante.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (Number(liters) > 0 && statusCobranca === 'pago' && !paymentType) {
      alert('Selecione uma forma de pagamento para cobrança imediata.');
      return;
    }

    try {
      setIsSubmitting(true);
      await onConfirm({
        liters: Number(liters || 0),
        statusCobranca,
        paymentType,
        comprovanteUrl,
        observacao: observacao.trim(),
        precoPorLitro: effectiveUnitPrice,
      });
      onClose();
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Erro ao registrar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl w-full max-w-md overflow-hidden shadow-2xl mt-auto sm:my-auto flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5 uppercase tracking-wider">
              <Droplets className="w-4 h-4 text-cyan-500" />
              <span>Painel de Combustível</span>
            </h3>
            <p className="text-[11px] text-slate-500 font-bold mt-0.5">
              {standaloneMode === 'avulso' ? (
                <>Avulso • {avulsoNome || 'Não Identificado'}</>
              ) : standaloneMode === 'pecas_servicos' ? (
                <>{embarcacao ? getBoatCode(embarcacao) : 'Oficina / Geral'} • Peças e Serviços</>
              ) : (
                <>{embarcacao ? getBoatCode(embarcacao) : (reservaTarget?.barcoNome || 'Embarcação')} • {cliente?.nome || reservaTarget?.clienteNome || 'Cliente'}</>
              )}
            </p>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 bg-slate-100/50 hover:bg-slate-200 rounded-xl cursor-pointer transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 flex-1 overflow-y-auto space-y-6">

          {/* Litros Input Zone */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-widest block">Litros Fornecidos *</label>

            <input
              type="text"
              inputMode="decimal"
              placeholder="0 (Deixe em branco para não abastecer)"
              value={liters}
              onChange={(e) => {
                const val = e.target.value.replace(',', '.');
                if (/^\d*\.?\d*$/.test(val)) {
                  setLiters(val);
                }
              }}
              className="w-full bg-slate-50 border-2 border-slate-200 rounded-2xl px-5 py-4 text-2xl text-center font-black text-slate-800 focus:outline-none focus:border-cyan-500 focus:bg-white transition-all shadow-sm font-mono placeholder:text-slate-300 placeholder:text-sm"
            />

            <div className="grid grid-cols-4 gap-2">
              {[20, 50, 100, 200].map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLiters(val.toString())}
                  className="py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-black border border-slate-200 transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  +{val}L
                </button>
              ))}
            </div>
          </div>

          {Number(liters) > 0 && (
            <div className="animate-in slide-in-from-top-4 space-y-6">

              {/* Payment Status Segmented Control (Only for boats, avulso is always paid immediately) */}
              {standaloneMode !== 'avulso' && detectedPartner ? (
                <div className={`rounded-xl p-4 border flex items-start gap-3 animate-in fade-in ${
                  detectedPartner === 'passeios_vale'
                    ? 'bg-teal-50 border-teal-200 text-teal-950'
                    : detectedPartner === 'pecas_servicos'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-950'
                }`}>
                  <div className={`p-2 rounded-lg shrink-0 ${
                    detectedPartner === 'passeios_vale'
                      ? 'bg-teal-100 text-teal-700'
                      : detectedPartner === 'pecas_servicos'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-rose-100 text-rose-700'
                  }`}>
                    {detectedPartner === 'pecas_servicos' ? <Wrench className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm">
                      {detectedPartner === 'passeios_vale'
                        ? 'Fatura Passeios do Vale'
                        : detectedPartner === 'pecas_servicos'
                          ? 'Fatura Peças e Serviços'
                          : 'Fatura El Mexicano'}
                    </h4>
                    <p className="text-xs mt-1 font-medium leading-relaxed">
                      Não cobrado no ato. O abastecimento de <strong>{liters}L</strong> (<strong>R$ {effectiveUnitPrice.toFixed(2)}/L = R$ {totalValue.toFixed(2).replace('.', ',')}</strong>) será lançado em aberto para envio de fatura consolidada.
                    </p>
                  </div>
                </div>
              ) : standaloneMode !== 'avulso' && (
                <div className="space-y-2.5 border-t border-slate-100 pt-5">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-widest block">Condição de Cobrança</label>
                  <div className="space-y-2 p-1.5 bg-slate-100 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => { setStatusCobranca('sem_cobranca'); setPaymentType(null); }}
                      className={`w-full py-3 px-3 rounded-lg text-xs tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 font-black ${
                        statusCobranca === 'sem_cobranca'
                          ? 'bg-amber-600 text-white shadow-md'
                          : 'bg-white/70 text-slate-600 hover:text-slate-900 border border-slate-200/60'
                      }`}
                    >
                      <Clock className={`w-4 h-4 ${statusCobranca === 'sem_cobranca' ? 'text-amber-100' : 'text-amber-600'}`} />
                      <span>APENAS REGISTRAR (SEM COBRANÇA NA HORA)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setStatusCobranca('fatura_pecas_servicos'); setPaymentType('fatura_pecas_servicos'); }}
                      className={`w-full py-2.5 px-3 rounded-lg text-xs tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 font-black ${
                        statusCobranca === 'fatura_pecas_servicos'
                          ? 'bg-amber-600 text-white shadow-md'
                          : 'bg-white/70 text-amber-800 hover:bg-amber-50 border border-amber-200/80'
                      }`}
                    >
                      <Wrench className={`w-4 h-4 ${statusCobranca === 'fatura_pecas_servicos' ? 'text-amber-100' : 'text-amber-600'}`} />
                      <span>PEÇAS E SERVIÇOS (FATURA)</span>
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => { setStatusCobranca('pendente'); setPaymentType('faturado'); }}
                        className={`py-2.5 px-3 rounded-lg text-xs tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 font-black ${
                          statusCobranca === 'pendente'
                            ? 'bg-purple-900 text-white shadow-md'
                            : 'text-slate-500 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        <Building2 className={`w-4 h-4 ${statusCobranca === 'pendente' ? 'text-purple-300' : 'text-purple-600'}`} />
                        <span>ADMINISTRADORA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setStatusCobranca('pago'); if (paymentType === 'faturado' || paymentType === 'sem_cobranca' || !paymentType) setPaymentType('pix'); }}
                        className={`py-2.5 px-3 rounded-lg text-xs tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 font-black ${
                          statusCobranca === 'pago'
                            ? 'bg-cyan-600 text-white shadow-md'
                            : 'text-slate-500 hover:text-cyan-700 border border-transparent'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>PAGO NO ATO</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Sem Cobrança Mode */}
              {statusCobranca === 'sem_cobranca' && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 animate-in fade-in">
                  <div className="p-2 rounded-lg bg-amber-100 text-amber-700 shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-amber-950 text-sm">Apenas Registro (Sem Cobrança na Hora)</h4>
                    <p className="text-xs text-amber-900 mt-1 font-medium leading-relaxed">
                      Apenas a quantidade de <strong>{liters}L</strong> será registrada na saída/chegada e descontada do estoque. Este abastecimento irá para conferência e cobrança do <strong>Gerente da Marina</strong>.
                    </p>
                  </div>
                </div>
              )}

              {/* Pendente Mode */}
              {statusCobranca === 'pendente' && (
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-purple-100 text-purple-700 shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-purple-900 text-sm">Lançamento na Administradora (Pendente)</h4>
                    <p className="text-xs text-purple-800 mt-1 font-medium leading-relaxed">
                      O abastecimento de <strong>{liters}L</strong> será faturado a <strong>R$ {getFuelPrice('faturado').toFixed(2)}/L</strong> na Administradora e gerará um registro financeiro pendente com validade no dia de hoje.
                    </p>
                  </div>
                </div>
              )}

              {/* Cobrado Mode */}
              {statusCobranca === 'pago' && (
                <div className="space-y-4 animate-in fade-in">

                  {/* Payment Type Grid */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-widest block">Forma de Recebimento</label>
                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        { id: 'dinheiro', label: 'Dinheiro (Caixa)', icon: Banknote },
                        { id: 'pix', label: 'PIX (Digital)', icon: QrCode },
                        { id: 'cartao_credito', label: 'C. Crédito', icon: CreditCard },
                        { id: 'cartao_debito', label: 'C. Débito', icon: CreditCard },
                      ].map((item) => {
                        const IconComponent = item.icon;
                        const isSelected = paymentType === item.id;
                        const itemPrice = getFuelPrice(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPaymentType(item.id as any)}
                            className={`p-3 rounded-xl border text-left flex flex-col gap-2 transition-all cursor-pointer shadow-sm active:scale-95 ${
                              isSelected
                                ? 'bg-cyan-50 border-cyan-500 ring-2 ring-cyan-500/20 text-cyan-950 font-black'
                                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600 font-bold'
                            }`}
                          >
                            <div className={`p-1.5 rounded-lg w-fit ${isSelected ? 'bg-cyan-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
                              <IconComponent className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-[11px] block">{item.label}</span>
                              <span className={`text-[10px] block mt-0.5 ${isSelected ? 'text-cyan-700 font-bold' : 'text-slate-400 font-semibold'}`}>Base: R$ {itemPrice.toFixed(2)}/L</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Summary Totals */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between shadow-lg">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Total (Imediato)</span>
                      <span className="text-xs text-slate-500 font-medium">
                        {Number(liters)}L × R$ {getFuelPrice(paymentType || 'pix').toFixed(2)}
                      </span>
                    </div>
                    <span className="font-black font-mono text-xl text-white">
                      R$ {totalValue.toFixed(2).replace('.', ',')}
                    </span>
                  </div>

                  {/* Receipt Upload */}
                  <div className="pt-2">
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                    />

                    {!comprovanteUrl ? (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full py-3.5 border-2 border-dashed border-slate-300 hover:border-slate-400 bg-slate-50 hover:bg-slate-100 rounded-xl flex items-center justify-center gap-2 text-slate-600 transition-all font-bold text-xs uppercase tracking-wider"
                      >
                        {isUploading ? (
                          <>
                            <Loader2 className="w-4 h-4 text-cyan-600 animate-spin" />
                            <span className="text-cyan-700">Enviando Comprovante...</span>
                          </>
                        ) : (
                          <>
                            <Paperclip className="w-4 h-4 text-slate-400" />
                            <span>Anexar Comprovante (Opcional)</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                        <div className="flex items-center gap-2 text-emerald-800">
                          <FileCheck className="w-5 h-5 text-emerald-600" />
                          <span className="text-xs font-bold uppercase">Comprovante Anexado</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setComprovanteUrl(null)}
                          className="p-1.5 text-red-600 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* Campo de Observação */}
              <div className="space-y-1.5 border-t border-slate-100 pt-4">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-widest block">Observação (Opcional)</label>
                <textarea
                  rows={2}
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  placeholder="Ex: Após passeio Ilha do Rodeadouro, tanque completo..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 focus:bg-white resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Fixed Footer Action */}
        <div className="p-4 bg-white border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || isUploading || Number(liters) < 0}
            className={`w-full py-4 text-white rounded-xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
              Number(liters) > 0 && statusCobranca === 'sem_cobranca'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-cyan-600 hover:bg-cyan-700'
            }`}
          >
            {isSubmitting ? (
               <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              Number(liters) > 0 ? (
                <span>
                  {statusCobranca === 'sem_cobranca'
                    ? 'Registrar sem Cobrança'
                    : statusCobranca === 'fatura_passeios_vale'
                      ? 'Lançar Fatura Passeios'
                      : statusCobranca === 'fatura_mexicano'
                        ? 'Lançar Fatura Mexicano'
                        : statusCobranca === 'fatura_pecas_servicos'
                          ? 'Lançar Fatura Peças'
                          : 'Confirmar Inclusão'}
                </span>
              ) : (
                <span>Concluir sem Abastecer</span>
              )
            )}
          </button>
        </div>

      </div>
    </div>
  );
};
