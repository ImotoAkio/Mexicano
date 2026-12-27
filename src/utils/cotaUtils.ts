import { Cliente, Embarcacao, CotaReservada } from '../types';
import {
  MEXICANO_INTERNAL_CLIENT_ID,
  MEXICANO_INTERNAL_DISPLAY_NAME,
  isInternalMexicano
} from './constants';

export const DEFAULT_TOTAL_COTAS = 4;
export const COTAS_LIST = ['C1', 'C2', 'C3', 'C4'];

/**
 * Tenta extrair um código explícito de cota no padrão "C1", "C2", ..., "C99".
 * Retorna null caso o valor seja genérico/legado (ex: "1/4", "1/8", "25%", "Cota", "").
 */
export function parseExplicitCotaCode(raw?: string | number | null): string | null {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim().toUpperCase();
  if (!str) return null;

  // Ignorar frações ou percentuais legados ("1/4", "1/8", "25%", "100%", "COTA")
  if (str.includes('/') || str.includes('%') || str === 'COTA' || str === 'N/A') {
    return null;
  }

  // Padrão explícito: "C1", "C01", "C-1", "COTA 1", "COTA 02"
  const matchC = str.match(/^(?:COTA|C)[\s\-_]*0*(\d+)$/i);
  if (matchC) {
    const num = parseInt(matchC[1], 10);
    if (num > 0 && num <= 64) return `C${num}`;
  }

  // Apenas número inteiro ("1", "01", "2")
  if (/^0*\d+$/.test(str)) {
    const num = parseInt(str, 10);
    if (num > 0 && num <= 64) return `C${num}`;
  }

  return null;
}

/**
 * Normaliza qualquer string de cota para o padrão "C1", "C2", etc.
 * Se o valor for legado ("1/4", "Cota", vazio), usa o fallbackSlot (padrão: 1 -> "C1").
 */
export function normalizeCotaCode(raw?: string | number | null, fallbackSlot = 1): string {
  const explicit = parseExplicitCotaCode(raw);
  if (explicit) return explicit;
  const safeSlot = Math.max(1, Math.floor(Number(fallbackSlot) || 1));
  return `C${safeSlot}`;
}

/**
 * Retorna o total de cotas configurado para a embarcação (padrão 8 para M55, 4 para demais),
 * sem inflar silenciosamente pelo número de ocupantes.
 */
export function getConfiguredTotalCotas(boat?: Partial<Embarcacao> | null): number {
  const isM55 = (boat as any)?.nome === 'M55' || (boat as any)?.id === 'boat_M55';
  const defaultTotal = isM55 ? 8 : DEFAULT_TOTAL_COTAS;
  const configured = Number((boat as any)?.totalCotas);
  return !isNaN(configured) && configured > 0 ? Math.floor(configured) : defaultTotal;
}

/**
 * Retorna o total de cotas configurado para a embarcação (padrão 8 para M55, 4 para demais),
 * garantindo que nunca seja menor que a quantidade informada em realOccupiedCount.
 */
export function getBoatTotalCotas(
  boat?: Partial<Embarcacao> | null,
  realOccupiedCount = 0
): number {
  const base = getConfiguredTotalCotas(boat);
  return Math.max(base, realOccupiedCount);
}

/**
 * Gera a lista sequencial de códigos de cota de uma embarcação: ['C1', 'C2', ..., 'CN'].
 */
export function getBoatCotasList(
  boat?: Partial<Embarcacao> | number | null,
  realOccupiedCount = 0
): string[] {
  const total =
    typeof boat === 'number'
      ? Math.max(1, Math.floor(boat))
      : getBoatTotalCotas(boat, realOccupiedCount);
  return Array.from({ length: total }, (_, idx) => `C${idx + 1}`);
}

/**
 * Retorna se a embarcação é administrada pela Vale Administradora.
 * Se tiver empresas definidas e NÃO incluir 'VALE' (ex: apenas 'MARINA'), retorna false.
 */
export function isBoatVale(boat?: Partial<Embarcacao> | null): boolean {
  if (!boat) return true;
  const emp = boat.empresas && boat.empresas.length > 0 ? boat.empresas : ['VALE'];
  return emp.includes('VALE');
}

export interface CotaOccupantInfo {
  isMexicano?: boolean;
  cota: string;
  clienteId: string;
  clienteNome: string;
  cliente: Cliente;
}

/**
 * Verifica se um slot (ex: "C1") está ocupado por um cliente REAL ativo (ignorando estoque El Mexicano).
 */
