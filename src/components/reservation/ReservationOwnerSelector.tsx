import React, { useMemo, useState } from 'react';
import { Check, Search, Users, AlertTriangle, X, Anchor } from 'lucide-react';
import { Cliente } from '../../types';
import { isInternalMexicano, MEXICANO_INTERNAL_DISPLAY_NAME } from '../../utils/constants';
import { Badge, Input } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ReservationOwnerSelectorProps {
  boatSelected: boolean;
  owners: Cliente[];
  selectedClientId: string;
  onSelectClient: (clientId: string) => void;
  activeCountsByClientId: Record<string, number>;
  maxActiveBookings: number;
  blockedByClientId?: Record<string, boolean>;
  commercialStockCount?: number;
}

function normalizeSearch(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getFirstTwoNames(fullName: string): string {
  if (!fullName) return '';
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 2) return fullName;
  return `${parts[0]} ${parts[1]}`;
}

export default function ReservationOwnerSelector({
  boatSelected,
  owners,
  selectedClientId,
  onSelectClient,
  activeCountsByClientId,
  maxActiveBookings,
  blockedByClientId = {},
  commercialStockCount,
}: ReservationOwnerSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredOwners = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    if (!q) return owners;
    return owners.filter((o) => {
      return (
        normalizeSearch(o.nome).includes(q) ||
        normalizeSearch(o.cota || '').includes(q) ||
        normalizeSearch(o.telefone || '').includes(q)
      );
    });
  }, [owners, searchQuery]);

  if (!boatSelected) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-center text-xs text-muted-foreground flex flex-col items-center gap-1.5">
        <Users className="size-5 opacity-60" />
        <span>Selecione uma embarcação acima para escolher o cotista.</span>
      </div>
    );
  }

  if (owners.length === 0) {
    return (
      <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-4 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
        <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
        <span>
          Esta embarcação não possui cotistas cadastrados. Cadastre-os na aba de Clientes.
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {owners.length > 6 && (
        <div className="relative">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar cotista por nome, cota ou telefone..."
            className="h-11 pl-9 pr-9 text-sm rounded-xl touch-manipulation"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer touch-manipulation"
              aria-label="Limpar busca"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      {filteredOwners.length === 0 ? (
        <div className="rounded-xl border border-border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
          Nenhum cotista encontrado para "{searchQuery}".
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[248px] overflow-y-auto subtle-scrollbar pr-0.5">
          {filteredOwners.map((owner) => {
            const isMex = isInternalMexicano(owner.id) || isInternalMexicano(owner.nome);
            const isInactive = owner.status === 'inativo';
            const isSelected = owner.id === selectedClientId;
            const isInadimplente =
              owner.statusFinanceiro === 'inadimplente' || Boolean(blockedByClientId[owner.id]);
            const activeCount = activeCountsByClientId[owner.id] || 0;
            const reachedLimit = !isMex && activeCount >= maxActiveBookings;

            return (
              <button
                key={owner.id}
                type="button"
                disabled={isInactive}
                onClick={() => onSelectClient(owner.id)}
                title={owner.nome}
                className={cn(
                  'min-h-[56px] p-3 rounded-xl border text-left touch-manipulation transition-all flex items-start justify-between gap-2',
                  isInactive
                    ? 'bg-muted/40 border-border/60 opacity-55 cursor-not-allowed'
                    : isSelected
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/20 cursor-pointer shadow-2xs'
                      : isMex
                        ? 'bg-amber-500/5 border-amber-500/30 hover:bg-amber-500/10 cursor-pointer'
                        : 'bg-card border-border hover:border-primary/40 hover:bg-muted/40 cursor-pointer'
                )}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isMex && (
                      <Anchor className="size-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                    )}
                    <span className="text-xs sm:text-[13px] font-bold text-foreground truncate">
                      {isMex ? MEXICANO_INTERNAL_DISPLAY_NAME : getFirstTwoNames(owner.nome)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {isMex ? (
                      <Badge variant="warning" className="text-[10px] py-0 px-1.5">
                        COMERCIAL {commercialStockCount ? `• ${commercialStockCount} disp.` : ''}
                      </Badge>
                    ) : (
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {owner.cota ? `Cota ${owner.cota}` : 'Sem cota'}
                      </span>
                    )}

                    {!isMex && (
                      <Badge
                        variant={reachedLimit ? 'warning' : 'success'}
                        className="text-[10px] py-0 px-1.5 tabular-nums"
                      >
                        {activeCount}/{maxActiveBookings}
                      </Badge>
                    )}

                    {isInactive && (
                      <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                        Inativo
                      </Badge>
                    )}

                    {!isInactive && isInadimplente && (
                      <Badge variant="destructive" className="text-[10px] py-0 px-1.5">
                        {blockedByClientId[owner.id] ? 'Bloqueado' : 'Inadimplente'}
                      </Badge>
                    )}
                  </div>
                </div>

                {isSelected && (
                  <span className="size-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="size-3.5" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
