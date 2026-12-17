import React, { useState } from 'react';
import {
  Compass, MapPin, Printer, Download, Package, Edit3, Trash2
} from 'lucide-react';
import { generateAvisoSaidaPDF } from '../utils/pdfGenerator';
import { getBoatCode } from '../utils/boatUtils';
import { analyzeReservaAcessorios } from '../utils/acessoriosUtils';
import logoMarinaSrc from '../../logos/logo_marina.svg';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Badge,
  toast,
} from '@/components/ui';

interface PlanoNavegacaoModalProps {
  isOpen: boolean;
  onClose: () => void;
  reservation: any;
  boat?: any;
  client?: any;
  bannerText?: string;
  logoUrl?: string;
  onEdit?: (reservation: any) => void;
  onDelete?: (reservation: any) => void;
}

export default function PlanoNavegacaoModal({
  isOpen,
  onClose,
  reservation,
  boat,
  client,
  bannerText,
  logoUrl,
  onEdit,
  onDelete
}: PlanoNavegacaoModalProps) {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  if (!isOpen || !reservation) return null;

  const boatName = boat?.nome || reservation.modeloAvulso || reservation.barcoNome || reservation.embarcacaoNome || 'Embarcação';
  const boatCode = boat ? getBoatCode(boat) : (reservation.modeloAvulso || reservation.barcoNome || reservation.embarcacaoNome || 'Embarcação');
  const rawTipo = (boat?.tipo || reservation.tipoAvulso || reservation.embarcacaoTipo || '').toLowerCase();
  const boatType = rawTipo === 'jet' ? 'Jetski' : rawTipo === 'catamara' ? 'Catamarã' : 'Lancha';
  const isPasseiosVale = reservation.origem === 'passeios_vale';
  const boatVaga = boat?.vaga || reservation.embarcacaoVaga;
  const maxCap = boat?.capacidadePassageiros || (boatType === 'Jetski' ? 3 : null);

  const clientName = client?.nome || reservation.nomeAvulso || reservation.clienteNome || 'Cliente';
  const clientPhone = client?.telefone || reservation.telefoneAvulso || reservation.clienteTelefone;

  const isConfirmed = reservation.status === 'confirmado' || reservation.statusMarina === 'confirmada' || !!reservation.destino;

  let formattedDate = reservation.data || '';
  if (formattedDate.includes('-')) {
    const parts = formattedDate.split('-');
    if (parts.length === 3) {
      formattedDate = `${parts[2]} / ${parts[1]} / ${parts[0]}`;
    }
  }

  const effectiveObs =
    reservation.observações ||
    reservation.observacoes ||
    reservation.observacoesDescida ||
    '';

  const acInfo = analyzeReservaAcessorios(reservation, client, boat);
  const showAcessoriosSection =
    acInfo.status === 'com_acessorios' || acInfo.status === 'sem_acessorios_confirmado';

  const handlePrintPDF = async (action: 'print' | 'download') => {
    setIsGeneratingPdf(true);
    try {
      const savedLogo = localStorage.getItem('avisos_saida_customLogo');
      const savedLogoOption = localStorage.getItem('avisos_saida_logoOption');
      let effectiveLogo: string | undefined = logoUrl;
      if (!effectiveLogo) {
        if (savedLogoOption === 'empty') {
          effectiveLogo = 'empty';
        } else if (savedLogoOption === 'custom' && savedLogo) {
          effectiveLogo = savedLogo;
        } else {
          effectiveLogo = logoMarinaSrc;
        }
      }

      const effectiveBanner = bannerText || localStorage.getItem('avisos_saida_bannerText') || 'MARINA CLUB VELHO CHICO';

      await generateAvisoSaidaPDF({
        data: formattedDate || ' ',
        nome: clientName || ' ',
        tipo: boatType,
        nomeEmbarcacao: boatCode || ' ',
        pessoasABordo: String(reservation.pessoasABordo || '02'),
        destino: reservation.destino || 'Não informado',
        previsaoSaida: reservation.previsaoSaida || (reservation.periodo === 'tarde' ? '13:00' : '09:00'),
        previsaoChegada: reservation.previsaoChegada || (reservation.periodo === 'manha' ? '13:00' : '17:00'),
        observacao: effectiveObs || 'Nenhuma'
      }, {
        autoPrint: action === 'print',
        download: action === 'download',
        logoUrl: effectiveLogo,
        bannerText: effectiveBanner
      });
    } catch (err) {
      console.error('Erro ao gerar PDF do Plano de Navegação:', err);
      toast.error('Erro ao gerar documento do Plano de Navegação.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <Dialog
      open={isOpen && Boolean(reservation)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border flex flex-row items-center justify-between gap-3 shrink-0 pr-12">
          <div className="flex items-center gap-2.5 min-w-0">
            <Compass className="w-5 h-5 text-[#B69D74] shrink-0" />
            <div className="min-w-0">
              <DialogTitle className="text-base flex items-center gap-2 flex-wrap">
                <span>Plano de Navegação</span>
                {isPasseiosVale && (
                  <Badge variant="info" className="text-[10px]">
                    Passeios do Vale
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription className="text-[11px]">
                NORMAM-211 / DPC • ANEXO 4-A
              </DialogDescription>
            </div>
          </div>

          <Badge variant={isConfirmed ? 'success' : 'warning'} className="gap-1.5 shrink-0">
            <span className={`w-1.5 h-1.5 rounded-full ${isConfirmed ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {isConfirmed ? 'Confirmado' : 'Aguardando'}
          </Badge>
        </DialogHeader>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 text-foreground text-xs flex-1 min-h-0 subtle-scrollbar">
          {/* Key Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 px-4 bg-muted/50 rounded-xl border border-border">
            <div>
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-0.5">
                Saída Prevista
              </span>
              <span className="font-mono text-sm font-bold text-foreground">
                {reservation.previsaoSaida || '09:00'}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-0.5">
                Retorno Previsto
              </span>
              <span className="font-mono text-sm font-bold text-foreground">
                {reservation.previsaoChegada || '17:00'}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-0.5">
                A Bordo
              </span>
              <span className="text-sm font-bold text-foreground">
                {reservation.pessoasABordo || '2'} <span className="text-xs font-normal text-muted-foreground">pess.</span>
              </span>
            </div>

            <div>
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-0.5">
                Data
              </span>
              <span className="text-xs font-medium text-foreground">
                {formattedDate || 'Hoje'}
              </span>
            </div>
          </div>

          {/* Destino Principal */}
          <div>
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
              Destino Pretendido
            </span>
            <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
              <span>{reservation.destino || 'Não informado previamente pelo cliente'}</span>
            </p>
          </div>

          <div className="h-px bg-border" />

          {/* Embarcação e Cliente */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                Embarcação
              </span>
              <p className="text-sm font-bold text-foreground">
                {boatName}
              </p>
              <p className="text-xs text-muted-foreground">
                {boatCode !== boatName ? `${boatCode} • ` : ''}
                {boatType}
                {boatVaga ? ` • Vaga ${boatVaga}` : isPasseiosVale ? ' • Sempre na Água' : ''}
                {maxCap ? ` • Capacidade: ${maxCap}` : ''}
              </p>
              {reservation.marinheiroPiloto && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Marinheiro: {reservation.marinheiroPiloto}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                Comandante / Cliente
              </span>
              <p className="text-sm font-bold text-foreground">
                {clientName}
              </p>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{clientPhone || 'Telefone não informado'}</span>
                {clientPhone && (
                  <a
                    href={`https://wa.me/55${clientPhone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#B69D74] hover:underline font-medium"
                  >
                    WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="h-px bg-border" />

          {/* Combustível e Acessórios */}
          <div className={`grid grid-cols-1 ${showAcessoriosSection ? 'sm:grid-cols-2' : ''} gap-4`}>
            <div>
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
                Combustível
              </span>
              <p className="text-xs font-medium text-foreground">
                {reservation.combustivelInicial === 'tanque_cheio'
                  ? 'Completar Tanque Cheio'
                  : reservation.litrosAbastecerPrevio
                    ? `Abastecer ${reservation.litrosAbastecerPrevio} Litros`
                    : 'Nível Atual'}
              </p>
            </div>

            {showAcessoriosSection && (
              <div>
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
                  Acessórios do Passeio
                </span>
                {acInfo.status === 'com_acessorios' ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {acInfo.items.map((item) => (
                      <Badge key={item.key} variant="warning" className="gap-1">
                        <Package className="w-3 h-3" />
                        <span>{item.label}</span>
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 shrink-0" />
                    <span>Cliente optou por não levar acessórios</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {effectiveObs && (
            <div className="pt-3 border-t border-border">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
                Observações
              </span>
              <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                {effectiveObs}
              </p>
            </div>
          )}

          {(reservation.horaDescida || reservation.horaSaida || reservation.horaChegada || reservation.horaSubida) && (
            <div className="pt-3 border-t border-border">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1.5">
                Registros do Píer
              </span>
              <div className="flex items-center gap-4 text-xs font-mono text-muted-foreground flex-wrap">
                {reservation.horaDescida && <span>Descida: <b className="text-foreground">{reservation.horaDescida}</b></span>}
                {reservation.horaSaida && <span>• Saída: <b className="text-foreground">{reservation.horaSaida}</b></span>}
                {reservation.horaChegada && <span>• Chegada: <b className="text-foreground">{reservation.horaChegada}</b></span>}
                {reservation.horaSubida && <span>• Subida: <b className="text-foreground">{reservation.horaSubida}</b></span>}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 bg-muted/40 border-t border-border flex flex-row flex-wrap items-center sm:justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {onDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onDelete(reservation)}
                className="text-muted-foreground hover:text-destructive"
                title="Cancelar ou excluir da fila"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir</span>
              </Button>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                Marinha do Brasil • Formulário Oficial
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onEdit(reservation)}
              >
                <Edit3 className="w-3.5 h-3.5 text-[#B69D74]" />
                <span>Editar Plano</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handlePrintPDF('download')}
              disabled={isGeneratingPdf}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => handlePrintPDF('print')}
              disabled={isGeneratingPdf}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir NORMAM</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