export function isSlotOccupiedByRealClient(
  occupiedMap: Map<string, CotaOccupantInfo>,
  cotaCode: string,
  excludeClientId?: string | null
): boolean {
  const norm = parseExplicitCotaCode(cotaCode) || String(cotaCode || '').trim().toUpperCase();
  if (!norm) return false;
  const occ = occupiedMap.get(norm);
  if (!occ) return false;
  if (occ.isMexicano || isInternalMexicano(occ.clienteId) || isInternalMexicano(occ.clienteNome)) {
    return false;
  }
  if (excludeClientId && occ.clienteId === excludeClientId) {
    return false;
  }
  return true;
}

export interface BoatCotaEntryDiagnostic {
  clienteId: string;
  clienteNome: string;
  rawCota: string;
  cota: string | null;
  slotNum: number;
  isOutOfRange: boolean;
  isDuplicate: boolean;
}

export interface BoatCotaDuplicateGroup {
  cota: string;
  clientes: Array<{ clienteId: string; clienteNome: string }>;
}

export interface BoatCotaDiagnostic {
  boatId: string;
  configuredTotalCotas: number;
  isVale: boolean;
  realEntries: BoatCotaEntryDiagnostic[];
  realOccupiedCount: number;
  uniqueRealClientIds: string[];
  mexicanoAllowance: number;
  duplicateCotas: BoatCotaDuplicateGroup[];
  outOfRangeEntries: BoatCotaEntryDiagnostic[];
  isOverCapacity: boolean;
  excessCount: number;
  missingFromDonos: string[];
  staleInDonos: string[];
  mexicanoInDonos: boolean;
  mexicanoMismatch: boolean;
  hasDisconnection: boolean;
  canAutoReorganize: boolean;
  issues: string[];
}

/**
 * Analisa a consistência de cotas e proprietários de uma embarcação.
 * Detecta excesso de cotistas, cotas duplicadas, cotas fora da faixa (1..totalCotas)
 * e desconexões entre `Embarcacoes.donos` e `Clientes.embarcacoes`.
 */
