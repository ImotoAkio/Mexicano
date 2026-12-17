import { Cliente, Embarcacao, Reserva, Manutencao, Chamado, TipoManutencao, Funcionario, Folga, Mecanico, EpiEntrega, CatalogoEpi, HistoricoEPIMensal, RegistroHoras, RegistroAcessorios, Fornecedor } from './types';
import {
  normalizeCotaCode,
  normalizeClientsCotasInPlace,
  DEFAULT_TOTAL_COTAS,
  parseExplicitCotaCode,
  getConfiguredTotalCotas,
  getFirstAvailableCotaStrict,
  isBoatVale
} from './utils/cotaUtils';
import { MEXICANO_INTERNAL_CLIENT_ID, isInternalMexicano } from './utils/constants';
import { doesOSBlockBoat } from './utils/boatUtils';

// In-Memory Database Arrays (No LocalStorage)
let memoryClients: Cliente[] = [];
let memoryBoats: Embarcacao[] = [];
let memoryReservations: Reserva[] = [];
let memoryManutencoes: Manutencao[] = [];
let memoryChamados: Chamado[] = [];
let memoryMecanicos: Mecanico[] = [];
let memoryFornecedores: Fornecedor[] = [];
let memoryFuncionarios: Funcionario[] = [];
let memoryFolgas: Folga[] = [];
let memoryEpis: EpiEntrega[] = [];
let memoryCatalogoEpis: CatalogoEpi[] = [];
let memoryHistoricoEpis: HistoricoEPIMensal[] = [];
let memoryRegistrosAtividades: any[] = [];

export let isDbLoaded = false;
export let isDbLoadAttempted = false;

// Event / Listener system for reactive DB updates
export type DbUpdateListener = (reason?: string) => void;
const dbUpdateListeners = new Set<DbUpdateListener>();

export function onDbUpdate(listener: DbUpdateListener): () => void {
  dbUpdateListeners.add(listener);
  return () => {
    dbUpdateListeners.delete(listener);
  };
}

export function notifyDbUpdate(reason = 'update') {
  dbUpdateListeners.forEach(fn => {
    try {
      fn(reason);
    } catch (e) {
      console.warn('[DB Event Listener Error]:', e);
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('db_updated', { detail: { reason } }));
    window.dispatchEvent(new CustomEvent('db_synced', { detail: { reason } }));
  }
}

// Helper: Get admin or client JWT token for authenticated API calls
export function getAdminToken(): string | null {
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/admin')) {
    return (
      localStorage.getItem('client_token') ||
      (window as any).__CLIENT_TOKEN__ ||
      localStorage.getItem('admin_token')
    );
  }
  return localStorage.getItem('admin_token') || localStorage.getItem('client_token');
}

export interface RemoteSaveResult {
  ok: boolean;
  error?: string;
  code?: string;
  reservation?: any;
}

const pendingSaves: Promise<any>[] = [];
let lastRemoteSavePromise: Promise<RemoteSaveResult> = Promise.resolve({ ok: true });

export function getLastRemoteSavePromise(): Promise<RemoteSaveResult> {
  return lastRemoteSavePromise;
}

// Shared remote background synchronizer helper (with JWT auth)
async function saveToRemoteDBWithResult(
  type: 'clients' | 'boats' | 'reservations' | 'manutencoes',
  action: 'create' | 'update' | 'delete',
  data: any,
  extraPayload?: Record<string, any>
): Promise<RemoteSaveResult> {
  const p = (async (): Promise<RemoteSaveResult> => {
    try {
      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/db/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type, action, data, ...(extraPayload || {}) })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const errMsg = errJson?.message || errJson?.error || `Erro HTTP ${res.status} ao salvar ${type}.`;
        console.warn(`[Remote DB Sync Error] Failed to ${action} ${type} on server:`, errMsg);
        return {
          ok: false,
          error: typeof errMsg === 'string' ? errMsg : `Erro ao salvar ${type}.`,
          code: errJson?.code
        };
      }
      const json = await res.json().catch(() => null);
      if (type === 'reservations' && action !== 'delete' && json?.reservation?.id) {
        const idx = memoryReservations.findIndex(r => r.id === json.reservation.id);
        if (idx !== -1) {
          memoryReservations[idx] = {
            ...memoryReservations[idx],
            posicaoFila: json.reservation.posicaoFila ?? memoryReservations[idx].posicaoFila,
            statusMarina: json.reservation.statusMarina ?? memoryReservations[idx].statusMarina,
            origem: json.reservation.origem ?? memoryReservations[idx].origem
          };
          notifyDbUpdate('reservation_synced');
        }
      }
      return { ok: true, reservation: json?.reservation };
    } catch (err: any) {
      console.warn(`[Remote DB Connection Error] Could not reach server to ${action} ${type}:`, err);
      return { ok: false, error: err?.message || 'Não foi possível conectar ao servidor para salvar.' };
    }
  })();

  lastRemoteSavePromise = p;
  pendingSaves.push(p);
  try {
    return await p;
  } finally {
    const idx = pendingSaves.indexOf(p);
    if (idx !== -1) pendingSaves.splice(idx, 1);
  }
}

async function saveToRemoteDB(
  type: 'clients' | 'boats' | 'reservations' | 'manutencoes',
  action: 'create' | 'update' | 'delete',
  data: any,
  extraPayload?: Record<string, any>
): Promise<boolean> {
  const result = await saveToRemoteDBWithResult(type, action, data, extraPayload);
  return result.ok;
}

/**
 * Reconcilia em memória os proprietários (`boat.donos`) e o estoque de cotas
 * da entidade interna El Mexicano (`cli_112`) para uma embarcação específica.
 */