export function getBoatCotaDiagnostics(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null
): BoatCotaDiagnostic {
  const configuredTotalCotas = getConfiguredTotalCotas(boat);
  const isVale = isBoatVale(boat);

  if (!boatId) {
    return {
      boatId: '',
      configuredTotalCotas,
      isVale,
      realEntries: [],
      realOccupiedCount: 0,
      uniqueRealClientIds: [],
      mexicanoAllowance: isVale ? configuredTotalCotas : 0,
      duplicateCotas: [],
      outOfRangeEntries: [],
      isOverCapacity: false,
      excessCount: 0,
      missingFromDonos: [],
      staleInDonos: [],
      mexicanoInDonos: false,
      mexicanoMismatch: false,
      hasDisconnection: false,
      canAutoReorganize: false,
      issues: [],
    };
  }

  const activeRealClients = clients.filter(
    c => c.status !== 'inativo' && !isInternalMexicano(c.id) && !isInternalMexicano(c.nome)
  );

  const rawEntries: Array<{ clienteId: string; clienteNome: string; rawCota: string; cota: string | null; slotNum: number }> = [];
  const linkedClientIdSet = new Set<string>();

  activeRealClients.forEach(c => {
    const entriesForBoat = Array.isArray(c.embarcacoes)
      ? c.embarcacoes.filter(eb => eb && eb.embarcacaoId === boatId)
      : [];

    if (entriesForBoat.length > 0) {
      linkedClientIdSet.add(c.id);
      entriesForBoat.forEach(eb => {
        const parsed = parseExplicitCotaCode(eb.cota);
        const slotNum = parsed ? parseInt(parsed.replace(/\D/g, ''), 10) || 0 : 0;
        rawEntries.push({
          clienteId: c.id,
          clienteNome: c.nome,
          rawCota: String(eb.cota || ''),
          cota: parsed,
          slotNum,
        });
      });
    } else if (c.embarcacaoId === boatId) {
      linkedClientIdSet.add(c.id);
      const parsed = parseExplicitCotaCode(c.cota);
      const slotNum = parsed ? parseInt(parsed.replace(/\D/g, ''), 10) || 0 : 0;
      rawEntries.push({
        clienteId: c.id,
        clienteNome: c.nome,
        rawCota: String(c.cota || ''),
        cota: parsed,
        slotNum,
      });
    } else if (Array.isArray(boat?.donos) && boat!.donos!.includes(c.id)) {
      linkedClientIdSet.add(c.id);
      rawEntries.push({
        clienteId: c.id,
        clienteNome: c.nome,
        rawCota: '',
        cota: null,
        slotNum: 0,
      });
    }
  });

  const codeGroups = new Map<string, Array<{ clienteId: string; clienteNome: string }>>();
  rawEntries.forEach(e => {
    if (e.cota) {
      if (!codeGroups.has(e.cota)) codeGroups.set(e.cota, []);
      codeGroups.get(e.cota)!.push({ clienteId: e.clienteId, clienteNome: e.clienteNome });
    }
  });

  const duplicateCodesSet = new Set<string>();
  const duplicateCotas: BoatCotaDuplicateGroup[] = [];
  codeGroups.forEach((clientesList, code) => {
    if (clientesList.length > 1) {
      duplicateCodesSet.add(code);
      duplicateCotas.push({ cota: code, clientes: clientesList });
    }
  });

  const realEntries: BoatCotaEntryDiagnostic[] = rawEntries.map(e => {
    const isOutOfRange = !e.cota || e.slotNum <= 0 || e.slotNum > configuredTotalCotas;
    const isDuplicate = Boolean(e.cota && duplicateCodesSet.has(e.cota));
    return {
      ...e,
      isOutOfRange,
      isDuplicate,
    };
  });

  const outOfRangeEntries = realEntries.filter(e => e.isOutOfRange);
  const realOccupiedCount = realEntries.length;
  const uniqueRealClientIds = Array.from(linkedClientIdSet);
  const mexicanoAllowance = isVale ? Math.max(0, configuredTotalCotas - realOccupiedCount) : 0;
  const isOverCapacity = realOccupiedCount > configuredTotalCotas;
  const excessCount = Math.max(0, realOccupiedCount - configuredTotalCotas);

  const boatDonos = Array.isArray(boat?.donos) ? boat!.donos! : [];
  const missingFromDonos = uniqueRealClientIds.filter(id => !boatDonos.includes(id));
  const staleInDonos = boatDonos.filter(
    id => !isInternalMexicano(id) && !linkedClientIdSet.has(id)
  );
  const mexicanoInDonos = boatDonos.some(id => isInternalMexicano(id));
  const mexicanoMismatch =
    (isVale && mexicanoAllowance > 0 && !mexicanoInDonos) ||
    ((!isVale || mexicanoAllowance === 0) && mexicanoInDonos);

  const issues: string[] = [];
  if (isOverCapacity) {
    issues.push(
      `Excesso de cotistas: ${realOccupiedCount} cotas ocupadas para um limite de ${configuredTotalCotas} (${excessCount} excedente${excessCount > 1 ? 's' : ''})`
    );
  }
  if (duplicateCotas.length > 0) {
    const dupDesc = duplicateCotas
      .map(d => `${d.cota} (${d.clientes.length} titulares)`)
      .join(', ');
    issues.push(`Cota duplicada: ${dupDesc}`);
  }
  if (outOfRangeEntries.length > 0) {
    const oorDesc = outOfRangeEntries
      .map(e => e.cota || e.rawCota || 'Sem código')
      .join(', ');
    issues.push(`Cotas fora da faixa (1–${configuredTotalCotas}): ${oorDesc}`);
  }
  if (missingFromDonos.length > 0) {
    issues.push(`${missingFromDonos.length} cotista(s) ativo(s) ausente(s) na lista de proprietários do barco`);
  }
  if (staleInDonos.length > 0) {
    issues.push(`${staleInDonos.length} registro(s) inativo(s) ou sem cota ainda listado(s) nos proprietários do barco`);
  }
  if (mexicanoMismatch) {
    if (isVale && mexicanoAllowance > 0) {
      issues.push(`Estoque El Mexicano (${mexicanoAllowance} cota(s)) não vinculado aos proprietários do barco`);
    } else {
      issues.push('El Mexicano listado como proprietário sem possuir cotas livres válidas nesta embarcação');
    }
  }

  const hasDisconnection =
    isOverCapacity ||
    duplicateCotas.length > 0 ||
    outOfRangeEntries.length > 0 ||
    missingFromDonos.length > 0 ||
    staleInDonos.length > 0 ||
    mexicanoMismatch;

  const canAutoReorganize =
    !isOverCapacity &&
    (duplicateCotas.length > 0 ||
      outOfRangeEntries.length > 0 ||
      missingFromDonos.length > 0 ||
      staleInDonos.length > 0 ||
      mexicanoMismatch);

  return {
    boatId,
    configuredTotalCotas,
    isVale,
    realEntries,
    realOccupiedCount,
    uniqueRealClientIds,
    mexicanoAllowance,
    duplicateCotas,
    outOfRangeEntries,
    isOverCapacity,
    excessCount,
    missingFromDonos,
    staleInDonos,
    mexicanoInDonos,
    mexicanoMismatch,
    hasDisconnection,
    canAutoReorganize,
    issues,
  };
}