function reconcileBoatInMemory(boatId: string): void {
  const boat = memoryBoats.find(b => b.id === boatId);
  if (!boat) return;

  const isVale = isBoatVale(boat);
  const totalCotas = getConfiguredTotalCotas(boat);
  const occupiedRealSlots = new Set<string>();
  const realOwnerIds: string[] = [];
  let realEntryCount = 0;

  memoryClients.forEach(c => {
    if (c.status === 'inativo' || isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
    const ebs = Array.isArray(c.embarcacoes) ? c.embarcacoes.filter(eb => eb && eb.embarcacaoId === boatId) : [];
    if (ebs.length > 0) {
      if (!realOwnerIds.includes(c.id)) realOwnerIds.push(c.id);
      ebs.forEach(eb => {
        realEntryCount++;
        const code = parseExplicitCotaCode(eb.cota);
        if (code) occupiedRealSlots.add(code);
      });
    } else if (c.embarcacaoId === boatId) {
      if (!realOwnerIds.includes(c.id)) realOwnerIds.push(c.id);
      realEntryCount++;
      const code = parseExplicitCotaCode(c.cota);
      if (code) occupiedRealSlots.add(code);
    }
  });

  const mexClient = memoryClients.find(
    c => c.id === MEXICANO_INTERNAL_CLIENT_ID || isInternalMexicano(c.id) || isInternalMexicano(c.nome)
  );

  if (!isVale) {
    if (mexClient && Array.isArray(mexClient.embarcacoes)) {
      mexClient.embarcacoes = mexClient.embarcacoes.filter(eb => eb.embarcacaoId !== boatId);
    }
    boat.donos = realOwnerIds;
    return;
  }

  const mexicanoAllowance = Math.max(0, totalCotas - realEntryCount);
  const stockCotas: string[] = [];
  for (let i = 1; i <= totalCotas; i++) {
    if (stockCotas.length >= mexicanoAllowance) break;
    const code = `C${i}`;
    if (!occupiedRealSlots.has(code)) {
      stockCotas.push(code);
    }
  }

  if (mexClient) {
    const otherEntries = Array.isArray(mexClient.embarcacoes)
      ? mexClient.embarcacoes.filter(eb => eb.embarcacaoId !== boatId)
      : [];
    mexClient.embarcacoes = [
      ...otherEntries,
      ...stockCotas.map(cCode => ({ embarcacaoId: boatId, cota: cCode }))
    ];
  }

  const nextDonos = [...realOwnerIds];
  if (stockCotas.length > 0) {
    nextDonos.push(mexClient?.id || MEXICANO_INTERNAL_CLIENT_ID);
  }
  boat.donos = nextDonos;
}

// Client DB Operations
export const clientDB = {
  getAll: (): Cliente[] => {
    return memoryClients;
  },
  getById: (id: string): Cliente | undefined => {
    return memoryClients.find(c => c.id === id);
  },
  create: (cliente: (Omit<Cliente, 'id' | 'dataCadastro'> & { id?: string; dataCadastro?: string }) | Cliente): Cliente => {
    const normalizedEmbarcacoes = Array.isArray(cliente.embarcacoes) && cliente.embarcacoes.length > 0
      ? cliente.embarcacoes.map((eb, idx) => ({
          ...eb,
          cota: normalizeCotaCode(eb.cota, idx + 1)
        }))
      : cliente.embarcacaoId
      ? [{ embarcacaoId: cliente.embarcacaoId, cota: normalizeCotaCode(cliente.cota, 1) }]
      : [];

    const newClient: Cliente = {
      status: 'ativo',
      ...cliente,
      embarcacoes: normalizedEmbarcacoes,
      embarcacaoId: normalizedEmbarcacoes[0]?.embarcacaoId || cliente.embarcacaoId || '',
      cota: normalizedEmbarcacoes[0]?.cota || (cliente.cota ? normalizeCotaCode(cliente.cota, 1) : ''),
      id: (cliente as any).id || `cli_${Date.now()}`,
      dataCadastro: (cliente as any).dataCadastro || new Date().toISOString()
    };
    memoryClients.push(newClient);

    // Reconciliar donos e estoque Mexicano em memória para as embarcações vinculadas
    const targetBoatsList = newClient.embarcacoes && newClient.embarcacoes.length > 0
      ? Array.from(new Set(newClient.embarcacoes.map(eb => eb.embarcacaoId).filter(Boolean)))
      : (newClient.embarcacaoId ? [newClient.embarcacaoId] : []);

    if (!isInternalMexicano(newClient.id) && !isInternalMexicano(newClient.nome)) {
      targetBoatsList.forEach(bId => reconcileBoatInMemory(bId));
    }

    // Salva o cliente no backend (upsertClient já reconcilia donos e cli_112 no MySQL)
    saveToRemoteDB('clients', 'create', newClient);

    notifyDbUpdate('client_created');
    return newClient;
  },
  update: (id: string, updatedFields: Partial<Omit<Cliente, 'id' | 'dataCadastro'>>): Cliente => {
    const idx = memoryClients.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Cliente não encontrado.');
    
    const oldClient = memoryClients[idx];
    const oldBoatsList = oldClient.embarcacoes && oldClient.embarcacoes.length > 0
      ? Array.from(new Set(oldClient.embarcacoes.map(eb => eb.embarcacaoId).filter(Boolean)))
      : [oldClient.embarcacaoId].filter(Boolean);

    const merged = { ...oldClient, ...updatedFields };
    if (Array.isArray(merged.embarcacoes) && merged.embarcacoes.length > 0) {
      merged.embarcacoes = merged.embarcacoes.map((eb, i) => ({
        ...eb,
        cota: normalizeCotaCode(eb.cota, i + 1)
      }));
      merged.embarcacaoId = merged.embarcacoes[0].embarcacaoId;
      merged.cota = merged.embarcacoes[0].cota;
    } else if (merged.embarcacaoId) {
      merged.cota = normalizeCotaCode(merged.cota, 1);
    }

    const updatedClient = merged;
    memoryClients[idx] = updatedClient;

    const newBoatsList = updatedClient.embarcacoes && updatedClient.embarcacoes.length > 0
      ? Array.from(new Set(updatedClient.embarcacoes.map(eb => eb.embarcacaoId).filter(Boolean)))
      : [updatedClient.embarcacaoId].filter(Boolean);

    const affectedBoats = Array.from(new Set([...oldBoatsList, ...newBoatsList]));
    if (!isInternalMexicano(id) && !isInternalMexicano(updatedClient.nome)) {
      affectedBoats.forEach(bId => reconcileBoatInMemory(bId));
    }

    // Salva o cliente no backend (upsertClient já reconcilia donos e cli_112 no MySQL)
    saveToRemoteDB('clients', 'update', updatedClient);

    notifyDbUpdate('client_updated');
    return updatedClient;
  },
  activate: (id: string): Cliente => {
    return clientDB.update(id, { status: 'ativo' });
  },
  deactivate: (id: string): Cliente => {
    return clientDB.update(id, { status: 'inativo' });
  },
  toggleStatus: (id: string): Cliente => {
    const c = clientDB.getById(id);
    const newStatus = c?.status === 'inativo' ? 'ativo' : 'inativo';
    return clientDB.update(id, { status: newStatus });
  },
  // Soft-delete to preserve 100% of historical reservations and financial records
  delete: (id: string): void => {
    clientDB.deactivate(id);
  },
  // Permanent delete — removes client record and cleans up boat ownership references
  permanentDelete: (id: string): void => {
    const client = memoryClients.find(c => c.id === id);
    if (!client) throw new Error('Cliente não encontrado.');

    // Remove client from memory
    memoryClients = memoryClients.filter(c => c.id !== id);

    // Clean up boat ownership references
    const modifiedBoatIds = new Set<string>();
    memoryBoats.forEach(b => {
      if (b.donos.includes(id)) {
        b.donos = b.donos.filter(d => d !== id);
        modifiedBoatIds.add(b.id);
      }
    });

    // Sync deletions to remote DB
    saveToRemoteDB('clients', 'delete', { id });
    if (modifiedBoatIds.size > 0) {
      memoryBoats.forEach(b => {
        if (modifiedBoatIds.has(b.id)) {
          saveToRemoteDB('boats', 'update', b);
        }
      });
    }
    notifyDbUpdate('client_deleted');
  }
};

// Boat DB Operations
export const boatDB = {
  getAll: (): Embarcacao[] => {
    return memoryBoats.map(b => {
      return {
        ...b,
        totalCotas: b.totalCotas && Number(b.totalCotas) > 0 ? Number(b.totalCotas) : DEFAULT_TOTAL_COTAS
      };
    });
  },
  getById: (id: string): Embarcacao | undefined => {
    return boatDB.getAll().find(b => b.id === id);
  },
  create: (boat: (Omit<Embarcacao, 'id'> & { id?: string }) | Embarcacao): Embarcacao => {
    const cleanedDonos = Array.isArray(boat.donos)
      ? boat.donos.filter(dId => !isInternalMexicano(dId))
      : [];
    const newBoat: Embarcacao = {
      ...boat,
      donos: cleanedDonos,
      totalCotas: boat.totalCotas && Number(boat.totalCotas) > 0 ? Number(boat.totalCotas) : DEFAULT_TOTAL_COTAS,
      id: (boat as any).id || `boat_${Date.now()}`
    };

    const configuredTotal = getConfiguredTotalCotas(newBoat);
    if (cleanedDonos.length > configuredTotal) {
      throw new Error(
        `Limite de cotas excedido: a embarcação possui ${configuredTotal} cotas, mas ${cleanedDonos.length} cotistas foram selecionados.`
      );
    }

    memoryBoats.push(newBoat);

    // Sync client records of their ownerships
    const modifiedClientIds: string[] = [];
    if (cleanedDonos.length > 0) {
      memoryClients.forEach(c => {
        if (cleanedDonos.includes(c.id) && !isInternalMexicano(c.id) && !isInternalMexicano(c.nome)) {
          if (!c.embarcacoes) {
            c.embarcacoes = [];
          }
          if (!c.embarcacoes.some(eb => eb.embarcacaoId === newBoat.id)) {
            const nextCota = getFirstAvailableCotaStrict(newBoat.id, memoryClients, newBoat);
            if (!nextCota) {
              throw new Error(`Limite de cotas (${configuredTotal}) atingido ao vincular ${c.nome}.`);
            }
            c.embarcacoes.push({ embarcacaoId: newBoat.id, cota: nextCota });
            if (!c.embarcacaoId) {
              c.embarcacaoId = newBoat.id;
              c.cota = nextCota;
            }
            modifiedClientIds.push(c.id);
          }
        }
      });
    }

    reconcileBoatInMemory(newBoat.id);

    const boatSavePromise = saveToRemoteDB('boats', 'create', newBoat);
    if (modifiedClientIds.length > 0) {
      const clientsToSync = memoryClients.filter(c => modifiedClientIds.includes(c.id));
      void boatSavePromise.then(ok => {
        if (!ok) return;
        clientsToSync.forEach(c => {
          saveToRemoteDB('clients', 'update', c);
        });
      });
    }

    notifyDbUpdate('boat_created');
    return newBoat;
  },
  update: (id: string, updatedFields: Partial<Omit<Embarcacao, 'id'>>): Embarcacao => {
    const idx = memoryBoats.findIndex(b => b.id === id);
    if (idx === -1) throw new Error('Embarcação não encontrada.');
    const oldBoat = memoryBoats[idx];
    const updatedBoat: Embarcacao = {
      ...oldBoat,
      ...updatedFields,
      totalCotas:
        updatedFields.totalCotas && Number(updatedFields.totalCotas) > 0
          ? Number(updatedFields.totalCotas)
          : oldBoat.totalCotas && Number(oldBoat.totalCotas) > 0
          ? Number(oldBoat.totalCotas)
          : DEFAULT_TOTAL_COTAS
    };

    const configuredTotal = getConfiguredTotalCotas(updatedBoat);

    // Sync client records of their ownerships (ignorando entidade interna Mexicano)
    const modifiedClientIds = new Set<string>();
    if (updatedFields.donos !== undefined) {
      const newDonos = (Array.isArray(updatedFields.donos) ? updatedFields.donos : []).filter(
        dId => !isInternalMexicano(dId)
      );
      updatedBoat.donos = newDonos;

      // Validar antes de mutar se estamos tentando adicionar novos cotistas além do limite
      const clientsToAdd: Cliente[] = [];
      let currentRealEntriesCount = 0;

      memoryClients.forEach(c => {
        if (c.status === 'inativo' || isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
        const currentEmbarcacoes = Array.isArray(c.embarcacoes) ? c.embarcacoes : [];
        const entriesForBoat = currentEmbarcacoes.filter(eb => eb && eb.embarcacaoId === id);
        const ownsThisBoat = entriesForBoat.length > 0 || c.embarcacaoId === id;
        const shouldOwnThisBoat = newDonos.includes(c.id);

        if (ownsThisBoat && shouldOwnThisBoat) {
          currentRealEntriesCount += entriesForBoat.length > 0 ? entriesForBoat.length : 1;
        } else if (!ownsThisBoat && shouldOwnThisBoat) {
          clientsToAdd.push(c);
        }
      });

      if (clientsToAdd.length > 0 && currentRealEntriesCount + clientsToAdd.length > configuredTotal) {
        throw new Error(
          `Limite de cotas excedido na embarcação ${updatedBoat.nome}: máximo de ${configuredTotal} cotas.`
        );
      }

      memoryBoats[idx] = updatedBoat;

      // 1º passo: processar remoções antes das adições para liberar as cotas dos cotistas removidos
      memoryClients.forEach(c => {
        if (isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
        let currentEmbarcacoes = Array.isArray(c.embarcacoes) ? [...c.embarcacoes] : [];
        if (c.embarcacaoId && !currentEmbarcacoes.some(eb => eb.embarcacaoId === c.embarcacaoId)) {
          currentEmbarcacoes.push({ embarcacaoId: c.embarcacaoId, cota: normalizeCotaCode(c.cota, 1) });
        }

        const ownsThisBoat = currentEmbarcacoes.some(eb => eb.embarcacaoId === id) || c.embarcacaoId === id;
        const shouldOwnThisBoat = newDonos.includes(c.id);

        if (ownsThisBoat && !shouldOwnThisBoat) {
          c.embarcacoes = currentEmbarcacoes.filter(eb => eb.embarcacaoId !== id);
          if (c.embarcacaoId === id) {
            if (c.embarcacoes.length > 0) {
              c.embarcacaoId = c.embarcacoes[0].embarcacaoId;
              c.cota = c.embarcacoes[0].cota;
            } else {
              c.embarcacaoId = '';
              c.cota = '';
            }
          }
          modifiedClientIds.add(c.id);
        }
      });

      // 2º passo: processar adições já com as cotas liberadas disponíveis
      memoryClients.forEach(c => {
        if (isInternalMexicano(c.id) || isInternalMexicano(c.nome)) return;
        let currentEmbarcacoes = Array.isArray(c.embarcacoes) ? [...c.embarcacoes] : [];
        if (c.embarcacaoId && !currentEmbarcacoes.some(eb => eb.embarcacaoId === c.embarcacaoId)) {
          currentEmbarcacoes.push({ embarcacaoId: c.embarcacaoId, cota: normalizeCotaCode(c.cota, 1) });
        }

        const ownsThisBoat = currentEmbarcacoes.some(eb => eb.embarcacaoId === id) || c.embarcacaoId === id;
        const shouldOwnThisBoat = newDonos.includes(c.id);

        if (!ownsThisBoat && shouldOwnThisBoat) {
          const nextCota = getFirstAvailableCotaStrict(id, memoryClients, updatedBoat);
          if (!nextCota) {
            throw new Error(`Não há cotas livres na embarcação ${updatedBoat.nome} (limite: ${configuredTotal}).`);
          }
          currentEmbarcacoes.push({ embarcacaoId: id, cota: nextCota });
          c.embarcacoes = currentEmbarcacoes;
          if (!c.embarcacaoId) {
            c.embarcacaoId = id;
            c.cota = nextCota;
          }
          modifiedClientIds.add(c.id);
        }
      });
    } else {
      memoryBoats[idx] = updatedBoat;
    }

    reconcileBoatInMemory(id);

    const boatSavePromise = saveToRemoteDB('boats', 'update', updatedBoat);
    if (modifiedClientIds.size > 0) {
      const clientsToSync = memoryClients.filter(c => modifiedClientIds.has(c.id));
      void boatSavePromise.then(ok => {
        if (!ok) return;
        clientsToSync.forEach(c => {
          saveToRemoteDB('clients', 'update', c);
        });
      });
    }

    notifyDbUpdate('boat_updated');
    return updatedBoat;
  },
  registrarHoras: (
    boatId: string, 
    horas: number, 
    observacao?: string, 
    dataCustom?: string,
    registradoPor?: string
  ): Embarcacao => {
    const boat = memoryBoats.find(b => b.id === boatId);
    if (!boat) throw new Error('Embarcação não encontrada.');

    const timestamp = dataCustom || new Date().toISOString();
    const novoRegistro: RegistroHoras = {
      id: `reg_hr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      embarcacaoId: boatId,
      horas: Number(horas),
      data: timestamp,
      observacao,
      registradoPor,
      createdAt: new Date().toISOString()
    };

    const historicoAtual = boat.historicoHoras || [];
    const novoHistorico = [novoRegistro, ...historicoAtual].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());

    return boatDB.update(boatId, {
      horasMotor: Number(horas),
      ultimaAtualizacaoHoras: timestamp,
      historicoHoras: novoHistorico
    });
  },
  registrarConferenciaAcessorios: (
    boatId: string,
    acessoriosData: {
      tenda?: boolean;
      mesa?: boolean;
      bancosCadeiras?: boolean;
      churrasqueira?: boolean;
      extintores?: boolean;
      observacoes?: string;
    },
    horasMotor?: number,
    dataCustom?: string,
    registradoPor?: string
  ): Embarcacao => {
    const boat = memoryBoats.find(b => b.id === boatId);
    if (!boat) throw new Error('Embarcação não encontrada.');

    const timestamp = dataCustom || new Date().toISOString();
    
    const isFullyEquipped = 
      acessoriosData.tenda !== false && 
      acessoriosData.mesa !== false && 
      acessoriosData.bancosCadeiras !== false && 
      acessoriosData.churrasqueira !== false &&
      acessoriosData.extintores !== false;

    const novoRegistro: RegistroAcessorios = {
      id: `reg_acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      embarcacaoId: boatId,
      data: timestamp,
      horasMotor: horasMotor !== undefined ? Number(horasMotor) : boat.horasMotor,
      tenda: !!acessoriosData.tenda,
      mesa: !!acessoriosData.mesa,
      bancosCadeiras: !!acessoriosData.bancosCadeiras,
      churrasqueira: !!acessoriosData.churrasqueira,
      extintores: !!acessoriosData.extintores,
      observacoes: acessoriosData.observacoes || '',
      statusConferencia: isFullyEquipped ? 'conforme' : 'com_pendencia',
      registradoPor,
      createdAt: new Date().toISOString()
    };

    const historicoAtual = boat.acessorios?.historico || [];
    const novoHistoricoAcc = [novoRegistro, ...historicoAtual].sort(
      (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()
    );

    const updateFields: Partial<Omit<Embarcacao, 'id'>> = {
      acessorios: {
        tenda: !!acessoriosData.tenda,
        mesa: !!acessoriosData.mesa,
        bancosCadeiras: !!acessoriosData.bancosCadeiras,
        churrasqueira: !!acessoriosData.churrasqueira,
        extintores: !!acessoriosData.extintores,
        observacoes: acessoriosData.observacoes || '',
        ultimaConferencia: timestamp,
        historico: novoHistoricoAcc
      }
    };

    if (horasMotor !== undefined && horasMotor !== boat.horasMotor) {
      const autoRegHoras: RegistroHoras = {
        id: `reg_hr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        embarcacaoId: boatId,
        horas: Number(horasMotor),
        data: timestamp,
        observacao: 'Conferência semanal de acessórios e horímetro',
        registradoPor,
        createdAt: new Date().toISOString()
      };
      const historicoHorasAtual = boat.historicoHoras || [];
      updateFields.horasMotor = Number(horasMotor);
      updateFields.ultimaAtualizacaoHoras = timestamp;
      updateFields.historicoHoras = [autoRegHoras, ...historicoHorasAtual].sort(
        (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()
      );
    }

    return boatDB.update(boatId, updateFields);
  },
  delete: (id: string): void => {
    memoryBoats = memoryBoats.filter(b => b.id !== id);

    // Delete associated reservations
    const reservationsToDelete = memoryReservations.filter(r => r.embarcacaoId === id);
    memoryReservations = memoryReservations.filter(r => r.embarcacaoId !== id);
    
    // Also update any clients that were linked to this boat
    const modifiedClientIds = new Set<string>();
    memoryClients.forEach(c => {
      if (!c.embarcacoes) {
        c.embarcacoes = [{ embarcacaoId: c.embarcacaoId, cota: c.cota }];
      }
      const hasThisBoat = c.embarcacoes.some(eb => eb.embarcacaoId === id);
      
      if (hasThisBoat) {
        c.embarcacoes = c.embarcacoes.filter(eb => eb.embarcacaoId !== id);
        if (c.embarcacoes.length > 0) {
          c.embarcacaoId = c.embarcacoes[0].embarcacaoId;
          c.cota = c.embarcacoes[0].cota;
        } else {
          c.embarcacaoId = '';
          c.cota = '';
        }
        modifiedClientIds.add(c.id);
      } else if (c.embarcacaoId === id) {
        c.embarcacaoId = '';
        c.cota = '';
        modifiedClientIds.add(c.id);
      }
    });

    saveToRemoteDB('boats', 'delete', { id });
    if (modifiedClientIds.size > 0) {
      memoryClients.forEach(c => {
        if (modifiedClientIds.has(c.id)) {
          saveToRemoteDB('clients', 'update', c);
        }
      });
    }
    if (reservationsToDelete.length > 0) {
      reservationsToDelete.forEach(r => {
        saveToRemoteDB('reservations', 'delete', { id: r.id });
      });
    }

    notifyDbUpdate('boat_deleted');
  }
};

// Reservation DB Operations
export const reservationDB = {
  getAll: (): Reserva[] => {
    return memoryReservations;
  },
  getById: (id: string): Reserva | undefined => {
    return memoryReservations.find(r => r.id === id);
  },
  getByDate: (date: string): Reserva[] => {
    return memoryReservations.filter(r => r.data === date);
  },
  create: (reservation: Omit<Reserva, 'id' | 'createdAt'>): Reserva => {
    const newReservation: Reserva = {
      ...reservation,
      statusMarina: reservation.statusMarina || 'agendado',
      id: `res_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString()
    };
    memoryReservations.push(newReservation);
    void saveToRemoteDB('reservations', 'create', newReservation).then(ok => {
      if (!ok) {
        memoryReservations = memoryReservations.filter(r => r.id !== newReservation.id);
        notifyDbUpdate('reservation_rollback');
      }
    });
    return newReservation;
  },
  createAsync: async (
    reservation: Omit<Reserva, 'id' | 'createdAt'>,
    options?: { bypassFinancialBlock?: boolean }
  ): Promise<Reserva> => {
    const newReservation: Reserva = {
      ...reservation,
      statusMarina: reservation.statusMarina || 'agendado',
      id: `res_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString()
    };
    const result = await saveToRemoteDBWithResult(
      'reservations',
      'create',
      newReservation,
      options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : undefined
    );
    if (!result.ok) {
      throw new Error(result.error || 'Erro ao salvar reserva no servidor.');
    }
    const savedReservation: Reserva = {
      ...newReservation,
      ...(result.reservation
        ? {
            posicaoFila: result.reservation.posicaoFila ?? newReservation.posicaoFila,
            statusMarina: result.reservation.statusMarina ?? newReservation.statusMarina,
            origem: result.reservation.origem ?? newReservation.origem
          }
        : {})
    };
    memoryReservations.push(savedReservation);
    notifyDbUpdate('reservation_created');
    return savedReservation;
  },
  update: (id: string, updatedFields: Partial<Omit<Reserva, 'id' | 'createdAt'>>): Reserva => {
    const idx = memoryReservations.findIndex(r => r.id === id);
    if (idx === -1) throw new Error('Reserva não encontrada.');
    const previous = memoryReservations[idx];
    const updated = { ...previous, ...updatedFields };
    memoryReservations[idx] = updated;

    void saveToRemoteDB('reservations', 'update', updated).then(ok => {
      if (!ok) {
        const curIdx = memoryReservations.findIndex(r => r.id === id);
        if (curIdx !== -1) {
          memoryReservations[curIdx] = previous;
          notifyDbUpdate('reservation_rollback');
        }
      }
    });
    return updated;
  },
  updateAsync: async (
    id: string,
    updatedFields: Partial<Omit<Reserva, 'id' | 'createdAt'>>,
    options?: { bypassFinancialBlock?: boolean }
  ): Promise<Reserva> => {
    const idx = memoryReservations.findIndex(r => r.id === id);
    if (idx === -1) throw new Error('Reserva não encontrada.');
    const updated: Reserva = { ...memoryReservations[idx], ...updatedFields };
    const result = await saveToRemoteDBWithResult(
      'reservations',
      'update',
      updated,
      options?.bypassFinancialBlock ? { bypassFinancialBlock: true } : undefined
    );
    if (!result.ok) {
      throw new Error(result.error || 'Erro ao atualizar reserva no servidor.');
    }
    const savedReservation: Reserva = {
      ...updated,
      ...(result.reservation
        ? {
            posicaoFila: result.reservation.posicaoFila ?? updated.posicaoFila,
            statusMarina: result.reservation.statusMarina ?? updated.statusMarina,
            origem: result.reservation.origem ?? updated.origem
          }
        : {})
    };
    const curIdx = memoryReservations.findIndex(r => r.id === id);
    if (curIdx !== -1) {
      memoryReservations[curIdx] = savedReservation;
    }
    notifyDbUpdate('reservation_updated');
    return savedReservation;
  },
  cancel: (id: string): Reserva => {
    return reservationDB.update(id, { status: 'cancelado' });
  },
  delete: async (id: string): Promise<boolean> => {
    memoryReservations = memoryReservations.filter(r => r.id !== id);
    notifyDbUpdate('reservation_deleted');
    return await saveToRemoteDB('reservations', 'delete', { id });
  }
};

// Chamado DB Operations — synced with backend MySQL
export const chamadoDB = {
  getAll: (): Chamado[] => {
    return memoryChamados.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  getById: (id: string): Chamado | undefined => {
    return memoryChamados.find(c => c.id === id);
  },
  getByEmbarcacaoId: (embarcacaoId: string): Chamado[] => {
    return memoryChamados.filter(c => c.embarcacaoId === embarcacaoId);
  },
  create: async (chamado: Omit<Chamado, 'id' | 'codigoChamado' | 'createdAt'>): Promise<Chamado> => {
    // Generate a temporary code locally (will be overwritten by server-generated code if available)
    const tempNum = memoryChamados.length + 1;
    const year = new Date().getFullYear();
    const newChamado: Chamado = {
      ...chamado,
      id: `chm_${Date.now()}`,
      codigoChamado: `CHM-${year}-${String(tempNum).padStart(3, '0')}`,
      status: chamado.status || 'pendente',
      dataAbertura: chamado.dataAbertura || new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString()
    };

    try {
      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      // Get the correct sequential code from the server
      const codeRes = await fetch('/api/chamados/next-code', { headers });
      if (codeRes.ok) {
        const { code } = await codeRes.json();
        newChamado.codigoChamado = code;
      }

      // Persist to database
      const saveRes = await fetch('/api/chamados/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'upsert', data: newChamado })
      });

      if (!saveRes.ok) {
        throw new Error('Falha ao salvar no banco de dados');
      }

      memoryChamados.push(newChamado); // Only push if successful
    } catch (err) {
      console.warn('[Chamados] Failed to sync create to server:', err);
      throw err;
    }

    return newChamado;
  },
  update: (id: string, updatedFields: Partial<Chamado>): Chamado => {
    const idx = memoryChamados.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Chamado não encontrado.');
    const updated = { ...memoryChamados[idx], ...updatedFields };
    memoryChamados[idx] = updated;

    // Async: persist to backend
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    fetch('/api/chamados/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: updated })
    }).catch(err => console.warn('[Chamados] Failed to sync update to server:', err));

    return updated;
  },
  updateAsync: async (id: string, updatedFields: Partial<Chamado>): Promise<Chamado> => {
    const idx = memoryChamados.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Chamado não encontrado.');
    const updated = { ...memoryChamados[idx], ...updatedFields };

    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch('/api/chamados/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: updated })
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.message || `Erro ao atualizar chamado (HTTP ${res.status}).`);
    }

    memoryChamados[idx] = updated;
    return updated;
  },
  delete: (id: string): void => {
    memoryChamados = memoryChamados.filter(c => c.id !== id);

    // Async: persist to backend
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    fetch('/api/chamados/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'delete', data: { id } })
    }).catch(err => console.warn('[Chamados] Failed to sync delete to server:', err));
  }
};

let memoryTiposManutencao: TipoManutencao[] = [
  { id: 'tip_1', nome: 'Revisão Preventiva (100h / 200h)', descricao: 'Troca de óleos, filtros, velas e inspeção geral', createdAt: new Date().toISOString() },
  { id: 'tip_2', nome: 'Troca de Óleo e Filtros', descricao: 'Substituição de óleo do motor e elemento filtrante', createdAt: new Date().toISOString() },
  { id: 'tip_3', nome: 'Reparo de Motor / Rabeta', descricao: 'Serviço mecânico em bloco, cabeçote, hélice ou rabeta', createdAt: new Date().toISOString() },
  { id: 'tip_4', nome: 'Sistema Elétrico & Baterias', descricao: 'Inspeção de chicote, alternador, baterias e fiação', createdAt: new Date().toISOString() },
  { id: 'tip_5', nome: 'Bomba de Porão & Automático', descricao: 'Troca ou reparo da bomba de esgotamento e sensor', createdAt: new Date().toISOString() },
  { id: 'tip_6', nome: 'Tapeçaria & Estofamento', descricao: 'Reparo de bancos, capas e acabamento de couro náutico', createdAt: new Date().toISOString() },
  { id: 'tip_7', nome: 'Pintura, Fibra & Gel Coat', descricao: 'Reparos de casco, polimento, retoque de tinta e gel coat', createdAt: new Date().toISOString() },
  { id: 'tip_8', nome: 'Instalação de Eletrônicos & Som', descricao: 'Instalação de GPS, sonar, som náutico e acessórios', createdAt: new Date().toISOString() },
  { id: 'tip_9', nome: 'Manutenção de Jet Ski', descricao: 'Revisão de turbina, cinta, vela e motor de jet ski', createdAt: new Date().toISOString() },
  { id: 'tip_10', nome: 'Outros Serviços Náuticos', descricao: 'Serviços gerais sob demanda', createdAt: new Date().toISOString() }
];

export const tipoManutencaoDB = {
  getAll: (): TipoManutencao[] => {
    return [...memoryTiposManutencao].sort((a, b) => a.nome.localeCompare(b.nome));
  },
  create: (tipo: Omit<TipoManutencao, 'id' | 'createdAt'>): TipoManutencao => {
    const newTipo: TipoManutencao = {
      ...tipo,
      id: `tip_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    memoryTiposManutencao = [...memoryTiposManutencao, newTipo];
    const token = getAdminToken();
    fetch('/api/tipos-manutencao/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'upsert', data: newTipo })
    }).catch(console.error);
    return newTipo;
  },
  update: (id: string, updatedFields: Partial<TipoManutencao>): TipoManutencao => {
    const idx = memoryTiposManutencao.findIndex(t => t.id === id);
    if (idx === -1) throw new Error('Tipo de manutenção não encontrado.');
    const updated = { ...memoryTiposManutencao[idx], ...updatedFields };
    memoryTiposManutencao = memoryTiposManutencao.map(t => t.id === id ? updated : t);
    const token = getAdminToken();
    fetch('/api/tipos-manutencao/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'upsert', data: updated })
    }).catch(console.error);
    return updated;
  },
  delete: (id: string): void => {
    memoryTiposManutencao = memoryTiposManutencao.filter(t => t.id !== id);
    const token = getAdminToken();
    fetch('/api/tipos-manutencao/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'delete', data: { id } })
    }).catch(console.error);
  }
};

function getNextLocalOSCode(): string {
  const year = new Date().getFullYear();
  const prefix = `OS-${year}-`;
  let maxNum = 0;
  for (const m of memoryManutencoes) {
    if (m.codigoOS && m.codigoOS.startsWith(prefix)) {
      const num = parseInt(m.codigoOS.slice(prefix.length), 10);
      if (!Number.isNaN(num) && num > maxNum) maxNum = num;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

function syncBoatMaintenanceState(boatId: string, horasMotorAtual?: number) {
  const boat = memoryBoats.find(b => b.id === boatId);
  if (!boat) return;
  boat.emManutencao = memoryManutencoes.some(
    item => item.embarcacaoId === boatId && doesOSBlockBoat(item)
  );
  if (horasMotorAtual !== undefined && horasMotorAtual > 0) {
    boatDB.update(boat.id, { horasMotor: horasMotorAtual });
  }
}

// Maintenance DB Operations
export const maintenanceDB = {
  getAll: (): Manutencao[] => {
    return memoryManutencoes.sort((a, b) => new Date(b.dataSaida).getTime() - new Date(a.dataSaida).getTime());
  },
  getById: (id: string): Manutencao | undefined => {
    return memoryManutencoes.find(m => m.id === id);
  },
  getByBoatId: (embarcacaoId: string): Manutencao[] => {
    return memoryManutencoes.filter(m => m.embarcacaoId === embarcacaoId);
  },
  create: (manutencao: Omit<Manutencao, 'id' | 'createdAt'>): Manutencao => {
    const generatedCodigoOS = getNextLocalOSCode();

    const newManutencao: Manutencao = {
      ...manutencao,
      id: `man_${Date.now()}`,
      codigoOS: manutencao.codigoOS || generatedCodigoOS,
      dataSaida: manutencao.dataSaida || manutencao.dataChamado || new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString()
    };
    memoryManutencoes.push(newManutencao);
    syncBoatMaintenanceState(newManutencao.embarcacaoId, newManutencao.horasMotorAtual);
    
    // save to new API
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    fetch('/api/manutencoes/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: newManutencao })
    }).catch(console.error);
    return newManutencao;
  },
  createAsync: async (manutencao: Omit<Manutencao, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Promise<Manutencao> => {
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    let resolvedCodigoOS = manutencao.codigoOS;
    if (!resolvedCodigoOS) {
      try {
        const codeRes = await fetch('/api/manutencoes/next-code', { headers });
        if (codeRes.ok) {
          const codeJson = await codeRes.json();
          if (codeJson?.code) resolvedCodigoOS = codeJson.code;
        }
      } catch {
        // fallback handled below
      }
      if (!resolvedCodigoOS) {
        resolvedCodigoOS = getNextLocalOSCode();
      }
    }

    const newManutencao: Manutencao = {
      ...manutencao,
      id: manutencao.id || `man_${Date.now()}`,
      codigoOS: resolvedCodigoOS,
      dataSaida: manutencao.dataSaida || manutencao.dataChamado || new Date().toISOString().split('T')[0],
      createdAt: manutencao.createdAt || new Date().toISOString()
    };

    const res = await fetch('/api/manutencoes/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: newManutencao })
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.message || `Erro ao salvar Ordem de Serviço (HTTP ${res.status}).`);
    }

    memoryManutencoes.push(newManutencao);
    syncBoatMaintenanceState(newManutencao.embarcacaoId, newManutencao.horasMotorAtual);
    return newManutencao;
  },
  update: (id: string, updatedFields: Partial<Omit<Manutencao, 'id' | 'createdAt'>>): Manutencao => {
    if (!id) throw new Error('ID de manutenção não informado.');
    const idx = memoryManutencoes.findIndex(m => m.id === id);
    if (idx === -1) throw new Error('Manutenção não encontrada.');
    const updated = { ...memoryManutencoes[idx], ...updatedFields };
    memoryManutencoes[idx] = updated;
    syncBoatMaintenanceState(updated.embarcacaoId, updated.horasMotorAtual);

    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    fetch('/api/manutencoes/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: updated })
    }).catch(console.error);
    return updated;
  },
  updateAsync: async (
    id: string,
    updatedFields: Partial<Omit<Manutencao, 'id' | 'createdAt'>>
  ): Promise<{ manutencao: Manutencao; transacoesGeradas: string[] }> => {
    if (!id) throw new Error('ID de manutenção não informado.');
    const idx = memoryManutencoes.findIndex(m => m.id === id);
    if (idx === -1) throw new Error('Manutenção não encontrada.');
    const updated: Manutencao = { ...memoryManutencoes[idx], ...updatedFields };

    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch('/api/manutencoes/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert', data: updated })
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.message || `Erro ao atualizar Ordem de Serviço (HTTP ${res.status}).`);
    }

    const result = await res.json().catch(() => null);
    const transacoesGeradas: string[] = Array.isArray(result?.transacoesGeradas)
      ? result.transacoesGeradas
      : (Array.isArray(updated.transacoesGeradas) ? updated.transacoesGeradas : []);

    const finalUpdated: Manutencao = {
      ...updated,
      ...(Array.isArray(result?.transacoesGeradas) ? { transacoesGeradas: result.transacoesGeradas } : {})
    };
    memoryManutencoes[idx] = finalUpdated;
    syncBoatMaintenanceState(finalUpdated.embarcacaoId, finalUpdated.horasMotorAtual);
    return { manutencao: finalUpdated, transacoesGeradas };
  },
  delete: (id: string): void => {
    const m = memoryManutencoes.find(item => item.id === id);
    const boatId = m?.embarcacaoId;

    memoryManutencoes = memoryManutencoes.filter(item => item.id !== id);
    
    if (boatId) {
      syncBoatMaintenanceState(boatId);
    }
    
    // save to new API
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    fetch('/api/manutencoes/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'delete', data: { id } })
    }).catch(console.error);
  }
};