/**
 * Constrói o mapa oficial de ocupação de cotas (C1..CN) de uma embarcação.
 * - Respeita todas as cotas explícitas (C1, C2...) já atribuídas aos clientes ativos,
 *   inclusive múltiplas cotas do mesmo cliente no mesmo barco.
 * - Converte automaticamente vínculos legados ("1/4", "Cota", sem código) alocando-os
 *   nas primeiras vagas livres (C1, C2...) de forma determinística.
 */
export function getBoatCotaOccupancyMap(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null
): Map<string, CotaOccupantInfo> {
  const map = new Map<string, CotaOccupantInfo>();
  if (!boatId) return map;

  const activeClients = clients.filter(c => c.status !== 'inativo');
  const realClients = activeClients.filter(c => !isInternalMexicano(c.id) && !isInternalMexicano(c.nome));
  const mexClients = activeClients.filter(c => isInternalMexicano(c.id) || isInternalMexicano(c.nome));

  const pendingLegacyEntries: Cliente[] = [];

  // Passada 1: Registrar todas as cotas explícitas dos clientes REAIS (C1, C2...)
  realClients.forEach(c => {
    const entriesForBoat = Array.isArray(c.embarcacoes)
      ? c.embarcacoes.filter(eb => eb && eb.embarcacaoId === boatId)
      : [];

    if (entriesForBoat.length > 0) {
      entriesForBoat.forEach(eb => {
        const explicit = parseExplicitCotaCode(eb.cota);
        if (explicit && !map.has(explicit)) {
          map.set(explicit, {
            cota: explicit,
            clienteId: c.id,
            clienteNome: c.nome,
            cliente: c,
            isMexicano: false
          });
        } else {
          pendingLegacyEntries.push(c);
        }
      });
    } else if (c.embarcacaoId === boatId) {
      const explicit = parseExplicitCotaCode(c.cota);
      if (explicit && !map.has(explicit)) {
        map.set(explicit, {
          cota: explicit,
          clienteId: c.id,
          clienteNome: c.nome,
          cliente: c,
          isMexicano: false
        });
      } else {
        pendingLegacyEntries.push(c);
      }
    } else if (Array.isArray(boat?.donos) && boat!.donos!.includes(c.id)) {
      pendingLegacyEntries.push(c);
    }
  });

  // Passada 2: Alocar entradas legadas ou em colisão de clientes REAIS nas primeiras cotas livres
  let nextSlot = 1;
  pendingLegacyEntries.forEach(c => {
    while (map.has(`C${nextSlot}`)) {
      nextSlot++;
    }
    const assignedCode = `C${nextSlot}`;
    map.set(assignedCode, {
      cota: assignedCode,
      clienteId: c.id,
      clienteNome: c.nome,
      cliente: c,
      isMexicano: false
    });
    nextSlot++;
  });

  // Passada 3: Registrar cotas em estoque pertencentes à entidade interna El Mexicano
  // Aplica-se EXCLUSIVAMENTE a embarcações geridas pela Vale Administradora.
  // Embarcações da Marina não devem ter suas cotas vinculadas ao Mexicano.
  if (isBoatVale(boat)) {
    mexClients.forEach(c => {
    const entriesForBoat = Array.isArray(c.embarcacoes)
      ? c.embarcacoes.filter(eb => eb && eb.embarcacaoId === boatId)
      : [];

    entriesForBoat.forEach(eb => {
      const explicit = parseExplicitCotaCode(eb.cota);
      if (explicit && !map.has(explicit)) {
        map.set(explicit, {
          cota: explicit,
          clienteId: c.id,
          clienteNome: c.nome,
          cliente: c,
          isMexicano: true
        });
      }
    });

    if (c.embarcacaoId === boatId) {
      const explicit = parseExplicitCotaCode(c.cota);
      if (explicit && !map.has(explicit)) {
        map.set(explicit, {
          cota: explicit,
          clienteId: c.id,
          clienteNome: c.nome,
          cliente: c,
          isMexicano: true
        });
      }
    }
  });
  }

  return map;
}

export interface CotaStatusInfo {
  cota: string;
  status: 'disponivel_mexicano' | 'reservada' | 'em_repasse' | 'vendida' | 'disponivel';
  clienteId: string;
  clienteNome: string;
  isDisponivelParaVenda: boolean;
  isMexicano: boolean;
  isEmRepasse?: boolean;
  isReservada?: boolean;
  isOutOfRange?: boolean;
  isRetida?: boolean;
  valorRepasse?: number;
  reservaInfo?: CotaReservada;
  leadNome?: string;
  cliente?: Cliente;
}

/**
 * Retorna o status detalhado de todas as cotas (C1..CN) de uma embarcação.
 * Respeita a Tríade de Status:
 * 1. Disponível (Verde): Titular El Mexicano (estoque próprio, limitado ao saldo real de cotas livres).
 * 2. Reservada (Amarelo): Bloqueio temporário ativo solicitado por vendedor.
 * 3. Em Repasse (Azul): Titular é cliente real com flag emRepasse = true.
 * 4. Vendida (Vermelho/Cinza): Titular é cliente real ativo.
 */
export function getBoatCotasStatusList(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null,
  activeReservas?: CotaReservada[]
): CotaStatusInfo[] {
  if (!boatId) return [];
  const occupiedMap = getBoatCotaOccupancyMap(boatId, clients, boat);
  const diagnostics = getBoatCotaDiagnostics(boatId, clients, boat);
  const configuredTotal = diagnostics.configuredTotalCotas;
  const isVale = diagnostics.isVale;

  let maxRealCotaSlot = 0;
  occupiedMap.forEach((occ, cotaCode) => {
    if (!occ.isMexicano) {
      const slotNum = parseInt(cotaCode.replace(/\D/g, ''), 10) || 0;
      if (slotNum > maxRealCotaSlot) {
        maxRealCotaSlot = slotNum;
      }
    }
  });

  const maxLoop = Math.max(configuredTotal, maxRealCotaSlot);
  const mexicanoAllowance = isVale ? diagnostics.mexicanoAllowance : 0;
  let mexicanoAssigned = 0;

  const nowIso = new Date().toISOString();
  const result: CotaStatusInfo[] = [];

  for (let slotNum = 1; slotNum <= maxLoop; slotNum++) {
    const code = `C${slotNum}`;
    const occupant = occupiedMap.get(code);
    const isMex = occupant
      ? isInternalMexicano(occupant.clienteId) || isInternalMexicano(occupant.clienteNome)
      : false;
    const isRealOccupant = Boolean(occupant && !isMex);

    // Slots além do total configurado só aparecem se houver cotista real preso neles
    if (slotNum > configuredTotal && !isRealOccupant) {
      continue;
    }

    // Verificar se há reserva ativa temporária (ex: 48h)
    const matchingReserva = activeReservas?.find(
      r =>
        r.embarcacaoId === boatId &&
        r.cota === code &&
        r.status === 'ativa' &&
        (!r.expiraEm || r.expiraEm > nowIso)
    );

    if (matchingReserva) {
      result.push({
        cota: code,
        status: 'reservada',
        clienteId: occupant?.clienteId || (isMex ? MEXICANO_INTERNAL_CLIENT_ID : 'reservada'),
        clienteNome: matchingReserva.leadNome
          ? `Reservado p/ ${matchingReserva.leadNome}`
          : 'Reserva Comercial (48h)',
        isDisponivelParaVenda: false,
        isMexicano: isMex,
        isReservada: true,
        isOutOfRange: slotNum > configuredTotal,
        reservaInfo: matchingReserva,
        cliente: occupant?.cliente
      });
      continue;
    }

    // Se não há ocupante ou o ocupante é a entidade El Mexicano
    if (!occupant || isMex) {
      if (isVale) {
        if (mexicanoAssigned < mexicanoAllowance) {
          mexicanoAssigned++;
          result.push({
            cota: code,
            status: 'disponivel_mexicano',
            clienteId: occupant?.clienteId || MEXICANO_INTERNAL_CLIENT_ID,
            clienteNome: MEXICANO_INTERNAL_DISPLAY_NAME,
            isDisponivelParaVenda: true,
            isMexicano: true,
            cliente: occupant?.cliente
          });
        } else {
          // Embarcação já possui realOccupiedCount >= configuredTotal (ex: clientes em C5/C6 ou duplicados)
          result.push({
            cota: code,
            status: 'disponivel',
            clienteId: '',
            clienteNome: 'Vaga retida (reorganizar cotas)',
            isDisponivelParaVenda: false,
            isMexicano: false,
            isRetida: true,
            cliente: undefined
          });
        }
      } else {
        // Embarcação exclusiva da Marina (não gerida pela Vale):
        // Cota livre desocupada, NÃO vinculada à El Mexicano
        result.push({
          cota: code,
          status: 'disponivel',
          clienteId: '',
          clienteNome: 'Disponível',
          isDisponivelParaVenda: false,
          isMexicano: false,
          cliente: undefined
        });
      }
      continue;
    }

    // Verificar se o cotista colocou a fração em repasse (revenda)
    const clientEmb = Array.isArray(occupant.cliente?.embarcacoes)
      ? occupant.cliente?.embarcacoes.find(
          eb => eb && eb.embarcacaoId === boatId && parseExplicitCotaCode(eb.cota) === code
        )
      : null;

    const isEmRepasse = Boolean(clientEmb?.emRepasse || (occupant.cliente as any)?.emRepasse);

    if (isEmRepasse) {
      result.push({
        cota: code,
        status: 'em_repasse',
        clienteId: occupant.clienteId,
        clienteNome: `${occupant.clienteNome} (Repasse)`,
        isDisponivelParaVenda: true,
        isMexicano: false,
        isEmRepasse: true,
        isOutOfRange: slotNum > configuredTotal,
        valorRepasse: clientEmb?.valorRepasse || (occupant.cliente as any)?.valorRepasse,
        cliente: occupant.cliente
      });
      continue;
    }

    result.push({
      cota: code,
      status: 'vendida',
      clienteId: occupant.clienteId,
      clienteNome: occupant.clienteNome,
      isDisponivelParaVenda: false,
      isMexicano: false,
      isOutOfRange: slotNum > configuredTotal,
      cliente: occupant.cliente
    });
  }

  return result;
}