export const mecanicoDB = {
  getAll: (): any[] => {
    return memoryMecanicos.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  create: (mecanico: any): any => {
    const newMecanico = {
      ...mecanico,
      id: `mec_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    memoryMecanicos.push(newMecanico);
    const token = getAdminToken();
    fetch('/api/mecanicos/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'upsert', data: newMecanico })
    }).catch(console.error);
    return newMecanico;
  },
  update: (id: string, updatedFields: any): any => {
    const idx = memoryMecanicos.findIndex(m => m.id === id);
    if (idx === -1) throw new Error('Mecânico não encontrado.');
    const updated = { ...memoryMecanicos[idx], ...updatedFields };
    memoryMecanicos[idx] = updated;
    const token = getAdminToken();
    fetch('/api/mecanicos/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'upsert', data: updated })
    }).catch(console.error);
    return updated;
  },
  delete: (id: string): void => {
    memoryMecanicos = memoryMecanicos.filter(m => m.id !== id);
    const token = getAdminToken();
    fetch('/api/mecanicos/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
      body: JSON.stringify({ action: 'delete', data: { id } })
    }).catch(console.error);
  }
};

export const fornecedorDB = {
  getAll: (): Fornecedor[] => {
    return memoryFornecedores;
  },
  getById: (id: string): Fornecedor | undefined => {
    return memoryFornecedores.find(f => f.id === id);
  },
  create: async (fornecedor: Partial<Fornecedor>): Promise<Fornecedor> => {
    const newFornecedor: Fornecedor = {
      ...fornecedor,
      id: fornecedor.id || `forn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      nomeFantasia: fornecedor.nomeFantasia || '',
      status: fornecedor.status || 'ativo',
      categoria: fornecedor.categoria || 'geral',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    memoryFornecedores.unshift(newFornecedor);
    const token = getAdminToken();
    try {
      const res = await fetch('/api/financeiro/fornecedores/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'upsert', data: newFornecedor })
      });
      if (res.ok) {
        const json = await res.json();
        if (json.id && json.id !== newFornecedor.id) {
          newFornecedor.id = json.id;
        }
      }
    } catch (err) {
      console.error('Erro ao salvar fornecedor:', err);
    }
    return newFornecedor;
  },
  update: async (id: string, updatedFields: Partial<Fornecedor>): Promise<Fornecedor> => {
    const idx = memoryFornecedores.findIndex(f => f.id === id);
    if (idx === -1) throw new Error('Fornecedor não encontrado.');
    const updated: Fornecedor = {
      ...memoryFornecedores[idx],
      ...updatedFields,
      updatedAt: new Date().toISOString()
    };
    memoryFornecedores[idx] = updated;
    const token = getAdminToken();
    try {
      await fetch('/api/financeiro/fornecedores/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'upsert', data: updated })
      });
    } catch (err) {
      console.error('Erro ao atualizar fornecedor:', err);
    }
    return updated;
  },
  delete: async (id: string): Promise<void> => {
    memoryFornecedores = memoryFornecedores.filter(f => f.id !== id);
    const token = getAdminToken();
    try {
      await fetch('/api/financeiro/fornecedores/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'delete', data: { id } })
      });
    } catch (err) {
      console.error('Erro ao deletar fornecedor:', err);
    }
  }
};