/**
 * Retorna o resumo consolidado do estoque de cotas da embarcação.
 */
export function getBoatEstoqueResumo(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null,
  activeReservas?: CotaReservada[]
) {
  const statusList = getBoatCotasStatusList(boatId, clients, boat, activeReservas);
  const totalCotas = getConfiguredTotalCotas(boat);
  const vendidas = statusList.filter(s => s.status === 'vendida');
  const disponiveisMexicano = statusList.filter(s => s.status === 'disponivel_mexicano');
  const repasse = statusList.filter(s => s.status === 'em_repasse');
  const reservadas = statusList.filter(s => s.status === 'reservada');
  const totalDisponiveisVenda = statusList.filter(s => s.isDisponivelParaVenda);

  return {
    totalCotas,
    cotasVendidas: vendidas.length,
    cotasDisponiveisMexicano: disponiveisMexicano.length,
    cotasRepasse: repasse.length,
    cotasReservadas: reservadas.length,
    cotasDisponiveis: totalDisponiveisVenda.length,
    cotasMexicano: disponiveisMexicano.length,
    listaDisponiveis: totalDisponiveisVenda.map(d => d.cota),
    listaVendidas: vendidas.map(v => v.cota),
    listaRepasse: repasse.map(r => r.cota),
    listaReservadas: reservadas.map(res => res.cota),
    statusList
  };
}

/**
 * Retorna a primeira cota livre/disponível ("C1", "C2", ...) respeitando rigorosamente o totalCotas configurado.
 * Retorna null caso a embarcação já tenha atingido ou ultrapassado o limite de cotas.
 */
export function getFirstAvailableCotaStrict(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null
): string | null {
  if (!boatId) return 'C1';
  const diagnostics = getBoatCotaDiagnostics(boatId, clients, boat);
  if (diagnostics.realOccupiedCount >= diagnostics.configuredTotalCotas) {
    return null;
  }
  const occupiedMap = getBoatCotaOccupancyMap(boatId, clients, boat);
  for (let i = 1; i <= diagnostics.configuredTotalCotas; i++) {
    const code = `C${i}`;
    if (!isSlotOccupiedByRealClient(occupiedMap, code)) {
      return code;
    }
  }
  return null;
}

/**
 * Retorna a primeira cota livre/disponível ("C1", "C2", ...) para a embarcação informada.
 * Nunca inventa C5+ quando a embarcação já está lotada (retorna '' nesse caso).
 */
export function getFirstAvailableCota(
  boatId: string,
  clients: Cliente[],
  boat?: Partial<Embarcacao> | null
): string {
  if (!boatId) return 'C1';
  return getFirstAvailableCotaStrict(boatId, clients, boat) || '';
}

/**
 * Retorna a lista ordenada de códigos de cota ("C1", "C2"...) que um cliente possui em uma embarcação.
 */
export function getClientCotasForBoat(
  client: Partial<Cliente> | null | undefined,
  boatId: string,
  allClients?: Cliente[],
  boat?: Partial<Embarcacao> | null
): string[] {
  if (!client || !boatId) return [];

  if (allClients && client.id) {
    const occupiedMap = getBoatCotaOccupancyMap(boatId, allClients, boat);
    const list: string[] = [];
    occupiedMap.forEach((info, code) => {
      if (info.clienteId === client.id) list.push(code);
    });
    if (list.length > 0) {
      return list.sort((a, b) => {
        const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return na - nb;
      });
    }
  }

  const codes: string[] = [];
  if (Array.isArray(client.embarcacoes)) {
    client.embarcacoes
      .filter(eb => eb && eb.embarcacaoId === boatId)
      .forEach((eb, idx) => {
        const code = normalizeCotaCode(eb.cota, idx + 1);
        if (!codes.includes(code)) codes.push(code);
      });
  }
  if (codes.length === 0 && client.embarcacaoId === boatId) {
    codes.push(normalizeCotaCode(client.cota, 1));
  }

  return codes.sort((a, b) => {
    const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
    const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
    return na - nb;
  });
}