export const funcionarioDB = {
  getAll: (): Funcionario[] => {
    return [...memoryFuncionarios].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  getById: (id: string): Funcionario | undefined => {
    return memoryFuncionarios.find(f => f.id === id);
  },
  create: (funcionario: Omit<Funcionario, 'id' | 'createdAt'>): Funcionario => {
    const newFuncionario: Funcionario = {
      ...funcionario,
      turnos: funcionario.turnos || [],
      status: funcionario.status || 'ativo',
      tipoContrato: funcionario.tipoContrato || 'CLT',
      escalaTipo: funcionario.escalaTipo || '6x1',
      id: `func_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString()
    };
    memoryFuncionarios.push(newFuncionario);
    notifyDbUpdate('funcionario_created');
    const token = getAdminToken();
    fetch('/api/funcionarios/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'upsert', data: newFuncionario })
    })
      .then(async res => {
        if (!res.ok) console.error('[funcionarioDB.create] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
    return newFuncionario;
  },
  update: (id: string, updatedFields: Partial<Funcionario>): Funcionario => {
    const idx = memoryFuncionarios.findIndex(f => f.id === id);
    if (idx === -1) throw new Error('Funcionário não encontrado.');
    const updated = { ...memoryFuncionarios[idx], ...updatedFields };
    memoryFuncionarios[idx] = updated;
    notifyDbUpdate('funcionario_updated');
    const token = getAdminToken();
    fetch('/api/funcionarios/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'upsert', data: updated })
    })
      .then(async res => {
        if (!res.ok) console.error('[funcionarioDB.update] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
    return updated;
  },
  delete: (id: string): void => {
    memoryFuncionarios = memoryFuncionarios.filter(f => f.id !== id);
    memoryFolgas = memoryFolgas.filter(fl => fl.funcionarioId !== id);
    memoryEpis = memoryEpis.filter(e => e.funcionarioId !== id);
    notifyDbUpdate('funcionario_deleted');
    const token = getAdminToken();
    fetch('/api/funcionarios/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'delete', data: { id } })
    })
      .then(async res => {
        if (!res.ok) console.error('[funcionarioDB.delete] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
  }
};

export const folgaDB = {
  getAll: (): Folga[] => {
    return [...memoryFolgas].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
  },
  getByFuncionarioId: (funcionarioId: string): Folga[] => {
    return folgaDB.getAll().filter(f => f.funcionarioId === funcionarioId);
  },
  create: (folga: Omit<Folga, 'id' | 'createdAt'>): Folga => {
    const newFolga: Folga = {
      ...folga,
      id: `folga_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString()
    };
    memoryFolgas.push(newFolga);
    notifyDbUpdate('folga_created');
    const token = getAdminToken();
    fetch('/api/folgas/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'upsert', data: newFolga })
    })
      .then(async res => {
        if (!res.ok) console.error('[folgaDB.create] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
    return newFolga;
  },
  createBatch: async (items: Array<Omit<Folga, 'id' | 'createdAt'>>): Promise<Folga[]> => {
    const now = Date.now();
    const created: Folga[] = items.map((folga, index) => ({
      ...folga,
      id: `folga_${now}_${index}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString()
    }));
    memoryFolgas.push(...created);
    notifyDbUpdate('folga_batch_created');
    const token = getAdminToken();
    const res = await fetch('/api/folgas/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ items: created })
    });
    if (!res.ok) {
      console.error('[folgaDB.createBatch] HTTP error:', res.status, await res.text());
    }
    return created;
  },
  update: (id: string, updatedFields: Partial<Folga>): Folga => {
    const idx = memoryFolgas.findIndex(f => f.id === id);
    if (idx === -1) throw new Error('Folga não encontrada.');
    const updated = { ...memoryFolgas[idx], ...updatedFields };
    memoryFolgas[idx] = updated;
    notifyDbUpdate('folga_updated');
    const token = getAdminToken();
    fetch('/api/folgas/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'upsert', data: updated })
    })
      .then(async res => {
        if (!res.ok) console.error('[folgaDB.update] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
    return updated;
  },
  delete: (id: string): void => {
    memoryFolgas = memoryFolgas.filter(f => f.id !== id);
    notifyDbUpdate('folga_deleted');
    const token = getAdminToken();
    fetch('/api/folgas/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: 'delete', data: { id } })
    })
      .then(async res => {
        if (!res.ok) console.error('[folgaDB.delete] HTTP error:', res.status, await res.text());
      })
      .catch(console.error);
  }
};



export const epiDB = {
  getAll: (): any[] => {
    return [...memoryEpis].sort((a, b) => new Date(b.geradoEm).getTime() - new Date(a.geradoEm).getTime());
  },
  getByFuncionarioId: (funcionarioId: string): any[] => {
    return epiDB.getAll().filter(e => e.funcionarioId === funcionarioId);
  },
  create: async (funcionarioId: string, epi: any): Promise<any> => {
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/funcionarios/${funcionarioId}/epis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
        body: JSON.stringify(epi)
      });
      if (res.ok) {
        const data = await res.json();
        const newEpi = { ...epi, id: data.id, funcionarioId, geradoEm: epi.geradoEm || new Date().toISOString() };
        const existingIndex = memoryEpis.findIndex(e => e.id === data.id);
        if (existingIndex >= 0) {
          memoryEpis[existingIndex] = newEpi;
        } else {
          memoryEpis.push(newEpi);
        }
        notifyDbUpdate('epi_saved');
        return newEpi;
      }
    } catch(e) {
      console.error(e);
    }
  },
  delete: async (id: string): Promise<void> => {
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/epis/${id}`, {
        method: 'DELETE',
        headers: { ...(token ? {'Authorization': `Bearer ${token}`} : {}) }
      });
      if (res.ok) {
        memoryEpis = memoryEpis.filter(e => e.id !== id);
        notifyDbUpdate('epi_deleted');
      }
    } catch(e) {
      console.error(e);
    }
  }
};


let inFlightLoadPromise: Promise<any> | null = null;

// Carrega os dados remotamente e preenche a memoria
export async function loadFromRemote(forceRefresh = false) {
  if (inFlightLoadPromise && !forceRefresh) {
    return inFlightLoadPromise;
  }

  const runLoad = async () => {
    if (!localStorage.getItem('admin_token')) {
      return { success: false, connected: false, message: "Apenas administradores podem acessar." };
    }

    try {
      // Wait for any in-flight saves to finish before fetching, to avoid race condition where we fetch old data
      if (pendingSaves.length > 0) {
        await Promise.allSettled(pendingSaves);
      }

      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      // Pull remote records directly (avoid extra /api/db/status round-trip unless pull fails)
      const url = forceRefresh ? '/api/db/pull?forceRefresh=true' : '/api/db/pull';
      const pullRes = await fetch(url, { headers });
      if (!pullRes.ok) {
          isDbLoadAttempted = true;
          isDbLoaded = true;
          try {
            const statusRes = await fetch('/api/db/status', { headers });
            if (statusRes.ok) {
              const status = await statusRes.json();
              if (!status.connected) {
                return {
                  connected: false,
                  success: false,
                  vpsHost: status.vpsHost,
                  message: status.error || "Banco de dados da VPS desconectado. O sistema operará sem dados."
                };
              }
            }
          } catch {}
          return { success: false, message: "Acesso de leitura remota falhou." };
      }
      const remoteData = await pullRes.json();

      memoryBoats = (remoteData.boats || []).map((b: any) => ({
        ...b,
        totalCotas: b.totalCotas && Number(b.totalCotas) > 0 ? Number(b.totalCotas) : DEFAULT_TOTAL_COTAS
      }));
      memoryClients = remoteData.clients || [];
      normalizeClientsCotasInPlace(memoryClients, memoryBoats);
      memoryReservations = remoteData.reservations || [];
      memoryManutencoes = remoteData.manutencoes || [];
      memoryMecanicos = remoteData.mecanicos || [];
      if (remoteData.tiposManutencao && remoteData.tiposManutencao.length > 0) {
        memoryTiposManutencao = remoteData.tiposManutencao;
      }
      memoryFuncionarios = remoteData.funcionarios || [];
      memoryFolgas = remoteData.folgas || [];
      memoryEpis = remoteData.epis || [];
      memoryCatalogoEpis = remoteData.catalogoEPIs || [];
      memoryHistoricoEpis = remoteData.historicoEpis || [];
      memoryRegistrosAtividades = remoteData.registrosAtividades || [];
      memoryFornecedores = remoteData.fornecedores || [];

      // Migração em tempo de leitura para compatibilidade (1:1 -> 1:N)
      memoryChamados = (remoteData.chamados || []).map((ch: any) => {
        const idsSet = new Set<string>(Array.isArray(ch.osIds) ? ch.osIds.filter(Boolean) : []);
        if (ch.osId) idsSet.add(ch.osId);
        if (ch.manutencaoId) idsSet.add(ch.manutencaoId);
        const consolidated = Array.from(idsSet);
        return {
          ...ch,
          osId: ch.osId || (consolidated.length > 0 ? consolidated[consolidated.length - 1] : undefined),
          osIds: consolidated.length > 0 ? consolidated : undefined,
        };
      });

      memoryManutencoes = (remoteData.manutencoes || []).map((m: any) => {
        // Auto-migrate legacy statuses cleanly to the 4 funicular stages
        if (['chamado_aberto', 'fila_espera'].includes(m.status)) {
          m.status = 'aguardando_orcamento';
        } else if (m.status === 'orcamento_pendente') {
          m.status = 'aguardando_aprovacao';
        } else if (['na_oficina', 'em_execucao', 'aguardando_pecas'].includes(m.status)) {
          m.status = 'em_execucao';
        } else if (m.status === 'cancelado') {
          m.status = 'reprovado';
        }
        return m;
      });

      isDbLoadAttempted = true;
      isDbLoaded = true;
      notifyDbUpdate('remote_synced');

      return {
        connected: true,
        success: true,
        message: "Dados carregados com sucesso da VPS!"
      };
    } catch (err: any) {
      console.error("loadFromRemote failure:", err);
      isDbLoadAttempted = true;
      isDbLoaded = true;
      return {
        connected: false,
        success: false,
        message: `Erro ao buscar dados na VPS: ${err.message || err}`
      };
    }
  };

  inFlightLoadPromise = runLoad().finally(() => {
    inFlightLoadPromise = null;
  });

  return inFlightLoadPromise;
}

// Mantendo o nome antigo temporariamente para não quebrar componentes não atualizados, mas chamando a versão nova
export async function syncWithRemote(forceRefresh = false) {
  return await loadFromRemote(forceRefresh);
}

export const catalogoEpiDB = {
  getAll: (): any[] => {
    return memoryCatalogoEpis;
  },
  create: async (epi: any): Promise<any> => {
    try {
      const token = getAdminToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/catalogo-epis`, {
        method: 'POST',
        headers,
        body: JSON.stringify(epi)
      });
      if (res.ok) {
        const data = await res.json();
        const newEpi = { ...epi, id: data.id, createdAt: new Date().toISOString() };
        const existingIndex = memoryCatalogoEpis.findIndex(e => e.id === data.id);
        if (existingIndex >= 0) {
          memoryCatalogoEpis[existingIndex] = newEpi;
        } else {
          memoryCatalogoEpis.push(newEpi);
        }
        return newEpi;
      }
    } catch (e) {
      console.error(e);
    }
    return null;
  },
  delete: async (id: string) => {
    try {
      const token = getAdminToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/catalogo-epis/${id}`, {
        method: 'DELETE',
        headers
      });
      if (res.ok) {
        memoryCatalogoEpis = memoryCatalogoEpis.filter(e => e.id !== id);
      }
    } catch (e) {
      console.error(e);
    }
  }
};

export const historicoEpiDB = {
  getAll: (): any[] => {
    return memoryHistoricoEpis.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  getByFuncionarioId: (funcionarioId: string): any[] => {
    return historicoEpiDB.getAll().filter(e => e.funcionarioId === funcionarioId);
  },
  create: async (funcionarioId: string, log: any): Promise<any> => {
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/funcionarios/${funcionarioId}/historico-epi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? {'Authorization': `Bearer ${token}`} : {}) },
        body: JSON.stringify(log)
      });
      if (res.ok) {
        const newLog = { ...log, funcionarioId, createdAt: log.createdAt || new Date().toISOString() };
        memoryHistoricoEpis.push(newLog);
      }
    } catch(e) {
      console.error(e);
    }
  }
};

export const registrosAtividadesDB = {
  getAll: () => {
    return memoryRegistrosAtividades;
  }
};

export async function logAction(acao: string, detalhes?: string, embarcacaoId?: string, operadorNome?: string) {
  try {
    const token = getAdminToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    // Usaremos "Sistema" ou o adminName caso venha vazio, mas operadorNome é injetado via props
    const res = await fetch('/api/logs/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({ 
        acao, 
        detalhes, 
        embarcacaoId, 
        operadorNome: operadorNome || localStorage.getItem('adminName') || 'Sistema'
      })
    });
    
    if (res.ok) {
      // Local push to reflect immediately
      memoryRegistrosAtividades.unshift({
        id: `log_${Date.now()}`,
        operadorNome: operadorNome || localStorage.getItem('adminName') || 'Sistema',
        acao,
        detalhes,
        embarcacaoId,
        createdAt: new Date().toISOString()
      });
    }
  } catch(e) {
    console.error("Failed to log action:", e);
  }
}