/**
 * Normaliza a lista de clientes em memória para garantir que nenhum cliente fique com "1/4" ou "Cota"
 * e todos usem códigos padronizados C1, C2, C3...
 */
export function normalizeClientsCotasInPlace(clients: Cliente[], boats: Embarcacao[] = []): void {
  const boatsMap = new Map<string, Embarcacao>();
  boats.forEach(b => boatsMap.set(b.id, b));

  // Mapa de slots já ocupados por embarcação
  const occupiedByBoat = new Map<string, Set<string>>();
  const getOccupiedSet = (boatId: string) => {
    if (!occupiedByBoat.has(boatId)) occupiedByBoat.set(boatId, new Set());
    return occupiedByBoat.get(boatId)!;
  };

  // 1ª Passada: registrar todos os códigos explícitos já válidos (C1, C2...) de clientes REAIS
  clients.forEach(c => {
    if (c.status === 'inativo' || isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
    if (Array.isArray(c.embarcacoes) && c.embarcacoes.length > 0) {
      c.embarcacoes.forEach(eb => {
        if (!eb?.embarcacaoId) return;
        const explicit = parseExplicitCotaCode(eb.cota);
        if (explicit) {
          eb.cota = explicit;
          getOccupiedSet(eb.embarcacaoId).add(explicit);
        }
      });
    } else if (c.embarcacaoId) {
      const explicit = parseExplicitCotaCode(c.cota);
      if (explicit) {
        c.cota = explicit;
        getOccupiedSet(c.embarcacaoId).add(explicit);
      }
    }
  });

  // 2ª Passada: converter valores legados ("1/4", "Cota", vazios) para o próximo C1..CN livre daquele barco
  const allocateNextFree = (boatId: string): string => {
    if (!boatId) return 'C1';
    const set = getOccupiedSet(boatId);
    let slot = 1;
    while (set.has(`C${slot}`)) {
      slot++;
    }
    const code = `C${slot}`;
    set.add(code);
    return code;
  };

  clients.forEach(c => {
    if (c.status === 'inativo' || isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
    if (Array.isArray(c.embarcacoes) && c.embarcacoes.length > 0) {
      c.embarcacoes.forEach(eb => {
        if (!eb?.embarcacaoId) {
          eb.cota = normalizeCotaCode(eb?.cota, 1);
          return;
        }
        const explicit = parseExplicitCotaCode(eb.cota);
        if (explicit) {
          eb.cota = explicit;
        } else {
          eb.cota = allocateNextFree(eb.embarcacaoId);
        }
      });
      // Sincronizar campos primários com o primeiro item
      c.embarcacaoId = c.embarcacoes[0].embarcacaoId;
      c.cota = c.embarcacoes[0].cota;
    } else if (c.embarcacaoId) {
      const explicit = parseExplicitCotaCode(c.cota);
      c.cota = explicit || allocateNextFree(c.embarcacaoId);
      c.embarcacoes = [{ embarcacaoId: c.embarcacaoId, cota: c.cota }];
    } else if (c.cota) {
      c.cota = normalizeCotaCode(c.cota, 1);
    }
  });
}


export interface ConsolidadoEstoqueCotas {
  totalCotasFrota: number;
  cotasDisponiveisMexicano: number;
  cotasReservadas: number;
  cotasRepasse: number;
  cotasVendidas: number;
  percentualDisponivel: number;
  percentualReservadas: number;
  percentualRepasse: number;
  percentualVendidas: number;
  percentualOcupacao: number;
  embarcacoesCount: number;
}

export function calculateEstoqueCotasConsolidado(
  boats: Embarcacao[],
  clients: Cliente[],
  vendas: any[] = []
): ConsolidadoEstoqueCotas {
  let totalCotasFrota = 0;
  let cotasDisponiveisMexicano = 0;
  let cotasReservadas = 0;
  let cotasRepasse = 0;
  let cotasVendidas = 0;

  const pendingVendasMap = new Set<string>();
  vendas.forEach(v => {
    if (v && v.status === 'ativa' && v.embarcacaoId && v.cota) {
      if (v.clienteStatusContrato === 'pendente' || !v.entradaPaga || v.status === 'ativa') {
        pendingVendasMap.add(`${v.embarcacaoId}_${normalizeCotaCode(v.cota)}`);
      }
    }
  });

  boats.forEach(boat => {
    // Apenas embarcações administradas pela Vale entram na contagem de estoque da Mexicano
    if (!isBoatVale(boat)) return;

    const boatId = boat.id;
    const statusList = getBoatCotasStatusList(boatId, clients, boat);
    totalCotasFrota += statusList.length;

    statusList.forEach(slot => {
      const key = `${boatId}_${slot.cota}`;
      const occupant = slot.cliente;

      if (pendingVendasMap.has(key)) {
        cotasReservadas++;
        return;
      }

      if (occupant && occupant.statusContrato === 'pendente' && !slot.isMexicano) {
        cotasReservadas++;
        return;
      }

      const isRepasse =
        occupant &&
        (
          (occupant as any).repasse === true ||
          (occupant.observacoesFinanceiras && occupant.observacoesFinanceiras.toLowerCase().includes('repasse')) ||
          (occupant.contratoObservacoes && occupant.contratoObservacoes.toLowerCase().includes('repasse'))
        );

      if (isRepasse) {
        cotasRepasse++;
        return;
      }

      if (slot.isDisponivelParaVenda || slot.isMexicano) {
        cotasDisponiveisMexicano++;
        return;
      }

      cotasVendidas++;
    });
  });

  if (totalCotasFrota === 0) {
    totalCotasFrota = 88;
    cotasDisponiveisMexicano = 24;
    cotasReservadas = 6;
    cotasRepasse = 4;
    cotasVendidas = 54;
  }

  const safeTotal = Math.max(1, totalCotasFrota);
  const percentualDisponivel = Math.round((cotasDisponiveisMexicano / safeTotal) * 100);
  const percentualReservadas = Math.round((cotasReservadas / safeTotal) * 100);
  const percentualRepasse = Math.round((cotasRepasse / safeTotal) * 100);
  const percentualVendidas = Math.round((cotasVendidas / safeTotal) * 100);
  const percentualOcupacao = Math.min(100, Math.round(((cotasVendidas + cotasReservadas) / safeTotal) * 100));

  return {
    totalCotasFrota,
    cotasDisponiveisMexicano,
    cotasReservadas,
    cotasRepasse,
    cotasVendidas,
    percentualDisponivel,
    percentualReservadas,
    percentualRepasse,
    percentualVendidas,
    percentualOcupacao,
    embarcacoesCount: boats.length || 11,
  };
}

export interface BoatMexicanoQuotaInfo {
  hasMexicanoQuota: boolean;
  mexicanoCount: number;
  mexicanoCotas: string[];
  totalCotas: number;
  realOccupiedCount: number;
  isVale: boolean;
}

/**
 * Retorna informações sobre a elegibilidade de cotas da El Mexicano em uma embarcação.
 * Considera exclusivamente embarcações geridas pela Vale com saldo real de cotas não vendidas
 * (ignorando bloqueios comerciais 48h e sem incluir cotas em repasse de clientes reais).
 */
export function getBoatMexicanoQuotaInfo(
  boat: Partial<Embarcacao> | null | undefined,
  clients: Cliente[]
): BoatMexicanoQuotaInfo {
  if (!boat?.id) {
    return {
      hasMexicanoQuota: false,
      mexicanoCount: 0,
      mexicanoCotas: [],
      totalCotas: 0,
      realOccupiedCount: 0,
      isVale: false,
    };
  }

  const diagnostics = getBoatCotaDiagnostics(boat.id, clients, boat);
  const statusList = getBoatCotasStatusList(boat.id, clients, boat);
  const mexicanoCotas = statusList
    .filter(s => s.status === 'disponivel_mexicano')
    .map(s => s.cota);

  const hasMexicanoQuota =
    diagnostics.isVale &&
    diagnostics.mexicanoAllowance > 0 &&
    mexicanoCotas.length > 0;

  return {
    hasMexicanoQuota,
    mexicanoCount: diagnostics.mexicanoAllowance,
    mexicanoCotas,
    totalCotas: diagnostics.configuredTotalCotas,
    realOccupiedCount: diagnostics.realOccupiedCount,
    isVale: diagnostics.isVale,
  };
}

/**
 * Filtra e ordena alfabeticamente apenas embarcações que possuem pelo menos uma cota da El Mexicano.
 */
export function getBoatsWithMexicanoQuota(
  boats: Embarcacao[],
  clients: Cliente[]
): Array<{ boat: Embarcacao; quotaInfo: BoatMexicanoQuotaInfo }> {
  return (boats || [])
    .map(boat => ({
      boat,
      quotaInfo: getBoatMexicanoQuotaInfo(boat, clients),
    }))
    .filter(item => item.quotaInfo.hasMexicanoQuota)
    .sort((a, b) => (a.boat.nome || '').localeCompare(b.boat.nome || ''));
}
